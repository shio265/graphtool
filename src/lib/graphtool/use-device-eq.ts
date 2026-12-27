"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient as createMoondropClient, HidError, type Client, type HidDevice, type Slot } from "@shio265/moondrop-hid";
import { createClient as createTanchjimClient, TanchjimHidError, type TanchjimHidClient } from "@shio265/tanchjim-hid";
import { frequencies } from "./config";
import { deviceEQConfig, deviceEQError, sameDeviceEQFilters, type EQDevice } from "./device-eq";
import { createDeviceHid, getBrowserHid, isIOSDevice, type BrowserHid } from "./device-hid";
import { canReadDeviceEQ, type DeviceProvider } from "./device-support";
import { calculatePreamp } from "./equalizer";
import type { Filter } from "./types";

type DeviceOperation = "connecting" | "loading" | "saving" | "disconnecting";
type DeviceEQNotice = { severity: "success" | "error" | "info"; message: string };
type EQSnapshot = { filters: Filter[]; globalGain?: number; writeSlot?: number };
type PendingSave = { device: EQDevice; slot: Slot; filters: Filter[]; config: ReturnType<typeof deviceEQConfig> };

const androidRequirements = "WebHID requires Android 17+ and Chrome 158+. Open this page directly in Chrome. Android WebView is unsupported.";
const androidPermissionHint = "Check Chrome’s HID permission in Android Settings → Apps → Special app access. Then tap Connect USB/DAC again.";

function isPickerCancelled(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && (error.name === "NotFoundError" || error.name === "AbortError");
}

export function useDeviceEQ(reportError: (error: unknown) => void, filters: Filter[]) {
  const iosCheck = useRef<Promise<boolean> | null>(null);
  const [showPanel, setShowPanel] = useState(false);
  const [browser, setBrowser] = useState<BrowserHid | null>(null);
  const nativeHid = browser?.hid;
  const moondropRef = useRef<Client | null>(null);
  const tanchjimRef = useRef<TanchjimHidClient | null>(null);
  const adapterRef = useRef<ReturnType<typeof createDeviceHid> | null>(null);
  const activeProvider = useRef<DeviceProvider | null>(null);
  const operation = useRef<DeviceOperation | null>(null);
  const [device, setDevice] = useState<EQDevice | null>(null);
  const [busy, setBusy] = useState<DeviceOperation | null>(null);
  const [notice, setNotice] = useState<DeviceEQNotice | null>(null);
  const [slot, setSlot] = useState<number | undefined>();
  const [supportListOpen, setSupportListOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<EQSnapshot | null>(null);
  const [pendingSave, setPendingSave] = useState<PendingSave | null>(null);
  const hasFilters = Array.isArray(filters) && filters.length > 0;
  const matching = hasFilters && snapshot && sameDeviceEQFilters(filters, snapshot.filters) ? snapshot : null;
  const preamp = useMemo(() => hasFilters ? matching?.globalGain ?? calculatePreamp(filters, frequencies) : 0, [filters, hasFilters, matching]);
  const canLoad = canReadDeviceEQ(device);
  const writeSlot = device?.slots.find((item) => item.id === slot);

  // Hide the panel until iOS is ruled out. Other browsers can still use the support list.
  useEffect(() => {
    let cancelled = false;
    iosCheck.current ??= isIOSDevice(navigator);
    void iosCheck.current.then(async (ios) => {
      if (cancelled || ios) return;
      setShowPanel(true);
      const access = await getBrowserHid();
      if (!cancelled) setBrowser(access);
    });
    return () => { cancelled = true; };
  }, []);

  const resetConnection = useCallback(() => {
    adapterRef.current?.clear();
    activeProvider.current = null;
    setDevice(null);
    setSlot(undefined);
    setSnapshot(null);
    setPendingSave(null);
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
      // A failed transfer may already have applied some bands. Allow a restore of the previous EQ.
      if (name === "saving") setSnapshot((last) => last && { ...last, writeSlot: undefined });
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
    const android = browser?.android;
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
      setSnapshot(null);
      setPendingSave(null);
      return connected;
    } catch (error) {
      if (isPickerCancelled(error)) return;
      const cause = error instanceof HidError || error instanceof TanchjimHidError ? error.cause : error;
      if (android && cause instanceof Error && cause.name === "NotAllowedError") {
        setNotice({ severity: "info", message: androidPermissionHint });
        return;
      }
      if (android && cause instanceof Error && cause.name === "NotSupportedError") {
        setBrowser(null);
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
  }, [browser, reportError]);

  const disconnect = useCallback(() => run("disconnecting", async (client, provider) => {
    await client.disconnect();
    if (activeProvider.current === provider) resetConnection();
  }), [resetConnection, run]);

  const readConfig = useCallback(() => run("loading", async (client) => {
    if (!canReadDeviceEQ(client.device)) throw new Error("This device does not support reading EQ.");
    const loaded = await client.readConfig();
    if (activeProvider.current === "moondrop" && (moondropRef.current !== client || !client.connected)) return;
    if (activeProvider.current === "tanchjim" && (tanchjimRef.current !== client || !client.connected)) return;
    if (!activeProvider.current) return;
    const bands = loaded.filters.map((filter): Filter => ({ type: filter.type ?? "PK", freq: filter.freq, gain: filter.gain, q: filter.q, disabled: filter.disabled }));
    // Loading a read-only preset must neither select it for writing nor implicitly copy it to Custom.
    setSnapshot({ filters: bands, globalGain: loaded.globalGain, writeSlot: slot });
    setNotice({ severity: "success", message: "Load EQ successful." });
    return bands;
  }), [run, slot]);

  const requestSave = () => {
    if (!hasFilters || !writeSlot || !device || device !== getDevice() || operation.current) return;
    if (matching && matching.writeSlot === slot) {
      setNotice({ severity: "info", message: "EQ unchanged. Nothing was written to the device." });
      return;
    }
    try {
      const config = deviceEQConfig(filters, device, preamp);
      setNotice(null);
      setPendingSave({ device, slot: writeSlot, filters, config });
    } catch (error) {
      setNotice({ severity: "error", message: `Save EQ failed. ${deviceEQError(error).message}` });
    }
  };

  // A delayed import or a new connection invalidates the configuration shown for confirmation.
  const pending = pendingSave && pendingSave.device === device && pendingSave.slot.id === slot && pendingSave.filters === filters ? pendingSave : null;
  const cancelSave = () => setPendingSave(null);
  const confirmSave = () => {
    cancelSave();
    if (!pending || getDevice() !== pending.device) return;
    return run("saving", async (client) => {
      const result = await client.writeConfig(pending.config, { slot: pending.slot.id, verify: false });
      if (getDevice() !== pending.device) return;
      setSnapshot({ filters, globalGain: preamp, writeSlot: result.slot });
      setNotice({ severity: "success", message: "Save EQ successful." });
    });
  };

  return {
    showPanel, supported: !!nativeHid, device, busy, notice, clearNotice, slot, setSlot, supportListOpen, setSupportListOpen, getDevice, connect, disconnect,
    canLoad, readConfig, preamp, canSave: hasFilters && !!writeSlot, requestSave, saveTarget: pending?.slot, cancelSave, confirmSave,
  };
}
