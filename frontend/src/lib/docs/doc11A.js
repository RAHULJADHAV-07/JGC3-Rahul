import {
  CFS, DL, L, LETTER_DATE, airOf, ddmm, despatchTable, esc, exporterBlock, ewAddr, formGrid, letterFootBlock,
  letterFootRows, letterSheet, letterheadBlock, letterheadRows, num, packagesText, signedLetterClose, signedLetterRows,
  sum, supFor, transportInfo,
} from "./common.js";

/* 11A · The pickup letter (V-7.13.0) — the client's own "D.O." as Numbering/
   11A-DO.pdf has it: a letter on their letterhead to the transporter, one for
   each factory the goods are collected from. The pickup and the time the
   lorry is to reach the port across its head, the date, the transporter, the
   reference (the cartons to be picked up), the factory to collect from, a
   table of what is collected — each group's boxes, marks, gross weight and
   volume, then the total — the CFS the goods are to be delivered at, and the
   close, signed and stamped. */

const HEAD = ["Item", "No of Boxes", "Shipping Marks", "Gross Weight (kgs)", "Volume (M3)"];

// "09:30" → "09.30 AM", as their letter types the time.
const clock = (t) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t || ""));
  if (!m) return String(t || "").trim();
  const h = Number(m[1]);
  return `${String(((h + 11) % 12) + 1).padStart(2, "0")}.${m[2]} ${h < 12 ? "AM" : "PM"}`;
};
// The day and the hour, or room to write them in when the shipment has not said.
const when = (d, t) => `${d ? ddmm(d) : "__________"} AT ${t ? clock(t) : "________"}`;

export const pickupHead = (ctx) => {
  const s = ctx.inv.ship || {};
  return [`PICKUP ON ${when(s.pickupDate, s.pickupTime)}`, `REACH PORT ON ${when(s.reachDate, s.reachTime)}`];
};

// The letter's date — the despatch letter's, else the invoice's.
const letterDate = (ctx) => LETTER_DATE(ctx.inv.ship?.diDate || ctx.inv.date);

// The factory to collect from, in one run as their letter has it.
const fromWhom = (sp) => {
  const [a1, a2] = ewAddr(sp.addr);
  const place = String(sp.place || "");
  const named = place && `${a1} ${a2}`.toLowerCase().includes(place.toLowerCase());
  return [`M/s. ${sp.name || ""}`, a1, a2, named ? "" : place].map((x) => String(x || "").trim().replace(/,+$/, ""))
    .filter(Boolean).join(", ").replace(/\s+/g, " ")
    + (sp.pin && !`${a1} ${a2}`.includes(String(sp.pin)) ? ` ${sp.pin}` : "");
};

function pickupTable(ctx, arr) {
  const { groups } = despatchTable(ctx, arr);
  const rows = groups.map((g) => [g.item, String(g.boxes), g.nos ? `${g.mark ? `${g.mark} ` : ""}NOS : ${g.nos}` : "",
    num(g.gross, 3), num(g.vol, 2)]);
  const total = ["Total", String(sum(arr, "boxes")), "", num(sum(arr, "grossTotal"), 3), num(sum(arr, "volTotal"), 2)];
  return { rows, total };
}

const cartons = (arr) => {
  const n = sum(arr, "boxes");
  return `Pickup of ${n} ${n === 1 ? "Carton" : "Cartons"}`;
};

function pickupHtml(ctx, sid, arr) {
  const E = ctx.EXPORTER;
  const sp = supFor(ctx, sid);
  const tr = transportInfo(ctx, sid).name;
  const [pick, reach] = pickupHead(ctx);
  const { rows, total } = pickupTable(ctx, arr);
  const cell = (v, i, b) => `<td class="${[i === 0 ? "" : i === 2 ? "mid" : "r", b ? "b" : ""].filter(Boolean).join(" ")}">${esc(v) || "&nbsp;"}</td>`;
  return `<div class="dl pg pk"><div class="pgbody">
    ${letterheadBlock(E)}
    <table class="pkl"><tr><td class="b">${esc(pick)}</td><td class="b">${esc(reach)}</td></tr></table>
    <p>${esc(letterDate(ctx))}</p>
    <p class="to">${tr && tr !== "—" ? `M/s. ${esc(tr)},` : "M/s. ____________________,"}</p>
    <p class="refline"><span class="k">Ref</span>${esc(cartons(arr))}</p>
    <p>Dear Sir,</p>
    <p>With reference to the above, kindly collect the below material from ${esc(fromWhom(sp))}.</p>
    <table class="bx pkt">
      <tr>${HEAD.map((h) => `<td class="mid">${esc(h)}</td>`).join("")}</tr>
      ${rows.map((r) => `<tr>${r.map((v, i) => cell(v, i)).join("")}</tr>`).join("")}
      <tr>${total.map((v, i) => cell(v, i, true)).join("")}</tr>
    </table>
    <p><b>Goods to be delivered at :</b><br>Messrs ${esc(CFS.agent)},<br>${CFS.lines.map(esc).join("<br>")}<br>Contact Person : ${esc(CFS.contacts)}</p>
    <p>Kindly do the needful.</p>
    <p>Thanking you,</p>
    ${signedLetterClose(E)}
    </div>
    ${letterFootBlock(E)}
  </div>`;
}

function pickupSheet(ctx, sid, arr) {
  const E = ctx.EXPORTER;
  const sp = supFor(ctx, sid);
  const tr = transportInfo(ctx, sid).name;
  const G = formGrid(6);
  const { row, gap } = G;
  const line = (text, s = DL.body) => row([[6, { v: text, s }]]);
  letterheadRows(G, E, { flow: true, pin: true });
  const [pick, reach] = pickupHead(ctx);
  row([[3, { v: pick, s: DL.b }], [3, { v: reach, s: DL.b }]]);
  gap();
  line(letterDate(ctx));
  gap();
  line(tr && tr !== "—" ? `M/s. ${tr},` : "M/s. ____________________,");
  gap();
  row([[1, { v: "Ref", s: DL.key }], [5, { v: cartons(arr), s: DL.body }]]);
  gap();
  line("Dear Sir,");
  gap();
  line(`With reference to the above, kindly collect the below material from ${fromWhom(sp)}.`);
  gap();
  // Item over the first two columns, then one column each.
  const { rows, total } = pickupTable(ctx, arr);
  const at = (b, align) => ({ ...(b ? DL.bxB : DL.bx), align });
  [[HEAD, false, true], ...rows.map((r) => [r, false]), [total, true]].forEach(([[a, b, c, d, e], bold, head]) => {
    row([[2, { v: a, s: at(bold, head ? "center" : "left") }], [1, { v: b, s: at(bold, head ? "center" : "right") }],
      [1, { v: c, s: at(bold, "center") }], [1, { v: d, s: at(bold, head ? "center" : "right") }],
      [1, { v: e, s: at(bold, head ? "center" : "right") }]]);
  });
  gap();
  line("Goods to be delivered at :", DL.b);
  [`Messrs ${CFS.agent},`, ...CFS.lines, `Contact Person : ${CFS.contacts}`].forEach((l) => line(l));
  gap();
  line("Kindly do the needful.");
  gap();
  line("Thanking you,");
  gap();
  const sg = signedLetterRows(G, E);
  letterFootRows(G, E);
  return letterSheet("Pickup", G, undefined, sg);
}

/* By air the goods go door to door to the forwarder (11), so there is no
   pickup for the port: the delivery order stays the one-page summary. */
function airDo(ctx) {
  const s = ctx.inv.ship || {};
  const air = airOf(ctx);
  return `<div class="title">DELIVERY ORDER (D.O.)</div>${exporterBlock(ctx)}<br>
    <table style="width:100%">
      <tr><td class="k">Ref No.</td><td>JG/${new Date(ctx.inv.date).getFullYear()}/DO</td><td class="k">Date</td><td>${ddmm(ctx.inv.date)}</td></tr>
      <tr><td class="k">Invoice No.</td><td>${esc(ctx.inv.invoiceNo)} DT ${ddmm(ctx.inv.date)}</td><td class="k">AWB</td><td>${esc(air.awb || "—")}</td></tr>
      <tr><td class="k">Flight</td><td>${esc(air.shippedPer || "—")}</td><td class="k">POD</td><td>${esc(s.pod || ctx.buyer.shipTo)}</td></tr>
      <tr><td class="k">Marks &amp; Nos</td><td>${esc(s.marks || "—")}</td><td class="k">Packages</td><td>${esc(packagesText(ctx, L(ctx)))}</td></tr>
    </table>
    <p>Please deliver the below consignment for export shipment against the above invoice.</p>
    <table><tr><th>GD Code</th><th>Description</th><th>Boxes</th><th>Net Wt kg</th><th>Gross Wt kg</th></tr>
    ${L(ctx).map((r) => `<tr><td>${esc(r.it.gd)}</td><td>${esc(r.it.description)}</td><td class="r">${r.boxes}</td><td class="r">${num(r.netTotal, 3)}</td><td class="r${r.grossAdj ? " wtadj" : ""}">${num(r.grossTotal, 3)}</td></tr>`).join("")}
    <tr class="tot"><td colspan="2">TOTAL</td><td class="r">${sum(L(ctx), "boxes")}</td><td class="r">${num(sum(L(ctx), "netTotal"), 3)}</td><td class="r">${num(sum(L(ctx), "grossTotal"), 3)}</td></tr></table>`;
}

export const B_11A = (ctx) => {
  if (airOf(ctx)) return { name: "Delivery_Order", html: airDo(ctx) };
  const bySup = {};
  L(ctx).forEach((x) => { (bySup[x.supId] = bySup[x.supId] || []).push(x); });
  const parts = Object.entries(bySup).map(([sid, arr]) => {
    const sp = supFor(ctx, sid);
    return { code: sp.code || sid, html: pickupHtml(ctx, sid, arr), sheet: pickupSheet(ctx, sid, arr) };
  });
  return {
    name: "Pickup_Letter",
    html: parts.map((p) => p.html).join('<div class="pgbrk"></div>'),
    sheets: parts.map((p) => ({ ...p.sheet, name: parts.length > 1 ? `${p.code} Pickup` : "Pickup" })),
    page: "portrait",
  };
};
