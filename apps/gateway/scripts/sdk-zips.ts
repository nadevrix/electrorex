/** Leaves the SDK downloads inside the website that is about to be published: pnpm sdk-zips */
import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { REPO_ROOT } from "../src/config/files.js";
import { SDK_ZIPS } from "../src/modules/sdkZips.js";
import { zipFolders } from "../src/transport/routes/sdkRoutes.js";

const out = path.join(REPO_ROOT, "apps", "web", "out", "v1", "sdk");
fs.mkdirSync(out, { recursive: true });
for (const zip of SDK_ZIPS) {
  const [first, ...rest] = zip.urls.map((name) => path.join(out, name));
  await pipeline(zipFolders(zip.folders), fs.createWriteStream(first!));
  for (const copy of rest) fs.copyFileSync(first!, copy);
  console.log(`${zip.urls.join(", ")}: ${Math.round(fs.statSync(first!).size / 1024)} KB`);
}
