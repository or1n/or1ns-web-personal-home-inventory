// The 3D layout: furniture on a grid, boxes on what holds them, nothing outside the room.
import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutRoom } from "../js/layout3d.mjs";

const n = (id, kind, name, parent = null) => ({ id, kind, name, parent, total: 1 });
const nodes = [n("r", "room", "Study"), n("r2", "room", "Kitchen"), n("d", "furniture", "Desk", "r"), n("s", "furniture", "Shelf", "r"),
  n("b1", "container", "Box A", "s"), n("b2", "container", "Inner", "b1"), n("loose", "container", "Loose box", "r"), n("k", "furniture", "Cupboard", "r2")];

test("only this room's blocks, furniture on the floor", () => {
  const l = layoutRoom(nodes, "r");
  assert.deepEqual(l.blocks.map((b) => b.id).sort(), ["b1", "b2", "d", "loose", "s"]);
  for (const b of l.blocks.filter((x) => x.kind === "furniture")) assert.equal(b.z, 0);
});
test("boxes stand on top of what holds them and nested boxes stack higher", () => {
  const l = layoutRoom(nodes, "r"), by = Object.fromEntries(l.blocks.map((b) => [b.id, b]));
  assert.equal(by.b1.z, by.s.h);
  assert.ok(by.b2.z >= by.b1.z + by.b1.h - 1e-9);
  assert.ok(by.b2.w < by.b1.w);
});
test("every block fits inside the room floor", () => {
  const l = layoutRoom(nodes, "r");
  for (const b of l.blocks) { assert.ok(b.x >= 0 && b.x + b.w <= l.w + 1e-9, b.id + " x"); assert.ok(b.y >= 0 && b.y + b.d <= l.d + 1e-9, b.id + " y"); }
});
test("an empty room has a floor and no blocks", () => {
  const l = layoutRoom(nodes, "nothing");
  assert.equal(l.blocks.length, 0); assert.ok(l.w > 0 && l.d > 0);
});
