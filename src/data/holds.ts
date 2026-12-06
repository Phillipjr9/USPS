import { useEffect, useSyncExternalStore } from "react";
import { api, errorMessage, type ApiError } from "../lib/api";

/* ------------------------------------------------------------------ */
/*  Reason catalog — every reason the customer will see on tracking    */
/* ------------------------------------------------------------------ */

export { HOLD_CATEGORIES, HOLD_REASONS, findReason } from "../../shared/holdReasons";
export type { HoldAction, HoldSeverity, HoldReason } from "../../shared/holdReasons";
import { findReason, holdReasonLabel, type HoldAction, type HoldSeverity } from "../../shared/holdReasons";

/* ------------------------------------------------------------------ */
/*  Store                                                             */
/* ------------------------------------------------------------------ */

export interface TrackingHold {
  id: string;
  tracking: string;
  action: HoldAction;
  reasonCode: string;
  customReason?: string;
  reasonLabel: string;
  category: string;
  severity: HoldSeverity;
  notes: string;
  createdAt: string;
  createdBy: string;
  releasedAt?: string;
  releasedBy?: string;
  releaseNote?: string;
}

/* ------------------------------------------------------------------ */
/*  Server-backed store                                                */
/* ------------------------------------------------------------------ */

/** Shape returned by /api/holds — labels are derived on the client. */
type RawHold = {
  id: string;
  tracking: string;
  action: HoldAction;
  reasonCode: string;
  customReason?: string;
  notes: string;
  createdBy: string;
  createdAt: string;
  releasedAt?: string;
  releasedBy?: string;
  releaseNote?: string;
};

let cache: TrackingHold[] = [];
const listeners = new Set<() => void>();
let hydratePromise: Promise<void> | null = null;
let lastError: string | null = null;

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Strips spaces/dashes and uppercases so lookups are forgiving. */
export function normalizeTracking(value: string): string {
  return value.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

/** Attaches the human-readable catalog entry to a stored hold. */
export function decorateHold(row: RawHold): TrackingHold {
  const reason = findReason(row.reasonCode);
  return {
    ...row,
    // A hold stored against a reason that has since been renamed still has to
    // read as customer copy — never fall back to the raw reason code.
    reasonLabel: holdReasonLabel(row.reasonCode, row.customReason),
    category: reason?.category ?? "General",
    severity: reason?.severity ?? "warning",
  };
}

export function getHolds(): TrackingHold[] {
  return cache;
}

export function holdsError(): string | null {
  return lastError;
}

/** Loads holds from the database. Safe to call repeatedly. */
export async function hydrateHolds(force = false): Promise<void> {
  if (hydratePromise && !force) return hydratePromise;
  hydratePromise = (async () => {
    try {
      const data = await api<{ holds: RawHold[] }>("/api/holds");
      cache = data.holds.map(decorateHold);
      lastError = null;
    } catch (err) {
      const status = (err as ApiError).status;
      // Anonymous visitors can't list holds; that is not an error state.
      if (status === 401 || status === 403) {
        cache = [];
        lastError = null;
      } else {
        lastError = errorMessage(err, "Unable to load holds.");
      }
    } finally {
      emit();
    }
  })();
  return hydratePromise;
}

export function findActiveHold(tracking: string): TrackingHold | undefined {
  const key = normalizeTracking(tracking);
  return cache.find((h) => h.tracking === key && !h.releasedAt);
}

export interface PlaceHoldInput {
  tracking: string;
  action: HoldAction;
  reasonCode: string;
  customReason?: string;
  notes: string;
  createdBy: string;
}

export async function placeHold(
  input: PlaceHoldInput
): Promise<{ ok: boolean; error?: string; hold?: TrackingHold }> {
  try {
    const res = await api<{ hold: RawHold }>("/api/holds", {
      method: "POST",
      body: JSON.stringify({
        tracking: normalizeTracking(input.tracking),
        action: input.action,
        reasonCode: input.reasonCode,
        customReason: input.customReason,
        notes: input.notes,
      }),
    });
    const hold = decorateHold(res.hold);
    cache = [hold, ...cache];
    emit();
    return { ok: true, hold };
  } catch (err) {
    return { ok: false, error: errorMessage(err, "Unable to place the hold.") };
  }
}

export async function releaseHold(
  id: string,
  releasedBy = "",
  note = ""
): Promise<boolean> {
  try {
    const res = await api<{ hold: RawHold }>(`/api/holds/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ releaseNote: note, releasedBy }),
    });
    const updated = decorateHold(res.hold);
    cache = cache.map((h) => (h.id === id ? updated : h));
    emit();
    return true;
  } catch {
    return false;
  }
}

export async function clearHoldForTracking(tracking: string, releasedBy = "", note = ""): Promise<boolean> {
  const active = findActiveHold(tracking);
  return active ? releaseHold(active.id, releasedBy, note) : false;
}

/** React binding — re-renders callers whenever the store changes. */
export function useHolds(): TrackingHold[] {
  const holds = useSyncExternalStore(subscribe, getHolds, getHolds);
  useEffect(() => {
    void hydrateHolds();
  }, []);
  return holds;
}

export function useActiveHold(tracking: string | null | undefined): TrackingHold | undefined {
  const holds = useHolds();
  if (!tracking) return undefined;
  const key = normalizeTracking(tracking);
  return holds.find((h) => h.tracking === key && !h.releasedAt);
}

export function formatHoldDate(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}, ${d.toLocaleTimeString(
    "en-US",
    { hour: "numeric", minute: "2-digit" }
  )}`;
}
