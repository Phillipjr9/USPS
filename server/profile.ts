import type { VercelRequest, VercelResponse } from "@vercel/node";
import { ensureSchema, query } from "./_db.js";
import {
  fail, publicUser, requireUser, hashPassword, verifyPassword,
  clearSessionCookie, type DbUser,
} from "./_auth.js";
import { allowAuthAttempt } from "./_rateLimit.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "PATCH") {
    res.status(405).json({ error: "Method not allowed." });
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  try {
    await ensureSchema();
    const me = await requireUser(req);
    const body = (req.body ?? {}) as Record<string, string>;

    if (body.action === "change-password") {
      // JSON requests from the same-origin UI only; reject cross-site requests.
      const origin = req.headers.origin;
      if (req.headers["sec-fetch-site"] === "cross-site" ||
          (origin && new URL(origin).host !== req.headers.host)) {
        return void res.status(403).json({ error: "Use the account page to change your password." });
      }
      const { currentPassword, newPassword } = body;
      if (typeof currentPassword !== "string" || !currentPassword || currentPassword.length > 128 ||
          typeof newPassword !== "string" || newPassword.length < 12 || newPassword.length > 128) {
        return void res.status(400).json({ error: "Enter your current password and a new password of 12–128 characters." });
      }
      if (!(await allowAuthAttempt(req, res, "password-change", me.id))) return;
      const rows = await query<{ password_hash: string }>(`select password_hash from users where id = $1`, [me.id]);
      const oldHash = rows[0]?.password_hash;
      if (!oldHash || !verifyPassword(currentPassword, oldHash)) {
        return void res.status(400).json({ error: "Current password is incorrect." });
      }
      if (currentPassword === newPassword) {
        return void res.status(400).json({ error: "Choose a different new password." });
      }
      // One SQL statement makes password rotation and session revocation atomic.
      // Compare the old hash so concurrent changes cannot overwrite one another.
      const changed = await query<{ id: string }>(
        `with changed as (
           update users set password_hash = $2 where id = $1 and password_hash = $3 returning id
         ), revoked as (
           delete from sessions where user_id in (select id from changed)
         ) select id from changed`,
        [me.id, hashPassword(newPassword), oldHash]
      );
      if (!changed.length) return void res.status(409).json({ error: "Your password changed in another request. Sign in again." });
      clearSessionCookie(res);
      return void res.status(200).json({ ok: true });
    }

    const firstName = typeof body.firstName === "string" ? body.firstName.trim() : null;
    const lastName = typeof body.lastName === "string" ? body.lastName.trim() : null;
    const phone = typeof body.phone === "string" ? body.phone.trim() : null;

    if (firstName !== null && !firstName) {
      return void res.status(400).json({ error: "First name is required." });
    }
    if (lastName !== null && !lastName) {
      return void res.status(400).json({ error: "Last name is required." });
    }

    const rows = await query<DbUser>(
      `update users
          set first_name = coalesce($2, first_name),
              last_name  = coalesce($3, last_name),
              phone      = coalesce($4, phone)
        where id = $1
      returning id, email, first_name, last_name, phone, role, created_at`,
      [me.id, firstName, lastName, phone]
    );

    res.status(200).json({ user: publicUser(rows[0]) });
  } catch (err) {
    fail(res, err);
  }
}
