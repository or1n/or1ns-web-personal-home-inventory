// Home Inventory: calls to the server (relative paths, so no port is written here) and the picture preparation.
const HDR = { "Content-Type": "application/json", "x-home-inventory-app": "1" };
export const profile = new URLSearchParams(location.search).get("profile") || await fetch("api/profiles").then((r) => r.json()).then((j) => j.default || "main").catch(() => "main");
const Q = (extra = "") => `profile=${encodeURIComponent(profile)}${extra ? "&" + extra : ""}`;

/** @param {string} method @param {string} path path after "api/" with an optional query @param {unknown} [body] */
export async function call(method, path, body) {
  const [p, q = ""] = path.split("?");
  const r = await fetch(`api/${p}?${Q(q)}`, { method, headers: HDR, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `The server answered ${r.status}`), { status: r.status, requestId: r.headers.get("x-request-id") || "" });
  return j;
}
export const photoUrl = (name) => `api/photos/${name}?${Q()}`;
export const getProfiles = async () => (await (await fetch("api/profiles")).json()).profiles;
export const makeProfile = async (name) => { const r = await fetch("api/profiles", { method: "POST", headers: HDR, body: JSON.stringify({ name }) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "Could not make the profile"); return j.name; };

export const PHOTO_MAX = 2 * 1024 * 1024;
/** Picks a picture file, makes it small enough (long side 1280, JPEG) when needed, and uploads it. Returns the stored name. @param {File} file @param {(text: string) => void} [onStep] */
export async function uploadPhoto(file, onStep = (_text) => {}) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("Pick a PNG, JPEG or WebP picture");
  let blob = /** @type {Blob} */ (file);
  if (file.size > 1.2 * 1024 * 1024) {
    onStep("Making the picture smaller");
    const bmp = await createImageBitmap(file), k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d")?.drawImage(bmp, 0, 0, c.width, c.height);
    blob = await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("Could not shrink the picture"))), "image/jpeg", 0.85));
  }
  if (blob.size > PHOTO_MAX) throw new Error("The picture is still bigger than 2 MB");
  onStep("Uploading");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return (await call("POST", "photos", { data: btoa(bin) })).photo;
}
