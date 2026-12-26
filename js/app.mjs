// Home Inventory: the page. All data and rules live on the server; this file draws and sends.
import { html, draw, fresh, nothing, repeat, sty } from "/shared/js/view.mjs";
import { ask } from "/shared/js/dialog.mjs";
import { toast, initFeedback } from "/shared/js/feedback.mjs";
import { startLoad } from "/shared/js/loader.mjs";
import { emptyState, errorBanner } from "/shared/js/data-states.mjs";
import { qrMatrix, qrPath } from "/shared/js/qr.mjs";
import { holds } from "./holds.mjs";
import { roomView } from "./room3d.mjs";
import { createPlanPage } from "./plan-page.mjs";
import { call, profile, photoUrl, getProfiles, makeProfile, uploadPhoto } from "./api.mjs";
import { t as tl, locale } from "./i18n.mjs";

/** @param {string} s @returns {any} */
const $ = (s) => document.querySelector(s);
const KIND = { room: "⌂", furniture: "▦", container: "▢" };
const KIND_NAME = { room: tl("kindRoom"), furniture: tl("kindFurniture"), container: tl("kindContainer") };

/** @type {{ tab: string, nodes: any[], itemsTotal: number, sel: string | null, detail: any, picked: Set<string>, edit: any, q: string, results: any[] | null, misplaced: any[] | null, suggest: any[], labelFor: string | null, error: any, room: string | null, rot: number }} */
const S = { tab: "places", nodes: [], itemsTotal: 0, sel: null, detail: null, picked: new Set(), edit: null, q: "", results: null, misplaced: null, suggest: [], labelFor: null, error: null, room: null, rot: -35 };
const by = () => new Map(S.nodes.map((n) => [n.id, n]));
const status = (t) => { const el = $("#status"); if (el) el.textContent = t; };
const timers = /** @type {Record<string, any>} */ ({});
const later = (key, ms, fn) => { clearTimeout(timers[key]); timers[key] = setTimeout(fn, ms); };
const fail = (e, what) => { toast(`${what}: ${e.message}`, { tone: "bad" }); status(tl("failed", { what })); };

/** The tree in reading order: [{ node, depth }]. */
function flat() {
  const kids = new Map();
  for (const n of S.nodes) (kids.get(n.parent) ?? kids.set(n.parent, []).get(n.parent)).push(n);
  const order = { room: 0, furniture: 1, container: 2 }, out = [];
  const walk = (parent, depth) => { for (const n of (kids.get(parent) ?? []).sort((a, b) => order[a.kind] - order[b.kind] || a.name.localeCompare(b.name))) { out.push({ node: n, depth }); walk(n.id, depth + 1); } };
  walk(null, 0);
  return out;
}
const pathText = (id) => { const m = by(), out = []; for (let n = m.get(id), g = 0; n && g < 50; n = m.get(n.parent), g++) out.unshift(n.name); return out.join(" › "); };

async function loadTree() { const t = await call("GET", "tree"); S.nodes = t.nodes; S.itemsTotal = t.items; }
// Only the newest selection and search are shown: a slow answer for an earlier one is dropped.
let loading = 0, searching = 0;
async function loadDetail() {
  const turn = ++loading;
  S.detail = null;
  if (!S.sel || !by().has(S.sel)) { S.sel = null; return; }
  const detail = await call("GET", `nodes/${S.sel}`);
  if (turn === loading) S.detail = detail;
}
async function loadMore() {
  const d = S.detail;
  try {
    const next = (await call("GET", `nodes/${d.node.id}?cursor=${encodeURIComponent(d.contents.next_cursor)}`)).contents;
    if (S.detail !== d) return;
    d.contents = { ...next, items: [...d.contents.items, ...next.items] };
  } catch (e) { fail(e, tl("loadMore")); }
  render();
}
async function refresh({ sorter = false } = {}) {
  try { await loadTree(); await loadDetail(); if (sorter || S.tab === "sorter") S.misplaced = (await call("GET", "misplaced")).misplaced; S.error = null; }
  catch (e) { S.error = e; }
  render();
}
async function select(id, tab = "places") {
  S.sel = id; S.tab = tab; S.edit = null; S.picked = new Set(); S.labelFor = null;
  history.replaceState(null, "", boxUrl(id));
  try { await loadDetail(); } catch (e) { S.error = e; }
  render();
  document.getElementById("detail")?.scrollIntoView({ block: "nearest" });
}
const boxUrl = (id) => { const u = new URL(location.href); u.searchParams.set("box", id); return u.pathname + u.search; };
/** The address a QR label points at: this page with ?box=<id> (and the profile). */
const labelAddress = (id) => { const u = new URL(location.origin + location.pathname); u.searchParams.set("box", id); u.searchParams.set("profile", profile); return u.href; };

// ---- search --------------------------------------------------------------------------------------
function onSearch(e) {
  S.q = e.target.value;
  const turn = ++searching;
  later("search", 200, async () => {
    if (!S.q.trim()) { S.results = null; return render(); }
    let results = [];
    try { results = (await call("GET", `search?q=${encodeURIComponent(S.q)}`)).results; } catch (err) { if (turn === searching) fail(err, tl("failSearch")); }
    if (turn !== searching) return;
    S.results = results;
    render();
  });
}

// ---- forms ---------------------------------------------------------------------------------------
/** @param {(node: any) => boolean} [filter] @param {string} [pick] */
const placeOptions = (filter = (_node) => true, pick = "") => flat().filter(({ node }) => filter(node)).map(({ node, depth }) =>
  html`<option value=${node.id} ?selected=${node.id === pick}>${"\u00a0\u00a0".repeat(depth)}${KIND[node.kind]} ${node.name}</option>`);

function newNode(parent) {
  const p = parent ? by().get(parent) : null;
  S.edit = { type: "node", mode: "new", draft: { name: "", kind: !p ? "room" : p.kind === "container" ? "container" : "container", parent: p?.id ?? "", location: "", tags: "", purpose: "", note: "", photo: null } };
  S.tab = "places"; render();
}
function editNode(n) {
  S.edit = { type: "node", mode: "edit", id: n.id, draft: { name: n.name, kind: n.kind, parent: n.parent ?? "", location: n.location, tags: n.tags.join(", "), purpose: n.purpose.join(", "), note: n.note || "", photo: n.photo } };
  S.tab = "places"; render();
}
function newItem(node) { S.edit = { type: "item", mode: "new", draft: { name: "", qty: 1, node: node ?? S.sel ?? "", tags: "", note: "", photo: null } }; S.suggest = []; S.tab = "places"; render(); }
function editItem(it) { S.edit = { type: "item", mode: "edit", id: it.id, draft: { name: it.name, qty: it.qty, node: it.node, tags: it.tags.join(", "), note: it.note || "", photo: it.photo } }; S.suggest = []; S.tab = "places"; render(); }

let saving = false;
async function save() {
  if (saving) return;
  saving = true;
  const { type, mode, id, draft } = S.edit, d = { ...draft };
  status(tl("saving"));
  try {
    if (type === "node") {
      d.parent = d.parent || null;
      const r = mode === "new" ? await call("POST", "nodes", d) : await call("PUT", `nodes/${id}`, d);
      S.sel = r.node.id; toast(mode === "new" ? tl("added", { name: r.node.name }) : tl("saved"), { tone: "good" });
    } else {
      d.qty = Number(d.qty);
      const r = mode === "new" ? await call("POST", "items", d) : await call("PUT", `items/${id}`, d);
      toast(mode === "new" ? tl("addedTo", { name: r.item.name, path: r.path.map((p) => p.name).join(" › ") }) : tl("saved"), { tone: "good" });
      S.sel = r.item.node;
    }
    S.edit = null; await refresh(); status(tl("saved") + " " + new Date().toLocaleTimeString(locale()));
  } catch (e) { fail(e, tl("failSave")); }
  finally { saving = false; render(); }
}
async function pickPhoto(e) {
  const file = e.target.files?.[0]; if (!file) return;
  status(tl("pictureChecking"));
  try { S.edit.draft.photo = await uploadPhoto(file, (t) => status(tl("picture") + " " + t)); status(tl("pictureReadySaveToKeep")); }
  catch (err) { fail(err, tl("failPicture")); }
  render();
}
function onDraft(field) { return (e) => { S.edit.draft[field] = e.target.value; if (S.edit.type === "item" && (field === "name" || field === "tags") && S.edit.mode === "new") later("suggest", 250, suggestNow); }; }
async function suggestNow() {
  const d = S.edit?.draft; if (!d?.name.trim()) { S.suggest = []; return render(); }
  try { S.suggest = (await call("GET", `suggest?name=${encodeURIComponent(d.name)}&tags=${encodeURIComponent(d.tags)}`)).suggestions; } catch { S.suggest = []; }
  render();
}

function formView() {
  const e = S.edit, d = e.draft, isNode = e.type === "node";
  const field = (label, f, extra = "") => html`<label class="field ${extra}"><span class="field__label">${label}</span><input class="input" .value=${d[f]} @input=${onDraft(f)} maxlength="120"></label>`;
  return html`<form class="ui-card ui-card--pad" @submit=${(ev) => { ev.preventDefault(); save(); }} aria-label=${tl(isNode ? "formPlace" : "formThing")}>
    <h2>${tl(e.mode === "new" ? (isNode ? "addPlace" : "addThing") : isNode ? "changePlace" : "changeThing")}</h2>
    <div class="form">
      <label class="field"><span class="field__label">${tl("name")}</span><input class="input" required maxlength="80" .value=${d.name} @input=${onDraft("name")} autofocus></label>
      ${isNode ? html`
        <label class="field"><span class="field__label">${tl("whatIsIt")}</span><select class="select" @change=${(ev) => { d.kind = ev.target.value; if (d.kind === "room") d.parent = ""; render(); }}>
          ${Object.entries(KIND_NAME).map(([k, n]) => html`<option value=${k} ?selected=${d.kind === k}>${n}${k === "container" ? ` (${tl("shelfDrawerBox")})` : ""}</option>`)}</select></label>
        ${d.kind === "room" ? nothing : html`<label class="field"><span class="field__label">${tl("whereIsIt")}</span><select class="select" required @change=${onDraft("parent")}>
          <option value="">${tl("choose")}</option>${placeOptions((n) => n.id !== e.id && (d.kind !== "furniture" || n.kind !== "container"), d.parent)}</select></label>`}
        ${field(tl("positionHint"), "location")}
        ${field(tl("tagsComma"), "tags")}
        ${field(tl("purposeHint"), "purpose")}`
      : html`
        <label class="field"><span class="field__label">${tl("count")}</span><input class="input" type="number" min="1" max="9999" step="1" .value=${String(d.qty)} @input=${onDraft("qty")}></label>
        <label class="field"><span class="field__label">${tl("whereIsIt")}</span><select class="select" required @change=${onDraft("node")}><option value="">${tl("choose")}</option>${placeOptions(() => true, d.node)}</select></label>
        ${field(tl("tagsComma"), "tags")}`}
      <label class="field wide"><span class="field__label">${tl("note")}</span><textarea class="input" rows="2" maxlength="500" .value=${d.note} @input=${onDraft("note")}></textarea></label>
      <div class="field wide"><span class="field__label">${tl("photoPngJpegOrWebp")}</span>
        <div class="cluster">${d.photo ? html`<img class="photo photo--sm" alt="${tl("photo")}" width="48" height="36" src=${photoUrl(d.photo)}>` : nothing}
          <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="${tl("chooseAPhoto")}" @change=${pickPhoto}>
          ${d.photo ? html`<button class="btn btn--ghost btn--sm" type="button" @click=${() => { d.photo = null; render(); }}>${tl("removePhoto")}</button>` : nothing}</div></div>
    </div>
    ${!isNode && e.mode === "new" && d.name.trim() ? html`<div class="suggest" aria-live="polite"><b>${tl("chestSorter")}</b>
      ${S.suggest.length ? S.suggest.map((s) => html`<button class="btn btn--sm" type="button" title=${s.why.join("; ")} @click=${() => { d.node = s.id; render(); }}>${tl("putIn")} ${s.path.map((p) => p.name).join(" › ")}</button>`) : html`<span class="muted small">${tl("noContainerFitsYetGive")}</span>`}</div>` : nothing}
    <div class="cluster cluster--end"><button class="btn btn--primary" type="submit">${tl("save")}</button><button class="btn btn--ghost" type="button" @click=${() => { S.edit = null; render(); }}>${tl("cancel")}</button></div>
  </form>`;
}

// ---- actions -------------------------------------------------------------------------------------
async function remove(kind, id, name, extra = "") {
  const ok = await ask({ title: tl("deleteName", { name }), text: extra || tl("cannotBeUndone"), ok: tl("delete"), tone: "danger" });
  if (!ok) return;
  try {
    const r = kind === "node" ? await call("DELETE", `nodes/${id}?cascade=1`) : await call("DELETE", `items/${id}`);
    toast(kind === "node" ? tl("deletedPlaces", { name, places: r.removedPlaces, things: r.removedThings }) : tl("deleted", { name }), { tone: "good" });
    if (kind === "node") S.sel = by().get(id)?.parent ?? null;
    await refresh();
  } catch (e) { fail(e, tl("failDelete")); }
}
async function moveTo(items, nodes, to, label) {
  status(tl("moving"));
  try { const r = await call("POST", "move", { items, nodes, to }); toast(tl("movedTo", { label, path: r.path.map((p) => p.name).join(" › ") }), { tone: "good" }); S.picked = new Set(); await refresh(); status(tl("moved")); }
  catch (e) { fail(e, tl("failMove")); }
}
const togglePick = (id) => { S.picked.has(id) ? S.picked.delete(id) : S.picked.add(id); render(); };

const planPage = createPlanPage({ nodes: () => S.nodes, openPlace: (id) => select(id), reload: loadTree, status });

// ---- views ---------------------------------------------------------------------------------------
const thumb = (photo, label) => (photo ? html`<img class="photo photo--sm" loading="lazy" decoding="async" width="48" height="36" alt=${label} src=${photoUrl(photo)}>` : html`<span class="photo-empty" aria-hidden="true">${tl("noPhoto")}</span>`);

function treeView() {
  const rows = flat();
  return html`<nav class="ui-card ui-card--pad" aria-label="${tl("roomsAndPlaces")}"><div class="cluster"><h2 class="grow">${tl("places")}</h2><button class="btn btn--sm" type="button" @click=${() => newNode(null)}>${tl("room")}</button></div>
    ${rows.length ? html`<ul class="tree">${repeat(rows, (r) => r.node.id, ({ node, depth }) => html`<li><button type="button" class="tree__row" aria-current=${node.id === S.sel ? "true" : "false"} ${sty(`--depth:${depth}`)} @click=${() => select(node.id)}>
      <span class="kind" aria-hidden="true">${KIND[node.kind]}</span><span class="tree__name">${node.name}</span><span class="tree__count" title="${tl("thingsInsideIncludingNestedPlaces")}">${node.total}</span></button></li>`)}</ul>`
      : emptyState({ kind: "none", what: tl("rooms2"), hint: tl("addARoomToBegin") })}</nav>`;
}

function detailView() {
  const d = S.detail;
  if (!d) return html`<section class="ui-card ui-card--pad" id="detail">${emptyState({ kind: "none", what: tl("selection"), hint: tl("pickARoomFurnitureOr") })}</section>`;
  const n = d.node, c = d.contents;
  const targets = placeOptions((x) => x.id !== n.id);
  return html`<section class="ui-card ui-card--pad" id="detail" aria-label=${n.name}>
    <ol class="crumbs">${d.path.map((p, i) => html`<li>${i === d.path.length - 1 ? html`<b>${p.name}</b>` : html`<button type="button" @click=${() => select(p.id)}>${p.name}</button>`}</li>`)}</ol>
    <div class="head">${n.photo ? html`<img class="photo photo--lg" alt=${n.name} width="192" height="144" src=${photoUrl(n.photo)}>` : nothing}
      <div class="grow"><h2>${KIND[n.kind]} ${n.name} <span class="badge badge--muted">${KIND_NAME[n.kind]}</span></h2>
        ${n.location ? html`<p class="small">${tl("position")} ${n.location}</p>` : nothing}
        <div class="chips">${n.purpose.map((t) => html`<span class="chip chip--pill chip--accent" title="${tl("whatItIsFor")}">${tl("for")} ${t}</span>`)}${n.tags.map((t) => html`<span class="chip chip--pill chip--tag">${t}</span>`)}</div>
        ${n.note ? html`<p class="small muted">${n.note}</p>` : nothing}
        <div class="cluster cluster--end"><button class="btn btn--sm" type="button" @click=${() => newItem(n.id)}>${tl("thing")}</button>
          ${n.kind !== "container" ? html`<button class="btn btn--sm" type="button" @click=${() => newNode(n.id)}>+ ${n.kind === "room" ? tl("furnitureOrBox") : tl("boxOrShelf")} ${tl("here")}</button>` : html`<button class="btn btn--sm" type="button" @click=${() => newNode(n.id)}>${tl("boxInside")}</button>`}
          <button class="btn btn--sm btn--ghost" type="button" @click=${() => editNode(n)}>${tl("edit")}</button>
          <button class="btn btn--sm btn--ghost" type="button" @click=${() => { S.labelFor = n.id; render(); }}>${tl("labelWithQr")}</button>
          <button class="btn btn--sm btn--danger" type="button" @click=${() => remove("node", n.id, n.name, d.children.length || c.total ? tl("itHolds", holds(S.nodes, n.id)) : "")}>${tl("delete")}</button></div></div></div>
    ${d.children.length ? html`<h3>${tl("inside")}</h3><div class="sub">${d.children.map((k) => html`<button class="sub__card" type="button" @click=${() => select(k.id)}>${thumb(k.photo, k.name)}<span>${KIND[k.kind]} ${k.name}</span><span class="badge badge--sm">${k.total}</span></button>`)}</div>` : nothing}
    <h3>${tl("whatIsIn")} ${n.name} ${c.total ? html`<span class="muted small">(${c.total})</span>` : nothing}</h3>
    ${c.items.length ? html`
      <div class="cluster no-print"><span class="small muted">${S.picked.size ? tl("nSelected", { n: S.picked.size }) : tl("tickToMove")}</span>
        <select class="select" id="move-to" aria-label="${tl("moveTheTickedThingsTo")}" ?disabled=${!S.picked.size}><option value="">${tl("moveTo")}</option>${targets}</select>
        <button class="btn btn--sm" type="button" ?disabled=${!S.picked.size} @click=${() => { const to = $("#move-to").value; if (!to) return toast(tl("chooseWhereToMoveThem"), { tone: "warn" }); moveTo([...S.picked], [], to, tl("nThings", { n: S.picked.size })); }}>${tl("move")}</button></div>
      <ul class="items">${repeat(c.items, (i) => i.id, (i) => html`<li class="item"><input type="checkbox" aria-label=${tl("selectName", { name: i.name })} .checked=${S.picked.has(i.id)} @change=${() => togglePick(i.id)}>${thumb(i.photo, i.name)}
        <div class="item__main"><div class="item__name">${i.name}${i.qty > 1 ? html` <span class="badge badge--sm">× ${i.qty}</span>` : nothing}</div><div class="chips">${i.tags.map((t) => html`<span class="chip chip--pill chip--tag">${t}</span>`)}</div>${i.note ? html`<div class="small muted">${i.note}</div>` : nothing}</div>
        <div class="item__actions"><button class="btn btn--sm btn--ghost" type="button" @click=${() => editItem(i)}>${tl("edit")}</button><button class="btn btn--sm btn--danger" type="button" aria-label=${tl("deleteNameLabel", { name: i.name })} @click=${() => remove("item", i.id, i.name)}>✕</button></div></li>`)}</ul>
      ${c.next_cursor ? html`<p class="small muted">${tl("showingTheFirst")} ${c.items.length} of ${c.total} ${tl("thingsHere")} <button class="btn btn--sm" type="button" @click=${loadMore}>${tl("loadMore")}</button></p>` : nothing}`
      : emptyState({ kind: "none", what: tl("thingsHere2"), hint: tl("pressThingToAddWhat") })}
  </section>`;
}

function resultsView() {
  if (S.results === null) return nothing;
  return html`<section class="ui-card ui-card--pad" aria-label="${tl("searchResults")}"><h2>${tl("whereIs")}${S.q}”?</h2>
    ${S.results.length ? html`<ul class="results">${S.results.map((r) => html`<li class="result">${thumb(r.photo, r.name)}<div><b>${r.name}</b>${r.qty > 1 ? html` <span class="badge badge--sm">× ${r.qty}</span>` : nothing} <span class="badge badge--sm badge--muted">${r.type === "item" ? tl("thingWord") : KIND_NAME[r.type]}</span><div class="path">${r.path.map((p) => p.name).join(" › ")}</div></div>
      <button class="btn btn--sm" type="button" @click=${() => { S.results = null; S.q = ""; const i = $("#q"); if (i) i.value = ""; select(r.node); }}>${tl("open")} ${r.type === "item" ? tl("openPlace") : tl("openIt")}</button></li>`)}</ul>`
      : emptyState({ kind: "filtered", what: tl("thingsOrPlaces") })}</section>`;
}

function sorterView() {
  const m = S.misplaced;
  return html`<section class="ui-card ui-card--pad" aria-label="${tl("chestSorter2")}"><h2>${tl("chestSorter2")}</h2>
    <p class="small muted">${tl("tellABoxWhatIt")}</p>
    <div class="cluster cluster--end no-print"><button class="btn btn--sm" type="button" @click=${() => refresh({ sorter: true })}>${tl("checkAgain")}</button></div>
    ${m === null ? html`<p class="muted">${tl("checking")}</p>` : m.length ? html`<ul class="results">${m.map((x) => html`<li class="result"><span class="kind" aria-hidden="true">⇄</span>
      <div><b>${x.name}</b><div class="path">${tl("nowIn")} ${x.from.map((p) => p.name).join(" › ")}</div><div class="path">${tl("fitsBetterIn")} <b>${x.to.path.map((p) => p.name).join(" › ")}</b> (${x.why.join("; ")})</div></div>
      <button class="btn btn--sm" type="button" @click=${() => moveTo([x.item], [], x.to.id, x.name)}>${tl("moveItThere")}</button></li>`)}</ul>`
      : emptyState({ kind: "none", what: tl("misplacedThings"), hint: tl("everythingWithAClearFit") })}</section>`;
}

const qrCache = new Map();
/** The QR matrix of an address, worked out once. */
function qrOf(address) {
  let m = qrCache.get(address);
  if (!m) qrCache.set(address, (m = qrMatrix(address)));
  return m;
}
function labelCard(n) {
  let m; try { m = qrOf(labelAddress(n.id)); } catch (e) { return html`<div class="label"><p>${tl("cannotMakeAQrCode")} ${e.message}</p></div>`; }
  const dim = m.size + 4;
  return html`<div class="label"><svg viewBox=${`-2 -2 ${dim} ${dim}`} role="img" aria-label=${tl("qrFor", { name: n.name })} shape-rendering="crispEdges"><rect x="-2" y="-2" width=${dim} height=${dim} fill="#fff"></rect><path d=${qrPath(m)} fill="#000"></path></svg>
    <div><div class="label__name">${n.name}</div><div class="label__path">${pathText(n.id)}</div>${n.purpose.length ? html`<div class="label__path">${tl("for")} ${n.purpose.join(", ")}</div>` : nothing}<div class="label__id">${tl("scanToOpen")} ${n.id}</div></div></div>`;
}
function labelsView() {
  const list = flat().filter(({ node }) => node.kind !== "room").map((r) => r.node);
  return html`<section class="ui-card ui-card--pad" aria-label="${tl("labels")}"><div class="cluster no-print"><h2 class="grow">${tl("labelsWithQrCodes")}</h2><button class="btn btn--primary btn--sm" type="button" @click=${() => print()}>${tl("print")} ${list.length} ${tl("labels2")}</button></div>
    <p class="small muted no-print">${tl("eachQrCodeOpensThis")}</p>
    ${list.length ? html`<div class="label-sheet">${list.map(labelCard)}</div>` : emptyState({ kind: "none", what: tl("boxes"), hint: tl("addFurnitureOrBoxesFirst") })}</section>`;
}

function roomsView() {
  const first = S.nodes.filter((n) => n.kind === "room").sort((a, b) => b.total - a.total)[0];
  return html`<section class="ui-card ui-card--pad" aria-label="${tl("n3dRoomView")}"><h2>${tl("n3dRoomView")}</h2>${roomView({
    nodes: S.nodes, roomId: S.room ?? first?.id ?? null, rot: S.rot, selected: S.sel,
    onRoom: (id) => { S.room = id; render(); }, onRot: (d) => { S.rot = Math.round(d); render(); }, onPick: (id) => select(id, "3d"),
  })}</section>`;
}

function render() {
  const app = $("#app");
  const printing = S.tab === "labels" || !!S.labelFor;
  const labelNode = S.labelFor ? S.nodes.find((n) => n.id === S.labelFor) : null;
  const tabs = [["places", tl("tabPlaces")], ["sorter", tl("tabSorter")], ["labels", tl("tabLabels")], ["3d", tl("tab3d")], ["plan", tl("tabPlan")]];
  draw(html`
    <section class="ui-card ui-card--pad no-print"><div class="cluster"><label class="field grow"><span class="field__label">${tl("whereIsMy")}</span><input id="q" class="input" type="search" placeholder="${tl("typeAThingOrA")}" .value=${S.q} @input=${onSearch} autocomplete="off"></label>
      <div class="tabs-bar" role="group" aria-label="${tl("views")}">${tabs.map(([k, n]) => html`<button class="btn btn--sm" type="button" aria-pressed=${S.tab === k ? "true" : "false"} @click=${async () => { S.tab = k; if (k === "plan") planPage.show(); if (k === "sorter" && !S.misplaced) await refresh({ sorter: true }); else render(); }}>${n}</button>`)}</div></div>
      <p class="small muted">${S.nodes.length} ${tl("places2")} ${S.itemsTotal} ${tl("things")}${profile !== "main" ? ` · ${tl("profileName", { name: profile })}` : ""}</p></section>
    ${profile === "jane-doe" ? html`<section class="ui-card ui-card--pad no-print"><div class="cluster"><p class="grow">${tl("exampleProfile")}</p><button class="btn btn--primary btn--sm" type="button" @click=${() => goProfile("main")}>${tl("startMyOwn")}</button></div></section>` : nothing}
    ${S.error ? errorBanner({ message: tl("couldNotLoad"), error: S.error, onRetry: () => refresh() }) : nothing}
    <div class=${printing ? "no-print" : ""}>${resultsView()}</div>
    ${labelNode ? html`<section class="ui-card ui-card--pad" aria-label="${tl("label")}"><div class="cluster no-print"><h2 class="grow">${tl("labelFor")} ${labelNode.name}</h2><button class="btn btn--primary btn--sm" type="button" @click=${() => print()}>${tl("print")}</button><button class="btn btn--ghost btn--sm" type="button" @click=${() => { S.labelFor = null; render(); }}>${tl("close")}</button></div>${labelCard(labelNode)}</section>` : nothing}
    ${S.tab === "places" ? html`<div class="layout ${labelNode ? "no-print" : ""}">${treeView()}<div class="stack-lg">${S.edit ? formView() : detailView()}</div></div>` : nothing}
    ${S.tab === "sorter" ? sorterView() : nothing}
    ${S.tab === "labels" ? labelsView() : nothing}
    ${S.tab === "plan" ? planPage.el : nothing}
    ${S.tab === "3d" ? roomsView() : nothing}${S.tab === "3d" && S.detail ? html`<div class="stack-lg">${detailView()}</div>` : nothing}`, app);
}

// ---- start ---------------------------------------------------------------------------------------
const goProfile = (name) => { const u = new URL(location.href); u.searchParams.delete("box"); u.searchParams.set("profile", name); location.href = u.href; };
async function drawProfiles() {
  const pick = /** @type {HTMLSelectElement} */ ($("#profile-pick"));
  try { const names = await getProfiles(); fresh(html`${names.map((n) => html`<option value=${n} ?selected=${n === profile}>${n}</option>`)}`, pick); } catch { /* the picker stays empty */ }
  pick.addEventListener("change", () => goProfile(pick.value));
  $("#profile-new").addEventListener("click", async () => {
    const name = await ask({ title: tl("newProfile"), text: tl("aProfileHasItsOwn"), input: { label: tl("name2"), value: "", placeholder: tl("exampleFlat") } });
    if (!name) return;
    try { goProfile(await makeProfile(String(name))); } catch (e) { fail(e, tl("failProfile")); }
  });
}

async function start() {
  initFeedback();
  const load = startLoad({ label: tl("loadingHomeInventory") });
  try {
    load.step("Reading the profiles", 0, 3); await drawProfiles();
    load.step("Reading rooms and places", 1, 3); await loadTree();
    load.step("Opening the place", 2, 3);
    const want = new URLSearchParams(location.search).get("box");
    if (want && by().has(want)) S.sel = want; else { if (want) toast(tl("thatLabelPointsAtA"), { tone: "warn" }); S.sel = S.nodes.find((n) => n.kind === "room")?.id ?? null; }
    await loadDetail(); load.done();
  } catch (e) { S.error = e; load.fail(e); }
  render();
}
start();
