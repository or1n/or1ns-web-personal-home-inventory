// A fresh clone has no saved home: the example profile is the default; once "main" has data it is the default.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStore } from "../lib/store.mjs";

test("default profile: jane-doe on a fresh store, main once it has data", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hi-default-"));
  try {
    const store = createStore({ dir });
    assert.equal(store.defaultProfile(), "jane-doe");
    await store.mutate("main", () => ({}));
    assert.equal(store.defaultProfile(), "main");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
