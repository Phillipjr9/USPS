import type { VercelRequest, VercelResponse } from "@vercel/node";
import { ensureSchema, query } from "../_db.js";
import { fail, requireAdmin } from "../_auth.js";
import { auditedMutation } from "../_audit.js";
import { validAddress, validEta, validScans, validStatus, validWeight } from "../_shipmentValidation.js";
import { toClientShipment, type ShipmentRow } from "./index.js";

const normalize = (v: string) => v.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
const MATCH = `regexp_replace(upper(tracking), '[^A-Z0-9]', '', 'g') = $1`;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    await ensureSchema();
    const admin = await requireAdmin(req);
    res.setHeader("Cache-Control", "no-store");
    const key = normalize(String(req.query.tracking ?? ""));
    if (!key) return void res.status(400).json({ error: "Missing tracking number." });

    if (req.method === "PATCH") {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const [current] = await query<ShipmentRow>(`select * from shipments where ${MATCH}`, [key]);
      if (!current) return void res.status(404).json({ error: "Shipment not found." });
      const expected = body.expectedRevision;
      if (expected !== undefined && (!Number.isInteger(expected) || Number(expected) < 1)) {
        return void res.status(400).json({ error: "Invalid shipment revision." });
      }
      if (body.action === "edit") {
        const allowed = ["action", "from", "to", "weightLbs", "eta", "expectedRevision"];
        if (Object.keys(body).some((field) => !allowed.includes(field))) {
          return void res.status(400).json({ error: "Only addresses, weight and delivery estimate can be edited here." });
        }
        if (!Number.isInteger(expected) || !validAddress(body.from) || !validAddress(body.to)
            || !validWeight(body.weightLbs, current.service) || !validEta(body.eta)) {
          return void res.status(400).json({ error: "Check both addresses, weight and delivery estimate." });
        }
        const eta = body.eta === null ? null : new Date(body.eta as number).toISOString();
        const updated = await auditedMutation<ShipmentRow>(
          `update shipments as s set from_address = $2::jsonb, to_address = $3::jsonb,
             weight_lbs = $4, eta = $5::timestamptz, revision = s.revision + 1
           from (select id, jsonb_build_object('from', from_address, 'to', to_address,
                   'weightLbs', weight_lbs, 'eta', eta) as edit_before
                 from shipments where ${MATCH} and revision = $6 for update) as previous
           where s.id = previous.id and s.revision = $6
           returning s.*, previous.edit_before`,
          [key, JSON.stringify(body.from), JSON.stringify(body.to), body.weightLbs, eta, expected],
          admin.email, "shipment.edited",
          `jsonb_build_object('before', edit_before, 'after', jsonb_build_object('from', from_address,
             'to', to_address, 'weightLbs', weight_lbs, 'eta', eta), 'isTest', is_test)`
        );
        if (!updated.length) return void res.status(409).json({ error: "This shipment changed. Refresh the dashboard before editing again." });
        return void res.status(200).json({ shipment: toClientShipment(updated[0]) });
      }
      if (body.action !== undefined || !validStatus(body.status) || (body.scans !== undefined && !validScans(body.scans))) {
        return void res.status(400).json({ error: "Choose a valid shipment status and tracking events." });
      }
      const updated = await auditedMutation<ShipmentRow>(
        `update shipments as s set status = $2, scans = coalesce($3::jsonb, s.scans), revision = s.revision + 1
         from (select id, status as old_status from shipments where ${MATCH} and revision = $4 for update) as previous
         where s.id = previous.id and s.revision = $4 returning s.*, previous.old_status`,
        [key, body.status, body.scans === undefined ? null : JSON.stringify(body.scans), expected ?? current.revision],
        admin.email, "shipment.status_changed", "jsonb_build_object('before', old_status, 'after', status, 'isTest', is_test)"
      );
      if (!updated.length) return void res.status(409).json({ error: "This shipment changed. Refresh and try again." });
      return void res.status(200).json({ shipment: toClientShipment(updated[0]) });
    }

    if (req.method === "DELETE") {
      const deleted = await auditedMutation<ShipmentRow>(
        `delete from shipments where ${MATCH} returning *`, [key], admin.email,
        "shipment.deleted", "jsonb_build_object('isTest', is_test, 'status', status)"
      );
      if (!deleted.length) return void res.status(404).json({ error: "Shipment not found." });
      return void res.status(200).json({ ok: true });
    }
    res.status(405).json({ error: "Method not allowed." });
  } catch (err) {
    fail(res, err);
  }
}
