/**
 * Input builder for one Persona call (FR-SIM-13, FR-SIM-15). Untrusted text
 * reaches the prompt only through data blocks. The builder takes no dimension
 * id and no Item_Id: items are identified by their shuffled position key only.
 * Pure: no config read, no IO.
 */
import { renderSimBlock } from "./data-block";

export const PERSONA_PROMPT_STAGE = "persona_simulator" as const;

export interface KeyedItem {
  /** Position key shown to the model, e.g. "q1". */
  key: string;
  text: string;
}

export function buildPersonaInput(
  profileLines: readonly string[],
  scaleLabels: readonly string[],
  keyedItems: readonly KeyedItem[],
): string {
  const blocks = [
    renderSimBlock("persona_profile", [...profileLines]),
    renderSimBlock("persona_scale", [...scaleLabels]),
    ...keyedItems.map((item) => renderSimBlock("persona_item", { key: item.key, text: item.text })),
  ];
  return blocks.join("\n\n");
}
