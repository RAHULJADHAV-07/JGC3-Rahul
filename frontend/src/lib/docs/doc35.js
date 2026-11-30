import { ddmm, esc, num, tableOf } from "./common.js";

/* ---------- 35 · Costing (Post Shipment Reports, V-7.11.0) ------------------
   One container's costing, line by line in commercial-invoice order: what was
   paid for the goods, the barcodes and cartons they used, their share of the
   container's transport, other / FCL, bank, Tata AIG and COO charges (spread
   by pieces), the supplier's commission, the total, the sales value at the
   invoice's realisation rate, the profit and the profit on the purchase value.

   The figures are the API's (calc.invoice_costing), handed in as
   `ctx.costing` by the Costing screen — the paper never works them out
   itself. The Excel keeps the working as formulas, so a rate changed in the
   workbook follows down the sheet. */

const money = (v) => num(v);
const signed = (v) => `${v < 0 ? "-" : ""}${num(Math.abs(v))}`;

export const B_35 = (ctx) => {
  const c = ctx.costing;
  const head = `<div class="title">COSTING</div>`;
  if (!c || (ctx.inv?.id && c.invoice_id && c.invoice_id !== ctx.inv.id)) {
    return {
      name: "Costing",
      html: `${head}<div class="sub">Invoice ${esc(ctx.inv?.invoiceNo || "")} DT ${ddmm(ctx.inv?.date)}</div>
        <div class="sub">The costing of this invoice is worked out on Post Shipment Reports → Costing — open it there to see and download it.</div>`,
    };
  }
  const inp = c.inputs || {};
  const rate = Number(inp.realization_rate) || 0;
  const cpcs = Number(c.container?.pieces) || 0;
  const rows = (c.rows || []).filter((r) => !ctx.supplierId || r.supplier_id === ctx.supplierId);
  /* A shared charge per piece of this container — what each line's share is
     worked from, inlined so the workbook keeps the working. */
  const perPc = (k) => (cpcs ? (Number(inp[k]) || 0) / cpcs : 0);
  const share = (k) => ({ fml: `{pcs}*${perPc(k)}`, f: (r) => money(r[k]) });

  const cols = [
    { h: "Supplier", f: (r) => esc(r.supplier || r.supplier_code || "") },
    { h: "Item Code", f: (r) => esc(r.gd || r.code || "") },
    { h: "Total Pcs", r: 1, key: "pcs", t: "int", v: (r) => r.pieces, f: (r) => r.pieces.toLocaleString("en-IN") },
    { h: "Total Boxes", r: 1, key: "box", t: "int", v: (r) => r.boxes, f: (r) => r.boxes.toLocaleString("en-IN") },
    { h: "Purchase Rate ₹", r: 1, key: "prate", t: "num3", v: (r) => r.purchase_rate, f: (r) => num(r.purchase_rate, 3) },
    { h: "Purchase Value ₹", r: 1, key: "pur", t: "inr", fml: "{prate}*{pcs}", f: (r) => money(r.purchase) },
    { h: "Barcode Sheets", r: 1, key: "sheets", t: "int", v: (r) => r.sheets, f: (r) => r.sheets },
    { h: "Barcode ₹", r: 1, key: "bc", t: "inr", fml: `{sheets}*${Number(inp.barcode_sheet) || 0}`, f: (r) => money(r.barcode) },
    { h: "Carton ₹", r: 1, key: "ctn", t: "inr", fml: `{box}*${Number(inp.carton_price) || 0}`, f: (r) => money(r.carton) },
    { h: "Transport ₹", r: 1, key: "trn", t: "inr", ...share("transport") },
    { h: "Other / FCL ₹", r: 1, key: "oth", t: "inr", ...share("other") },
    { h: "Bank ₹", r: 1, key: "bank", t: "inr", ...share("bank") },
    { h: "Tata AIG ₹", r: 1, key: "ins", t: "inr", ...share("insurance") },
    { h: "COO ₹", r: 1, key: "coo", t: "inr", ...share("coo") },
    { h: "Commission ₹", r: 1, key: "com", t: "inr", fml: (r) => `{pur}*${Number(r.commission_pct) || 0}/100`, f: (r) => money(r.commission) },
    { h: "Total Cost ₹", r: 1, key: "cost", t: "inr", fml: "{pur}+{bc}+{ctn}+{trn}+{oth}+{bank}+{ins}+{coo}+{com}", f: (r) => money(r.total_cost) },
    { h: "FOB $", r: 1, key: "usd", t: "usd", v: (r) => r.usd, f: (r) => num(r.usd) },
    { h: "Sales Value ₹", r: 1, key: "sales", t: "inr", fml: `{usd}*${rate}`, f: (r) => money(r.sales) },
    { h: "Profit ₹", r: 1, key: "pft", t: "inr", fml: "{sales}-{cost}", f: (r) => signed(r.profit) },
    { h: "Profit %", r: 1, key: "pct", t: "num", fml: "IF({pur}=0,0,{pft}*100/{pur})", f: (r) => (r.purchase ? `${signed(r.profit_pct)}%` : "—") },
  ];
  const sum = (k) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  const t = Object.fromEntries(["pieces", "boxes", "sheets", "purchase", "barcode", "carton", "transport", "other",
    "bank", "insurance", "coo", "commission", "total_cost", "usd", "sales", "profit"].map((k) => [k, sum(k)]));
  const pct = t.purchase ? (t.profit * 100) / t.purchase : 0;
  const foot = [
    { v: "TOTAL", span: 2 },
    { v: t.pieces.toLocaleString("en-IN"), r: 1, sum: "pcs", t: "int" },
    { v: t.boxes.toLocaleString("en-IN"), r: 1, sum: "box", t: "int" },
    { v: "", r: 1 },
    { v: money(t.purchase), r: 1, sum: "pur", t: "inr" },
    { v: t.sheets, r: 1, sum: "sheets", t: "int" },
    { v: money(t.barcode), r: 1, sum: "bc", t: "inr" },
    { v: money(t.carton), r: 1, sum: "ctn", t: "inr" },
    { v: money(t.transport), r: 1, sum: "trn", t: "inr" },
    { v: money(t.other), r: 1, sum: "oth", t: "inr" },
    { v: money(t.bank), r: 1, sum: "bank", t: "inr" },
    { v: money(t.insurance), r: 1, sum: "ins", t: "inr" },
    { v: money(t.coo), r: 1, sum: "coo", t: "inr" },
    { v: money(t.commission), r: 1, sum: "com", t: "inr" },
    { v: money(t.total_cost), r: 1, sum: "cost", t: "inr" },
    { v: num(t.usd), r: 1, sum: "usd", t: "usd" },
    { v: money(t.sales), r: 1, sum: "sales", t: "inr" },
    { v: signed(t.profit), r: 1, sum: "pft", t: "inr" },
    { v: `${signed(pct)}%`, r: 1 },
  ];
  /* Supplier by supplier, in the invoice's own order: a band opens where the
     supplier changes. */
  const bands = rows.map((r, i) => (i === 0 || rows[i - 1].supplier_id !== r.supplier_id ? (r.supplier || r.supplier_code || "") : null));
  const charges = [
    ["Barcode", `₹${num(inp.barcode_sheet)} / sheet`], ["Carton", `₹${num(inp.carton_price)} / box`],
    ["Transportation", `₹${num(inp.transport)}`], ["Other / FCL", `₹${num(inp.other)}`], ["Bank", `₹${num(inp.bank)}`],
    ["Tata AIG", `₹${num(inp.insurance)}`], ["COO", `₹${num(inp.coo)}`],
  ].map(([k, v]) => `${k} ${v}`).join(" · ");
  const sub = `Invoice ${esc(ctx.inv.invoiceNo)} DT ${ddmm(ctx.inv.date)} · Realisation @ ₹${num(rate)} / $${inp.realization_set ? "" : " (provisional — not entered)"}`;
  const html = `${head}<div class="sub">${sub}</div><div class="sub">${esc(charges)} · ${cpcs.toLocaleString("en-IN")} pcs in the container</div>${tableOf(cols, rows, foot, bands)}`;
  return { name: "Costing", html, page: "landscape" };
};
