import { useEffect, useState } from "react";
import { BadgeCheck, Check, RotateCcw } from "lucide-react";
import { Card, CardHead, Btn, Field, Input, Note, Spinner, ErrorState } from "../../components/ui/index.jsx";
import { useOptions, useOptionMutations } from "../../api/hooks.js";
import { useToast } from "../../providers/ToastProvider.jsx";

/* Setup → Statutory details (V-7.12.0).

   The exporter's own registration numbers, kept once here and printed by every
   paper that names the exporter — the invoices, the packing lists, the
   declarations, the e-way bills and the letters: PAN, GSTIN, IEC, the LUT with
   its date, the RCMC with its date and the MSME (Udyam) number. A number
   corrected here is on the next paper built; the papers already sent keep
   what they were printed with. */

const FIELDS = [
  ["pan", "PAN No.", "e.g. AVIPS4808H", "text"],
  ["gstin", "GST Number (GSTIN)", "e.g. 27AVIPS4808H1Z8", "text"],
  ["gstin_since", "GSTIN w.e.f.", "e.g. 20.01.2021", "text", "The date the air invoices state the GSTIN runs from."],
  ["iec", "IEC No.", "e.g. AVIPS4808H", "text", "Import Export Code — printed beside the exporter on the invoices and the VGM."],
  ["lut_no", "LUT No.", "e.g. AD270326012345X", "text", "Letter of Undertaking for export without payment of IGST."],
  ["lut_date", "LUT date", "", "date"],
  ["rcmc_no", "RCMC No.", "e.g. PLEXCONCIL/MUM/2025/123", "text", "Registration-cum-Membership Certificate of the export promotion council."],
  ["rcmc_date", "RCMC date", "", "date"],
  ["msme_no", "MSME No.", "e.g. UDYAM-MH-18-0012345", "text", "Udyam registration number."],
];

const UPPER = new Set(["pan", "gstin", "iec"]);

export default function StatutoryPanel() {
  const q = useOptions();
  const { saveStatutory } = useOptionMutations();
  const toast = useToast();
  const saved = q.data?.statutory || {};
  const sig = JSON.stringify(saved);
  const [f, setF] = useState(saved);
  useEffect(() => setF(JSON.parse(sig)), [sig]);
  const dirty = FIELDS.some(([k]) => String(f[k] ?? "") !== String(saved[k] ?? ""));

  if (q.isLoading) return <Spinner label="Loading the statutory details…" />;
  if (q.error) return <ErrorState error={q.error} onRetry={q.refetch} />;

  const set = (k, v) => setF((p) => ({ ...p, [k]: UPPER.has(k) ? v.toUpperCase() : v }));
  const save = () => saveStatutory.mutate(f, { onSuccess: () => toast("Statutory details saved — every paper prints them") });

  return (
    <Card>
      <CardHead icon={BadgeCheck} title="Statutory details" hint="Printed by every paper that names the exporter — the invoices, packing lists, declarations, e-way bills and letters." />
      <div className="stack" style={{ padding: 16 }}>
        <div className="grid-3">
          {FIELDS.map(([k, label, eg, type, hint]) => (
            <Field key={k} label={label} hint={hint}>
              <Input type={type} value={f[k] ?? ""} placeholder={eg} aria-label={label} maxLength={80}
                onChange={(e) => set(k, e.target.value)} />
            </Field>
          ))}
        </div>
        <Note tone="teal" icon={BadgeCheck}>
          PAN, GSTIN and IEC replace the numbers the papers printed before; left empty, those stand. The LUT, RCMC and
          MSME numbers print under the exporter&apos;s name once they are filled in.
        </Note>
        <div className="row wrap" style={{ gap: 8 }}>
          <Btn size="sm" icon={Check} disabled={!dirty || saveStatutory.isPending} onClick={save}>
            {saveStatutory.isPending ? "Saving…" : "Save statutory details"}
          </Btn>
          {dirty && <Btn size="sm" variant="ghost" icon={RotateCcw} onClick={() => setF(saved)}>Undo</Btn>}
        </div>
      </div>
    </Card>
  );
}
