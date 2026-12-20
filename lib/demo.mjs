// Made-up example home for "jane-doe": a small flat with invented things and no real details. Written once so there is something to look at.
import { deflateSync } from "node:zlib";
import { newId } from "./model.mjs";

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const t = Buffer.from(type), len = Buffer.alloc(4), c = Buffer.alloc(4); len.writeUInt32BE(data.length); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, c]); };
/** A small flat-colour picture (PNG) for the example boxes. @param {[number, number, number]} rgb */
export function demoPhoto(rgb, w = 96, h = 72) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3, g = 0.75 + 0.25 * (y / h); raw[o] = rgb[0] * g; raw[o + 1] = rgb[1] * g; raw[o + 2] = rgb[2] * g; } }
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** @param {(rgb: [number, number, number]) => Promise<string>} [photo] saves a picture and returns its file name */
export async function demoData(photo = async () => null) {
  const n = (kind, name, parent, extra = {}) => ({ id: newId(), kind, name, parent: parent?.id ?? null, location: "", tags: [], purpose: [], photo: null, note: "", ...extra });
  const hall = n("room", "Hallway"), living = n("room", "Living room"), study = n("room", "Study"), kitchen = n("room", "Kitchen");
  const shoes = n("furniture", "Shoe rack", hall), sofa = n("furniture", "Sideboard", living, { location: "Under the window" });
  const desk = n("furniture", "Desk", study), shelf = n("furniture", "Bookshelf", study, { location: "Left wall" }), cupboard = n("furniture", "Tall cupboard", kitchen);
  const cableBox = n("container", "Cable box (blue)", shelf, { purpose: ["cables", "chargers"], tags: ["blue", "label A1"], photo: await photo([60, 100, 200]) });
  const toolBox = n("container", "Tool box", sofa, { purpose: ["tools", "screws"], tags: ["red"], photo: await photo([200, 70, 60]) });
  const docBox = n("container", "Documents box", desk, { purpose: ["documents", "papers"], tags: ["grey"], photo: await photo([120, 120, 130]) });
  const drawer = n("container", "Top drawer", desk, { purpose: ["pens", "stationery"] });
  const baking = n("container", "Baking crate", cupboard, { purpose: ["kitchen", "baking"], tags: ["lower shelf"] });
  const nodes = [hall, living, study, kitchen, shoes, sofa, desk, shelf, cupboard, cableBox, toolBox, docBox, drawer, baking];
  const it = (node, name, qty = 1, tags = [], note = "") => ({ id: newId(), node: node.id, name, qty, tags, photo: null, note });
  const items = [
    it(cableBox, "USB-C charger", 2, ["charger"]), it(cableBox, "HDMI cable 2 m", 1, ["cable"]), it(cableBox, "Spare phone cable", 3), it(cableBox, "Scissors", 1, ["office"], "Wrong box on purpose: it belongs in the top drawer"),
    it(toolBox, "Screwdriver set", 1, ["tools"]), it(toolBox, "Tape measure", 1), it(toolBox, "Wall plugs and screws", 40, ["screws"]), it(toolBox, "Old router", 1, ["electronics"]),
    it(docBox, "Warranty cards", 6, ["papers"]), it(docBox, "Rental contract copy", 1, ["contract"]), it(docBox, "Passport (example)", 1, ["document"]),
    it(drawer, "Pens", 12, ["stationery"]), it(drawer, "Sticky notes", 4), it(drawer, "Stapler", 1),
    it(baking, "Cake tin", 2, ["kitchen"]), it(baking, "Whisk", 1), it(shoes, "Running shoes", 1, ["sports"]), it(shoes, "Umbrella", 2),
  ];
  return { nodes, items };
}
