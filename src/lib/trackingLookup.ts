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

/** Only stored shipments are public tracking results. Never fabricate scans. */
export async function lookupTracking(raw: string) {
  const key = normalizeTracking(raw);
  if (!key) throw new ApiError("Enter a tracking number.", 400);
  const data = await api<ApiTrackingResponse>(`/api/track/${encodeURIComponent(key)}`);
  // Keep the null check for older API deployments during rolling releases.
  if (!data?.shipment) {
    throw new ApiError("Tracking number not found. Check the number and try again. This site only tracks shipments recorded here.", 404);
  }
  const base = trackingFromShipment(data.shipment as ShipmentRecord);
  if (data.hold) return applyHold(base, data.hold);
  return { ...base, isHeld: false as const, hold: null };
}

export type TrackingResult = Awaited<ReturnType<typeof lookupTracking>>;
