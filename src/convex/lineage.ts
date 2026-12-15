import { v } from "convex/values";
import { query } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { Id } from "./_generated/dataModel";
import { withPhoto } from "./people";

/** Case-insensitive name search across every register. Used by the entry
 *  dialog: matching names suggest themselves, and a name already recorded in
 *  another register can be added to this one as the same person. */
export const lookupByName = query({
  args: { name: v.string() },
  handler: async (ctx, { name }) => {
    const q = name.trim().toLowerCase();
    if (!q) return [];
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    // shortcut: scans every person; add a normalized-name index past a few
    // thousand rows.
    const people = await ctx.db.query("people").collect();
    const regs = await ctx.db.query("registrations").collect();
    const places = new Map<Id<"people">, Id<"families">[]>();
    for (const r of regs) {
      places.set(r.personId, [...(places.get(r.personId) ?? []), r.familyId]);
    }
    const families = new Map<Id<"families">, string>();
    const matches = [];
    for (const p of people) {
      if (!p.name.toLowerCase().includes(q)) continue;
      const registeredIn = [];
      for (const id of places.get(p._id) ?? [p.familyId]) {
        if (!families.has(id)) {
          const family = await ctx.db.get(id);
          families.set(id, family?.name ?? "");
        }
        registeredIn.push({ _id: id, name: families.get(id)! });
      }
      const homeId = registeredIn[0]?._id ?? p.familyId;
      matches.push({
        _id: p._id,
        name: p.name,
        familyId: homeId,
        familyName: families.get(homeId) ?? "",
        registeredIn,
        sex: p.sex,
        birthYear: p.birthYear,
        deathYear: p.deathYear,
        fatherId: p.fatherId,
        motherId: p.motherId,
        partnerId: p.partnerId,
        imageStorageId: p.imageStorageId,
        imageUrl: p.imageUrl,
      });
    }
    return matches.slice(0, 20);
  },
});

const REACH_MAX = 60;

/* ── public queries ─────────────────────────────────────────────── */

export const eldestForebear = query({
  args: { familyId: v.id("families") },
  handler: async (ctx, { familyId }) => {
    const people = await ctx.db
      .query("people")
      .withIndex("by_family", (q) => q.eq("familyId", familyId))
      .collect();

    const roots = people.filter((p: any) => !p.fatherId && !p.motherId);
    const pool = roots.length > 0 ? roots : people;
    const sorted = [...pool].sort(
      (a: any, b: any) => (a.birthYear ?? 9999) - (b.birthYear ?? 9999),
    );
    return sorted.length > 0 ? sorted[0] : null;
  },
});

export const householdHub = query({
  args: { familyId: v.id("families"), personId: v.id("people") },
  handler: async (ctx, { familyId, personId }) => {
    const person = await ctx.db.get(personId);
    if (!person || person.familyId !== familyId) return null;

    const spouse = await findSpouse(ctx, personId, familyId);
    const parents = await findParents(ctx, personId, familyId);
    const children = await findChildren(ctx, personId, familyId, spouse?._id);
    const siblingCount = await countSiblings(ctx, person, familyId);

    return {
      person: pv(person),
      spouse,
      parents,
      children,
      siblingCount,
    };
  },
});

export const ancestorsOf = query({
  args: { personId: v.id("people"), familyId: v.id("families") },
  handler: async (ctx: any, { personId, familyId }) => {
    const ids: Id<"people">[] = [];
    const seen = new Set<string>();
    let cur: Id<"people"> | null = personId;

    for (let i = 0; i < REACH_MAX && cur != null; i++) {
      if (seen.has(cur)) break;
      seen.add(cur);
      const node: any = await ctx.db.get(cur);
      if (!node || node.familyId !== familyId) break;
      ids.unshift(node._id);
      cur = node.fatherId ?? node.motherId ?? null;
    }

    if (ids.length === 0) return [];

    const all = await ctx.db
      .query("people")
      .withIndex("by_family", (q: any) => q.eq("familyId", familyId))
      .collect();
    return all.filter((p: any) => ids.includes(p._id)).map(pv);
  },
});

export const childrenOf = query({
  args: {
    familyId: v.id("families"),
    personId: v.id("people"),
    spouseId: v.optional(v.id("people")),
  },
  handler: async (ctx, { familyId, personId, spouseId }) => {
    const members = await ctx.db
      .query("people")
      .withIndex("by_family", (q) => q.eq("familyId", familyId))
      .collect();

    const kids: any[] = [];
    for (const m of members) {
      const byFather = m.fatherId === personId;
      const byMother =
        spouseId != null
          ? m.motherId === spouseId
          : m.motherId != null &&
            (await parentOf(ctx, m._id, personId, familyId));
      if (byFather || byMother) kids.push(m);
    }
    kids.sort(
      (a: any, b: any) => (a.birthYear ?? 9999) - (b.birthYear ?? 9999),
    );
    return kids.map(pv);
  },
});

export const allFamilyMembers = query({
  args: { familyId: v.id("families") },
  handler: async (ctx, { familyId }) => {
    const members = await ctx.db
      .query("people")
      .withIndex("by_family", (q) => q.eq("familyId", familyId))
      .collect();
    const sorted = members.sort(
      (a: any, b: any) =>
        (a.birthYear ?? 9999) - (b.birthYear ?? 9999) ||
        a.name.localeCompare(b.name),
    );
    return sorted.map(pv);
  },
});

/** This register plus every register joined to it through people (a spouse
 *  from elsewhere, a child recorded in another register), with each
 *  register's name: the tree opens those branches and the kinship finder
 *  searches them. */
export const linked = query({
  args: { familyId: v.id("families") },
  handler: async (ctx, { familyId }) => {
    // shortcut: reads every person — fine to a few thousand; past that, walk
    // father/mother indexes register by register instead.
    const everyone = await ctx.db.query("people").collect();
    const regs = await ctx.db.query("registrations").collect();
    const memberships = new Map<string, Set<Id<"families">>>();
    for (const r of regs) {
      const set = memberships.get(r.personId) ?? new Set<Id<"families">>();
      set.add(r.familyId);
      memberships.set(r.personId, set);
    }
    const home = new Map(everyone.map((p) => [p._id as string, p.familyId]));
    // Every register a person stands in (their home register before the
    // migration has run).
    const places = (id: string): Id<"families">[] => {
      const set = memberships.get(id);
      if (set && set.size > 0) return [...set];
      const h = home.get(id);
      return h ? [h] : [];
    };
    const joined = new Map<Id<"families">, Set<Id<"families">>>();
    const join = (a: Id<"families">, b: Id<"families">) =>
      joined.set(a, (joined.get(a) ?? new Set()).add(b));
    for (const p of everyone) {
      const mine = places(p._id);
      for (const id of [
        p.fatherId,
        p.motherId,
        p.partnerId,
        p.linkedPersonId,
      ]) {
        if (!id) continue;
        for (const a of mine) {
          for (const b of places(id)) {
            if (a === b) continue;
            join(a, b);
            join(b, a);
          }
        }
      }
    }
    const reach = new Set([familyId]);
    for (const id of reach)
      for (const next of joined.get(id) ?? []) reach.add(next);
    const families = [];
    for (const id of reach) {
      const f = await ctx.db.get(id);
      if (f) families.push({ _id: f._id, name: f.name, slug: f.slug });
    }
    const people = [];
    for (const p of everyone) {
      const here = places(p._id).filter((id) => reach.has(id));
      if (here.length === 0) continue;
      // Show local members under this register; foreign branches under the
      // first register that holds them.
      people.push(
        await withPhoto(ctx, {
          ...p,
          familyId: here.includes(familyId) ? familyId : here[0],
        }),
      );
    }
    return { families, people };
  },
});

/* ── helpers ────────────────────────────────────────────────────── */

type PV = {
  _id: Id<"people">;
  name: string;
  birthYear?: number;
  deathYear?: number;
  sex?: "male" | "female";
  imageUrl?: string;
};

function pv(p: any): PV {
  return {
    _id: p._id,
    name: p.name,
    birthYear: p.birthYear,
    deathYear: p.deathYear,
    sex: p.sex,
    imageUrl: p.imageUrl,
  };
}

async function findSpouse(
  ctx: any,
  personId: Id<"people">,
  familyId: Id<"families">,
): Promise<PV | null> {
  const person = await ctx.db.get(personId);
  if (!person) return null;
  if (person.partnerId) {
    const partner = await ctx.db.get(person.partnerId);
    if (partner && partner.familyId === familyId) return pv(partner);
  }
  const members = await ctx.db
    .query("people")
    .withIndex("by_family", (q: any) => q.eq("familyId", familyId))
    .collect();
  for (const m of members) {
    if (m.partnerId === personId) return pv(m);
  }
  return null;
}

async function findParents(
  ctx: any,
  personId: Id<"people">,
  familyId: Id<"families">,
): Promise<PV[]> {
  const person = await ctx.db.get(personId);
  if (!person || person.familyId !== familyId) return [];
  const ids: Id<"people">[] = [];
  if (person.fatherId) ids.push(person.fatherId);
  if (person.motherId) ids.push(person.motherId);
  if (ids.length === 0) return [];
  const out: PV[] = [];
  for (const id of ids) {
    const p = await ctx.db.get(id);
    if (p) out.push(pv(p));
  }
  return out.sort(
    (a: any, b: any) => (a.birthYear ?? 9999) - (b.birthYear ?? 9999),
  );
}

async function findChildren(
  ctx: any,
  personId: Id<"people">,
  familyId: Id<"families">,
  spouseId?: Id<"people">,
): Promise<PV[]> {
  const members = await ctx.db
    .query("people")
    .withIndex("by_family", (q: any) => q.eq("familyId", familyId))
    .collect();
  const kids: any[] = [];
  for (const m of members) {
    const byFather = m.fatherId === personId;
    const byMother =
      spouseId != null
        ? m.motherId === spouseId
        : m.motherId != null &&
          (await parentOf(ctx, m._id, personId, familyId));
    if (byFather || byMother) kids.push(m);
  }
  return kids
    .sort((a: any, b: any) => (a.birthYear ?? 9999) - (b.birthYear ?? 9999))
    .map(pv);
}

async function parentOf(
  ctx: any,
  childId: Id<"people">,
  candidateId: Id<"people">,
  familyId: Id<"families">,
): Promise<boolean> {
  const child = await ctx.db.get(childId);
  if (!child || child.familyId !== familyId) return false;
  return child.fatherId === candidateId || child.motherId === candidateId;
}

async function countSiblings(
  ctx: any,
  person: {
    _id: Id<"people">;
    fatherId?: Id<"people">;
    motherId?: Id<"people">;
  },
  familyId: Id<"families">,
): Promise<number> {
  const members = await ctx.db
    .query("people")
    .withIndex("by_family", (q: any) => q.eq("familyId", familyId))
    .collect();
  let count = 0;
  for (const m of members) {
    if (m._id === person._id) continue;
    if (sameParentSet(m, person)) count++;
  }
  return count;
}

function sameParentSet(
  a: {
    fatherId?: Id<"people">;
    motherId?: Id<"people">;
  },
  b: {
    fatherId?: Id<"people">;
    motherId?: Id<"people">;
  },
): boolean {
  const aF = a.fatherId;
  const aM = a.motherId;
  const bF = b.fatherId;
  const bM = b.motherId;
  if (aF == null && aM == null) return true;
  if (bF == null && bM == null) return true;
  if (aF != null && bF != null && aM != null && bM != null)
    return aF === bF && aM === bM;
  if (aF != null && bF != null) return aF === bF;
  if (aM != null && bM != null) return aM === bM;
  return false;
}
