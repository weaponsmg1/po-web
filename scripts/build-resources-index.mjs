import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const resourcesDir = path.join(root, "resources");
const outPath = path.join(resourcesDir, "index.json");

if (!fs.existsSync(resourcesDir) || !fs.statSync(resourcesDir).isDirectory()) {
  process.stderr.write("resources directory not found\n");
  process.exit(1);
}

const files = [];
let totalBytes = 0;

function walk(dir, base) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = base ? base + "/" + entry.name : entry.name;
    if (entry.isDirectory()) {
      walk(full, rel);
    } else if (entry.isFile()) {
      const lowerName = entry.name.toLowerCase();
      if (rel === "index.json" || lowerName === "thumbs.db" || lowerName === ".ds_store") continue;
      const stat = fs.statSync(full);
      totalBytes += stat.size;
      files.push(rel.replace(/\\/g, "/"));
    }
  }
}

walk(resourcesDir, "");

const payload = {
  version: 1,
  count: files.length,
  bytes: totalBytes,
  files
};

fs.writeFileSync(outPath, JSON.stringify(payload), "utf8");
process.stdout.write("Indexed " + files.length + " files (" + Math.round(totalBytes / 1048576) + " MB) -> resources/index.json\n");
