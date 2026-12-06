import { afterEach, describe, expect, it, vi } from "vitest";
import type { VercelRequest, VercelResponse } from "@vercel/node";

const routes = vi.hoisted(() => Object.fromEntries([
  "login", "logout", "register", "session", "profile", "users", "activity", "suggest",
  "holds", "hold", "shipments", "shipment", "track",
].map((key) => [key, vi.fn()])));
vi.mock("../server/auth/login.js", () => ({ default: routes.login }));
vi.mock("../server/auth/logout.js", () => ({ default: routes.logout }));
vi.mock("../server/auth/register.js", () => ({ default: routes.register }));
vi.mock("../server/auth/session.js", () => ({ default: routes.session }));
vi.mock("../server/profile.js", () => ({ default: routes.profile }));
vi.mock("../server/admin/users.js", () => ({ default: routes.users }));
vi.mock("../server/admin/activity.js", () => ({ default: routes.activity }));
vi.mock("../server/address/suggest.js", () => ({ default: routes.suggest }));
vi.mock("../server/holds/index.js", () => ({ default: routes.holds }));
vi.mock("../server/holds/[id].js", () => ({ default: routes.hold }));
vi.mock("../server/shipments/index.js", () => ({ default: routes.shipments }));
vi.mock("../server/shipments/[tracking].js", () => ({ default: routes.shipment }));
vi.mock("../server/track/[tracking].js", () => ({ default: routes.track }));

import handler from "../api/index.ts";
afterEach(() => { vi.clearAllMocks(); vi.restoreAllMocks(); });

function request(url: string, method = "GET", query: Record<string, string | string[]> = {}) {
  return { url, method, query, body: { example: true }, headers: { cookie: "usps_session=example" } } as unknown as VercelRequest;
}
function response() {
  const res = { setHeader: vi.fn(), status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res as unknown as VercelResponse;
}
describe("single-function API dispatcher", () => {
  it.each([
    ["/api/auth/login", "login", "POST"], ["/api/auth/logout", "logout", "POST"],
    ["/api/auth/register", "register", "POST"], ["/api/auth/session", "session", "GET"],
    ["/api/profile", "profile", "PATCH"], ["/api/admin/users", "users", "GET"],
    ["/api/admin/activity?before=100", "activity", "GET"],
    ["/api/address/suggest?q=Austin", "suggest", "GET"], ["/api/holds", "holds", "POST"],
    ["/api/shipments", "shipments", "POST"], ["/api/shipments/", "shipments", "GET"],
  ])("preserves endpoint %s", async (url, name, method) => {
    const req = request(url, method, { before: "100", q: "Austin" });
    const res = response();
    await handler(req, res);
    expect(routes[name]).toHaveBeenCalledExactlyOnceWith(req, res);
    expect(req.method).toBe(method);
    expect(req.body).toEqual({ example: true });
    expect(req.headers.cookie).toBe("usps_session=example");
    expect(req.query.before).toBe("100");
  });
  it.each([
    ["/api/delivery/9400%205483", "track", "tracking", "9400 5483"],
    ["/api/track/9400%205483", "track", "tracking", "9400 5483"],
    ["/api/shipments/94005483", "shipment", "tracking", "94005483"],
    ["/api/holds/hold-example", "hold", "id", "hold-example"],
  ])("extracts path parameters for %s without trusting query overrides", async (url, name, key, value) => {
    const req = request(url, "PATCH", { [key]: "spoofed", path: "admin/users" });
    const res = response();
    await handler(req, res);
    expect(routes[name]).toHaveBeenCalledExactlyOnceWith(req, res);
    expect(req.query[key]).toBe(value);
  });
  it.each(["/api/unknown", "/api/constructor", "/api/toString", "/api/admin/activity/extra", "/other/login"])("returns 404 for %s", async (url) => {
    const res = response();
    await handler(request(url, "GET", { path: "admin/users" }), res);
    expect(res.status).toHaveBeenCalledWith(404);
    for (const route of Object.values(routes)) expect(route).not.toHaveBeenCalled();
  });
  it.each(["/api/delivery/%", "/api/delivery/a%2Fb", "/api/track/%", "/api/track/a%2Fb", "/api/holds/a%5Cb", "/api/holds/a%00b", "/api//shipments"])("rejects malformed/ambiguous paths: %s", async (url) => {
    const res = response();
    await handler(request(url), res);
    expect(res.status).toHaveBeenCalledWith(400);
    for (const route of Object.values(routes)) expect(route).not.toHaveBeenCalled();
  });
  it("preserves method checks by passing unsupported methods to the selected handler", async () => {
    const req = request("/api/auth/login", "DELETE");
    const res = response();
    await handler(req, res);
    expect(routes.login).toHaveBeenCalledExactlyOnceWith(req, res);
  });
});
