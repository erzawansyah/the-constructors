// Data blocks: untrusted text (tool results, abstracts, the brief, Creator
// answers) is rendered as JSON inside a tagged block. Every <, > and & in the
// JSON is written as a \u escape, so no text can close its block
// (interviewer design D6, Requirement 13.1). The Interviewer keeps its own
// renderConversation.

export type DataBlockTag =
  | "interview_brief"
  | "tool_result"
  | "theory_choice"
  | "scale_entry"
  | "creator_answers"
  | "framework_draft"
  | "theory_resolutions"
  | "available_works";

/** `<tag>\n<JSON>\n</tag>`, with every <, > and & in the JSON written as \u003c, \u003e, \u0026. */
export function renderDataBlock(tag: DataBlockTag, value: unknown): string {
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

/** Parses a block made by `renderDataBlock`; throws naming the tag when malformed. */
export function parseDataBlock(tag: DataBlockTag, text: string): unknown {
  const open = `<${tag}>\n`;
  const close = `\n</${tag}>`;
  const trimmed = text.trim();
  if (
    !trimmed.startsWith(open) ||
    !trimmed.endsWith(close) ||
    trimmed.length < open.length + close.length
  ) {
    throw new Error(
      `data block "${tag}" is malformed: missing opening or closing line`,
    );
  }
  const body = trimmed.slice(open.length, trimmed.length - close.length);
  if (/[<>&]/.test(body)) {
    throw new Error(
      `data block "${tag}" is malformed: unescaped <, > or & in the JSON`,
    );
  }
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new Error(
      `data block "${tag}" is malformed: the body is not valid JSON`,
    );
  }
}
