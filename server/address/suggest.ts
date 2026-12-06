import type { VercelRequest, VercelResponse } from "@vercel/node";
import { isCountry, normalizePostal, type CountryCode } from "../../shared/address.js";

export type AddressSuggestion = {
  id: string; label: string; street: string; city: string; state: string; zip: string;
  country: CountryCode;
  provider: "google" | "photon";
};

const REGION_CODES: Record<string, string> = {
  Alabama: "AL", Alaska: "AK", Arizona: "AZ", Arkansas: "AR", California: "CA",
  Colorado: "CO", Connecticut: "CT", Delaware: "DE", "District of Columbia": "DC",
  Florida: "FL", Georgia: "GA", Hawaii: "HI", Idaho: "ID", Illinois: "IL",
  Indiana: "IN", Iowa: "IA", Kansas: "KS", Kentucky: "KY", Louisiana: "LA",
  Maine: "ME", Maryland: "MD", Massachusetts: "MA", Michigan: "MI", Minnesota: "MN",
  Mississippi: "MS", Missouri: "MO", Montana: "MT", Nebraska: "NE", Nevada: "NV",
  "New Hampshire": "NH", "New Jersey": "NJ", "New Mexico": "NM", "New York": "NY",
  "North Carolina": "NC", "North Dakota": "ND", Ohio: "OH", Oklahoma: "OK",
  Oregon: "OR", Pennsylvania: "PA", "Rhode Island": "RI", "South Carolina": "SC",
  "South Dakota": "SD", Tennessee: "TN", Texas: "TX", Utah: "UT", Vermont: "VT",
  Virginia: "VA", Washington: "WA", "West Virginia": "WV", Wisconsin: "WI", Wyoming: "WY",
  "Puerto Rico": "PR", Guam: "GU", "Virgin Islands": "VI", "American Samoa": "AS",
  Alberta: "AB", "British Columbia": "BC", Manitoba: "MB", "New Brunswick": "NB",
  "Newfoundland and Labrador": "NL", "Nova Scotia": "NS", "Northwest Territories": "NT",
  Nunavut: "NU", Ontario: "ON", "Prince Edward Island": "PE", Quebec: "QC", "Québec": "QC",
  Saskatchewan: "SK", Yukon: "YT",
};
function region(value: string, country: CountryCode): string {
  if (country === "GB") return value;
  return REGION_CODES[value] ?? (/^[A-Z]{2}$/.test(value) ? value : "");
}
const providerCountry = (value: string) => value.toUpperCase() === "UK" ? "GB" : value.toUpperCase();
const fetchOptions = () => ({ signal: AbortSignal.timeout(5000) });

async function googleAutocomplete(q: string, country: CountryCode, key: string): Promise<AddressSuggestion[]> {
  const res = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
    ...fetchOptions(), method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key },
    body: JSON.stringify({ input: q, includedRegionCodes: [country.toLowerCase()], includedPrimaryTypes: ["street_address", "premise", "subpremise", "route"] }),
  });
  if (!res.ok) return [];
  const data = await res.json() as { suggestions?: { placePrediction?: { placeId?: string; text?: { text?: string } } }[] };
  return (data.suggestions ?? []).flatMap(({ placePrediction: p }) => p?.placeId ? [{
    id: p.placeId, label: p.text?.text ?? "", street: "", city: "", state: "", zip: "", country, provider: "google" as const,
  }] : []).slice(0, 5);
}

async function googleDetails(id: string, country: CountryCode, key: string): Promise<AddressSuggestion | null> {
  const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(id)}?fields=addressComponents,formattedAddress`, {
    ...fetchOptions(), headers: { "X-Goog-Api-Key": key },
  });
  if (!res.ok) return null;
  const data = await res.json() as { formattedAddress?: string; addressComponents?: { longText?: string; shortText?: string; types?: string[] }[] };
  const pick = (type: string, short = false) => {
    const c = data.addressComponents?.find((part) => part.types?.includes(type));
    return (short ? c?.shortText : c?.longText) ?? "";
  };
  // Do not allow a stale or caller-supplied place ID to fill another country.
  if (providerCountry(pick("country", true)) !== country) return null;
  const street = [pick("street_number"), pick("route")].filter(Boolean).join(" ") || pick("premise");
  return {
    id, label: data.formattedAddress ?? street, street,
    city: pick("postal_town") || pick("locality") || pick("sublocality"),
    state: region(country === "GB" ? pick("administrative_area_level_2") : pick("administrative_area_level_1", true), country),
    zip: normalizePostal([pick("postal_code"), pick("postal_code_suffix")].filter(Boolean).join(country === "US" ? "-" : ""), country),
    country, provider: "google",
  };
}

/** Photon supports type-ahead search; do not use public Nominatim for autocomplete. */
async function photonSearch(q: string, country: CountryCode): Promise<AddressSuggestion[]> {
  const url = new URL("https://photon.komoot.io/api/");
  url.search = new URLSearchParams({ q, limit: "5", lang: "en", countrycode: country }).toString();
  const res = await fetch(url, fetchOptions());
  if (!res.ok) return [];
  const data = await res.json() as { features?: { properties?: Record<string, string | number> }[] };
  return (data.features ?? []).flatMap(({ properties: p }) => {
    if (!p || providerCountry(String(p.countrycode ?? "")) !== country) return [];
    const text = (key: string) => String(p[key] ?? "");
    const road = text("street") || (text("osm_key") === "highway" ? text("name") : "");
    const street = road ? [text("housenumber"), road].filter(Boolean).join(" ") : "";
    if (!street) return [];
    const city = text("city") || text("town") || text("village") || text("district") || text("county");
    const state = region(country === "GB" ? text("county") : text("state"), country);
    const zip = normalizePostal(text("postcode"), country);
    return [{ id: `photon-${text("osm_type")}-${text("osm_id")}-${street}`, label: [street, city, state, zip, text("country")].filter(Boolean).join(", "), street, city, state, zip, country, provider: "photon" as const }];
  }).slice(0, 5);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return void res.status(405).json({ error: "Method not allowed." });
  const country = req.query.country ?? "US";
  if (!isCountry(country)) return void res.status(400).json({ error: "Choose US, CA or GB as the address country." });
  const q = req.query.q ?? "";
  const placeId = req.query.placeId ?? "";
  if (typeof q !== "string" || q.length > 200 || typeof placeId !== "string" || placeId.length > 300) {
    return void res.status(400).json({ error: "Invalid address search." });
  }
  const key = process.env.GOOGLE_MAPS_API_KEY ?? "";
  try {
    if (placeId.trim()) {
      const suggestion = key ? await googleDetails(placeId.trim(), country, key) : null;
      return void res.status(200).json({ suggestion });
    }
    if (q.trim().length < 4) return void res.status(200).json({ suggestions: [] });
    const suggestions = key ? await googleAutocomplete(q.trim(), country, key) : await photonSearch(q.trim(), country);
    res.status(200).json({ suggestions, provider: key ? "google" : "photon" });
  } catch {
    // Optional lookup must not block manual entry, or log private address text.
    res.status(200).json(placeId ? { suggestion: null } : { suggestions: [] });
  }
}
