/**
 * Pending_Request store: keeps the Request_Text and Creator_Role of a
 * signed-out visitor across sign-up or sign-in (run-screen Req 2).
 *
 * The caller injects the storage (the tab's sessionStorage). This module never
 * touches document.cookie or localStorage, and holds no timestamp.
 */

export const PENDING_REQUEST_KEY = "the-constructors.pending-request";

export type PendingRequest = {
  requestText: string;
  creatorRole: "scientist" | "business";
};

export type PendingRequestStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

/** Writes the entry. A storage error (quota, blocked storage) propagates. */
export function savePendingRequest(
  storage: PendingRequestStorage,
  request: PendingRequest,
): void {
  storage.setItem(
    PENDING_REQUEST_KEY,
    JSON.stringify({
      v: 1,
      requestText: request.requestText,
      creatorRole: request.creatorRole,
    }),
  );
}

/**
 * Returns the kept request, or null when the entry is missing, unparsable or
 * invalid. An invalid entry is left in place.
 */
export function readPendingRequest(
  storage: PendingRequestStorage,
): PendingRequest | null {
  const raw = storage.getItem(PENDING_REQUEST_KEY);
  if (raw === null) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;

  const entry = parsed as Record<string, unknown>;
  if (entry.v !== 1) return null;
  if (typeof entry.requestText !== "string") return null;
  if (entry.requestText.trim() === "") return null;
  if (entry.creatorRole !== "scientist" && entry.creatorRole !== "business") {
    return null;
  }
  return { requestText: entry.requestText, creatorRole: entry.creatorRole };
}

/** Removes the entry. A storage error is swallowed. */
export function clearPendingRequest(storage: PendingRequestStorage): void {
  try {
    storage.removeItem(PENDING_REQUEST_KEY);
  } catch {
    // Nothing to do: the entry is only a convenience for the visitor.
  }
}
