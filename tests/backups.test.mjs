import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStore, KEEP_BACKUPS } from "../lib/store.mjs";

test("a picture that a backup names is kept, and only the newest backups stay", async () => {
  const dir = await mkdtemp(join(tmpdir(), "hi-"));
  try {
    const store = createStore({ dir });
    await mkdir(join(dir, "backups"), { recursive: true });
    await mkdir(join(dir, "photos"), { recursive: true });
    for (let i = 1; i <= KEEP_BACKUPS + 2; i++) await writeFile(join(dir, "backups", `home-inventory-2020-01-${String(i).padStart(2, "0")}.json`), "{}");
    await writeFile(join(dir, "backups", `home-inventory-2020-01-${KEEP_BACKUPS + 2}.json`), '{"items":[{"photo": "kept.png"}]}');
    for (const f of ["kept.png", "loose.png"]) await writeFile(join(dir, "photos", f), "x");
    await store.dropPhoto("main", "kept.png");
    await store.dropPhoto("main", "loose.png");
    assert.deepEqual(await readdir(join(dir, "photos")), ["kept.png"]);
    await store.mutate("main", () => ({}));
    await store.mutate("main", () => ({}));
    assert.equal((await readdir(join(dir, "backups"))).length, KEEP_BACKUPS);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
