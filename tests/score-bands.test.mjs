import test from "node:test"; import assert from "node:assert"; import fs from "node:fs";
const p=JSON.parse(fs.readFileSync(new URL("../play/freeplay-pool-v1.json",import.meta.url)));
test("score bands separate and identity survives",()=>{
 for(const side of [4,5,6]){let prev=-1e9;
  for(const d of ["easy","medium","hard","expert"]){const a=p.boards.filter(b=>b.cell===`${side}-${d}`);
   assert.ok(a.length>=140,a.length); const hs=a.map(b=>b.score.hdi);
   assert.ok(Math.min(...hs)>=prev-0.01); prev=Math.max(...hs);
   a.forEach((b,i)=>{assert.equal(b.index,i); if(b.version===2){assert.ok(b.originDiff);assert.ok(b.originCell)} else {assert.equal(b.version,4);assert.equal(b.seed32,null)}})}}
 assert.equal(p.boards.length,2807);
 const core=fs.readFileSync(new URL("../play/sixways-core.js",import.meta.url),"utf8");
 assert.match(core,/seedDiff: rec\.originDiff/);
 const html=fs.readFileSync(new URL("../play/index.html",import.meta.url),"utf8");
 assert.match(html,/diffKey: G\.seedDiff \|\| G\.diff/); assert.match(html,/swFreeRecentV2/);
});
