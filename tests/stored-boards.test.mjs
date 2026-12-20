import test from "node:test"; import assert from "node:assert"; import fs from "node:fs";
import {createRequire} from "node:module"; const require=createRequire(import.meta.url);
const core=require(new URL("../play/sixways-core.js",import.meta.url).pathname);
const pool=JSON.parse(fs.readFileSync(new URL("../play/freeplay-pool-v1.json",import.meta.url)));
const fp=p=>JSON.stringify([[...p.givens.entries()].sort((a,b)=>a[0]-b[0]),[...p.links].sort(),p.solByNum.slice(1)]);
test("stored v4 boards load, share by cell+index; v1/v2 unchanged",()=>{
 assert.equal(core.setFreePool(pool),true);
 const stored=pool.boards.filter(b=>b.version===4); assert.equal(stored.length,280);
 for(const rec of stored){const code=core.encodeBoardCode({mode:"free",side:rec.side,diffKey:rec.diff,poolIndex:rec.index,version:4});
  const d=core.decodeBoardCode(code); assert.ok(d.ok&&d.version===4&&d.poolIndex===rec.index&&d.seed32===null&&d.code===code);
  assert.equal(fp(core.boardFromFreePoolRecord(core.freePoolRecord(rec.cell,rec.index))),fp(core.boardFromFreePoolRecord(rec)));}
 // seeded sample regenerates cell-for-cell from its code
 for(const rec of pool.boards.filter(b=>b.version===2&&b.side===4).filter((_,i)=>i%97===0)){
  const code=core.encodeBoardCode({mode:"free",side:4,diffKey:rec.originDiff,seed32:rec.seed32,version:2});
  const d=core.decodeBoardCode(code); assert.equal(d.seed32,rec.seed32);
  assert.equal(fp(core.generateSeededV2(d.side,d.diffKey,d.seed32)),fp(core.boardFromFreePoolRecord(rec)),rec.cell+rec.index);}
 assert.equal(core.encodeBoardCode({mode:"free",side:4,diffKey:"medium",seed32:987654321}),"44xdwt5hm");
 assert.equal(core.decodeBoardCode("44xdwt5hm").seed32,987654321);
 assert.equal(core.encodeBoardCode({mode:"daily",side:4,diffKey:"medium",poolIndex:1,version:4}),null);
 const bad=structuredClone(pool); bad.boards.find(b=>b.version===4).seed32=123; assert.equal(core.setFreePool(bad),false);
});
