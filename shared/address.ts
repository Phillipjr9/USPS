export const COUNTRIES = { US: "United States", CA: "Canada", GB: "United Kingdom" } as const;
export type CountryCode = keyof typeof COUNTRIES;
export function isCountry(value: unknown): value is CountryCode {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(COUNTRIES, value);
}
export function countryOf(address: { country?: CountryCode }): CountryCode {
  return address.country ?? "US";
}
export function addressLabels(country: CountryCode) {
  return {
    region: country === "CA" ? "Province / territory" : country === "GB" ? "County / region (optional)" : "State",
    postal: country === "US" ? "ZIP Code" : country === "GB" ? "Postcode" : "Postal code",
    example: country === "US" ? "10001" : country === "CA" ? "M5V 3A8" : "SW1A 1AA",
  };
}
export function normalizePostal(value: string, country: CountryCode): string {
  const compact = value.trim().toUpperCase().replace(/\s+/g, "");
  if (country === "CA" && compact.length === 6) return `${compact.slice(0, 3)} ${compact.slice(3)}`;
  if (country === "GB" && compact.length >= 5) return `${compact.slice(0, -3)} ${compact.slice(-3)}`;
  return compact;
}
export function validPostal(value: string, country: CountryCode): boolean {
  const code = normalizePostal(value, country);
  if (country === "US") return /^\d{5}(-\d{4})?$/.test(code);
  if (country === "CA") return /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z] \d[ABCEGHJ-NPRSTV-Z]\d$/.test(code);
  return /^(GIR 0AA|[A-Z]{1,2}\d[A-Z\d]? \d[ABD-HJLNP-UW-Z]{2})$/.test(code);
}
export function validRegion(value: string, country: CountryCode): boolean {
  if (country === "GB") return value.length <= 200;
  if (country === "CA") return /^(AB|BC|MB|NB|NL|NS|NT|NU|ON|PE|QC|SK|YT)$/.test(value);
  return /^[A-Z]{2}$/.test(value);
}
export function isInternational(from: { country?: CountryCode }, to: { country?: CountryCode }): boolean {
  // Domestic US rates are only applicable when BOTH endpoints are in the US.
  return countryOf(from) !== "US" || countryOf(to) !== "US";
}
