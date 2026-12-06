import type { VercelRequest, VercelResponse } from "@vercel/node";
import { ensureSchema, query } from "../_db.js";
import { fail, requireAdmin } from "../_auth.js";

import { auditedMutation } from "../_audit.js";
import { findReason } from "../../shared/holdReasons.js";

export type HoldRow = {
  id: string;
  tracking: string;
  action: "hold" | "stop";
  reason_code: string;
  custom_reason: string;
  notes: string;
  created_by: string;
  created_at: string;
  released_at: string | null;
  released_by: string | null;
  release_note: string | null;
};

export function toClientHold(row: HoldRow) {
  return {
    id: row.id,
    tracking: row.tracking,
    action: row.action,
    reasonCode: row.reason_code,
    customReason: row.custom_reason || "",
    notes: row.notes,
    createdBy: row.created_by,
    createdAt: new Date(row.created_at).toISOString(),
    releasedAt: row.released_at ? new Date(row.released_at).toISOString() : undefined,
    releasedBy: row.released_by ?? undefined,
    releaseNote: row.release_note ?? undefined,
  };
}

const SELECT = `select id, tracking, action, reason_code, custom_reason, notes, created_by, created_at,
                       released_at, released_by, release_note
                  from holds`;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    await ensureSchema();

    if (req.method === "GET") {
      await requireAdmin(req);
      const rows = await query<HoldRow>(`${SELECT} order by created_at desc`);
      res.status(200).json({ holds: rows.map(toClientHold) });
      return;
    }

    if (req.method === "POST") {
      const admin = await requireAdmin(req);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const tracking = String(body.tracking ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
      const action = body.action === "stop" ? "stop" : "hold";
      const reasonCode = String(body.reasonCode ?? "");
      const notes = typeof body.notes === "string" ? body.notes.trim() : "";
      const customReason = typeof body.customReason === "string" ? body.customReason.trim() : "";

      if (!tracking) return void res.status(400).json({ error: "Enter a tracking number." });
      if (!findReason(reasonCode)) return void res.status(400).json({ error: "Choose a valid hold reason." });
      if (reasonCode === "CUSTOM" && !customReason) {
        return void res.status(400).json({ error: "Enter your custom hold reason." });
      }
      if (customReason.length > 120 || notes.length > 2000) {
        return void res.status(400).json({ error: "Hold reason must be at most 120 characters and customer message at most 2000 characters." });
      }
      if (body.action !== "hold" && body.action !== "stop") {
        return void res.status(400).json({ error: "Choose hold or stop." });
      }
      const shipment = await query(
        `select id from shipments where regexp_replace(upper(tracking), '[^A-Z0-9]', '', 'g') = $1 limit 1`, [tracking]
      );
      if (!shipment.length) return void res.status(404).json({ error: "Create the shipment before placing a hold." });

      const active = await query<{ id: string }>(
        `select id from holds where tracking = $1 and released_at is null limit 1`,
        [tracking]
      );
      if (active.length > 0) {
        return void res
          .status(409)
          .json({ error: "That tracking number already has an active hold." });
      }

      const id = `hold-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const inserted = await auditedMutation<HoldRow>(
        `insert into holds (id, tracking, action, reason_code, custom_reason, notes, created_by)
         values ($1, $2, $3, $4, $5, $6, $7)
         returning id, tracking, action, reason_code, custom_reason, notes, created_by, created_at,
                   released_at, released_by, release_note`,
        [id, tracking, action, reasonCode, reasonCode === "CUSTOM" ? customReason : "", notes, admin.email],
        admin.email, "hold.placed", "jsonb_build_object('holdId', id, 'reasonCode', reason_code, 'customReason', custom_reason, 'message', notes, 'action', action)"
      );
      res.status(201).json({ hold: toClientHold(inserted[0]) });
      return;
    }

    res.status(405).json({ error: "Method not allowed." });
  } catch (err) {
    fail(res, err);
  }
}
