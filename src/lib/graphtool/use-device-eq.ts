"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createClient as createMoondropClient, HidError, type Client, type DeviceInfo, type HidDevice } from "@shio265/moondrop-hid";
import { createClient as createTanchjimClient, TanchjimHidError, type ConnectedDevice, type TanchjimHidClient } from "@shio265/tanchjim-hid";
import { deviceEQConfig, deviceEQError } from "./device-eq";
import { createDeviceHid, getBrowserHid } from "./device-hid";
import type { DeviceProvider } from "./device-support";
import type { Filter } from "./types";

type ActiveDevice = DeviceInfo | ConnectedDevice;
type DeviceOperation = "connecting" | "loading" | "saving" | "disconnecting";
type DeviceEQNotice = { severity: "success" | "error" | "info"; message: string };

// Keep Connect disabled until the browser confirms WebHID support after hydration.
const subscribe = () => () => {};
const serverSnapshot = () => null;

const androidRequirements = "WebHID requires Android 17+ and Chrome 158+. Open this page directly in Chrome. Android WebView is unsupported.";
const androidPermissionHint = "Check Chrome’s HID permission in Android Settings → Apps → Special app access. Then tap Connect USB/DAC again.";

function isPickerCancelled(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && (error.name === "NotFoundError" || error.name === "AbortError");
}

export function useDeviceEQ(reportError: (error: unknown) => void, preamp: number) {
  const nativeHid = useSyncExternalStore(subscribe, getBrowserHid, serverSnapshot);
  const moondropRef = useRef<Client | null>(null);
  const tanchjimRef = useRef<TanchjimHidClient | null>(null);
  const adapterRef = useRef<ReturnType<typeof createDeviceHid> | null>(null);
  const activeProvider = useRef<DeviceProvider | null>(null);
  const operation = useRef<DeviceOperation | null>(null);
  const [device, setDevice] = useState<ActiveDevice | null>(null);
  const [busy, setBusy] = useState<DeviceOperation | null>(null);
  const [notice, setNotice] = useState<DeviceEQNotice | null>(null);
  const [slot, setSlot] = useState<number | undefined>();
  const [supportListOpen, setSupportListOpen] = useState(false);

  const resetConnection = useCallback(() => {
    adapterRef.current?.clear();
    activeProvider.current = null;
    setDevice(null);
    setSlot(undefined);
    setNotice(null);
  }, []);

  useEffect(() => {
    if (!nativeHid) return;
    const adapter = createDeviceHid(nativeHid);
    adapterRef.current = adapter;
    const moondrop = createMoondropClient({ hid: adapter.hid }); // Experimental devices remain blocked by the SDK.
    const tanchjim = createTanchjimClient({ hid: adapter.hid });
    moondropRef.current = moondrop;
    tanchjimRef.current = tanchjim;
    const unsubscribe = moondrop.subscribe((event) => {
      if (event.type === "disconnected" && activeProvider.current === "moondrop") resetConnection();
    });
    const onDisconnect = (event: { device: HidDevice }) => {
      if (adapter.handleDisconnect(event.device) && activeProvider.current === "tanchjim") resetConnection();
    };
    nativeHid.addEventListener?.("disconnect", onDisconnect);
    return () => {
      unsubscribe();
      nativeHid.removeEventListener?.("disconnect", onDisconnect);
      if (moondropRef.current === moondrop) moondropRef.current = null;
      if (tanchjimRef.current === tanchjim) tanchjimRef.current = null;
      if (adapterRef.current === adapter) adapterRef.current = null;
      adapter.clear();
      activeProvider.current = null;
      void moondrop.disconnect().catch(() => {});
      void tanchjim.disconnect().catch(() => {});
    };
  }, [nativeHid, resetConnection]);

  // The live client, rather than a render snapshot, also protects delayed imports
  // and AutoEQ callbacks when a device has connected/disconnected in the meantime.
  const getDevice = useCallback(() => activeProvider.current === "moondrop" ? moondropRef.current?.device ?? null : activeProvider.current === "tanchjim" ? tanchjimRef.current?.device ?? null : null, []);
  const clearNotice = useCallback(() => setNotice(null), []);

  const run = useCallback(async <T,>(name: DeviceOperation, action: (client: Client | TanchjimHidClient, provider: DeviceProvider) => Promise<T>, requestedProvider = activeProvider.current): Promise<T | undefined> => {
    const client = requestedProvider === "moondrop" ? moondropRef.current : requestedProvider === "tanchjim" ? tanchjimRef.current : null;
    if (!client || !requestedProvider || operation.current) return;
    operation.current = name;
    setBusy(name);
    setNotice(null);
    try {
      const result = await action(client, requestedProvider);
      const isCurrentClient = requestedProvider === "moondrop" ? moondropRef.current === client : tanchjimRef.current === client;
      if (isCurrentClient) return result;
      // A chooser may finish after the component has unmounted.
      await client.disconnect().catch(() => {});
    } catch (error) {
      const isCurrentClient = requestedProvider === "moondrop" ? moondropRef.current === client : tanchjimRef.current === client;
      if (!isCurrentClient) return;
      if ((error instanceof HidError || error instanceof TanchjimHidError) && (error.code === "UNSUPPORTED_DEVICE" || error.code === "EXPERIMENTAL_DEVICE")) setSupportListOpen(true);
      const reason = deviceEQError(error);
      if (name === "loading" || name === "saving") setNotice({ severity: "error", message: `${name === "loading" ? "Load" : "Save"} EQ failed. ${reason.message}` });
      else reportError(reason);
    } finally {
      const isCurrentClient = requestedProvider === "moondrop" ? moondropRef.current === client : tanchjimRef.current === client;
      if (isCurrentClient) { operation.current = null; setBusy(null); }
    }
  }, [reportError]);

  const connect = useCallback(async () => {
    const adapter = adapterRef.current;
    if (!adapter || operation.current || activeProvider.current) return;
    // Platform hints only affect the guidance. Always try a working WebHID API.
    const platform = (navigator as Navigator & { userAgentData?: { platform: string } }).userAgentData?.platform;
    const android = platform === "Android" || /\bAndroid\b/i.test(navigator.userAgent);
    operation.current = "connecting";
    setBusy("connecting");
    setNotice(null);
    try {
      const provider = await adapter.choose();
      if (adapterRef.current !== adapter) return;
      // Chrome also returns an empty selection when it opens Android Settings.
      if (!provider) {
        if (android) setNotice({ severity: "info", message: `No USB/DAC selected. ${androidPermissionHint}` });
        return;
      }
      const client = provider === "moondrop" ? moondropRef.current : tanchjimRef.current;
      if (!client) throw new Error("The device connection is not ready. Please reload and try again.");
      const connected = await client.connect();
      if (!connected) return;
      if (adapterRef.current !== adapter) {
        await client.disconnect().catch(() => {});
        return;
      }
      activeProvider.current = provider;
      setDevice(connected);
      setSlot(connected.slots[0]?.id);
      return connected;
    } catch (error) {
      if (isPickerCancelled(error)) return;
      const cause = error instanceof HidError || error instanceof TanchjimHidError ? error.cause : error;
      if (android && cause instanceof Error && cause.name === "NotAllowedError") {
        setNotice({ severity: "info", message: androidPermissionHint });
        return;
      }
      if (android && error instanceof Error && error.name === "NotSupportedError") {
        reportError(new Error(androidRequirements));
        return;
      }
      if ((error instanceof HidError || error instanceof TanchjimHidError) && (error.code === "UNSUPPORTED_DEVICE" || error.code === "EXPERIMENTAL_DEVICE")) setSupportListOpen(true);
      reportError(deviceEQError(error));
    } finally {
      if (!activeProvider.current) adapter.clear();
      operation.current = null;
      setBusy(null);
    }
  }, [reportError]);

  const disconnect = useCallback(() => run("disconnecting", async (client, provider) => {
    await client.disconnect();
    if (activeProvider.current === provider) resetConnection();
  }), [resetConnection, run]);

  const readConfig = useCallback(() => run("loading", async (client) => {
    const loaded = await client.readConfig();
    if (activeProvider.current === "moondrop" && (moondropRef.current !== client || !client.connected)) return;
    if (activeProvider.current === "tanchjim" && (tanchjimRef.current !== client || !client.connected)) return;
    if (!activeProvider.current) return;
    // The active preset may be read-only. Keep the selected write slot.
    setNotice({ severity: "success", message: "Load EQ successful." });
    return { ...loaded, filters: loaded.filters.map((filter): Filter => ({ type: filter.type ?? "PK", freq: filter.freq, gain: filter.gain, q: filter.q, disabled: filter.disabled })) };
  }), [run]);

  const writeConfig = useCallback((filters: Filter[]) => run("saving", async (client, provider) => {
    const current = provider === "moondrop" ? moondropRef.current?.device : tanchjimRef.current?.device;
    if (!current) throw new Error("Connect a device before saving EQ.");
    const prepared = deviceEQConfig(filters, current, preamp);
    const result = await client.writeConfig({ filters: [...prepared.filters], globalGain: prepared.globalGain }, { slot, verify: false });
    if (activeProvider.current === provider) setNotice({ severity: "success", message: "Save EQ successful." });
    return result;
  }), [preamp, run, slot]);

  return { supported: nativeHid !== null, device, busy, notice, clearNotice, slot, setSlot, supportListOpen, setSupportListOpen, getDevice, connect, disconnect, readConfig, writeConfig };
}
