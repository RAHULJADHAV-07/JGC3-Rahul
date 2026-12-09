import { EWX_W, esc, ewx29Groups, ewx29Rows, ewxClass, ewxStyle, fitSheet, formGrid } from "./common.js";

/* 29 · E-way bill, export leg. One description of the portal's printed bill
   (common.js) laid out three ways — a bill for each factory the goods leave
   from, as the inward bills (10) are raised (V-7.13.0). */

export function ewx29Sheet(ctx, name, rows) {
  const G = formGrid(12);
  ewx29Rows(ctx, rows).forEach((r) => G.row(
    r.cells.map(([span, v, spec]) => [span, { v, s: ewxStyle(spec) }]), r.h,
  ));
  return fitSheet({
    name,
    rows: G.rows,
    merges: G.merges,
    heights: G.heights,
    widths: EWX_W,
    defaultRowHeight: 15,
    colStyle: { font: "ref9", border: false },
    page: {
      paper: 9, orientation: "portrait", fit: true, fitW: 1, fitH: 0,
      margins: { left: 0.5, right: 0.5, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
    },
  }, { widen: false });
}

export function ewayExport(ctx, rows) {
  const total = EWX_W.reduce((a, x) => a + x, 0);
  const colg = EWX_W.map((x) => `<col style="width:${((x / total) * 100).toFixed(3)}%">`).join("");
  const body = ewx29Rows(ctx, rows).map((r) => `<tr>${r.cells.map(([span, v, spec]) => {
    const cls = ewxClass(spec);
    return `<td${cls ? ` class="${cls}"` : ""}${span > 1 ? ` colspan="${span}"` : ""}>${esc(v) || "&nbsp;"}</td>`;
  }).join("")}</tr>`).join("");
  return `<div class="ewx"><table><colgroup>${colg}</colgroup>${body}</table></div>`;
}

export const B_29 = (ctx) => {
  const bills = ewx29Groups(ctx);
  const named = (g) => (bills.length > 1 ? `${g.sp.code || g.sid} E-way Export` : "E-way Export").slice(0, 31);
  return {
    name: "Eway_Export",
    html: bills.map((g) => ewayExport(ctx, g.rows)).join('<div class="pgbrk"></div>'),
    sheets: bills.map((g) => ewx29Sheet(ctx, named(g), g.rows)),
    page: "portrait",
  };
};
