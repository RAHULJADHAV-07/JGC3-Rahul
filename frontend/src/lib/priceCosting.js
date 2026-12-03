/* The unified price list's arithmetic (V-7.11.0) — what one piece is
   estimated to cost, the FOB that comes to, and the profit a rounded FOB
   really leaves.

   The API works the same figures (backend/app/calc.py · piece_cost,
   price_estimate) and sends them with the list; this is that arithmetic line
   for line, so the estimate follows each keystroke without a round trip.
   scripts/test-unit.mjs and backend/tests/test_v7110.py check one shared case
   against both — keep the two in step.

     barcode / pc    = barcode sheets a box uses × ₹ per sheet ÷ pcs per box
     carton / pc     = ₹ per carton ÷ pcs per box — none when the supplier
                       packs without cartons (Setup → Suppliers, V-7.12.0)
     transport / pc  = ₹ transport per container ÷ ( boxes per container × pcs per box )
     other / pc      = ₹ other (CHA etc.) per container ÷ the same
     commission / pc = purchase / pc × the supplier's %
     cost / pc       = purchase + all of the above
     calculated FOB  = cost × ( 1 + margin % ) ÷ quoted ₹/$
     actual profit % = ( final FOB × current ₹/$ − cost ) ÷ cost × 100        */

const n = (x) => {
  const v = Number(x);
  return Number.isFinite(v) ? v : 0;
};

/** One piece of `row` (a row of GET /api/prices/costing/{buyer}) at
    `purchasePc` ₹, against the dashboard `params`. */
export function pieceCost(purchasePc, row, params, commissionPct = row?.commission_pct) {
  const packing = n(row?.packing);
  const containerPcs = n(row?.boxes_per_container) * packing;
  const out = {
    purchase: n(purchasePc),
    barcode: packing ? (n(row?.sheets_per_box) * n(params?.barcode_sheet)) / packing : 0,
    carton: packing && row?.cartons !== false ? n(params?.carton_price) / packing : 0,
    transport: containerPcs ? n(params?.transport_fcl) / containerPcs : 0,
    other: containerPcs ? n(params?.other_fcl) / containerPcs : 0,
    commission: (n(purchasePc) * n(commissionPct)) / 100,
    container_pcs: containerPcs,
  };
  out.cost = out.purchase + out.barcode + out.carton + out.transport + out.other + out.commission;
  return out;
}

/** The estimate, the calculated FOB ($ a piece) and — given the final FOB
    ($ a piece) — the profit it really makes at the current rate. */
export function priceEstimate(purchasePc, row, params, { margin = 0, finalFobPc = null, commissionPct } = {}) {
  const c = pieceCost(purchasePc, row, params, commissionPct ?? row?.commission_pct);
  const quoted = n(params?.ex_rate);
  const current = n(params?.real_rate);
  c.fob_calc = quoted ? (c.cost * (1 + n(margin) / 100)) / quoted : 0;
  c.actual_pct = finalFobPc != null && c.cost ? ((n(finalFobPc) * current - c.cost) * 100) / c.cost : null;
  return c;
}

/* An item's prices are quoted per piece or per hundred (its basis). The
   working is per piece; what is shown and typed is in the item's basis. */
export const perPiece = (value, mode) => (mode === "100" ? n(value) / 100 : n(value));
export const inBasis = (perPc, mode) => (mode === "100" ? n(perPc) * 100 : n(perPc));

/** New against old, in percent — null when there is no old figure to compare. */
export const pctChange = (oldV, newV) => (n(oldV) ? ((n(newV) - n(oldV)) * 100) / n(oldV) : null);

/* A purchase price moving by more than this is likely mistyped (a 1 for a 10,
   a misplaced point) — the list marks it for a second look. */
export const SUSPECT_PCT = 25;
export const suspect = (pct) => pct != null && Math.abs(pct) >= SUSPECT_PCT;

/* Two places, the way the invoice takes a price. Half up, as the rest of the
   price list rounds (lib/prices.js). */
export const twoPlaces = (x) => Math.floor(n(x) * 100 + 0.5 + 1e-9) / 100;
