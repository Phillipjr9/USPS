import type { VercelRequest, VercelResponse } from "@vercel/node";
import { ensureSchema, query } from "../_db.js";
import {
  createSession,
  fail,
  publicUser,
  setSessionCookie,
  verifyPassword,
  type DbUser,
} from "../_auth.js";

import { allowAuthAttempt } from "../_rateLimit.js";
import { hashPassword } from "../_password.js";

// Equalize password-check work for unknown accounts. Never used for sign-in.
const DUMMY_HASH = hashPassword("unusable-login-timing-placeholder");

type UserRow = DbUser & { password_hash: string };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed." });
    return;
  }

  res.setHeader("Cache-Control", "no-store");

  try {
    await ensureSchema();

    const body = (req.body ?? {}) as Record<string, string>;
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!email || !password || email.length > 254 || password.length > 128) {
      return void res.status(400).json({ error: "Enter your email and password." });
    }

    if (!(await allowAuthAttempt(req, res, "login", email))) return;

    const rows = await query<UserRow>(
      `select id, email, first_name, last_name, phone, role, created_at, password_hash
         from users where email = $1`,
      [email]
    );

    const user = rows[0];
    const valid = verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !valid) {
      return void res.status(401).json({ error: "Invalid email or password." });
    }

    const token = await createSession(user.id);
    setSessionCookie(res, token);
    res.status(200).json({ user: publicUser(user) });
  } catch (err) {
    fail(res, err);
  }
}
