import { DL, SDF_ENCLOSURES, SDF_FEMA, SIGNATORY, esc, signDateHtml, signedHtml, formGrid, letterFootBlock, letterFootRows, letterSheet, letterSignRows, letterheadBlock, letterheadRows, sdfParticulars } from "./common.js";

/* The declaration goes out stamped and signed, sea and air alike (V-7.13.0):
   on the SDF the stamp after the date and the block after "Signature :"
   (Numbering/15), on the RoDTEP both standing over that line (16). */
export const letterSignBlock = (ctx, E, lay = "sdf") => signedHtml(lay, signDateHtml(ctx))
  || `<p class="sign">For M/s. ${esc(E.name)}<br>Proprietor- ${esc(SIGNATORY)}</p>${signDateHtml(ctx)}`;

export function sdf15Sheet(ctx) {
  const E = ctx.EXPORTER;
  const G = formGrid(6);
  const { row, gap } = G;

  letterheadRows(G, E, { a4: true, t12: true });
  /* Spaced as their copy is (Numbering/15): two blank lines between the
     paragraphs, the enclosures and the particulars box line on line. */
  const para = () => gap(2 * 14.65);
  row([[6, { v: "D E C L A R A T I O N", s: DL.midB }]]);
  para();
  row([[6, { v: "I/We declare that the particulars given herein above are true, correct and complete.", s: DL.body }]]);
  para();
  row([[6, { v: "I/We enclose herewith copies of the following documents *:", s: DL.body }]]);
  para();

  SDF_ENCLOSURES.forEach(([lines, answer, at], n) => lines.forEach((text, i) => {
    row([[1, { v: i === 0 ? `${n + 1}.` : "", s: DL.dot }],
      [3, { v: text, s: DL.body }],
      [2, { v: i === at ? answer : "", s: DL.body }]]);
  }));
  para();

  sdfParticulars(ctx).forEach((cells) => row([
    [2, { v: cells[0], s: DL.bx }], [1, { v: cells[1], s: DL.bx }],
    [2, { v: cells[2], s: DL.bx }], [1, { v: cells[3], s: DL.bx }],
  ]));
  para();

  row([[6, { v: SDF_FEMA, s: DL.just }]]);
  para();
  row([[6, { v: "* To be submitted with the exports goods in the warehouse.", s: DL.body }]]);

  // By air: the stamp, then the signature block, as their copy carries them.
  const sg = letterSignRows(G, ctx, E, { signed: true, lay: "sdf" });
  letterFootRows(G, E);
  return letterSheet("SDF", G, undefined, sg);
}

export const B_15 = (ctx) => {
  const E = ctx.EXPORTER;
  const encl = SDF_ENCLOSURES.map(([lines, answer, at], n) => lines.map((text, i) => `<tr>
        <td class="n">${i === 0 ? `${n + 1}.` : ""}</td>
        <td>${esc(text)}</td>
        <td class="ans">${i === at ? answer : ""}</td>
      </tr>`).join("")).join("");
  const box = sdfParticulars(ctx).map((cells) => `<tr>${cells
    .map((v, i) => `<td${i === 0 || i === 2 ? ' class="lbl"' : ""}>${esc(v)}</td>`).join("")}</tr>`).join("");

  const html = `<div class="dl just a4 t12 sdf">
    ${letterheadBlock(E)}

    <p class="mid b">D E C L A R A T I O N</p>
    <p>I/We declare that the particulars given herein above are true, correct and complete.</p>
    <p>I/We enclose herewith copies of the following documents *:</p>

    <table class="ins encl">${encl}</table>
    <table class="bx">${box}</table>

    <p>${esc(SDF_FEMA)}</p>
    <p>* To be submitted with the exports goods in the warehouse.</p>

    ${letterSignBlock(ctx, E)}

    ${letterFootBlock(E)}
  </div>`;
  return { name: "SDF_Declaration", html, sheet: sdf15Sheet(ctx), page: "portrait" };
};
