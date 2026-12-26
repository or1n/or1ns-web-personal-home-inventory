// Home Inventory routes: a table (method, path, summary, size limit, body shape) plus one handler each.
// Every input is checked here; the page only gets the fields it needs, in pages with a cap.
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { s } from "../../../shared/node/schema.mjs";
import { paged } from "../../../shared/node/paging.mjs";
import { newId, cleanNode, cleanItem, pathOf, descendants, counts, move, search, suggest, misplaced, cleanTags, LIMITS, ID_RE, PHOTO_RE } from "./model.mjs";
import { PROFILE_RE, PHOTO_BODY_LIMIT, TYPE_OF } from "./store.mjs";
import { demoData, demoPhoto } from "./demo.mjs";
import * as plan from "./plan.mjs";

export const NODE_FIELDS = ["id", "parent", "kind", "name", "location", "tags", "purpose", "photo", "note"];
export const ITEM_FIELDS = ["id", "node", "name", "qty", "tags", "photo", "note"];
const pickF = (o, f) => Object.fromEntries(f.filter((k) => k in o).map((k) => [k, o[k]]));
const obj = s.record(s.any(), { maxKeys: 30 });
const idList = s.array(s.string({ pattern: ID_RE }), { max: 500 });

/** Reads ?profile= (default main). */
const profileOf = (url, store) => { const p = url.searchParams.get("profile") || store.defaultProfile(); return PROFILE_RE.test(p) ? p : null; };

export function createRoutes(store) {
  const t = createRouteTable();
  /** Wraps a handler: finds the profile, turns { error, status } answers into 4xx. */
  const route = (r, fn) => t.add({ ...r, handler: async (req, res, c) => {
    const profile = profileOf(c.url, store);
    if (!profile) return c.send(req, res, 400, { error: "Bad profile name (a to z, 0 to 9 and dashes)" });
    const out = await fn(req, res, c, profile);
    if (out === undefined) return;
    if (out?.error) return c.send(req, res, out.status || 400, { error: out.error });
    return c.send(req, res, 200, out);
  } });
  const loopback = true;   // the suite answers this PC only (shield + guard); remote callers never get here

  route({ method: "GET", path: "/api/profiles", summary: "The profile names." }, async () => ({ profiles: await store.profiles(), default: store.defaultProfile() }));
  t.add({ method: "POST", path: "/api/profiles", summary: "Make a profile (its own rooms and things).", limit: 2048, body: s.object({ name: s.string({ min: 1, max: 60 }) }),
    handler: async (req, res, c) => {
      const name = String(c.body.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 31);
      if (!PROFILE_RE.test(name)) return c.send(req, res, 400, { error: "Give the profile a name with letters or digits" });
      const r = await store.makeProfile(name);
      return r.error ? c.send(req, res, r.status || 400, { error: r.error }) : c.send(req, res, 200, { ok: true, name });
    } });

  route({ method: "GET", path: "/api/tree", summary: "All rooms, furniture and containers with item counts (max 2000 places)." }, async (_q, _r, _c, p) => {
    const d = store.read(p), k = counts(d);
    return { nodes: d.nodes.map((n) => ({ ...pickF(n, ["id", "parent", "kind", "name", "location", "tags", "purpose", "photo"]), here: k.get(n.id).here, total: k.get(n.id).total })), items: d.items.length, limits: LIMITS };
  });

  route({ method: "GET", path: "/api/nodes/:id([0-9a-f]{12})", summary: "One place: where it is, what is directly in it (items paged, newest first)." }, async (_q, _r, c, p) => {
    const d = store.read(p), n = d.nodes.find((x) => x.id === c.params.id);
    if (!n) return { error: "Not found", status: 404 };
    const k = counts(d);
    const rows = d.items.filter((i) => i.node === n.id).sort((a, b) => a.name.localeCompare(b.name));
    return {
      node: pickF(n, NODE_FIELDS), path: pathOf(d, n.id),
      children: d.nodes.filter((x) => x.parent === n.id).map((x) => ({ ...pickF(x, ["id", "kind", "name", "photo"]), total: k.get(x.id).total })),
      contents: paged(rows, c.url, { loopback, declared: ITEM_FIELDS, defaultLimit: 100, maxLoopback: 200 }),
    };
  });

  route({ method: "POST", path: "/api/nodes", summary: "Add a room, furniture or container.", limit: 8 * 1024, body: obj }, (_q, _r, c, p) =>
    store.mutate(p, async (d) => {
      if (d.nodes.length >= LIMITS.nodes) return { error: `At most ${LIMITS.nodes} places` };
      const r = cleanNode(c.body, d); if (r.error) return r;
      const lost = await lostPhoto(store, p, r.value.photo); if (lost) return lost;
      const node = { id: newId(), ...r.value }; d.nodes.push(node);
      return { node: pickF(node, NODE_FIELDS) };
    }));

  route({ method: "PUT", path: "/api/nodes/:id([0-9a-f]{12})", summary: "Change a place (name, kind, where it is, tags, purpose, photo, note).", limit: 8 * 1024, body: obj }, async (_q, _r, c, p) => {
    const dropped = [];
    const out = await store.mutate(p, async (d) => {
      const n = d.nodes.find((x) => x.id === c.params.id); if (!n) return { error: "Not found", status: 404 };
      const r = cleanNode({ ...n, ...c.body }, d, { self: n.id }); if (r.error) return r;
      if (n.kind === "room" !== (r.value.kind === "room") && d.nodes.some((x) => x.parent === n.id)) return { error: "Empty it before changing its kind" };
      if (r.value.kind === "container" && d.nodes.some((x) => x.parent === n.id && x.kind === "furniture")) return { error: "Furniture goes in a room or in other furniture: move it out first" };
      const lost = await lostPhoto(store, p, r.value.photo, n.photo); if (lost) return lost;
      if (n.photo && n.photo !== r.value.photo) dropped.push(n.photo);
      Object.assign(n, r.value);
      return { node: pickF(n, NODE_FIELDS) };
    });
    for (const f of dropped) if (!out.error && !isUsed(store.read(p), f)) await store.dropPhoto(p, f);
    return out;
  });

  route({ method: "DELETE", path: "/api/nodes/:id([0-9a-f]{12})", summary: "Delete a place. Without ?cascade=1 it must be empty.", limit: 1024 }, async (_q, _r, c, p) => {
    const gone = [];
    const out = await store.mutate(p, (d) => {
      const n = d.nodes.find((x) => x.id === c.params.id); if (!n) return { error: "Not found", status: 404 };
      const ids = new Set([n.id, ...descendants(d, n.id)]), its = d.items.filter((i) => ids.has(i.node));
      if ((ids.size > 1 || its.length) && c.url.searchParams.get("cascade") !== "1") return { error: `It is not empty: ${ids.size - 1} places and ${its.length} things inside`, status: 409 };
      for (const x of d.nodes) if (ids.has(x.id) && x.photo) gone.push(x.photo);
      for (const x of its) if (x.photo) gone.push(x.photo);
      d.nodes = d.nodes.filter((x) => !ids.has(x.id)); d.items = d.items.filter((i) => !ids.has(i.node));
      return { ok: true, removedPlaces: ids.size, removedThings: its.length };
    });
    if (!out.error) for (const f of gone) if (!isUsed(store.read(p), f)) await store.dropPhoto(p, f);
    return out;
  });

  route({ method: "POST", path: "/api/items", summary: "Add a thing to a place.", limit: 8 * 1024, body: obj }, (_q, _r, c, p) =>
    store.mutate(p, async (d) => {
      if (d.items.length >= LIMITS.items) return { error: `At most ${LIMITS.items} things` };
      const r = cleanItem(c.body, d); if (r.error) return r;
      const lost = await lostPhoto(store, p, r.value.photo); if (lost) return lost;
      const item = { id: newId(), ...r.value }; d.items.push(item);
      return { item: pickF(item, ITEM_FIELDS), path: pathOf(d, item.node) };
    }));

  route({ method: "PUT", path: "/api/items/:id([0-9a-f]{12})", summary: "Change a thing (name, count, place, tags, photo, note).", limit: 8 * 1024, body: obj }, async (_q, _r, c, p) => {
    const dropped = [];
    const out = await store.mutate(p, async (d) => {
      const it = d.items.find((x) => x.id === c.params.id); if (!it) return { error: "Not found", status: 404 };
      const r = cleanItem({ ...it, ...c.body }, d); if (r.error) return r;
      const lost = await lostPhoto(store, p, r.value.photo, it.photo); if (lost) return lost;
      if (it.photo && it.photo !== r.value.photo) dropped.push(it.photo);
      Object.assign(it, r.value);
      return { item: pickF(it, ITEM_FIELDS), path: pathOf(d, it.node) };
    });
    for (const f of dropped) if (!out.error && !isUsed(store.read(p), f)) await store.dropPhoto(p, f);
    return out;
  });

  route({ method: "DELETE", path: "/api/items/:id([0-9a-f]{12})", summary: "Delete a thing.", limit: 1024 }, async (_q, _r, c, p) => {
    let photo = null;
    const out = await store.mutate(p, (d) => {
      const i = d.items.findIndex((x) => x.id === c.params.id); if (i < 0) return { error: "Not found", status: 404 };
      photo = d.items[i].photo; d.items.splice(i, 1); return { ok: true };
    });
    if (!out.error && photo && !isUsed(store.read(p), photo)) await store.dropPhoto(p, photo);
    return out;
  });

  route({ method: "POST", path: "/api/move", summary: "Move things and places into one container in one action.", limit: 16 * 1024,
    body: s.object({ items: s.optional(idList), nodes: s.optional(idList), to: s.string({ pattern: ID_RE }) }) }, (_q, _r, c, p) =>
    store.mutate(p, (d) => { const r = move(d, { items: c.body.items ?? [], nodes: c.body.nodes ?? [], to: c.body.to }); return r.error ? r : { moved: r.moved, path: pathOf(d, c.body.to) }; }));

  route({ method: "GET", path: "/api/search", summary: "Where is my X: things and places that match every word, with their path (max 100)." }, async (_q, _r, c, p) => {
    const q = String(c.url.searchParams.get("q") || "").slice(0, 100);
    const limit = Math.max(1, Math.min(100, Math.trunc(Number(c.url.searchParams.get("limit"))) || 30));
    return { q, results: search(store.read(p), q, { limit }) };
  });

  route({ method: "GET", path: "/api/suggest", summary: "Chest sorter: where could a new thing go (name, tags)." }, async (_q, _r, c, p) => {
    const name = String(c.url.searchParams.get("name") || "").slice(0, LIMITS.name);
    return { suggestions: name ? suggest(store.read(p), { name, tags: cleanTags(c.url.searchParams.get("tags")) }) : [] };
  });

  route({ method: "GET", path: "/api/misplaced", summary: "Chest sorter: things that fit another container clearly better (max 50)." }, async (_q, _r, _c, p) => ({ misplaced: misplaced(store.read(p)) }));

  route({ method: "POST", path: "/api/photos", summary: "Upload one picture (PNG, JPEG or WebP, up to 2 MB; base64 in JSON).", limit: PHOTO_BODY_LIMIT, body: s.object({ data: s.string({ min: 16, max: PHOTO_BODY_LIMIT, trim: false }) }) }, async (_q, _r, c, p) => {
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(c.body.data)) return { error: "The picture is not valid" };
    await store.sweepPhotos(p);
    return store.savePhoto(p, Buffer.from(c.body.data, "base64"));
  });

  // The floor plan (lib/plan.mjs).
  route({ method: "GET", path: "/api/plan", summary: "The floor plan, its settings and furniture boxes." }, async (_q, _r, _c, p) => plan.viewPlan(store.read(p)));
  route({ method: "POST", path: "/api/plan/import", summary: "Import a DXF floor drawing (ASCII, up to 2 MB; base64 in JSON).", limit: plan.PLAN_BODY_LIMIT, body: s.object({ data: s.string({ min: 16, max: plan.PLAN_BODY_LIMIT, trim: false }) }) }, (_q, _r, c, p) => {
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(c.body.data)) return { error: "The drawing is not valid" };
    return store.mutate(p, (d) => plan.importDrawing(d, Buffer.from(c.body.data, "base64")));
  });
  route({ method: "PUT", path: "/api/plan/settings", summary: "Heights of walls, doors and windows (mm).", limit: 1024, body: obj }, (_q, _r, c, p) => store.mutate(p, (d) => plan.setSettings(d, c.body)));
  route({ method: "PUT", path: "/api/plan/rooms/:id(room-[0-9]{1,3})", summary: "A room's area and whether it has been measured.", limit: 1024, body: obj }, (_q, _r, c, p) => store.mutate(p, (d) => plan.setRoom(d, c.params.id, c.body)));
  route({ method: "PUT", path: "/api/plan/doors/:id(door-[0-9]{1,3})", summary: "A door is open, closed or removed.", limit: 1024, body: obj }, (_q, _r, c, p) => store.mutate(p, (d) => plan.setDoor(d, c.params.id, c.body.state)));
  route({ method: "POST", path: "/api/plan/furniture", summary: "Add a furniture box.", limit: 2048, body: obj }, (_q, _r, c, p) => store.mutate(p, (d) => plan.addPiece(d, c.body)));
  route({ method: "PUT", path: "/api/plan/furniture/:id([0-9a-f]{12})", summary: "Change a furniture box.", limit: 2048, body: obj }, (_q, _r, c, p) => store.mutate(p, (d) => plan.changePiece(d, c.params.id, c.body)));
  route({ method: "DELETE", path: "/api/plan/furniture/:id([0-9a-f]{12})", summary: "Remove a furniture box (its place in the inventory stays).", limit: 1024 }, (_q, _r, c, p) => store.mutate(p, (d) => plan.removePiece(d, c.params.id)));
  route({ method: "POST", path: "/api/plan/place", summary: "The inventory place of a room or furniture box, made when there is none.", limit: 1024, body: s.object({ type: s.string({ pattern: /^(room|furniture)$/ }), id: s.string({ min: 1, max: 20 }) }) }, (_q, _r, c, p) => store.mutate(p, (d) => plan.placeFor(d, c.body.type, c.body.id)));

  t.add({ method: "GET", path: "/api/photos/:name", summary: "One stored picture.", handler: async (req, res, c) => {
    const p = profileOf(c.url, store);
    if (!p || !PHOTO_RE.test(c.params.name)) return c.send(req, res, 404, { error: "Not found" });
    const buf = await store.readPhoto(p, c.params.name);
    if (!buf) return c.send(req, res, 404, { error: "Not found" });
    res.setHeader("Cache-Control", "private, max-age=300");
    return c.send(req, res, 200, buf, TYPE_OF[c.params.name.split(".")[1]]);
  } });
  return t;
}

/** An error when a chosen picture is no longer stored (it was never attached and has been cleaned up). */
const lostPhoto = async (store, p, name, before = null) => (name && name !== before && !(await store.readPhoto(p, name)) ? { error: "The picture is gone: choose it again" } : null);
const isUsed = (d, photo) => d.nodes.some((n) => n.photo === photo) || d.items.some((i) => i.photo === photo);

/** Writes the example profile once. */
export async function seedDemo(store, name = "jane-doe") {
  if (store.hasData(name)) return false;   // a folder without the file is a seeding that stopped half way
  const saved = [];
  const data = await demoData(async (rgb) => { const r = await store.savePhoto(name, demoPhoto(rgb)); saved.push(r.photo); return r.photo; });
  await store.mutate(name, (d) => { d.nodes = data.nodes; d.items = data.items; return {}; });
  return true;
}
