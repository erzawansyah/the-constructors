import { Badge } from "@/components/ui/badge";

export type ItemLabelKind = "ai" | "edited" | "added";

export type ItemLabelChipProps = {
  /** Resolved label text. The kind is also in `data-kind`, so color is never the only cue. */
  text: string;
  kind: ItemLabelKind;
};

/** Small label next to an item: AI-written, changed after screening, or added. */
export function ItemLabelChip({ text, kind }: ItemLabelChipProps) {
  return (
    <Badge
      variant="outline"
      data-slot="item-label-chip"
      data-kind={kind}
      className={
        "rounded-full border-0 px-2.5 text-xs font-[650] whitespace-nowrap " +
        (kind === "ai"
          ? "shadow-[inset_0_0_0_1.5px_var(--input)]"
          : "bg-muted underline decoration-dotted underline-offset-2")
      }
    >
      {text}
    </Badge>
  );
}
