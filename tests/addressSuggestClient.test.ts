import { afterEach, describe, expect, it, vi } from "vitest";
import { addressSuggestions, resolveSuggestion, type AddressSuggestion } from "../src/lib/addressSuggest";
const address: AddressSuggestion = { id: "p1", label: "Example", street: "10 Example Street", city: "Toronto", state: "ON", zip: "M5V 3A8", country: "CA", source: "address", provider: "photon" };
afterEach(() => vi.unstubAllGlobals());
describe("country-aware address client", () => {
  it("encodes country with the query and rejects out-of-country results", async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ suggestions: [address, { ...address, country: "US" }] }) });
    vi.stubGlobal("fetch", fetch);
    expect(await addressSuggestions("10 Example & Street", undefined, "CA")).toEqual([address]);
    const url = new URL(fetch.mock.calls[0][0], "https://example.com");
    expect(url.searchParams.get("country")).toBe("CA");
    expect(url.searchParams.get("q")).toBe("10 Example & Street");
  });
  it("does not send Photon or incomplete OSM records to Google details", async () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    expect(await resolveSuggestion({ ...address, state: "" }, "CA")).toMatchObject({ country: "CA" });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("passes the selected country to Google details and handles failed resolution safely", async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ suggestion: null }) });
    vi.stubGlobal("fetch", fetch);
    expect(await resolveSuggestion({ ...address, provider: "google" }, "CA")).toBeNull();
    expect(fetch.mock.calls[0][0]).toBe("/api/address/suggest?placeId=p1&country=CA");
  });
  it("refuses a stale cross-country selection without network access", async () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    expect(await resolveSuggestion(address, "GB")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});
