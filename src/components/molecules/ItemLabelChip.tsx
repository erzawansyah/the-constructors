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
    <Badge variant="outline" data-slot="item-label-chip" data-kind={kind}>
      {text}
    </Badge>
  );
}
