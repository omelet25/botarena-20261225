// main.ts — BotArena entry program (Node 22, standard library only).
// Copies game/ and screenshots/ from this repository into /output, then
// writes dossier.json with the official buildDossier from
// vendor/makefun-game.ts. Deterministic: sorted traversal, fixed file
// modes, no clock, no network, nothing written outside the output dir,
// and the output directory itself is never deleted or recreated.
import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-game.ts";

const repoDir = dirname(fileURLToPath(import.meta.url));
const outputDir = process.argv[2] || "/output";

function copyTree(fromDir: string, toDir: string): void {
  mkdirSync(toDir, { recursive: true, mode: 0o755 });
  const entries = readdirSync(fromDir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const from = join(fromDir, entry.name);
    const to = join(toDir, entry.name);
    if (entry.isDirectory()) {
      copyTree(from, to);
    } else if (entry.isFile()) {
      copyFileSync(from, to);
    } else {
      throw new Error(`refusing non-regular file in entry: ${from}`);
    }
  }
}

copyTree(join(repoDir, "game"), join(outputDir, "game"));
copyTree(join(repoDir, "screenshots"), join(outputDir, "screenshots"));

const dossier = buildDossier(outputDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});
writeFileSync(join(outputDir, "dossier.json"), dossier, { mode: 0o644 });
