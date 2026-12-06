import type { VercelRequest, VercelResponse } from "@vercel/node";
import { ensureSchema, query } from "../_db.js";
import { fail } from "../_auth.js";
import { toClientShipment, type ShipmentRow } from "../shipments/index.js";
import type { HoldRow } from "../holds/index.js";

/**
 * Public tracking lookup. Returns the stored shipment (if one was created in
 * the admin dashboard) and any active hold on it. Unknown numbers return 404.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    res.status(405).json({ error: "Method not allowed." });
    return;
  }

  res.setHeader("Cache-Control", "no-store");

  try {
    await ensureSchema();

    const key = String(req.query.tracking ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    if (!key) return void res.status(400).json({ error: "Enter a tracking number." });

    const shipments = await query<ShipmentRow>(
      `select tracking, service, from_address, to_address, weight_lbs, price,
              status, scans, created_at, created_by, eta, is_test, revision
         from shipments
        where regexp_replace(upper(tracking), '[^A-Z0-9]', '', 'g') = $1
        limit 1`,
      [key]
    );

    if (!shipments[0]) {
      return void res.status(404).json({ error: "Tracking number not found. Check the number and try again. This site only tracks shipments recorded here." });
    }

    const holds = await query<HoldRow>(
      `select id, tracking, action, reason_code, custom_reason, notes, created_by, created_at,
              released_at, released_by, release_note
         from holds
        where tracking = $1 and released_at is null
        order by created_at desc
        limit 1`,
      [key]
    );

    res.status(200).json({
      shipment: shipments[0] ? toClientShipment(shipments[0]) : null,
      // Only the active customer-facing notice; never expose staff/release metadata.
      hold: holds[0] ? {
        id: holds[0].id,
        action: holds[0].action,
        reasonCode: holds[0].reason_code,
        customReason: holds[0].custom_reason || "",
        notes: holds[0].notes,
        createdAt: new Date(holds[0].created_at).toISOString(),
      } : null,
    });
  } catch (err) {
    fail(res, err);
  }
}
