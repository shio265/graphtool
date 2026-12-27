import { isSupported, type HidAccess, type HidDevice } from "@shio265/moondrop-hid";
import { getDeviceVendorIds, selectDeviceInterface } from "./device-support";

export function getBrowserHid(): HidAccess | null {
  if (!globalThis.isSecureContext) return null;
  const hid = (navigator as Navigator & { hid?: HidAccess }).hid;
  if (!hid || !isSupported(hid)) return null;
  // A page's Permissions-Policy can block WebHID even when the API exists.
  const policy = (document as Document & { featurePolicy?: { allowsFeature(name: string): boolean } }).featurePolicy;
  return policy?.allowsFeature("hid") === false ? null : hid;
}

function sdkDevice(raw: HidDevice, model: string): HidDevice {
  if (raw.productName === model) return raw;
  // HIDDevice.productName is read-only. Forward calls to the real device so
  // browser methods and getters retain their native receiver.
  return {
    productName: model, vendorId: raw.vendorId, productId: raw.productId,
    get collections() { return raw.collections; },
    get opened() { return raw.opened; },
    open: () => raw.open(),
    close: () => raw.close(),
    sendReport: (id, data) => raw.sendReport(id, data),
    addEventListener: (type, listener) => raw.addEventListener(type, listener),
    removeEventListener: (type, listener) => raw.removeEventListener(type, listener),
  };
}

export function createDeviceHid(native: HidAccess) {
  let selected: { raw: HidDevice; device: HidDevice } | null = null;
  const listeners = new Set<(event: { device: HidDevice }) => void>();

  // Both SDKs compare device objects by identity. Expose only the selected
  // interface, and only while the browser still grants access to it.
  const hid: HidAccess = {
    requestDevice: async () => selected ? [selected.device] : [],
    getDevices: async () => {
      const granted = await native.getDevices();
      return selected && granted.includes(selected.raw) ? [selected.device] : [];
    },
    addEventListener: (_, listener) => listeners.add(listener),
    removeEventListener: (_, listener) => listeners.delete(listener),
  };

  return {
    hid,
    async choose() {
      const filters = getDeviceVendorIds().map((vendorId) => ({ vendorId }));
      const devices = await native.requestDevice({ filters });
      if (!devices.length) return null;
      const match = selectDeviceInterface(devices);
      if (!match) throw new Error(`${devices[0].productName || "This device"} is not supported. See Support list for compatible USB/DAC models.`);
      selected = { raw: match.device, device: sdkDevice(match.device, match.model) };
      return match.provider;
    },
    handleDisconnect(raw: HidDevice) {
      if (selected?.raw !== raw) return false;
      const { device } = selected;
      selected = null;
      for (const listener of listeners) listener({ device });
      return true;
    },
    clear() { selected = null; },
  };
}
