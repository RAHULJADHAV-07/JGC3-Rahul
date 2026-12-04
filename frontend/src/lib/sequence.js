/* The order items are listed in, everywhere — Setup → Additional settings →
   Groups & order (V-7.12.3).

   One board holds it all:
     1. the Groups, top to bottom — the order they print in;
     2. inside a group, its sub-groups in turn (Oswin's BST pipes, then the M/F
        ones; the labels, then the boxes, then the tapes). An item goes in the
        first sub-group one of whose words its code, GD code, size band or
        description holds — anything else in the group's "everything else";
     3. then its suppliers, in the order set for that group (Kiran, Hansa, VP);
        a supplier not placed yet follows them, by name;
     4. then by size and length (pipes and tubes: bore, size band, length, a
        plain pipe ahead of its PH twin) or A → Z by code (the fittings).

   An item with no Group yet is listed under its supplier's
   (defaultProductGroup). The API sends the board resolved — `group_layout`,
   suppliers as ids — and this sorts what the browser lays out itself (the
   documents). Mirrors calc.item_rank on the server, which numbers the cartons
   in the same order. Keep the two in step.

   The ranges below (Oswin, VP-PP, Hansa-GRN …) no longer decide the order;
   they still say which of a supplier's own books a line belongs on. */

import { PRODUCT_GROUPS, PG_PIPES, PG_HYDRO, PG_PP, PG_NYLON, PG_PACKING, defaultProductGroup } from "./productGroups.js";

export const RANGES = ["Oswin", "VP-PP", "Hansa-PP", "Hansa-GRN", "VP-GRN", "Kiran"];

const KNOWN = Object.fromEntries(RANGES.map((k) => [k.toLowerCase(), k]));

export const SUPPLIER_RANGE = "sup:";
export const isSupplierRange = (k) => String(k || "").startsWith(SUPPLIER_RANGE);

const INCH_TO_MM = { 0.5: 15, 0.75: 20, 1: 25, 1.25: 32, 1.5: 40, 2: 50, 2.5: 65, 3: 80, 4: 100 };

/* Accepts an item in either spelling — the API's (source_sheet, sticker_rule)
   or the document engine's (sourceSheet, stickerRule). */
const pick = (it, a, b) => (it?.[a] ?? it?.[b] ?? "");

/* The known range a supplier code names, or "" for any other supplier. */
function codeRange(supplierCode, grn = false) {
  const code = String(supplierCode || "").trim().toLowerCase();
  if (code.startsWith("oswin")) return "Oswin";
  if (code.startsWith("vp")) return grn ? "VP-GRN" : "VP-PP";
  if (code.startsWith("hansa")) return grn ? "Hansa-GRN" : "Hansa-PP";
  if (code.startsWith("kiran")) return "Kiran";
  return "";
}

/* `supplier` is the supplier itself (or just its code): one no known range
   belongs to is a range of its own. */
export function rangeKey(it, supplier = "") {
  const sheet = String(pick(it, "source_sheet", "sourceSheet")).trim().toLowerCase();
  if (KNOWN[sheet]) return KNOWN[sheet];
  const grn = String(pick(it, "sticker_rule", "stickerRule")).toLowerCase() === "grn";
  const known = codeRange(typeof supplier === "string" ? supplier : supplier?.code, grn);
  if (known) return known;
  return typeof supplier === "object" && supplier?.id ? SUPPLIER_RANGE + supplier.id : "";
}

/* The bore in millimetres: "15", '1/2"', '1-1/4"', or the "15 MM (1/2")" the
   group is named. Unknown sorts last. */
export function boreMm(it) {
  const raw = String(it?.size ?? "").trim();
  if (raw && Number.isFinite(Number(raw))) return Number(raw);
  const m = /^\s*(\d+)(?:\s*[-\s.]\s*(\d+)\s*\/\s*(\d+)|\s*\/\s*(\d+))?\s*(?:"|in|inch)/i.exec(raw);
  if (m) {
    const whole = Number(m[1]);
    const inches = m[2] ? whole + Number(m[2]) / Number(m[3]) : m[4] ? whole / Number(m[4]) : whole;
    const key = Math.round(inches * 100) / 100;
    return INCH_TO_MM[key] ?? Math.round(inches * 25.4);
  }
  const g = /(\d+(?:\.\d+)?)\s*MM/i.exec(String(it?.group ?? ""));
  return g ? Number(g[1]) : 1e9;
}

/* Where a pipe sits among those of its bore: [nominal length, the code it
   shares with its PH twin, 0 plain / 1 PH].

   A pipe's GD code spells out what it is — PE 25 24 is 25 MM by 24 inches, and
   a PH after it is the same pipe cut to a round metric length. The plain pipe
   leads and its PH twin follows; the master's length cannot decide that, since
   up to 25 MM the plain ones are cut to inches (PE2524 is 610 mm) and the PH
   ones are shorter (600 mm). A code that does not read as a length, or does
   not agree with the master's to within a tenth, goes by the master.
   Mirrors calc.pipe_length. */
const PIPE_CODE = /^([A-Z]+)[\s-]*(\d{2})(\d{2})[\s-]*(PH)?$/;

export function pipeLength(it) {
  const n = Number(String(it?.length ?? "").trim());
  const length = Number.isFinite(n) ? n : 0;
  const gd = String(it?.gd || it?.code || "").trim().toUpperCase();
  const m = PIPE_CODE.exec(gd);
  if (!m) return [length, gd, 0];
  const inches = Number(m[3]);
  const stem = m[1] + m[2] + m[3];
  const ph = m[4] ? 1 : 0;
  if (length && Math.abs(inches * 25.4 - length) > length / 10) return [length, stem, ph];
  return [inches * 25, stem, ph];
}

/* ---- Groups & order ---- */
export const SORT_SIZE = "size";   // size, then length
export const SORT_CODE = "code";   // A → Z by code
export const REST_PART = "rest";

/* Suppliers are named here by a word their code or name starts with — the
   saved board keeps their ids. Mirrors calc.DEFAULT_LAYOUT. */
export const DEFAULT_LAYOUT = {
  [PG_PIPES]: { sort: SORT_SIZE, suppliers: ["oswin"], parts: [
    { id: REST_PART, name: "BST", rest: true, words: [] },
    { id: "mf", name: "M/F", words: ["PMF", "M X F", "M/F"] },
  ] },
  [PG_HYDRO]: { sort: SORT_SIZE, suppliers: ["oswin"], parts: [] },
  [PG_PP]: { sort: SORT_CODE, suppliers: ["kiran", "hansa", "vp"], parts: [] },
  [PG_NYLON]: { sort: SORT_CODE, suppliers: ["hansa", "vp"], parts: [] },
  [PG_PACKING]: { sort: SORT_CODE, suppliers: ["hansa", "pushpam"], parts: [
    { id: "labels", name: "Printed Paper Labels", words: ["LABEL", "PAPER"] },
    { id: "boxes", name: "Corrugated Boxes", words: ["CORRUGATED", "CARTON", "BOX"] },
    { id: "tapes", name: "Self Adhesive Tapes", words: ["TAPE"] },
    { id: REST_PART, name: "", rest: true, words: [] },
  ] },
};

const MAX_PARTS = 12;
const MAX_WORDS = 20;
export const squash = (t) => String(t ?? "").replace(/\s+/g, " ").trim();

const lookup = (table, name) => {
  if (!table || typeof table !== "object") return null;
  const key = squash(name).toLowerCase();
  const k = Object.keys(table).find((x) => squash(x).toLowerCase() === key);
  return k == null ? null : table[k];
};

/* [{id, name, rest, words}] — words in capitals, at most one "everything
   else" (put last when none was given), a sub-group with no words left out.
   Mirrors calc.clean_parts. */
export function cleanParts(parts) {
  const out = [], ids = new Set();
  let hasRest = false;
  (Array.isArray(parts) ? parts : []).slice(0, MAX_PARTS + 1).forEach((p) => {
    if (!p || typeof p !== "object") return;
    const rest = !!p.rest;
    if (rest && hasRest) return;
    const words = [];
    if (!rest) {
      (Array.isArray(p.words) ? p.words : []).slice(0, MAX_WORDS).forEach((w) => {
        const t = squash(w).toUpperCase().slice(0, 40);
        if (t && !words.includes(t)) words.push(t);
      });
      if (!words.length) return;
    }
    let id = rest ? REST_PART : (String(p.id || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 24) || `p${out.length}`);
    while (ids.has(id)) id = `${id.slice(0, 20)}${out.length}`;
    ids.add(id);
    hasRest = hasRest || rest;
    out.push({ id, name: squash(p.name).slice(0, 60), rest, words });
  });
  if (!hasRest) out.push({ id: REST_PART, name: "", rest: true, words: [] });
  return out;
}

const supplierWords = (s) => `${s?.code || ""} ${s?.name || ""}`.toLowerCase();
const escRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* Supplier ids in the order a group lists them — an entry is an id, or a word
   a supplier's code or name starts with. Mirrors calc.resolve_suppliers. */
export function resolveSuppliers(entries, suppliers = []) {
  const out = [];
  const list = (suppliers || []).filter((s) => s?.id);
  const byId = new Set(list.map((s) => s.id));
  const ordered = [...list].sort((a, b) => {
    const x = String(a.name || a.code || "").toLowerCase(), y = String(b.name || b.code || "").toLowerCase();
    return x < y ? -1 : x > y ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  (Array.isArray(entries) ? entries : []).forEach((e) => {
    const t = String(e ?? "").trim();
    if (!t) return;
    const found = byId.has(t) ? [t]
      : ordered.filter((s) => new RegExp(`\\b${escRe(t.toLowerCase())}`).test(supplierWords(s))).map((s) => s.id);
    found.forEach((id) => { if (!out.includes(id)) out.push(id); });
  });
  return out;
}

/* The board as it stands, one entry per group on the list, in its order.
   Mirrors calc.resolve_layout. */
export function resolveLayout(names, saved, suppliers = []) {
  return (names || []).map((name) => {
    const cfg = lookup(saved, name) || lookup(DEFAULT_LAYOUT, name) || {};
    return {
      name,
      sort: cfg.sort === SORT_SIZE || cfg.sort === SORT_CODE ? cfg.sort : SORT_CODE,
      suppliers: resolveSuppliers(cfg.suppliers, suppliers),
      parts: cleanParts(cfg.parts),
    };
  });
}

export const defaultLayout = (suppliers = []) => resolveLayout(PRODUCT_GROUPS, null, suppliers);

/* The Group an item is listed under: its own, else its supplier's. */
export function itemGroup(it, supplier = "") {
  const own = squash(pick(it, "product_group", "productGroup"));
  if (own) return own;
  return defaultProductGroup(supplier || "", {
    group: it?.group, code: it?.code, gd: it?.gd, sticker_rule: pick(it, "sticker_rule", "stickerRule"),
  });
}

/* Which sub-group of its group an item falls in — its index in `parts`. */
export function itemPart(it, parts = []) {
  const text = squash(["code", "gd", "group", "description"].map((k) => String(it?.[k] || "")).join(" ")).toUpperCase();
  const at = parts.findIndex((p) => !p.rest && (p.words || []).some((w) => w && text.includes(w)));
  if (at >= 0) return at;
  const rest = parts.findIndex((p) => p.rest);
  return rest >= 0 ? rest : parts.length;
}

const NO_GROUP = { sort: SORT_CODE, suppliers: [], parts: cleanParts([]) };

/* Where an item sits: its group, sub-group and supplier on the board. */
function placeOf(it, supplier, layout) {
  const groups = layout || defaultLayout([]);
  const own = itemGroup(it, supplier);
  const name = own.toLowerCase();
  const found = groups.findIndex((g) => String(g.name).toLowerCase() === name);
  const g = found >= 0 ? groups[found] : NO_GROUP;
  const part = itemPart(it, g.parts);
  return { groups, found, g, own, off: found >= 0 ? "" : (name || "\uffff"), part };
}

/* A sort key: [group, group not on the list, sub-group, supplier, supplier not
   placed, bore, size band, length, code shared with the PH twin, PH, GD code,
   code]. Mirrors calc.item_rank. */
export function itemRank(it, supplier = "", layout) {
  const { groups, found, g, off, part } = placeOf(it, supplier, layout);
  const sid = typeof supplier === "object" && supplier ? supplier.id : undefined;
  const order = g.suppliers || [];
  const sAt = sid != null && order.includes(sid) ? order.indexOf(sid) : order.length;
  const sName = sAt < order.length ? ""
    : (typeof supplier === "string" ? supplier : String(supplier?.name || supplier?.code || "")).toLowerCase();
  const gd = String(it?.gd || it?.code || "");
  const code = String(it?.code || "");
  const head = [found >= 0 ? found : groups.length, off, part, sAt, sName];
  if (g.sort === SORT_SIZE) {
    const [len, stem, ph] = pipeLength(it);
    return [...head, boreMm(it), String(it?.group || ""), len, stem, ph, gd, code];
  }
  return [...head, 0, "", 0, gd, 0, gd, code];
}

/* Which block — group and sub-group — an item sits in. `label` is what a
   heading prints ("PP Moulded Fittings", "PP Extruded Pipes – BST, M/F · M/F");
   `range` its supplier's range, for the papers that still go by it. */
export function itemBlock(it, supplier = "", layout) {
  const { groups, found, g, own, off, part } = placeOf(it, supplier, layout);
  const p = g.parts[part] || { id: REST_PART, name: "", rest: true };
  const group = found >= 0 ? groups[found].name : own;
  return {
    range: rangeKey(it, supplier), at: found >= 0 ? found : groups.length, part,
    key: `${found >= 0 ? found : groups.length}|${off}#${p.id}`,
    group, name: p.name || "", rest: !!p.rest,
    label: group ? (p.name ? `${group} · ${p.name}` : group) : (p.name || "No group"),
  };
}

/* Letter by letter, as the server compares them — not localeCompare, which
   passes over a hyphen or a capital, so that the papers could list two codes
   the other way round from the cartons the server numbered. */
export const cmpKey = (a, b) => {
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x === y) continue;
    if (typeof x === "number" && typeof y === "number") return x - y;
    const s = String(x), t = String(y);
    if (s !== t) return s < t ? -1 : 1;
  }
  return 0;
};

/* A comparator over items, given the suppliers they point at. `getItem` lets
   it sort anything that carries an item (a line, a row) rather than the item
   itself. Stable: equal items keep the order they came in. */
export function bySequence({ suppliers = [], layout, getItem = (x) => x, supplierOf } = {}) {
  const supOf = Object.fromEntries((suppliers || []).map((s) => [s.id, s]));
  const board = layout || defaultLayout(suppliers);
  const keyOf = (x) => {
    const it = getItem(x) || {};
    const sid = supplierOf ? supplierOf(x) : (it.supplier_id ?? it.supplierId);
    return itemRank(it, supOf[sid] || "", board);
  };
  return (a, b) => cmpKey(keyOf(a), keyOf(b));
}

/* A function naming the block anything that carries an item sits in, for the
   headings a list is broken up by. Same arguments as bySequence. */
export function blockOf({ suppliers = [], layout, getItem = (x) => x, supplierOf } = {}) {
  const supOf = Object.fromEntries((suppliers || []).map((s) => [s.id, s]));
  const board = layout || defaultLayout(suppliers);
  return (x) => {
    const it = getItem(x) || {};
    const sid = supplierOf ? supplierOf(x) : (it.supplier_id ?? it.supplierId);
    return itemBlock(it, supOf[sid] || "", board);
  };
}

/* The heading each row of an ordered list opens, if any: the block's label
   where the block changes — or nothing at all when the whole list is one
   block, so a list of one range reads exactly as it always did. */
export function blockHeads(rows, block) {
  const blocks = rows.map(block);
  if (new Set(blocks.map((b) => b.key)).size < 2) return rows.map(() => null);
  return blocks.map((b, i) => (i === 0 || blocks[i - 1].key !== b.key ? b.label : null));
}

/* Sorted copy — never mutates what it was handed. */
export const sortBySequence = (list, opts) => {
  const cmp = bySequence(opts);
  return (list || []).map((x, i) => [x, i]).sort((p, q) => cmp(p[0], q[0]) || p[1] - q[1]).map(([x]) => x);
};
