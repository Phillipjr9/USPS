import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import type { VercelRequest, VercelResponse } from "@vercel/node";

// Exercise the actual Postgres schema, counters and auth SQL in an isolated
// in-memory database. No production database or network access is used.
const state = vi.hoisted(() => ({ db: null as unknown as PGlite }));
vi.mock("../server/_db.js", async (original) => {
  const actual = await original<typeof import("../server/_db.js")>();
  return {
    ...actual,
    ensureSchema: async () => {},
    query: async (sql: string, params: unknown[] = []) => (await state.db.query(sql, params)).rows,
  };
});

import { SCHEMA, ensureBootstrapAdmin, query } from "../server/_db.js";
import { hashPassword, verifyPassword } from "../server/_password.js";
import { consumeAttempt, clientAddress } from "../server/_rateLimit.js";
import login from "../server/auth/login.js";
import register from "../server/auth/register.js";
import profile from "../server/profile.js";
import tracking from "../server/track/[tracking].js";
import apiHandler from "../api/index.ts";
import holdHandler from "../server/holds/index.js";
import releaseHandler from "../server/holds/[id].js";
import shipmentList from "../server/shipments/index.js";
import shipmentDetail from "../server/shipments/[tracking].js";
import activityHandler from "../server/admin/activity.js";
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
  vi.spyOn(console, "error").mockImplementation(() => {});
  await state.db.exec("truncate users, sessions, shipments, holds, auth_rate_limits, admin_activity restart identity cascade");
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });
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
  req.url = `/api/delivery/${TRACKING}`;
  req.query.tracking = TRACKING;
  const { res, result } = response();
  await apiHandler(req, res);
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
    const log = await query<{ action: string }>("select action from admin_activity order by id");
    expect(log.map((row) => row.action)).toEqual(["hold.placed", "hold.released"]);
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


const ADDRESS = { name: "Sample Person", company: "Example", street: "100 Example Lane", city: "Austin", state: "TX", zip: "78701" };
const newShipment = () => ({ tracking: TRACKING, service: "Priority Mail®", from: ADDRESS, to: { ...ADDRESS, city: "Boston", state: "MA", zip: "02108" }, weightLbs: 2, price: 13, scans: [], isTest: true });
async function createAuditedShipment() {
  const req = await signedInRequest(newShipment());
  req.method = "POST";
  const result = response();
  await shipmentList(req, result.res);
  expect(result.result.code).toBe(201);
  return req;
}
function editRequest(cookie: string | undefined, overrides: Record<string, unknown> = {}) {
  const req = request({ action: "edit", from: { ...ADDRESS, street: "200 Example Lane" }, to: ADDRESS, weightLbs: 3.5, eta: null, expectedRevision: 1, ...overrides }, "PATCH");
  req.headers.cookie = cookie;
  req.query.tracking = TRACKING;
  return req;
}
describe("audited shipment administration", () => {
  it("logs creation using the authenticated actor and preserves TEST on edits", async () => {
    const req = await createAuditedShipment();
    const changed = response();
    await shipmentDetail(editRequest(req.headers.cookie), changed.res);
    expect(changed.result.code).toBe(200);
    expect(changed.result.body.shipment).toMatchObject({ isTest: true, weightLbs: 3.5, revision: 2, price: 13 });
    expect(changed.result.body.shipment.date).toBeTruthy();
    const events = await query<{ action: string; actor: string; details: any }>("select * from admin_activity order by id");
    expect(events.map((event) => event.action)).toEqual(["shipment.created", "shipment.edited"]);
    expect(events[1].actor).toBe("owner@example.com");
    expect(events[1].details.before.weightLbs).toBe(2);
    expect(events[1].details.after.weightLbs).toBe(3.5);
    expect(events[1].details.before.from.street).toBe("100 Example Lane");
    expect(events[1].details.after.from.street).toBe("200 Example Lane");
  });
  it("rejects stale edits without creating a misleading audit event", async () => {
    const req = await createAuditedShipment();
    await shipmentDetail(editRequest(req.headers.cookie), response().res);
    const stale = response();
    await shipmentDetail(editRequest(req.headers.cookie, { weightLbs: 5 }), stale.res);
    expect(stale.result.code).toBe(409);
    expect(await query("select * from admin_activity where action = 'shipment.edited'")).toHaveLength(1);
    expect((await query<{ weight_lbs: string }>("select weight_lbs from shipments"))[0].weight_lbs).toBe("3.50");
  });
  it.each([
    { isTest: false }, { tracking: "CHANGED" }, { service: "Other" }, { price: 0 },
    { from: { ...ADDRESS, zip: "bad" } }, { weightLbs: -1 }, { weightLbs: 71 }, { eta: "not-a-date" },
  ])("rejects disallowed or invalid edits: %j", async (overrides) => {
    const req = await createAuditedShipment();
    const changed = response();
    await shipmentDetail(editRequest(req.headers.cookie, overrides), changed.res);
    expect(changed.result.code).toBe(400);
    expect(await query("select * from admin_activity where action = 'shipment.edited'")).toHaveLength(0);
  });
  it("rolls back the shipment edit if its audit insert fails", async () => {
    const req = await createAuditedShipment();
    await query("alter table admin_activity add constraint test_fail_audit check (action <> 'shipment.edited')");
    try {
      const changed = response();
      await shipmentDetail(editRequest(req.headers.cookie), changed.res);
      expect(changed.result.code).toBe(500);
      const [row] = await query<{ weight_lbs: string; revision: number }>("select weight_lbs, revision from shipments");
      expect(row.weight_lbs).toBe("2.00");
      expect(row.revision).toBe(1);
    } finally {
      await query("alter table admin_activity drop constraint test_fail_audit");
    }
  });
  it("records status changes and keeps the trail after shipment deletion", async () => {
    const req = await createAuditedShipment();
    req.method = "PATCH";
    req.query.tracking = TRACKING;
    req.body = { status: "Accepted", scans: [], expectedRevision: 1 };
    const updated = response();
    await shipmentDetail(req, updated.res);
    expect(updated.result.code).toBe(200);
    req.method = "DELETE";
    const deleted = response();
    await shipmentDetail(req, deleted.res);
    expect(deleted.result.code).toBe(200);
    expect(await query("select * from shipments")).toHaveLength(0);
    const rows = await query<{ action: string; details: any }>("select action, details from admin_activity order by id");
    expect(rows.map((event) => event.action)).toEqual(["shipment.created", "shipment.status_changed", "shipment.deleted"]);
    expect(rows[1].details).toMatchObject({ before: "Label Created", after: "Accepted" });
  });
  it("marks older generated samples during migration without changing ordinary shipments", async () => {
    const data = newShipment();
    await query(`insert into shipments(tracking, service, from_address, to_address, weight_lbs, price)
      values ('OLDTEST', 'Priority Mail', $1::jsonb, $1::jsonb, 1, 5), ('ORDINARY', 'Priority Mail', $2::jsonb, $2::jsonb, 1, 5)`,
      [JSON.stringify({ ...data.from, name: "TEST Jordan Ellis", company: "TEST — Sample Goods (Sender)" }), JSON.stringify(ADDRESS)]);
    await state.db.exec(SCHEMA);
    const rows = await query<{ tracking: string; is_test: boolean }>("select tracking, is_test from shipments order by tracking");
    expect(rows).toEqual([{ tracking: "OLDTEST", is_test: true }, { tracking: "ORDINARY", is_test: false }]);
  });
  it("keeps audit and shipment directories admin-only", async () => {
    const req = await signedInRequest({});
    await query("update users set role = 'customer'");
    req.method = "GET";
    const audit = response(), list = response();
    req.url = "/api/admin/activity";
    await apiHandler(req, audit.res);
    req.url = "/api/shipments";
    await apiHandler(req, list.res);
    expect(audit.result.code).toBe(403);
    expect(list.result.code).toBe(403);
  });
  it("filters activity and paginates without duplicate events", async () => {
    const req = await signedInRequest({});
    req.method = "GET";
    await query(`insert into admin_activity(actor, action, tracking) select 'admin@example.com', 'shipment.created', $1 from generate_series(1, 55)`, [TRACKING]);
    await query("insert into admin_activity(actor, action, tracking) values ('other@example.com','shipment.created','OTHER')");
    req.query.tracking = "9400 5483 1381 3152 3762 23";
    const first = response();
    await activityHandler(req, first.res);
    expect(first.result.code).toBe(200);
    expect(first.result.body.events).toHaveLength(50);
    req.query.before = first.result.body.nextCursor;
    const second = response();
    await activityHandler(req, second.res);
    expect(second.result.body.events).toHaveLength(5);
    expect(second.result.body.nextCursor).toBeNull();
    expect(new Set([...first.result.body.events, ...second.result.body.events].map((event) => event.id)).size).toBe(55);
  });
});

describe("international shipment persistence", () => {
  it.each([
    { country: "CA", city: "Toronto", state: "ON", zip: "M5V 3A8" },
    { country: "GB", city: "London", state: "", zip: "SW1A 1AA" },
  ])("creates, publicly tracks and audits edits to $country addresses", async (destination) => {
    const req = await signedInRequest({ ...newShipment(), from: { ...ADDRESS, country: "US" }, to: { ...ADDRESS, ...destination }, eta: null });
    req.method = "POST";
    const created = response();
    await shipmentList(req, created.res);
    expect(created.result.code).toBe(201);
    expect(created.result.body.shipment.to).toMatchObject(destination);
    const tracked = await publicLookup();
    expect(tracked.code).toBe(200);
    expect(tracked.body.shipment.to).toMatchObject(destination);
    expect(tracked.body.shipment.eta).toBeNull();
    const updated = response();
    await shipmentDetail(editRequest(req.headers.cookie, {
      from: { ...ADDRESS, ...destination }, to: { ...ADDRESS, country: "US" },
    }), updated.res);
    expect(updated.result.code).toBe(200);
    const events = await query<{ details: any }>("select details from admin_activity where action = 'shipment.edited'");
    expect(events[0].details.before.to.country).toBe(destination.country);
    expect(events[0].details.after.from.country).toBe(destination.country);
    expect((await publicLookup()).body.shipment.from).toMatchObject(destination);
  });
  it("rejects a Canadian address with a US ZIP without writing a shipment or audit event", async () => {
    const req = await signedInRequest({ ...newShipment(), to: { ...ADDRESS, country: "CA", state: "ON" } });
    req.method = "POST";
    const result = response();
    await shipmentList(req, result.res);
    expect(result.result.code).toBe(400);
    expect(await query("select * from shipments")).toHaveLength(0);
    expect(await query("select * from admin_activity")).toHaveLength(0);
  });
});

describe("new shipment public lookup routes", () => {
  it("immediately finds a created shipment anonymously through the browser delivery URL and the legacy alias", async () => {
    const create = await signedInRequest(newShipment());
    create.method = "POST";
    create.url = "/api/shipments";
    const saved = response();
    await apiHandler(create, saved.res);
    expect(saved.result.code).toBe(201);
    for (const path of ["delivery", "track"]) {
      const lookup = request({}, "GET");
      // No session cookie; path wins over a spoofed query parameter.
      lookup.url = `/api/${path}/${TRACKING}`;
      lookup.query.tracking = "not-the-created-number";
      const found = response();
      await apiHandler(lookup, found.res);
      expect(found.result.code).toBe(200);
      expect(found.result.body.shipment.tracking).toBe(saved.result.body.shipment.tracking);
      expect(found.result.body.shipment.to).toEqual(newShipment().to);
      expect(found.result.body.hold).toBeNull();
      expect(found.result.headers["Cache-Control"]).toBe("no-store");
    }
    expect(await query("select * from shipments")).toHaveLength(1);
    expect(await query("select * from admin_activity where action = 'shipment.created'")).toHaveLength(1);
  });
});
