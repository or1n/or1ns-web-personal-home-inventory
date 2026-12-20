// Lays one room out as blocks for the 3D view. Pure rules, no page code: furniture sits on a grid on the floor, boxes sit on top of what holds
// them (nested boxes stack), boxes straight in the room stand in a row along the front. Sizes are in grid units.
export const CELL_W = 6, CELL_D = 5;
const BOX = 1.4;

/** @param {{ id: string, parent: string | null, kind: string, name: string, total?: number }[]} nodes @param {string} roomId
 *  @returns {{ w: number, d: number, blocks: { id: string, kind: string, name: string, total: number, x: number, y: number, z: number, w: number, d: number, h: number }[] }} */
export function layoutRoom(nodes, roomId) {
  const kids = (id) => nodes.filter((n) => n.parent === id).sort((a, b) => a.name.localeCompare(b.name));
  const furniture = kids(roomId).filter((n) => n.kind === "furniture");
  const loose = kids(roomId).filter((n) => n.kind === "container");
  const cols = Math.max(1, Math.ceil(Math.sqrt(furniture.length || 1))), rows = Math.max(1, Math.ceil(furniture.length / cols));
  const blocks = [];
  const put = (n, x, y, z, w, d, h) => { const b = { id: n.id, kind: n.kind, name: n.name, total: n.total ?? 0, x, y, z, w, d, h }; blocks.push(b); return b; };
  /** Boxes on top of a block: a grid of small cubes on its top face; each box's own boxes stack on it (a little smaller, up to 4 levels). */
  const stack = (parent, host, depth) => {
    const list = kids(parent.id).filter((n) => n.kind === "container");
    const size = BOX * Math.pow(0.78, depth), perRow = Math.max(1, Math.floor(host.w / (size + 0.3)));
    list.forEach((n, i) => {
      const cx = host.x + 0.25 + (i % perRow) * (size + 0.3), cy = host.y + 0.25 + Math.floor(i / perRow) * (size + 0.3);
      const b = put(n, cx, cy, host.z + host.h, size, size, size * 0.85);
      if (depth < 4) stack(n, b, depth + 1);
    });
  };
  furniture.forEach((f, i) => {
    const b = put(f, 0.5 + (i % cols) * CELL_W, 0.5 + Math.floor(i / cols) * CELL_D, 0, CELL_W - 1.2, CELL_D - 2.2, 2);
    stack(f, b, 0);
  });
  const frontY = rows * CELL_D + 0.5;
  loose.forEach((n, i) => { const b = put(n, 0.5 + i * (BOX + 0.6), frontY, 0, BOX, BOX, BOX * 0.85); stack(n, b, 1); });
  return { w: cols * CELL_W + 1, d: rows * CELL_D + (loose.length ? BOX + 1.5 : 1), blocks };
}
