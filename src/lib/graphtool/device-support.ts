import { getSupportedDevices, type DeviceDescription } from "@shio265/moondrop-hid";
import { getSupportedDevices as getTanchjimDevices, type SupportedDevice } from "@shio265/tanchjim-hid";

export type DeviceSupportStatus = "Enable" | "Disable" | "Experimental";
export type DeviceProvider = "moondrop" | "tanchjim";

type DeviceSupportDescription = {
  model: string;
  slots: readonly { id: number; name: string }[];
  limits: { maxFilters: number; filterTypes: readonly string[] };
  experimental?: boolean;
};

export function deviceSupportStatus(device: DeviceSupportDescription | null): DeviceSupportStatus {
  if (!device) return "Disable";
  if (device.experimental) return "Experimental";
  return device.limits.maxFilters > 0 && device.limits.filterTypes.length > 0 && device.slots.length > 0 ? "Enable" : "Disable";
}

export function getDeviceSupportRows() {
  const devices: (DeviceDescription | SupportedDevice)[] = [...getSupportedDevices(), ...getTanchjimDevices()];
  return devices.sort((a, b) => a.model.localeCompare(b.model)).map((device) => ({
    ...device,
    status: deviceSupportStatus(device),
  }));
}

export function getDeviceVendorIds() {
  return [...new Set([...getSupportedDevices(), ...getTanchjimDevices()].flatMap((device) => device.vendorIds))];
}

export function getDeviceProvider(device: { productName: string; vendorId: number }): DeviceProvider | null {
  const normalize = (model: string) => model.trim().replace(/\s+/g, " ").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const model = normalize(device.productName);
  const tanchjimModel = model === "TANCHJIMFISSIONDSP" ? "TANCHJIMFISSION" : model;
  if (getTanchjimDevices().some((entry) => entry.vendorIds.includes(device.vendorId) && normalize(entry.model) === tanchjimModel)) return "tanchjim";
  if (getSupportedDevices().some((entry) => entry.vendorIds.includes(device.vendorId) && entry.model === device.productName)) return "moondrop";
  return null;
}
