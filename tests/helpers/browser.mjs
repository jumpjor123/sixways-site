import { readFileSync } from "node:fs";
import vm from "node:vm";
import { repoPath } from "./repo.mjs";

const COUNT_SRC = readFileSync(repoPath("assets/count.js"), "utf8");

function makeStorage(mode, initial) {
  const data = new Map(Object.entries(initial || {}));
  if (mode === "blocked") {
    return {
      getItem() { throw new Error("blocked"); },
      setItem() { throw new Error("blocked"); },
      removeItem() { throw new Error("blocked"); }
    };
  }
  if (mode === "discard") {
    return {
      getItem() { return null; },
      setItem() { /* write silently dropped */ },
      removeItem() {}
    };
  }
  return {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(String(key), String(value)); },
    removeItem(key) { data.delete(key); },
    _data: data
  };
}

export function loadCountJs(options = {}) {
  const href = options.href || "https://sixways.app/";
  const location = new URL(href);
  const fetches = [];
  const sessionStorage = makeStorage(options.sessionMode || "ok", options.session);
  const localStorage = makeStorage(options.localMode || "ok", options.local);
  const listeners = [];

  const document = {
    referrer: options.referrer || "",
    currentScript: options.dataEvent
      ? { getAttribute(name) { return name === "data-event" ? options.dataEvent : null; } }
      : { getAttribute() { return null; } },
    addEventListener(type, fn) { listeners.push({ type, fn }); }
  };

  const window = {
    location,
    sessionStorage,
    localStorage,
    fetch(url, init) {
      fetches.push({ url: String(url), init: init || {} });
      return Promise.resolve({ ok: true });
    },
    SIXWAYS_COUNT_ENDPOINT: options.endpoint
  };
  window.window = window;
  window.document = document;

  const context = {
    window,
    document,
    URL,
    URLSearchParams,
    Date,
    encodeURIComponent,
    console,
    fetch: window.fetch
  };
  vm.createContext(context);
  vm.runInContext(COUNT_SRC, context, { filename: "assets/count.js" });

  return {
    window,
    document,
    fetches,
    sessionStorage,
    localStorage,
    listeners,
    bucket: window.SixwaysSrc,
    events() {
      return fetches.map((f) => new URL(f.url, href).searchParams.get("e"));
    }
  };
}

export function extractInlineScript(html) {
  const match = html.match(/<script>([\s\S]*?)<\/script>/);
  if (!match) throw new Error("alias page has no inline script");
  return match[1];
}

export function runAlias(html, options = {}) {
  const href = options.href || "https://sixways.app/ig";
  const locationUrl = new URL(href);
  let replaced = null;
  const sessionStorage = makeStorage(options.sessionMode || "ok", options.session);
  const location = {
    get href() { return locationUrl.href; },
    get search() { return locationUrl.search; },
    get hash() { return locationUrl.hash; },
    get hostname() { return locationUrl.hostname; },
    replace(dest) { replaced = dest; }
  };
  const window = { sessionStorage, location };
  window.window = window;
  const context = {
    window,
    location,
    URL,
    URLSearchParams,
    console
  };
  vm.createContext(context);
  vm.runInContext(extractInlineScript(html), context, { filename: "alias.html" });
  return {
    replaced,
    sessionStorage,
    stored: sessionStorage.getItem ? safeGet(sessionStorage, "sixways.src") : null
  };
}

function safeGet(storage, key) {
  try { return storage.getItem(key); } catch (e) { return null; }
}

export function aliasHtml(relPath) {
  return readFileSync(repoPath(relPath), "utf8");
}
