export function isIOSUserAgent(userAgent: string): boolean {
  return /\b(?:iPhone|iPad|iPod|iOS|iPadOS|CriOS|FxiOS|EdgiOS)\b/i.test(userAgent)
    || (/\bMacintosh\b/i.test(userAgent) && /\bMobile\b/i.test(userAgent));
}
