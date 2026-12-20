// Home Inventory: the page. All data and rules live on the server; this file draws and sends.
import { html, draw, fresh, nothing, repeat, sty } from "/shared/js/view.mjs";
import { ask } from "/shared/js/dialog.mjs";
import { toast, initFeedback } from "/shared/js/feedback.mjs";
import { startLoad } from "/shared/js/loader.mjs";
import { emptyState, errorBanner } from "/shared/js/data-states.mjs";
import { qrMatrix, qrPath } from "/shared/js/qr.mjs";
import { call, profile, photoUrl, getProfiles, makeProfile, uploadPhoto } from "./api.mjs";

/** @param {string} s @returns {any} */
const $ = (s) => document.querySelector(s);
const KIND = { room: "⌂", furniture: "▦", container: "▢" };
const KIND_NAME = { room: "Room", furniture: "Furniture", container: "Container" };
const LABEL = { room: "room", furniture: "furniture", container: "box" };

/** @type {{ tab: string, nodes: any[], itemsTotal: number, sel: string | null, detail: any, picked: Set<string>, edit: any, q: string, results: any[] | null, misplaced: any[] | null, suggest: any[], labelFor: string | null, error: any }} */
const S = { tab: "places", nodes: [], itemsTotal: 0, sel: null, detail: null, picked: new Set(), edit: null, q: "", results: null, misplaced: null, suggest: [], labelFor: null, error: null };
const by = () => new Map(S.nodes.map((n) => [n.id, n]));
const status = (t) => { const el = $("#status"); if (el) el.textContent = t; };
const timers = /** @type {Record<string, any>} */ ({});
const later = (key, ms, fn) => { clearTimeout(timers[key]); timers[key] = setTimeout(fn, ms); };
const fail = (e, what) => { toast(`${what}: ${e.message}`, { tone: "bad" }); status(`${what} failed`); };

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
async function loadDetail() {
  S.detail = null;
  if (!S.sel || !by().has(S.sel)) { S.sel = null; return; }
  S.detail = await call("GET", `nodes/${S.sel}`);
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
const labelAddress = (id) => { const u = new URL(location.origin + location.pathname); u.searchParams.set("box", id); if (profile !== "main") u.searchParams.set("profile", profile); return u.href; };

// ---- search --------------------------------------------------------------------------------------
function onSearch(e) {
  S.q = e.target.value;
  later("search", 200, async () => {
    if (!S.q.trim()) { S.results = null; return render(); }
    try { S.results = (await call("GET", `search?q=${encodeURIComponent(S.q)}`)).results; } catch (err) { S.results = []; fail(err, "Search"); }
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
  render();
}
function newItem(node) { S.edit = { type: "item", mode: "new", draft: { name: "", qty: 1, node: node ?? S.sel ?? "", tags: "", note: "", photo: null } }; S.suggest = []; S.tab = "places"; render(); }
function editItem(it) { S.edit = { type: "item", mode: "edit", id: it.id, draft: { name: it.name, qty: it.qty, node: it.node, tags: it.tags.join(", "), note: it.note || "", photo: it.photo } }; S.suggest = []; render(); }

async function save() {
  const { type, mode, id, draft } = S.edit, d = { ...draft };
  status("Saving…");
  try {
    if (type === "node") {
      d.parent = d.parent || null;
      const r = mode === "new" ? await call("POST", "nodes", d) : await call("PUT", `nodes/${id}`, d);
      S.sel = r.node.id; toast(mode === "new" ? `Added ${r.node.name}` : "Saved", { tone: "good" });
    } else {
      d.qty = Number(d.qty);
      const r = mode === "new" ? await call("POST", "items", d) : await call("PUT", `items/${id}`, d);
      toast(mode === "new" ? `Added ${r.item.name} to ${r.path.map((p) => p.name).join(" › ")}` : "Saved", { tone: "good" });
      S.sel = r.item.node;
    }
    S.edit = null; await refresh(); status("Saved " + new Date().toLocaleTimeString());
  } catch (e) { fail(e, "Not saved"); }
}
async function pickPhoto(e) {
  const file = e.target.files?.[0]; if (!file) return;
  status("Picture: checking…");
  try { S.edit.draft.photo = await uploadPhoto(file, (t) => status("Picture: " + t)); status("Picture ready: save to keep it"); }
  catch (err) { fail(err, "Picture"); }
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
  return html`<form class="tile" @submit=${(ev) => { ev.preventDefault(); save(); }} aria-label=${isNode ? "Place form" : "Thing form"}>
    <h2>${e.mode === "new" ? "Add" : "Change"} ${isNode ? "a place" : "a thing"}</h2>
    <div class="form">
      <label class="field"><span class="field__label">Name</span><input class="input" required maxlength="80" .value=${d.name} @input=${onDraft("name")} autofocus></label>
      ${isNode ? html`
        <label class="field"><span class="field__label">What is it</span><select class="select" @change=${(ev) => { d.kind = ev.target.value; if (d.kind === "room") d.parent = ""; render(); }}>
          ${Object.entries(KIND_NAME).map(([k, n]) => html`<option value=${k} ?selected=${d.kind === k}>${n}${k === "container" ? " (shelf, drawer, box)" : ""}</option>`)}</select></label>
        ${d.kind === "room" ? nothing : html`<label class="field"><span class="field__label">Where is it</span><select class="select" required @change=${onDraft("parent")}>
          <option value="">Choose…</option>${placeOptions((n) => n.id !== e.id && (d.kind !== "furniture" || n.kind !== "container"), d.parent)}</select></label>`}
        ${field("Position (for example top shelf, left)", "location")}
        ${field("Tags (comma separated)", "tags")}
        ${field("What it is for (cables, tools, documents…)", "purpose")}`
      : html`
        <label class="field"><span class="field__label">Count</span><input class="input" type="number" min="1" max="9999" step="1" .value=${String(d.qty)} @input=${onDraft("qty")}></label>
        <label class="field"><span class="field__label">Where is it</span><select class="select" required @change=${onDraft("node")}><option value="">Choose…</option>${placeOptions(() => true, d.node)}</select></label>
        ${field("Tags (comma separated)", "tags")}`}
      <label class="field wide"><span class="field__label">Note</span><textarea class="input" rows="2" maxlength="500" .value=${d.note} @input=${onDraft("note")}></textarea></label>
      <div class="field wide"><span class="field__label">Photo (PNG, JPEG or WebP, up to 2 MB; larger ones are made smaller)</span>
        <div class="row row--center">${d.photo ? html`<img class="photo photo--sm" alt="Photo" width="48" height="36" src=${photoUrl(d.photo)}>` : nothing}
          <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Choose a photo" @change=${pickPhoto}>
          ${d.photo ? html`<button class="btn btn--ghost btn--sm" type="button" @click=${() => { d.photo = null; render(); }}>Remove photo</button>` : nothing}</div></div>
    </div>
    ${!isNode && e.mode === "new" && d.name.trim() ? html`<div class="suggest" aria-live="polite"><b>Chest sorter:</b>
      ${S.suggest.length ? S.suggest.map((s) => html`<button class="btn btn--sm" type="button" title=${s.why.join("; ")} @click=${() => { d.node = s.id; render(); }}>Put in ${s.path.map((p) => p.name).join(" › ")}</button>`) : html`<span class="muted small">no container fits yet; give a box a purpose to teach it</span>`}</div>` : nothing}
    <div class="row"><button class="btn btn--primary" type="submit">Save</button><button class="btn btn--ghost" type="button" @click=${() => { S.edit = null; render(); }}>Cancel</button></div>
  </form>`;
}

// ---- actions -------------------------------------------------------------------------------------
async function remove(kind, id, name, extra = "") {
  const ok = await ask({ title: `Delete ${name}?`, text: extra || "This cannot be undone.", ok: "Delete", tone: "danger" });
  if (!ok) return;
  try {
    const r = kind === "node" ? await call("DELETE", `nodes/${id}?cascade=1`) : await call("DELETE", `items/${id}`);
    toast(kind === "node" ? `Deleted ${name} (${r.removedPlaces} places, ${r.removedThings} things)` : `Deleted ${name}`, { tone: "good" });
    if (kind === "node") S.sel = by().get(id)?.parent ?? null;
    await refresh();
  } catch (e) { fail(e, "Delete"); }
}
async function moveTo(items, nodes, to, label) {
  status("Moving…");
  try { const r = await call("POST", "move", { items, nodes, to }); toast(`Moved ${label} to ${r.path.map((p) => p.name).join(" › ")}`, { tone: "good" }); S.picked = new Set(); await refresh(); status("Moved"); }
  catch (e) { fail(e, "Move"); }
}
const togglePick = (id) => { S.picked.has(id) ? S.picked.delete(id) : S.picked.add(id); render(); };

// ---- views ---------------------------------------------------------------------------------------
const thumb = (photo, label) => (photo ? html`<img class="photo photo--sm" loading="lazy" decoding="async" width="48" height="36" alt=${label} src=${photoUrl(photo)}>` : html`<span class="photo-empty" aria-hidden="true">no photo</span>`);

function treeView() {
  const rows = flat();
  return html`<nav class="tile" aria-label="Rooms and places"><div class="row row--center"><h2 class="grow">Places</h2><button class="btn btn--sm" type="button" @click=${() => newNode(null)}>+ Room</button></div>
    ${rows.length ? html`<ul class="tree">${repeat(rows, (r) => r.node.id, ({ node, depth }) => html`<li><button type="button" class="tree__row" aria-current=${node.id === S.sel ? "true" : "false"} ${sty(`--depth:${depth}`)} @click=${() => select(node.id)}>
      <span class="kind" aria-hidden="true">${KIND[node.kind]}</span><span class="tree__name">${node.name}</span><span class="tree__count" title="Things inside, including nested places">${node.total}</span></button></li>`)}</ul>`
      : emptyState({ kind: "none", what: "rooms", hint: "Add a room to begin (for example Living room), then furniture and boxes in it." })}</nav>`;
}

function detailView() {
  const d = S.detail;
  if (!d) return html`<section class="tile" id="detail">${emptyState({ kind: "none", what: "selection", hint: "Pick a room, furniture or box on the left, or search for a thing above." })}</section>`;
  const n = d.node, c = d.contents;
  const targets = placeOptions((x) => x.id !== n.id);
  return html`<section class="tile" id="detail" aria-label=${n.name}>
    <ol class="crumbs">${d.path.map((p, i) => html`<li>${i === d.path.length - 1 ? html`<b>${p.name}</b>` : html`<button type="button" @click=${() => select(p.id)}>${p.name}</button>`}</li>`)}</ol>
    <div class="head">${n.photo ? html`<img class="photo photo--lg" alt=${n.name} width="192" height="144" src=${photoUrl(n.photo)}>` : nothing}
      <div class="grow"><h2>${KIND[n.kind]} ${n.name} <span class="badge badge--muted">${KIND_NAME[n.kind]}</span></h2>
        ${n.location ? html`<p class="small">Position: ${n.location}</p>` : nothing}
        <div class="chips">${n.purpose.map((t) => html`<span class="chip chip--purpose" title="What it is for">for ${t}</span>`)}${n.tags.map((t) => html`<span class="chip">${t}</span>`)}</div>
        ${n.note ? html`<p class="small muted">${n.note}</p>` : nothing}
        <div class="row"><button class="btn btn--sm" type="button" @click=${() => newItem(n.id)}>+ Thing</button>
          ${n.kind !== "container" ? html`<button class="btn btn--sm" type="button" @click=${() => newNode(n.id)}>+ ${n.kind === "room" ? "Furniture or box" : "Box or shelf"} here</button>` : html`<button class="btn btn--sm" type="button" @click=${() => newNode(n.id)}>+ Box inside</button>`}
          <button class="btn btn--sm btn--ghost" type="button" @click=${() => editNode(n)}>Edit</button>
          <button class="btn btn--sm btn--ghost" type="button" @click=${() => { S.labelFor = n.id; render(); }}>Label with QR</button>
          <button class="btn btn--sm btn--danger" type="button" @click=${() => remove("node", n.id, n.name, d.children.length || c.total ? `It holds ${d.children.length} places and ${c.total} things directly; everything inside is deleted too.` : "")}>Delete</button></div></div></div>
    ${d.children.length ? html`<h3>Inside</h3><div class="sub">${d.children.map((k) => html`<button class="sub__card" type="button" @click=${() => select(k.id)}>${thumb(k.photo, k.name)}<span>${KIND[k.kind]} ${k.name}</span><span class="badge badge--sm">${k.total}</span></button>`)}</div>` : nothing}
    <h3>What is in ${n.name} ${c.total ? html`<span class="muted small">(${c.total})</span>` : nothing}</h3>
    ${c.items.length ? html`
      <div class="row row--center no-print"><span class="small muted">${S.picked.size ? `${S.picked.size} selected` : "Tick things to move them together"}</span>
        <select class="select" id="move-to" aria-label="Move the ticked things to" ?disabled=${!S.picked.size}><option value="">Move to…</option>${targets}</select>
        <button class="btn btn--sm" type="button" ?disabled=${!S.picked.size} @click=${() => { const to = $("#move-to").value; if (!to) return toast("Choose where to move them", { tone: "warn" }); moveTo([...S.picked], [], to, `${S.picked.size} things`); }}>Move</button></div>
      <ul class="items">${repeat(c.items, (i) => i.id, (i) => html`<li class="item"><input type="checkbox" aria-label=${`Select ${i.name}`} .checked=${S.picked.has(i.id)} @change=${() => togglePick(i.id)}>${thumb(i.photo, i.name)}
        <div class="item__main"><div class="item__name">${i.name}${i.qty > 1 ? html` <span class="badge badge--sm">× ${i.qty}</span>` : nothing}</div><div class="chips">${i.tags.map((t) => html`<span class="chip">${t}</span>`)}</div>${i.note ? html`<div class="small muted">${i.note}</div>` : nothing}</div>
        <div class="item__actions"><button class="btn btn--sm btn--ghost" type="button" @click=${() => editItem(i)}>Edit</button><button class="btn btn--sm btn--danger" type="button" aria-label=${`Delete ${i.name}`} @click=${() => remove("item", i.id, i.name)}>✕</button></div></li>`)}</ul>
      ${c.next_cursor ? html`<p class="small muted">Showing the first ${c.items.length} of ${c.total} things here.</p>` : nothing}`
      : emptyState({ kind: "none", what: "things here", hint: "Press + Thing to add what is stored in it." })}
  </section>`;
}

function resultsView() {
  if (S.results === null) return nothing;
  return html`<section class="tile" aria-label="Search results"><h2>Where is “${S.q}”?</h2>
    ${S.results.length ? html`<ul class="results">${S.results.map((r) => html`<li class="result">${thumb(r.photo, r.name)}<div><b>${r.name}</b>${r.qty > 1 ? html` <span class="badge badge--sm">× ${r.qty}</span>` : nothing} <span class="badge badge--sm badge--muted">${r.type === "item" ? "thing" : KIND_NAME[r.type]}</span><div class="path">${r.path.map((p) => p.name).join(" › ")}</div></div>
      <button class="btn btn--sm" type="button" @click=${() => { S.results = null; S.q = ""; const i = $("#q"); if (i) i.value = ""; select(r.node); }}>Open ${r.type === "item" ? "its place" : "it"}</button></li>`)}</ul>`
      : emptyState({ kind: "filtered", what: "things or places" })}</section>`;
}

function sorterView() {
  const m = S.misplaced;
  return html`<section class="tile" aria-label="Chest sorter"><h2>Chest sorter</h2>
    <p class="small muted">Tell a box what it is for (Edit, “What it is for”: cables, tools, documents…). The sorter then suggests where new things go, and lists things that sit in a box that does not fit while another box clearly does. Rules only, no guessing from photos.</p>
    <div class="row no-print"><button class="btn btn--sm" type="button" @click=${() => refresh({ sorter: true })}>Check again</button></div>
    ${m === null ? html`<p class="muted">Checking…</p>` : m.length ? html`<ul class="results">${m.map((x) => html`<li class="result"><span class="kind" aria-hidden="true">⇄</span>
      <div><b>${x.name}</b><div class="path">now in ${x.from.map((p) => p.name).join(" › ")}</div><div class="path">fits better in <b>${x.to.path.map((p) => p.name).join(" › ")}</b> (${x.why.join("; ")})</div></div>
      <button class="btn btn--sm" type="button" @click=${() => moveTo([x.item], [], x.to.id, x.name)}>Move it there</button></li>`)}</ul>`
      : emptyState({ kind: "none", what: "misplaced things", hint: "Everything with a clear fit is where it belongs." })}</section>`;
}

function labelCard(n) {
  let m; try { m = qrMatrix(labelAddress(n.id)); } catch (e) { return html`<div class="label"><p>Cannot make a QR code: ${e.message}</p></div>`; }
  const dim = m.size + 4;
  return html`<div class="label"><svg viewBox=${`-2 -2 ${dim} ${dim}`} role="img" aria-label=${`QR code for ${n.name}`} shape-rendering="crispEdges"><rect x="-2" y="-2" width=${dim} height=${dim} fill="#fff"></rect><path d=${qrPath(m)} fill="#000"></path></svg>
    <div><div class="label__name">${n.name}</div><div class="label__path">${pathText(n.id)}</div>${n.purpose.length ? html`<div class="label__path">for ${n.purpose.join(", ")}</div>` : nothing}<div class="label__id">Scan to open · ${n.id}</div></div></div>`;
}
function labelsView() {
  const list = flat().filter(({ node }) => node.kind !== "room").map((r) => r.node);
  return html`<section class="tile" aria-label="Labels"><div class="row row--center no-print"><h2 class="grow">Labels with QR codes</h2><button class="btn btn--primary btn--sm" type="button" @click=${() => print()}>Print ${list.length} labels</button></div>
    <p class="small muted no-print">Each QR code opens this page on that box (the address of this computer, so it works on your home network). Cut out and stick on the box.</p>
    ${list.length ? html`<div class="label-sheet">${list.map(labelCard)}</div>` : emptyState({ kind: "none", what: "boxes", hint: "Add furniture or boxes first." })}</section>`;
}

function futureView() {
  const rooms = S.nodes.filter((n) => n.kind === "room");
  return html`<section class="tile soon" aria-label="3D room view (planned)"><h2>3D room view <span class="badge badge--warn soon__badge">planned, not built yet</span></h2>
    <p class="small muted">Later: a 3D model of each room with boxes you can click, opening the same place page as the tree. Nothing here works yet; the places and things you enter now are what it will show. The grid below is only a preview of the rooms it will start from.</p>
    <div class="room3d" aria-hidden="true">${rooms.map((r) => html`<div class="room3d__cell">⌂ ${r.name}<div class="small">${r.total} things</div></div>`)}</div></section>`;
}

function render() {
  const app = $("#app");
  const printing = S.tab === "labels" || !!S.labelFor;
  const labelNode = S.labelFor ? S.nodes.find((n) => n.id === S.labelFor) : null;
  const tabs = [["places", "Places"], ["sorter", "Chest sorter"], ["labels", "Labels"], ["3d", "3D view (planned)"]];
  draw(html`
    <section class="tile no-print"><div class="row row--center"><label class="field grow"><span class="field__label">Where is my…?</span><input id="q" class="input" type="search" placeholder="Type a thing or a place: charger, tool box, passport…" .value=${S.q} @input=${onSearch} autocomplete="off"></label>
      <div class="tabs-bar" role="group" aria-label="Views">${tabs.map(([k, n]) => html`<button class="btn btn--sm" type="button" aria-pressed=${S.tab === k ? "true" : "false"} @click=${async () => { S.tab = k; if (k === "sorter" && !S.misplaced) await refresh({ sorter: true }); else render(); }}>${n}</button>`)}</div></div>
      <p class="small muted">${S.nodes.length} places · ${S.itemsTotal} things${profile !== "main" ? ` · profile ${profile}` : ""}</p></section>
    ${S.error ? errorBanner({ message: "Could not load", error: S.error, onRetry: () => refresh() }) : nothing}
    <div class=${printing ? "no-print" : ""}>${resultsView()}</div>
    ${labelNode ? html`<section class="tile" aria-label="Label"><div class="row row--center no-print"><h2 class="grow">Label for ${labelNode.name}</h2><button class="btn btn--primary btn--sm" type="button" @click=${() => print()}>Print</button><button class="btn btn--ghost btn--sm" type="button" @click=${() => { S.labelFor = null; render(); }}>Close</button></div>${labelCard(labelNode)}</section>` : nothing}
    ${S.tab === "places" ? html`<div class="layout ${labelNode ? "no-print" : ""}">${treeView()}<div class="stack-lg">${S.edit ? formView() : detailView()}</div></div>` : nothing}
    ${S.tab === "sorter" ? sorterView() : nothing}
    ${S.tab === "labels" ? labelsView() : nothing}
    ${S.tab === "3d" ? futureView() : nothing}`, app);
}

// ---- start ---------------------------------------------------------------------------------------
async function drawProfiles() {
  const pick = /** @type {HTMLSelectElement} */ ($("#profile-pick"));
  const go = (name) => { const u = new URL(location.href); u.searchParams.delete("box"); if (name === "main") u.searchParams.delete("profile"); else u.searchParams.set("profile", name); location.href = u.href; };
  try { const names = await getProfiles(); fresh(html`${names.map((n) => html`<option value=${n} ?selected=${n === profile}>${n}</option>`)}`, pick); } catch { /* the picker stays empty */ }
  pick.addEventListener("change", () => go(pick.value));
  $("#profile-new").addEventListener("click", async () => {
    const name = await ask({ title: "New profile", text: "A profile has its own rooms and things.", input: { label: "Name", value: "", placeholder: "for example my-flat" } });
    if (!name) return;
    try { go(await makeProfile(String(name))); } catch (e) { fail(e, "Profile"); }
  });
}

async function start() {
  initFeedback();
  const load = startLoad({ label: "Loading Home Inventory" });
  try {
    load.step("Reading the profiles", 0, 3); await drawProfiles();
    load.step("Reading rooms and places", 1, 3); await loadTree();
    load.step("Opening the place", 2, 3);
    const want = new URLSearchParams(location.search).get("box");
    if (want && by().has(want)) S.sel = want; else { if (want) toast("That label points at a place that no longer exists", { tone: "warn" }); S.sel = S.nodes.find((n) => n.kind === "room")?.id ?? null; }
    await loadDetail(); load.done();
  } catch (e) { S.error = e; load.fail(e); }
  render();
}
start();
