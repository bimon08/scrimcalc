/**
 * Normalizes and formats an Indian mobile number.
 * Input: any raw string (digits, spaces, dashes, +91 etc.)
 * Output: up to 10 digits with leading 91/0 stripped
 */
export function formatIndianPhone(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("91") && digits.length > 10) digits = digits.slice(2);
  else if (digits.startsWith("0") && digits.length > 10) digits = digits.slice(1);
  return digits.slice(0, 10);
}

/**
 * Extracts a normalized phone comparison key (last 10 digits when > 10 digits).
 * Ignores spaces, dashes, parentheses, "+91", leading "0", etc.
 * Returns "" if fewer than 7 digits so empty/short values never falsely clash.
 */
export function normalizePhoneKey(raw?: string | null): string {
  const digits = (raw ?? "").replace(/\D/g, "");
  if (digits.length < 7) return "";
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/**
 * Returns true when two phone strings represent the same phone number
 * regardless of spaces, dashes, "+91", or leading "0" prefixes.
 */
export function isSamePhone(a?: string | null, b?: string | null): boolean {
  const ka = normalizePhoneKey(a);
  const kb = normalizePhoneKey(b);
  return ka !== "" && ka === kb;
}

/**
 * Normalizes a phone string for storage on Team.phone.
 * Strips formatting; removes Indian 0091 / +91 / 0 trunk prefixes when present.
 */
export function formatStoredPhone(raw?: string | null): string | undefined {
  let digits = (raw ?? "").replace(/\D/g, "");
  if (!digits) return undefined;
  if (digits.length > 10) {
    digits = digits.replace(/^0+/, "");
  }
  if (digits.startsWith("91") && digits.length > 10) {
    const rest = digits.slice(2).replace(/^0+/, "");
    if (rest.length === 10) digits = rest;
  }
  return digits || undefined;
}

/** Formats a phone string as digits suitable for `https://wa.me/<number>`. */
export function toWhatsAppNumber(raw?: string | null): string {
  const stored = formatStoredPhone(raw);
  if (!stored) return "";
  return stored.length === 10 ? `91${stored}` : stored;
}
