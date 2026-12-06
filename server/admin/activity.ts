import type { VercelRequest, VercelResponse } from "@vercel/node";
import { ensureSchema, query } from "../_db.js";
import { fail, requireAdmin } from "../_auth.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return void res.status(405).json({ error: "Method not allowed." });
  try {
    await ensureSchema();
    await requireAdmin(req);
    const tracking = String(req.query.tracking ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    const before = String(req.query.before ?? "");
    if (before && (!/^\d{1,19}$/.test(before) || BigInt(before) > 9223372036854775807n)) return void res.status(400).json({ error: "Invalid page cursor." });
    const rows = await query<{ id: string; actor: string; action: string; tracking: string; details: unknown; created_at: string }>(
      `select id::text, actor, action, tracking, details, created_at from admin_activity
       where ($1 = '' or regexp_replace(upper(tracking), '[^A-Z0-9]', '', 'g') = $1)
         and ($2::bigint is null or id < $2::bigint)
       order by admin_activity.id desc limit 51`, [tracking, before || null]
    );
    const events = rows.slice(0, 50).map((row) => ({
      id: row.id, actor: row.actor, action: row.action, tracking: row.tracking,
      details: row.details, createdAt: new Date(row.created_at).toISOString(),
    }));
    res.status(200).json({ events, nextCursor: rows.length > 50 ? events[49].id : null });
  } catch (err) {
    fail(res, err);
  }
}
