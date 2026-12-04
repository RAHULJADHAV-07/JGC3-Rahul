import { useMemo, useState } from "react";
import {
  ListOrdered, Plus, Pencil, Trash2, Check, X, ArrowUp, ArrowDown, RotateCcw, AlertTriangle,
  Eye, EyeOff, Layers, Factory, ArrowDownUp, FolderTree,
} from "lucide-react";
import { Card, CardHead, Btn, Input, Pill, Mono, Note, Modal, Seg, Select } from "../../components/ui/index.jsx";
import { ShipSpin } from "../../components/ui/ShipLoader.jsx";
import { useItems, useOptionMutations, useOptions, useSuppliers } from "../../api/hooks.js";
import { useToast } from "../../providers/ToastProvider.jsx";
import {
  SORT_CODE, SORT_SIZE, blockHeads, blockOf, cleanParts, defaultLayout, itemGroup, itemPart,
  resolveLayout, sortBySequence, squash,
} from "../../lib/sequence.js";

/* Setup → Additional settings → Groups & order (V-7.12.3).

   One board for what used to be three cards — the Groups list, the Supplier
   sequence and the Item groups each range was split into. It reads top to
   bottom exactly as every list, report and paper lists the goods, and as
   record packing numbers the cartons:

     ① the groups, in this order
     ② inside a group, its sub-groups in turn (Oswin's BST pipes, then M/F)
     ③ then its suppliers, in the order set for the group (Kiran, Hansa, VP)
     ④ then by size and length, or A → Z by code

   A group is added, renamed, moved or removed here; the item form's Group
   dropdown offers the same list. A renamed group is renamed on its items; a
   removed one can hand its items to another group. Every change saves at once
   and the papers follow it. */

const SORT_LABEL = { [SORT_SIZE]: "Size, then length", [SORT_CODE]: "A → Z by code" };
const Spin = ({ size = 13 }) => <ShipSpin size={size + 2} />;
const SpinIcon = ({ size }) => <ShipSpin size={(size || 15) + 2} />;

const supName = (s) => (s ? s.name || s.code || "—" : "—");
const firstLine = (t) => String(t || "").split(/\r?\n/)[0].trim();
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* What the API is sent for one group. `was` is its name before, when renamed. */
const toBody = (g, was = g.name) => ({
  name: squash(g.name), was, sort: g.sort, suppliers: g.suppliers,
  parts: (g.parts || []).map((p) => ({ id: p.id, name: squash(p.name), rest: !!p.rest, words: p.words || [] })),
});

/* Where every item sits on the board as it stands: per group (lower-case
   name) its items, and per item its sub-group. */
function usePlacement(items, suppliers, layout) {
  return useMemo(() => {
    const supOf = Object.fromEntries((suppliers || []).map((s) => [s.id, s]));
    const byGroup = {};
    (items || []).forEach((it) => {
      const sup = supOf[it.supplier_id] || "";
      const name = itemGroup(it, sup);
      (byGroup[name.toLowerCase()] ||= { name, items: [] }).items.push(it);
    });
    return { supOf, byGroup };
  }, [items, suppliers, layout]); // eslint-disable-line react-hooks/exhaustive-deps
}

/* A group's suppliers in the order they print: the ones set, then any other
   supplier with items in the group, by name. */
function supplierOrder(g, groupItems, supOf, suppliers) {
  const set = (g.suppliers || []).filter((id) => supOf[id]);
  const extra = [...new Set((groupItems || []).map((i) => i.supplier_id).filter((id) => id && supOf[id] && !set.includes(id)))]
    .sort((a, b) => supName(supOf[a]).toLowerCase().localeCompare(supName(supOf[b]).toLowerCase()));
  return [...set, ...extra];
}

/* ---------------- one group, edited in a popup ---------------- */

function GroupEditor({ group, layout, items, suppliers, supOf, onClose, onSave, saving }) {
  const [name, setName] = useState(group.name);
  const [sort, setSort] = useState(group.sort);
  const [sups, setSups] = useState(() => supplierOrder(group, items, supOf, suppliers));
  // Words are edited as typed text — "PMF, M X F" — and read into a list on save.
  const [parts, setParts] = useState(() => group.parts.map((p) => ({ ...p, text: (p.words || []).join(", ") })));
  const [err, setErr] = useState("");

  const words = (t) => String(t || "").split(",").map((w) => squash(w).toUpperCase()).filter(Boolean);
  const draftParts = parts.map((p) => ({ id: p.id, name: p.name, rest: !!p.rest, words: p.rest ? [] : words(p.text) }));
  const empty = draftParts.filter((p) => !p.rest && !p.words.length);
  const clash = layout.some((g) => g.name !== group.name && g.name.toLowerCase() === squash(name).toLowerCase());
  const draft = { name: group.name, sort, suppliers: sups, parts: cleanParts(draftParts) };
  const dirty = squash(name) !== group.name || JSON.stringify(toBody({ ...draft, name: group.name }))
    !== JSON.stringify(toBody({ ...group, suppliers: supplierOrder(group, items, supOf, suppliers) }));

  /* The group's items in the order the draft would print them. */
  const preview = useMemo(() => {
    const board = layout.map((g) => (g.name === group.name ? draft : g));
    const sorted = sortBySequence(items, { suppliers, layout: board });
    const heads = blockHeads(sorted, blockOf({ suppliers, layout: board }));
    return sorted.map((it, i) => ({ it, head: heads[i] ? draft.parts[itemPart(it, draft.parts)]?.name || "Everything else" : null }));
  }, [JSON.stringify(draft), items, suppliers, layout]); // eslint-disable-line react-hooks/exhaustive-deps
  const partCount = (i) => items.filter((it) => itemPart(it, draft.parts) === draft.parts.findIndex((p) => p.id === parts[i].id)).length;
  const supCount = (id) => items.filter((i) => i.supplier_id === id).length;
  const others = (suppliers || []).filter((s) => !sups.includes(s.id));

  const move = (list, set, i, j) => {
    if (j < 0 || j >= list.length) return;
    const a = [...list];
    [a[i], a[j]] = [a[j], a[i]];
    set(a);
  };
  const setPart = (i, patch) => setParts(parts.map((p, j) => (j === i ? { ...p, ...patch } : p)));

  const save = () => {
    const n = squash(name);
    if (!n) return setErr("Give the group a name.");
    if (clash) return setErr(`There is already a group called “${n}”.`);
    if (empty.length) return setErr("Every sub-group needs at least one word to match — type one, or remove the sub-group.");
    setErr("");
    onSave({ ...draft, name: n }, group.name, setErr);
  };

  return (
    <Modal title={`Group · ${group.name}`} icon={FolderTree} onClose={onClose}
      hint="Items print group by group; inside this group, sub-group by sub-group, then supplier by supplier in the order below, then as sorted. Save and every list and paper follows."
      footer={<>
        <span className="grp-sub">{plural(items.length, "item")} in this group</span>
        <div className="row" style={{ gap: 8 }}>
          <Btn size="sm" variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn size="sm" icon={saving ? SpinIcon : Check} disabled={!dirty || saving} onClick={save}>{saving ? "Saving…" : "Save group"}</Btn>
        </div>
      </>}>
      <div className="go-edit">
        <section className="go-sec">
          <h4>Name</h4>
          <Input value={name} onChange={(e) => setName(e.target.value)} aria-label="Group name" placeholder="e.g. PP Moulded Fittings" />
          {squash(name) && squash(name) !== group.name && !clash && (
            <span className="grp-sub">Renamed on {plural(items.length, "item")} too.</span>
          )}
        </section>

        <section className="go-sec">
          <h4><Layers size={14} /> Sub-groups, in print order</h4>
          <span className="grp-sub">An item goes in the first sub-group whose words appear in its code, GD code, size band or description. Whatever none takes goes in “Everything else” — move that up or down like the rest.</span>
          <ol className="go-parts">
            {parts.map((p, i) => (
              <li key={p.id} className="go-part">
                <span className="seq-n">{i + 1}</span>
                <Input className="input-sm" value={p.name} aria-label="Sub-group name"
                  placeholder={p.rest ? "Everything else" : "Name, e.g. M/F"}
                  onChange={(e) => setPart(i, { name: e.target.value })} />
                {p.rest
                  ? <span className="grp-sub go-words">whatever no other sub-group takes</span>
                  : <Input className={`input-sm go-words${words(p.text).length ? "" : " bad"}`} value={p.text} aria-label="Words to match"
                    placeholder="Words to match, e.g. PMF, M X F" onChange={(e) => setPart(i, { text: e.target.value })} />}
                <Pill tone={partCount(i) ? "teal" : ""}>{partCount(i)}</Pill>
                <span className="go-tools">
                  <button type="button" className="icon-btn bare" title="Earlier" disabled={i === 0} onClick={() => move(parts, setParts, i, i - 1)}><ArrowUp size={14} /></button>
                  <button type="button" className="icon-btn bare" title="Later" disabled={i === parts.length - 1} onClick={() => move(parts, setParts, i, i + 1)}><ArrowDown size={14} /></button>
                  <button type="button" className="icon-btn bare" title={p.rest ? "Everything else always stays" : "Remove this sub-group — its items go to Everything else"}
                    disabled={p.rest} onClick={() => setParts(parts.filter((_, j) => j !== i))}><X size={14} /></button>
                </span>
              </li>
            ))}
          </ol>
          <div>
            <Btn size="sm" variant="ghost" icon={Plus} disabled={parts.length > 12}
              onClick={() => setParts([...parts, { id: `p${Date.now().toString(36)}`, name: "", rest: false, words: [], text: "" }])}>
              Add a sub-group
            </Btn>
          </div>
        </section>

        <section className="go-sec">
          <h4><Factory size={14} /> Suppliers, in print order</h4>
          {sups.length ? (
            <ol className="seq-list">
              {sups.map((id, i) => (
                <li key={id} className="seq-item">
                  <span className="seq-n">{i + 1}</span>
                  <span className="opt-text">{supName(supOf[id])}<span className="grp-sub"> · {supCount(id) ? plural(supCount(id), "item") : "no items yet"}</span></span>
                  <button type="button" className="icon-btn bare" title="Earlier" disabled={i === 0} onClick={() => move(sups, setSups, i, i - 1)}><ArrowUp size={14} /></button>
                  <button type="button" className="icon-btn bare" title="Later" disabled={i === sups.length - 1} onClick={() => move(sups, setSups, i, i + 1)}><ArrowDown size={14} /></button>
                  <button type="button" className="icon-btn bare" title={supCount(id) ? "Has items in this group — it stays on the list" : "Take off the list"}
                    disabled={!!supCount(id)} onClick={() => setSups(sups.filter((x) => x !== id))}><X size={14} /></button>
                </li>
              ))}
            </ol>
          ) : <div className="opt-empty">No supplier has items in this group yet.</div>}
          {others.length > 0 && (
            <Select className="input-sm" style={{ maxWidth: 320 }} value="" aria-label="Place another supplier in this group"
              onChange={(e) => e.target.value && setSups([...sups, e.target.value])}>
              <option value="">Place another supplier, ahead of its items…</option>
              {others.map((s) => <option key={s.id} value={s.id}>{supName(s)}</option>)}
            </Select>
          )}
        </section>

        <section className="go-sec">
          <h4><ArrowDownUp size={14} /> Then, inside each supplier</h4>
          <Seg value={sort} onChange={setSort} options={[[SORT_SIZE, SORT_LABEL[SORT_SIZE]], [SORT_CODE, SORT_LABEL[SORT_CODE]]]} />
          <span className="grp-sub">{sort === SORT_SIZE
            ? "Smallest bore first (15 MM, 20 MM …), then by size band and length — a plain pipe ahead of its PH twin."
            : "By GD code, letter by letter."}</span>
        </section>

        <section className="go-sec">
          <h4><Eye size={14} /> How it prints</h4>
          {preview.length ? (
            <ol className="go-preview">
              {preview.map(({ it, head }, i) => [
                head && <li key={`h${i}`} className="head">{head}</li>,
                <li key={it.id}>
                  <span className="go-pos">{i + 1}</span>
                  <Mono>{it.gd || it.code}</Mono>
                  <span className="go-desc">{firstLine(it.description)}</span>
                  <span className="grp-sub">{supName(supOf[it.supplier_id])}</span>
                </li>,
              ])}
            </ol>
          ) : <div className="opt-empty">No items in this group yet — they will print in this order once added.</div>}
        </section>

        {empty.length > 0 && <Note tone="amber" icon={AlertTriangle}>Every sub-group needs at least one word to match.</Note>}
        {err && <Note tone="amber" icon={AlertTriangle}>{err}</Note>}
      </div>
    </Modal>
  );
}

/* ---------------- the board ---------------- */

export default function GroupsOrderCard() {
  const toast = useToast();
  const opts = useOptions().data;
  const items = useItems().data;
  const suppliers = useSuppliers().data;
  const m = useOptionMutations();
  const layout = useMemo(() => opts?.group_layout || defaultLayout(suppliers || []), [opts?.group_layout, suppliers]);
  const { supOf, byGroup } = usePlacement(items, suppliers, layout);

  const [editing, setEditing] = useState(null);       // a group's name
  const [askAt, setAskAt] = useState(-1);
  const [moveTo, setMoveTo] = useState("");
  const [draft, setDraft] = useState("");
  const [err, setErr] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [saving, setSaving] = useState(null);        // what is being saved: "add" | "move" | "remove" | "edit" | "reset"
  const busy = !!saving;

  const groupItems = (name) => byGroup[String(name).toLowerCase()]?.items || [];
  const onBoard = new Set(layout.map((g) => g.name.toLowerCase()));
  const offBoard = Object.values(byGroup).filter((g) => g.name && !onBoard.has(g.name.toLowerCase()));
  const noGroup = byGroup[""]?.items || [];

  const commit = (what, groups, { moves, done } = {}) => {
    setSaving(what);
    setErr("");
    m.saveLayout.mutate({ groups, moves }, {
      onSuccess: () => done?.(),
      onError: (e) => setErr(e.message),
      onSettled: () => setSaving(null),
    });
  };
  const bodies = () => layout.map((g) => toBody(g));

  const swap = (i, j) => {
    if (busy || j < 0 || j >= layout.length) return;
    const next = bodies();
    [next[i], next[j]] = [next[j], next[i]];
    commit("move", next, { done: () => toast(`${layout[i].name} moved ${j < i ? "up" : "down"}`) });
  };
  const add = (text = draft) => {
    const name = squash(text);
    if (busy || !name) return;
    if (onBoard.has(name.toLowerCase())) { setErr(`“${name}” is already on the board.`); return; }
    commit("add", [...bodies(), { name, was: "", sort: SORT_CODE, suppliers: [], parts: [] }], {
      done: () => { setDraft(""); toast(`Group “${name}” added — pick it on the items that belong in it`); },
    });
  };
  const remove = (i) => {
    const g = layout[i];
    const n = groupItems(g.name).length;
    commit("remove", bodies().filter((_, j) => j !== i), {
      moves: moveTo ? { [g.name]: moveTo } : {},
      done: () => {
        setAskAt(-1);
        toast(moveTo ? `“${g.name}” removed — its ${plural(n, "item")} moved to ${moveTo}` : `“${g.name}” removed`);
        setMoveTo("");
      },
    });
  };
  const saveGroup = (next, was, setModalErr) => {
    setSaving("edit");
    m.saveLayout.mutate({ groups: layout.map((g) => (g.name === was ? toBody(next, was) : toBody(g))) }, {
      onSuccess: () => { toast(`${next.name} saved — lists and papers follow it now`); setEditing(null); },
      onError: (e) => setModalErr(e.message),
      onSettled: () => setSaving(null),
    });
  };
  /* The standard order (the five groups as the client lists them, each with
     its own sub-groups and suppliers); a group added since keeps its place
     after them, and nothing is renamed. */
  const standard = useMemo(() => {
    const names = layout.map((g) => g.name);
    const std = resolveLayout(names, null, suppliers || []);
    const rank = (g) => { const k = defaultLayout().findIndex((d) => d.name.toLowerCase() === g.name.toLowerCase()); return k < 0 ? 99 : k; };
    return std.map((g, i) => [g, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([g]) => g);
  }, [layout, suppliers]);
  const isStandard = JSON.stringify(standard.map((g) => toBody(g))) === JSON.stringify(bodies());

  const full = useMemo(() => {
    if (!showAll || !items) return [];
    const sorted = sortBySequence(items, { suppliers: suppliers || [], layout });
    const heads = blockHeads(sorted, blockOf({ suppliers: suppliers || [], layout }));
    return sorted.map((it, i) => ({ it, head: heads[i] }));
  }, [showAll, items, suppliers, layout]);

  const editingGroup = editing != null ? layout.find((g) => g.name === editing) : null;

  return (
    <Card className="opt-card opt-wide">
      <CardHead icon={ListOrdered} title="Groups & order"
        hint="What each item is, and the one order every list, report and paper reads the goods in — and record packing numbers the cartons in. The item form's Group dropdown offers these groups. Replaces Supplier sequence and Item groups.">
        {busy && <span className="opt-saving" role="status"><Spin /> Saving…</span>}
        <Pill>{layout.length}</Pill>
      </CardHead>
      <div className="opt-body">
        <div className="go-legend" aria-label="How the order is read">
          <span><b>1</b> Group</span><span className="go-arrow">→</span>
          <span><b>2</b> Sub-group</span><span className="go-arrow">→</span>
          <span><b>3</b> Supplier</span><span className="go-arrow">→</span>
          <span><b>4</b> Size &amp; length, or A → Z</span>
        </div>

        <ol className="go-list">
          {layout.map((g, i) => {
            const its = groupItems(g.name);
            const order = supplierOrder(g, its, supOf, suppliers || []);
            const counts = g.parts.map((_, k) => its.filter((it) => itemPart(it, g.parts) === k).length);
            const shown = g.parts.map((p, k) => ({ p, n: counts[k] })).filter(({ p, n }) => !p.rest || p.name || n);
            return (
              <li key={g.name} className="go-row">
                <span className="seq-n">{i + 1}</span>
                {askAt === i ? (
                  <div className="go-main">
                    <div className="go-title">Remove “{g.name}”?</div>
                    {its.length > 0 ? (
                      <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
                        <span className="grp-sub">Its {plural(its.length, "item")}:</span>
                        <Select className="input-sm" style={{ maxWidth: 340 }} value={moveTo} aria-label="Where its items go"
                          onChange={(e) => setMoveTo(e.target.value)}>
                          <option value="">keep it until changed on the item (listed last)</option>
                          {layout.filter((x) => x.name !== g.name).map((x) => <option key={x.name} value={x.name}>move to {x.name}</option>)}
                        </Select>
                      </div>
                    ) : <span className="grp-sub">No item is in it.</span>}
                    <div className="row wrap" style={{ gap: 8 }}>
                      <Btn size="sm" variant="danger" icon={saving === "remove" ? SpinIcon : Trash2} disabled={busy} onClick={() => remove(i)}>
                        {saving === "remove" ? "Removing…" : "Remove"}
                      </Btn>
                      <Btn size="sm" variant="ghost" disabled={busy} onClick={() => { setAskAt(-1); setMoveTo(""); }}>Keep</Btn>
                    </div>
                  </div>
                ) : (
                  <>
                    <button type="button" className="go-main go-open" title={`Change ${g.name}`} onClick={() => setEditing(g.name)}>
                      <span className="go-title">{g.name}<span className="grp-sub"> · {items ? plural(its.length, "item") : "…"}</span></span>
                      <span className="go-flow">
                        {shown.length > 1 && (
                          <span className="go-step" title="Sub-groups, in print order"><Layers size={13} />
                            {shown.map(({ p, n }, k) => <span key={p.id}>{k > 0 && " → "}<b>{p.name || "Everything else"}</b> {n}</span>)}
                          </span>
                        )}
                        <span className="go-step" title="Suppliers, in print order"><Factory size={13} />
                          {order.length ? order.map((id, k) => <span key={id}>{k > 0 && " → "}<b>{supName(supOf[id])}</b></span>) : "no supplier yet"}
                        </span>
                        <span className="go-step" title="Inside each supplier"><ArrowDownUp size={13} /> {SORT_LABEL[g.sort]}</span>
                      </span>
                    </button>
                    <span className="go-tools">
                      <button type="button" className="icon-btn bare" title="Print this group earlier" disabled={busy || i === 0} onClick={() => swap(i, i - 1)}><ArrowUp size={14} /></button>
                      <button type="button" className="icon-btn bare" title="Print this group later" disabled={busy || i === layout.length - 1} onClick={() => swap(i, i + 1)}><ArrowDown size={14} /></button>
                      <button type="button" className="icon-btn bare" title="Change its name, sub-groups, suppliers and sort" disabled={busy} onClick={() => setEditing(g.name)}><Pencil size={14} /></button>
                      <button type="button" className="icon-btn bare" title="Remove this group" disabled={busy} onClick={() => { setAskAt(i); setMoveTo(""); }}><Trash2 size={14} /></button>
                    </span>
                  </>
                )}
              </li>
            );
          })}
        </ol>

        <div className="opt-add">
          <Input value={draft} placeholder="New group, e.g. Brass Fittings" aria-label="New group"
            onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
          <Btn icon={saving === "add" ? SpinIcon : Plus} disabled={!draft.trim() || busy} onClick={() => add()}>
            {saving === "add" ? "Adding…" : "Add group"}
          </Btn>
        </div>

        {offBoard.map((g) => (
          <Note key={g.name} tone="amber" icon={AlertTriangle}>
            {plural(g.items.length, "item")} {g.items.length === 1 ? "is" : "are"} in “{g.name}”, which is not on the board — listed last.{" "}
            <button type="button" className="btn btn-quiet btn-sm" style={{ height: 22, padding: "0 6px" }} disabled={busy} onClick={() => add(g.name)}>
              Add it back
            </button>
          </Note>
        ))}
        {noGroup.length > 0 && (
          <Note tone="amber" icon={AlertTriangle}>
            {plural(noGroup.length, "item")} {noGroup.length === 1 ? "has" : "have"} no Group and no supplier to go by — listed last. Pick one under Setup → Items:{" "}
            {noGroup.slice(0, 6).map((i) => <Mono key={i.id}>{i.gd || i.code} </Mono>)}{noGroup.length > 6 && `+${noGroup.length - 6} more`}
          </Note>
        )}
        {err && <Note tone="amber" icon={AlertTriangle}>{err}</Note>}

        <div className="row wrap" style={{ gap: 8 }}>
          <Btn size="sm" variant="ghost" icon={showAll ? EyeOff : Eye} disabled={!items} onClick={() => setShowAll((v) => !v)}>
            {showAll ? "Hide the full order" : `See the full order${items ? ` (${plural(items.length, "item")})` : ""}`}
          </Btn>
          <Btn size="sm" variant="ghost" icon={saving === "reset" ? SpinIcon : RotateCcw} disabled={busy || isStandard}
            title="The five groups as the client lists them, each with its own sub-groups, suppliers and sort. Names are kept; a group added since follows them."
            onClick={() => commit("reset", standard.map((g) => toBody(g)), { done: () => toast("Groups & order set to the standard order") })}>
            Standard order
          </Btn>
        </div>
        {showAll && (
          <ol className="go-preview go-preview-tall">
            {full.map(({ it, head }, i) => [
              head && <li key={`h${i}`} className="head">{head}</li>,
              <li key={it.id}>
                <span className="go-pos">{i + 1}</span>
                <Mono>{it.gd || it.code}</Mono>
                <span className="go-desc">{firstLine(it.description)}</span>
                <span className="grp-sub">{supName(supOf[it.supplier_id])}</span>
              </li>,
            ])}
          </ol>
        )}
      </div>
      {editingGroup && (
        <GroupEditor group={editingGroup} layout={layout} items={groupItems(editingGroup.name)} suppliers={suppliers || []}
          supOf={supOf} saving={saving === "edit"} onClose={() => setEditing(null)} onSave={saveGroup} />
      )}
    </Card>
  );
}
