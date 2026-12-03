// Panel data blocks: untrusted text (item text, indicator and dimension
// definitions, comparison targets) is rendered as JSON inside a tagged block.
// Every <, > and & in the JSON is written as a \u escape, so no text can close
// its block. Same escaping and layout as renderDataBlock in
// src/agents/literature/data-block.ts (content-panel design "Prompt_Stages").

export type PanelBlockTag = "panel_item" | "panel_target";

/** `<tag>\n<JSON>\n</tag>`, with every <, > and & in the JSON written as \u003c, \u003e, \u0026. */
export function renderPanelBlock(tag: PanelBlockTag, value: unknown): string {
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
