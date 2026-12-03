/* What an item still owes, live as its boxes are typed (V-7.12.1).

   Record packing shows it above every item — "241 still pending · PO …" —
   and, under the boxes, the orders those boxes clear, oldest first. Edit
   invoice shows the same for every line it holds and every item it adds.

   `open` is the orders still holding an item, oldest first, each with what it
   still owes: `{ po, date, open }` from the open-orders API, or the balance
   register's `{ po, date, remaining }`. */

const owes = (o) => Math.max(0, Number(o?.open ?? o?.remaining) || 0);
const whole = (n) => Math.max(0, Math.floor(Number(n) || 0));

/** The orders `typed` boxes clear, oldest first, and the boxes no order
 *  holds — the stand-in for the ledger's own answer until it arrives. */
export function walkOldest(open, typed) {
  let left = whole(typed);
  const legs = [];
  (open || []).forEach((o) => {
    if (left <= 0) return;
    const take = Math.min(owes(o), left);
    if (take <= 0) return;
    left -= take;
    // Two lines of one order are one order to whoever reads the tag.
    const prev = legs.find((l) => l.po === o.po);
    if (prev) { prev.boxes += take; prev.closes = prev.closes && take >= owes(o); }
    else legs.push({ po: o.po, date: o.date, boxes: take, closes: take >= owes(o) });
  });
  return { legs, spare: left };
}

/** The ledger's answer for `typed` boxes when it is for that very figure —
 *  otherwise (still on its way, or for a figure since retyped) the walk down
 *  the open orders. */
export function legsFor(srv, open, typed) {
  const n = whole(typed);
  if (!n) return { legs: [], spare: 0 };
  if (srv && (srv.legs || []).reduce((s, l) => s + whole(l.boxes), 0) + whole(srv.spare) === n) return srv;
  return walkOldest(open, n);
}

/** What is still owed once `legs` are cleared: the boxes, and the orders
 *  that still hold some, oldest first. */
export function projectOwed(open, legs) {
  const taken = {};
  (legs || []).forEach((l) => { taken[l.po] = (taken[l.po] || 0) + whole(l.boxes); });
  const held = {};
  const order = [];
  (open || []).forEach((o) => {
    if (!(o.po in held)) order.push(o.po);
    held[o.po] = (held[o.po] || 0) + owes(o);
  });
  const pos = order.filter((po) => held[po] > (taken[po] || 0));
  const boxes = order.reduce((n, po) => n + Math.max(0, held[po] - (taken[po] || 0)), 0);
  return { boxes, pos };
}

/** The orders an item's boxes stood on, handed back to it — what it owes with
 *  one invoice left out, when only the balance register and that invoice's
 *  own legs are to hand. Merged by order, oldest first. */
export function withLegsBack(open, legs) {
  const by = new Map();
  (open || []).forEach((o) => by.set(o.po, { po: o.po, date: o.date, open: owes(o) }));
  (legs || []).forEach((l) => {
    const e = by.get(l.po) || { po: l.po, date: l.date, open: 0 };
    e.open += whole(l.boxes);
    by.set(l.po, e);
  });
  return [...by.values()].sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")) || String(a.po).localeCompare(String(b.po)));
}
