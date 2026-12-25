// Home Inventory: the maths and rules, with no files and no HTTP, so every rule has a test.
// Data: { nodes: [{ id, parent, kind, name, location, tags, purpose, photo, note }], items: [{ id, node, name, qty, tags, photo, note }] }
//   kind "room" (no parent) > "furniture" (in a room or furniture) > "container" (anywhere: shelf, drawer, box; may hold containers and items).
import { randomBytes } from "node:crypto";

export const SCHEMA = 1;
export const KINDS = ["room", "furniture", "container"];
export const LIMITS = { nodes: 2000, items: 20000, name: 80, location: 120, note: 500, tag: 30, tags: 12, qty: 9999 };
export const PHOTO_RE = /^[0-9a-f]{16}\.(png|jpg|webp)$/;
export const ID_RE = /^[0-9a-f]{12}$/;

export const newId = () => randomBytes(6).toString("hex");
export const emptyData = () => ({ nodes: [], items: [] });
const str = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);

/** Lower-case unique tags, each cut short. @param {unknown} v @returns {string[]} */
export function cleanTags(v) {
  const list = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
  return [...new Set(list.map((t) => str(t, LIMITS.tag).toLowerCase()).filter(Boolean))].slice(0, LIMITS.tags);
}

/** Checks a node the page sent; returns { value } or { error }. `data` is used for the parent rules. */
export function cleanNode(input, data, { self = null } = {}) {
  const i = input && typeof input === "object" ? input : {};
  const name = str(i.name, LIMITS.name);
  if (!name) return { error: "Give it a name" };
  if (!KINDS.includes(i.kind)) return { error: "kind must be room, furniture or container" };
  let parent = i.parent == null || i.parent === "" ? null : String(i.parent);
  if (parent !== null) {
    if (!ID_RE.test(parent)) return { error: "bad parent" };
    const p = data.nodes.find((n) => n.id === parent);
    if (!p) return { error: "The place you chose does not exist" };
    if (i.kind === "room") return { error: "A room has no parent" };
    if (i.kind === "furniture" && p.kind === "container") return { error: "Furniture goes in a room or in other furniture" };
    if (self && (parent === self || inside(data, parent, self))) return { error: "A place cannot go inside itself" };
  } else if (i.kind !== "room") return { error: "Choose where it is (a room, furniture or container)" };
  const photo = i.photo ? String(i.photo) : null;
  if (photo && !PHOTO_RE.test(photo)) return { error: "bad photo" };
  return { value: { name, kind: i.kind, parent, location: str(i.location, LIMITS.location), tags: cleanTags(i.tags), purpose: cleanTags(i.purpose), photo, note: str(i.note, LIMITS.note) } };
}

export function cleanItem(input, data) {
  const i = input && typeof input === "object" ? input : {};
  const name = str(i.name, LIMITS.name);
  if (!name) return { error: "Give the thing a name" };
  const node = String(i.node ?? "");
  if (!ID_RE.test(node) || !data.nodes.some((n) => n.id === node)) return { error: "Choose where it is" };
  const qty = Number(i.qty ?? 1);
  if (!Number.isInteger(qty) || qty < 1 || qty > LIMITS.qty) return { error: `Count must be a whole number from 1 to ${LIMITS.qty}` };
  const photo = i.photo ? String(i.photo) : null;
  if (photo && !PHOTO_RE.test(photo)) return { error: "bad photo" };
  return { value: { name, node, qty, tags: cleanTags(i.tags), photo, note: str(i.note, LIMITS.note) } };
}

/** Is `id` somewhere below `ancestor`? */
export function inside(data, id, ancestor) {
  const by = new Map(data.nodes.map((n) => [n.id, n]));
  for (let n = by.get(id), guard = 0; n && guard < 100; n = by.get(n.parent), guard++) if (n.parent === ancestor) return true;
  return false;
}
/** The names from the room down to the place, for "where is it". */
export function pathOf(data, id) {
  const by = new Map(data.nodes.map((n) => [n.id, n]));
  const out = [];
  for (let n = by.get(id), guard = 0; n && guard < 100; n = by.get(n.parent), guard++) out.unshift({ id: n.id, name: n.name, kind: n.kind });
  return out;
}
/** Every node id below `id` (not including it). */
export function descendants(data, id) {
  const kids = new Map();
  for (const n of data.nodes) if (n.parent) (kids.get(n.parent) ?? kids.set(n.parent, []).get(n.parent)).push(n.id);
  const out = [], stack = [...(kids.get(id) ?? [])];
  while (stack.length) { const c = stack.pop(); out.push(c); stack.push(...(kids.get(c) ?? [])); }
  return out;
}
/** Items per node, counting everything below it too. @returns {Map<string, { here: number, total: number }>} */
export function counts(data) {
  const here = new Map();
  for (const it of data.items) here.set(it.node, (here.get(it.node) ?? 0) + 1);
  const by = new Map(data.nodes.map((n) => [n.id, n])), out = new Map(data.nodes.map((n) => [n.id, { here: here.get(n.id) ?? 0, total: 0 }]));
  for (const n of data.nodes) for (let c = n, g = 0; c && g < 100; c = by.get(c.parent), g++) out.get(c.id).total += here.get(n.id) ?? 0;
  return out;
}

const words = (s) => String(s).normalize("NFC").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Words that can say what something is for: single letters are left out. */
const keyWords = (s) => [...new Set(words(s).filter((w) => w.length > 1))];

/** Moves things to a container in one action. Items listed are moved; nodes listed are moved with everything inside. */
export function move(data, { items = [], nodes = [], to }) {
  const target = data.nodes.find((n) => n.id === to);
  if (!target) return { error: "The place you chose does not exist" };
  const ids = new Set(items), nids = new Set(nodes);
  for (const id of nids) {
    const n = data.nodes.find((x) => x.id === id);
    if (!n) return { error: "A place to move does not exist" };
    if (n.kind === "room") return { error: "Rooms cannot be moved" };
    if (id === to || inside(data, to, id)) return { error: "A place cannot go inside itself" };
    if (n.kind === "furniture" && target.kind === "container") return { error: "Furniture goes in a room or in other furniture" };
  }
  let moved = 0;
  for (const it of data.items) if (ids.has(it.id)) { it.node = to; moved++; }
  for (const n of data.nodes) if (nids.has(n.id)) { n.parent = to; moved++; }
  if (!moved) return { error: "Nothing to move" };
  return { moved };
}

/** Search for "where is my X": items and places, best first. Every word must match somewhere. */
export function search(data, query, { limit = 50 } = {}) {
  const q = words(query);
  if (!q.length) return [];
  const rows = [];
  const hit = (text, tags) => { const hay = words(`${text} ${tags.join(" ")}`); let s = 0; for (const w of q) { const best = hay.some((h) => h === w) ? 3 : hay.some((h) => h.startsWith(w)) ? 2 : hay.some((h) => h.includes(w)) ? 1 : 0; if (!best) return 0; s += best; } return s; };
  for (const it of data.items) { let s = hit(`${it.name} ${it.note}`, it.tags); if (s && words(it.name).includes(q[0])) s++; if (s) rows.push({ type: "item", id: it.id, name: it.name, qty: it.qty, node: it.node, photo: it.photo, score: s }); }
  for (const n of data.nodes) { const s = hit(`${n.name} ${n.location} ${n.note}`, [...n.tags, ...n.purpose]); if (s) rows.push({ type: n.kind, id: n.id, name: n.name, node: n.id, photo: n.photo, score: s }); }
  rows.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return rows.slice(0, limit).map((r) => ({ ...r, path: pathOf(data, r.node) }));
}

// Chest sorter: what a container is for (its purpose tags, tags and name) against what a thing is (its name and tags).
// A word counts directly, and through the groups below ("charger" belongs to the cables group, so it fits a box meant for cables).
export const GROUPS = {
  cables: "cable cables charger chargers usb hdmi adapter adapters cord cords plug plugs wire wires extension powerbank lead leads ethernet",
  tools: "hammer screwdriver drill wrench pliers saw tape measure nails screws bolts nuts tool tools spanner level glue",
  documents: "passport document documents paper papers invoice invoices contract letter letters receipt receipts manual manuals certificate folder binder tax insurance",
  kitchen: "pan pot plate plates cup cups mug mugs knife knives fork spoon cutlery bowl bowls kettle blender kitchen spice spices",
  clothes: "shirt shirts trousers jeans sweater jacket socks scarf scarves hat hats gloves clothes underwear dress coat",
  electronics: "laptop phone tablet camera headphones speaker console controller battery batteries electronics router remote",
  office: "pen pens pencil notebook stapler tape scissors envelope envelopes stationery marker printer ink toner",
  sports: "ball racket bike helmet yoga mat dumbbell sports gym tent camping",
  cleaning: "soap detergent sponge brush broom mop cleaner cleaning bucket cloth towel towels",
  medical: "medicine pills bandage plaster medical thermometer vitamins firstaid",
  games: "game games board cards puzzle puzzles dice lego toy toys",
};
const GROUP_OF = new Map();
for (const [g, list] of Object.entries(GROUPS)) for (const w of list.split(" ")) (GROUP_OF.get(w) ?? GROUP_OF.set(w, new Set()).get(w)).add(g);
const groupsOf = (ws) => new Set(ws.flatMap((w) => [...(GROUP_OF.get(w) ?? [])]));

/** A thing or a place reduced to its words and word groups, so each is split only once. */
const thingOf = (text, tags) => { const ws = keyWords(`${text} ${tags.join(" ")}`); return { words: ws, groups: groupsOf(ws) }; };
function placeOf(node) {
  const ws = new Set(keyWords(`${node.purpose.join(" ")} ${node.tags.join(" ")} ${node.name}`));
  return { words: ws, groups: groupsOf([...ws]), weight: node.purpose.length ? 1 : 0.5 };   // an explicit purpose counts more than a name
}
function score(thing, place) {
  const direct = thing.words.filter((w) => place.words.has(w));
  const shared = [...thing.groups].filter((g) => place.groups.has(g));
  return { score: (direct.length * 3 + shared.length * 2) * place.weight, why: [...direct.map((w) => `"${w}" matches what it is for`), ...shared.map((g) => `${g} belong here`)] };
}

/** How well a thing (name and tags) fits a container. Returns { score, why }. */
export const fit = (node, text, tags) => score(thingOf(text, tags), placeOf(node));

/** Where a new thing could go: the best containers (and furniture) first. */
export function suggest(data, { name = "", tags = [] }, { limit = 3 } = {}) {
  const counted = counts(data);
  return data.nodes.filter((n) => n.kind !== "room").map((n) => ({ n, f: fit(n, name, tags) })).filter((r) => r.f.score > 0)
    .sort((a, b) => b.f.score - a.f.score || (counted.get(a.n.id).here - counted.get(b.n.id).here))
    .slice(0, limit).map(({ n, f }) => ({ id: n.id, name: n.name, kind: n.kind, score: f.score, why: f.why, path: pathOf(data, n.id) }));
}

/**
 * Things that sit where they do not fit while another container fits clearly better. Only places that share a word or a
 * word group with a thing can score, so only those are compared; `budget` caps the comparisons of one call.
 */
export function misplaced(data, { limit = 50, budget = 2_000_000 } = {}) {
  const by = new Map(data.nodes.map((n) => [n.id, n])), out = [];
  const places = data.nodes.map(placeOf), at = new Map(data.nodes.map((n, i) => [n.id, i])), index = new Map();
  const add = (key, i) => (index.get(key) ?? index.set(key, []).get(key)).push(i);
  data.nodes.forEach((n, i) => { if (n.kind === "room") return; for (const w of places[i].words) add(`w:${w}`, i); for (const g of places[i].groups) add(`g:${g}`, i); });
  const seen = new Map();   // the same name and tags: the same two best places
  let left = budget;
  for (const it of data.items) {
    const here = at.get(it.node); if (here === undefined) continue;
    const key = JSON.stringify([it.name, it.tags]);
    let known = seen.get(key);
    if (!known) {
      if (left <= 0) break;
      const thing = thingOf(it.name, it.tags), candidates = new Set();
      for (const k of [...thing.words.map((w) => `w:${w}`), ...[...thing.groups].map((g) => `g:${g}`)]) for (const i of index.get(k) ?? []) candidates.add(i);
      left -= candidates.size;
      // The two best (first in the data wins a tie), so the thing's own place can be passed over.
      const top = [...candidates].map((i) => ({ i, score: score(thing, places[i]).score })).sort((a, b) => b.score - a.score || a.i - b.i).slice(0, 2);
      seen.set(key, known = { thing, top });
    }
    const best = known.top.find((c) => c.i !== here);
    if (!best) continue;
    const n = data.nodes[best.i], cur = score(known.thing, places[here]).score;
    if (best.score >= 2 && best.score >= cur + 2 && n.purpose.length) out.push({ it, n, thing: known.thing, place: places[best.i], gain: best.score - cur });
  }
  // Paths and reasons only for the rows that are sent.
  return out.sort((a, b) => b.gain - a.gain).slice(0, limit).map(({ it, n, thing, place, gain }) => ({ item: it.id, name: it.name, from: pathOf(data, it.node), to: { id: n.id, name: n.name, path: pathOf(data, n.id) }, why: score(thing, place).why, gain }));
}
