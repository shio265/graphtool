"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient as createMoondropClient, HidError, type Client, type DeviceInfo, type HidAccess as MoondropHidAccess, type HidDevice as MoondropHidDevice } from "@shio265/moondrop-hid";
import { createClient as createTanchjimClient, TanchjimHidError, type ConnectedDevice, type HidAccess as TanchjimHidAccess, type TanchjimHidClient } from "@shio265/tanchjim-hid";
import { deviceEQConfig, deviceEQError } from "./device-eq";
import { getDeviceProvider, getDeviceVendorIds, type DeviceProvider } from "./device-support";
import type { Filter } from "./types";

type ActiveDevice = DeviceInfo | ConnectedDevice;
type DeviceOperation = "connecting" | "loading" | "saving" | "disconnecting";
type DeviceEQNotice = { operation: "Load" | "Save"; severity: "success" | "error" };

function isPickerCancelled(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && (error.name === "NotFoundError" || error.name === "AbortError");
}

export function useDeviceEQ(reportError: (error: unknown) => void, preamp: number) {
  const moondropRef = useRef<Client | null>(null);
  const tanchjimRef = useRef<TanchjimHidClient | null>(null);
  const nativeHidRef = useRef<MoondropHidAccess | null>(null);
  const selectedDeviceRef = useRef<MoondropHidDevice | null>(null);
  const activeProvider = useRef<DeviceProvider | null>(null);
  const deviceRef = useRef<ActiveDevice | null>(null);
  const operation = useRef<DeviceOperation | null>(null);
  const [device, setDevice] = useState<ActiveDevice | null>(null);
  const [busy, setBusy] = useState<DeviceOperation | null>(null);
  const [notice, setNotice] = useState<DeviceEQNotice | null>(null);
  const [slot, setSlot] = useState<number | undefined>();
  const [supportListOpen, setSupportListOpen] = useState(false);

  useEffect(() => {
    const nativeHid = (navigator as Navigator & { hid?: MoondropHidAccess }).hid ?? null;
    nativeHidRef.current = nativeHid;
    const selectedHid: MoondropHidAccess = {
      requestDevice: async () => selectedDeviceRef.current ? [selectedDeviceRef.current] : [],
      getDevices: async () => selectedDeviceRef.current ? [selectedDeviceRef.current] : [],
      addEventListener: (type, listener) => nativeHid?.addEventListener?.(type, listener),
      removeEventListener: (type, listener) => nativeHid?.removeEventListener?.(type, listener),
    };
    const selectedTanchjimHid: TanchjimHidAccess = {
      requestDevice: async () => selectedDeviceRef.current ? [selectedDeviceRef.current] : [],
      getDevices: async () => selectedDeviceRef.current ? [selectedDeviceRef.current] : [],
      addEventListener: (type, listener) => nativeHid?.addEventListener?.(type, listener),
      removeEventListener: (type, listener) => nativeHid?.removeEventListener?.(type, listener),
    };
    const moondrop = createMoondropClient({ hid: selectedHid }); // Experimental devices remain blocked by the SDK.
    const tanchjim = createTanchjimClient({ hid: selectedTanchjimHid });
    moondropRef.current = moondrop;
    tanchjimRef.current = tanchjim;
    const updateDevice = (next: ActiveDevice | null) => {
      deviceRef.current = next;
      setDevice(next);
    };
    const unsubscribe = moondrop.subscribe((event) => {
      if (event.type === "connected") {
        activeProvider.current = "moondrop";
        updateDevice(event.device);
        setSlot(event.device.slots[0]?.id);
        setNotice(null);
      } else if (event.type === "disconnected" && activeProvider.current === "moondrop") {
        activeProvider.current = null;
        updateDevice(null);
        setSlot(undefined);
        setNotice(null);
      }
    });
    const hid = nativeHid as (MoondropHidAccess & { addEventListener(type: "disconnect", listener: (event: { device: { vendorId: number; productId: number } }) => void): void; removeEventListener(type: "disconnect", listener: (event: { device: { vendorId: number; productId: number } }) => void): void }) | null;
    const onDisconnect = (event: { device: { vendorId: number; productId: number } }) => {
      const current = deviceRef.current;
      if (activeProvider.current === "tanchjim" && current?.vendorId === event.device.vendorId && current.productId === event.device.productId) {
        activeProvider.current = null;
        updateDevice(null);
        setSlot(undefined);
        setNotice(null);
      }
    };
    hid?.addEventListener("disconnect", onDisconnect);
    return () => {
      unsubscribe();
      hid?.removeEventListener("disconnect", onDisconnect);
      if (moondropRef.current === moondrop) moondropRef.current = null;
      if (tanchjimRef.current === tanchjim) tanchjimRef.current = null;
      if (nativeHidRef.current === nativeHid) nativeHidRef.current = null;
      selectedDeviceRef.current = null;
      activeProvider.current = null;
      deviceRef.current = null;
      void moondrop.disconnect().catch(() => {});
      void tanchjim.disconnect().catch(() => {});
    };
  }, []);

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
      if (name === "loading" || name === "saving") setNotice({ operation: name === "loading" ? "Load" : "Save", severity: "error" });
      else reportError(deviceEQError(error));
    } finally {
      const isCurrentClient = requestedProvider === "moondrop" ? moondropRef.current === client : tanchjimRef.current === client;
      if (isCurrentClient) { operation.current = null; setBusy(null); }
    }
  }, [reportError]);

  const connect = useCallback(async () => {
    const nativeHid = nativeHidRef.current;
    if (operation.current) return;
    if (globalThis.isSecureContext === false) {
      reportError(new Error("WebHID requires HTTPS or localhost."));
      return;
    }
    if (!nativeHid) {
      reportError(new Error("WebHID is not available in this browser. Try Chrome or Edge."));
      return;
    }
    operation.current = "connecting";
    setBusy("connecting");
    setNotice(null);
    try {
      const vendorIds = getDeviceVendorIds();
      const [selected] = await nativeHid.requestDevice({ filters: vendorIds.map((vendorId) => ({ vendorId })) });
      if (!selected) return;
      selectedDeviceRef.current = selected;
      const provider = getDeviceProvider(selected);
      if (!provider) throw new Error(`${selected.productName || "This device"} is not supported. See Support list for compatible USB/DAC models.`);
      const client = provider === "moondrop" ? moondropRef.current : tanchjimRef.current;
      if (!client) throw new Error("The device connection is not ready. Please reload and try again.");
      const connected = await client.connect();
      if (!connected) return;
      activeProvider.current = provider;
      deviceRef.current = connected;
      setDevice(connected);
      setSlot(connected.slots[0]?.id);
      return connected;
    } catch (error) {
      if (isPickerCancelled(error)) return;
      if ((error instanceof HidError || error instanceof TanchjimHidError) && (error.code === "UNSUPPORTED_DEVICE" || error.code === "EXPERIMENTAL_DEVICE")) setSupportListOpen(true);
      reportError(deviceEQError(error));
    } finally {
      selectedDeviceRef.current = null;
      operation.current = null;
      setBusy(null);
    }
  }, [reportError]);

  const disconnect = useCallback(() => run("disconnecting", async (client, provider) => {
    await client.disconnect();
    if (activeProvider.current === provider) {
      activeProvider.current = null;
      deviceRef.current = null;
      setDevice(null);
      setSlot(undefined);
      setNotice(null);
    }
  }), [run]);

  const readConfig = useCallback(() => run("loading", async (client) => {
    const loaded = await client.readConfig();
    if (activeProvider.current === "moondrop" && (moondropRef.current !== client || !client.connected)) return;
    if (activeProvider.current === "tanchjim" && (tanchjimRef.current !== client || !client.connected)) return;
    if (!activeProvider.current) return;
    setSlot(loaded.slot);
    setNotice({ operation: "Load", severity: "success" });
    return { ...loaded, filters: loaded.filters.map((filter): Filter => ({ type: filter.type ?? "PK", freq: filter.freq, gain: filter.gain, q: filter.q, disabled: filter.disabled })) };
  }), [run]);

  const writeConfig = useCallback((filters: Filter[]) => run("saving", async (client, provider) => {
    const current = provider === "moondrop" ? moondropRef.current?.device : tanchjimRef.current?.device;
    if (!current) throw new Error("Connect a device before saving EQ.");
    const prepared = deviceEQConfig(filters, current, preamp);
    const result = await client.writeConfig({ filters: [...prepared.filters], globalGain: prepared.globalGain }, { slot, verify: false });
    if (activeProvider.current === provider) setNotice({ operation: "Save", severity: "success" });
    return result;
  }), [preamp, run, slot]);

  return { device, busy, notice, clearNotice, slot, setSlot, supportListOpen, setSupportListOpen, getDevice, connect, disconnect, readConfig, writeConfig };
}
