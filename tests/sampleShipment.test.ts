import { afterEach, describe, expect, it, vi } from "vitest";
import { generateSampleShipment } from "../src/data/sampleShipment";
import { inspectTracking } from "../src/data/tracking";

const services = ["Priority Mail Express®", "Priority Mail®", "USPS Ground Advantage®", "First-Class Mail®"];
afterEach(() => vi.restoreAllMocks());

describe("full sample shipment generation", () => {
  it.each(services)("generates complete compatible details for %s", (service) => {
    for (let i = 0; i < 50; i++) {
      const sample = generateSampleShipment(service);
      expect(sample.service).toBe(service);
      for (const address of [sample.from, sample.to]) {
        expect(address.name).toMatch(/^TEST /);
        expect(address.company).toMatch(/^TEST /);
        expect(address.street).toMatch(/Example|Sample|Demo|Test/);
        expect(address.city).not.toBe("");
        expect(address.state).toMatch(/^[A-Z]{2}$/);
        expect(address.zip).toMatch(/^\d{5}$/);
      }
      expect(sample.from.zip).not.toBe(sample.to.zip);
      expect(sample.weightLbs).toBeGreaterThanOrEqual(0.1);
      expect(sample.weightLbs).toBeLessThanOrEqual(service.includes("First-Class") ? 0.8 : 70);
      const tracking = inspectTracking(sample.tracking);
      expect(tracking.valid).toBe(true);
      expect(tracking.checkDigitOk).toBe(true);
    }
  });
  it("keeps geography tuples consistent even at random boundaries", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const first = generateSampleShipment(services[1]);
    expect(first.from).toMatchObject({ city: "Austin", state: "TX", zip: "78701" });
    expect(first.to).toMatchObject({ city: "Boston", state: "MA", zip: "02108" });
    vi.mocked(Math.random).mockReturnValue(0.999999);
    const last = generateSampleShipment(services[3]);
    expect(last.from).toMatchObject({ city: "Phoenix", state: "AZ", zip: "85004" });
    expect(last.to.zip).not.toBe(last.from.zip);
    expect(last.weightLbs).toBe(0.8);
  });
  it("varies shipment details and tracking across calls", () => {
    const samples = Array.from({ length: 20 }, () => generateSampleShipment(services[2]));
    expect(new Set(samples.map((s) => s.tracking)).size).toBe(20);
    expect(new Set(samples.map((s) => JSON.stringify(s.from))).size).toBeGreaterThan(1);
  });
});
