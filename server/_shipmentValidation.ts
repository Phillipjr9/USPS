import { isCountry, validPostal, validRegion } from "../shared/address.js";
const STATUSES = ["Label Created", "Accepted", "In Transit", "Out for Delivery", "Delivered"];
export function validStatus(value: unknown): boolean {
  return typeof value === "string" && STATUSES.includes(value);
}
export function validAddress(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const address = value as Record<string, unknown>;
  const country = address.country === undefined ? "US" : address.country;
  if (!isCountry(country)) return false;
  return ["name", "street", "city"].every((key) => typeof address[key] === "string" && !!address[key].trim() && address[key].length <= 200)
    && typeof address.state === "string" && validRegion(address.state, country)
    && typeof address.zip === "string" && address.zip.length <= 16 && validPostal(address.zip, country)
    && (address.company === undefined || (typeof address.company === "string" && address.company.length <= 200));
}
export function validWeight(value: unknown, service: string): boolean {
  return typeof value === "number" && Number.isFinite(value) && value >= 0.1 && value <= (service.includes("First-Class") ? 0.8 : 70);
}
export function validEta(value: unknown): boolean {
  return value === null || (typeof value === "number" && Number.isFinite(value) && value >= 0 && value < 8640000000000000);
}
export function validScans(value: unknown): boolean {
  return Array.isArray(value) && value.length <= 200 && value.every((scan) => scan && typeof scan === "object"
    && typeof scan.title === "string" && scan.title.length > 0 && scan.title.length <= 300
    && typeof scan.at === "string" && Number.isFinite(Date.parse(scan.at))
    && ["origin", "destination", "none"].includes(scan.place));
}
