import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHandler } from "../server.mjs";
import { createStore, photoKind } from "../lib/store.mjs";
import { demoPhoto } from "../lib/demo.mjs";

let server, base, dir;
const H = { "x-home-inventory-app": "1", "content-type": "application/json" };
const call = async (method, path, body, headers = H) => {
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  const type = r.headers.get("content-type") || "";
  return { status: r.status, body: type.includes("json") ? await r.json() : Buffer.from(await r.arrayBuffer()), type };
};
before(async () => {
  dir = mkdtempSync(join(tmpdir(), "hi-test-"));
  const handler = createHandler({ store: createStore({ dir }) });
  server = createServer((req, res) => handler(req, res));
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${server.address().port}`;
  // the example profile is written in the background: wait until it is listed (up to 10 s), not a fixed pause
  for (let i = 0; i < 100; i++) {
    const r = await fetch(`${base}/api/profiles`, { headers: H }).then((x) => x.json()).catch(() => null);
    // the example profile is listed before all its rows are written: wait for the rows too
    if (r && Array.isArray(r.profiles) && r.profiles.includes("jane-doe")) {
      const t = await fetch(`${base}/api/tree?profile=jane-doe`, { headers: H }).then((x) => x.json()).catch(() => null);
      if (t && t.nodes?.length >= 10 && t.items >= 15) break;
    }
    await new Promise((ok) => setTimeout(ok, 100));
  }
});
after(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });

test("the example profile exists, and the page and shared files are served", async () => {
  assert.deepEqual((await call("GET", "/api/profiles")).body.profiles, ["main", "jane-doe"]);
  const t = (await call("GET", "/api/tree?profile=jane-doe")).body;
  assert.ok(t.nodes.length >= 10 && t.items >= 15 && t.nodes.every((n) => !("note" in n)));
  assert.equal((await call("GET", "/")).status, 200);
  for (const hidden of ["/server.mjs", "/lib/model.mjs", "/tests/model.test.mjs", "/package.json", "/VERSION"]) assert.equal((await call("GET", hidden)).status, 404, hidden);
  assert.equal((await call("GET", "/%2e%2e/server.mjs")).status, 404);
});

test("writes need the app's header; a bad profile name is refused", async () => {
  assert.equal((await call("POST", "/api/nodes", { name: "x", kind: "room" }, { "content-type": "application/json" })).status, 403);
  assert.equal((await call("GET", "/api/tree?profile=..%2Fx")).status, 400);
  assert.equal((await call("GET", "/api/nope")).status, 404);
});

test("rooms, furniture, containers and things: add, change, search, move, delete", async () => {
  const P = "?profile=test1";
  assert.equal((await call("POST", "/api/profiles", { name: "Test 1" })).body.name, "test-1");
  const Q = "?profile=test-1";
  const room = (await call("POST", "/api/nodes" + Q, { name: "Cellar", kind: "room" })).body.node;
  const shelf = (await call("POST", "/api/nodes" + Q, { name: "Steel shelf", kind: "furniture", parent: room.id })).body.node;
  const a = (await call("POST", "/api/nodes" + Q, { name: "Box A", kind: "container", parent: shelf.id, purpose: ["tools"] })).body.node;
  const b = (await call("POST", "/api/nodes" + Q, { name: "Box B", kind: "container", parent: shelf.id })).body.node;
  assert.equal((await call("POST", "/api/nodes" + Q, { name: "Loose", kind: "container" })).status, 400);
  const it = (await call("POST", "/api/items" + Q, { name: "Paint brush", node: a.id, qty: 3, tags: "Paint, Tools" })).body;
  assert.deepEqual(it.path.map((p) => p.name), ["Cellar", "Steel shelf", "Box A"]);
  assert.equal((await call("POST", "/api/items" + Q, { name: "Paint brush", node: a.id, qty: -1 })).status, 400);
  assert.equal((await call("GET", `/api/search${Q}&q=brush`)).body.results[0].path.at(-1).name, "Box A");
  assert.equal((await call("GET", `/api/nodes/${a.id}${Q}`)).body.contents.items[0].name, "Paint brush");
  assert.equal((await call("POST", "/api/move" + Q, { items: [it.item.id], to: b.id })).body.moved, 1);
  assert.equal((await call("GET", `/api/nodes/${a.id}${Q}`)).body.contents.total, 0);
  assert.equal((await call("PUT", `/api/items/${it.item.id}${Q}`, { qty: 5 })).body.item.qty, 5);
  assert.equal((await call("POST", "/api/move" + Q, { nodes: [shelf.id], to: a.id })).status, 400, "no loops");
  assert.equal((await call("DELETE", `/api/nodes/${shelf.id}${Q}`)).status, 409, "not empty");
  const del = (await call("DELETE", `/api/nodes/${shelf.id}${Q}&cascade=1`)).body;
  assert.deepEqual([del.removedPlaces, del.removedThings], [3, 1]);
  assert.equal((await call("GET", "/api/tree" + Q)).body.items, 0);
  void P;
});

test("body limits and shapes: too big 413, bad JSON 400, bad ids 400/404", async () => {
  // the shared reader closes the connection on a body over the limit: a 413 or a closed connection both mean "refused"
  const big = await call("POST", "/api/nodes?profile=jane-doe", "x".repeat(20000)).then((r) => r.status, () => 413);
  assert.equal(big, 413);
  assert.equal((await call("POST", "/api/nodes?profile=jane-doe", "{nope")).status, 400);
  assert.equal((await call("POST", "/api/move?profile=jane-doe", { items: ["bad"], to: "0".repeat(12) })).status, 400);
  assert.equal((await call("GET", "/api/nodes/ZZZZ?profile=jane-doe")).status, 404);
  assert.equal((await call("DELETE", "/api/items/" + "0".repeat(12) + "?profile=jane-doe")).status, 404);
});

test("pictures: type by content, size limit, served back, removed with their thing", async () => {
  const Q = "?profile=jane-doe";
  const png = demoPhoto([10, 20, 30]);
  assert.equal(photoKind(png).ext, "png");
  const up = await call("POST", "/api/photos" + Q, { data: png.toString("base64") });
  assert.match(up.body.photo, /^[0-9a-f]{16}\.png$/);
  const got = await call("GET", `/api/photos/${up.body.photo}${Q}`);
  assert.equal(got.type, "image/png"); assert.ok(got.body.equals(png));
  assert.equal((await call("POST", "/api/photos" + Q, { data: Buffer.from("<html>not a picture</html>").toString("base64") })).status, 400);
  assert.equal((await call("POST", "/api/photos" + Q, { data: "!!not base64!!" + "A".repeat(20) })).status, 400);
  assert.equal((await call("POST", "/api/photos" + Q, { data: Buffer.alloc(2 * 1024 * 1024 + 500, 1).toString("base64") })).status, 400, "over 2 MB");
  assert.equal((await call("GET", `/api/photos/..%2Fx.png${Q}`)).status, 400);
  const tree = (await call("GET", "/api/tree" + Q)).body.nodes;
  const box = tree.find((n) => n.name === "Top drawer");
  const node = (await call("PUT", `/api/nodes/${box.id}${Q}`, { photo: up.body.photo })).body.node;
  assert.equal(node.photo, up.body.photo);
  assert.equal((await call("PUT", `/api/nodes/${box.id}${Q}`, { photo: "../../x.png" })).status, 400);
  await call("PUT", `/api/nodes/${box.id}${Q}`, { photo: null });
  assert.equal((await call("GET", `/api/photos/${up.body.photo}${Q}`)).status, 404, "unused picture is removed");
  assert.ok(readdirSync(dir).length > 0);
});

test("chest sorter routes", async () => {
  const s = (await call("GET", "/api/suggest?profile=jane-doe&name=Phone%20charger")).body.suggestions;
  assert.equal(s[0].name, "Cable box (blue)");
  assert.ok((await call("GET", "/api/misplaced?profile=jane-doe")).body.misplaced.some((m) => m.name === "Scissors"));
});
