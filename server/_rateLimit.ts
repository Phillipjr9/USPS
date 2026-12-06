import { createHash } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { query } from "./_db.js";

const WINDOW_SECONDS = 15 * 60;

/** Atomic fixed-window counter in Postgres, shared across cold instances. */
export async function consumeAttempt(scope: string, identity: string, limit: number): Promise<number> {
  const key = createHash("sha256").update(`${scope}:${identity}`).digest("hex");
  const rows = await query<{ attempts: number; retry_after: number }>(
    `insert into auth_rate_limits (key, attempts, expires_at)
     values ($1, 1, now() + interval '15 minutes')
     on conflict (key) do update set
       attempts = case when auth_rate_limits.expires_at <= now() then 1
                       else least(auth_rate_limits.attempts + 1, 1000000) end,
       expires_at = case when auth_rate_limits.expires_at <= now()
                         then now() + interval '15 minutes' else auth_rate_limits.expires_at end
     returning attempts, greatest(1, ceil(extract(epoch from (expires_at - now()))))::int as retry_after`,
    [key]
  );
  return rows[0].attempts > limit ? rows[0].retry_after || WINDOW_SECONDS : 0;
}

/** Vercel overwrites this header; do not trust arbitrary X-Forwarded-For. */
export function clientAddress(req: VercelRequest): string {
  const forwarded = req.headers["x-vercel-forwarded-for"];
  return (process.env.VERCEL && typeof forwarded === "string" ? forwarded.split(",")[0].trim() : req.socket?.remoteAddress) || "unknown";
}

export async function allowAuthAttempt(
  req: VercelRequest,
  res: VercelResponse,
  scope: string,
  identity: string
): Promise<boolean> {
  // Bound requests by source before creating per-account entries.
  let retry = await consumeAttempt(`${scope}:ip`, clientAddress(req), 60);
  if (!retry) retry = await consumeAttempt(`${scope}:account`, identity, 10);
  if (!retry) return true;
  res.setHeader("Retry-After", String(retry));
  res.status(429).json({ error: "Too many attempts. Please try again in 15 minutes." });
  return false;
}
