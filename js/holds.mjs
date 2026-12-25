// What deleting a place takes with it. DOM-free, from the tree the page already has ({ id, parent, total }).

/** @param {{ id: string, parent: string | null, total: number }[]} nodes @returns {{ places: number, things: number }} every place below it, and every thing in it or below. */
export function holds(nodes, id) {
  const below = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const n of nodes) if (n.parent && below.has(n.parent) && !below.has(n.id)) { below.add(n.id); grew = true; }
  }
  return { places: below.size - 1, things: nodes.find((n) => n.id === id)?.total ?? 0 };
}
