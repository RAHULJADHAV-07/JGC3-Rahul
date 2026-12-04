/* The Group an item belongs to (V-7.12.2) — Setup → Additional settings →
   Groups, picked on every item (Setup → Items → Group).

   What the goods ARE, as the client names its product lines. The list is
   editable — renamed, added to, taken off — and these five are what it starts
   with. An item is given its supplier's until somebody picks another on the
   item. Mirrors backend app/calc.py (PRODUCT_GROUPS, default_product_group) —
   keep the two in step.

   The papers read the Group to decide which table an item prints in (docs/
   common.js familyOf): a pipe or tube group is the extruded pipes, a nylon one
   the nylon fittings, a moulded one the PP fittings, the labels / boxes / tapes
   one the corrugated boxes. A group added here whose name says none of those
   leaves the item where its size band puts it, as before. */

export const PG_PIPES = "PP Extruded Pipes – BST, M/F";
export const PG_HYDRO = "Hydro Tubes (PFH)";
export const PG_PP = "PP Moulded Fittings";
export const PG_NYLON = "Nylon Moulded Fittings";
export const PG_PACKING = "Printed Paper Labels, Corrugated Boxes, Self Adhesive Tapes";
export const PRODUCT_GROUPS = [PG_PIPES, PG_HYDRO, PG_PP, PG_NYLON, PG_PACKING];

/* The Group an item starts in, from its supplier ({code, name} or text) and
   what the master already says of it — its size band (`group`), code and
   range (`sticker_rule`). "" when nothing says. */
export function defaultProductGroup(supplier, item = {}) {
  const sup = (typeof supplier === "string" ? supplier : `${supplier?.code || ""} ${supplier?.name || ""}`).toLowerCase();
  const g = String(item.group || "").trim().toLowerCase();
  const c = String(item.code || item.gd || "").trim().toUpperCase();
  const rule = String(item.sticker_rule ?? item.stickerRule ?? "").toLowerCase();
  if (g.includes("corrugated") || g.includes("carton") || /^GD\d/.test(c) || g.includes("label") || g.includes("tape")) return PG_PACKING;
  if (g.includes("hydro") || c.startsWith("PFH")) return PG_HYDRO;
  if (rule === "grn" || g.includes("grn") || g.includes("nylon")) return PG_NYLON;
  if (g.includes("moulded")) return PG_PP;
  if (sup.includes("oswin") || rule === "oswin" || /\d\s*mm|pipe|tube|m\/f/.test(g)) return PG_PIPES;
  if (/\bkiran\b|\bhansa\b|\bvp\b|^vp/.test(sup.trim())) return PG_PP;
  return "";
}

/* Which family of the papers a Group's name stands for — "box" | "grn" |
   "ppm" | "pipe" — or null when the name says none of them. */
export function groupFamily(name) {
  const g = String(name || "").trim().toLowerCase();
  if (!g) return null;
  if (/corrugated|label|tape|carton|\bbox/.test(g)) return "box";
  if (/nylon|\bgrn\b/.test(g)) return "grn";
  if (/moulded|molded|fitting/.test(g)) return "ppm";
  if (/pipe|tube|extruded|hydro/.test(g)) return "pipe";
  return null;
}

/* The Group most of a supplier's items are in — what a new item of theirs is
   offered first. Falls back to defaultProductGroup. */
export function supplierGroup(supplier, items = [], item = {}) {
  const count = new Map();
  (items || []).forEach((i) => {
    const pg = String(i?.product_group || "").trim();
    if (pg && supplier?.id && i.supplier_id === supplier.id) count.set(pg, (count.get(pg) || 0) + 1);
  });
  const own = defaultProductGroup(supplier, item);
  if (own) return own;
  let best = "", n = 0;
  count.forEach((v, k) => { if (v > n) { best = k; n = v; } });
  return best;
}
