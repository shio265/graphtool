import { getSupportedDevices, type DeviceDescription, type HidDevice } from "@shio265/moondrop-hid";
import { getSupportedDevices as getTanchjimDevices, type SupportedDevice } from "@shio265/tanchjim-hid";

export type DeviceSupportStatus = "Enable" | "Disable" | "Experimental";
export type DeviceProvider = "moondrop" | "tanchjim";

const moondropDevices = getSupportedDevices();
const tanchjimDevices = getTanchjimDevices();
const devices: (DeviceDescription | SupportedDevice)[] = [...moondropDevices, ...tanchjimDevices];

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
  return [...devices].sort((a, b) => a.model.localeCompare(b.model)).map((device) => ({
    ...device,
    status: deviceSupportStatus(device),
  }));
}

export function canReadDeviceEQ(device: DeviceDescription | SupportedDevice | null) {
  return !!device?.capabilities.supportsRead && devices.some((profile) =>
    profile.model === device.model && profile.protocol === device.protocol && profile.capabilities.supportsRead);
}

export function getDeviceVendorIds() {
  return [...new Set([...moondropDevices, ...tanchjimDevices].flatMap((device) => device.vendorIds))];
}

function getDeviceProfile({ productName, vendorId }: HidDevice) {
  // Android may include the USB manufacturer in the HID name. Prefer an exact
  // model and keep the space that distinguishes DAWN PRO2 from DAWN PRO 2.
  const name = productName.trim().replace(/\s+/g, " ").toUpperCase();
  const findMoondrop = (model: string) => moondropDevices.find((entry) =>
    entry.vendorIds.includes(vendorId) && entry.model.toUpperCase() === model);
  const moondrop = findMoondrop(name) ?? (name.startsWith("MOONDROP ") && findMoondrop(name.slice("MOONDROP ".length)));
  if (moondrop) return { provider: "moondrop" as const, model: moondrop.model, protocol: moondrop.protocol };

  const normalize = (model: string) => model.replace(/[- ]/g, "");
  const alias = normalize(name).replace(/^TANCHJIMTANCHJIM/, "TANCHJIM").replace(/^TANCHJIMFISSIONDSP$/, "TANCHJIMFISSION");
  const tanchjim = tanchjimDevices.find((entry) => entry.vendorIds.includes(vendorId) && normalize(entry.model) === alias);
  if (tanchjim) return { provider: "tanchjim" as const, model: tanchjim.model, protocol: tanchjim.protocol };
  return null;
}

export function selectDeviceInterface(devices: HidDevice[]) {
  const candidates = devices.flatMap((device) => {
    const profile = getDeviceProfile(device);
    return profile ? [{ device, ...profile }] : [];
  });
  // A single DAC can expose media keys before its EQ interface. Both SDKs
  // send output report 0x4b, except for Moondrop's Conexant protocol.
  return candidates.find(({ device, protocol }) => device.collections?.some((collection) =>
    collection.outputReports?.some(({ reportId }) => reportId === (protocol === "conexant" ? 0x01 : 0x4b))))
    ?? candidates.find(({ device }) => device.collections?.some(({ usagePage }) => usagePage >= 0xff00))
    ?? candidates[0];
}
