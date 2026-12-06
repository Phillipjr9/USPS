import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupTracking } from "../src/lib/trackingLookup";

const shipment = {
  tracking: "9400548313813152376223",
  service: "Priority Mail",
  from: { city: "Austin", state: "TX", zip: "78701" },
  to: { city: "Boston", state: "MA", zip: "02108" },
  weightLbs: 1,
  price: 10,
  status: "Label Created",
  scans: [],
  createdAt: Date.now(),
  createdBy: "owner@example.com",
};
function respond(data: unknown, status = 200) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(data), { status })));
}
afterEach(() => vi.unstubAllGlobals());

describe("public tracking lookup", () => {
  it("does not turn a legacy null response into simulated events", async () => {
    respond({ shipment: null, hold: null });
    await expect(lookupTracking(shipment.tracking)).rejects.toMatchObject({ status: 404 });
  });
  it("surfaces server not-found responses", async () => {
    respond({ error: "Tracking number not found." }, 404);
    await expect(lookupTracking(shipment.tracking)).rejects.toThrow("Tracking number not found");
  });
  it("does not mask database failures as tracking results", async () => {
    respond({ error: "Database unavailable." }, 503);
    await expect(lookupTracking(shipment.tracking)).rejects.toMatchObject({ status: 503 });
  });
  it("does not mask connection failures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await expect(lookupTracking(shipment.tracking)).rejects.toMatchObject({ status: 0 });
  });
  it("rejects empty input without a request", async () => {
    respond({});
    await expect(lookupTracking("  ")).rejects.toMatchObject({ status: 400 });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("uses recorded scans only and does not invent an ETA", async () => {
    respond({ shipment, hold: null });
    const result = await lookupTracking(shipment.tracking);
    expect(result.number).toBe(shipment.tracking);
    expect(result.events).toEqual([]);
    expect(result.eta).toBe("Delivery estimate not available");
    expect(result.hold).toBeNull();
  });
  it("preserves a recorded hold", async () => {
    respond({ shipment, hold: { id: "hold-test", action: "hold", reasonCode: "ADMIN_STOP", notes: "Contact support", createdAt: new Date().toISOString() } });
    const result = await lookupTracking(shipment.tracking);
    expect(result.isHeld).toBe(true);
    expect(result.hold?.notes).toBe("Contact support");
  });
});
