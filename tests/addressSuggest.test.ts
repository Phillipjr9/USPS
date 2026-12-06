import { afterEach, describe, expect, it, vi } from "vitest";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import handler from "../server/address/suggest";

function run(query: Record<string, unknown>, method = "GET") {
  const result = { code: 200, body: null as any };
  const res = { setHeader: vi.fn(), status(code: number) { result.code = code; return this; }, json(body: unknown) { result.body = body; } } as unknown as VercelResponse;
  return handler({ method, query } as VercelRequest, res).then(() => result);
}
function mockResponse(data: unknown, ok = true) {
  const mock = vi.fn().mockResolvedValue({ ok, json: async () => data });
  vi.stubGlobal("fetch", mock);
  return mock;
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("country-filtered address providers", () => {
  it.each([
    ["US", "New York", "NY", "10001"], ["CA", "Ontario", "ON", "M5V 3A8"], ["GB", "England", "Greater London", "SW1A 1AA"],
  ])("searches Photon for %s and maps its regions and postcodes", async (country, state, expected, postcode) => {
    vi.stubEnv("GOOGLE_MAPS_API_KEY", "");
    const fetch = mockResponse({ features: [
      { properties: { osm_id: 1, osm_type: "W", countrycode: country, country: "Example", street: "Example Street", housenumber: "10", city: "Example City", state, county: "Greater London", postcode } },
      { properties: { osm_id: 2, countrycode: "FR", street: "Wrong country" } },
    ] });
    const result = await run({ q: "10 Example", country });
    expect(result.code).toBe(200);
    const url = new URL(String(fetch.mock.calls[0][0]));
    expect(url.hostname).toBe("photon.komoot.io");
    expect(url.searchParams.get("countrycode")).toBe(country);
    expect(result.body.suggestions).toHaveLength(1);
    expect(result.body.suggestions[0]).toMatchObject({ country, state: expected, zip: postcode, street: "10 Example Street", provider: "photon" });
  });
  it.each(["US", "CA", "GB"])("restricts Google autocomplete to %s", async (country) => {
    vi.stubEnv("GOOGLE_MAPS_API_KEY", "test-server-key");
    const fetch = mockResponse({ suggestions: [{ placePrediction: { placeId: "place-1", text: { text: "10 Example Street" } } }] });
    const result = await run({ q: "10 Example", country });
    expect(JSON.parse(fetch.mock.calls[0][1].body).includedRegionCodes).toEqual([country.toLowerCase()]);
    expect(result.body.suggestions[0]).toMatchObject({ id: "place-1", country, provider: "google" });
    expect(JSON.stringify(result.body)).not.toContain("test-server-key");
  });
  it.each([
    ["CA", "Toronto", "ON", "ON", "m5v3a8", "M5V 3A8"],
    ["GB", "London", "England", "Greater London", "sw1a1aa", "SW1A 1AA"],
  ])("resolves Google %s addresses using postal town, region and postcode", async (country, city, state, expected, postal, normalized) => {
    vi.stubEnv("GOOGLE_MAPS_API_KEY", "test-server-key");
    const component = (type: string, longText: string, shortText = longText) => ({ types: [type], longText, shortText });
    mockResponse({ addressComponents: [component("country", country), component("street_number", "10"), component("route", "Example Street"), component("postal_town", city), component("administrative_area_level_1", state), component("administrative_area_level_2", expected), component("postal_code", postal)] });
    const result = await run({ placeId: "place-1", country });
    expect(result.body.suggestion).toMatchObject({ city, state: expected, zip: normalized, country });
  });
  it("does not resolve an out-of-country place ID", async () => {
    vi.stubEnv("GOOGLE_MAPS_API_KEY", "test-server-key");
    mockResponse({ addressComponents: [{ types: ["country"], shortText: "US" }] });
    expect((await run({ placeId: "place-1", country: "CA" })).body.suggestion).toBeNull();
  });
  it.each([{ country: "FR" }, { country: ["CA", "US"] }, { country: "constructor" }, { country: "CA", q: ["search"] }, { q: "x".repeat(201) }])("rejects invalid parameters %j without calling a provider", async (query) => {
    const fetch = mockResponse({});
    expect((await run(query)).code).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("defaults legacy queries to US and skips short searches", async () => {
    vi.stubEnv("GOOGLE_MAPS_API_KEY", "");
    const fetch = mockResponse({ features: [] });
    expect((await run({ q: "12" })).body.suggestions).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    await run({ q: "10 Example" });
    expect(new URL(String(fetch.mock.calls[0][0])).searchParams.get("countrycode")).toBe("US");
  });
  it("fails gently on provider errors and unsupported methods", async () => {
    vi.stubEnv("GOOGLE_MAPS_API_KEY", "");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network")));
    expect((await run({ q: "10 Example", country: "GB" })).body.suggestions).toEqual([]);
    expect((await run({}, "POST")).code).toBe(405);
  });
});
