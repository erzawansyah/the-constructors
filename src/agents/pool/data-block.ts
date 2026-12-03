// Pool data blocks: untrusted text (Literature_Report text, Interview_Brief
// text, earlier item texts) is rendered as JSON inside a tagged block. Every
// <, > and & in the JSON is written as a \u escape, so no text can close its
// block. Same escaping and layout as renderDataBlock in
// src/agents/literature/data-block.ts (item-pool FR-ITEM-13.3, design D-IP8).

export type PoolBlockTag =
  | "construct_context"
  | "target"
  | "response_format"
  | "adaptive_items"
  | "revision"
  | "item"
  | "items"
  | "indicator"
  | "time_frame"
  | "construct"
  | "population"
  | "flag_criterion";

/** `<tag>\n<JSON>\n</tag>`, with every <, > and & in the JSON written as \u003c, \u003e, \u0026. */
export function renderPoolBlock(tag: PoolBlockTag, value: unknown): string {
  const raw = JSON.stringify(value, null, 2);
  if (raw === undefined) {
    throw new Error(`data block "${tag}": value is not JSON-serializable`);
  }
  const json = raw
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
  return `<${tag}>\n${json}\n</${tag}>`;
}
