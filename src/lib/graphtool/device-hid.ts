import { isSupported, type HidAccess, type HidDevice } from "@shio265/moondrop-hid";
import { getDeviceVendorIds, selectDeviceInterface } from "./device-support";
import { isIOSUserAgent } from "./ios";

type BrowserNavigator = Navigator & {
  hid?: HidAccess;
  brave?: unknown;
  userAgentData?: {
    platform?: string;
    mobile?: boolean;
    brands?: readonly { brand: string; version: string }[];
    getHighEntropyValues?(hints: string[]): Promise<{ platformVersion?: string }>;
  };
};

export type BrowserHid = { hid: HidAccess; android: boolean };

export async function isIOSDevice({ userAgent, platform, maxTouchPoints, userAgentData }: BrowserNavigator): Promise<boolean> {
  // iPadOS can request desktop sites with the same Macintosh UA as macOS.
  const mac = platform === "MacIntel" || /\bMacintosh\b/i.test(userAgent);
  const localIOS = isIOSUserAgent(userAgent) || isIOSUserAgent(platform) || isIOSUserAgent(userAgentData?.platform ?? "")
    || (mac && maxTouchPoints > 1);
  if (!localIOS && (userAgentData?.platform === "Android" || /\b(?:Android|Windows|X11|CrOS)\b/i.test(userAgent))) return false;

  try {
    const response = await fetch("/api/ios", { cache: "no-store", signal: AbortSignal.timeout(3000) });
    if (response.ok && (await response.json()).isIOS === true) return true;
  } catch { /* Local detection also works offline. */ }

  return localIOS;
}

async function supportsAndroidHid({ userAgent, userAgentData, brave }: BrowserNavigator) {
  // Other Android browsers and embedded WebViews can also advertise Chrome in their UA.
  if (brave || /\b(?:wv|WebView|Edg(?:A|e|iOS)?|OPR|Opera|SamsungBrowser|Firefox|Vivaldi|YaBrowser|UCBrowser|DuckDuckGo|Version)\b/i.test(userAgent)) return false;
  const brands = userAgentData?.brands;
  const chrome = brands?.find(({ brand }) => brand === "Google Chrome");
  if (brands?.length && !chrome) return false;
  const version = Number.parseInt(chrome?.version ?? userAgent.match(/\bChrome\/(\d+)/i)?.[1] ?? "", 10);
  if (!Number.isFinite(version) || version < 158) return false;

  // Chrome's reduced UA freezes Android at "10; K". Prefer the OS version hint.
  if (userAgentData?.getHighEntropyValues) {
    try {
      const { platformVersion } = await userAgentData.getHighEntropyValues(["platformVersion"]);
      if (platformVersion) return Number.parseInt(platformVersion, 10) >= 17;
    } catch { /* The browser may still provide the hint in the request headers. */ }
  }
  // Accept-CH on the page opts subsequent requests into Sec-CH-UA-Platform-Version.
  try {
    const response = await fetch("/api/android", { cache: "no-store", signal: AbortSignal.timeout(3000) });
    if (response.ok) {
      const { major } = await response.json();
      if (typeof major === "number") return major >= 17;
    }
  } catch { /* Offline and older servers can still use an explicit Android version. */ }
  return Number(userAgent.match(/\bAndroid[ /](\d+)/i)?.[1]) >= 17;
}

export async function getBrowserHid(): Promise<BrowserHid | null> {
  if (!globalThis.isSecureContext) return null;
  const { hid, userAgent, userAgentData } = navigator as BrowserNavigator;
  if (!hid || !isSupported(hid)) return null;
  // A page's Permissions-Policy can block WebHID even when the API exists.
  const policy = (document as Document & { featurePolicy?: { allowsFeature(name: string): boolean } }).featurePolicy;
  if (policy?.allowsFeature("hid") === false) return null;
  const android = userAgentData?.platform === "Android" || /\bAndroid\b/i.test(userAgent);
  if (android) {
    if (!await supportsAndroidHid(navigator)) return null;
  } else if (userAgentData?.mobile || /\bMobile\b/i.test(userAgent)) {
    return null;
  }
  return { hid, android };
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
