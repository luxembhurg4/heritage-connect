import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Maximize2, Minimize2, X } from "lucide-react";
import ReactFlow, {
  Background,
  BaseEdge,
  ControlButton,
  Controls,
  Handle,
  MiniMap,
  Panel,
  Position,
  type EdgeProps,
  type NodeProps,
  type ReactFlowInstance,
} from "reactflow";
import "reactflow/dist/style.css";
import ring from "@/assets/couple-ring.png";
import { firstName } from "@/lib/name";
import { cn } from "@/lib/utils";
import { TreeExport } from "./TreeExport";
import {
  BIG_CAPTION_HEIGHT,
  BIG_HEIGHT,
  BIG_WIDTH,
  buildLayout,
  CAPTION_HEIGHT,
  NODE_HEIGHT,
  NODE_WIDTH,
  type Person,
  type PersonNodeData,
} from "./treeLayout";

// shortcut: targets reactflow v11 API. v12 moved to @xyflow/react — upgrade
// by swapping the import; props used here (fitView, zoomOnScroll) stay the same.

const nodeTypes = { person: PersonNode, union: UnionNode, junction: JunctionNode };
const edgeTypes = { tree: TreeEdge };

const cardSize = (node?: { data?: unknown }) => {
  const large = (node?.data as PersonNodeData | undefined)?.large;
  return large
    ? { w: BIG_WIDTH, h: BIG_HEIGHT }
    : { w: NODE_WIDTH, h: NODE_HEIGHT };
};

const lifeYears = (person: Person) => {
  if (person.birthYear && person.deathYear) {
    return `${person.birthYear} – ${person.deathYear}`;
  }
  if (person.birthYear) return `b. ${person.birthYear}`;
  if (person.deathYear) return `d. ${person.deathYear}`;
  return "";
};

const relationsOf = (person: Person, byId: Map<string, Person>) => {
  const parentNames = [person.fatherId, person.motherId]
    .map((id) => (id ? byId.get(id) : undefined))
    .filter((p): p is Person => !!p)
    .map((p) => p.name);
  const partner =
    (person.partnerId ? byId.get(person.partnerId) : undefined) ??
    [...byId.values()].find((p) => p.partnerId === person._id);
  const children = [...byId.values()]
    .filter((p) => p.fatherId === person._id || p.motherId === person._id)
    .sort((a, b) => (a.birthYear ?? 9999) - (b.birthYear ?? 9999))
    .map((p) => p.name);
  return {
    parentNames,
    partnerNames: partner ? [partner.name] : [],
    children,
  };
};

function RelationRow({
  label,
  names,
  numbered,
}: {
  label: string;
  names: string[];
  numbered?: boolean;
}) {
  if (names.length === 0) return null;
  return (
    <div className="grid grid-cols-[64px_minmax(0,1fr)] gap-3">
      <dt className="pt-0.5 font-sans text-[9px] font-semibold uppercase leading-none tracking-[0.16em] text-muted-foreground">
        {label}
      </dt>
      <dd className="font-serif text-[13px] leading-snug text-foreground">
        {numbered ? (
          <ol className="list-decimal space-y-0.5 pl-4 marker:font-sans marker:text-[11px] marker:text-muted-foreground">
            {names.map((name, i) => (
              <li key={`${name}-${i}`}>{name}</li>
            ))}
          </ol>
        ) : (
          names.join(" · ")
        )}
      </dd>
    </div>
  );
}

interface FamilyTreeCanvasProps {
  people: Person[];
  // This register and the ones joined to it (lineage.linked), once loaded.
  linked?: {
    families: { _id: string; name: string }[];
    people: (Person & { familyId: string })[];
  };
  focusId: string | null;
  onFocusChange?: (id: string) => void;
  // Register name, for the exported image's file name.
  name?: string;
}

export default function FamilyTreeCanvas({
  people,
  linked,
  focusId,
  onFocusChange,
  name = "Family",
}: FamilyTreeCanvasProps) {
  const localIds = useMemo(() => new Set(people.map((p) => p._id)), [people]);
  // From other registers: spouses who married in, and everyone descended
  // from this register (with their spouses). Their lines fold until a card
  // is clicked; ancestors recorded elsewhere stay in their own register.
  const { all, badges } = useMemo(() => {
    const badges = new Map<string, string>();
    if (!linked) return { all: people, badges };
    const byId = new Map(linked.people.map((p) => [p._id, p]));
    const kids = new Map<string, Person[]>();
    for (const p of linked.people)
      for (const id of [p.fatherId, p.motherId])
        if (id) kids.set(id, [...(kids.get(id) ?? []), p]);
    const keep = new Map(people.map((p) => [p._id, p]));
    const queue = [...people];
    const add = (p?: Person) => {
      if (!p || keep.has(p._id)) return;
      keep.set(p._id, p);
      queue.push(p);
    };
    for (let i = 0; i < queue.length; i++) {
      add(byId.get(queue[i].partnerId ?? ""));
      kids.get(queue[i]._id)?.forEach(add);
    }
    const register = new Map(linked.families.map((f) => [f._id, f.name]));
    for (const p of keep.values())
      if (!localIds.has(p._id))
        badges.set(p._id, `❦ ${register.get(byId.get(p._id)!.familyId) ?? ""}`);
    return { all: [...keep.values()], badges };
  }, [people, linked, localIds]);
  const peopleById = useMemo(() => {
    const map = new Map<string, Person>();
    for (const p of linked?.people ?? []) map.set(p._id, p);
    for (const p of people) map.set(p._id, p);
    return map;
  }, [people, linked]);

  // Unset = the layout picks a default from the register's depth. Clicking
  // a card reveals everything below that person; the stepper resets that.
  const [generations, setGenerations] = useState<number>();
  const [opened, setOpened] = useState(() => new Set<string>());
  const [wrapped, setWrapped] = useState(true);
  const { nodes, edges, total, shown } = useMemo(
    () => buildLayout(all, focusId, badges, generations, opened, wrapped),
    [all, focusId, badges, generations, opened, wrapped],
  );
  // Fit the tree once React Flow has measured newly shown cards.
  // shortcut: fixed 50 ms wait for measuring — upgrade to useNodesInitialized
  // if the tree is ever wrapped in a ReactFlowProvider.
  const refit = () =>
    window.setTimeout(() => flow?.fitView({ maxZoom: 1, duration: 300 }), 50);
  const step = (n: number) => {
    setGenerations(n);
    setOpened(new Set());
    refit();
  };
  // Folded cards (the ones with a +N badge) open their hidden branch when
  // picked; clicking any other card only highlights it, so the layout stays put.
  const open = (id: string) => {
    const partnerId = (
      nodes.find((n) => n.id === id)?.data as PersonNodeData | undefined
    )?.person.partnerId;
    const isFolded = nodes.some(
      (n) =>
        (n.id === id || n.id === partnerId) &&
        !!(n.data as PersonNodeData).hidden,
    );
    if (!isFolded) return;
    refit();
    setOpened((s) => new Set(s).add(id));
  };

  // fitView only runs on init. Picking a name in "Centre upon" centres on
  // them; a click on a card only highlights (and reveals), a double click centres
  // and opens their profile block.
  const [flow, setFlow] = useState<ReactFlowInstance | null>(null);
  const centredOn = useRef(focusId);
  const centre = (id: string) => {
    const node = flow?.getNode(id);
    if (!flow || !node) return;
    const { w, h } = cardSize(node);
    flow.setCenter(
      node.position.x + w / 2,
      node.position.y + h / 2,
      { zoom: Math.max(flow.getZoom(), 0.8), duration: 400 },
    );
  };
  useEffect(() => {
    if (!flow || !focusId || centredOn.current === focusId) return;
    centredOn.current = focusId;
    const node = flow.getNode(focusId);
    if (node) {
      const { w, h } = cardSize(node);
      flow.setCenter(
        node.position.x + w / 2,
        node.position.y + h / 2,
        {
          zoom: Math.max(flow.getZoom(), 0.8),
          duration: 400,
        },
      );
    }
  }, [flow, focusId]);
  const pick = (id: string) => {
    if (!localIds.has(id)) return; // foreign spouses aren't in this register
    centredOn.current = id; // a click highlights without moving the view
    onFocusChange?.(id);
  };

  // Clicking the background hides the highlight (the person stays picked,
  // so their branch stays open); it shows again once focus changes.
  const [plainFor, setPlainFor] = useState<string | null>(null);

  // Read-only profile block opened by double-clicking a card. It floats over
  // the centred card and closes on X, Escape, or an outside click.
  const [profileId, setProfileId] = useState<string | null>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!profileId) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!profileRef.current?.contains(event.target as Node)) setProfileId(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setProfileId(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [profileId]);

  // Controls fade after 5 s without activity in the tree, for a clean view.
  const [idle, setIdle] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const wake = () => {
    setIdle(false);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setIdle(true), 5000);
  };
  useEffect(() => {
    timer.current = window.setTimeout(() => setIdle(true), 5000);
    return () => window.clearTimeout(timer.current);
  }, []);

  // Full screen: just the tree area (its controls live inside it). Esc exits.
  const wrapRef = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  useEffect(() => {
    const onChange = () =>
      setFull(document.fullscreenElement === wrapRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // Refit whenever the canvas changes size (window resized or snapped, full
  // screen). Small height-only changes are skipped: phone browsers resize the
  // page as the address bar slides while scrolling.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !flow) return;
    let last = { w: el.clientWidth, h: el.clientHeight };
    let timer: number | undefined;
    const observer = new ResizeObserver(() => {
      const w = el.clientWidth,
        h = el.clientHeight;
      if (w === last.w && Math.abs(h - last.h) < 100) return;
      last = { w, h };
      window.clearTimeout(timer);
      timer = window.setTimeout(
        () => flow.fitView({ maxZoom: 1, duration: 200 }),
        150,
      );
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [flow]);
  const toggleFull = () =>
    document.fullscreenElement
      ? document.exitFullscreen()
      : wrapRef.current?.requestFullscreen();
  // The dialog opens outside the full-screen tree, so leave full screen first.
  const [exporting, setExporting] = useState(false);
  const startExport = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    setExporting(true);
  };
  const profile = profileId ? peopleById.get(profileId) : undefined;
  const relations = profile ? relationsOf(profile, peopleById) : undefined;
  const hasRelations = !!relations && Object.values(relations).some(
    (names) => names.length > 0,
  );

  return (
    <div
      ref={wrapRef}
      className="tree-canvas group/tree relative h-full w-full bg-white dark:bg-background"
      data-idle={idle}
      // Exports copy the cards' live styles, so the highlight is hidden while saving.
      data-plain={exporting || (plainFor !== null && plainFor === focusId)}
      onPointerMove={wake}
      onPointerDown={wake}
      onWheel={wake}
      onKeyDown={wake}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onInit={setFlow}
        onNodeClick={(_, node) => {
          pick(node.id);
          setPlainFor(null);
          open(node.id);
        }}
        onNodeDoubleClick={(_, node) => {
          centre(node.id);
          if (node.type === "person") setProfileId(node.id);
        }}
        onPaneClick={() => setPlainFor(focusId)}
        zoomOnDoubleClick={false}
        fitView
        // Without a cap, a register of one or two people opens at 3× zoom.
        fitViewOptions={{ maxZoom: 1 }}
        zoomOnScroll
        zoomOnPinch
        panOnDrag
        panOnScroll
        nodesDraggable={false}
        nodesConnectable={false}
        minZoom={0.2}
        maxZoom={3}
        proOptions={{ hideAttribution: true }}
      >
        <Background />
        <Controls position="top-left" fitViewOptions={{ maxZoom: 1 }}>
          {/* Hidden where the browser can't full-screen an element (iPhone Safari). */}
          {document.fullscreenEnabled && (
            <ControlButton
              onClick={toggleFull}
              title={full ? "Exit full screen" : "Full screen"}
              aria-label={full ? "Exit full screen" : "Full screen"}
            >
              {full ? <Minimize2 /> : <Maximize2 />}
            </ControlButton>
          )}
          <ControlButton
            onClick={startExport}
            title="Save as image"
            aria-label="Save as image"
          >
            <Download />
          </ControlButton>
        </Controls>
        <Panel
          position="top-right"
          className="flex items-center gap-2 rounded-sm border border-border bg-card px-2.5 py-1 text-xs shadow-sm"
        >
          <button
            type="button"
            title={
              wrapped
                ? "Switch to the full-width tree"
                : "Switch to the 16:9 wrapped tree"
            }
            onClick={() => {
              setWrapped((v) => !v);
              refit();
            }}
            className="rounded-sm border border-border px-1.5 py-0.5 transition-colors hover:border-primary hover:text-primary"
          >
            {wrapped ? "16:9" : "Wide"}
          </button>
          <span className="text-muted-foreground">Generations</span>
          <button
            type="button"
            aria-label="Show one generation fewer"
            disabled={shown <= 1}
            onClick={() => step(shown - 1)}
            className={stepClass}
          >
            −
          </button>
          <span aria-live="polite" className="tabular-nums">
            {shown} of {total}
          </span>
          <button
            type="button"
            aria-label="Show one more generation"
            disabled={shown >= total}
            onClick={() => step(shown + 1)}
            className={stepClass}
          >
            +
          </button>
        </Panel>
        <MiniMap
          pannable
          zoomable
          nodeColor={(node) =>
            node.type === "union" || node.type === "junction"
              ? "transparent"
              : (node.data as PersonNodeData).focused
                ? "#e11d48"
                : "#a1a1aa"
          }
        />
      </ReactFlow>
      {profile && relations && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center p-3">
          <div
            ref={profileRef}
            role="dialog"
            aria-label={`Profile: ${profile.name}`}
            className="pointer-events-auto relative flex h-[480px] w-[360px] max-h-full max-w-full flex-col overflow-hidden rounded-md border border-border bg-card shadow-2xl"
          >
            <div className="relative h-[116px] shrink-0 overflow-hidden bg-primary">
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-br from-primary-foreground/10 via-transparent to-primary-foreground/10"
              />
              <div
                aria-hidden="true"
                className="absolute -right-16 -top-24 size-60 rounded-full border border-primary-foreground/15"
              />
              <div
                aria-hidden="true"
                className="absolute -right-6 -top-14 size-40 rounded-full border border-primary-foreground/10"
              />
              <div
                aria-hidden="true"
                className="absolute -bottom-24 -left-14 size-60 rounded-full border border-primary-foreground/10"
              />
              <span className="absolute left-5 top-4 max-w-[220px] truncate font-sans text-[9px] font-semibold uppercase tracking-[0.18em] text-primary-foreground/75">
                {name}
              </span>
              <span
                aria-hidden="true"
                className="absolute bottom-2.5 right-5 font-serif text-lg italic leading-none text-primary-foreground/60"
              >
                ❦
              </span>
            </div>
            <button
              type="button"
              aria-label="Close profile"
              onClick={() => setProfileId(null)}
              className="absolute right-2.5 top-2.5 z-10 flex size-8 items-center justify-center rounded-full border border-border bg-card/90 text-foreground shadow-sm transition-colors hover:bg-card"
            >
              <X className="size-4" />
            </button>
            <div className="-mt-20 flex shrink-0 justify-center">
              <div className="relative h-[164px] w-[130px] overflow-hidden rounded-full border-4 border-card bg-secondary shadow-lg">
                {profile.imageUrl ? (
                  <img
                    src={profile.imageUrl}
                    alt=""
                    className="size-full object-cover"
                  />
                ) : (
                  <span
                    className={cn(
                      "flex size-full items-center justify-center font-serif text-[64px] font-bold",
                      profile.sex === "female"
                        ? "text-accent-foreground"
                        : "text-primary",
                    )}
                    aria-hidden="true"
                  >
                    {profile.name.trim().charAt(0).toUpperCase()}
                  </span>
                )}
              </div>
            </div>
            <div className="mt-2 shrink-0 px-6 text-center">
              <h2 className="line-clamp-2 font-serif text-[22px] font-semibold leading-[1.15] text-foreground">
                {profile.name}
              </h2>
              {lifeYears(profile) && (
                <p className="mt-0.5 text-sm italic text-muted-foreground">
                  {lifeYears(profile)}
                </p>
              )}
            </div>
            <div className="mx-7 mt-3 shrink-0 border-t border-border" />
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-7 pb-4 pt-2.5">
              {hasRelations ? (
                <dl className="space-y-2.5">
                  <RelationRow label="Parents" names={relations.parentNames} />
                  <RelationRow label="Partner" names={relations.partnerNames} />
                  <RelationRow
                    label="Children"
                    names={relations.children.map(firstName)}
                    numbered
                  />
                </dl>
              ) : (
                <p className="pt-2 text-center text-xs italic text-muted-foreground">
                  No recorded relations yet.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
      <TreeExport
        open={exporting}
        onOpenChange={setExporting}
        flow={flow}
        viewport={() =>
          wrapRef.current?.querySelector<HTMLElement>(".react-flow__viewport")
        }
        name={name}
      />
    </div>
  );
}

const stepClass =
  "flex size-6 items-center justify-center rounded-full border border-border text-sm hover:border-primary hover:text-primary disabled:pointer-events-none disabled:opacity-40";

/* ── node ─────────────────────────────────────────────────────── */

function PersonNode({ data }: NodeProps<PersonNodeData>) {
  const { person, focused, hidden, partner, large } = data;
  const frameW = large ? 217 : 124;
  const frameH = large ? 273 : 156;

  const years = lifeYears(person);

  return (
    <div
      className={cn(
        "relative flex flex-col items-center rounded-lg",
        focused
          ? "ring-2 ring-primary ring-offset-4 ring-offset-background group-data-[plain=true]/tree:ring-0 group-data-[plain=true]/tree:ring-offset-0"
          : "",
      )}
      style={{ width: large ? BIG_WIDTH : NODE_WIDTH, height: large ? BIG_HEIGHT : NODE_HEIGHT }}
      title={person.name}
    >
      {/* Edges need handles. Unnamed ones carry parent→child lines; l/r carry ⚭.
          Fixed height keeps l/r level with the union point on the ⚭ line.
          Top/Bottom come first because React Flow uses the first handle of a
          type when an edge does not name one. */}
      <Handle type="target" position={Position.Top} className="!opacity-0" />
      <Handle type="source" position={Position.Bottom} className="!opacity-0" />
      <Handle
        id="l"
        type="target"
        position={Position.Left}
        className="!opacity-0"
      />
      <Handle
        id="r"
        type="source"
        position={Position.Right}
        className="!opacity-0"
      />
      <div className="relative shrink-0" style={{ width: frameW, height: frameH }}>
        {person.imageUrl ? (
          <img
            src={person.imageUrl}
            alt=""
            draggable={false}
            className="size-full rounded-full object-cover"
          />
        ) : (
          <span
            className={cn(
              "flex size-full items-center justify-center rounded-full bg-secondary font-serif font-bold",
              large ? "text-[63px]" : "text-4xl",
              person.sex === "female"
                ? "text-accent-foreground"
                : "text-primary",
            )}
            aria-hidden="true"
          >
            {person.name.trim().charAt(0).toUpperCase()}
          </span>
        )}
        {!!hidden && (
          <span className="absolute bottom-1 right-0 rounded-full border border-border bg-card px-1.5 text-[10px] leading-4 text-muted-foreground shadow-sm">
            +{hidden}
            <span className="sr-only"> more below</span>
          </span>
        )}
      </div>
      <div
        className={cn(
          "mt-1.5 flex w-full flex-col items-center justify-center border border-border/70 bg-card px-1.5 shadow-sm",
          partner === "right"
            ? "rounded-l-md border-r-0 pr-3"
            : partner === "left"
              ? "rounded-r-md pl-3"
              : "rounded-md",
        )}
        style={{ height: large ? BIG_CAPTION_HEIGHT : CAPTION_HEIGHT }}
      >
        {/* Long names wrap to two smaller lines instead of being cut off. */}
        <div
          className={cn(
            "line-clamp-2 text-center font-serif font-semibold leading-[1.15]",
            large
              ? person.name.length > 18
                ? "text-[21px]"
                : "text-[22.75px]"
              : person.name.length > 18
                ? "text-[12px]"
                : "text-[13px]",
          )}
        >
          {person.name}
        </div>
        {years && (
          <div
            className={cn(
              "max-w-full truncate italic leading-[1.2] text-muted-foreground",
              large ? "text-[19.25px]" : "text-[11px]",
            )}
          >
            {years}
          </div>
        )}
      </div>
    </div>
  );
}

/** Middle of a side-by-side couple's joined caption plates: shows the rings,
 *  and their children's line leaves from here. */
function UnionNode() {
  return (
    <div style={{ width: 1, height: 1 }}>
      <img
        src={ring}
        alt="married"
        className="pointer-events-none absolute left-0 top-0 w-9 max-w-none -translate-x-1/2 -translate-y-1/2"
      />
      <Handle type="target" position={Position.Top} className="!opacity-0" />
      <Handle type="source" position={Position.Bottom} className="!opacity-0" />
    </div>
  );
}

/** Invisible bend on a wrapped tier's trunk. */
function JunctionNode() {
  return (
    <div style={{ width: 1, height: 1 }}>
      <Handle type="target" position={Position.Top} className="!opacity-0" />
      <Handle type="source" position={Position.Bottom} className="!opacity-0" />
    </div>
  );
}

/** Parent/trunk lines turn on the bus halfway between the two rows. */
function TreeEdge({ sourceX, sourceY, targetX, targetY, data }: EdgeProps) {
  const busY = (data as { busY?: number } | undefined)?.busY;
  const dx = targetX - sourceX;
  let path: string;
  if (
    busY === undefined ||
    targetY - sourceY <= 2 ||
    Math.abs(dx) < 0.5
  ) {
    path = `M ${sourceX} ${sourceY} L ${targetX} ${targetY}`;
  } else {
    const dir = dx > 0 ? 1 : -1;
    const onBus = Math.abs(sourceY - busY) <= 2;
    const r = Math.min(
      6,
      Math.abs(dx) / 2,
      onBus ? Math.abs(targetY - busY) : Math.abs(busY - sourceY),
      Math.abs(targetY - busY),
    );
    if (onBus) {
      path =
        `M ${sourceX} ${sourceY} L ${targetX - dir * r} ${sourceY} ` +
        `Q ${targetX} ${sourceY} ${targetX} ${sourceY + (targetY > sourceY ? r : -r)} ` +
        `L ${targetX} ${targetY}`;
    } else {
      const toBus = busY > sourceY ? 1 : -1;
      const toTarget = targetY > busY ? 1 : -1;
      path =
        `M ${sourceX} ${sourceY} L ${sourceX} ${busY - toBus * r} ` +
        `Q ${sourceX} ${busY} ${sourceX + dir * r} ${busY} ` +
        `L ${targetX - dir * r} ${busY} ` +
        `Q ${targetX} ${busY} ${targetX} ${busY + toTarget * r} ` +
        `L ${targetX} ${targetY}`;
    }
  }
  return <BaseEdge path={path} />;
}
