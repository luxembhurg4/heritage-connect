// Self-check for the tree layout. Run: npm test
import assert from "node:assert/strict";
import {
  BIG_CAPTION_HEIGHT,
  BIG_HEIGHT,
  BIG_WIDTH,
  buildLayout,
  CAPTION_HEIGHT,
  NODE_HEIGHT,
  NODE_WIDTH,
  type Person,
} from "../src/components/treeLayout.ts";

const layout = (
  people: Person[],
  { badges = new Map<string, string>(), generations = undefined as number | undefined, focus = null as string | null, opened = new Set<string>(), wrap = false } = {},
) => {
  const out = buildLayout(people, focus, badges, generations, opened, wrap);
  const node = (id: string) => out.nodes.find((n) => n.id === id);
  const at = (id: string) => node(id)!.position;
  const cards = out.nodes.filter((n) => n.type === "person");
  const dims = (n: (typeof cards)[number]) =>
    (n.data as { large?: boolean }).large
      ? [BIG_WIDTH, BIG_HEIGHT]
      : [NODE_WIDTH, NODE_HEIGHT];
  for (const a of cards)
    for (const b of cards)
      if (a !== b) {
        const [aw, ah] = dims(a);
        const [bw, bh] = dims(b);
        assert.ok(
          a.position.x + aw <= b.position.x ||
            b.position.x + bw <= a.position.x ||
            a.position.y + ah <= b.position.y ||
            b.position.y + bh <= a.position.y,
          `${a.id} overlaps ${b.id}`,
        );
      }
  // Lines only arrive from above, one per child whose parent is shown.
  const lines = out.edges.filter((e) => !e.id.startsWith("m:")); // m: = between partners
  for (const p of people.filter((p) => [p.fatherId, p.motherId].some((id) => id && node(id)) && node(p._id))) {
    const into = lines.filter((e) => e.target === p._id);
    assert.equal(into.length, 1, `${p._id} has one line in`);
    assert.ok(!into.some((e) => e.targetHandle), `${p._id}'s line enters from above`);
  }
  return { ...out, node, at, lines };
};

// Founder → son → grandson; the son's wife married in with no recorded parents.
const people: Person[] = [
  { _id: "founder", name: "Founder", partnerId: null },
  { _id: "son", name: "Son", fatherId: "founder", partnerId: "wife" },
  { _id: "wife", name: "Wife", partnerId: "son" },
  { _id: "grandson", name: "Grandson", fatherId: "son", motherId: "wife" },
  // Child recorded only through the married-in mother still lands below her.
  { _id: "granddaughter", name: "Granddaughter", motherId: "wife" },
];
const { at, node, edges, lines } = layout(people, { generations: 3 });
assert.equal(at("founder").y, 0);
assert.equal(at("wife").y, at("son").y, "couples sit side by side");
assert.equal(at("wife").x - at("son").x, NODE_WIDTH, "...touching, no gap between their cards");
assert.equal(node("son")!.data.partner, "right", "left partner's plate joins on the right");
assert.equal(node("wife")!.data.partner, "left", "right partner's plate joins on the left");
const spouseEdge = edges.find((e) => e.id.startsWith("m:"))!;
assert.equal(spouseEdge.label, undefined, "the ring replaces a ⚭ label");
assert.equal(spouseEdge.hidden, true, "touching partners need no line between them");
assert.ok(at("grandson").y >= at("son").y + NODE_HEIGHT, "children start below the couple");
assert.equal(at("granddaughter").y, at("grandson").y);
assert.equal(at("grandson").x + at("granddaughter").x, at("son").x + at("wife").x, "children centred under the couple's union point");
const union = node(`u:${["son", "wife"].sort().join(":")}`)!;
assert.equal(union.position.x, at("son").x + NODE_WIDTH, "ring centred on the plate seam");
assert.equal(union.position.y, at("son").y + NODE_HEIGHT - CAPTION_HEIGHT / 2, "...at the middle of the caption row");
const unionEdges = lines.filter((e) => e.source.startsWith("u:"));
assert.ok(unionEdges.some((e) => e.target === "grandson"), "a child of both partners leaves from the union point");
assert.ok(lines.some((e) => e.source === "wife" && e.target === "granddaughter"), "a child recorded under one partner leaves from that card");
for (const e of unionEdges) {
  assert.equal(e.type, "tree", "child lines use the bus router");
  const child = at(e.target)!;
  assert.equal(
    (e.data as { busY: number }).busY,
    (at("son").y + NODE_HEIGHT + child.y) / 2,
    "the line turns halfway between parent and child",
  );
}

// Founders stay side by side; unmarried, childless siblings share one box;
// a married one gets a column of their own.
const famPeople: Person[] = [
  { _id: "a", name: "A", partnerId: "b", birthYear: 1900 },
  { _id: "b", name: "B", partnerId: "a", birthYear: 1901 },
  { _id: "m", name: "M", fatherId: "a", motherId: "b", partnerId: "ms", birthYear: 1919 },
  { _id: "ms", name: "MS", partnerId: "m" },
  { _id: "c1", name: "C1", fatherId: "a", motherId: "b", birthYear: 1920 },
  { _id: "c2", name: "C2", fatherId: "a", motherId: "b", birthYear: 1922 },
  { _id: "c3", name: "C3", fatherId: "a", motherId: "b", birthYear: 1925 },
];
const fam = layout(famPeople);
assert.equal(fam.at("b").y, fam.at("a").y, "founders side by side");
assert.equal(fam.at("b").x - fam.at("a").x, BIG_WIDTH, "main couple cards still touch at the seam");
assert.equal(fam.node("a")!.data.large, true, "main couple portrait is enlarged");
assert.equal(fam.node("b")!.data.large, true, "...both partners");
assert.ok(!fam.node("m")!.data.large, "descendants keep normal portraits");
const founderLine = fam.edges.filter((e) => e.id.startsWith("m:"));
assert.equal(founderLine.length, 2, "each couple keeps its line");
assert.ok(founderLine.every((e) => e.label === undefined && e.hidden), "couples show rings on their union points instead of a ⚭ label");
const famUnion = fam.nodes.find((n) => n.id.startsWith("u:a"))!;
assert.equal(famUnion.position.x, fam.at("a").x + BIG_WIDTH, "ring stays on the joined plates' seam");
assert.equal(famUnion.position.y, fam.at("a").y + BIG_HEIGHT - BIG_CAPTION_HEIGHT / 2, "...at the middle of the caption row");
const firstChild = fam.lines.find((e) => e.target === "c1")!;
assert.equal(
  (firstChild.data as { busY: number }).busY,
  (fam.at("a").y + BIG_HEIGHT + fam.at("c1").y) / 2,
  "children's line still turns halfway between the main-couple parents and the children",
);
const wrappedFam = layout(famPeople, { wrap: true });
assert.equal(wrappedFam.at("b").x - wrappedFam.at("a").x, BIG_WIDTH, "wrapped view keeps the main couple touching");
assert.equal(wrappedFam.node("a")!.data.large, true, "...and enlarged");
assert.ok(["c1", "c2", "c3"].every((id) => fam.at(id).y === fam.at("m").y), "children share one generation row");
assert.ok(fam.at("c1").x < fam.at("c2").x && fam.at("c2").x < fam.at("c3").x, "siblings eldest to youngest");
assert.ok(["c1", "c2", "c3"].every((id) => fam.lines.filter((e) => e.target === id).length === 1), "each sibling gets its own line");
assert.ok(fam.at("m").x < fam.at("c1").x, "married sibling's column comes before the others");
const unionX = fam.nodes.find((n) => n.id.startsWith("u:a"))!.position.x;
assert.equal(unionX, (fam.at("m").x + fam.at("c3").x + NODE_WIDTH) / 2, "founders centred over their children");

// Children stay eldest to youngest: an unmarried eldest comes first, and
// unmarried siblings either side of a married one get a box each.
const order = layout([
  { _id: "p", name: "P", partnerId: "q", birthYear: 1960 },
  { _id: "q", name: "Q", partnerId: "p", birthYear: 1968 },
  { _id: "eldest", name: "Eldest", fatherId: "p", motherId: "q", birthYear: 1996 },
  { _id: "wed", name: "Wed", fatherId: "p", motherId: "q", partnerId: "w", birthYear: 1998 },
  { _id: "w", name: "W", partnerId: "wed" },
  { _id: "next", name: "Next", fatherId: "p", motherId: "q", birthYear: 2001 },
  { _id: "last", name: "Last", fatherId: "p", motherId: "q", birthYear: 2003 },
]);
assert.ok(order.at("eldest").x < order.at("wed").x && order.at("wed").x < order.at("next").x && order.at("next").x < order.at("last").x, "eldest to youngest, each in their own column");

// Generations: one generation shown hides the rest and counts it...
const one = layout(famPeople, { generations: 1 });
assert.deepEqual(one.nodes.filter((n) => n.type === "person").map((n) => n.id).sort(), ["a", "b"]);
assert.equal(one.node("a")!.data.hidden, 5);
assert.equal(one.total, 2);
// ...but the line down to the focused person stays open.
assert.ok(layout(famPeople, { generations: 1, focus: "c2" }).node("c2"), "focused person is shown");

// Default: two generations or fewer show in full; deeper registers open on two.
const chainOf = (n: number): Person[] =>
  Array.from({ length: n }, (_, i) => ({ _id: `g${i}`, name: `G${i}`, fatherId: i ? `g${i - 1}` : null }));
const two = layout(chainOf(2));
assert.ok(two.node("g1") && two.shown === 2, "a two-generation register opens in full");
const chain = chainOf(6);
const deep = layout(chain);
assert.ok(deep.node("g1") && !deep.node("g2"), "a deeper one opens on two generations");
assert.equal(deep.node("g1")!.data.hidden, 4);
assert.deepEqual([deep.total, deep.shown], [6, 2]);
assert.ok(layout(chain, { generations: 3 }).node("g2"), "revealing a generation shows it");
// Clicking a card reveals everything below that person.
const opened = layout(chain, { opened: new Set(["g1"]) });
assert.ok(opened.node("g5"), "whole line below an opened person shows");
assert.ok(opened.node("g2") && opened.shown === 2, "...without changing the generations shown");

// Cycle (a is b's parent and b is a's) stays visible on row 0.
assert.equal(layout([{ _id: "a", name: "A", fatherId: "b" }, { _id: "b", name: "B", fatherId: "a" }]).at("a").y, 0);

// Foreign spouse of a parentless anchor sits beside them, joined by ⚭.
const out = layout(
  [
    { _id: "x", name: "X", partnerId: "remote" },
    { _id: "remote", name: "R", partnerId: "x" },
  ],
  { badges: new Map([["remote", "❦ Mellomida"]]) },
);
assert.equal(out.at("remote").y, out.at("x").y);
assert.ok(out.at("remote").x > out.at("x").x, "local partner leads");
assert.ok(out.edges.some((e) => e.source === "x" && e.target === "remote"));

// Mellomida's view: Engelberta's parents are recorded in another register,
// so she starts a line here with her husband, children below.
const mell = layout([
  { _id: "eng", name: "Engelberta", fatherId: "pa", motherId: "ma", partnerId: "hus", birthYear: 1920 },
  { _id: "hus", name: "Husband", partnerId: "eng", birthYear: 1918 },
  { _id: "kid", name: "Kid", fatherId: "hus", motherId: "eng" },
]);
assert.deepEqual([mell.at("eng").y, mell.at("hus").y], [0, 0], "parents elsewhere: a founding couple here");
assert.ok(mell.at("kid").y > 0, "...with their children below");

// Main register's view: her own family is recorded in Mellomida.
const away = new Map(["eng", "hus", "kid", "gkid"].map((id) => [id, "❦ Mellomida"]));
const mainPeople: Person[] = [
  { _id: "pa", name: "Pa", partnerId: "ma" },
  { _id: "ma", name: "Ma", partnerId: "pa" },
  { _id: "sib", name: "Sib", fatherId: "pa", motherId: "ma" },
  { _id: "eng", name: "Engelberta", fatherId: "pa", motherId: "ma", partnerId: "hus" },
  { _id: "hus", name: "Husband", partnerId: "eng" },
  { _id: "kid", name: "Kid", fatherId: "hus", motherId: "eng" },
  { _id: "gkid", name: "Grandkid", fatherId: "kid" },
];
const main = layout(mainPeople, { badges: away, generations: 2 });
assert.ok(main.node("eng") && !main.node("kid"), "a branch recorded elsewhere starts folded");
assert.equal(main.node("eng")!.data.hidden, 2, "...saying how many wait there");
assert.equal(main.total, 4, "the stepper counts generations across registers");
const next = layout(mainPeople, { badges: away, generations: 3 });
assert.ok(next.node("kid") && !next.node("gkid"), "stepping down reveals them one generation at a time");
const branch = layout(mainPeople, { badges: away, opened: new Set(["eng"]) });
assert.ok(branch.node("gkid"), "clicking her opens the whole branch");

// Wrapped tiers fold wide sibling rows into stacked chunks near 16:9.
const box = (out: { nodes: { position: { x: number; y: number }; type: string }[] }) => {
  const xs = out.nodes.map((n) => n.position.x);
  const ys = out.nodes.map((n) => n.position.y);
  return {
    w: Math.max(...xs) + NODE_WIDTH - Math.min(...xs),
    h: Math.max(...ys) + NODE_HEIGHT - Math.min(...ys),
  };
};
const wide = [
  { _id: "p", name: "P" },
  ...Array.from({ length: 24 }, (_, i) => ({
    _id: `k${i}`,
    name: `K${i}`,
    fatherId: "p",
    birthYear: 1950 + i,
    partnerId: `w${i}`,
  })),
  ...Array.from({ length: 24 }, (_, i) => ({
    _id: `w${i}`,
    name: `W${i}`,
    partnerId: `k${i}`,
  })),
];
const wideClassic = box(layout(wide, { generations: 2 }));
const wrappedOut = layout(wide, { generations: 2, wrap: true });
const wideWrapped = box(wrappedOut);
assert.ok(
  wideWrapped.w / wideWrapped.h < (wideClassic.w / wideClassic.h) / 2,
  "wrapping brings a wide row to a viewable aspect ratio",
);
assert.ok(
  wideWrapped.w / wideWrapped.h > 1.2 && wideWrapped.w / wideWrapped.h < 2.5,
  "...roughly 16:9",
);
const root = wrappedOut.nodes.find((n) => n.id === "p")!;
const xs = wrappedOut.nodes.map((n) => n.position.x);
const mid = (Math.min(...xs) + Math.max(...xs) + NODE_WIDTH) / 2;
assert.ok(
  Math.abs(root.position.x + NODE_WIDTH / 2 - mid) < NODE_WIDTH / 2,
  "the main line sits on the central trunk",
);
assert.ok(
  xs.some((x) => x + NODE_WIDTH < root.position.x) &&
    xs.some((x) => x > root.position.x + NODE_WIDTH),
  "branches fan out on both sides of the trunk",
);
const rails = wrappedOut.nodes.filter((n) => n.id.startsWith("r:"));
assert.ok(rails.length > 0, "wrapped tiers have trunk waypoints");
assert.ok(rails.every((n) => n.type === "junction"), "trunk waypoints never render rings");
const tierChildEdges = wrappedOut.edges.filter((e) => e.id.startsWith("b:"));
assert.ok(tierChildEdges.length > 0, "tier children hang off the trunk");
assert.ok(
  tierChildEdges.every((e) => {
    const rail = wrappedOut.nodes.find((n) => n.id === e.source)!;
    return (
      e.type === "tree" &&
      Math.abs((e.data as { busY: number }).busY - rail.position.y) < 1
    );
  }),
  "tier branches leave the trunk waypoint and turn down to the child",
);

// Childless siblings are their own columns (not one tall box) and wrap.
const sibPeople: Person[] = [
  { _id: "p", name: "P" },
  ...Array.from({ length: 12 }, (_, i) => ({
    _id: `s${i}`,
    name: `S${i}`,
    fatherId: "p",
    birthYear: 1960 + i,
  })),
];
const sibClassic = layout(sibPeople, { generations: 2 });
assert.ok(
  Array.from({ length: 12 }, (_, i) => sibClassic.at(`s${i}`).y).every(
    (y) => y === sibClassic.at("s0").y,
  ),
  "childless siblings sit in one row of their own columns",
);
assert.ok(
  ["s0", "s1", "s11"].every((id) =>
    sibClassic.lines.some((e) => e.target === id),
  ),
  "each sibling has its own line",
);
const sibWrapped = layout(sibPeople, { generations: 2, wrap: true });
assert.ok(
  new Set(
    Array.from({ length: 12 }, (_, i) => sibWrapped.at(`s${i}`).y),
  ).size > 1,
  "a wide sibling row wraps into stacked tiers",
);

// Wrapped tiers balance their left/right sibling chunks around the trunk, and
// an odd leftover chunk is centered under the trunk instead of left-aligned.
for (const n of [8, 9, 10]) {
  const many = layout(
    [
      { _id: "p", name: "P" },
      ...Array.from({ length: n }, (_, i) => ({
        _id: `s${i}`,
        name: `S${i}`,
        fatherId: "p",
        birthYear: 1960 + i,
      })),
    ],
    { generations: 2, wrap: true },
  );
  const people = many.nodes.filter((node) => node.type === "person");
  const root = people.find((node) => node.id === "p")!;
  const trunk = root.position.x + NODE_WIDTH / 2;
  const kidsAt = Array.from({ length: n }, (_, i) =>
    people.find((node) => node.id === `s${i}`)!,
  );
  const ys = [...new Set(kidsAt.map((k) => k.position.y))].sort((a, b) => a - b);
  assert.ok(ys.length > 1, `${n} siblings wrap into tiers`);
  const minX = Math.min(...people.map((p) => p.position.x));
  const maxX = Math.max(...people.map((p) => p.position.x + NODE_WIDTH));
  assert.ok(
    Math.abs((minX + maxX) / 2 - trunk) < 1,
    `${n}-sibling wrapped tree stays centered on its trunk`,
  );
  for (const y of ys) {
    const row = kidsAt.filter((k) => k.position.y === y);
    const left = Math.min(...row.map((k) => k.position.x));
    const right = Math.max(...row.map((k) => k.position.x + NODE_WIDTH));
    assert.ok(
      Math.abs((left + right) / 2 - trunk) < 1,
      `${n}-sibling tier at y=${y} is centered, not leaning left`,
    );
  }
  const ordered = [...kidsAt].sort(
    (a, b) => a.position.y - b.position.y || a.position.x - b.position.x,
  );
  assert.deepEqual(
    ordered.map((k) => k.id),
    Array.from({ length: n }, (_, i) => `s${i}`),
    `${n}-sibling order stays eldest to youngest`,
  );
}

console.log("tree layout: ok");
