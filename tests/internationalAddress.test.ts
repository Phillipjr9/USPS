import { describe, expect, it } from "vitest";
import { validAddress } from "../server/_shipmentValidation";
import { normalizePostal, validPostal, isInternational, type CountryCode } from "../shared/address";
import { cityLine } from "../src/data/shipments";
import { generateSampleShipment } from "../src/data/sampleShipment";

const base = { name: "Example", company: "", street: "100 Example Lane", city: "Austin", state: "TX", zip: "78701" };
describe("country-aware shipment addresses", () => {
  it("preserves legacy US addresses without a country field", () => {
    expect(validAddress(base)).toBe(true);
    expect(cityLine(base)).toBe("Austin, TX 78701");
    expect(isInternational(base, base)).toBe(false);
  });
  it.each([
    ["US", "NY", "10001-1234"], ["CA", "ON", "m5v3a8"], ["CA", "BC", "V6B 1A1"],
    ["GB", "", "sw1a1aa"], ["GB", "Greater Manchester", "M1 1AE"], ["GB", "", "GIR 0AA"],
  ])("accepts %s region %s and postal code %s", (country, state, zip) => {
    expect(validAddress({ ...base, country, state, zip })).toBe(true);
  });
  it.each([
    { country: "FR" }, { country: "UK" }, { country: null }, { country: "constructor" },
    { country: "CA", state: "NY", zip: "M5V 3A8" }, { country: "CA", state: "ON", zip: "10001" },
    { country: "CA", state: "ON", zip: "D1D 1D1" }, { country: "GB", state: "", zip: "10001" },
    { country: "US", zip: "SW1A 1AA" }, { country: "US", state: "" },
  ])("rejects unsupported or mismatched geography %j", (patch) => {
    expect(validAddress({ ...base, ...patch })).toBe(false);
  });
  it("normalizes postcodes and displays countries without an empty-region comma", () => {
    expect(normalizePostal(" m5v3a8 ", "CA")).toBe("M5V 3A8");
    expect(normalizePostal("sw1a1aa", "GB")).toBe("SW1A 1AA");
    expect(cityLine({ ...base, country: "GB", city: "London", state: "", zip: "SW1A 1AA" })).toBe("London SW1A 1AA, United Kingdom");
  });
  it.each(["US", "CA", "GB"] as CountryCode[])("generates valid samples for selected origin/destination %s", (country) => {
    const sample = generateSampleShipment("Priority Mail®", country, country);
    for (const address of [sample.from, sample.to]) {
      expect(address.country).toBe(country);
      expect(validAddress(address)).toBe(true);
      expect(validPostal(address.zip, country)).toBe(true);
    }
    expect(isInternational(sample.from, sample.to)).toBe(country !== "US");
  });
});
