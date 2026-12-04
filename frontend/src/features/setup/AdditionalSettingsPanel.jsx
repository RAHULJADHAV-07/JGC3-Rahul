import { useEffect, useMemo, useState } from "react";
import {
  Truck, Package, Wallet, Anchor, MapPin, Landmark, Plus, Pencil, Trash2, Check, X,
  RotateCcw, AlertTriangle, Ruler,
} from "lucide-react";
import {
  Card, CardHead, Btn, Field, Input, Pill, Mono, Note, Empty, Spinner, ErrorState, Modal, NumberInput,
} from "../../components/ui/index.jsx";
import { ShipSpin } from "../../components/ui/ShipLoader.jsx";
import { useOptions, useOptionMutations, useSaveList, useItems } from "../../api/hooks.js";
import { useToast } from "../../providers/ToastProvider.jsx";
import GroupsOrderCard from "./GroupsOrderCard.jsx";
import { MODES, MODE_LISTS } from "../../lib/modes.js";
import { cleanRules, isBundleName, ownPack, rulePack, samePack } from "../../lib/packaging.js";

/* Setup → Additional settings.

   The short lists the shipment forms pick from, each kept here once rather
   than typed fresh on every invoice: terms of delivery, packaging types,
   terms of payment, ports of loading and the ports buyers are shipped to — and
   the bank accounts the export proceeds come in through. Then Groups & order
   (V-7.12.3): the Groups an item is picked into and, in one board, the order
   every list and paper reads the goods in — it took the place of the Groups
   list, the Supplier sequence and the Item groups.

   Each list works the same way: type an entry, Add, and it joins the list
   underneath; the pencil corrects one, the bin removes it. Terms of delivery,
   ports of loading and ship-to ports also say which modes of transport they
   serve — Water, Air, Land — and a shipment offers only the ones ticked for
   its own mode. */

const LISTS = [
  { key: "terms_delivery", title: "Terms of delivery", icon: Truck, eg: "e.g. FOB MUMBAI",
    hint: "Offered on the shipment details and on record packing, for the modes ticked. A corrected entry follows onto unshipped invoices." },
  { key: "packaging_types", title: "Packaging types", icon: Package, eg: "e.g. Bundles", itemField: "packaging_type", itemDefault: "Cartons",
    hint: "What an item travels in — picked on each item. Every existing item is in Cartons. Each type can be given a length under Packaging by length — longer goods then go in it." },
  { key: "terms_payment", title: "Terms of payment", icon: Wallet, eg: "e.g. D.P.SIGHT DRAFT",
    hint: "Offered on the shipment details and on record packing." },
  { key: "ports_loading", title: "Port of loading", icon: Anchor, eg: "e.g. NHAVA SHEVA-MUMBAI (INDIA)",
    hint: "Where the goods are loaded — a sea port, an air cargo terminal or a land border. Offered on shipments of the modes ticked." },
  { key: "ports_ship_to", title: "Ship to port", icon: MapPin, eg: "e.g. FREMANTLE",
    hint: "Offered on shipments of the modes ticked — a buyer's own ports (Setup → Buyers) come first. Removing one takes it off the buyers too." },
];

/* The small turning circle every Setup save shows on whatever it is saving. */
const Spin = ({ size = 13 }) => <ShipSpin size={size + 2} />;
const SpinIcon = ({ size }) => <ShipSpin size={(size || 15) + 2} />;

/* The Water / Air / Land toggles beside an entry, or under the box that adds
   one. `value` is the modes ticked; an unconfirmed entry passes none.
   `savingKey` is the chip whose click is being saved — it turns while the
   rest wait. */
function ModeToggles({ value, onToggle, disabled, label, savingKey }) {
  return (
    <span className="opt-modes" role="group" aria-label={label} aria-busy={savingKey ? true : undefined}>
      {MODES.map((m) => {
        const on = value.includes(m.k);
        const turning = savingKey === m.k;
        return (
          <button key={m.k} type="button" className={`mode-chip${on ? " on" : ""}${turning ? " saving" : ""}`} aria-pressed={on}
            disabled={disabled} title={turning ? `Saving ${m.label}…` : `${on ? "Untick" : "Tick"} ${m.label} — ${m.long}`} onClick={() => onToggle(m.k)}>
            {turning ? <Spin size={11} /> : on && <Check size={11} />}{m.label}
          </button>
        );
      })}
    </span>
  );
}

/* One list: the box that adds to it, and the entries under it. A list that
   carries modes (`modes` is its { entry: [mode] }) asks for them on every
   entry, a new one before it can be added.

   While a change is being saved the card says so — "Saving…" in its head, and
   a turning circle on the very chip or button that was clicked, which already
   shows the state it is being saved to. The rest of the card waits (each save
   sends the whole list, so two at once would overwrite each other); the other
   cards stay free. */
function ListCard({ cfg, values, modes, counts }) {
  /* How many items use an entry — lists that items pick from show it, so a
     removal says what it leaves behind. */
  const used = (v) => (counts ? counts[String(v).toLowerCase()] || 0 : null);
  const toast = useToast();
  const saveList = useSaveList();
  const withModes = !!modes;
  const [draft, setDraft] = useState("");
  const [draftModes, setDraftModes] = useState([]);
  const [editAt, setEditAt] = useState(-1);
  const [editText, setEditText] = useState("");
  const [askAt, setAskAt] = useState(-1);
  const [err, setErr] = useState("");
  // What is being saved right now: { kind: "add" | "mode" | "confirm" | "edit" | "remove", v, k, next, i }.
  const [saving, setSaving] = useState(null);
  const busy = !!saving;

  const has = (text, except = -1) => values.some((v, i) => i !== except && v.toLowerCase() === text.toLowerCase());
  const modesOf = (v) => (modes?.[v]?.length ? modes[v] : []);
  const unset = withModes ? values.filter((v) => !modesOf(v).length) : [];
  const flip = (list, k) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);
  const ordered = (list) => MODES.map((m) => m.k).filter((k) => list.includes(k));
  // An entry's chips as they read now — the state being saved, while it is.
  const shownModes = (v) => (saving?.kind === "mode" && saving.v === v ? saving.next
    : saving?.kind === "confirm" && !modesOf(v).length ? ["water"]
      : modesOf(v).length ? modesOf(v) : ["water"]);

  // `nextModes` is the whole map as it should be saved; only lists with modes send one.
  const commit = (what, next, done, renames, nextModes) => {
    setSaving(what);
    setErr("");
    saveList.mutate({ key: cfg.key, values: next, renames, modes: withModes ? (nextModes || modes) : undefined }, {
      onSuccess: () => done?.(),
      onError: (e) => setErr(e.message),
      onSettled: () => setSaving(null),
    });
  };

  const add = () => {
    if (busy) return;
    const text = draft.trim().replace(/\s+/g, " ");
    if (!text) return;
    if (has(text)) { setErr(`“${text}” is already on the list.`); return; }
    if (withModes && !draftModes.length) { setErr(`Tick the mode of transport “${text}” serves — Water, Air or Land.`); return; }
    commit({ kind: "add" }, [...values, text], () => { setDraft(""); setDraftModes([]); toast(`${cfg.title}: “${text}” added`); }, undefined,
      withModes ? { ...modes, [text]: ordered(draftModes) } : undefined);
  };
  const saveEdit = (i) => {
    if (busy) return;
    const text = editText.trim().replace(/\s+/g, " ");
    if (!text) return;
    if (has(text, i)) { setErr(`“${text}” is already on the list.`); return; }
    // The corrected spelling keeps the modes the old one had.
    let nextModes;
    if (withModes) {
      nextModes = { ...modes };
      if (nextModes[values[i]]) { nextModes[text] = nextModes[values[i]]; if (text !== values[i]) delete nextModes[values[i]]; }
    }
    // Named as a rename, so what already picked the old spelling can follow it.
    commit({ kind: "edit", i }, values.map((v, j) => (j === i ? text : v)), () => { setEditAt(-1); toast(`${cfg.title} updated`); }, { [values[i]]: text }, nextModes);
  };
  const remove = (i) => {
    if (busy) return;
    let nextModes;
    if (withModes) { nextModes = { ...modes }; delete nextModes[values[i]]; }
    commit({ kind: "remove", i }, values.filter((_, j) => j !== i), () => { setAskAt(-1); toast(`${cfg.title}: “${values[i]}” removed`); }, undefined, nextModes);
  };
  /* An entry with nothing confirmed counts as Water, so the first tick on it
     starts from Water as shown. The last mode cannot be taken off. */
  const toggle = (v, k) => {
    if (busy) return;
    const cur = modesOf(v).length ? modesOf(v) : ["water"];
    const next = ordered(modesOf(v).length ? flip(cur, k) : (k === "water" ? ["water"] : [...cur, k]));
    if (!next.length) { setErr(`“${v}” must serve at least one mode of transport.`); return; }
    commit({ kind: "mode", v, k, next }, values, () => toast(`${v}: ${next.map((x) => MODES.find((m) => m.k === x).label).join(" + ")}`), undefined, { ...modes, [v]: next });
  };
  const confirmWater = () => {
    if (busy) return;
    commit({ kind: "confirm" }, values, () => toast(`${cfg.title}: ${unset.length} entr${unset.length === 1 ? "y" : "ies"} confirmed as Water`),
      undefined, { ...modes, ...Object.fromEntries(unset.map((v) => [v, ["water"]])) });
  };

  return (
    <Card className="opt-card">
      <CardHead icon={cfg.icon} title={cfg.title} hint={cfg.hint}>
        {busy && <span className="opt-saving" role="status"><Spin /> Saving…</span>}
        <Pill>{values.length}</Pill>
      </CardHead>
      <div className="opt-body">
        <div className="opt-add">
          <Input value={draft} placeholder={cfg.eg} aria-label={`New ${cfg.title.toLowerCase()}`}
            onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
          <Btn icon={saving?.kind === "add" ? SpinIcon : Plus} disabled={!draft.trim() || busy || (withModes && !draftModes.length)} onClick={add}>
            {saving?.kind === "add" ? "Adding…" : "Add"}
          </Btn>
        </div>
        {withModes && (
          <div className="opt-mode-ask">
            <span>Mode of transport:</span>
            <ModeToggles value={draftModes} disabled={busy} label={`Modes for the new ${cfg.title.toLowerCase()}`}
              onToggle={(k) => setDraftModes((m) => flip(m, k))} />
          </div>
        )}
        {unset.length > 0 && (
          <Note tone="amber" icon={AlertTriangle}>
            {unset.length === 1 ? "One entry was" : `${unset.length} entries were`} added before modes of transport existed
            and count as <b>Water</b> until confirmed — tick Air or Land on any that also serve those.{" "}
            <button type="button" className="btn btn-quiet btn-sm" style={{ height: 22, padding: "0 6px" }} disabled={busy} onClick={confirmWater}>
              {saving?.kind === "confirm" ? <><Spin size={12} /> Confirming…</> : `Confirm ${unset.length === 1 ? "it" : "all"} as Water`}
            </button>
          </Note>
        )}
        {err && <Note tone="amber" icon={AlertTriangle}>{err}</Note>}
        {values.length ? (
          <ul className="opt-list">
            {values.map((v, i) => (
              <li key={`${v}:${i}`} className={`opt-item${withModes ? " has-modes" : ""}`}>
                {editAt === i ? (
                  <>
                    <Input className="input-sm" value={editText} autoFocus disabled={busy}
                      onChange={(e) => setEditText(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") saveEdit(i); if (e.key === "Escape" && !busy) setEditAt(-1); }} />
                    <button type="button" className="icon-btn bare" title={saving?.kind === "edit" ? "Saving…" : "Save"} disabled={busy} onClick={() => saveEdit(i)}>
                      {saving?.kind === "edit" && saving.i === i ? <Spin size={15} /> : <Check size={15} />}
                    </button>
                    <button type="button" className="icon-btn bare" title="Cancel" disabled={busy} onClick={() => setEditAt(-1)}><X size={15} /></button>
                  </>
                ) : askAt === i ? (
                  <>
                    <span className="opt-text">
                      Remove “{v}”?
                      {used(v) > 0 && <span className="grp-sub"> {used(v)} item{used(v) === 1 ? " keeps" : "s keep"} it until changed on the item.</span>}
                    </span>
                    <Btn size="sm" variant="danger" icon={saving?.kind === "remove" ? SpinIcon : Trash2} disabled={busy} onClick={() => remove(i)}>
                      {saving?.kind === "remove" ? "Removing…" : "Remove"}
                    </Btn>
                    <Btn size="sm" variant="ghost" disabled={busy} onClick={() => setAskAt(-1)}>Keep</Btn>
                  </>
                ) : (
                  <>
                    <span className="opt-text">
                      {v}
                      {counts && <span className="grp-sub" title="Items in Setup → Items that have it"> · {used(v) || "no"} item{used(v) === 1 ? "" : "s"}</span>}
                      {withModes && !modesOf(v).length && saving?.kind !== "confirm" && !(saving?.kind === "mode" && saving.v === v)
                        && <span className="opt-unset" title="Added before modes existed — counted as Water until confirmed"> · mode?</span>}
                    </span>
                    {withModes && (
                      <ModeToggles value={shownModes(v)} disabled={busy}
                        savingKey={saving?.kind === "mode" && saving.v === v ? saving.k : null}
                        label={`Modes for ${v}`} onToggle={(k) => toggle(v, k)} />
                    )}
                    <button type="button" className="icon-btn bare" title="Edit" disabled={busy} onClick={() => { setEditAt(i); setEditText(v); setAskAt(-1); }}><Pencil size={14} /></button>
                    <button type="button" className="icon-btn bare" title="Remove" disabled={busy} onClick={() => { setAskAt(i); setEditAt(-1); }}><Trash2 size={14} /></button>
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : <div className="opt-empty">Nothing added yet.</div>}
      </div>
    </Card>
  );
}

/* ---------------- banks ---------------- */

const BLANK_BANK = { bank_name: "", account_no: "", confirm_account_no: "", ifsc: "", branch: "", state: "", city: "" };
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;

function BankForm({ initial, onClose, busy, onSave }) {
  const editing = !!initial?.id;
  const [f, setF] = useState(() => ({ ...BLANK_BANK, ...(initial || {}), confirm_account_no: "" }));
  const [err, setErr] = useState("");
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));

  // A new account — or a changed number on an old one — is typed twice.
  const numberChanged = !editing || f.account_no.replace(/\s+/g, "") !== (initial.account_no || "");
  const acct = f.account_no.replace(/\s+/g, "");
  const again = f.confirm_account_no.replace(/\s+/g, "");
  const ifsc = f.ifsc.replace(/\s+/g, "").toUpperCase();
  const mismatch = numberChanged && again && acct !== again;

  const submit = () => {
    if (!f.bank_name.trim()) return setErr("Enter the bank's name.");
    if (!acct) return setErr("Enter the account number.");
    if (!/^[A-Za-z0-9]+$/.test(acct)) return setErr("An account number is letters and digits only.");
    if (numberChanged && acct !== again) return setErr("Re-enter the account number exactly — the two do not match.");
    if (ifsc && !IFSC_RE.test(ifsc)) return setErr("An IFSC code is 11 characters: 4 letters, a zero, then 6 letters or digits (e.g. HDFC0000123).");
    setErr("");
    const body = { ...f, account_no: acct, ifsc };
    if (numberChanged) body.confirm_account_no = again; else delete body.confirm_account_no;
    delete body.id;
    onSave(body, setErr);
  };

  return (
    <Modal title={editing ? `Edit bank · ${initial.bank_name}` : "Add a bank account"} icon={Landmark} onClose={onClose}
      footer={<>
        <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
          {numberChanged ? "The account number is asked twice so a mistyped digit is caught here." : "Account number unchanged."}
        </span>
        <div className="row" style={{ gap: 8 }}>
          <Btn variant="ghost" size="sm" onClick={onClose}>Cancel</Btn>
          <Btn size="sm" icon={busy ? SpinIcon : Check} disabled={busy} onClick={submit}>{busy ? "Saving…" : editing ? "Save bank" : "Add bank"}</Btn>
        </div>
      </>}>
      <div className="rec-grid" style={{ "--rec-cols": 2 }}>
        <Field label="Bank name *" style={{ gridColumn: "span 2" }}>
          <Input value={f.bank_name} onChange={(e) => set("bank_name", e.target.value)} placeholder="e.g. HDFC BANK LTD" />
        </Field>
        <Field label="Account number *">
          <Input value={f.account_no} inputMode="numeric" autoComplete="off" onChange={(e) => set("account_no", e.target.value)} placeholder="e.g. 50200012345678" />
        </Field>
        <Field label={numberChanged ? "Re-enter account number *" : "Re-enter account number"}>
          <Input value={f.confirm_account_no} inputMode="numeric" autoComplete="off" disabled={!numberChanged}
            onPaste={(e) => e.preventDefault()}
            onChange={(e) => set("confirm_account_no", e.target.value)}
            placeholder={numberChanged ? "Type it again — pasting is off" : "Only when the number changes"} />
        </Field>
        <Field label="IFSC code">
          <Input value={f.ifsc} onChange={(e) => set("ifsc", e.target.value.toUpperCase())} placeholder="e.g. HDFC0000123" />
        </Field>
        <Field label="Branch">
          <Input value={f.branch} onChange={(e) => set("branch", e.target.value)} placeholder="e.g. GHATKOPAR (E)" />
        </Field>
        <Field label="City">
          <Input value={f.city} onChange={(e) => set("city", e.target.value)} placeholder="e.g. MUMBAI" />
        </Field>
        <Field label="State">
          <Input value={f.state} onChange={(e) => set("state", e.target.value)} placeholder="e.g. MAHARASHTRA" />
        </Field>
      </div>
      {mismatch && <div style={{ marginTop: 12 }}><Note tone="amber" icon={AlertTriangle}>The two account numbers do not match yet.</Note></div>}
      {err && <div style={{ marginTop: 12 }}><Note tone="amber" icon={AlertTriangle}>{err}</Note></div>}
    </Modal>
  );
}

function BanksCard({ banks, m }) {
  const toast = useToast();
  const [form, setForm] = useState(null);     // null | {} (new) | bank (edit)
  const [askId, setAskId] = useState(null);
  const busy = m.addBank.isPending || m.updateBank.isPending || m.removeBank.isPending;

  const save = (body, setErr) => {
    const done = { onSuccess: () => { toast(form?.id ? "Bank updated" : `Bank ${body.bank_name} added`); setForm(null); }, onError: (e) => setErr(e.message) };
    if (form?.id) m.updateBank.mutate({ id: form.id, body }, done);
    else m.addBank.mutate(body, done);
  };

  return (
    <Card className="opt-card opt-wide">
      <CardHead icon={Landmark} title="Banks" hint="The account export proceeds are routed through — picked on the shipment details and on record packing.">
        {busy && <span className="opt-saving" role="status"><Spin /> Saving…</span>}
        <Pill>{banks.length}</Pill>
        <Btn size="sm" icon={Plus} onClick={() => setForm({})}>Add bank account</Btn>
      </CardHead>
      <div className="opt-body">
        {banks.length ? (
          <div className="bank-grid">
            {banks.map((b) => (
              <div key={b.id} className="bank-card">
                <div className="row nowrap" style={{ justifyContent: "space-between", gap: 8 }}>
                  <b className="bank-name">{b.bank_name}</b>
                  <span className="row nowrap" style={{ gap: 2 }}>
                    <button type="button" className="icon-btn bare" title="Edit" onClick={() => setForm(b)}><Pencil size={14} /></button>
                    <button type="button" className="icon-btn bare" title="Remove" onClick={() => setAskId(b.id)}><Trash2 size={14} /></button>
                  </span>
                </div>
                <dl className="bank-dl">
                  <dt>Account</dt><dd><Mono>{b.account_no}</Mono></dd>
                  <dt>IFSC</dt><dd><Mono>{b.ifsc || "—"}</Mono></dd>
                  <dt>Branch</dt><dd>{b.branch || "—"}</dd>
                  <dt>City / State</dt><dd>{[b.city, b.state].filter(Boolean).join(", ") || "—"}</dd>
                </dl>
                {askId === b.id && (
                  <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
                    <span style={{ fontSize: 12.5, color: "var(--amber-ink)" }}>Remove this account?</span>
                    <Btn size="sm" variant="danger" icon={m.removeBank.isPending ? SpinIcon : Trash2} disabled={busy}
                      onClick={() => m.removeBank.mutate(b.id, { onSuccess: () => { setAskId(null); toast(`Bank ${b.bank_name} removed`); } })}>
                      {m.removeBank.isPending ? "Removing…" : "Remove"}
                    </Btn>
                    <Btn size="sm" variant="ghost" onClick={() => setAskId(null)}>Keep</Btn>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <Empty icon={Landmark} title="No bank accounts yet" action={<Btn size="sm" icon={Plus} onClick={() => setForm({})}>Add bank account</Btn>}>
            Add the account a buyer pays into; the shipment details then pick it from a list.
          </Empty>
        )}
      </div>
      {form && <BankForm initial={form.id ? form : null} busy={busy} onClose={() => setForm(null)} onSave={save} />}
    </Card>
  );
}

/* ---------------- packaging by length (V-7.10.2) ----------------

   Every packaging type on the list above can carry a length: goods longer
   than it travel in that type — Bundle above 1000 mm, say, and a crate above
   3000 mm, both at once. An item past more than one length goes in the type
   of the longest one it passes; an item past none goes as Setup → Items says
   (Cartons unless set). A type added to the list shows here straight away; a
   type renamed takes its length with it, one removed drops it. On the papers,
   a type named Bundle / Bundles / BDL prints "(BUNDLES)" beside the length and
   counts as HDP bundles; the others count as cartons. Any line on an order or
   an invoice can still be set to another type, under the line itself. */
function PackRuleCard({ types, rules, m }) {
  const toast = useToast();
  const items = useItems().data;
  const saved = useMemo(() => cleanRules(rules, types), [rules, types]);
  const savedMm = (t) => saved.find((r) => samePack(r.type, t))?.above_mm;
  const fromSaved = () => Object.fromEntries(types.map((t) => [t, savedMm(t) != null ? String(savedMm(t)) : ""]));
  const [mm, setMm] = useState(fromSaved);
  const sig = JSON.stringify(saved) + types.join("|");
  useEffect(() => setMm(fromSaved()), [sig]); // eslint-disable-line react-hooks/exhaustive-deps

  const typed = types.map((t) => {
    const raw = String(mm[t] ?? "").trim();
    const n = Number(raw);
    return { type: t, raw, ok: raw === "" || (Number.isFinite(n) && n > 0 && n <= 100000), mm: raw === "" ? null : n };
  });
  const bad = typed.filter((x) => !x.ok);
  const draft = typed.filter((x) => x.ok && x.mm != null).map((x) => ({ type: x.type, above_mm: x.mm }));
  const dirty = JSON.stringify(cleanRules(draft)) !== JSON.stringify(saved);

  /* What the lengths as typed would do to the master: per type, the items it
     would take, and how many of those that changes. */
  const reach = useMemo(() => {
    if (!items) return null;
    const out = {};
    items.forEach((i) => {
      const t = rulePack(i, draft);
      if (!t) return;
      const e = (out[t.toLowerCase()] ||= { all: 0, moved: [] });
      e.all += 1;
      if (!samePack(ownPack(i), t)) e.moved.push(i);
    });
    return out;
  }, [items, JSON.stringify(draft)]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = () => m.savePackRules.mutate(draft, {
    onSuccess: () => toast(draft.length
      ? `Packaging by length saved — ${draft.map((r) => `${r.type} above ${r.above_mm} mm`).join(", ")}`
      : "Packaging by length cleared — every item goes as Setup → Items says"),
  });

  return (
    <Card className="opt-card">
      <CardHead icon={Ruler} title="Packaging by length"
        hint="Give a packaging type a length and goods longer than it travel in that type. Several types can have one — the longest length an item passes wins. Leave a type blank and it is not used by length. Items within every length go as Setup → Items says (Cartons unless set). A line on an order or an invoice can still be set otherwise, under the line itself." />
      <div className="opt-body">
        <div className="pk-rules">
          {typed.map((x) => {
            const r = reach?.[x.type.toLowerCase()];
            return (
              <div key={x.type} className="pk-rule">
                <span className="pk-type">
                  <Package size={14} />
                  <b>{x.type}</b>
                  {isBundleName(x.type) && <Pill tone="amber">bundles on the papers</Pill>}
                </span>
                <span className="row" style={{ gap: 6, alignItems: "center" }}>
                  <span className="pk-lbl">longer than</span>
                  <NumberInput decimal className={`input-sm num-in${x.ok ? "" : " bad"}`} style={{ width: 96 }}
                    value={mm[x.type] ?? ""} onChange={(v) => setMm((p) => ({ ...p, [x.type]: v }))}
                    placeholder="—" aria-label={`Length above, in mm, for ${x.type}`} />
                  <span className="pk-lbl">mm</span>
                </span>
                {x.mm != null && x.ok && r && (
                  <span className="pk-reach">
                    {r.all} item{r.all === 1 ? "" : "s"}{r.moved.length ? <> · <b>{r.moved.length}</b> change to {x.type}</> : ""}
                    {r.moved.length > 0 && (
                      <span className="row wrap" style={{ gap: 4, marginTop: 4 }}>
                        {r.moved.slice(0, 8).map((i) => <Pill key={i.id}><Mono>{i.gd || i.code}</Mono> · {i.length}</Pill>)}
                        {r.moved.length > 8 && <Pill>+{r.moved.length - 8} more</Pill>}
                      </span>
                    )}
                  </span>
                )}
                {x.mm != null && x.ok && reach && !r && <span className="pk-reach">No item is longer — or a longer type takes them.</span>}
              </div>
            );
          })}
        </div>
        {bad.length > 0 && <Note tone="amber" icon={AlertTriangle}>Give {bad.map((x) => x.type).join(", ")} a length in mm — a number above 0 — or leave it blank.</Note>}
        <Note tone="teal" icon={Package}>
          {saved.length
            ? <>In force: {saved.slice().sort((a, b) => a.above_mm - b.above_mm).map((r, k) => <span key={r.type}>{k ? "; " : ""}longer than <b>{r.above_mm} mm</b> → <b>{r.type}</b></span>)}.</>
            : <>No length set — every item goes as Setup → Items says (Cartons unless set).</>}
        </Note>
        <div className="row wrap" style={{ gap: 8 }}>
          <Btn size="sm" icon={m.savePackRules.isPending ? SpinIcon : Check} disabled={!dirty || bad.length > 0 || m.savePackRules.isPending} onClick={save}>
            {m.savePackRules.isPending ? "Saving…" : "Save lengths"}
          </Btn>
          {dirty && <Btn size="sm" variant="ghost" icon={RotateCcw} onClick={() => setMm(fromSaved())}>Undo</Btn>}
        </div>
      </div>
    </Card>
  );
}

/* Supplier commission lived here until V-7.12.0; it is Setup → Suppliers →
   Commission % now, beside the supplier's Cartons choice. */

export default function AdditionalSettingsPanel() {
  const q = useOptions();
  const m = useOptionMutations();
  /* For the lists items pick from: how many items carry each entry. */
  const allItems = useItems().data;
  const itemCounts = useMemo(() => {
    const out = {};
    LISTS.filter((c) => c.itemField).forEach((c) => {
      const m = {};
      (allItems || []).forEach((i) => {
        const v = String(i[c.itemField] || c.itemDefault || "").trim().toLowerCase();
        if (v) m[v] = (m[v] || 0) + 1;
      });
      out[c.key] = allItems ? m : null;
    });
    return out;
  }, [allItems]);

  if (q.isLoading) return <Spinner label="Loading the settings…" />;
  if (q.error) return <ErrorState error={q.error} onRetry={q.refetch} />;
  const o = q.data || {};

  return (
    <div className="opt-grid">
      {/* Groups & order first: it decides how everything else reads. */}
      <GroupsOrderCard />
      {LISTS.map((cfg) => (
        <ListCard key={cfg.key} cfg={cfg} values={o[cfg.key] || []}
          modes={MODE_LISTS.includes(cfg.key) ? (o.modes?.[cfg.key] || {}) : null}
          counts={cfg.itemField ? itemCounts[cfg.key] : null} />
      ))}
      <PackRuleCard types={o.packaging_types || ["Cartons"]} rules={o.packaging_rules} m={m} />
      <BanksCard banks={o.banks || []} m={m} />
    </div>
  );
}
