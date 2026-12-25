import { test } from "node:test";
import assert from "node:assert/strict";
import { holds } from "../js/holds.mjs";
import { search, misplaced } from "../lib/model.mjs";

const node = (id, parent, kind, name, purpose = []) => ({ id, parent, kind, name, location: "", tags: [], purpose, photo: null, note: "" });

test("deleting a place counts everything below it", () => {
  const nodes = [{ id: "r", parent: null, total: 7 }, { id: "f", parent: "r", total: 5 }, { id: "b", parent: "f", total: 2 }];
  assert.deepEqual(holds(nodes, "r"), { places: 2, things: 7 });
  assert.deepEqual(holds(nodes, "b"), { places: 0, things: 2 });
});

test("accented and non-Latin names are found", () => {
  const data = { nodes: [node("r", null, "room", "Café"), node("b", "r", "container", "Коробка")], items: [] };
  assert.equal(search(data, "café")[0].id, "r");
  assert.equal(search(data, "коробка")[0].id, "b");
});

test("misplaced stays quick at the allowed limits and still finds the better box", () => {
  const nodes = [node("r", null, "room", "Room"), node("a", "r", "container", "Alpha", ["tools"]), node("c", "r", "container", "Cables", ["cables"])];
  for (let i = 0; i < 1997; i++) nodes.push(node(`n${i}`, "r", "container", `Box ${i}`));
  const items = Array.from({ length: 20000 }, (_, i) => ({ id: `i${i}`, node: "a", name: `usb charger ${i % 50}`, tags: [] }));
  const t = Date.now();
  const out = misplaced({ nodes, items });
  assert.equal(out[0].to.id, "c");
  assert.ok(Date.now() - t < 3000, `took ${Date.now() - t} ms`);
});
