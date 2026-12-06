import type { CountryCode } from "../../shared/address";
import { generateTrackingNumber } from "./tracking";
import type { ShipmentAddress } from "./shipments";

// Geographic tuples stay together so generated ZIPs match their city/state.
// Streets, people and companies are synthetic, not deliverable address data.
const CITIES = [
  { city: "Austin", state: "TX", zip: "78701" },
  { city: "Boston", state: "MA", zip: "02108" },
  { city: "Seattle", state: "WA", zip: "98101" },
  { city: "Denver", state: "CO", zip: "80202" },
  { city: "Atlanta", state: "GA", zip: "30303" },
  { city: "Chicago", state: "IL", zip: "60601" },
  { city: "Portland", state: "OR", zip: "97205" },
  { city: "Phoenix", state: "AZ", zip: "85004" },
] as const;
const FIRST_NAMES = ["Jordan", "Morgan", "Taylor", "Casey", "Avery", "Riley", "Alex", "Jamie"];
const LAST_NAMES = ["Ellis", "Parker", "Reed", "Bennett", "Hayes", "Brooks", "Carter", "Blake"];
const STREETS = ["Example Lane", "Sample Avenue", "Demo Street", "Test Drive"];
const COMPANIES = ["Sample Goods", "Example Supply", "Demo Outfitters", "Test Trading"];
const randomIndex = (length: number) => Math.floor(Math.random() * length);
const pick = <T,>(items: readonly T[]): T => items[randomIndex(items.length)];

const INTERNATIONAL_CITIES = {
  CA: [{ city: "Toronto", state: "ON", zip: "M5V 3A8" }, { city: "Vancouver", state: "BC", zip: "V6B 1A1" }],
  GB: [{ city: "London", state: "", zip: "SW1A 1AA" }, { city: "Manchester", state: "", zip: "M1 1AE" }],
};

function address(location: { city: string; state: string; zip: string; country?: CountryCode }, role: "Sender" | "Recipient"): ShipmentAddress {
  return {
    name: `TEST ${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`,
    company: `TEST — ${pick(COMPANIES)} (${role})`,
    street: `${100 + randomIndex(8900)} ${pick(STREETS)}, Unit ${1 + randomIndex(99)}`,
    ...location,
  };
}

/** Local form-only sample data. Does not create a shipment or contact a carrier. */
export function generateSampleShipment(service: string, fromCountry: CountryCode = "US", toCountry: CountryCode = "US") {
  const origin = randomIndex(CITIES.length);
  // A nonzero offset guarantees a distinct destination without a retry loop.
  const destination = (origin + 1 + randomIndex(CITIES.length - 1)) % CITIES.length;
  return {
    from: address({ ...(fromCountry === "US" ? CITIES[origin] : pick(INTERNATIONAL_CITIES[fromCountry])), country: fromCountry }, "Sender"),
    to: address({ ...(toCountry === "US" ? CITIES[destination] : pick(INTERNATIONAL_CITIES[toCountry])), country: toCountry }, "Recipient"),
    service,
    weightLbs: service.includes("First-Class")
      ? (1 + randomIndex(8)) / 10
      : (1 + randomIndex(200)) / 10,
    tracking: generateTrackingNumber(service),
  };
}
