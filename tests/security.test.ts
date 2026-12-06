import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import type { VercelRequest, VercelResponse } from "@vercel/node";

// Exercise the actual Postgres schema, counters and auth SQL in an isolated
// in-memory database. No production database or network access is used.
const state = vi.hoisted(() => ({ db: null as unknown as PGlite }));
vi.mock("../api/_db.js", async (original) => {
  const actual = await original<typeof import("../api/_db.js")>();
  return {
    ...actual,
    ensureSchema: async () => {},
    query: async (sql: string, params: unknown[] = []) => (await state.db.query(sql, params)).rows,
  };
});

import { SCHEMA, ensureBootstrapAdmin, query } from "../api/_db.js";
import { hashPassword, verifyPassword } from "../api/_password.js";
import { consumeAttempt, clientAddress } from "../api/_rateLimit.js";
import login from "../api/auth/login.js";
import register from "../api/auth/register.js";
import profile from "../api/profile.js";
import tracking from "../api/track/[tracking].js";
import holdHandler from "../api/holds/index.js";
import releaseHandler from "../api/holds/[id].js";
import { HOLD_REASONS } from "../shared/holdReasons.js";

function request(body: Record<string, unknown> = {}, method = "POST") {
  return { method, body, headers: { host: "app.example", origin: "https://app.example" }, socket: { remoteAddress: "192.0.2.1" }, query: {} } as unknown as VercelRequest;
}
function response() {
  const result = { code: 200, body: null as any, headers: {} as Record<string, unknown> };
  const res = {
    status: (code: number) => { result.code = code; return res; },
    json: (body: unknown) => { result.body = body; return res; },
    setHeader: (key: string, value: unknown) => { result.headers[key] = value; return res; },
  } as unknown as VercelResponse;
  return { res, result };
}
const PASSWORD = "test-only-original-password";
async function addUser(role = "admin") {
  const [user] = await query<{ id: string }>(
    `insert into users (email, first_name, last_name, password_hash, role) values ($1, 'Test', 'User', $2, $3) returning id`,
    ["owner@example.com", hashPassword(PASSWORD), role]
  );
  return user.id;
}
async function signedInRequest(body: Record<string, unknown>) {
  const id = await addUser();
  await query(`insert into sessions (token, user_id, expires_at) values ('first-session', $1, now() + interval '1 day'), ('other-device', $1, now() + interval '1 day')`, [id]);
  const req = request(body, "PATCH");
  req.headers.cookie = "usps_session=first-session";
  return req;
}

beforeAll(async () => {
  state.db = new PGlite();
  await state.db.exec(SCHEMA);
}, 30000);
beforeEach(async () => {
  await state.db.exec("truncate users, sessions, shipments, holds, auth_rate_limits cascade");
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await state.db.close(); });

describe("administrator bootstrap", () => {
  it("creates no default administrator without explicit credentials", async () => {
    vi.stubEnv("ADMIN_EMAIL", "");
    vi.stubEnv("ADMIN_PASSWORD", "");
    expect((await ensureBootstrapAdmin(query)).created).toBe(false);
    expect(await query("select * from users")).toHaveLength(0);
  });
  it("requires strong bootstrap credentials", async () => {
    vi.stubEnv("ADMIN_EMAIL", "owner@example.com");
    vi.stubEnv("ADMIN_PASSWORD", "short");
    await expect(ensureBootstrapAdmin(query)).rejects.toThrow("12–128");
  });
  it("creates an explicit administrator with a hashed password, never resetting it", async () => {
    vi.stubEnv("ADMIN_EMAIL", "  OWNER@example.com ");
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
    expect((await ensureBootstrapAdmin(query)).created).toBe(true);
    const [user] = await query<{ password_hash: string; role: string }>("select password_hash, role from users");
    expect(user.role).toBe("admin");
    expect(verifyPassword(PASSWORD, user.password_hash)).toBe(true);
    vi.stubEnv("ADMIN_PASSWORD", "a-different-password");
    expect((await ensureBootstrapAdmin(query)).created).toBe(false);
    expect((await query<{ password_hash: string }>("select password_hash from users"))[0].password_hash).toBe(user.password_hash);
  });
  it("public registration creates only customers, even with no existing admins", async () => {
    const { res, result } = response();
    await register(request({ email: "customer@example.com", firstName: "A", lastName: "B", password: PASSWORD, role: "admin" }), res);
    expect(result.code).toBe(201);
    expect(result.body.user.role).toBe("customer");
  });
});

describe("shared login protection", () => {
  it("allows the limit, blocks excess attempts and recovers after expiry", async () => {
    expect(await consumeAttempt("test", "identity", 2)).toBe(0);
    expect(await consumeAttempt("test", "identity", 2)).toBe(0);
    expect(await consumeAttempt("test", "identity", 2)).toBeGreaterThan(0);
    await query("update auth_rate_limits set expires_at = now() - interval '1 second'");
    expect(await consumeAttempt("test", "identity", 2)).toBe(0);
    const rows = await query<{ key: string; attempts: number }>("select key, attempts from auth_rate_limits");
    expect(rows[0].key).not.toContain("identity");
    expect(rows[0].attempts).toBe(1);
  });
  it("counts concurrent requests atomically", async () => {
    const results = await Promise.all(Array.from({ length: 15 }, () => consumeAttempt("parallel", "same", 10)));
    expect(results.filter((n) => n === 0)).toHaveLength(10);
  });
  it("does not trust an arbitrary forwarded-for header", () => {
    vi.stubEnv("VERCEL", "");
    const req = request();
    req.headers["x-forwarded-for"] = "spoofed";
    expect(clientAddress(req)).toBe("192.0.2.1");
  });
  it("returns the same error for unknown users and incorrect passwords", async () => {
    await addUser();
    const a = response(), b = response();
    await login(request({ email: "missing@example.com", password: PASSWORD }), a.res);
    await login(request({ email: "owner@example.com", password: "wrong" }), b.res);
    expect(a.result.code).toBe(401);
    expect(b.result.code).toBe(401);
    expect(a.result.body).toEqual(b.result.body);
  });
  it("blocks repeated attempts with Retry-After and no session", async () => {
    for (let n = 0; n < 10; n++) {
      await login(request({ email: "missing@example.com", password: "wrong" }), response().res);
    }
    const { res, result } = response();
    await login(request({ email: "missing@example.com", password: "wrong" }), res);
    expect(result.code).toBe(429);
    expect(Number(result.headers["Retry-After"])).toBeGreaterThan(0);
    expect(await query("select * from sessions")).toHaveLength(0);
  });
  it("still creates an HttpOnly session for valid credentials", async () => {
    await addUser();
    const { res, result } = response();
    await login(request({ email: "owner@example.com", password: PASSWORD }), res);
    expect(result.code).toBe(200);
    expect(String(result.headers["Set-Cookie"])).toContain("HttpOnly");
    expect(result.body.user.password_hash).toBeUndefined();
  });
  it("rejects malformed password hashes safely", () => {
    expect(verifyPassword("password", "bad:00")).toBe(false);
  });
});

describe("password changes", () => {
  it("requires a signed-in session", async () => {
    const { res, result } = response();
    await profile(request({ action: "change-password", currentPassword: PASSWORD, newPassword: "brand-new-strong-password" }, "PATCH"), res);
    expect(result.code).toBe(401);
  });
  it.each([
    ["wrong current password", "incorrect", "brand-new-strong-password", 400],
    ["short new password", PASSWORD, "short", 400],
    ["reused password", PASSWORD, PASSWORD, 400],
  ])("rejects %s without revoking sessions", async (_, currentPassword, newPassword, expected) => {
    const req = await signedInRequest({ action: "change-password", currentPassword, newPassword });
    const { res, result } = response();
    await profile(req, res);
    expect(result.code).toBe(expected);
    expect(await query("select * from sessions")).toHaveLength(2);
  });
  it("rejects cross-origin changes", async () => {
    const req = await signedInRequest({ action: "change-password", currentPassword: PASSWORD, newPassword: "brand-new-strong-password" });
    req.headers.origin = "https://other.example";
    const { res, result } = response();
    await profile(req, res);
    expect(result.code).toBe(403);
  });
  it("changes the hash and revokes every session atomically", async () => {
    const req = await signedInRequest({ action: "change-password", currentPassword: PASSWORD, newPassword: "brand-new-strong-password" });
    const { res, result } = response();
    await profile(req, res);
    expect(result.code).toBe(200);
    expect(await query("select * from sessions")).toHaveLength(0);
    const [row] = await query<{ password_hash: string }>("select password_hash from users");
    expect(verifyPassword("brand-new-strong-password", row.password_hash)).toBe(true);
    expect(verifyPassword(PASSWORD, row.password_hash)).toBe(false);
    expect(String(result.headers["Set-Cookie"])).toContain("Max-Age=0");
  });
});

describe("public tracking API", () => {
  it("returns 404 instead of fabricated results for unknown numbers", async () => {
    const req = request({}, "GET");
    req.query.tracking = "9400548313813152376223";
    const { res, result } = response();
    await tracking(req, res);
    expect(result.code).toBe(404);
    expect(result.body.shipment).toBeUndefined();
    expect(result.headers["Cache-Control"]).toBe("no-store");
  });
});


const TRACKING = "9400548313813152376223";
async function storedShipment() {
  await query(`insert into shipments (tracking, service, from_address, to_address, weight_lbs, price)
    values ($1, 'Priority Mail', '{}'::jsonb, '{}'::jsonb, 1, 10)`, [TRACKING]);
}
async function publicLookup() {
  const req = request({}, "GET");
  req.query.tracking = TRACKING;
  const { res, result } = response();
  await tracking(req, res);
  return result;
}

describe("held package messages", () => {
  it("migrates an existing database idempotently", async () => {
    await state.db.exec(SCHEMA);
    await state.db.exec(SCHEMA);
    expect(await query("select custom_reason from holds")).toEqual([]);
  });
  it("requires administrator access to create holds", async () => {
    const req = await signedInRequest({ tracking: TRACKING, action: "hold", reasonCode: "CUSTOM", customReason: "Review" });
    await query("update users set role = 'customer'");
    req.method = "POST";
    const { res, result } = response();
    await holdHandler(req, res);
    expect(result.code).toBe(403);
  });
  it.each([
    ["unrecognized reason", { reasonCode: "NOT_REAL" }],
    ["missing custom reason", { reasonCode: "CUSTOM", customReason: "  " }],
    ["overlong custom reason", { reasonCode: "CUSTOM", customReason: "x".repeat(121) }],
    ["overlong message", { notes: "x".repeat(2001) }],
    ["invalid action", { action: "delete" }],
  ])("rejects %s", async (_, patch) => {
    const req = await signedInRequest({ tracking: TRACKING, action: "hold", reasonCode: "ADDR_INCOMPLETE", ...patch });
    req.method = "POST";
    const { res, result } = response();
    await holdHandler(req, res);
    expect(result.code).toBe(400);
  });
  it("rejects holds for shipments not recorded here", async () => {
    const req = await signedInRequest({ tracking: TRACKING, action: "hold", reasonCode: "ADDR_INCOMPLETE" });
    req.method = "POST";
    const { res, result } = response();
    await holdHandler(req, res);
    expect(result.code).toBe(404);
  });
  it("persists a custom reason and public message, hides staff data, then clears on release", async () => {
    await storedShipment();
    const req = await signedInRequest({ tracking: "9400 5483 1381 3152 3762 23", action: "hold", reasonCode: "CUSTOM",
      customReason: "Appointment needs confirmation", notes: "Contact the sender.\nPlease confirm a delivery date." });
    req.method = "POST";
    const { res, result } = response();
    await holdHandler(req, res);
    expect(result.code).toBe(201);
    const lookup = await publicLookup();
    expect(lookup.code).toBe(200);
    expect(lookup.body.hold.customReason).toBe("Appointment needs confirmation");
    expect(lookup.body.hold.notes).toBe("Contact the sender.\nPlease confirm a delivery date.");
    expect(lookup.body.hold.createdBy).toBeUndefined();
    expect(lookup.body.hold.releasedBy).toBeUndefined();
    expect(lookup.body.hold.releaseNote).toBeUndefined();
    const duplicate = response();
    await holdHandler(req, duplicate.res);
    expect(duplicate.result.code).toBe(409);
    const releaseReq = request({ releaseNote: "Internal release note" }, "PATCH");
    releaseReq.headers.cookie = req.headers.cookie;
    releaseReq.query.id = result.body.hold.id;
    const released = response();
    await releaseHandler(releaseReq, released.res);
    expect(released.result.code).toBe(200);
    expect((await publicLookup()).body.hold).toBeNull();
  });
  it.each(HOLD_REASONS.filter((r) => r.code !== "CUSTOM").map((r) => [r.code]))("supports catalog reason %s without a message", async (reasonCode) => {
    await storedShipment();
    const req = await signedInRequest({ tracking: TRACKING, action: "hold", reasonCode });
    req.method = "POST";
    const { res, result } = response();
    await holdHandler(req, res);
    expect(result.code).toBe(201);
    expect((await publicLookup()).body.hold.reasonCode).toBe(reasonCode);
  });
});
