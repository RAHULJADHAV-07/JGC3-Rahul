import { DL, RODTEP_LEAD, RODTEP_TERMS, RODTEP_TITLE, esc, formGrid, letterFootBlock, letterFootRows, letterSheet, letterSignRows, letterheadBlock, letterheadRows, scometRef } from "./common.js";
import { letterFieldBlock } from "./doc14.js";
import { letterSignBlock } from "./doc15.js";

export function rodtep16Sheet(ctx) {
  const E = ctx.EXPORTER;
  const G = formGrid(6);
  const { row, gap } = G;

  letterheadRows(G, E, { a4: true, t12: true });
  // Spaced as the page spaces it (download.js · .dl.a4).
  row([[6, { v: "Annexure", s: DL.mid }]]);
  gap();
  row([[6, { v: RODTEP_TITLE, s: DL.mid }]]);
  gap();
  row([[2, { v: "Invoice No & Date", s: DL.body }], [4, { v: scometRef(ctx), s: DL.b }]]);
  gap();
  row([[6, { v: RODTEP_LEAD, s: DL.just }]]);
  RODTEP_TERMS.forEach((t) => { gap(); row([[6, { v: t, s: DL.just }]]); });

  // Stamped and signed, as their copy is (V-7.13.0).
  const sg = letterSignRows(G, ctx, E, { signed: true, lay: "rodtep" });
  letterFootRows(G, E);
  return letterSheet("RoDTEP", G, undefined, sg);
}

export const B_16 = (ctx) => {
  const E = ctx.EXPORTER;
  const html = `<div class="dl just a4 t12">
    ${letterheadBlock(E)}

    <p class="mid">Annexure</p>
    <p class="mid">${esc(RODTEP_TITLE)}</p>
    ${letterFieldBlock("Invoice No & Date", scometRef(ctx))}

    <p>${esc(RODTEP_LEAD)}</p>
    ${RODTEP_TERMS.map((t) => `<p>${esc(t)}</p>`).join("")}

    ${letterSignBlock(ctx, E, "rodtep")}

    ${letterFootBlock(E)}
  </div>`;
  return { name: "RoDTEP_Declaration", html, sheet: rodtep16Sheet(ctx), page: "portrait" };
};
