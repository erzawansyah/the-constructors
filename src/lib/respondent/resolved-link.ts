/**
 * Parses the row returned by `resolve_share_link` (ui-shell design "Data
 * models", Requirements 7.1, 7.2). Pure; no config or copy import.
 *
 * Returns null when no row came back (unknown, inactive, expired, used-up
 * link or unpublished scale). Throws when a row has an unexpected shape.
 */
export type ResolvedLink = {
  items: { id: string; text: string }[];
  options: { value: number; label: string }[];
  dataPolicy: unknown;
  scaleName: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseResolvedLink(data: unknown): ResolvedLink | null {
  if (!Array.isArray(data) || data.length === 0) {
    return null;
  }
  const row: unknown = data[0];
  if (!isRecord(row) || !Array.isArray(row.items) || !isRecord(row.response_format)) {
    throw new Error("resolve_share_link returned a row of unexpected shape");
  }
  if (typeof row.name !== "string") {
    throw new Error("resolve_share_link returned a row without a name");
  }
  const rawOptions: unknown = row.response_format.options;
  if (!Array.isArray(rawOptions)) {
    throw new Error("resolve_share_link returned a response_format without options");
  }
  const items = row.items.map((item: unknown) => {
    if (!isRecord(item) || typeof item.id !== "string" || typeof item.text !== "string") {
      throw new Error("resolve_share_link returned an item without id and text");
    }
    return { id: item.id, text: item.text };
  });
  const options = rawOptions.map((option: unknown) => {
    if (
      !isRecord(option) ||
      typeof option.value !== "number" ||
      typeof option.label !== "string"
    ) {
      throw new Error("resolve_share_link returned an option without value and label");
    }
    return { value: option.value, label: option.label };
  });
  return { items, options, dataPolicy: row.data_policy, scaleName: row.name };
}
