// Draw-stroke, hint-copy, long-press suppression, and AASA
// regressions for the 27 Dec 2026 web-play defects. Production
// drawExtend / drawCommit are extracted from play/index.html and
// run in a stubbed VM — no reimplemented stroke. The same key
// assertions also run against the Android src page when it is
// available (SIXWAYS_ANDROID_HTML, or a sibling wt-android checkout).
// Site CI cannot check out the private Android repo, so there the
// Android block is skipped loudly and the site assertions still gate.
// Run: node play/test/draw-hint.test.mjs
import { existsSync, readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(here, "..", "index.html"), "utf8");
const androidPath = process.env.SIXWAYS_ANDROID_HTML ||
  join(here, "..", "..", "..", "wt-android", "src", "index.html");
const androidHtml = existsSync(androidPath)
  ? readFileSync(androidPath, "utf8") : null;
const aasaPath = join(here, "..", "..", ".well-known", "apple-app-site-association");

let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; }
  else { failed++; console.log("FAIL: " + name + (extra ? " — " + extra : "")); }
}

function countNeedle(haystack, needle) {
  let n = 0, from = 0;
  while (true) {
    const i = haystack.indexOf(needle, from);
    if (i < 0) return n;
    n++;
    from = i + needle.length;
  }
}

function sliceSource(src, startNeedle, endNeedle) {
  const startHits = countNeedle(src, startNeedle);
  if (startHits !== 1) {
    throw new Error("slice start needle hits=" + startHits + ": " + startNeedle);
  }
  const start = src.indexOf(startNeedle);
  const end = src.indexOf(endNeedle, start);
  if (end < 0 || end <= start) {
    throw new Error("slice end needle missing or not after start: " + endNeedle);
  }
  return src.slice(start, end);
}

function runInPlayContext(source, extra = {}) {
  const ctx = {
    console, JSON, Math, Number, Array, Map, Set, String, Object, isFinite, Promise,
    ...extra
  };
  vm.createContext(ctx);
  vm.runInContext(source, ctx);
  return ctx;
}

function extractQuoted(src, key) {
  const needle = '"' + key + '": "';
  const hits = [];
  let from = 0;
  while (true) {
    const i = src.indexOf(needle, from);
    if (i < 0) break;
    let j = i + needle.length;
    let out = "";
    while (j < src.length) {
      const ch = src[j];
      if (ch === "\\") { out += src[j + 1]; j += 2; continue; }
      if (ch === '"') break;
      out += ch;
      j++;
    }
    hits.push(out);
    from = j + 1;
  }
  return hits;
}

function playCellOfNumSrc(src) {
  return sliceSource(src, "function cellOfNum(num)", "function firstUnplacedNum()");
}
function playBackwardSrc(src) {
  // Production toggle state + predicate, not a reimplementation:
  // var workBackward ... function backwardEffective() { ... }
  return sliceSource(src, "var workBackward = false;", "var committedDiff");
}

function bootDraw(src, { givens = [], placed = [], workBackward = false, guideActive = false } = {}) {
  const drawSrc = sliceSource(src, "function drawHeadCell", "function drawCommit");
  const cells = Array.from({ length: 8 }, (_, i) => ({
    id: i,
    nbrs: [i - 1, i + 1].filter((n) => n >= 0 && n < 8)
  }));
  const givenMap = new Map(givens);
  const placedMap = new Map(placed);
  const placedByNum = new Map(placed.map(([c, n]) => [n, c]));
  return runInPlayContext(
    playCellOfNumSrc(src) +
      "\n" + playBackwardSrc(src) + "\nworkBackward = " + workBackward + ";\n" +
      drawSrc,
    {
      G: {
        N: 36,
        cells,
        givens: givenMap,
        givenByNum: new Map(givens.map(([c, n]) => [n, c]))
      },
      placed: placedMap,
      placedByNum,
      workBackward,
      guideActive,
      drawStroke: null
    }
  );
}

function bootTap(src, { givens = [], placed = [], workBackward = false, won = false, selectedNum = 1 } = {}) {
  const tapSrc = sliceSource(src, "function advanceSelection(from)", "function onChipTap(num)");
  const givenMap = new Map(givens);
  const placedMap = new Map(placed);
  const placedByNum = new Map(placed.map(([c, n]) => [n, c]));
  const placeCalls = [];
  const msgCalls = [];
  let refreshCount = 0;
  const ctx = runInPlayContext(
    playCellOfNumSrc(src) +
      "\n" + playBackwardSrc(src) + "\nworkBackward = " + workBackward + ";\n" +
      tapSrc,
    {
      G: {
        N: 36,
        givens: givenMap,
        givenByNum: new Map(givens.map(([c, n]) => [n, c]))
      },
      placed: placedMap,
      placedByNum,
      workBackward,
      guideActive: false,
      won,
      armedCell: -1,
      pendingReplaceNum: -1,
      selectedNum,
      selectedCell: -1,
      refresh() { refreshCount++; },
      announceSelection() {},
      setMsg(key) { msgCalls.push(key); },
      placeNum(num, cell, isHint) { placeCalls.push({ num, cell, isHint }); }
    }
  );
  ctx.placeCalls = placeCalls;
  ctx.msgCalls = msgCalls;
  ctx.refreshCount = () => refreshCount;
  return ctx;
}

function stroke(ctx, { anchorNum, dir = 1, startCell }) {
  ctx.drawStroke = { anchorNum, dir, trail: [], nums: new Map(), trailNums: 0, startCell };
  return ctx.drawStroke;
}

function bootCommit(src, { givens = [], placed = [] } = {}) {
  const commitSrc = sliceSource(src, "function drawCommit", 'svg.addEventListener("pointerdown"');
  const givenMap = new Map(givens);
  const placedMap = new Map(placed);
  const placedByNum = new Map(placed.map(([c, n]) => [n, c]));
  const ctx = runInPlayContext(commitSrc, {
    G: {
      N: 36,
      givens: givenMap,
      givenByNum: new Map(givens.map(([c, n]) => [n, c]))
    },
    placed: placedMap,
    placedByNum,
    drawStroke: null,
    drawRenderTrail() {},
    snapshot() {},
    showErrors: false,
    conflicts() { return new Set(); },
    mistakesCharged: 0,
    shouldChargeDrawStroke(anyPlacedCellInConflict) { return !!anyPlacedCellInConflict; },
    selectedCell: -1,
    ensureTimerRunning() {},
    setMsg() {},
    advanceSelection() {},
    refresh() {},
    checkWin() {},
    saveFreeProgress() {},
    saveDailyProgress() {},
    clearHintRing() {},
    c1Count() {},
    countPlayStart() {},
    mode: "free",
    window: { __swPlayFired: true }
  });
  return ctx;
}

function assertDrawExtend(label, src) {
  {
    const ctx = bootDraw(src, { givens: [[5, 21]], placed: [[1, 22]] });
    const st = stroke(ctx, { anchorNum: 22, dir: -1, startCell: 1 });
    ctx.drawExtend(2);
    check(label + " draw refuses a given's number in an empty cell",
      st.trail.length === 0 && st.nums.size === 0,
      "trail=" + JSON.stringify(st.trail));
  }
  {
    const ctx = bootDraw(src, { placed: [[0, 2]] });
    const st = stroke(ctx, { anchorNum: 2, startCell: 0 });
    ctx.drawExtend(3);
    const nums = [...st.nums.values()];
    check(label + " BFS multi-cell jump numbers sequentially",
      st.trail.join(",") === "1,2,3" && nums.join(",") === "3,4,5",
      "trail=" + st.trail.join(",") + " nums=" + nums.join(","));
    check(label + " BFS multi-cell jump stamps no duplicate numbers",
      new Set(nums).size === nums.length);
  }
}

function assertDrawCommitGuard(label, src) {
  const commitSrc = sliceSource(src, "function drawCommit", 'svg.addEventListener("pointerdown"');
  check(label + " drawCommit refuses a trail number that is a given elsewhere",
    commitSrc.includes("G.givenByNum.has(st.nums.get(c))"));

  const ctx = bootCommit(src, { givens: [[7, 21]], placed: [[0, 22]] });
  ctx.drawStroke = {
    anchorNum: 22, dir: -1, trail: [1], nums: new Map([[1, 21]]), trailNums: 1, startCell: 0
  };
  ctx.drawCommit();
  check(label + " drawCommit does not place a duplicate given",
    !ctx.placed.has(1) && ctx.placed.get(0) === 22 && !ctx.placedByNum.has(21),
    "placed=" + JSON.stringify([...ctx.placed.entries()]));

  const ok = bootCommit(src, { placed: [[0, 2]] });
  ok.drawStroke = {
    anchorNum: 2, dir: 1, trail: [1], nums: new Map([[1, 3]]), trailNums: 1, startCell: 0
  };
  ok.drawCommit();
  check(label + " drawCommit still places a legal trail number",
    ok.placed.get(1) === 3,
    "placed=" + JSON.stringify([...ok.placed.entries()]));
}

function assertHintCopy(label, src) {
  const HINT_KEYS = ["hintBetween", "hintLink", "hintLinkSolo", "hintSingle", "msgHintPlaced"];
  const DUMP = /rangée|colonne|row \{r\}|column \{c\}|next to \{nbrs\}|à côté de \{nbrs\}|\{pos\}|\{nbrs\}/i;
  for (const key of HINT_KEYS) {
    const values = extractQuoted(src, key);
    check(label + " " + key + " appears in EN and FR tables", values.length === 2, "hits=" + values.length);
    for (const v of values) {
      check(label + " " + key + " has no row/column/neighbour dump: " + v,
        !DUMP.test(v) && !/rangée|colonne/i.test(v));
    }
  }

  const enSingle = extractQuoted(src, "hintSingle")[0] || "";
  const enPlaced = extractQuoted(src, "msgHintPlaced")[0] || "";
  const enBetween = extractQuoted(src, "hintBetween")[0] || "";
  const enLink = extractQuoted(src, "hintLink")[0] || "";
  const enLinkSolo = extractQuoted(src, "hintLinkSolo")[0] || "";
  const frSingle = extractQuoted(src, "hintSingle")[1] || "";
  const frPlaced = extractQuoted(src, "msgHintPlaced")[1] || "";
  const frBetween = extractQuoted(src, "hintBetween")[1] || "";
  const frLink = extractQuoted(src, "hintLink")[1] || "";
  const frLinkSolo = extractQuoted(src, "hintLinkSolo")[1] || "";

  check(label + " EN hintSingle highlighted-hex copy",
    enSingle === "Hint: {n} can only go in the highlighted hex.");
  check(label + " EN msgHintPlaced highlighted-hex copy",
    enPlaced === "Hint: {n} can only go in the highlighted hex.");
  check(label + " EN hintBetween keeps deduction and ends at highlighted hex",
    enBetween === "Hint: {n} must touch both {lo} and {hi} — it goes in the highlighted hex.");
  check(label + " EN hintLink ends with highlighted-hex phrasing",
    /This is the highlighted hex\./.test(enLink) && !/It goes in the highlighted hex/.test(enLink));
  check(label + " EN hintLinkSolo ends with highlighted-hex phrasing",
    /This is the highlighted hex\./.test(enLinkSolo));
  check(label + " FR hintSingle highlighted-hex copy",
    frSingle === "Indice : le {n} ne peut aller que dans la case surlignée.");
  check(label + " FR msgHintPlaced highlighted-hex copy",
    frPlaced === "Indice : le {n} ne peut aller que dans la case surlignée.");
  check(label + " FR hintBetween keeps deduction and ends at highlighted hex",
    /case surlignée/.test(frBetween) && /\{lo\}/.test(frBetween) && /\{hi\}/.test(frBetween));
  check(label + " FR hintLink uses C'est la case surlignée",
    /C'est la case surlignée\./.test(frLink) && !/Elle va dans la case surlignée/.test(frLink));
  check(label + " FR hintLinkSolo uses C'est la case surlignée",
    /C'est la case surlignée\./.test(frLinkSolo) && !/Elle va dans la case surlignée/.test(frLinkSolo));

  const hintHandler = sliceSource(
    src,
    'document.getElementById("btn-hint").addEventListener("click"',
    'document.getElementById("chk-errors")'
  );
  check(label + " hint handler does not append hintDest neighbour dump",
    !hintHandler.includes("hintDest") && !hintHandler.includes("nbrsDesc"));
  check(label + " hint handler visible path uses teaching keys / msgHintPlaced",
    hintHandler.includes("setMsg(taught.key, taught.vars)") &&
    hintHandler.includes('setMsg("msgHintPlaced", { n: hintNum })'));
  check(label + " hint handler keeps announceText msgPlacedAt for SR position",
    hintHandler.includes('announceText(t("msgPlacedAt"') &&
    hintHandler.includes("cellPosText(taught.cell)") &&
    hintHandler.includes("cellPosText(cell)"));
}

function assertDrawStrokeDir(label, src) {
  if (!src.includes("function drawStrokeDir(num)")) {
    console.log("SKIP: " + label + " drawStrokeDir absent (expected Android pre-sync)");
    return;
  }
  {
    const ctx = bootDraw(src, { workBackward: true });
    check(label + " backward both neighbours open => -1",
      ctx.drawStrokeDir(10) === -1);
  }
  {
    const ctx = bootDraw(src, { workBackward: false });
    check(label + " forward both neighbours open => +1",
      ctx.drawStrokeDir(10) === 1);
  }
  {
    const ctx = bootDraw(src, { workBackward: true, givens: [[0, 9]] });
    check(label + " backward prev given => fallback +1",
      ctx.drawStrokeDir(10) === 1);
  }
  {
    const ctx = bootDraw(src, { givens: [[0, 9], [1, 11]], placed: [[2, 10]] });
    check(label + " neither neighbour open => 0",
      ctx.drawStrokeDir(10) === 0);
  }
}

function assertGivenTap(label, src) {
  {
    const ctx = bootTap(src, { givens: [[5, 10]], workBackward: false });
    ctx.onCellTap(5);
    check(label + " forward given 10 selects 11",
      ctx.selectedNum === 11 && ctx.selectedCell === 5 && ctx.armedCell === -1);
  }
  {
    const ctx = bootTap(src, { givens: [[5, 10]], workBackward: true });
    ctx.onCellTap(5);
    check(label + " backward given 10 selects 9",
      ctx.selectedNum === 9 && ctx.selectedCell === 5);
  }
  {
    const ctx = bootTap(src, { givens: [[5, 10]], placed: [[1, 11]], workBackward: false });
    ctx.onCellTap(5);
    check(label + " forward skips placed 11 => 12",
      ctx.selectedNum === 12);
  }
  {
    const ctx = bootTap(src, { givens: [[5, 10], [2, 9]], workBackward: true });
    ctx.onCellTap(5);
    check(label + " backward skips given 9 => 8",
      ctx.selectedNum === 8);
  }
  {
    const ctx = bootTap(src, { givens: [[5, 36]], workBackward: false });
    ctx.onCellTap(5);
    check(label + " forward wrap from 36 => first unplaced 1",
      ctx.selectedNum === 1);
  }
  {
    const placed = [];
    for (let n = 1; n <= 36; n++) {
      if (n === 10) continue;
      placed.push([n, n]);
    }
    const ctx = bootTap(src, { givens: [[0, 10]], placed, workBackward: false });
    ctx.onCellTap(0);
    check(label + " all placed except given stays on 10",
      ctx.selectedNum === 10);
  }
  {
    const ctx = bootTap(src, { givens: [[5, 10]], workBackward: false });
    ctx.onCellTap(5);
    ctx.onCellTap(6);
    check(label + " empty cell after given-tap places advanced number",
      ctx.placeCalls.length === 1 &&
      ctx.placeCalls[0].num === 11 &&
      ctx.placeCalls[0].cell === 6);
    check(label + " empty cell after given-tap not msgFixed",
      !ctx.msgCalls.includes("msgFixed"));
  }
}

function assertWinShareTitle(label, src) {
  if (!src.includes('document.getElementById("btn-share")')) return;
  const handler = sliceSource(
    src,
    'document.getElementById("btn-share").addEventListener("click"',
    'document.getElementById("btn-win-dismiss")'
  );
  check(label + " win share canShare payload includes title Sixways",
    /navigator\.share\(Object\.assign\(\{ title: "Sixways" \}, payload\)\)/.test(handler) ||
    /title:\s*"Sixways"[\s\S]{0,80}files:/.test(handler));
  check(label + " win share text-only payload includes title Sixways",
    /navigator\.share\(\{\s*title:\s*"Sixways",\s*text:\s*text\s*\}\)/.test(handler));
  check(label + " win share handler omits url field",
    !/\burl\s*:/.test(handler));
}

function assertLongPressFlags(label, src) {
  const capture = sliceSource(
    src,
    'boardScrollEl.addEventListener("click"',
    "}, true);"
  );
  check(label + " capture click clears suppressBoardClick and suppressCellClick together",
    capture.includes("suppressBoardClick = false") &&
    capture.includes("suppressCellClick = false") &&
    capture.includes("suppressBoardClick || suppressCellClick"));
  check(label + " long-press sets both suppression flags",
    src.includes("suppressCellClick = true") &&
    src.includes("suppressBoardClick = true"));
  check(label + " long-press uses pointer capture or window-level end events",
    src.includes("setPointerCapture") &&
    src.includes('window.addEventListener("pointerup"') &&
    src.includes('window.addEventListener("pointercancel"') &&
    src.includes('window.addEventListener("pointermove"'));
  check(label + " long-press cancels on pointerleave",
    /addEventListener\("pointerleave"/.test(src) && src.includes("cancelCellLongPress"));
  check(label + " pinch start cancels long-press",
    /boardPointers\.size === 2[\s\S]{0,80}cancelCellLongPress/.test(src));
  check(label + " commitPuzzle cancels long-press",
    /function commitPuzzle\(puzzle\) \{[\s\S]{0,400}cancelCellLongPress\(\)/.test(src));
  check(label + " doRestart cancels long-press",
    /function doRestart\(\) \{[\s\S]{0,1600}cancelCellLongPress\(\)/.test(src));
  check(label + " switching to draw cancels long-press",
    /btn-input-draw[\s\S]{0,160}cancelCellLongPress/.test(src));
  // 27 Dec 2026: no experimental checkbox, Tap/Draw menu-only.
  check(label + " no experimental draw checkbox",
    !src.includes('id="chk-draw"') && !src.includes("drawToggleLabel"));
  check(label + " Tap/Draw are menu rows, no HUD segmented row",
    src.includes('id="btn-input-tap" role="menuitemradio"') &&
    src.includes('id="btn-input-draw" role="menuitemradio"') &&
    !src.includes('id="draw-mode-row"'));
  check(label + " plain menu button, no pill label",
    src.includes("#menu-label { display: none; }"));
}

function assertTileSwap(label, src) {
  const actionsBlock = sliceSource(src, '<div class="actions">', '<div class="coach invite"');
  check(label + " visible #btn-clear tile inside .actions, menu id stays out",
    actionsBlock.includes('id="btn-clear"') &&
    actionsBlock.includes('id="lbl-clear">Clear</span>') &&
    !actionsBlock.includes('id="btn-clearall"'));
  const iUndo = actionsBlock.indexOf('id="btn-undo"');
  const iErase = actionsBlock.indexOf('id="btn-erase"');
  const iClear = actionsBlock.indexOf('id="btn-clear"');
  const iHint = actionsBlock.indexOf('id="btn-hint"');
  const iRev = actionsBlock.indexOf('id="btn-reverse"');
  check(label + " action order is undo, erase, clear, hint, reverse",
    iUndo >= 0 && iUndo < iErase && iErase < iClear && iClear < iHint && iHint < iRev,
    `undo=${iUndo} erase=${iErase} clear=${iClear} hint=${iHint} rev=${iRev}`);
  check(label + " #btn-reverse has reverse class and #lbl-reverse",
    actionsBlock.includes('class="action-btn reverse" id="btn-reverse"') &&
    actionsBlock.includes('id="lbl-reverse">1 → 36</span>') &&
    actionsBlock.includes("<svg"));

  const menuBlock = sliceSource(src, '<div class="menu" id="menu"', '<button type="button" class="menu-row" id="btn-info"');
  const iGroup = menuBlock.indexOf('id="input-mode-group"');
  const iClearMenu = menuBlock.indexOf('id="btn-clearall"');
  const iNew = menuBlock.indexOf('id="btn-new"');
  check(label + " menu contains #btn-clearall after #input-mode-group and before #btn-new",
    iGroup >= 0 && iClearMenu > iGroup && iClearMenu < iNew,
    `group=${iGroup} clear=${iClearMenu} new=${iNew}`);
  check(label + " menu #btn-clearall is menuitem with #lbl-clearall and no tile label",
    menuBlock.includes('id="btn-clearall" role="menuitem"') &&
    menuBlock.includes('id="lbl-clearall"') &&
    !menuBlock.includes('id="lbl-clear"'));
  check(label + " applyLanguage labels the Clear tile from clearAllShort",
    src.includes('document.getElementById("lbl-clear").textContent = t("clearAllShort");') &&
    src.includes('document.getElementById("btn-clear").setAttribute("aria-label", t("clearAllAria"));'));
  const clearShort = extractQuoted(src, "clearAllShort");
  check(label + " clearAllShort is Clear (EN) / Vider (FR), tiles stack at phone widths",
    clearShort.length === 2 && clearShort[0] === "Clear" && clearShort[1] === "Vider" &&
    src.includes(".actions .action-btn { flex-direction: column; gap: 2px; min-height: 48px;"));
  check(label + " action tiles unified: same weight/colour, opacity-only disabled",
    src.includes(".action-btn[hidden] { display: none; }") &&
    src.includes("flex: 1 1 0; min-width: 0;") &&
    src.includes("font-size: 13px; font-weight: 500;") &&
    src.includes(".action-btn svg { width: 17px; height: 17px; color: inherit; flex: none; }") &&
    src.includes(".action-btn:disabled { opacity: 0.5; cursor: default; }") &&
    !src.includes(".action-btn.hint svg") &&
    !src.includes(".action-btn.reverse.on") &&
    !src.includes(".action-btn:disabled svg"));

  // Pad cleanup (2026-12-27): no steppers, no duplicate direction
  // pill above the pad; Reverse tile is the sole direction control.
  check(label + " no #btn-prev-num/#btn-next-num/#btn-dir anywhere",
    !src.includes('id="btn-prev-num"') && !src.includes('id="btn-next-num"') &&
    !src.includes('id="btn-dir"') && !src.includes("dir-toggle") &&
    !src.includes('"prevNum"') && !src.includes('"nextNum"'));
  check(label + " no hint counter in stats pill",
    !src.includes('id="st-hints"'));
  check(label + " glass pill material throughout + centred toolbar",
    src.includes("--glass:") && src.includes("justify-content: center") &&
    src.includes(".action-btn") && src.includes("border-radius: 999px"));
  check(label + " stats pill moves to header top row",
    src.includes('actions.insertBefore(stats, actions.firstChild)'));
  check(label + " pad head collapses when range pills empty",
    src.includes(".pad-head:has(#range-pills:empty)"));
  check(label + " [ ] stepping survives via stepPrevNum/stepNextNum",
    src.includes("function stepPrevNum()") && src.includes("function stepNextNum()") &&
    src.includes("stepPrevNum();") && src.includes("stepNextNum();"));
  // Reverse toggle wired to #btn-reverse only
  const dirSrc = sliceSource(src, "function toggleDirection()", "function stepNextNum()");
  check(label + " only #btn-reverse binds toggleDirection",
    dirSrc.includes('getElementById("btn-reverse").addEventListener("click", toggleDirection)'));
  {
    const els = new Map();
    const store = new Map();
    const toasts = [];
    let refreshes = 0, dailySaves = 0;
    const ctx = runInPlayContext(
      playBackwardSrc(src) + "\n" + dirSrc,
      {
        G: { N: 36 },
        guideActive: false,
        mode: "free",
        genNoteState: { daily: false },
        document: {
          getElementById(id) {
            if (!els.has(id)) els.set(id, { handlers: {}, addEventListener(ev, fn) { this.handlers[ev] = fn; } });
            return els.get(id);
          }
        },
        refresh() { refreshes++; },
        saveDailyProgress() { dailySaves++; },
        lsGet(k) { return store.get(k) || null; },
        lsSet(k, v) { store.set(k, v); },
        showToast(k) { toasts.push(k); }
      }
    );
    ctx.document.getElementById("btn-reverse").handlers.click();
    check(label + " #btn-reverse click flips direction backward and shows dirToast once",
      ctx.workBackward === true && refreshes === 1 && dailySaves === 1 && toasts.join(",") === "dirToast");
    ctx.document.getElementById("btn-reverse").handlers.click();
    check(label + " #btn-reverse click flips direction back forward",
      ctx.workBackward === false && refreshes === 2 && toasts.length === 1);
    ctx.guideActive = true;
    ctx.toggleDirection();
    check(label + " toggleDirection is guarded while guideActive",
      ctx.workBackward === false && refreshes === 2);
  }

  // syncChrome updates #btn-reverse (sole direction control)
  const syncDirSrc = sliceSource(src, "var back = backwardEffective();", "if (rangePillsFor !== G.N)");
  {
    function makeEl() {
      const classes = new Set();
      const attrs = {};
      return {
        hidden: false,
        disabled: false,
        textContent: "",
        attrs,
        classList: {
          toggle(name, force) { if (force) classes.add(name); else classes.delete(name); },
          contains(name) { return classes.has(name); }
        },
        setAttribute(k, v) { attrs[k] = v; }
      };
    }
    const btnRev = makeEl(), lblRev = makeEl();
    const map = { "btn-reverse": btnRev, "lbl-reverse": lblRev };
    runInPlayContext(
      playBackwardSrc(src) + "\n" + syncDirSrc,
      {
        G: { N: 36 },
        guideActive: false,
        won: false,
        workBackward: false,
        document: { getElementById(id) { return map[id] || null; } },
        t(key, vars) { return key + ":" + (vars && vars.n); }
      }
    );
    check(label + " syncChrome forward state for #btn-reverse",
      btnRev.hidden === false && btnRev.disabled === false &&
      lblRev.textContent === "1 → 36" && !btnRev.classList.contains("on") &&
      btnRev.attrs["aria-label"] === "dirForwardAria:36");

    runInPlayContext(
      playBackwardSrc(src) + "\nworkBackward = true;\n" + syncDirSrc,
      {
        G: { N: 36 },
        guideActive: false,
        won: true,
        workBackward: true,
        document: { getElementById(id) { return map[id] || null; } },
        t(key, vars) { return key + ":" + (vars && vars.n); }
      }
    );
    check(label + " syncChrome backward+won state for #btn-reverse",
      btnRev.hidden === false && btnRev.disabled === true &&
      lblRev.textContent === "36 → 1" && btnRev.classList.contains("on") &&
      btnRev.attrs["aria-label"] === "dirBackwardAria:36");

    runInPlayContext(
      playBackwardSrc(src) + "\nworkBackward = true;\n" + syncDirSrc,
      {
        G: { N: 36 },
        guideActive: true,
        won: false,
        workBackward: true,
        document: { getElementById(id) { return map[id] || null; } },
        t(key, vars) { return key + ":" + (vars && vars.n); }
      }
    );
    check(label + " syncChrome hides #btn-reverse during guided starter",
      btnRev.hidden === true);
  }

  // Clear-all menu click closes menu then clears, and is undoable (snapshot taken before clearing);
  // the visible Clear tile calls the same undoable clearAllPlaced with no confirmation.
  check(label + " #btn-clearall listener closes menu then calls clearAllPlaced",
    /document\.getElementById\("btn-clearall"\)\.addEventListener\("click", function \(\) \{\s*closeMenu\(\);\s*clearAllPlaced\(\);\s*\}\);/.test(src));
  check(label + " #btn-clear tile listener calls clearAllPlaced directly",
    /document\.getElementById\("btn-clear"\)\.addEventListener\("click", function \(\) \{\s*clearAllPlaced\(\);\s*\}\);/.test(src));
  {
    const clearSrc = sliceSource(src, "function clearAllPlaced()", "var cellLongPressWindowBound");
    const snapshots = [];
    const msgs = [];
    let refreshed = 0, saved = 0;
    const placed = new Map([[2, 5], [3, 6]]);
    const placedByNum = new Map([[5, 2], [6, 3]]);
    const ctx = runInPlayContext(clearSrc + "\nclearAllPlaced();", {
      G: { N: 36 },
      won: false,
      placed,
      placedByNum,
      armedCell: 2,
      pendingReplaceNum: 4,
      selectedNum: 5,
      selectedCell: 2,
      clearHintRing() {},
      snapshot(arg) { snapshots.push({ arg, entries: [...placed.entries()] }); },
      firstUnplacedNum() { return 1; },
      setMsg(k) { msgs.push(k); },
      refresh() { refreshed++; },
      saveDailyProgress() { saved++; }
    });
    check(label + " clearAllPlaced empties placed, takes undo snapshot, refreshes",
      ctx.placed.size === 0 && ctx.placedByNum.size === 0 &&
      snapshots.length === 1 && snapshots[0].arg === null &&
      snapshots[0].entries.length === 2 &&
      msgs.join(",") === "msgCleared" && refreshed === 1 && saved === 1);
  }

  // Howto copy mentions the visible Clear / Vider tile (EN + FR)
  const howtoT = extractQuoted(src, "howtoC5T");
  const howtoP = extractQuoted(src, "howtoC5P");
  check(label + " howtoC5T EN+FR list Clear / Vider",
    howtoT.length === 2 &&
    howtoT[0].includes("Clear") && howtoT[0].includes("Reverse") &&
    howtoT[1].includes("Vider") && howtoT[1].includes("Inverser"));
  check(label + " howtoC5P EN+FR describe Clear / Vider as undoable",
    howtoP.length === 2 &&
    howtoP[0].includes("Clear empties the board") && howtoP[0].includes("Undo brings it back") &&
    howtoP[1].includes("Vider vide le plateau") && howtoP[1].includes("Annuler le restaure"));
}

// ---- site production drawExtend / drawCommit ----
assertDrawExtend("site", html);
assertTileSwap("site", html);
// Sheet bottom clearance (Android gesture bar, 2026-12-27): fixed
// backdrop pads by the bottom inset, sheet capped by padded backdrop,
// body can shrink/scroll, foot pinned — Start Puzzle never clipped.
check("clear tile + menu row disabled when won/empty, styled disabled",
  html.includes('document.getElementById("btn-clear").disabled = won || placed.size === 0;') &&
  html.includes('document.getElementById("btn-clearall").disabled = won || placed.size === 0;') &&
  html.includes(".menu-row:disabled"));
check("sheet backdrop clears bottom safe-area inset",
  /\.backdrop \{[^}]*padding-bottom: max\(env\(safe-area-inset-bottom/.test(html) &&
  html.includes("var(--safe-area-inset-bottom, 0px)"));
check("sheet max-height capped by padded backdrop",
  html.includes("max-height: min(88dvh, 100%)"));
check("sheet body shrinks and scrolls, head/foot pinned",
  html.includes(".sheet-head, .sheet-foot { flex: none; }") &&
  /\.sheet-body \{[^}]*min-height: 0/.test(html));
{
  const ctx = bootDraw(html, { givens: [[0, 28], [7, 21]] });
  const st = stroke(ctx, { anchorNum: 28, dir: -1, startCell: 0 });
  for (let c = 1; c <= 6; c++) ctx.drawExtend(c);
  check("backward stroke from 28 lays 27..22",
    [...st.nums.values()].join(",") === "27,26,25,24,23,22",
    [...st.nums.values()].join(","));
  ctx.drawExtend(7);
  check("backward stroke may lock through given 21 on its own cell",
    st.nums.get(7) === 21 && st.trail[st.trail.length - 1] === 7);
}
{
  const ctx = bootDraw(html, { givens: [[7, 21]], placed: [[0, 22]] });
  const st = stroke(ctx, { anchorNum: 22, dir: -1, startCell: 0 });
  ctx.drawExtend(1);
  check("empty cell refuses 21 while given 21 exists elsewhere",
    st.trail.length === 0);
}
{
  const ctx = bootDraw(html, { givens: [[7, 4]], placed: [[0, 2]] });
  const st = stroke(ctx, { anchorNum: 2, startCell: 0 });
  ctx.drawExtend(3);
  check("BFS jump refused when an intermediate number is a given elsewhere",
    st.trail.length === 0 && st.nums.size === 0);
}
assertDrawCommitGuard("site", html);
assertDrawStrokeDir("site", html);
assertGivenTap("site", html);
assertWinShareTitle("site", html);
assertHintCopy("site", html);
assertLongPressFlags("site", html);

// ---- Android src page: same key assertions ----
if (androidHtml) {
  assertDrawExtend("android", androidHtml);
  assertDrawCommitGuard("android", androidHtml);
  assertDrawStrokeDir("android", androidHtml);
  assertGivenTap("android", androidHtml);
  assertWinShareTitle("android", androidHtml);
  assertHintCopy("android", androidHtml);
  assertLongPressFlags("android", androidHtml);
} else {
  console.log("SKIP: Android page not found at " + androidPath +
    " (private repo; set SIXWAYS_ANDROID_HTML to run parity assertions)");
}

// ---- AASA ----
let aasa;
try {
  aasa = JSON.parse(readFileSync(aasaPath, "utf8"));
  check("AASA JSON parses", true);
} catch (err) {
  check("AASA JSON parses", false, String(err));
}

function applePathMatch(pattern, path) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  return new RegExp("^" + escaped + "$").test(path);
}

function aasaMatches(doc, url) {
  const u = new URL(url, "https://sixways.app");
  const details = (((doc || {}).applinks || {}).details) || [];
  for (const d of details) {
    const ids = d.appIDs || (d.appID ? [d.appID] : []);
    if (!ids.includes("D5KL6T8AV3.com.sixways.app") && d.appID !== "D5KL6T8AV3.com.sixways.app") continue;
    const components = d.components || [];
    for (const c of components) {
      if (c.exclude) continue;
      if (c["/"] && applePathMatch(c["/"], u.pathname)) return true;
    }
    for (const p of d.paths || []) {
      const pat = p.startsWith("NOT ") ? p.slice(4) : p;
      if (applePathMatch(pat, u.pathname) && !p.startsWith("NOT ")) return true;
    }
  }
  return false;
}

if (aasa) {
  const ids = [];
  for (const d of (aasa.applinks && aasa.applinks.details) || []) {
    if (d.appID) ids.push(d.appID);
    if (d.appIDs) ids.push(...d.appIDs);
  }
  check("AASA keeps appID D5KL6T8AV3.com.sixways.app",
    ids.includes("D5KL6T8AV3.com.sixways.app"));
  check("AASA matches /play", aasaMatches(aasa, "https://sixways.app/play"));
  check("AASA matches /play/", aasaMatches(aasa, "https://sixways.app/play/"));
  check("AASA matches /play/?b=x", aasaMatches(aasa, "https://sixways.app/play/?b=x"));
  check("AASA matches /play?b=x", aasaMatches(aasa, "https://sixways.app/play?b=x"));
}

console.log(passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
