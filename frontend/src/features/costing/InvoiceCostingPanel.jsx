import { useEffect, useMemo, useState } from "react";
import {
  Calculator, Check, Undo2, Boxes, Package, TrendingUp, TrendingDown, Percent, Wallet, AlertTriangle, Truck, IndianRupee,
} from "lucide-react";
import {
  Card, CardHead, Btn, Field, NumberInput, Pill, Mono, Stat, DataTable, Empty, Note, Spinner, ErrorState, FormulaHelp,
} from "../../components/ui/index.jsx";
import {
  useInvoiceCosting, useInvoiceCostPreview, useInvoiceCostFormulas, useSaveInvoiceCosting,
} from "../../api/hooks.js";
import { useToast } from "../../providers/ToastProvider.jsx";
import { useDebounced } from "../../lib/useDebounced.js";
import { num } from "../../lib/format.js";

/* ============================================================
   Post Shipment → Costing (V-7.11.0) — what one container really cost.

   Pick the invoice at the head of the page and this shows its container-level
   charges and, under them, every line of the commercial invoice in the same
   order, supplier by supplier: purchase, barcodes, cartons, the container's
   shared charges spread by pieces, commission, total cost, the sales value at
   the realisation rate, profit, and profit % on the purchase value.

   Nothing is added up here. Each figure typed is costed by the API
   (calc.invoice_costing) — the same working the saved costing and the
   download carry — and Save keeps the charges and the realisation rate on
   this invoice alone.
   ============================================================ */

/* The container's charges, as the dashboard asks for them. */
export const COST_FIELDS = [
  { k: "barcode_sheet", label: "Barcode cost", unit: "₹ / sheet", hint: "Per barcode sheet" },
  { k: "carton_price", label: "Carton cost", unit: "₹ / box", hint: "Per carton — e.g. ₹56 a box" },
  { k: "transport", label: "Transportation", unit: "₹ / container", hint: "Lump sum for this container" },
  { k: "other", label: "Other / FCL charges", unit: "₹ / container", hint: "CHA and miscellaneous" },
  { k: "bank", label: "Bank charges", unit: "₹" },
  { k: "insurance", label: "Tata AIG", unit: "₹", hint: "Insurance" },
  { k: "coo", label: "COO charges", unit: "₹", hint: "Certificate of origin" },
];
const RATE = "realization_rate";
const KEYS = [...COST_FIELDS.map((f) => f.k), RATE];

const rs = (v, d = 2) => `₹${num(v, d)}`;
const signed = (v, d = 2) => `${v < 0 ? "−" : ""}${num(Math.abs(v), d)}`;
const toneOf = (v) => (v >= 0 ? "green" : "amber");
const SUMS = ["pieces", "boxes", "sheets", "purchase", "usd", "barcode", "carton", "transport", "other", "bank",
  "insurance", "coo", "commission", "total_cost", "sales", "profit"];

/** Sum the rows shown — the same rule as calc.costing_totals. */
export function sumRows(rows) {
  const t = Object.fromEntries(SUMS.map((k) => [k, rows.reduce((s, r) => s + (Number(r[k]) || 0), 0)]));
  t.profit_pct = t.purchase ? (t.profit * 100) / t.purchase : 0;
  return t;
}

/* A box as typed, for the API: blank goes back to the dashboard's figure (or,
   for the realisation rate, to "not entered"). */
const bodyOf = (draft) => Object.fromEntries(KEYS.map((k) => {
  const s = String(draft[k] ?? "").trim();
  const v = Number(s);
  return [k, s === "" || !Number.isFinite(v) ? null : v];
}));
const fromSaved = (inputs) => Object.fromEntries(KEYS.map((k) => {
  const v = inputs?.saved?.[k];
  return [k, v == null ? "" : String(v)];
}));

/* `aside` (the page's list of papers) and `head` (the card naming the paper,
   with its download) stand beside the container's charges; the figures, the
   item-wise table and the supplier-wise summary then run the full width under
   both, so the table is not squeezed into the column beside the list. */
export default function InvoiceCostingPanel({ inv, supplierId = "", supCode = () => "—", onResult, aside, head }) {
  const toast = useToast();
  const saved = useInvoiceCosting(inv?.id);
  const formulas = useInvoiceCostFormulas();
  const save = useSaveInvoiceCosting();
  const [draft, setDraft] = useState(null);      // null = showing what is saved

  // Another invoice picked: start from what that one keeps.
  useEffect(() => { setDraft(null); }, [inv?.id]);

  const keptBoxes = useMemo(() => fromSaved(saved.data?.inputs), [saved.data]);
  const shownBoxes = draft || keptBoxes;
  const dirty = !!draft && KEYS.some((k) => String(draft[k] ?? "").trim() !== String(keptBoxes[k] ?? "").trim());
  const body = useDebounced(dirty ? bodyOf(draft) : null, 300);
  const preview = useInvoiceCostPreview(inv?.id, body);
  const data = dirty && preview.data ? preview.data : saved.data;

  /* The figures the downloads print — whatever is on screen, typed or saved. */
  useEffect(() => { onResult?.(data && data.invoice_id === inv?.id ? data : null); }, [data, inv?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => (data?.rows || []).filter((r) => !supplierId || r.supplier_id === supplierId), [data, supplierId]);
  const totals = useMemo(() => sumRows(rows), [rows]);

  /* The top band: the list beside the head and the charges — or, with no list
     to stand beside, the two on their own. */
  const top = (inner) => (aside
    ? <div className="split-docs">{aside}<div className="stack" style={{ minWidth: 0, alignContent: "start" }}>{head}{inner}</div></div>
    : <>{head}{inner}</>);

  if (!inv) return null;
  if (saved.isLoading) return top(<Spinner label="Working out the costing…" />);
  if (saved.isError) return top(<ErrorState error={saved.error} onRetry={saved.refetch} title="Could not work out the costing" />);

  const inputs = data?.inputs || {};
  const params = data?.params || {};
  const rate = Number(inputs.realization_rate) || 0;
  const noSheets = rows.filter((r) => r.no_sheets);
  const defaults = {
    barcode_sheet: params.barcode_sheet, carton_price: params.carton_price,
    transport: params.transport_fcl, other: params.other_fcl, bank: 0, insurance: 0, coo: 0,
  };
  const set = (k, v) => setDraft((p) => ({ ...(p || keptBoxes), [k]: v }));
  const onSave = () => save.mutate({ iid: inv.id, body: bodyOf(draft) }, {
    onSuccess: () => { setDraft(null); toast(`Costing saved for invoice ${inv.invoice_no}`); },
  });

  /* Supplier by supplier, in commercial-invoice order: a band opens wherever
     the supplier changes. */
  const section = (r, i) => (i === 0 || rows[i - 1].supplier_id !== r.supplier_id
    ? <span className="row" style={{ gap: 8 }}><Pill tone="teal">{r.supplier_code || supCode(r.supplier_id)}</Pill>{r.supplier || "—"}</span>
    : null);

  const columns = [
    { key: "code", w: 108, label: "Item code", primary: true, render: (r) => <Mono>{r.gd || r.code || "—"}</Mono> },
    { key: "sup", w: 96, label: "Supplier", render: (r) => <span title={r.supplier}>{r.supplier_code || supCode(r.supplier_id)}</span> },
    { key: "pieces", label: "Total pcs", align: "r", render: (r) => r.pieces.toLocaleString("en-IN") },
    { key: "boxes", label: "Total boxes", align: "r", render: (r) => r.boxes.toLocaleString("en-IN") },
    { key: "purchase", label: "Purchase value", align: "r", strong: true, render: (r) => (
      <span title={`${rs(r.purchase_rate, 4)} × ${r.pieces.toLocaleString("en-IN")} pcs`}>{rs(r.purchase)}</span>) },
    { key: "barcode", label: "Barcode", align: "r", render: (r) => (r.no_sheets
      ? <span style={{ color: "var(--amber-ink)" }} title="No labels per sheet on the item — Setup → Items">not set</span>
      : <span title={`${r.sheets} sheet${r.sheets === 1 ? "" : "s"}`}>{rs(r.barcode)}</span>) },
    { key: "carton", label: "Carton", align: "r", render: (r) => rs(r.carton) },
    { key: "transport", label: "Transport", align: "r", render: (r) => rs(r.transport) },
    { key: "other", label: "Other / FCL", align: "r", render: (r) => rs(r.other) },
    { key: "bank", label: "Bank", align: "r", render: (r) => rs(r.bank) },
    { key: "insurance", label: "Tata AIG", align: "r", render: (r) => rs(r.insurance) },
    { key: "coo", label: "COO", align: "r", render: (r) => rs(r.coo) },
    { key: "commission", label: "Commission", align: "r", render: (r) => (
      <span title={`${num(r.commission_pct, 2)}% of the purchase value`}>{rs(r.commission)}{r.commission_pct ? <span className="cs-sub"> {num(r.commission_pct, 1)}%</span> : null}</span>) },
    { key: "total_cost", label: "Total cost", align: "r", strong: true, render: (r) => rs(r.total_cost) },
    { key: "sales", label: "Sales value", align: "r", render: (r) => (
      <span title={`$${num(r.usd, 2)} × ₹${num(rate, 2)}`}>{rs(r.sales)}<span className="cs-sub"> ${num(r.usd, 2)}</span></span>) },
    { key: "profit", label: "Profit", align: "r", strong: true, render: (r) => (
      <span style={{ color: r.profit >= 0 ? "var(--green-ink)" : "var(--amber-ink)" }}>{signed(r.profit)}</span>) },
    { key: "profit_pct", label: "Profit %", align: "r", render: (r) => (r.purchase
      ? <Pill tone={toneOf(r.profit_pct)}>{signed(r.profit_pct, 2)}%</Pill>
      : <span style={{ color: "var(--faint)" }} title="No purchase value to work a percentage on">—</span>) },
  ];
  const footer = [
    { v: "Total", span: 2 },
    { v: totals.pieces.toLocaleString("en-IN") }, { v: totals.boxes.toLocaleString("en-IN") },
    { v: rs(totals.purchase) }, { v: rs(totals.barcode) }, { v: rs(totals.carton) }, { v: rs(totals.transport) },
    { v: rs(totals.other) }, { v: rs(totals.bank) }, { v: rs(totals.insurance) }, { v: rs(totals.coo) },
    { v: rs(totals.commission) }, { v: rs(totals.total_cost) }, { v: rs(totals.sales) }, { v: signed(totals.profit) },
    { v: `${signed(totals.profit_pct, 2)}%` },
  ];

  return (
    <div className="stack">
      {/* ---------- The container's charges ---------- */}
      {top(
      <Card pad>
        <div className="row wrap" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div className="row" style={{ gap: 10 }}>
            <span className="stat-i" style={{ width: 30, height: 30 }}><Calculator size={15} /></span>
            <div>
              <div style={{ fontSize: 13, fontWeight: 650, color: "var(--ink)" }}>Costing · invoice {inv.invoice_no} · container charges</div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>
                Kept for this invoice only. A blank box takes the figure on Other Reports → Price list.
              </div>
            </div>
          </div>
          <div className="row" style={{ gap: 8 }}>
            {dirty && <Btn variant="ghost" size="sm" icon={Undo2} onClick={() => setDraft(null)}>Discard</Btn>}
            <Btn size="sm" icon={Check} disabled={!dirty || save.isPending} onClick={onSave}>
              {save.isPending ? "Saving…" : "Save costing"}
            </Btn>
            <FormulaHelp title="How is the costing worked out?" rows={(formulas.data || []).map((f) => [f.label, f.rule])} />
          </div>
        </div>
        <div className="cs-inputs">
          {COST_FIELDS.map((f) => (
            <Field key={f.k} label={`${f.label} (${f.unit})`} hint={f.hint}>
              <NumberInput decimal className="input-sm num-in" value={shownBoxes[f.k] ?? ""}
                placeholder={defaults[f.k] ? num(defaults[f.k], 2) : "0"} aria-label={f.label}
                onChange={(v) => set(f.k, v)} />
            </Field>
          ))}
          <Field label="Realisation rate (₹ / $)" hint="What each dollar of this invoice actually brought in">
            <NumberInput decimal className={`input-sm num-in cs-rate${inputs.realization_set ? " filled" : ""}`}
              value={shownBoxes[RATE] ?? ""} placeholder="e.g. 92" aria-label="Realisation rate" onChange={(v) => set(RATE, v)} />
          </Field>
        </div>
        {!inputs.realization_set && (
          <div style={{ marginTop: 12 }}>
            <Note tone="amber" icon={AlertTriangle}>
              Realisation rate not entered for {inv.invoice_no} — the sales value is worked at the current exchange rate
              (₹{num(rate, 2)} / $, Other Reports → Price list) until it is.
            </Note>
          </div>
        )}
        {noSheets.length > 0 && (
          <div style={{ marginTop: 8 }}>
            <Note tone="amber" icon={AlertTriangle}>
              {noSheets.length} item{noSheets.length === 1 ? " has" : "s have"} no labels per sheet in Setup → Items
              ({noSheets.slice(0, 6).map((r) => r.gd || r.code).join(", ")}{noSheets.length > 6 ? "…" : ""}) — their barcode cost is left at nil.
            </Note>
          </div>
        )}
      </Card>,
      )}

      {/* ---------- The container at a glance ---------- */}
      <div className="grid-4">
        <Stat icon={Boxes} value={totals.pieces.toLocaleString("en-IN")} label="Pieces" sub={`${totals.boxes.toLocaleString("en-IN")} boxes · ${rows.length} line${rows.length === 1 ? "" : "s"}`} />
        <Stat icon={Wallet} value={rs(totals.total_cost, 0)} label="Total cost" sub={`Purchase ${rs(totals.purchase, 0)}`} />
        <Stat icon={IndianRupee} value={rs(totals.sales, 0)} label="Sales value" sub={`$${num(totals.usd, 2)} at ₹${num(rate, 2)} / $${inputs.realization_set ? "" : " (provisional)"}`} />
        <Stat icon={totals.profit >= 0 ? TrendingUp : TrendingDown} value={`${signed(totals.profit_pct, 2)}%`}
          label="Profit on purchase" sub={`${signed(totals.profit, 0)} ₹`} tone={toneOf(totals.profit)} />
      </div>
      {supplierId && (
        <Note tone="teal" icon={Truck}>
          Showing {supCode(supplierId)}'s lines only. The container's shared charges are still spread over all
          {" "}{(data?.container?.pieces || 0).toLocaleString("en-IN")} pieces in it.
        </Note>
      )}

      {/* ---------- Item-wise ---------- */}
      <Card>
        <CardHead icon={Package} title={`Item-wise costing · ${rows.length} line${rows.length === 1 ? "" : "s"}`}>
          {dirty && preview.isFetching && <span style={{ fontSize: 11.5, color: "var(--faint)" }}>working…</span>}
          {dirty && !preview.isFetching && <Pill tone="amber">not saved</Pill>}
        </CardHead>
        {rows.length
          ? <DataTable serial columns={columns} rows={rows} rowKey={(r) => r.line_id} freeze={2} maxHeight={560}
            section={section} footer={footer} />
          : <Empty icon={Calculator} title="Nothing on this invoice to cost">Record packing against it and its lines appear here.</Empty>}
      </Card>

      {/* ---------- Supplier-wise ---------- */}
      {!supplierId && (data?.suppliers || []).length > 1 && (
        <Card>
          <CardHead icon={Truck} title="Supplier-wise" />
          <DataTable rowKey={(s) => s.supplier_id || "—"} rows={data.suppliers} columns={[
            { key: "s", w: 200, label: "Supplier", primary: true, render: (s) => <span className="row" style={{ gap: 8 }}><Pill tone="teal">{s.supplier_code || supCode(s.supplier_id)}</Pill>{s.supplier}</span> },
            { key: "pieces", label: "Pcs", align: "r", render: (s) => s.pieces.toLocaleString("en-IN") },
            { key: "boxes", label: "Boxes", align: "r", render: (s) => s.boxes.toLocaleString("en-IN") },
            { key: "purchase", label: "Purchase", align: "r", render: (s) => rs(s.purchase) },
            { key: "commission", label: "Commission", align: "r", render: (s) => rs(s.commission) },
            { key: "total_cost", label: "Total cost", align: "r", strong: true, render: (s) => rs(s.total_cost) },
            { key: "sales", label: "Sales value", align: "r", render: (s) => rs(s.sales) },
            { key: "profit", label: "Profit", align: "r", render: (s) => signed(s.profit) },
            { key: "profit_pct", label: "Profit %", align: "r", render: (s) => <Pill tone={toneOf(s.profit_pct)}>{signed(s.profit_pct, 2)}%</Pill> },
          ]} />
        </Card>
      )}
      <div className="row" style={{ gap: 7, fontSize: 11.5, color: "var(--muted)" }}>
        <Percent size={13} /> Profit % is profit ÷ purchase value. Transport, Other / FCL, Bank, Tata AIG and COO are spread by pieces.
      </div>
    </div>
  );
}
