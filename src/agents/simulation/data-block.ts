// Data blocks of the simulation stage: untrusted text (scale, item and
// persona profile text) is rendered as JSON inside a tagged block. Same
// escaping as the literature `renderDataBlock`: every <, > and & in the JSON is
// written as a \u escape, so no text can close its block. A test pins the two
// renderers together.

export type SimBlockTag = "persona_profile" | "persona_scale" | "persona_item";

/** `<tag>\n<JSON>\n</tag>`, with every <, > and & in the JSON written as \u003c, \u003e, \u0026. */
export function renderSimBlock(tag: SimBlockTag, value: unknown): string {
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
