import { test } from "node:test";
import assert from "node:assert/strict";
import { demoData } from "../lib/demo.mjs";
import { cleanNode, cleanItem, cleanTags, move, search, suggest, misplaced, pathOf, descendants, counts, inside, emptyData } from "../lib/model.mjs";

const demo = async () => demoData(async () => "0123456789abcdef.png");
const by = (d, name) => d.nodes.find((n) => n.name === name);

test("the example home is consistent: every thing and place points at a place that exists", async () => {
  const d = await demo(), ids = new Set(d.nodes.map((n) => n.id));
  assert.ok(d.items.length >= 15 && d.nodes.length >= 10);
  for (const i of d.items) assert.ok(ids.has(i.node), i.name);
  for (const n of d.nodes) assert.ok(n.parent === null ? n.kind === "room" : ids.has(n.parent), n.name);
});

test("places: the kind rules and no loops", async () => {
  const d = await demo(), room = by(d, "Study"), desk = by(d, "Desk"), box = by(d, "Tool box");
  assert.match(cleanNode({ name: "", kind: "room" }, d).error, /name/);
  assert.match(cleanNode({ name: "x", kind: "wardrobe" }, d).error, /kind/);
  assert.match(cleanNode({ name: "x", kind: "furniture", parent: null }, d).error, /Choose where/);
  assert.match(cleanNode({ name: "x", kind: "room", parent: room.id }, d).error, /no parent/);
  assert.match(cleanNode({ name: "x", kind: "furniture", parent: box.id }, d).error, /Furniture/);
  assert.match(cleanNode({ name: "x", kind: "container", parent: "zzzzzzzzzzzz" }, d).error, /bad parent/);
  assert.match(cleanNode({ name: "x", kind: "container", parent: "0".repeat(12) }, d).error, /does not exist/);
  assert.match(cleanNode({ name: "Desk", kind: "furniture", parent: by(d, "Drawer")?.id ?? by(d, "Top drawer").id }, d, { self: desk.id }).error, /inside itself|Furniture/);
  assert.match(cleanNode({ name: "Desk", kind: "furniture", parent: desk.id }, d, { self: desk.id }).error, /inside itself/);
  const ok = cleanNode({ name: "  Shelf  \n", kind: "container", parent: desk.id, tags: "A, a, b", photo: "0123456789abcdef.jpg" }, d);
  assert.deepEqual([ok.value.name, ok.value.tags], ["Shelf", ["a", "b"]]);
  assert.match(cleanNode({ name: "x", kind: "container", parent: desk.id, photo: "../../etc/passwd" }, d).error, /photo/);
});

test("things: name, count and place are checked; tags are capped", async () => {
  const d = await demo(), box = by(d, "Tool box");
  assert.match(cleanItem({ name: "x", node: "nope" }, d).error, /where/);
  assert.match(cleanItem({ name: "x", node: box.id, qty: 0 }, d).error, /Count/);
  assert.match(cleanItem({ name: "x", node: box.id, qty: 1.5 }, d).error, /Count/);
  assert.match(cleanItem({ name: " ", node: box.id }, d).error, /name/);
  assert.equal(cleanTags(Array.from({ length: 30 }, (_, i) => `t${i}`)).length, 12);
  assert.equal(cleanItem({ name: "x".repeat(500), node: box.id }, d).value.name.length, 80);
});

test("where is my X, what is in this box", async () => {
  const d = await demo();
  const r = search(d, "hdmi cable");
  assert.equal(r[0].name, "HDMI cable 2 m");
  assert.deepEqual(r[0].path.map((p) => p.name), ["Study", "Bookshelf", "Cable box (blue)"]);
  assert.equal(search(d, "hdmi nothing").length, 0, "every word must match");
  assert.equal(search(d, "").length, 0);
  assert.ok(search(d, "charger")[0].path.length === 3);
  assert.ok(search(d, "desk").some((x) => x.type === "furniture"));
  const k = counts(d);
  assert.equal(k.get(by(d, "Documents box").id).here, 3);
  assert.equal(k.get(by(d, "Desk").id).total, k.get(by(d, "Documents box").id).here + k.get(by(d, "Top drawer").id).here);
});

test("move: many things and a whole box in one action; refuses loops", async () => {
  const d = await demo(), a = by(d, "Cable box (blue)"), b = by(d, "Tool box"), desk = by(d, "Desk");
  const ids = d.items.filter((i) => i.node === a.id).map((i) => i.id);
  assert.equal(move(d, { items: ids, to: b.id }).moved, ids.length);
  assert.ok(d.items.filter((i) => ids.includes(i.id)).every((i) => i.node === b.id));
  assert.equal(move(d, { nodes: [b.id], to: desk.id }).moved, 1);
  assert.deepEqual(pathOf(d, b.id).map((p) => p.name), ["Study", "Desk", "Tool box"]);
  assert.match(move(d, { nodes: [desk.id], to: b.id }).error, /inside itself/);
  assert.match(move(d, { nodes: [by(d, "Study").id], to: desk.id }).error, /Rooms/);
  assert.match(move(d, { nodes: [desk.id], to: by(d, "Top drawer").id }).error, /inside itself|Furniture/);
  assert.match(move(d, { items: [], to: b.id }).error, /Nothing/);
  assert.match(move(d, { items: ids, to: "0".repeat(12) }).error, /does not exist/);
  assert.ok(descendants(d, desk.id).includes(b.id) && inside(d, b.id, desk.id));
});

test("chest sorter: suggests by purpose and group, and finds the thing in the wrong box", async () => {
  const d = await demo();
  assert.equal(suggest(d, { name: "Phone charger" })[0].name, "Cable box (blue)");
  assert.equal(suggest(d, { name: "Hammer" })[0].name, "Tool box");
  assert.equal(suggest(d, { name: "Insurance letter", tags: [] })[0].name, "Documents box");
  assert.deepEqual(suggest(d, { name: "Zebra" }), []);
  const m = misplaced(d);
  assert.ok(m.some((x) => x.name === "Scissors" && x.to.name === "Top drawer"), JSON.stringify(m));
  assert.ok(!m.some((x) => x.name === "USB-C charger"));
  assert.deepEqual(misplaced(emptyData()), []);
});
