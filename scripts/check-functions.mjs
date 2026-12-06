#!/usr/bin/env node
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((item) => {
    const path = join(directory, item.name);
    return item.isDirectory() ? files(path) : [path];
  });
}
const entries = files("api").filter((path) => !path.endsWith(".d.ts"));
if (entries.length !== 1 || entries[0] !== "api/index.ts") {
  console.error("API packaging check failed: api/ must contain only index.ts.");
  console.error("Keep route handlers and helpers in server/ and register endpoints in server/router.ts.");
  console.error(entries.join("\n"));
  process.exit(1);
}
const config = JSON.parse(readFileSync("vercel.json", "utf8"));
if (!config.rewrites?.some((rule) => rule.source === "/api/:path*" && rule.destination === "/api")) {
  console.error("API packaging check failed: /api/:path* must rewrite to /api.");
  console.error("Without this rewrite nested API endpoints return a platform 404.");
  process.exit(1);
}
console.log("API packaging: 1 Vercel function entry point (Hobby limit: 12). Route handlers live in server/.");
