import type { VercelRequest, VercelResponse } from "@vercel/node";
import login from "./auth/login.js";
import logout from "./auth/logout.js";
import register from "./auth/register.js";
import session from "./auth/session.js";
import profile from "./profile.js";
import users from "./admin/users.js";
import activity from "./admin/activity.js";
import suggest from "./address/suggest.js";
import holds from "./holds/index.js";
import hold from "./holds/[id].js";
import shipments from "./shipments/index.js";
import shipment from "./shipments/[tracking].js";
import track from "./track/[tracking].js";
import { fail } from "./_auth.js";

type Handler = (req: VercelRequest, res: VercelResponse) => unknown;
const ROUTES: Record<string, Handler> = {
  "auth/login": login,
  "auth/logout": logout,
  "auth/register": register,
  "auth/session": session,
  "profile": profile,
  "admin/users": users,
  "admin/activity": activity,
  "address/suggest": suggest,
  "holds": holds,
  "shipments": shipments,
};

/** Dispatch by the URL pathname, never a caller-supplied query parameter.
 * Each existing handler still enforces its HTTP method and authentication.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  let segments: string[];
  try {
    const pathname = new URL(req.url ?? "/", "https://internal.invalid").pathname;
    segments = pathname.split("/").slice(1).map(decodeURIComponent);
    if (segments[segments.length - 1] === "") segments.pop();
    if (segments.some((part) => !part || /[/\\\u0000]/.test(part))) throw new Error("Invalid path");
  } catch {
    return void res.status(400).json({ error: "Invalid API path." });
  }
  if (segments.shift() !== "api") return void res.status(404).json({ error: "API route not found." });
  const route = segments.join("/");
  // Own-property lookup prevents inherited keys like constructor/toString from
  // being treated as handlers.
  let endpoint = Object.prototype.hasOwnProperty.call(ROUTES, route) ? ROUTES[route] : undefined;
  if (!endpoint && segments.length === 2) {
    const [resource, value] = segments;
    if (resource === "holds") {
      endpoint = hold;
      req.query = { ...req.query, id: value };
    } else if (resource === "shipments") {
      endpoint = shipment;
      req.query = { ...req.query, tracking: value };
    } else if (resource === "delivery" || resource === "track") {
      endpoint = track;
      req.query = { ...req.query, tracking: value };
    }
  }
  if (!endpoint) return void res.status(404).json({ error: "API route not found." });
  try {
    await endpoint(req, res);
  } catch (err) {
    fail(res, err);
  }
}
