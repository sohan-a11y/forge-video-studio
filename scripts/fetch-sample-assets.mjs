#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const ASSETS_DIR = path.resolve("public/assets");
fs.mkdirSync(ASSETS_DIR, { recursive: true });

const DOWNLOADS = [
  {
    name: "character.vrm",
    url: "https://raw.githubusercontent.com/pixiv/three-vrm/dev/packages/three-vrm/examples/models/VRM1_Constraint_Twist_Sample.vrm",
  },
  {
    name: "motion.vrma",
    url: "https://raw.githubusercontent.com/pixiv/three-vrm/dev/packages/three-vrm-animation/examples/models/test.vrma",
  },
];

for (const item of DOWNLOADS) {
  const dest = path.join(ASSETS_DIR, item.name);
  console.log(`Downloading ${item.name}...`);
  const res = await fetch(item.url);
  if (!res.ok) {
    throw new Error(`Failed (${res.status}) fetching ${item.url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  console.log(`Saved ${dest} (${(buf.length / 1024).toFixed(1)} KB)`);
}
