import type { Edge, Node } from "reactflow";

// Pure layout for FamilyTreeCanvas — kept React-free so
// scripts/check-tree-layout.ts can run it under plain node.

// A portrait card: an oval photo frame with a name/year plate under it.
export const NODE_WIDTH = 132;
export const NODE_HEIGHT = 216;
export const CAPTION_HEIGHT = 54;
// The main root couple (the viewed tree's founders) gets portraits 75% bigger
// than the normal oval (217×273) and matching 75%-bigger caption type; each
// name block matches its portrait's width and the pair joins under the seam.
export const BIG_WIDTH = 217;
export const BIG_CAPTION_HEIGHT = 95; // 54 × 1.75
export const BIG_HEIGHT = 374; // 273 portrait + 6 gap + 95 caption
const LEVEL_GAP = 90; // between generation bands
const GAP = 32; // between cards and columns in a row
const GROUP_GAP = 60; // extra space between unrelated trees
// Partners' cards touch; their caption plates join and the rings sit on the seam.
const COUPLE_GAP = 0;
// Registers this deep or shallower open fully; deeper ones open on this
// many generations until the viewer reveals more, one at a time.
const SHOW_ALL_UP_TO = 2;
const DEEP_START = 2;

// Subset of Doc<"people"> the canvas needs — structurally compatible with the
// Convex type so the page can pass its query results straight through.
export type Person = {
  _id: string;
  name: string;
  sex?: "male" | "female";
  birthYear?: number;
  deathYear?: number;
  fatherId?: string | null;
  motherId?: string | null;
  partnerId?: string | null;
  imageUrl?: string;
};

export type PersonNodeData = {
  person: Person;
  focused: boolean;
  // Descendants hidden below the generations shown, on the card their line leaves.
  hidden?: number;
  // Side the riding partner sits on, so the pair's caption plates join up.
  partner?: "left" | "right";
  // Main root couple: 75%-bigger portrait with a matching-width name block.
  large?: boolean;
};

// Where child lines bend: halfway between the parent cards and the child row.
const gapBusY = (parentY: number, parentHeight: number, childY: number) =>
  (parentY + parentHeight + childY) / 2;

export function buildLayout(
  all: Person[],
  focusId: string | null,
  // People from other registers: a line that continues among them stays folded
  // until the viewer steps down to it or opens the branch.
  badge: Map<string, string>,
  // Generations shown; unset picks a default from the register's depth.
  generationsShown?: number,
  // People whose whole line below is revealed, whatever the generations shown.
  opened: Set<string> = new Set(),
  // Wrapped 16:9 tiers instead of one long horizontal row.
  wrap = false,
): { nodes: Node[]; edges: Edge[]; total: number; shown: number } {
  const byId = new Map(all.map((p) => [p._id, p]));
  const kids = new Map<string, Person[]>();
  const partnerOf = new Map<string, string>();
  for (const p of all) {
    for (const parent of [p.fatherId, p.motherId]) {
      if (parent) kids.set(parent, [...(kids.get(parent) ?? []), p]);
    }
    if (p.partnerId && byId.has(p.partnerId)) {
      partnerOf.set(p._id, p.partnerId);
      if (!partnerOf.has(p.partnerId)) partnerOf.set(p.partnerId, p._id);
    }
  }
  // Only parents on this tree count: someone whose parents are recorded in
  // another register starts a line here, like a founder.
  const hasParents = (p: Person) =>
    byId.has(p.fatherId ?? "") || byId.has(p.motherId ?? "");
  const partner = (p: Person) => byId.get(partnerOf.get(p._id) ?? "");
  // Married-in: no recorded parents but a partner who has them. They take
  // the partner's row instead of row 0, so their children don't collapse up.
  const marriedIn = all.filter((p) => {
    const q = partner(p);
    return !hasParents(p) && !!q && hasParents(q);
  });
  const isMarriedIn = new Set(marriedIn.map((p) => p._id));

  // Breadth-first generations from true roots, then from married-in people
  // once their partner's row is known (repeat for chains of them).
  const gen = new Map<string, number>();
  const queue: string[] = [];
  let head = 0;
  const seed = (id: string, g: number) => {
    if (gen.has(id)) return false;
    gen.set(id, g);
    queue.push(id);
    return true;
  };
  const walk = () => {
    while (head < queue.length) {
      const id = queue[head++];
      for (const c of kids.get(id) ?? []) seed(c._id, gen.get(id)! + 1);
    }
  };
  for (const p of all)
    if (!hasParents(p) && !isMarriedIn.has(p._id)) seed(p._id, 0);
  walk();
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const p of marriedIn) {
      const g = gen.get(partnerOf.get(p._id)!);
      if (g !== undefined && seed(p._id, g)) progressed = true;
    }
    walk();
  }
  // People unreachable from a root (broken/cyclic links) stay visible on row 0.
  for (const p of all) if (!gen.has(p._id)) gen.set(p._id, 0);

  const byAge = (a: Person, b: Person) =>
    (a.birthYear ?? 9999) - (b.birthYear ?? 9999) ||
    a.name.localeCompare(b.name) ||
    (a._id < b._id ? -1 : 1);
  // A parentless person rides with their partner in the same row
  // (married-in and cross-register spouses; founding couples, elder first).
  const rides = (p: Person) => {
    const q = partner(p);
    return (
      !!q &&
      !hasParents(p) &&
      gen.get(q._id) === gen.get(p._id) &&
      (hasParents(q) ||
        badge.has(p._id) ||
        (!badge.has(q._id) && byAge(q, p) < 0))
    );
  };
  // A couple is two cards side by side, joined by rings between them.
  const riderOf = (lead: Person) => {
    const q = partner(lead);
    return q && rides(q) ? q : undefined;
  };
  const unionId = (a: string, b: string) => `u:${[a, b].sort().join(":")}`;

  // Family units: a lead plus their riding partner. Each unit hangs under the
  // parent one generation up (father first), so units form a forest.
  const attach = (p: Person) =>
    [p.fatherId, p.motherId]
      .map((id) => byId.get(id ?? ""))
      .find((q) => q && gen.get(q._id) === gen.get(p._id)! - 1);
  const leadOf = (p: Person) => (rides(p) ? partner(p)! : p);
  // Key for where a child's line starts: the couple's union when both
  // recorded parents are that couple, otherwise the attached parent.
  const sourceOf = (p: Person) => {
    const a = attach(p)!;
    const lead = leadOf(a);
    const r = riderOf(lead);
    const ps = [p.fatherId, p.motherId];
    return r && ps.includes(lead._id) && ps.includes(r._id)
      ? unionId(lead._id, r._id)
      : a._id;
  };

  const roots: Person[] = [];
  const under = new Map<string, Person[]>();
  for (const p of all) {
    if (rides(p)) continue;
    const a = attach(p);
    if (a) under.set(leadOf(a)._id, [...(under.get(leadOf(a)._id) ?? []), p]);
    else roots.push(p);
  }

  // Generations below the ones shown are hidden, except along the way down
  // to the focused person, so picking anyone always puts them on screen.
  const focusPath = new Set<string>();
  for (let p = byId.get(focusId ?? ""); p; ) {
    const a = attach(leadOf(p));
    p = a && leadOf(a);
    if (p) focusPath.add(p._id);
  }
  // The stepper counts every generation connected to this register, including
  // descendants recorded elsewhere, so + reveals them one generation at a time.
  const total = Math.max(0, ...all.map((p) => gen.get(p._id)!)) + 1;
  const generations =
    generationsShown ?? (total <= SHOW_ALL_UP_TO ? total : DEEP_START);
  const hasBranch = (lead: Person) => !!under.get(lead._id)?.length;
  // Revealed if this unit or any unit above it was opened (lead or spouse).
  const revealed = (lead: Person | undefined): boolean => {
    for (let p = lead; p; ) {
      if (opened.has(p._id) || opened.has(riderOf(p)?._id ?? "")) return true;
      const a = attach(p);
      p = a && leadOf(a);
    }
    return false;
  };
  const folded = (lead: Person) =>
    hasBranch(lead) &&
    !focusPath.has(lead._id) &&
    gen.get(lead._id)! >= generations - 1 &&
    !revealed(lead);
  const hidden = (lead: Person): number =>
    (under.get(lead._id) ?? []).reduce(
      (n, k) => n + (riderOf(k) ? 2 : 1) + hidden(k),
      0,
    );
  // A unit's children left to right, eldest first; each is its own column.
  const childrenOf = (lead: Person): Person[] =>
    folded(lead) ? [] : [...(under.get(lead._id) ?? [])].sort(byAge);

  roots.sort(byAge);
  // The viewed tree's main couple: the eldest root unit that is a couple.
  const mainLead = roots.find((r) => riderOf(r));
  const mainRider = mainLead && riderOf(mainLead);
  const large = (p: Person) =>
    !!mainLead && (p._id === mainLead._id || p._id === mainRider?._id);
  const cardW = (p: Person) => (large(p) ? BIG_WIDTH : NODE_WIDTH);
  const cardH = (p: Person) => (large(p) ? BIG_HEIGHT : NODE_HEIGHT);
  const captionH = (p: Person) =>
    large(p) ? BIG_CAPTION_HEIGHT : CAPTION_HEIGHT;

  const width = new Map<string, number>();
  const pos = new Map<string, { x: number; y: number }>();
  const extraNodes: Node[] = [];
  const extraEdges: Edge[] = [];
  const wrappedChildren = new Set<string>();
  const unionPoint = (id: string, x: number, y: number): Node => ({
    id,
    type: "union",
    position: { x, y },
    data: {},
    selectable: false,
    focusable: false,
    zIndex: 1,
  });
  // Rail waypoints carry handles only — no ring image.
  const junction = (id: string, x: number, y: number): Node => ({
    id,
    type: "junction",
    position: { x, y },
    data: {},
    selectable: false,
    focusable: false,
  });

  if (!wrap) {
    // Bottom-up widths (growing each generation band to fit its cards as we
    // go), then top-down placement. Children are centred under the point their
    // line leaves the unit: the union of a couple, or a single card's middle.
    // reach = unit's extent each side of it.
    const reach = (lead: Person): [number, number] => {
      const w = cardW(lead);
      return !riderOf(lead)
        ? [w / 2, w / 2]
        : [w + COUPLE_GAP / 2, w + COUPLE_GAP / 2];
    };
    const rowWidth = (ws: number[]) =>
      ws.length ? ws.reduce((s, w) => s + w, 0) + GAP * (ws.length - 1) : 0;
    const anchorAt = new Map<string, number>(); // line point, from the block's left
    const bandHeight = new Map<number, number>();
    const grow = (g: number, h: number) =>
      bandHeight.set(g, Math.max(bandHeight.get(g) ?? 0, h));
    const measure = (lead: Person): number => {
      const g = gen.get(lead._id)!;
      grow(g, cardH(lead));
      const row = childrenOf(lead);
      for (const c of row) measure(c);
      const half = rowWidth(row.map((c) => width.get(c._id)!)) / 2;
      const [l, r] = reach(lead);
      anchorAt.set(lead._id, Math.max(l, half));
      width.set(lead._id, Math.max(l, half) + Math.max(r, half));
      return width.get(lead._id)!;
    };
    roots.forEach(measure);
    const bandTop = new Map<number, number>();
    let top = 0;
    for (const g of [...bandHeight.keys()].sort((a, b) => a - b)) {
      bandTop.set(g, top);
      top += bandHeight.get(g)! + LEVEL_GAP;
    }
    const place = (lead: Person, left: number) => {
      const row = childrenOf(lead);
      const g = gen.get(lead._id)!;
      const a = left + anchorAt.get(lead._id)!;
      const y = bandTop.get(g)!;
      const rider = riderOf(lead);
      const w = cardW(lead);
      if (rider) {
        pos.set(lead._id, { x: a - w - COUPLE_GAP / 2, y });
        pos.set(rider._id, { x: a + COUPLE_GAP / 2, y });
      } else pos.set(lead._id, { x: a - w / 2, y });
      let cx = a - rowWidth(row.map((c) => width.get(c._id)!)) / 2;
      for (const c of row) {
        place(c, cx);
        cx += width.get(c._id)! + GAP;
      }
    };
    let cursor = 0;
    for (const r of roots) {
      place(r, cursor);
      cursor += width.get(r._id)! + GAP + GROUP_GAP;
    }
  } else {
    // Wrapped tiers: wide sibling rows split into left/right chunks around a
    // central trunk, stacked in tiers so lines never cross cards. Try several
    // widths and pick the one closest to 16:9 with the fewest wraps.
    const TRUNK_GAP = 28;
    const TARGET = 16 / 9;
    const run = (maxRow: number) => {
      pos.clear();
      extraNodes.length = 0;
      extraEdges.length = 0;
      wrappedChildren.clear();
      const info = new Map<
        string,
        { tiers: [Person[], Person[]][]; w: number; h: number }
      >();
      const span = (lead: Person) => {
        const w = cardW(lead);
        return !riderOf(lead) ? w : w * 2 + COUPLE_GAP;
      };
      const rowW = (row: Person[]) =>
        row.reduce((n, c, i) => n + info.get(c._id)!.w + (i ? GAP : 0), 0);
      const rowH = (row: Person[]) =>
        Math.max(0, ...row.map((c) => info.get(c._id)!.h));
      const cap = maxRow / 2 - TRUNK_GAP;
      const chunkOf = (row: Person[]): Person[][] => {
        const chunks: Person[][] = [];
        let cur: Person[] = [];
        let w = 0;
        for (const c of row) {
          const sw = info.get(c._id)!.w;
          if (cur.length && w + GAP + sw > cap) {
            chunks.push(cur);
            cur = [];
            w = 0;
          }
          cur.push(c);
          w += (cur.length > 1 ? GAP : 0) + sw;
        }
        if (cur.length) chunks.push(cur);
        return chunks;
      };
      const tiersOf = (row: Person[]): [Person[], Person[]][] => {
        const chunks = chunkOf(row);
        if (chunks.length <= 2) return row.length ? [[row, []]] : [];
        // Redistribute each adjacent pair so its two chunks sit balanced on
        // either side of the trunk (keeping sibling order and the row cap).
        for (let i = 0; i + 1 < chunks.length; i += 2) {
          const combined = [...chunks[i], ...chunks[i + 1]];
          let split = chunks[i].length;
          let best = Math.abs(rowW(chunks[i]) - rowW(chunks[i + 1]));
          for (let s = 1; s < combined.length; s++) {
            const left = combined.slice(0, s);
            const right = combined.slice(s);
            const lw = rowW(left);
            const rw = rowW(right);
            if (lw > cap || rw > cap) continue;
            const diff = Math.abs(lw - rw);
            if (diff < best) {
              best = diff;
              split = s;
            }
          }
          chunks[i] = combined.slice(0, split);
          chunks[i + 1] = combined.slice(split);
        }
        const tiers: [Person[], Person[]][] = [];
        for (let i = 0; i < chunks.length; i += 2)
          tiers.push([chunks[i], chunks[i + 1] ?? []]);
        return tiers;
      };
      const measure = (lead: Person): { w: number; h: number } => {
        const row = childrenOf(lead);
        for (const c of row) measure(c);
        const tiers = tiersOf(row);
        const wrapped = tiers.length > 1;
        let h = cardH(lead);
        let childW = 0;
        for (const [left, right] of tiers) {
          // Two-sided tiers reserve the same width on both sides of the trunk;
          // a one-sided leftover tier sits centered under the trunk instead.
          childW = Math.max(
            childW,
            wrapped && right.length
              ? 2 * (TRUNK_GAP + Math.max(rowW(left), rowW(right)))
              : rowW(left),
          );
          h += LEVEL_GAP + Math.max(rowH(left), rowH(right));
        }
        const w = Math.max(span(lead), childW);
        info.set(lead._id, { tiers, w, h });
        return { w, h };
      };
      const place = (lead: Person, left: number, y: number) => {
        const meta = info.get(lead._id)!;
        const wrapped = meta.tiers.length > 1;
        const trunkX = left + meta.w / 2;
        const rider = riderOf(lead);
        const w = cardW(lead);
        if (rider) {
          pos.set(lead._id, { x: trunkX - w - COUPLE_GAP / 2, y });
          pos.set(rider._id, { x: trunkX + COUPLE_GAP / 2, y });
        } else pos.set(lead._id, { x: trunkX - w / 2, y });
        const exit = rider ? unionId(lead._id, rider._id) : lead._id;
        let cy = y + cardH(lead) + LEVEL_GAP;
        let prevRail = "";
        for (const [leftSlots, rightSlots] of meta.tiers) {
          const chH = Math.max(rowH(leftSlots), rowH(rightSlots));
          if (!wrapped) {
            let cx = trunkX - rowW(leftSlots) / 2;
            for (const c of leftSlots) {
              place(c, cx, cy);
              cx += info.get(c._id)!.w + GAP;
            }
          } else {
            const rail = `r:${lead._id}:${Math.round(cy)}`;
            const railY = cy - LEVEL_GAP / 2;
            extraNodes.push(junction(rail, trunkX, railY));
            extraEdges.push({
              id: prevRail ? `s:${lead._id}:${rail}` : `s:${lead._id}`,
              source: prevRail || exit,
              target: rail,
              type: "straight",
            });
            prevRail = rail;
            const centered = !rightSlots.length;
            let cx = centered
              ? trunkX - rowW(leftSlots) / 2
              : trunkX - TRUNK_GAP - rowW(leftSlots);
            for (const c of leftSlots) {
              wrappedChildren.add(c._id);
              extraEdges.push({
                id: `b:${lead._id}:${c._id}`,
                source: rail,
                target: c._id,
                type: "tree",
                data: { busY: railY },
              });
              place(c, cx, cy);
              cx += info.get(c._id)!.w + GAP;
            }
            if (!centered) {
              cx = trunkX + TRUNK_GAP;
              for (const c of rightSlots) {
                wrappedChildren.add(c._id);
                extraEdges.push({
                  id: `b:${lead._id}:${c._id}`,
                  source: rail,
                  target: c._id,
                  type: "tree",
                  data: { busY: railY },
                });
                place(c, cx, cy);
                cx += info.get(c._id)!.w + GAP;
              }
            }
          }
          cy += LEVEL_GAP + chH;
        }
      };
      let cursor = 0;
      for (const r of roots) {
        const m = measure(r);
        place(r, cursor, 0);
        cursor += m.w + GAP + GROUP_GAP;
      }
      let minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity;
      for (const [id, p] of pos) {
        const person = byId.get(id)!;
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x + cardW(person));
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y + cardH(person));
      }
      const ratio = maxY > minY ? (maxX - minX) / (maxY - minY) : 99;
      return { ratio, wraps: extraNodes.length };
    };
    let best = { score: Infinity, maxRow: 0 };
    for (let maxRow = 1000; maxRow <= 9000; maxRow += 200) {
      const { ratio, wraps } = run(maxRow);
      const score = Math.abs(ratio - TARGET) + wraps * 0.001;
      if (score < best.score) best = { score, maxRow };
    }
    run(best.maxRow);
  }

  const shown = all.filter((p) => pos.has(p._id));
  const nodes: Node[] = shown.map((p) => {
    const lead = leadOf(p);
    return {
      id: p._id,
      type: "person",
      position: pos.get(p._id)!,
      data: {
        person: p,
        focused: p._id === focusId,
        hidden: lead === p && folded(lead) ? hidden(lead) : 0,
        partner: riderOf(p) ? "right" : rides(p) ? "left" : undefined,
        large: large(p),
      } satisfies PersonNodeData,
    };
  });

  // Line between partners left to right; a couple's union point on the seam of
  // their caption plates shows the rings and carries the line to their
  // children. Partners apart without a union point (e.g. married cousins) get
  // a ⚭ label instead; touching couples need no line between them.
  const edges: Edge[] = [];
  for (const [a, b] of partnerOf) {
    if (a > b || !pos.has(a) || !pos.has(b)) continue;
    const [l, r] = pos.get(a)!.x <= pos.get(b)!.x ? [a, b] : [b, a];
    const united =
      riderOf(byId.get(l)!)?._id === r || riderOf(byId.get(r)!)?._id === l;
    edges.push({
      id: `m:${l}:${r}`,
      source: l,
      target: r,
      sourceHandle: "r",
      targetHandle: "l",
      type: "straight",
      label: united ? undefined : "⚭",
      hidden: united,
    });
  }
  for (const p of shown) {
    const rider = riderOf(p);
    if (!rider) continue;
    const { x, y } = pos.get(p._id)!;
    nodes.push(
      unionPoint(
        unionId(p._id, rider._id),
        x + cardW(p) + COUPLE_GAP / 2,
        y + cardH(p) - captionH(p) / 2,
      ),
    );
  }
  const direct = (id: string, p: Person) =>
    edges.push({
      id: `c:${id}:${p._id}`,
      source: id,
      target: p._id,
      type: "tree",
      data: {
        busY: gapBusY(
          pos.get(id)!.y,
          cardH(byId.get(id)!),
          pos.get(p._id)!.y,
        ),
      },
    });
  for (const p of shown) {
    const a = attach(p);
    const parents = [p.fatherId, p.motherId].filter(
      (id): id is string => !!id && pos.has(id),
    );
    if (wrappedChildren.has(p._id)) continue; // fed by a wrapped tier's spine
    if (!a) {
      // Broken or cyclic links: still show each recorded parent.
      parents.forEach((id) => direct(id, p));
      continue;
    }
    const source = sourceOf(p);
    edges.push({
      id: `c:${p._id}`,
      source,
      target: p._id,
      type: "tree",
      data: {
        busY: gapBusY(
          pos.get(a._id)!.y,
          cardH(byId.get(a._id)!),
          pos.get(p._id)!.y,
        ),
      },
    });
    // shortcut: a second parent outside the attached couple (e.g. cousins who
    // married) gets a direct line that may cross other families.
    parents
      .filter((id) => id !== a._id && !source.includes(id))
      .forEach((id) => direct(id, p));
  }

  return {
    nodes: [...nodes, ...extraNodes],
    edges: [...edges, ...extraEdges],
    total,
    shown: Math.min(generations, total),
  };
}
