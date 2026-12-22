import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
export const core = require(new URL("../../play/sixways-core.js", import.meta.url).pathname);
export const pool = JSON.parse(fs.readFileSync(new URL("../../play/freeplay-pool-v1.json", import.meta.url), "utf8"));
export const html = fs.readFileSync(new URL("../../play/index.html", import.meta.url), "utf8");

// Cell-for-cell board identity: givens, links and the full solution.
export const fingerprint = (p) => JSON.stringify([
  [...p.givens.entries()].sort((a, b) => a[0] - b[0]),
  [...p.links].sort(),
  p.solByNum.slice(1),
]);

export const seeded4 = pool.boards.filter((b) => b.version === 2 && b.side === 4);
export const stored4 = pool.boards.filter((b) => b.version === 4 && b.side === 4);

/* A valid synthetic pool built from real records, so every board in
   it passes the loader's structural checks while the test controls
   identity cells, labels and retirement. Entries: {source, cell,
   dealDiff?, retired?, id?}. Indices are assigned per cell in entry
   order, exactly as appends would. */
export function makePool(entries) {
  const boards = [], cells = {};
  entries.forEach((e, i) => {
    const rec = structuredClone(e.source);
    const [side, diff] = e.cell.split("-");
    rec.cell = e.cell; rec.side = +side; rec.diff = diff;
    rec.index = cells[e.cell] || 0;
    cells[e.cell] = rec.index + 1;
    rec.id = e.id != null ? e.id : i;
    rec.dealDiff = e.dealDiff || diff;
    rec.retired = !!e.retired;
    rec.calibration = "test";
    boards.push(rec);
  });
  return { poolFormat: 2, cells, nextId: Math.max(...boards.map((b) => b.id)) + 1, boards };
}
