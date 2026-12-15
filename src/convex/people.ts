import { internalMutation, mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { requireApproved } from "./users";

const personFields = {
  name: v.string(),
  sex: v.optional(v.union(v.literal("male"), v.literal("female"))),
  birthYear: v.optional(v.number()),
  deathYear: v.optional(v.number()),
  fatherId: v.optional(v.id("people")),
  motherId: v.optional(v.id("people")),
  partnerId: v.optional(v.id("people")),
  linkedPersonId: v.optional(v.id("people")),
  imageStorageId: v.optional(v.id("_storage")),
};

/** Signed-in curators get a short-lived URL to upload a photograph to. */
export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireApproved(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

/** A photo's URL depends on the deployment serving it (it changed when the
 *  data moved to the cloud), so resolve it on read instead of trusting the
 *  copy stored at upload time. */
export async function withPhoto<
  T extends { imageStorageId?: Id<"_storage">; imageUrl?: string },
>(ctx: QueryCtx, p: T): Promise<T> {
  if (!p.imageStorageId) return p;
  return {
    ...p,
    imageUrl: (await ctx.storage.getUrl(p.imageStorageId)) ?? p.imageUrl,
  };
}

/** Everyone registered in a register. Public — the archive is browsable by anyone. */
export const listByFamily = query({
  args: { familyId: v.id("families") },
  handler: async (ctx, { familyId }) => {
    const regs = await ctx.db
      .query("registrations")
      .withIndex("by_family", (q) => q.eq("familyId", familyId))
      .collect();
    // Legacy fallback: rows from before registrations existed. The migration
    // fills these in; this keeps the archive readable until it runs.
    if (regs.length === 0 && !(await ctx.db.query("registrations").first())) {
      const people = await ctx.db
        .query("people")
        .withIndex("by_family", (q) => q.eq("familyId", familyId))
        .collect();
      return await Promise.all(people.map((p) => withPhoto(ctx, p)));
    }
    const people = (
      await Promise.all(regs.map((r) => ctx.db.get(r.personId)))
    ).filter((p): p is Doc<"people"> => p != null);
    return await Promise.all(people.map((p) => withPhoto(ctx, p)));
  },
});

/** Every person on the platform, with their home register's name: the people
 *  an entry may name as a parent or partner. */
export const listEveryone = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    const families = new Map(
      (await ctx.db.query("families").collect()).map((f) => [f._id as string, f.name]),
    );
    const regs = await ctx.db.query("registrations").collect();
    const firstReg = new Map<string, Id<"families">>();
    for (const r of regs) {
      if (!firstReg.has(r.personId)) firstReg.set(r.personId, r.familyId);
    }
    const people = await ctx.db.query("people").collect();
    return people.map((p) => {
      const familyId = firstReg.get(p._id) ?? p.familyId;
      return { ...p, familyName: families.get(familyId) ?? "" };
    });
  },
});

/** Everyone in the signed-in curator's registers, with each register's name:
 *  the people an entry may name as a parent or partner. */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    const families = await ctx.db
      .query("families")
      .withIndex("by_creator", (q) => q.eq("createdBy", userId))
      .collect();
    const out: (Doc<"people"> & { familyName: string })[] = [];
    for (const family of families) {
      const members = await ctx.db
        .query("people")
        .withIndex("by_family", (q) => q.eq("familyId", family._id))
        .collect();
      out.push(...members.map((m) => ({ ...m, familyName: family.name })));
    }
    return out;
  },
});

export const create = mutation({
  args: {
    familyId: v.id("families"),
    ...personFields,
  },
  handler: async (ctx, args) => {
    const { familyId } = args;
    await requireApproved(ctx);
    const name = args.name.trim();
    if (!name) throw new Error("Every entry needs a name.");
    validateYears(args.birthYear, args.deathYear);
    const fatherId = args.fatherId || undefined;
    const motherId = args.motherId || undefined;
    const partnerId = args.partnerId || undefined;
    const linkedPersonId = args.linkedPersonId || undefined;
    if (linkedPersonId) {
      const linked = await ctx.db.get(linkedPersonId);
      if (!linked) throw new Error("The person to link was not found.");
    }
    if (fatherId && fatherId === partnerId) {
      throw new Error("A father cannot also be the partner.");
    }
    if (motherId && motherId === partnerId) {
      throw new Error("A mother cannot also be the partner.");
    }
    await assertRelations(ctx, null, fatherId, motherId, partnerId);
    const imageUrl = args.imageStorageId
      ? ((await ctx.storage.getUrl(args.imageStorageId)) ?? undefined)
      : undefined;
    const newId = await ctx.db.insert("people", {
      ...args,
      name,
      fatherId,
      motherId,
      partnerId,
      linkedPersonId,
      imageUrl,
    });
    await ctx.db.insert("registrations", { personId: newId, familyId });
    // Partnerships are reciprocal: if a partner was named, bind them back to
    // the new entry (displacing any prior partner they were joined to).
    if (partnerId) {
      const partner = await ctx.db.get(partnerId);
      if (partner) {
        if (partner.partnerId) {
          const displaced = await ctx.db.get(partner.partnerId);
          if (displaced && displaced.partnerId === partnerId) {
            await ctx.db.patch(displaced._id, { partnerId: undefined });
          }
        }
        await ctx.db.patch(partnerId, { partnerId: newId });
      }
    }
    return newId;
  },
});

export const update = mutation({
  args: {
    personId: v.id("people"),
    ...personFields,
  },
  handler: async (ctx, { personId, ...fields }) => {
    const person = await ctx.db.get(personId);
    if (!person) throw new Error("Entry not found.");
    await requireApproved(ctx);
    const name = fields.name.trim();
    if (!name) throw new Error("Every entry needs a name.");
    validateYears(fields.birthYear, fields.deathYear);
    const fatherId = fields.fatherId || undefined;
    const motherId = fields.motherId || undefined;
    const partnerId = fields.partnerId || undefined;
    // Omitted by the dialog on amend, so an existing link is preserved.
    const linkedPersonId = fields.linkedPersonId ?? person.linkedPersonId;
    if (linkedPersonId) {
      if (linkedPersonId === personId) {
        throw new Error("A person cannot be linked to themselves.");
      }
      const linked = await ctx.db.get(linkedPersonId);
      if (!linked) throw new Error("The person to link was not found.");
    }
    if (fatherId === personId || motherId === personId) {
      throw new Error("A person cannot be their own parent.");
    }
    if (partnerId === personId) {
      throw new Error("A person cannot be their own partner.");
    }
    if (fatherId && fatherId === partnerId) {
      throw new Error("A father cannot also be the partner.");
    }
    if (motherId && motherId === partnerId) {
      throw new Error("A mother cannot also be the partner.");
    }
    await assertRelations(
      ctx,
      personId,
      fatherId,
      motherId,
      partnerId,
    );
    // Keep partnerships reciprocal.
    if (person.partnerId && person.partnerId !== partnerId) {
      const oldPartner = await ctx.db.get(person.partnerId);
      if (oldPartner && oldPartner.partnerId === personId) {
        await ctx.db.patch(oldPartner._id, { partnerId: undefined });
      }
    }
    if (partnerId) {
      const newPartner = await ctx.db.get(partnerId);
      if (!newPartner) throw new Error("Partner not found.");
      // Cross-register partner bonds are allowed — this is how registers
      // stitch together (a Cenabre-born spouse joined to a Mellomida).
      // Ancestor/descendant guards still apply globally (see assertRelations).
      if (
        partnerId !== person.partnerId &&
        newPartner.partnerId &&
        newPartner.partnerId !== personId
      ) {
        const displaced = await ctx.db.get(newPartner.partnerId);
        if (displaced && displaced.partnerId === newPartner._id) {
          await ctx.db.patch(displaced._id, { partnerId: undefined });
        }
      }
      // Always ensure the named partner points back — even when the bond is
      // unchanged, this heals one-sided bonds left over from older saves.
      if (newPartner.partnerId !== personId) {
        await ctx.db.patch(partnerId, { partnerId: personId });
      }
    }
    await ctx.db.patch(personId, {
      name,
      sex: fields.sex,
      birthYear: fields.birthYear,
      deathYear: fields.deathYear,
      fatherId,
      motherId,
      partnerId,
      linkedPersonId,
      imageStorageId: fields.imageStorageId,
      imageUrl: fields.imageStorageId
        ? ((await ctx.storage.getUrl(fields.imageStorageId)) ?? undefined)
        : undefined,
    });
  },
});

/**
 * Detect and undo structurally impossible links (partner-ancestor knots,
 * broken reciprocity) left over from earlier edits. Returns repair count.
 */
export const repairCycles = mutation({
  args: { familyId: v.id("families") },
  handler: async (ctx, { familyId }) => {
    await requireApproved(ctx);
    const regs = await ctx.db
      .query("registrations")
      .withIndex("by_family", (q) => q.eq("familyId", familyId))
      .collect();
    const members = (
      await Promise.all(regs.map((r) => ctx.db.get(r.personId)))
    ).filter((p): p is Doc<"people"> => p != null);
    let repairs = 0;
    for (const p of members) {
      const patch: Record<string, any> = {};
      if (
        p.fatherId &&
        (p.fatherId === p.partnerId ||
          (await reachesAncestor(ctx, p.fatherId, p._id)))
      ) {
        patch.fatherId = undefined;
        repairs++;
      }
      if (
        p.motherId &&
        (p.motherId === p.partnerId ||
          (await reachesAncestor(ctx, p.motherId, p._id)))
      ) {
        patch.motherId = undefined;
        repairs++;
      }
      if (p.partnerId) {
        const q = await ctx.db.get(p.partnerId);
        const isDescendant =
          q?.fatherId === p._id ||
          q?.motherId === p._id ||
          (await reachesAncestor(ctx, p.partnerId, p._id));
        const isAncestor = await reachesAncestor(ctx, p._id, p.partnerId);
        // Partner bonds may cross registers — only sever if the partner no
        // longer exists or the bond knots the lineage.
        if (!q || isDescendant || isAncestor) {
          patch.partnerId = undefined;
          repairs++;
        } else if (q.partnerId !== p._id) {
          // Heal broken reciprocity instead of severing the bond.
          await ctx.db.patch(q._id, { partnerId: p._id });
          repairs++;
        }
      }
      if (Object.keys(patch).length > 0) {
        await ctx.db.patch(p._id, patch);
      }
    }
    return repairs;
  },
});

/** Add an existing person to another register without copying anything. */
export const addToRegister = mutation({
  args: { personId: v.id("people"), familyId: v.id("families") },
  handler: async (ctx, { personId, familyId }) => {
    await requireApproved(ctx);
    const person = await ctx.db.get(personId);
    if (!person) throw new Error("Person not found.");
    const family = await ctx.db.get(familyId);
    if (!family) throw new Error("Register not found.");
    const existing = await ctx.db
      .query("registrations")
      .withIndex("by_pair", (q) =>
        q.eq("personId", personId).eq("familyId", familyId),
      )
      .first();
    if (existing) return;
    await ctx.db.insert("registrations", { personId, familyId });
  },
});

/** Strike a person from one register. With no register left, the person and
 *  every link to them are deleted. Omitting familyId deletes them outright
 *  (the pre-registration behaviour). */
export const remove = mutation({
  args: { personId: v.id("people"), familyId: v.optional(v.id("families")) },
  handler: async (ctx, { personId, familyId }) => {
    await requireApproved(ctx);
    const person = await ctx.db.get(personId);
    if (!person) return;
    if (familyId) {
      const reg = await ctx.db
        .query("registrations")
        .withIndex("by_pair", (q) =>
          q.eq("personId", personId).eq("familyId", familyId),
        )
        .first();
      if (reg) await ctx.db.delete(reg._id);
      const remaining = await ctx.db
        .query("registrations")
        .withIndex("by_person", (q) => q.eq("personId", personId))
        .collect();
      if (remaining.length > 0) {
        if (person.familyId === familyId) {
          await ctx.db.patch(personId, { familyId: remaining[0].familyId });
        }
        return;
      }
    }
    // Last register: the person is gone — undo every link to them.
    // shortcut: reads every person — fine to a few thousand; past that, add
    // father/mother indexes and look the links up instead.
    const everyone = await ctx.db.query("people").collect();
    for (const other of everyone) {
      const patch: Record<string, any> = {};
      if (other.fatherId === personId) patch.fatherId = undefined;
      if (other.motherId === personId) patch.motherId = undefined;
      if (other.partnerId === personId) patch.partnerId = undefined;
      if (other.linkedPersonId === personId) patch.linkedPersonId = undefined;
      if (Object.keys(patch).length > 0) {
        await ctx.db.patch(other._id, patch);
      }
    }
    await ctx.db.delete(personId);
  },
});

/**
 * Idempotent cleanup: fold rows that are the same person (an old
 * `linkedPersonId` pair, or identical name/year/parents/sex) into one row,
 * then give every person a registration for their home register.
 * Run from the CLI: npx convex run people:migrateRegistrations --prod
 */
export const migrateRegistrations = internalMutation({
  args: {},
  handler: async (ctx) => {
    let merged = 0;
    for (let pass = 0; pass < 3; pass++) {
      const people = await ctx.db.query("people").collect();
      const byId = new Map(people.map((p) => [p._id as string, p]));
      const root = new Map<string, string>();
      const find = (id: string): string => {
        const parent = root.get(id) ?? id;
        if (parent === id) return id;
        const top = find(parent);
        root.set(id, top);
        return top;
      };
      const union = (a: string, b: string) => {
        const ra = find(a);
        const rb = find(b);
        if (ra !== rb) root.set(rb, ra);
      };
      for (const p of people) root.set(p._id, p._id);
      for (const p of people) {
        if (p.linkedPersonId && byId.has(p.linkedPersonId)) {
          union(p._id, p.linkedPersonId);
        }
      }
      const groups = new Map<string, string[]>();
      for (const p of people) {
        const key = [
          p.name.trim().toLowerCase(),
          p.birthYear ?? "",
          p.fatherId ?? "",
          p.motherId ?? "",
          p.sex ?? "",
        ].join("|");
        groups.set(key, [...(groups.get(key) ?? []), p._id]);
      }
      for (const ids of groups.values()) {
        for (let i = 1; i < ids.length; i++) union(ids[0], ids[i]);
      }
      const clusters = new Map<string, string[]>();
      for (const p of people) {
        const r = find(p._id);
        clusters.set(r, [...(clusters.get(r) ?? []), p._id]);
      }
      let touched = 0;
      for (const ids of clusters.values()) {
        if (ids.length < 2) continue;
        ids.sort(
          (a, b) =>
            (byId.get(a)?._creationTime ?? 0) -
            (byId.get(b)?._creationTime ?? 0),
        );
        for (const dupId of ids.slice(1)) {
          await mergeInto(ctx, ids[0] as Id<"people">, dupId as Id<"people">);
          touched++;
        }
      }
      merged += touched;
      if (touched === 0) break;
    }
    const regs = await ctx.db.query("registrations").collect();
    const registered = new Set(regs.map((r) => `${r.personId}|${r.familyId}`));
    for (const p of await ctx.db.query("people").collect()) {
      if (!(await ctx.db.get(p.familyId))) continue;
      if (!registered.has(`${p._id}|${p.familyId}`)) {
        await ctx.db.insert("registrations", {
          personId: p._id,
          familyId: p.familyId,
        });
      }
    }
    return { merged };
  },
});

/** Move one duplicate's registrations, relations and missing details onto the
 *  survivor, then delete the duplicate. */
async function mergeInto(
  ctx: any,
  survivorId: Id<"people">,
  dupId: Id<"people">,
): Promise<void> {
  const survivor = await ctx.db.get(survivorId);
  const dup = await ctx.db.get(dupId);
  if (!survivor || !dup) return;

  const regs = await ctx.db
    .query("registrations")
    .withIndex("by_person", (q: any) => q.eq("personId", dupId))
    .collect();
  for (const reg of regs) {
    const exists = await ctx.db
      .query("registrations")
      .withIndex("by_pair", (q: any) =>
        q.eq("personId", survivorId).eq("familyId", reg.familyId),
      )
      .first();
    if (exists) await ctx.db.delete(reg._id);
    else await ctx.db.patch(reg._id, { personId: survivorId });
  }

  // Everyone who pointed at the duplicate now points at the survivor.
  for (const p of await ctx.db.query("people").collect()) {
    if (p._id === dupId) continue;
    const patch: Record<string, any> = {};
    if (p.fatherId === dupId) patch.fatherId = survivorId;
    if (p.motherId === dupId) patch.motherId = survivorId;
    if (p.partnerId === dupId) patch.partnerId = survivorId;
    if (p.linkedPersonId === dupId) patch.linkedPersonId = survivorId;
    if (Object.keys(patch).length > 0) await ctx.db.patch(p._id, patch);
  }

  // Fill what the survivor lacks from the duplicate, and undo self-bonds.
  const fresh = await ctx.db.get(survivorId);
  if (fresh) {
    const patch: Record<string, any> = {};
    for (const key of [
      "sex",
      "birthYear",
      "deathYear",
      "imageStorageId",
      "imageUrl",
      "partnerId",
    ] as const) {
      if (fresh[key] == null && dup[key] != null) patch[key] = dup[key];
    }
    for (const key of ["fatherId", "motherId", "partnerId", "linkedPersonId"] as const) {
      if (fresh[key] === survivorId) patch[key] = undefined;
    }
    if (Object.keys(patch).length > 0) await ctx.db.patch(survivorId, patch);

    // A merge can join two partnerships into one survivor: keep one bond,
    // make it reciprocal, and clear the orphan pointing at the survivor.
    const partnerId = patch.partnerId ?? fresh.partnerId;
    if (partnerId && partnerId !== survivorId) {
      for (const q of await ctx.db.query("people").collect()) {
        if (q._id === survivorId || q._id === partnerId) continue;
        if (q.partnerId === survivorId) {
          await ctx.db.patch(q._id, { partnerId: undefined });
        }
      }
      const partner = await ctx.db.get(partnerId);
      if (partner && partner.partnerId !== survivorId) {
        await ctx.db.patch(partnerId, { partnerId: survivorId });
      }
    }
  }
  await ctx.db.delete(dupId);
}

function validateYears(birthYear?: number, deathYear?: number): void {
  if (
    birthYear !== undefined &&
    deathYear !== undefined &&
    deathYear < birthYear
  ) {
    throw new Error("The year of death precedes the year of birth.");
  }
}

/** Ensure relations exist and create no cycles. Parents and partners may live
 *  in any register: curators are trusted across the whole archive. */
async function assertRelations(
  ctx: any,
  selfId: string | null,
  fatherId?: string,
  motherId?: string,
  partnerId?: string,
): Promise<void> {
  for (const relation of [fatherId, motherId, partnerId]) {
    if (!relation) continue;
    if (relation === selfId) {
      throw new Error("A person cannot be related to themselves.");
    }
    const target = await ctx.db.get(relation as any);
    if (!target) throw new Error("Related person not found.");
  }
  if (selfId) {
    for (const relation of [fatherId, motherId]) {
      if (!relation) continue;
      if (await reachesAncestor(ctx, relation as string, selfId)) {
        throw new Error("That would make an ancestor their own descendant.");
      }
    }
    // A partner may be neither an ancestor nor a descendant — such a bond
    // would tie the family tree into a knot the tree cannot draw.
    if (partnerId) {
      if (await reachesAncestor(ctx, partnerId, selfId)) {
        throw new Error("A partner cannot be a descendant.");
      }
      if (await reachesAncestor(ctx, selfId, partnerId)) {
        throw new Error("A partner cannot be an ancestor.");
      }
    }
  }
}

/** Walk upward from `start`; returns true if `target` is among the ancestors. */
async function reachesAncestor(
  ctx: any,
  start: string,
  target: string,
): Promise<boolean> {
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length > 0) {
    const currentId = stack.pop()!;
    if (currentId === target) return true;
    if (seen.has(currentId)) continue;
    seen.add(currentId);
    const person = await ctx.db.get(currentId as any);
    if (!person) continue;
    if (person.fatherId) stack.push(person.fatherId);
    if (person.motherId) stack.push(person.motherId);
  }
  return false;
}
