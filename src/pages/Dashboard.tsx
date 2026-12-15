import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import Cropper, { type Area } from "react-easy-crop";
import {
  BookOpen,
  ChevronDown,
  ImagePlus,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { BranchMark } from "@/components/branding";
import { NONE, SearchField, type PickOption } from "@/components/SearchField";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "../convex/_generated/api";
import type { Doc, Id } from "../convex/_generated/dataModel";

type Person = Doc<"people">;
type FamilyDoc = Doc<"families">;

const str = (v?: Id<"people"> | null) => v ?? NONE;
const childIdEquals = (
  familyId: Id<"families">,
  a?: Id<"people"> | null,
  b?: Id<"people"> | null,
) => {
  if (a == null || b == null) return false;
  return a === b;
};
const unstr = (v: string): Id<"people"> | undefined =>
  v === NONE ? undefined : (v as Id<"people">);
const yearOf = (s: string): number | undefined => {
  const t = s.trim();
  if (!t) return undefined;
  const n = Number.parseInt(t, 10);
  return Number.isFinite(n) ? n : undefined;
};

/** A match from the name lookup — either a local member (full Person) or the
 *  slimmer shape returned by lineage.lookupByName (carries the register name). */
type NameMatch = {
  _id: Id<"people">;
  familyId: Id<"families">;
  name: string;
  sex?: "male" | "female";
  birthYear?: number;
  deathYear?: number;
  fatherId?: Id<"people">;
  motherId?: Id<"people">;
  partnerId?: Id<"people">;
  familyName?: string;
  registeredIn?: { _id: Id<"families">; name: string }[];
  imageStorageId?: Id<"_storage">;
  imageUrl?: string;
};

/** Is this lookup match a member of the given register? */
const inRegister = (m: NameMatch, familyId: Id<"families">) =>
  (m.registeredIn ?? [{ _id: m.familyId, name: m.familyName ?? "" }]).some(
    (r) => r._id === familyId,
  );

interface PersonFormState {
  name: string;
  sex: string;
  birthYear: string;
  deathYear: string;
  fatherId: string;
  motherId: string;
  partnerId: string;
}

const EMPTY_FORM: PersonFormState = {
  name: "",
  sex: NONE,
  birthYear: "",
  deathYear: "",
  fatherId: NONE,
  motherId: NONE,
  partnerId: NONE,
};

export default function Dashboard() {
  const { user, isLoading, signOut } = useAuth();
  const navigate = useNavigate();

  const families = useQuery(api.families.list);
  const access = useQuery(api.users.access);
  const [selectedId, setSelectedId] = useState<Id<"families"> | null>(null);
  const [creating, setCreating] = useState(false);

  // Keep selection valid if the list changes (e.g. deletion).
  useEffect(() => {
    if (selectedId && families && !families.some((f) => f._id === selectedId)) {
      setSelectedId(null);
    }
  }, [families, selectedId]);

  const selected =
    selectedId != null
      ? families?.find((f) => f._id === selectedId)
      : undefined;

  const handleSignOut = async () => {
    await signOut();
    navigate("/");
  };

  return (
    <div className="relative min-h-screen">
      <div className="grain-overlay" aria-hidden />

      {/* Header */}
      <header className="border-b border-border/70 bg-card/60 backdrop-blur-sm">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-4">
          <Link to="/" className="flex items-center gap-2.5 text-primary">
            <BranchMark className="size-7" />
            <span className="font-serif text-lg font-semibold tracking-wide">
              The Kinship Register
            </span>
          </Link>
          <div className="flex items-center gap-3">
            <Link
              to="/families"
              className="label-archival hidden text-muted-foreground transition-colors hover:text-primary sm:inline"
            >
              The Archive
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={handleSignOut}
              className="gap-2"
            >
              <LogOut className="size-3.5" />
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 py-10">
        <div className="mb-8">
          <p className="label-archival mb-2 text-muted-foreground">
            Curator's Desk
          </p>
          <h1 className="font-serif text-3xl font-bold tracking-tight">
            Welcome{user?.name ? `, ${user.name}` : ""}
          </h1>
          <p className="mt-2 text-sm italic text-muted-foreground">
            Every register on the shelf. Curators are family, so any of them may
            compose across the archive; the reading is public.
          </p>
        </div>

        {isLoading || families === undefined || access === undefined ? (
          <div className="flex items-center justify-center py-24">
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
          </div>
        ) : !access?.approved ? (
          <div className="frame-archive mx-auto max-w-lg rounded-sm bg-card p-10 text-center">
            <p className="font-serif text-xl font-semibold">
              {access?.status === "declined"
                ? "Request declined"
                : "Request sent"}
            </p>
            <p className="mt-3 text-sm italic leading-relaxed text-muted-foreground">
              {access?.status === "declined"
                ? "The register's admin hasn't granted curator access to this account."
                : "Your request to become a curator is waiting for the admin's approval. Sign in again once you've been approved."}
            </p>
          </div>
        ) : (
          <>
            {access.isAdmin && <AccessPanel />}
            <div className="grid gap-8 lg:grid-cols-12">
              {/* Left: registers */}
              <section className="lg:col-span-5">
                <div className="flex items-center justify-between gap-3">
                  <p className="label-archival text-muted-foreground">
                    Registers
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-2"
                    onClick={() => setCreating(true)}
                  >
                    <Plus className="size-3.5" /> New register
                  </Button>
                </div>
                {families.length === 0 ? (
                  <p className="mt-3 rounded-sm border border-dashed border-border p-6 text-center text-sm italic text-muted-foreground">
                    No registers yet. Open your first one above.
                  </p>
                ) : (
                  <div className="mt-3">
                    <RegisterPicker
                      families={families}
                      selectedId={selectedId}
                      userId={user?._id}
                      onSelect={setSelectedId}
                    />
                  </div>
                )}
                <Dialog open={creating} onOpenChange={setCreating}>
                  <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                      <DialogTitle>Found a New Register</DialogTitle>
                    </DialogHeader>
                    <NewRegisterForm
                      onCreated={(id) => {
                        setCreating(false);
                        setSelectedId(id);
                      }}
                    />
                  </DialogContent>
                </Dialog>
              </section>

              {/* Right: curator panel */}
              <section className="lg:col-span-7">
                {selected ? (
                  <CuratorPanel key={selected._id} family={selected} />
                ) : (
                  <div className="frame-archive flex h-full min-h-48 items-center justify-center rounded-sm bg-card p-10 text-center">
                    <p className="text-sm italic leading-relaxed text-muted-foreground">
                      Choose a register from your shelf,
                      <br />
                      or found a new one, to begin curating.
                    </p>
                  </div>
                )}
              </section>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

/* ------------------------------------------------------------------ */

/** Admin only: approve or decline curator requests, remove curators. */
function AccessPanel() {
  const people = useQuery(api.users.accessList);
  const setAccess = useMutation(api.users.setAccess);
  if (!people?.length) return null;
  const act = (
    userId: Id<"users">,
    status: "approved" | "declined",
    done: string,
  ) =>
    setAccess({ userId, status }).then(
      () => toast.success(done),
      (err) =>
        toast.error(
          err instanceof Error ? err.message : "Could not update access.",
        ),
    );
  const group = (status: "pending" | "approved", title: string) => {
    const list = people.filter((p) => p.status === status);
    if (!list.length) return null;
    return (
      <div>
        <p className="label-archival mb-2 text-muted-foreground">{title}</p>
        <ul className="divide-y divide-border rounded-sm border border-border bg-card">
          {list.map((p) => (
            <li
              key={p._id}
              className="flex flex-wrap items-center gap-3 px-4 py-3"
            >
              {p.image && (
                <img src={p.image} alt="" className="size-8 rounded-full" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate font-serif text-sm font-semibold">
                  {p.name ?? p.email}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {p.email}
                </p>
              </div>
              {status === "pending" ? (
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() =>
                      act(p._id, "approved", `${p.email} can now curate.`)
                    }
                  >
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => act(p._id, "declined", "Request declined.")}
                  >
                    Decline
                  </Button>
                </div>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() =>
                    act(p._id, "declined", `${p.email} can no longer curate.`)
                  }
                >
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      </div>
    );
  };
  return (
    <section className="mb-8 space-y-4" aria-label="Curator access">
      {group("pending", "Access requests")}
      {group("approved", "Curators")}
    </section>
  );
}

/* ------------------------------------------------------------------ */

function NewRegisterForm({
  onCreated,
}: {
  onCreated: (id: Id<"families">) => void;
}) {
  const create = useMutation(api.families.create);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Give the register a name.");
      return;
    }
    setBusy(true);
    try {
      const id = await create({
        name,
        description: description || undefined,
      });
      toast.success("A new register is opened.", {
        description: `${name.trim()} now waits for its first entry.`,
      });
      setName("");
      setDescription("");
      onCreated(id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <div className="space-y-3">
        <div>
          <Label
            htmlFor="family-name"
            className="label-archival text-muted-foreground"
          >
            Family Name
          </Label>
          <Input
            id="family-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. The Okafor Lineage"
            className="mt-1.5 bg-background/60 font-serif"
          />
        </div>
        <div>
          <Label
            htmlFor="family-desc"
            className="label-archival text-muted-foreground"
          >
            Description <span className="normal-case">(optional)</span>
          </Label>
          <Input
            id="family-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="A line or two about this house…"
            className="mt-1.5 bg-background/60 font-serif italic"
          />
        </div>
        <Button
          type="submit"
          disabled={busy}
          className="label-archival w-full gap-2"
        >
          {busy && <Loader2 className="size-3.5 animate-spin" />}
          Open Register
        </Button>
      </div>
    </form>
  );
}

function RegisterPicker({
  families,
  selectedId,
  userId,
  onSelect,
}: {
  families: (FamilyDoc & { memberCount: number })[];
  selectedId: Id<"families"> | null;
  userId?: Id<"users">;
  onSelect: (id: Id<"families">) => void;
}) {
  const removeFamily = useMutation(api.families.remove);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const selected = families.find((f) => f._id === selectedId);

  // Close the list on a click elsewhere or Escape.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={box} className="relative flex items-start gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((v) => !v)}
        className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md border border-input bg-card px-4 py-3 text-left shadow-xs transition-[color,box-shadow] outline-none hover:border-primary/40 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {selected ? (
          <span className="min-w-0">
            <span className="block truncate font-serif text-base font-semibold">
              {selected.name}
            </span>
            <span className="block truncate text-xs italic text-muted-foreground">
              /{selected.slug} · {selected.memberCount}{" "}
              {selected.memberCount === 1 ? "entry" : "entries"}
            </span>
          </span>
        ) : (
          <span className="text-sm italic text-muted-foreground">
            Choose a register…
          </span>
        )}
        <ChevronDown
          className={`size-4 shrink-0 opacity-50 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <ul
          role="listbox"
          aria-label="Registers"
          className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-md border bg-popover p-1 shadow-md"
        >
          {families.map((f) => (
            <li key={f._id} role="option" aria-selected={f._id === selectedId}>
              <button
                type="button"
                onClick={() => {
                  onSelect(f._id);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-3 rounded-sm px-3 py-2 text-left text-sm hover:bg-accent ${
                  f._id === selectedId ? "bg-accent/60" : ""
                }`}
              >
                <span className="min-w-0 truncate font-serif">{f.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  /{f.slug} · {f.memberCount}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {selected?.createdBy === userId && (
        <button
          type="button"
          title="Dissolve this register"
          onClick={() => setConfirming(true)}
          className="rounded-sm p-2 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 className="size-4" />
        </button>
      )}

      {selected && (
        <AlertDialog open={confirming} onOpenChange={setConfirming}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Dissolve “{selected.name}”?</AlertDialogTitle>
              <AlertDialogDescription>
                Every entry within it will be struck from the record. This
                cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep it</AlertDialogCancel>
              <AlertDialogAction
                onClick={async () => {
                  try {
                    await removeFamily({ familyId: selected._id });
                    toast.success("The register has been dissolved.");
                  } catch (err) {
                    toast.error(
                      err instanceof Error ? err.message : "Could not delete.",
                    );
                  }
                }}
                className="bg-destructive text-white hover:bg-destructive/90"
              >
                Dissolve
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function CuratorPanel({ family }: { family: FamilyDoc }) {
  const people = useQuery(api.people.listByFamily, {
    familyId: family._id,
  });
  const removePerson = useMutation(api.people.remove);
  const repairCycles = useMutation(api.people.repairCycles);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Person | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Person | null>(null);

  // Every person on the platform: parents and partners may come from any
  // register, and names in the ledger resolve across the archive.
  const everyone = useQuery(api.people.listEveryone);
  const byId = useMemo(
    () =>
      new Map([...(everyone ?? []), ...(people ?? [])].map((p) => [p._id, p])),
    [everyone, people],
  );

  const nameOf = (id?: Id<"people">) => byId.get(id!)?.name ?? "—";

  const memberIds = useMemo(
    () => new Set((people ?? []).map((p) => p._id)),
    [people],
  );
  // Children of this register's members who are recorded in another register:
  // shown here too (the tree shows them), but they cannot be struck from a
  // register they are not on.
  const childrenElsewhere = useMemo(
    () =>
      [...(everyone ?? [])]
        .filter(
          (p) =>
            !memberIds.has(p._id) &&
            ((p.fatherId != null && memberIds.has(p.fatherId)) ||
              (p.motherId != null && memberIds.has(p.motherId))),
        )
        .sort(
          (a, b) =>
            (a.birthYear ?? 9999) - (b.birthYear ?? 9999) ||
            a.name.localeCompare(b.name),
        ),
    [everyone, memberIds],
  );
  const rows = [
    ...[...(people ?? [])]
      .sort(
        (a, b) =>
          (a.birthYear ?? 9999) - (b.birthYear ?? 9999) ||
          a.name.localeCompare(b.name),
      )
      .map((person) => ({ person, elsewhere: null as string | null })),
    ...childrenElsewhere.map((person) => ({
      person,
      elsewhere: person.familyName,
    })),
  ];

  return (
    <div className="frame-archive rounded-sm bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 p-5">
        <div>
          <h2 className="font-serif text-xl font-semibold">{family.name}</h2>
          <p className="text-xs italic text-muted-foreground">
            {people?.length ?? 0} entries in the ledger
            {childrenElsewhere.length > 0 &&
              ` · ${childrenElsewhere.length} ${
                childrenElsewhere.length === 1 ? "child" : "children"
              } from other registers`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button asChild size="sm" variant="outline" className="gap-2">
            <Link to={`/families/${family.slug}`}>
              <BookOpen className="size-3.5" /> View Tree
            </Link>
          </Button>
          <Button
            size="sm"
            variant="outline"
            title="Detect and undo impossible relationships"
            onClick={async () => {
              try {
                const n = await repairCycles({ familyId: family._id });
                toast.success(
                  n === 0
                    ? "No tangled links found."
                    : `Untangled ${n} link${n === 1 ? "" : "s"}.`,
                );
              } catch (err) {
                toast.error(
                  err instanceof Error ? err.message : "Could not repair.",
                );
              }
            }}
          >
            Untangle Links
          </Button>
          <Button
            size="sm"
            className="label-archival gap-2"
            onClick={() => {
              setEditing(null);
              setDialogOpen(true);
            }}
          >
            <Plus className="size-3.5" /> Add Entry
          </Button>
        </div>
      </div>

      {people === undefined ? (
        <div className="flex justify-center py-16">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      ) : people.length === 0 ? (
        <p className="p-10 text-center text-sm italic text-muted-foreground">
          The ledger is blank. Add the first entry — perhaps the eldest known
          forebear.
        </p>
      ) : (
        <div className="overflow-x-auto p-2">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border/60 text-muted-foreground">
                <th className="px-3 py-2 label-archival text-[11px] font-medium">
                  Name
                </th>
                <th className="px-3 py-2 label-archival text-[11px] font-medium">
                  Years
                </th>
                <th className="hidden px-3 py-2 label-archival text-[11px] font-medium sm:table-cell">
                  Father
                </th>
                <th className="hidden px-3 py-2 label-archival text-[11px] font-medium sm:table-cell">
                  Mother
                </th>
                <th className="hidden px-3 py-2 label-archival text-[11px] font-medium md:table-cell">
                  Partner
                </th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ person, elsewhere }) => (
                  <tr
                    key={person._id}
                    className="border-b border-border/40 last:border-0 hover:bg-secondary/40"
                  >
                    <td className="px-3 py-2 font-serif font-medium">
                      <span className="flex items-center gap-2">
                        {person.imageUrl ? (
                          <img
                            src={person.imageUrl}
                            alt=""
                            className="size-6 shrink-0 rounded-full border border-border object-cover"
                          />
                        ) : null}
                        {person.sex === "male"
                          ? "♂ "
                          : person.sex === "female"
                            ? "♀ "
                            : ""}
                        <span className="truncate">{person.name}</span>
                      </span>
                    </td>
                    <td className="px-3 py-2 text-xs italic tabular-nums text-muted-foreground">
                      {person.birthYear || person.deathYear
                        ? `${person.birthYear ?? "?"} – ${person.deathYear ?? ""}`
                        : "—"}
                    </td>
                    <td className="hidden px-3 py-2 text-xs text-muted-foreground sm:table-cell">
                      {nameOf(person.fatherId)}
                    </td>
                    <td className="hidden px-3 py-2 text-xs text-muted-foreground sm:table-cell">
                      {nameOf(person.motherId)}
                    </td>
                    <td className="hidden px-3 py-2 text-xs text-muted-foreground md:table-cell">
                      {nameOf(person.partnerId)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <button
                        type="button"
                        title="Amend entry"
                        onClick={() => {
                          setEditing(person);
                          setDialogOpen(true);
                        }}
                        className="rounded-sm p-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                      >
                        <Pencil className="size-3.5" />
                      </button>
                      {elsewhere ? (
                        <span
                          title={`Registered in ${elsewhere}`}
                          className="px-1.5 text-[10px] italic text-muted-foreground"
                        >
                          {elsewhere}
                        </span>
                      ) : (
                        <button
                          type="button"
                          title="Strike entry"
                          onClick={() => setPendingDelete(person)}
                          className="rounded-sm p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      <PersonDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        familyId={family._id}
        members={people ?? []}
        allPeople={everyone ?? []}
        editing={editing}
        onOpenEntry={(id) => {
          const p = people?.find((x) => x._id === id);
          if (p) setEditing(p);
        }}
      />

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(o) => !o && setPendingDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Strike {pendingDelete?.name} from this register?
            </AlertDialogTitle>
            <AlertDialogDescription>
              They leave this register. If no other register still holds them,
              their entry and every link to them are deleted. This cannot be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep entry</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (!pendingDelete) return;
                try {
                  await removePerson({
                    personId: pendingDelete._id,
                    familyId: family._id,
                  });
                  toast.success("Entry struck from this register.");
                } catch (err) {
                  toast.error(
                    err instanceof Error ? err.message : "Could not delete.",
                  );
                }
              }}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              Strike entry
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/* ------------------------------------------------------------------ */

/** Cuts the framed square out of a photo at 256×256 (JPEG; white behind
 *  any transparency, which JPEG can't keep). */
async function cropToBlob(src: string, area: Area): Promise<Blob> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 256, 256);
  ctx.drawImage(img, area.x, area.y, area.width, area.height, 0, 0, 256, 256);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) =>
        b
          ? resolve(b)
          : reject(new Error("The photograph could not be prepared.")),
      "image/jpeg",
      0.9,
    ),
  );
}

function PersonDialog({
  open,
  onOpenChange,
  familyId,
  members,
  allPeople,
  editing,
  onOpenEntry,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  familyId: Id<"families">;
  members: Person[];
  allPeople: (Person & { familyName?: string })[];
  editing: Person | null;
  onOpenEntry: (id: Id<"people">) => void;
}) {
  const create = useMutation(api.people.create);
  const update = useMutation(api.people.update);
  const add = useMutation(api.people.addToRegister);
  const generateUploadUrl = useMutation(api.people.generateUploadUrl);
  const localIds = useMemo(() => new Set(members.map((m) => m._id)), [members]);
  // Anyone may be named as a parent or partner, whatever register holds them.
  const otherPeople = useMemo(
    () => allPeople.filter((p) => !localIds.has(p._id)),
    [allPeople, localIds],
  );
  const [form, setForm] = useState<PersonFormState>(EMPTY_FORM);
  const [prefillKey, setPrefillKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // True from the start of a save until the dialog is reopened: the new row
  // arrives in `members` before the dialog closes, which would otherwise
  // prompt “already in this register” about the entry just created.
  const [closing, setClosing] = useState(false);
  // Matches already answered, so the prompt does not nag on every keystroke.
  const [asked, setAsked] = useState<string | null>(null);
  const [askedLocal, setAskedLocal] = useState<string | null>(null);
  const [nameOpen, setNameOpen] = useState(false);
  const [imageStorageId, setImageStorageId] = useState<Id<"_storage"> | null>(
    null,
  );
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [showDied, setShowDied] = useState(false);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [cropArea, setCropArea] = useState<Area | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Case-insensitive match for the name currently typed: this register's own
  // members first, then every other register — so a person already recorded
  // here is amended, and one recorded elsewhere can be added to this register.
  // Debounced so the global scan does not run on every keystroke.
  const [lookupName, setLookupName] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setLookupName(form.name.trim()), 300);
    return () => clearTimeout(t);
  }, [form.name]);
  const lookup = useQuery(api.lineage.lookupByName, { name: lookupName });
  const needle = form.name.trim().toLowerCase();
  const existingMatch = useMemo<NameMatch | null>(() => {
    if (!needle) return null;
    return (
      members.find(
        (m) => m.name.toLowerCase() === needle && m._id !== editing?._id,
      ) ?? null
    );
  }, [needle, members, editing]);
  // Same name recorded only in other registers — adding is a membership, not
  // a copy: the person and their marriages stay exactly as they are.
  const otherMatch = useMemo<NameMatch | null>(() => {
    if (!needle) return null;
    return (
      (lookup ?? []).find(
        (m) =>
          m._id !== editing?._id &&
          !inRegister(m, familyId) &&
          m.name.toLowerCase() === needle,
      ) ?? null
    );
  }, [needle, lookup, editing, familyId]);
  // Asked once per match, as soon as the typed name matches a person.
  const promptMatch =
    !editing && !closing && otherMatch && otherMatch._id !== asked
      ? otherMatch
      : null;
  const promptLocal =
    !editing && !closing && existingMatch && existingMatch._id !== askedLocal
      ? existingMatch
      : null;
  // Names on file that contain what is typed: the field doubles as a search bar.
  const suggestions = useMemo<NameMatch[]>(() => {
    const q = form.name.trim().toLowerCase();
    if (q.length < 2) return [];
    return [...(lookup ?? [])]
      .filter((m) => m._id !== editing?._id && m.name.toLowerCase().includes(q))
      .sort(
        (a, b) =>
          Number(!inRegister(a, familyId)) - Number(!inRegister(b, familyId)) ||
          a.name.localeCompare(b.name),
      )
      .slice(0, 6);
  }, [lookup, form.name, editing, familyId]);

  // Re-seed the form whenever the dialog opens for a different target.
  const targetKey = editing ? `edit:${editing._id}` : "create";
  if (open && prefillKey !== targetKey) {
    setPrefillKey(targetKey);
    setForm(
      editing
        ? {
            name: editing.name,
            sex: editing.sex ?? NONE,
            birthYear: editing.birthYear?.toString() ?? "",
            deathYear: editing.deathYear?.toString() ?? "",
            fatherId: str(editing.fatherId),
            motherId: str(editing.motherId),
            partnerId: str(editing.partnerId),
          }
        : EMPTY_FORM,
    );
    setImageStorageId(editing?.imageStorageId ?? null);
    setPreviewUrl(editing?.imageUrl ?? null);
    setShowDied(editing?.deathYear != null);
    setCropSrc(null);
    setAsked(null);
    setAskedLocal(null);
    setClosing(false);
    setNameOpen(false);
  }
  if (!open && prefillKey !== null) {
    setPrefillKey(null);
  }

  const born = yearOf(form.birthYear);
  const named = (p: Person) =>
    `${p.name}${p.birthYear ? ` (${p.birthYear})` : ""}`;
  const notSelf = (p: Person) => p._id !== editing?._id;
  const isSet = (v: string) => !!v && v !== NONE;
  const byYear = (a?: number, b?: number) => (a ?? 9999) - (b ?? 9999);

  // This register first, then everyone else, oldest first. An
  // already-recorded choice stays listed even if it no longer fits.
  const picks = (
    fit: (p: Person) => boolean,
    current: string,
  ): PickOption[] => {
    const list: PickOption[] = [
      ...members
        .filter(fit)
        .sort((a, b) => byYear(a.birthYear, b.birthYear))
        .map((m) => ({ value: m._id, label: named(m) })),
      ...otherPeople
        .filter(fit)
        .sort((a, b) => byYear(a.birthYear, b.birthYear))
        .map((m) => ({
          value: m._id,
          label: named(m),
          group: `From · ${m.familyName}`,
        })),
    ];
    if (isSet(current) && !list.some((o) => o.value === current)) {
      const p = allPeople.find((m) => m._id === current);
      list.unshift({
        value: current,
        label: p ? named(p) : "Recorded elsewhere",
      });
    }
    return list;
  };

  // Father / Mother: men or women (unrecorded sex stays listed) born before
  // this person (unknown years stay listed).
  const older = (p: Person) =>
    born == null || p.birthYear == null || p.birthYear < born;
  const parentPicks = (not: "male" | "female", current: string) =>
    picks((m) => notSelf(m) && m.sex !== not && older(m), current);
  // Picking one parent fills in the other with their recorded partner, if empty.
  const partnerIn = (id: string) =>
    allPeople.find((m) => m._id === id)?.partnerId;
  const pickParent = (
    role: "fatherId" | "motherId",
    other: "fatherId" | "motherId",
    id: string,
  ) => {
    const spouse = isSet(id) ? partnerIn(id) : undefined;
    set({
      [role]: id,
      ...(spouse &&
      !isSet(form[other]) &&
      allPeople.some((m) => m._id === spouse)
        ? { [other]: spouse }
        : {}),
    });
  };

  // Partner: the opposite sex (unrecorded sex stays listed), born within
  // 10 years of this person, not already partnered to someone else (picking
  // them would unlink their spouse).
  const partnered = new Set(
    allPeople
      .filter((m) => m.partnerId && m._id !== editing?._id)
      .flatMap((m) => [m._id as string, m.partnerId as string]),
  );
  const partnerPicks = picks(
    (p) =>
      notSelf(p) &&
      !partnered.has(p._id) &&
      (form.sex === NONE || !p.sex || p.sex !== form.sex) &&
      (born == null ||
        p.birthYear == null ||
        Math.abs(p.birthYear - born) <= 10),
    form.partnerId,
  );

  // A chosen photo is framed first: the curator drags/zooms a square, the
  // circle inside shows what the tree displays, and only that square uploads.
  const closeCrop = () => {
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc(null);
    if (fileRef.current) fileRef.current.value = "";
  };
  const handleFile = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Choose an image file.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Keep photographs under 5 MB.");
      return;
    }
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setCropArea(null);
    setCropSrc(URL.createObjectURL(file));
  };
  const confirmCrop = async () => {
    if (!cropSrc || !cropArea) return;
    setUploading(true);
    try {
      const blob = await cropToBlob(cropSrc, cropArea);
      const uploadUrl = await generateUploadUrl();
      const res = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": blob.type },
        body: blob,
      });
      if (!res.ok) throw new Error("The photograph could not be filed.");
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      setImageStorageId(storageId);
      setPreviewUrl(URL.createObjectURL(blob));
      closeCrop();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not upload photograph.",
      );
    } finally {
      setUploading(false);
    }
  };

  const removePhoto = () => {
    setImageStorageId(null);
    setPreviewUrl(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  const set = (patch: Partial<PersonFormState>) =>
    setForm((prev) => ({ ...prev, ...patch }));

  const pickSuggestion = (m: NameMatch) => {
    setNameOpen(false);
    // A member of this register is amended, never duplicated.
    if (inRegister(m, familyId)) {
      onOpenEntry(m._id);
      return;
    }
    set({ name: m.name });
  };

  // "Yes, the same person": add this registered person to this register
  // (membership only — one row, so the marriage exists once).
  const addToRegister = async (m: NameMatch) => {
    setAsked(m._id);
    setBusy(true);
    setClosing(true);
    try {
      await add({ personId: m._id, familyId });
      toast.success("Added to this register.", { description: m.name });
      onOpenChange(false);
    } catch (err) {
      setClosing(false);
      setAsked(null);
      toast.error(
        err instanceof Error ? err.message : "Could not add to the register.",
      );
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setClosing(true);
    const payload = {
      name: form.name.trim(),
      sex:
        form.sex === "male" || form.sex === "female"
          ? (form.sex as "male" | "female")
          : undefined,
      birthYear: yearOf(form.birthYear),
      deathYear: yearOf(form.deathYear),
      fatherId: unstr(form.fatherId),
      motherId: unstr(form.motherId),
      partnerId: unstr(form.partnerId),
      imageStorageId: imageStorageId ?? undefined,
    };
    try {
      if (editing) {
        await update({ personId: editing._id, ...payload });
        toast.success("The entry has been amended.");
      } else {
        await create({ familyId, ...payload });
        toast.success("Entered into the register.", {
          description: payload.name,
        });
      }
      onOpenChange(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not save.";
      setClosing(false);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!form.name.trim()) {
      toast.error("Every entry needs a name.");
      return;
    }
    await save();
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-serif">
              {editing ? `Amend — ${editing.name}` : "A New Entry"}
            </DialogTitle>
          </DialogHeader>

          <div className="grid gap-4 py-2">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Label
                  htmlFor="person-name"
                  className="label-archival text-muted-foreground"
                >
                  Full Name
                </Label>
                <div
                  className="relative"
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget)) {
                      setNameOpen(false);
                    }
                  }}
                >
                  <Input
                    id="person-name"
                    value={form.name}
                    onChange={(e) => {
                      set({ name: e.target.value });
                      setNameOpen(true);
                    }}
                    onFocus={() => setNameOpen(true)}
                    placeholder="e.g. Edmund Whitmore"
                    autoComplete="off"
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded={nameOpen && suggestions.length > 0}
                    aria-controls="name-suggestions"
                    className="mt-1.5 bg-background/60 font-serif"
                  />
                  {nameOpen && suggestions.length > 0 && (
                    <div
                      id="name-suggestions"
                      role="listbox"
                      aria-label="Names already on file"
                      // Keeps the input focused so a click lands before blur.
                      onMouseDown={(e) => e.preventDefault()}
                      className="absolute inset-x-0 top-full z-10 mt-1 max-h-56 overflow-auto rounded-sm border border-border bg-popover p-1 shadow-md"
                    >
                      {suggestions.map((m) => (
                        <button
                          key={m._id}
                          type="button"
                          role="option"
                          aria-selected={false}
                          onClick={() => pickSuggestion(m)}
                          className="flex w-full items-baseline gap-2 rounded-sm px-2 py-1.5 text-left hover:bg-accent/10 focus:bg-accent/10 focus:outline-none"
                        >
                          <span className="min-w-0 truncate font-serif text-[13px]">
                            {m.name}
                            {m.birthYear && (
                              <span className="ml-1 text-[11px] text-muted-foreground">
                                b. {m.birthYear}
                              </span>
                            )}
                          </span>
                          <span className="ml-auto shrink-0 text-[9px] tracking-wider text-muted-foreground uppercase">
                            {inRegister(m, familyId)
                              ? "This register"
                              : m.familyName}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {existingMatch && (
                  <p className="mt-1.5 text-[11px] italic leading-snug text-muted-foreground">
                    <span className="mr-1.5 inline-flex rounded-full bg-accent/10 px-1.5 py-0.5 text-[9px] font-semibold not-italic tracking-wider uppercase text-accent-foreground">
                      Exists
                    </span>
                    {existingMatch.name} is already in this register. Open their
                    entry to amend it, or use another name if this is a
                    different person.
                  </p>
                )}
              </div>

              <div>
                <Label className="label-archival text-muted-foreground">
                  Sex
                </Label>
                <Select value={form.sex} onValueChange={(v) => set({ sex: v })}>
                  <SelectTrigger className="mt-1.5">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Unrecorded</SelectItem>
                    <SelectItem value="male">Male</SelectItem>
                    <SelectItem value="female">Female</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label
                    htmlFor="birth-year"
                    className="label-archival text-muted-foreground"
                  >
                    Born
                  </Label>
                  <Input
                    id="birth-year"
                    inputMode="numeric"
                    value={form.birthYear}
                    onChange={(e) => set({ birthYear: e.target.value })}
                    placeholder="1889"
                    className="mt-1.5 bg-background/60 tabular-nums"
                  />
                </div>
                <div>
                  <Label
                    htmlFor="death-year"
                    className="label-archival text-muted-foreground"
                  >
                    Died
                  </Label>
                  {showDied ? (
                    <Input
                      id="death-year"
                      inputMode="numeric"
                      value={form.deathYear}
                      onChange={(e) => set({ deathYear: e.target.value })}
                      placeholder="1924"
                      className="mt-1.5 bg-background/60 tabular-nums"
                    />
                  ) : (
                    <label
                      htmlFor="died-toggle"
                      className="mt-1.5 flex h-9 cursor-pointer items-center gap-2 rounded-sm border border-dashed border-border bg-background/40 px-3"
                    >
                      <Checkbox
                        id="died-toggle"
                        checked={false}
                        onCheckedChange={(v) => setShowDied(v === true)}
                      />
                    </label>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <SearchField
                label="Father"
                value={form.fatherId}
                options={parentPicks("female", form.fatherId)}
                onChange={(v) => pickParent("fatherId", "motherId", v)}
              />
              <SearchField
                label="Mother"
                value={form.motherId}
                options={parentPicks("male", form.motherId)}
                onChange={(v) => pickParent("motherId", "fatherId", v)}
              />
            </div>
            <SearchField
              label="Partner"
              value={form.partnerId}
              options={partnerPicks}
              onChange={(v) => set({ partnerId: v })}
            />

            <div>
              <Label className="label-archival text-muted-foreground">
                Photograph
              </Label>
              {cropSrc ? (
                <div className="mt-1.5 space-y-3">
                  <div className="relative h-64 w-full overflow-hidden rounded-sm bg-muted">
                    <Cropper
                      image={cropSrc}
                      crop={crop}
                      zoom={zoom}
                      aspect={1}
                      maxZoom={8}
                      showGrid={false}
                      onCropChange={setCrop}
                      onZoomChange={setZoom}
                      onCropComplete={(_, px) => setCropArea(px)}
                      classes={{
                        // The circle inside the square: what the tree shows.
                        cropAreaClassName:
                          "after:pointer-events-none after:absolute after:inset-0 after:rounded-full after:border-2 after:border-white/90 after:content-['']",
                      }}
                    />
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={8}
                    step={0.01}
                    value={zoom}
                    onChange={(e) => setZoom(Number(e.target.value))}
                    aria-label="Zoom photograph"
                    className="w-full accent-primary"
                  />
                  <p className="text-xs italic text-muted-foreground">
                    Drag to move, scroll or pinch to zoom. The circle shows what
                    the tree will display.
                  </p>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={closeCrop}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={!cropArea || uploading}
                      onClick={confirmCrop}
                      className="gap-2"
                    >
                      {uploading && (
                        <Loader2 className="size-3.5 animate-spin" />
                      )}
                      Use this framing
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="mt-1.5 flex flex-wrap items-center gap-3">
                  {previewUrl ? (
                    <img
                      src={previewUrl}
                      alt=""
                      className="size-12 rounded-full border border-border object-cover"
                    />
                  ) : (
                    <div className="flex size-12 items-center justify-center rounded-full border border-dashed border-border text-muted-foreground">
                      <ImagePlus className="size-4" />
                    </div>
                  )}
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleFile(e.target.files?.[0])}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={uploading}
                    onClick={() => fileRef.current?.click()}
                    className="gap-2"
                  >
                    {uploading ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <ImagePlus className="size-3.5" />
                    )}
                    {previewUrl ? "Replace" : "Add photo"}
                  </Button>
                  {previewUrl && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={removePhoto}
                      className="gap-2 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" /> Remove
                    </Button>
                  )}
                </div>
              )}
            </div>

            <p className="text-xs italic leading-relaxed text-muted-foreground">
              Children who share a father or mother are gathered as siblings
              automatically. Partners are joined with a single bond.
            </p>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              onClick={submit}
              disabled={busy}
              className="label-archival gap-2"
            >
              {busy && <Loader2 className="size-3.5 animate-spin" />}
              {editing ? "Amend Entry" : "Add Entry"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={promptMatch != null}
        onOpenChange={(o) => {
          if (!o && promptMatch) setAsked(promptMatch._id);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-serif">
              Add this person to the register?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {promptMatch && (
                <>
                  “{promptMatch.name}” is already recorded in{" "}
                  {promptMatch.familyName || "another register"}. Add them to
                  this register as the same person? They stay one entry, so
                  their marriages and details are the ones already on file.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not now</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={() => promptMatch && addToRegister(promptMatch)}
            >
              Add to this register
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={promptLocal != null}
        onOpenChange={(o) => {
          if (!o && promptLocal) setAskedLocal(promptLocal._id);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-serif">
              Already in this register
            </AlertDialogTitle>
            <AlertDialogDescription>
              {promptLocal && (
                <>
                  “{promptLocal.name}” is already registered here. Open their
                  entry to amend it, or choose “Not now” and use another name
                  if this is a different person.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not now</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!promptLocal) return;
                setAskedLocal(promptLocal._id);
                onOpenEntry(promptLocal._id);
              }}
            >
              Open entry
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
