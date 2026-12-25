// Home Inventory: part of the Personal suite, served at /home-inventory/ on the suite's port (personal/tray/server.mjs mounts `handler`).
// Rooms, furniture and containers as a tree, things with photos and tags, "where is my X", moving things, labels with QR codes.
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { shield } from "../../shared/node/guard.mjs";
import { guard, makeSend } from "../../shared/node/http.mjs";
import { serveAppFile } from "../../shared/node/asset-links.mjs";
import { createStore } from "./lib/store.mjs";
import { createRoutes, seedDemo } from "./lib/routes.mjs";

const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)));
const SHARED = resolve(ROOT, "..", "..", "shared");
const HEADER = "x-home-inventory-app";
const fallbackSend = makeSend();

/** @param {{ store?: ReturnType<typeof createStore> }} [o] */
export function createHandler({ store = createStore() } = {}) {
  const routes = createRoutes(store);
  const seeded = seedDemo(store).catch((e) => console.error("home-inventory demo profile:", e?.message));
  return async function handler(req, res) {
    if (shield(req, res)) return;
    const send = req.suite?.send ?? fallbackSend;
    try {
      const blocked = guard(req, { port: req.socket.localPort, header: HEADER });
      if (blocked) return send(req, res, 403, { error: blocked });
      const url = new URL(req.url, "http://x");
      let path; try { path = decodeURIComponent(url.pathname); } catch { return send(req, res, 400, { error: "Bad address" }); }
      if (path.includes("\0") || path.split("/").includes("..")) return send(req, res, 400, { error: "Bad address" });
      if (path.startsWith("/api/")) {
        await seeded;
        if (await routes.dispatch(req, res, path, { send, url })) return;
        return send(req, res, 404, { error: "Not found" });
      }
      if (req.method !== "GET" && req.method !== "HEAD") return send(req, res, 405, "Method not allowed", "text/plain; charset=utf-8");
      let rel = path.replace(/^\/+/, "");
      if (!rel || rel.endsWith("/")) rel += "index.html";
      if (/^(lib|tests|docs|data)\//.test(rel) || /^(server\.mjs|package(-lock)?\.json|VERSION|LICENSE|README\.md)$/.test(rel) || /^Start /.test(rel)) return send(req, res, 404, "Not found", "text/plain; charset=utf-8");
      return await serveAppFile(req, res, ROOT, rel, SHARED);
    } catch (e) {
      if (e?.code === "ENOENT") return send(req, res, 404, "Not found", "text/plain; charset=utf-8");
      req.suite?.log?.error?.(`${req.method} ${req.url} failed`, { src: "home-inventory", err: e });
      return send(req, res, e?.status || 500, { error: e?.status ? e.message : "Something went wrong on the server; it is in the log." });
    }
  };
}
let instance = null;
/** The suite mounts this; the store (and the example profile) is made on the first request, not on import. */
export const handler = (req, res) => (instance ??= createHandler())(req, res);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log("Home Inventory runs inside the Personal suite: start personal/tray/Start Personal.cmd, then open the Personal suite at /home-inventory/");
  process.exit(1);
}
