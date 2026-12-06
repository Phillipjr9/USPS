import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../lib/api";

const LABELS: Record<string, string> = {
  "shipment.created": "Shipment created", "shipment.edited": "Shipment details edited",
  "shipment.status_changed": "Shipment status updated", "shipment.deleted": "Shipment deleted",
  "hold.placed": "Hold or stop placed", "hold.released": "Hold released",
};
interface ActivityEvent {
  id: string; actor: string; action: string; tracking: string; details: Record<string, unknown>; createdAt: string;
}
export default function AdminActivityLog() {
  const [draft, setDraft] = useState("");
  const [tracking, setTracking] = useState("");
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const requestId = useRef(0);
  const load = async (before = "") => {
    const id = ++requestId.current;
    setBusy(true);
    setError("");
    try {
      const query = new URLSearchParams({ tracking, before });
      const result = await api<{ events: ActivityEvent[]; nextCursor: string | null }>(`/api/admin/activity?${query}`);
      if (id !== requestId.current) return;
      setEvents((old) => before ? [...old, ...result.events] : result.events);
      setCursor(result.nextCursor);
    } catch (err) {
      if (id === requestId.current) setError(errorMessage(err, "Unable to load the activity log."));
    } finally {
      if (id === requestId.current) setBusy(false);
    }
  };
  useEffect(() => {
    setEvents([]);
    setCursor(null);
    void load();
    return () => { requestId.current++; };
    // The query changes only when the admin submits the search or refreshes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracking, refresh]);
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <h3 className="text-lg font-black text-usps-darker">Admin activity log</h3>
      <p className="mt-2 text-sm text-slate-600">Who changed what and when. Logging starts with this update; earlier actions are not reconstructed. Deleted shipments keep their history. Details may contain customer addresses — admin access only.</p>
      <form onSubmit={(event) => { event.preventDefault(); setTracking(draft); setRefresh((n) => n + 1); }} className="my-5 flex flex-wrap gap-3">
        <label htmlFor="activity-tracking" className="sr-only">Filter activity by tracking number</label>
        <input id="activity-tracking" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Exact tracking number, or leave blank for all" className="min-w-0 flex-1 rounded-md border border-slate-300 px-3 py-2" />
        <button type="submit" disabled={busy} className="rounded-md bg-usps-blue px-4 py-2 font-bold text-white disabled:opacity-50">Search activity</button>
        <button type="button" disabled={busy} onClick={() => setRefresh((n) => n + 1)} className="rounded-md border border-slate-300 px-4 py-2 font-bold">Refresh activity</button>
      </form>
      {error && <p role="alert" className="mb-4 rounded bg-red-50 p-3 text-red-800">{error}</p>}
      {busy && <p role="status" className="mb-3 text-sm text-slate-500">Loading activity…</p>}
      {!busy && !error && events.length === 0 && <p className="text-sm text-slate-500">No activity matches this view.</p>}
      <ol className="divide-y divide-slate-200">
        {events.map((event) => (
          <li key={event.id} className="py-4">
            <p className="font-bold text-slate-800">{LABELS[event.action] ?? "Admin action"} <span className="ml-2 font-mono text-sm">{event.tracking}</span></p>
            <p className="mt-1 break-words text-sm text-slate-600">{event.actor} · {new Date(event.createdAt).toLocaleString()}</p>
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer font-semibold text-usps-blue">View recorded changes</summary>
              <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-xs">{JSON.stringify(event.details, null, 2)}</pre>
            </details>
          </li>
        ))}
      </ol>
      {cursor && <button type="button" disabled={busy} onClick={() => void load(cursor)} className="mt-4 rounded-lg border border-slate-300 px-4 py-2 font-bold">Load older activity</button>}
    </section>
  );
}
