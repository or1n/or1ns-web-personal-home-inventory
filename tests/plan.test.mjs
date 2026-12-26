// The floor plan: import, settings, door states, furniture and the link to inventory places, through the routes and the store.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHandler } from "../server.mjs";
import { createStore } from "../lib/store.mjs";
import { syntheticDxf } from "../../../shared/js/floorplan.fixture.mjs";

let server, base, dir;
const H = { "x-home-inventory-app": "1", "content-type": "application/json" };
const call = async (method, path, body) => {
  const r = await fetch(`${base}/api/${path}${path.includes("?") ? "&" : "?"}profile=main`, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const dxf = () => ({ data: Buffer.from(syntheticDxf(), "latin1").toString("base64") });

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "hi-plan-"));
  const handler = createHandler({ store: createStore({ dir }) });
  server = createServer((req, res) => handler(req, res));
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });

test("no plan yet; changes say so; a bad file is refused", async () => {
  assert.equal((await call("GET", "plan")).body.plan, null);
  assert.equal((await call("PUT", "plan/settings", { wall: 2700 })).status, 404);
  assert.equal((await call("POST", "plan/import", { data: "not base64 at all!!" })).status, 400);
  assert.equal((await call("POST", "plan/import", { data: Buffer.from("just some words\nmore words\n").toString("base64") })).status, 400);
});

test("import stores rooms and doors and drops the title block", async () => {
  const r = await call("POST", "plan/import", dxf());
  assert.deepEqual(r.body, { rooms: 2, doors: 1, windows: 1 });
  const p = (await call("GET", "plan")).body;
  assert.equal(p.plan.doors[0].state, "open");
  assert.equal(p.settings.wall, 2600);
  assert.ok(!readFileSync(join(dir, "home-inventory.json"), "utf8").includes("Draughtsman"));
});

test("settings, rooms and doors are checked, and survive a second import", async () => {
  const p = (await call("GET", "plan")).body.plan;
  const studio = p.rooms.find((r) => r.name === "Studio");
  assert.equal((await call("PUT", "plan/settings", { wall: 100 })).status, 400);
  assert.equal((await call("PUT", "plan/settings", { sill: 2500 })).status, 400);
  assert.equal((await call("PUT", "plan/settings", { wall: 2700 })).body.settings.wall, 2700);
  assert.equal((await call("PUT", `plan/rooms/${studio.id}`, { area: -1 })).status, 400);
  assert.equal((await call("PUT", `plan/rooms/${studio.id}`, { area: 9.25, confirmed: false })).body.room.confirmed, false);
  assert.equal((await call("PUT", "plan/doors/door-1", { state: "ajar" })).status, 400);
  assert.equal((await call("PUT", "plan/doors/door-9", { state: "closed" })).status, 404);
  assert.equal((await call("PUT", "plan/doors/door-1", { state: "removed" })).body.door.state, "removed");
  await call("POST", "plan/import", dxf());
  const again = (await call("GET", "plan")).body;
  assert.equal(again.plan.doors[0].state, "removed");
  assert.equal(again.settings.wall, 2700);
  assert.deepEqual(again.plan.rooms.find((r) => r.name === "Studio").area, 9.3);
});

test("furniture: add, change, delete; things go in its inventory place", async () => {
  const room = (await call("GET", "plan")).body.plan.rooms.find((r) => r.name === "Studio");
  const box = { name: "Closet", room: room.id, x: 500, y: 500, width: 800, depth: 600, height: 2000, rotation: 0 };
  assert.equal((await call("POST", "plan/furniture", { ...box, width: 1 })).status, 400);
  assert.equal((await call("POST", "plan/furniture", { ...box, x: 99999 })).status, 400);
  assert.equal((await call("POST", "plan/furniture", { ...box, room: "room-99" })).status, 400);
  const { piece } = (await call("POST", "plan/furniture", box)).body;
  assert.equal((await call("PUT", `plan/furniture/${piece.id}`, { rotation: 90 })).body.piece.rotation, 90);
  const { node } = (await call("POST", "plan/place", { type: "furniture", id: piece.id })).body;
  assert.equal((await call("POST", "plan/place", { type: "furniture", id: piece.id })).body.node, node);
  assert.equal((await call("POST", "items", { name: "Scarf", node })).status, 200);
  const tree = (await call("GET", "tree")).body;
  assert.equal(tree.nodes.find((n) => n.id === node).total, 1);
  const place = (await call("POST", "plan/place", { type: "room", id: room.id })).body.node;
  assert.equal(tree.nodes.find((n) => n.id === node).parent, place);
  assert.equal((await call("DELETE", `plan/furniture/${piece.id}`)).status, 200);
  assert.equal((await call("GET", "tree")).body.items, 1);
});
