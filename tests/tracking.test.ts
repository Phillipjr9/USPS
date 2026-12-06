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
  vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response(JSON.stringify(data), { status })));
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
  it("uses the administrator's custom reason and message in the tracking notice and timeline", async () => {
    respond({ shipment, hold: { id: "custom-test", action: "hold", reasonCode: "CUSTOM", customReason: "Appointment confirmation needed",
      notes: "Please contact the sender.", createdAt: new Date().toISOString() } });
    const result = await lookupTracking(shipment.tracking);
    expect(result.status).toBe("On Hold");
    expect(result.hold?.reasonLabel).toBe("Appointment confirmation needed");
    expect(result.hold?.notes).toBe("Please contact the sender.");
    expect(result.events[0].desc).toContain("Appointment confirmation needed");
    expect(result.events[0].desc).toContain("Please contact the sender.");
  });
  it("never shows a raw unknown reason code", async () => {
    respond({ shipment, hold: { id: "legacy", action: "hold", reasonCode: "OLD_INTERNAL_CODE", notes: "", createdAt: new Date().toISOString() } });
    const result = await lookupTracking(shipment.tracking);
    expect(result.hold?.reasonLabel).toBe("Delivery exception");
    expect(result.events[0].desc).not.toContain("OLD_INTERNAL_CODE");
  });

});

describe("shipment lookup transport", () => {
  it("uses a same-origin delivery URL, with normalized input and fresh results", async () => {
    respond({ shipment, hold: null });
    await lookupTracking("9400 5483 1381 3152 3762 23");
    expect(fetch).toHaveBeenCalledExactlyOnceWith(`/api/delivery/${shipment.tracking}`, expect.objectContaining({
      cache: "no-store", credentials: "same-origin", signal: expect.any(AbortSignal),
    }));
  });
  it("still works when analytics-named URLs are rejected by the browser", async () => {
    const fetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("/api/track/")) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ shipment, hold: null }));
    });
    vi.stubGlobal("fetch", fetch);
    expect((await lookupTracking(shipment.tracking)).number).toBe(shipment.tracking);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("recovers from a single connection interruption", async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(new Response(JSON.stringify({ shipment, hold: null })));
    vi.stubGlobal("fetch", fetch);
    expect((await lookupTracking(shipment.tracking)).number).toBe(shipment.tracking);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("retries a transient gateway failure, but not an unknown number", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ error: "Gateway unavailable" }), { status: 502 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ shipment, hold: null })));
    vi.stubGlobal("fetch", fetch);
    expect((await lookupTracking(shipment.tracking)).number).toBe(shipment.tracking);
    expect(fetch).toHaveBeenCalledTimes(2);
    respond({ error: "Tracking number not found." }, 404);
    await expect(lookupTracking(shipment.tracking)).rejects.toMatchObject({ status: 404 });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });
  it("stops after one retry and preserves persistent connection errors", async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetch);
    await expect(lookupTracking(shipment.tracking)).rejects.toMatchObject({ status: 0 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("bounds hanging requests instead of leaving tracking stuck loading", async () => {
    vi.useFakeTimers();
    try {
      const fetch = vi.fn().mockImplementation((_path: string, init: RequestInit) => new Promise((_resolve, reject) => {
        init.signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      }));
      vi.stubGlobal("fetch", fetch);
      const result = lookupTracking(shipment.tracking);
      const assertion = expect(result).rejects.toMatchObject({ status: 408, message: "Shipment lookup timed out. Please try again." });
      await vi.advanceTimersByTimeAsync(20_250);
      await assertion;
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("destination continuity across a hold", () => {
  it("retains the recorded address before hold, during hold/stop and after release", async () => {
    const to = { name: "Recipient name", company: "Company", street: "100 Example Street", city: "Toronto", state: "ON", zip: "M5V 3A8", country: "CA" };
    const hold = { id: "continuity", action: "hold", reasonCode: "ADMIN_STOP", notes: "Contact support", createdAt: new Date().toISOString() };
    const before = { shipment: { ...shipment, to }, hold: null };
    respond(before);
    const original = await lookupTracking(shipment.tracking);
    for (const action of ["hold", "stop"]) {
      respond({ ...before, hold: { ...hold, action } });
      const held = await lookupTracking(shipment.tracking);
      expect(held.deliveryAddress).toEqual(original.deliveryAddress);
      expect(held.eta).toContain("Delayed");
      expect(held.isHeld).toBe(true);
      expect(held.deliveryAddress).not.toHaveProperty("name");
      expect(held.deliveryAddress).not.toHaveProperty("company");
    }
    respond(before);
    const released = await lookupTracking(shipment.tracking);
    expect(released.deliveryAddress).toEqual(original.deliveryAddress);
    expect(released.isHeld).toBe(false);
  });
});
