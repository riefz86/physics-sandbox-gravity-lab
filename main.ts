// Gravity Lab — make.fun entrypoint (program/v1, Node 22).
// Copies game/ and screenshots/ into the output directory and writes
// /output/dossier.json with buildDossier from vendor/makefun-game.ts.
// Standard library only. Deterministic: same files in, same bytes out.
// Never deletes anything under the output directory.

import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

function copyTree(name: string): void {
  const src = join(repoRoot, name);
  const dst = join(outDir, name);
  mkdirSync(dst, { recursive: true });
  cpSync(src, dst, { recursive: true });
}

export function main(): void {
  mkdirSync(outDir, { recursive: true });
  copyTree('game');
  copyTree('screenshots');
  // Dossier caps from the bounty gate: 160 KiB of source text, at most
  // 4 screenshots of 256 KiB each, game/ at most 993 entries / 48 MiB.
  const dossier = buildDossier(outDir, {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
  });
  writeFileSync(join(outDir, 'dossier.json'), dossier);
  console.log(`Gravity Lab handed in: game/ + screenshots/ + dossier.json in ${outDir}`);
}

main();
