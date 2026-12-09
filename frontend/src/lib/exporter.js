/* The exporter as every paper names it (V-7.12.0: the registration numbers
   come from Setup → Statutory details). No React here — lib/docCtx.js re-exports
   both, and the unit tests read them directly. */

export const EXPORTER = {
  name: "JAIKVIN GLOBAL",
  sub: "Merchant Exporters",
  addr: "A-101, Rajshree Royale, Navroji Lane, Ghatkopar (W), MUMBAI-400 086. Maharashtra (State Code : 27)",
  /* The address as their printed letterhead carries it along the foot of
     each letter (Numbering/11, 14–16) — one line, without the state code. */
  footAddr: "A-101, Rajshree Royale, Navroji Lane, Karani Lane, Ghatkopar West, Mumbai-400086",
  tel: "9987122600",
  email: "aalok.shah@jaikvinglobal.com",
  iec: "AVIPS4808H",
  gstin: "27AVIPS4808H1Z8",
  gstinSince: "20.01.2021",
  pan: "AVIPS4808H",
  origin: "INDIA",
};

/* The exporter with its registration numbers as Setup → Statutory details
   keeps them (V-7.12.0) — PAN, GSTIN, IEC, the LUT, the RCMC and the MSME
   number. A box left empty there keeps the number the papers have always
   carried; the LUT, RCMC and MSME print only once they are filled in. */
const dmyDots = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : String(iso || "");
};
export function exporterOf(st) {
  const v = (k) => String(st?.[k] ?? "").trim();
  return {
    ...EXPORTER,
    pan: v("pan") || EXPORTER.pan,
    gstin: v("gstin") || EXPORTER.gstin,
    gstinSince: v("gstin_since") || EXPORTER.gstinSince,
    iec: v("iec") || EXPORTER.iec,
    lut: v("lut_no"), lutDate: dmyDots(v("lut_date")),
    rcmc: v("rcmc_no"), rcmcDate: dmyDots(v("rcmc_date")),
    msme: v("msme_no"),
  };
}

