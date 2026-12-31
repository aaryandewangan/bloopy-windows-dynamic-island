// Static export for GitHub Pages.
// Builds the site under basePath /bloopy-windows-dynamic-island and syncs
// `out/` into the repo's `docs/` folder, which Pages serves from main.
// Legacy docs pages (privacy.html, support.html, assets/docs.css) are kept so
// the URLs linked from PRIVACY.md and README.md keep working.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "out");
const docs = path.resolve(root, "..", "docs");
const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");

const LEGACY_KEEP = new Set(["privacy.html", "support.html", path.join("assets", "docs.css")]);

const build = spawnSync(process.execPath, [nextBin, "build"], {
  cwd: root,
  env: { ...process.env, GITHUB_PAGES: "1" },
  stdio: "inherit",
});
if (build.status !== 0) process.exit(build.status ?? 1);
if (!fs.existsSync(path.join(out, "index.html"))) {
  console.error("export produced no out/index.html");
  process.exit(1);
}

// Drop generated folders that the export fully owns; staged file-by-file writes
// below would otherwise leave stale hashed bundles and old page folders behind.
for (const owned of ["_next", "assets/previews", "assets/video"]) {
  fs.rmSync(path.join(docs, owned), { recursive: true, force: true });
}

let copied = 0;
function sync(from, rel = "") {
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const relPath = rel ? path.join(rel, entry.name) : entry.name;
    const src = path.join(from, entry.name);
    const dest = path.join(docs, relPath);
    if (entry.isDirectory()) {
      fs.mkdirSync(dest, { recursive: true });
      sync(src, relPath);
    } else {
      if (LEGACY_KEEP.has(relPath)) continue;
      fs.copyFileSync(src, dest);
      copied++;
    }
  }
}
sync(out);

// GitHub Pages skips underscore-prefixed folders (_next) without this marker.
const nojekyll = path.join(docs, ".nojekyll");
if (!fs.existsSync(nojekyll)) fs.writeFileSync(nojekyll, "");

console.log(`synced ${copied} files from out/ to docs/`);
