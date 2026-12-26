// The floor plan tab: the shared viewer (2D and 3D) next to the rooms, doors, heights and furniture boxes. The server holds
// all data and checks every change; this file draws and sends.
import { html, draw, nothing } from "/shared/js/view.mjs";
import { ask } from "/shared/js/dialog.mjs";
import { toast } from "/shared/js/feedback.mjs";
import { emptyState, errorBanner } from "/shared/js/data-states.mjs";
import { createFloorPlanViewer } from "/shared/js/floorplan-view.mjs";
import { call } from "./api.mjs";
import { t as tl, locale } from "./i18n.mjs";

const MAX_BYTES = 2 * 1024 * 1024;

/** @param {{ nodes: () => any[], openPlace: (id: string) => void, reload: () => Promise<void>, status: (t: string) => void }} app */
export function createPlanPage(app) {
  const host = document.createElement("div");
  /** @type {{ data: any, room: string | null, piece: string | null, form: any, error: any, busy: boolean }} */
  const P = { data: null, room: null, piece: null, form: null, error: null, busy: false };
  const num = (v) => new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 }).format(v);
  const roomText = (r) => [r.name, `${num(r.area)} m²${r.confirmed ? "" : " ?"}`];
  const viewer = createFloorPlanViewer({
    labels: { flat: tl("view2d"), solid: tl("view3d"), zoomIn: tl("zoomIn"), zoomOut: tl("zoomOut"), top: tl("topView"), reset: tl("resetView"), fixtures: tl("fittings"), low: tl("lowWalls"), view: tl("floorPlan") },
    roomText,
    onRoom: (id) => { P.room = id; P.piece = null; P.form = null; render(); },
    onFurniture: (id) => editPiece(P.data.furniture.find((f) => f.id === id)),
  });

  async function load() {
    try { P.data = await call("GET", "plan"); P.error = null; }
    catch (e) { P.error = e; }
    render();
  }
  /** One change on the server, then the plan again. */
  async function send(method, path, body, done) {
    if (P.busy) return null;
    P.busy = true; app.status(tl("saving"));
    try {
      const r = await call(method, path, body);
      P.data = await call("GET", "plan");
      app.status(tl("saved") + " " + new Date().toLocaleTimeString(locale()));
      if (done) toast(done, { tone: "good" });
      return r;
    } catch (e) { toast(`${tl("failSave")}: ${e.message}`, { tone: "bad" }); app.status(tl("failed", { what: tl("failSave") })); return null; }
    finally { P.busy = false; render(); }
  }

  async function importFile(e) {
    const input = e.target, file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (file.size > MAX_BYTES) return toast(tl("drawingTooBig"), { tone: "bad" });
    if (P.data?.plan && !(await ask({ title: tl("replacePlan"), text: tl("replacePlanText"), ok: tl("importDrawing") }))) return;
    app.status(tl("readingDrawing"));
    const bytes = new Uint8Array(await file.arrayBuffer());
    let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    P.room = null; P.piece = null; P.form = null;
    const r = await send("POST", "plan/import", { data: btoa(bin) });
    if (r) toast(tl("planImported", { rooms: r.rooms, doors: r.doors }), { tone: "good" });
  }

  const roomName = (id) => P.data.plan.rooms.find((r) => r.id === id)?.name ?? null;
  function doorName(d) {
    const [a, b] = d.between.map(roomName);
    if (a && a === b) return tl("cupboardIn", { room: a });
    return `${a ?? tl("outside")} – ${b ?? tl("outside")}`;
  }

  function newPiece() {
    const room = P.data.plan.rooms.find((r) => r.id === P.room) ?? P.data.plan.rooms[0];
    const xs = room.poly.map((p) => p[0]), ys = room.poly.map((p) => p[1]);
    P.piece = null;
    P.form = { name: "", room: room.id, x: Math.round((Math.min(...xs) + Math.max(...xs)) / 2), y: Math.round((Math.min(...ys) + Math.max(...ys)) / 2), width: 800, depth: 400, height: 1800, rotation: 0 };
    render();
  }
  function editPiece(f) {
    if (!f) return;
    P.piece = f.id; P.room = f.room; P.form = { ...f, room: f.room ?? "" };
    render();
  }
  async function savePiece() {
    const { id, node, ...body } = P.form;
    const r = await send(id ? "PUT" : "POST", id ? `plan/furniture/${id}` : "plan/furniture", { ...body, room: body.room || null }, tl("saved"));
    if (r) { P.piece = r.piece.id; P.form = null; render(); }
  }
  async function deletePiece(f) {
    if (!(await ask({ title: tl("deleteName", { name: f.name }), text: tl("furnitureDeleteText"), ok: tl("delete"), tone: "danger" }))) return;
    P.piece = null; P.form = null;
    await send("DELETE", `plan/furniture/${f.id}`, undefined, tl("deleted", { name: f.name }));
  }
  async function openPlace(type, id) {
    const r = await send("POST", "plan/place", { type, id });
    if (!r) return;
    await app.reload();
    app.openPlace(r.node);
  }
  const things = (node) => app.nodes().find((n) => n.id === node)?.total ?? 0;

  const importControl = () => html`<label class="field"><span class="field__label">${tl("importDxf")}</span><input type="file" accept=".dxf" @change=${importFile} ?disabled=${P.busy}></label>`;

  function roomsPanel() {
    const rooms = P.data.plan.rooms, room = rooms.find((r) => r.id === P.room);
    return html`<section class="ui-card ui-card--pad" aria-label=${tl("rooms")}><h2>${tl("rooms")}</h2>
      <div class="ui-stack">${rooms.map((r) => html`<button type="button" class="btn btn--sm plan-pick" aria-pressed=${r.id === P.room ? "true" : "false"} @click=${() => { P.room = r.id === P.room ? null : r.id; P.piece = null; P.form = null; render(); }}>
        <span class="grow">${r.name}</span><span>${num(r.area)} m²</span>${r.confirmed ? nothing : html`<span class="badge badge--sm badge--warn">${tl("notMeasured")}</span>`}</button>`)}</div>
      ${room ? html`<div class="plan-detail"><h3>${room.name}</h3>
        <label class="field"><span class="field__label">${tl("areaM2")}</span><input class="input" type="number" min="0.1" step="0.1" .value=${String(room.area)} @change=${(e) => send("PUT", `plan/rooms/${room.id}`, { area: e.target.value }, tl("saved"))}></label>
        <label class="check"><input type="checkbox" .checked=${room.confirmed} @change=${(e) => send("PUT", `plan/rooms/${room.id}`, { confirmed: e.target.checked }, tl("saved"))}> ${tl("measured")}</label>
        <div class="cluster"><button class="btn btn--sm" type="button" @click=${() => openPlace("room", room.id)}>${tl("thingsInRoom", { n: things(room.node) })}</button></div></div>` : nothing}</section>`;
  }

  function doorsPanel() {
    return html`<section class="ui-card ui-card--pad" aria-label=${tl("doors")}><h2>${tl("doors")}</h2>
      ${P.data.plan.doors.map((d) => html`<label class="field"><span class="field__label">${doorName(d)}</span><select class="select" @change=${(e) => send("PUT", `plan/doors/${d.id}`, { state: e.target.value }, tl("saved"))}>
        ${[["open", tl("doorOpen")], ["closed", tl("doorClosed")], ["removed", tl("doorRemoved")]].map(([k, n]) => html`<option value=${k} .selected=${d.state === k}>${n}</option>`)}</select></label>`)}</section>`;
  }

  function heightsPanel() {
    const s = P.data.settings;
    return html`<section class="ui-card ui-card--pad" aria-label=${tl("heights")}><h2>${tl("heights")}</h2>
      <form class="plan-fields" @submit=${(e) => { e.preventDefault(); send("PUT", "plan/settings", Object.fromEntries(new FormData(e.target)), tl("saved")); }}>
        ${[["wall", tl("wallHeight")], ["door", tl("doorHeight")], ["sill", tl("sillHeight")], ["head", tl("headHeight")]].map(([k, n]) => html`<label class="field"><span class="field__label">${n}</span><input class="input" type="number" name=${k} step="1" min="0" max="5000" required .value=${String(s[k])}></label>`)}
        <button class="btn btn--sm btn--primary" type="submit">${tl("save")}</button></form></section>`;
  }

  function furniturePanel() {
    const f = P.form;
    const field = (label, key, step = 1) => html`<label class="field"><span class="field__label">${label}</span><input class="input" type="number" step=${step} required .value=${String(f[key])} @input=${(e) => { f[key] = e.target.value; }}></label>`;
    return html`<section class="ui-card ui-card--pad" aria-label=${tl("furniture")}><div class="cluster"><h2 class="grow">${tl("furniture")}</h2><button class="btn btn--sm" type="button" @click=${newPiece}>${tl("addFurniture")}</button></div>
      ${P.data.furniture.length ? html`<div class="ui-stack">${P.data.furniture.map((x) => html`<button type="button" class="btn btn--sm plan-pick" aria-pressed=${x.id === P.piece ? "true" : "false"} @click=${() => editPiece(x)}><span class="grow">${x.name}</span><span class="muted">${roomName(x.room) ?? ""}</span></button>`)}</div>`
        : html`<p class="small muted">${tl("noFurnitureYet")}</p>`}
      ${f ? html`<form class="plan-fields" @submit=${(e) => { e.preventDefault(); savePiece(); }}>
        <label class="field plan-wide"><span class="field__label">${tl("name")}</span><input class="input" required maxlength="80" .value=${f.name} @input=${(e) => { f.name = e.target.value; }}></label>
        <label class="field plan-wide"><span class="field__label">${tl("kindRoom")}</span><select class="select" @change=${(e) => { f.room = e.target.value; }}>${P.data.plan.rooms.map((r) => html`<option value=${r.id} .selected=${r.id === f.room}>${r.name}</option>`)}</select></label>
        ${field(tl("posX"), "x")}${field(tl("posY"), "y")}${field(tl("widthMm"), "width")}${field(tl("depthMm"), "depth")}${field(tl("heightMm"), "height")}${field(tl("rotationDeg"), "rotation")}
        <div class="cluster plan-wide"><button class="btn btn--sm btn--primary" type="submit">${tl("save")}</button>
          <button class="btn btn--sm btn--ghost" type="button" @click=${() => { P.form = null; P.piece = null; render(); }}>${tl("cancel")}</button>
          ${f.id ? html`<button class="btn btn--sm" type="button" @click=${() => openPlace("furniture", f.id)}>${tl("thingsInRoom", { n: things(f.node) })}</button>
            <button class="btn btn--sm btn--danger" type="button" @click=${() => deletePiece(f)}>${tl("delete")}</button>` : nothing}</div></form>` : nothing}</section>`;
  }

  function render() {
    const d = P.data;
    if (d?.plan) viewer.update({ plan: d.plan, heights: d.settings, furniture: d.furniture, room: P.room, piece: P.piece });
    draw(html`${P.error ? errorBanner({ message: tl("couldNotLoad"), error: P.error, onRetry: load }) : nothing}
      ${!d ? html`<p class="muted">${tl("checking")}</p>`
        : !d.plan ? html`<section class="ui-card ui-card--pad"><h2>${tl("floorPlan")}</h2>${emptyState({ kind: "none", what: tl("floorPlanWord"), hint: tl("importHint") })}${importControl()}</section>`
        : html`<div class="plan-layout">
          <section class="ui-card ui-card--pad" aria-label=${tl("floorPlan")}><h2>${tl("floorPlan")}</h2>${viewer.el}<p class="small muted">${tl("planHelp")}</p>${importControl()}</section>
          <div class="plan-side">${roomsPanel()}${furniturePanel()}${doorsPanel()}${heightsPanel()}</div></div>`}`, host);
  }

  return { el: host, show: load };
}
