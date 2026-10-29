import { useState } from "react";
import { toCanvas } from "html-to-image";
import { getNodesBounds, type ReactFlowInstance } from "reactflow";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";

const PAD = 40; // white margin around the tree, at actual size
// Browsers refuse bigger canvases (html-to-image would quietly shrink it).
const MAX_SIDE = 16384;
const SIZES = [
  { value: "screen", label: "Screen (sharp, 2×)" },
  { value: "2", label: "Poster · 2 ft" },
  { value: "4", label: "Tarp · 4 ft" },
  { value: "6", label: "Tarp · 6 ft" },
  { value: "8", label: "Tarp · 8 ft" },
  { value: "10", label: "Tarp · 10 ft" },
  { value: "custom", label: "Custom…" },
];
const DPIS = [
  { value: "72", label: "72 DPI · draft" },
  { value: "100", label: "100 DPI · tarps, seen from afar" },
  { value: "150", label: "150 DPI · posters" },
  { value: "300", label: "300 DPI · close-up prints" },
];

/** Save the tree as it is shown (opened branches included) as a PNG or JPG,
 *  sized for a print: the long side in feet at the chosen DPI. */
export function TreeExport({
  open,
  onOpenChange,
  flow,
  viewport,
  name,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  flow: ReactFlowInstance | null;
  viewport: () => HTMLElement | null | undefined;
  name: string;
}) {
  const [format, setFormat] = useState<"png" | "jpeg">("png");
  const [size, setSize] = useState("screen");
  const [customFeet, setCustomFeet] = useState("6");
  const [dpi, setDpi] = useState("100");
  const [quality, setQuality] = useState(92);
  const [busy, setBusy] = useState(false);

  const bounds = open && flow ? getNodesBounds(flow.getNodes()) : null;
  const w = (bounds?.width ?? 0) + PAD * 2;
  const h = (bounds?.height ?? 0) + PAD * 2;
  const feet = size === "custom" ? Number(customFeet) : Number(size);
  const longSide = size === "screen" ? 2 * Math.max(w, h) : feet * 12 * Number(dpi);
  const ratio = longSide / Math.max(w, h);
  const [outW, outH] = [Math.round(w * ratio), Math.round(h * ratio)];
  const tooBig = Math.max(outW, outH) > MAX_SIDE;
  const valid = !!bounds && ratio > 0 && Number.isFinite(ratio);

  const save = async () => {
    const el = viewport();
    if (!bounds || !el) return;
    setBusy(true);
    try {
      const canvas = await toCanvas(el, {
        backgroundColor: "#ffffff",
        width: w,
        height: h,
        pixelRatio: ratio,
        style: {
          width: `${w}px`,
          height: `${h}px`,
          transform: `translate(${PAD - bounds.x}px, ${PAD - bounds.y}px)`,
        },
      });
      const blob = await new Promise<Blob | null>((done) =>
        canvas.toBlob(done, `image/${format}`, quality / 100),
      );
      if (!blob) throw new Error("The image was too large for this browser.");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${name} tree.${format === "png" ? "png" : "jpg"}`;
      a.click();
      URL.revokeObjectURL(a.href);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the image.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-serif">Save the tree as an image</DialogTitle>
          <DialogDescription>
            Saves the tree as shown here — open the branches and generations you
            want first.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 py-2">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="label-archival text-muted-foreground">Format</Label>
              <Select value={format} onValueChange={(v) => setFormat(v as "png" | "jpeg")}>
                <SelectTrigger className="mt-1.5 w-full" aria-label="Format">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="png">PNG · lossless</SelectItem>
                  <SelectItem value="jpeg">JPG · smaller file</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="label-archival text-muted-foreground">Print size (long side)</Label>
              <Select value={size} onValueChange={setSize}>
                <SelectTrigger className="mt-1.5 w-full" aria-label="Print size">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SIZES.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {size === "custom" && (
            <div>
              <Label htmlFor="export-feet" className="label-archival text-muted-foreground">
                Long side in feet
              </Label>
              <Input
                id="export-feet"
                inputMode="decimal"
                value={customFeet}
                onChange={(e) => setCustomFeet(e.target.value)}
                className="mt-1.5 tabular-nums"
              />
            </div>
          )}

          {size !== "screen" && (
            <div>
              <Label className="label-archival text-muted-foreground">Resolution</Label>
              <Select value={dpi} onValueChange={setDpi}>
                <SelectTrigger className="mt-1.5 w-full" aria-label="Resolution">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DPIS.map((d) => (
                    <SelectItem key={d.value} value={d.value}>
                      {d.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {format === "jpeg" && (
            <div>
              <Label className="label-archival text-muted-foreground">
                JPG quality · {quality}%
              </Label>
              <Slider
                className="mt-3"
                min={60}
                max={100}
                step={1}
                value={[quality]}
                onValueChange={([q]) => setQuality(q)}
                aria-label="JPG quality"
              />
            </div>
          )}

          <p className="text-sm tabular-nums text-muted-foreground" aria-live="polite">
            {valid ? `${outW.toLocaleString()} × ${outH.toLocaleString()} pixels` : "Enter a size in feet."}
            {tooBig && (
              <span className="mt-1 block text-destructive">
                Too large for a browser (over {MAX_SIDE.toLocaleString()} px a side). Lower the
                resolution or the size.
              </span>
            )}
          </p>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy || !valid || tooBig}>
            {busy ? "Preparing…" : "Download"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
