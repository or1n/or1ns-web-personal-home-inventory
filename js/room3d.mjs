// The 3D room view: a room drawn as blocks with CSS 3D transforms (no libraries, no canvas). Click a block to open its place page.
// Turn with the buttons, the arrow keys or by dragging; the blocks are also real buttons, so the keyboard and screen readers work.
import { html, sty, nothing } from "/shared/js/view.mjs";
import { layoutRoom } from "./layout3d.mjs";

const FACES = ["top", "front", "back", "left", "right"];

/** @param {{ nodes: any[], roomId: string | null, rot: number, selected: string | null, onRoom: (id: string) => void, onRot: (deg: number) => void, onPick: (id: string) => void }} p */
export function roomView(p) {
  const rooms = p.nodes.filter((n) => n.kind === "room").sort((a, b) => a.name.localeCompare(b.name));
  const room = rooms.find((r) => r.id === p.roomId) ?? rooms[0];
  if (!room) return html`<p class="small muted">Add a room first, then it shows here in 3D.</p>`;
  const lay = layoutRoom(p.nodes, room.id);
  const key = (e) => { if (e.key === "ArrowLeft") { e.preventDefault(); p.onRot(p.rot - 15); } else if (e.key === "ArrowRight") { e.preventDefault(); p.onRot(p.rot + 15); } };
  const drag = (e) => {
    if (e.target.closest("button.cube")) return;
    const start = e.clientX, from = p.rot, el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const move = (m) => p.onRot(from + (m.clientX - start) * 0.4);
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up);
  };
  return html`<div class="row row--center no-print" role="group" aria-label="Rooms">
      ${rooms.map((r) => html`<button class="btn btn--sm" type="button" aria-pressed=${r.id === room.id ? "true" : "false"} @click=${() => p.onRoom(r.id)}>⌂ ${r.name} <span class="muted">${r.total}</span></button>`)}
      <span class="grow"></span>
      <button class="btn btn--sm" type="button" aria-label="Turn left" @click=${() => p.onRot(p.rot - 30)}>⟲ Turn</button>
      <button class="btn btn--sm" type="button" aria-label="Turn right" @click=${() => p.onRot(p.rot + 30)}>Turn ⟳</button>
      <button class="btn btn--ghost btn--sm" type="button" @click=${() => p.onRot(-35)}>Reset</button></div>
    <div class="scene" tabindex="0" role="group" aria-label="3D view of ${room.name}. Arrow keys turn the room." @keydown=${key} @pointerdown=${drag}>
      <div class="floor" ${sty(`--w:${lay.w};--d:${lay.d};--rot:${p.rot}deg`)}>
        ${lay.blocks.map((b) => html`<button type="button" class="cube cube--${b.kind} ${b.id === p.selected ? "is-picked" : ""}" ${sty(`--x:${b.x};--y:${b.y};--z:${b.z};--bw:${b.w};--bd:${b.d};--bh:${b.h}`)}
          aria-label="${b.name}, ${b.total} things" title="${b.name} · ${b.total} things" @click=${() => p.onPick(b.id)}>${FACES.map((f) => html`<i class="face face--${f}">${f === "top" && b.w >= 2 ? html`<span class="face__name">${b.name}</span>` : nothing}</i>`)}</button>`)}
      </div></div>
    <p class="small muted">${lay.blocks.length} blocks in ${room.name}. Drag or use ← → to turn the room; click a block to open its place page.</p>`;
}
