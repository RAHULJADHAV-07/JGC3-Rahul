/* The shipment's weights (V-7.12.0).

   Nobody types the nett or the gross weight any more: both are the packing
   list's own — each line's boxes × the item's weight a box. The gross is then
   brought to the nearest 100 kg (6568 → 6600, 6540 → 6500), the difference
   spread over the five heaviest lines in proportion to their own gross, so
   every paper — the customs and commercial invoices, the packing lists, the
   shipping instructions, the VGM, the CWD — states the same round figure and
   the lines still add up to it. The lines that took a share are marked, and
   the preview highlights them.

   By air the gross is left as packed: the airline weighs the cargo and
   charges on it, so a rounded figure would only disagree with its waybill. */

export const GROSS_ROUND_TO = 100;
export const GROSS_SPREAD_OVER = 5;

const round3 = (x) => Math.round((Number(x) || 0) * 1000) / 1000;

/** `grosses` — each line's gross as packed, in the invoice's order. Returns the
 *  adjustment for each line (0 for most), the packed and the rounded total,
 *  and the lines that took a share (heaviest first). */
export function roundGross(grosses, { to = GROSS_ROUND_TO, over = GROSS_SPREAD_OVER } = {}) {
  const g = (grosses || []).map((x) => Number(x) || 0);
  const raw = round3(g.reduce((n, x) => n + x, 0));
  const adj = g.map(() => 0);
  const none = { adj, raw, gross: raw, diff: 0, lines: [] };
  if (!(raw > 0) || !(to > 0)) return none;
  const target = Math.round(raw / to) * to;
  const diff = round3(target - raw);
  // Nothing to do on a round figure — and a consignment under 50 kg is never
  // rounded down to nothing.
  if (!diff || target <= 0) return none;
  const top = g.map((x, i) => [i, x]).filter(([, x]) => x > 0)
    .sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, over);
  const base = top.reduce((n, [, x]) => n + x, 0);
  // A shipment too light to take the cut without a line going below nothing
  // is left as packed.
  if (!(base > 0) || top.some(([, x]) => x + (diff * x) / base <= 0)) return none;
  let left = diff;
  top.forEach(([i, x], k) => {
    if (k === 0) return;
    adj[i] = round3((diff * x) / base);
    left = round3(left - adj[i]);
  });
  adj[top[0][0]] = left;              // the heaviest takes what the grams leave
  return { adj, raw, gross: target, diff, lines: top.map(([i]) => i) };
}

/** Whether a shipment's gross is rounded — by sea and by land, not by air. */
export const roundsGross = (ship) => String(ship?.mode || "").trim().toLowerCase() !== "air";

/** The weights the papers will print for an API invoice — for the screens
 *  that show them before a paper is built (the shipment details). `items` are
 *  the API's item rows. */
export function invoiceWeights(inv, items, ship = inv?.ship) {
  const byId = new Map((items || []).map((i) => [i.id, i]));
  let net = 0;
  const grosses = (inv?.lines || []).map((l) => {
    const it = byId.get(l.item_id) || {};
    const boxes = Number(l.boxes) || 0;
    net += boxes * (Number(it.net_per_box) || 0);
    return boxes * (Number(it.gross_per_box) || 0);
  });
  const r = roundsGross(ship) ? roundGross(grosses) : { raw: round3(grosses.reduce((n, x) => n + x, 0)), lines: [] };
  return { net: round3(net), gross: r.gross ?? r.raw, rawGross: r.raw, adjusted: r.lines.length };
}
