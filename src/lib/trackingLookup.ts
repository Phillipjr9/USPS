import { api, ApiError } from "./api";
import { applyHold, trackingFromShipment } from "../data/content";
import { normalizeTracking, type ShipmentRecord } from "../data/shipments";

type ApiTrackingResponse = {
  shipment: (Omit<ShipmentRecord, "date"> & { date?: string }) | null;
  hold:
    | {
        id: string;
        action: "hold" | "stop";
        reasonCode: string;
        customReason?: string;
        notes: string;
        createdAt: string;
        createdBy?: string;
      }
    | null;
};

/** Shipment lookup is distinct from analytics collection. Keep the legacy
 * /api/track route server-side for old clients, but use /api/delivery here.
 * Retry only this read-only request, never shipment creation or other writes.
 */
async function loadShipment(key: string): Promise<ApiTrackingResponse> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      return await api<ApiTrackingResponse>(`/api/delivery/${encodeURIComponent(key)}`, {
        cache: "no-store",
        signal: controller.signal,
      });
    } catch (error) {
      const failure = controller.signal.aborted
        ? new ApiError("Shipment lookup timed out. Please try again.", 408)
        : error;
      const transient = failure instanceof ApiError && [0, 408, 502, 503, 504].includes(failure.status);
      if (!transient || attempt === 1) throw failure;
    } finally {
      clearTimeout(timer);
    }
    // A short pause avoids immediately repeating a transient gateway failure.
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new ApiError("Unable to load this shipment. Please try again.", 0);
}

/** Only stored shipments are public tracking results. Never fabricate scans. */
export async function lookupTracking(raw: string) {
  const key = normalizeTracking(raw);
  if (!key) throw new ApiError("Enter a tracking number.", 400);
  const data = await loadShipment(key);
  // Keep the null check for older API deployments during rolling releases.
  if (!data?.shipment) {
    throw new ApiError("Tracking number not found. Check the number and try again. This site only tracks shipments recorded here.", 404);
  }
  const base = trackingFromShipment(data.shipment as ShipmentRecord);
  if (data.hold) return applyHold(base, data.hold);
  return { ...base, isHeld: false as const, hold: null };
}

export type TrackingResult = Awaited<ReturnType<typeof lookupTracking>>;
