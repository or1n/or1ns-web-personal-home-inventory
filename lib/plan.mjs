// The floor plan of the home: the imported drawing, its settings, door states and furniture boxes. Rules only, no files and no HTTP.
// Stored in the profile's data as data.plan = { geometry: { bounds, walls, windows, doors, rooms, fixtures }, settings, furniture }.
// The drawing is untrusted: the shared reader caps it, and only room names, areas and shapes are kept (no title block or other text).
// A room or a furniture box can be linked to a place of the inventory tree (`node`), so things are kept in it the usual way.
import { decodeDxf, parseDxf, DXF_LIMITS } from "../../../shared/js/dxf.mjs";
import { planFromDxf } from "../../../shared/js/floorplan-build.mjs";
import { HEIGHTS, DOOR_STATES } from "../../../shared/js/floorplan-3d.mjs";
import { newId, LIMITS } from "./model.mjs";

export const PLAN_BODY_LIMIT = Math.ceil(DXF_LIMITS.bytes * 4 / 3) + 1024;
export const PLAN_LIMITS = { furniture: 200, rooms: 100, size: [50, 8000], area: [0.1, 10000] };
export const SETTING_RANGES = { wall: [2000, 5000], door: [1500, 5000], sill: [0, 3000], head: [500, 5000] };

const str = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);
/** A number inside the range, else null. @param {unknown} v @param {number[]} range */
const num = (v, [lo, hi]) => { const n = typeof v === "number" || (typeof v === "string" && v.trim()) ? Number(v) : NaN; return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** What the page gets. */
export function viewPlan(data) {
  const p = data.plan;
  return p ? { plan: p.geometry, settings: p.settings, furniture: p.furniture } : { plan: null, settings: { ...HEIGHTS }, furniture: [] };
}

/** Reads a drawing into data.plan. Settings, furniture, room notes and door states of an earlier import are kept. */
export function importDrawing(data, bytes) {
  let geometry;
  try { geometry = planFromDxf(parseDxf(decodeDxf(bytes)).entities); }
  catch (e) { return { error: e.message || "The drawing could not be read" }; }
  if (!geometry.rooms.length) return { error: "No rooms found: the drawing needs a closed outline with a name inside for every room" };
  if (geometry.rooms.length > PLAN_LIMITS.rooms) return { error: "Too many rooms" };
  delete geometry.codes;
  const old = data.plan;
  geometry.rooms = geometry.rooms.map((r) => {
    const before = old?.geometry.rooms.find((o) => sameName(o.name, r.name));
    return { ...r, name: str(r.name, LIMITS.name), confirmed: before?.confirmed ?? true, area: before && !before.confirmed ? before.area : r.area, node: before?.node ?? null };
  });
  geometry.doors = geometry.doors.map((d) => {
    const before = old?.geometry.doors.find((o) => Math.hypot(o.hinge[0] - d.hinge[0], o.hinge[1] - d.hinge[1]) < 50);
    return { ...d, state: before?.state ?? "open" };
  });
  const roomId = (id) => { const name = old?.geometry.rooms.find((r) => r.id === id)?.name; return (name && geometry.rooms.find((r) => sameName(r.name, name))?.id) || null; };
  data.plan = { geometry, settings: { ...HEIGHTS, ...old?.settings }, furniture: (old?.furniture ?? []).map((f) => ({ ...f, room: roomId(f.room) })) };
  return { rooms: geometry.rooms.length, doors: geometry.doors.length, windows: geometry.windows.length };
}

const NO_PLAN = { error: "Import a floor plan first", status: 404 };
const missing = { error: "Not found", status: 404 };

export function setSettings(data, input) {
  if (!data.plan) return NO_PLAN;
  const next = { ...data.plan.settings };
  for (const [key, range] of Object.entries(SETTING_RANGES)) {
    if (input?.[key] === undefined) continue;
    const n = num(input[key], range);
    if (n === null) return { error: `${key} must be from ${range[0]} to ${range[1]} mm` };
    next[key] = Math.round(n);
  }
  if (next.door > next.wall || next.head > next.wall) return { error: "Doors and windows cannot be higher than the walls" };
  if (next.sill >= next.head) return { error: "The window sill must be below the window head" };
  data.plan.settings = next;
  return { settings: next };
}

export function setRoom(data, id, input) {
  if (!data.plan) return NO_PLAN;
  const room = data.plan.geometry.rooms.find((r) => r.id === id);
  if (!room) return missing;
  const next = {};
  if (input?.area !== undefined) {
    const a = num(input.area, PLAN_LIMITS.area);
    if (a === null) return { error: "The area must be a number of square metres" };
    next.area = Math.round(a * 10) / 10;
  }
  if (input?.confirmed !== undefined) {
    if (typeof input.confirmed !== "boolean") return { error: "confirmed must be true or false" };
    next.confirmed = input.confirmed;
  }
  Object.assign(room, next);
  return { room };
}

export function setDoor(data, id, state) {
  if (!data.plan) return NO_PLAN;
  const door = data.plan.geometry.doors.find((d) => d.id === id);
  if (!door) return missing;
  if (!DOOR_STATES.includes(state)) return { error: "A door is open, closed or removed" };
  door.state = state;
  return { door };
}

function cleanPiece(input, plan) {
  const name = str(input?.name, LIMITS.name);
  if (!name) return { error: "Give the furniture a name" };
  const room = input.room ? String(input.room) : null;
  if (room && !plan.geometry.rooms.some((r) => r.id === room)) return { error: "That room does not exist" };
  const [x0, y0, x1, y1] = plan.geometry.bounds;
  const x = num(input.x, [x0 - 2000, x1 + 2000]), y = num(input.y, [y0 - 2000, y1 + 2000]);
  if (x === null || y === null) return { error: "The position is outside the home" };
  const size = {};
  for (const key of ["width", "depth", "height"]) {
    const n = num(input[key], PLAN_LIMITS.size);
    if (n === null) return { error: `${key} must be from ${PLAN_LIMITS.size[0]} to ${PLAN_LIMITS.size[1]} mm` };
    size[key] = Math.round(n);
  }
  const rotation = num(input.rotation ?? 0, [-360, 360]);
  if (rotation === null) return { error: "The rotation must be from -360 to 360 degrees" };
  return { value: { name, room, x: Math.round(x), y: Math.round(y), ...size, rotation: Math.round(rotation) } };
}

export function addPiece(data, input) {
  if (!data.plan) return NO_PLAN;
  if (data.plan.furniture.length >= PLAN_LIMITS.furniture) return { error: `At most ${PLAN_LIMITS.furniture} pieces of furniture` };
  const r = cleanPiece(input, data.plan);
  if (r.error) return r;
  const piece = { id: newId(), ...r.value, node: null };
  data.plan.furniture.push(piece);
  return { piece };
}

export function changePiece(data, id, input) {
  if (!data.plan) return NO_PLAN;
  const piece = data.plan.furniture.find((f) => f.id === id);
  if (!piece) return missing;
  const r = cleanPiece({ ...piece, ...input }, data.plan);
  if (r.error) return r;
  Object.assign(piece, r.value);
  return { piece };
}

/** The box goes; its place in the inventory (and the things in it) stays. */
export function removePiece(data, id) {
  if (!data.plan) return NO_PLAN;
  const i = data.plan.furniture.findIndex((f) => f.id === id);
  if (i < 0) return missing;
  data.plan.furniture.splice(i, 1);
  return { ok: true };
}

/** The inventory place of a room or a furniture box, made (or found by name) when there is none yet. */
export function placeFor(data, type, id) {
  if (!data.plan) return NO_PLAN;
  const has = (node) => !!node && data.nodes.some((n) => n.id === node);
  const make = (name, kind, parent) => {
    const found = data.nodes.find((n) => n.kind === kind && n.parent === parent && sameName(n.name, name));
    if (found) return found.id;
    if (data.nodes.length >= LIMITS.nodes) return null;
    const node = { id: newId(), name, kind, parent, location: "", tags: [], purpose: [], photo: null, note: "" };
    data.nodes.push(node);
    return node.id;
  };
  const roomPlace = (room) => (has(room.node) ? room.node : (room.node = make(room.name, "room", null)));
  const full = { error: `At most ${LIMITS.nodes} places` };
  if (type === "room") {
    const room = data.plan.geometry.rooms.find((r) => r.id === id);
    if (!room) return missing;
    return roomPlace(room) ? { node: room.node } : full;
  }
  const piece = data.plan.furniture.find((f) => f.id === id);
  if (!piece) return missing;
  if (has(piece.node)) return { node: piece.node };
  const room = data.plan.geometry.rooms.find((r) => r.id === piece.room);
  if (!room) return { error: "Give the furniture a room first" };
  const parent = roomPlace(room);
  piece.node = parent && make(piece.name, "furniture", parent);
  return piece.node ? { node: piece.node } : full;
}
