// Home Inventory storage: one versioned JSON file per profile and a photos folder next to it, inside the Personal user data folder
// (shared/node/userdir.mjs decides where that is). Writes go one at a time, atomically, with one backup copy a day.
import { join } from "node:path";
import { existsSync } from "node:fs";
import { mkdir, copyFile, readdir, readFile, writeFile, rm, stat } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { readVersioned, writeVersioned } from "../../../shared/node/versioned-json.mjs";
import { userDataDir } from "../../../shared/node/userdir.mjs";
import { SCHEMA, emptyData } from "./model.mjs";

export const PROFILE_RE = /^[a-z0-9][a-z0-9-]{0,30}$/;
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
export const PHOTO_BODY_LIMIT = Math.ceil(PHOTO_MAX_BYTES * 4 / 3) + 1024;
export const KEEP_BACKUPS = 30;
const MIGRATIONS = {};   // migrations[n] turns version n data into n + 1; none yet

/** What kind of picture these bytes are, from the first bytes (never from what the browser says). */
export function photoKind(buf) {
  if (buf.length > 12 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: "png", type: "image/png" };
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: "jpg", type: "image/jpeg" };
  if (buf.length > 12 && buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return { ext: "webp", type: "image/webp" };
  return null;
}
export const TYPE_OF = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };

export function createStore({ dir = userDataDir({ suite: "PersonalSuite", app: "home-inventory" }) } = {}) {
  const base = (p) => (p === "main" ? dir : join(dir, "profiles", p));
  const file = (p) => join(base(p), "home-inventory.json");
  const photos = (p) => join(base(p), "photos");
  let queue = Promise.resolve();
  const serial = (fn) => { const r = queue.then(fn, fn); queue = r.catch(() => {}); return r; };
  const read = (p) => readVersioned(file(p), { schema: SCHEMA, migrations: MIGRATIONS, fallback: emptyData() });

  const backups = (p) => join(base(p), "backups");
  const backupFiles = async (p) => (await readdir(backups(p)).catch(() => [])).filter((f) => /^home-inventory-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  /** Every picture a kept backup still names, so a restored backup is complete. */
  async function backedUpPhotos(p) {
    const names = new Set();
    for (const f of await backupFiles(p)) {
      const text = await readFile(join(backups(p), f), "utf8").catch(() => "");
      for (const m of text.matchAll(/"photo":\s*"([^"]+)"/g)) names.add(m[1]);
    }
    return names;
  }

  return {
    dir, read,
    hasData: (p) => existsSync(file(p)),
    /** No ?profile=: "main" (your own home) when it has data, else the shipped example profile, so a fresh clone needs no real data. */
    defaultProfile: () => (existsSync(file("main")) ? "main" : "jane-doe"),
    async profiles() {
      const dirs = await readdir(join(dir, "profiles"), { withFileTypes: true }).catch(() => []);
      return ["main", ...dirs.filter((d) => d.isDirectory() && PROFILE_RE.test(d.name)).map((d) => d.name).sort()];
    },
    /** Runs fn(data) on the stored data. fn returns { error } (nothing is saved) or a result; the data it changed is saved. */
    mutate: (p, fn) => serial(async () => {
      const data = read(p);
      const out = await fn(data);
      if (out?.error) return out;
      await mkdir(backups(p), { recursive: true });
      const copy = join(backups(p), `home-inventory-${new Date().toISOString().slice(0, 10)}.json`);
      if (!(await stat(copy).catch(() => null)) && (await stat(file(p)).catch(() => null))) {
        await copyFile(file(p), copy);
        for (const old of (await backupFiles(p)).slice(0, -KEEP_BACKUPS)) await rm(join(backups(p), old), { force: true });
      }
      await writeVersioned(file(p), data, SCHEMA);
      return out ?? {};
    }),
    async savePhoto(p, buf) {
      const kind = photoKind(buf);
      if (!kind) return { error: "Only PNG, JPEG or WebP pictures are accepted" };
      if (buf.length > PHOTO_MAX_BYTES) return { error: `The picture is bigger than ${PHOTO_MAX_BYTES / 1024 / 1024} MB` };
      await mkdir(photos(p), { recursive: true });
      const name = `${randomBytes(8).toString("hex")}.${kind.ext}`;
      await writeFile(join(photos(p), name), buf);
      return { photo: name };
    },
    async readPhoto(p, name) { try { return await readFile(join(photos(p), name)); } catch { return null; } },
    async dropPhoto(p, name) { if (!(await backedUpPhotos(p)).has(name)) await rm(join(photos(p), name), { force: true }); },
    /** Removes pictures nobody uses (uploaded, never attached) that are over a day old (a form may still hold them). */
    async sweepPhotos(p) {
      const data = read(p), used = await backedUpPhotos(p);
      for (const x of [...data.nodes, ...data.items]) if (x.photo) used.add(x.photo);
      for (const f of await readdir(photos(p)).catch(() => [])) {
        if (used.has(f)) continue;
        const s = await stat(join(photos(p), f)).catch(() => null);
        if (s && Date.now() - s.mtimeMs > 24 * 3600e3) await rm(join(photos(p), f), { force: true });
      }
    },
    async makeProfile(name) {
      if ((await this.profiles()).includes(name)) return { error: "That profile exists", status: 409 };
      await this.mutate(name, () => ({}));
      return { name };
    },
  };
}
