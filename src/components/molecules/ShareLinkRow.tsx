import { MonoNumber } from "@/components/atoms/MonoNumber";

export type ShareLinkRowLabels = {
  /** Status text when `active` is true. */
  active: string;
  /** Status text when `active` is false. */
  inactive: string;
  /** Field label for `use_count`. */
  useCount: string;
  /** Field label for `expires_at`. */
  expiresAt: string;
  /** Field label for `max_uses`. */
  maxUses: string;
  /** Shown for a null `expires_at` or `max_uses`. */
  notSet: string;
};

export type ShareLinkRowProps = {
  /** Full `/s/{token}` URL, built by the caller (Requirement 11.4). */
  url: string;
  active: boolean;
  useCount: number;
  /** `expires_at` as stored (ISO timestamp), or null. */
  expiresAt: string | null;
  maxUses: number | null;
  /** Every displayed text, resolved by the caller (Requirement 13.2). */
  labels: ShareLinkRowLabels;
};

const EXPIRY_FORMAT = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeZone: "UTC",
});

/** Medium date in UTC; throws naming the value when it is not a valid timestamp. */
function formatExpiry(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`ShareLinkRow expiresAt is not a valid timestamp: ${JSON.stringify(iso)}.`);
  }
  return EXPIRY_FORMAT.format(date);
}

/**
 * One share-link row (Requirement 11.4): the full URL, `active`, `use_count`,
 * `expires_at` and `max_uses`. Counts render through MonoNumber.
 */
export function ShareLinkRow({
  url,
  active,
  useCount,
  expiresAt,
  maxUses,
  labels,
}: ShareLinkRowProps) {
  return (
    <div
      data-slot="share-link-row"
      data-active={active}
      className="flex min-w-0 flex-col gap-2 rounded-[20px] bg-card p-4 text-sm shadow-card"
    >
      <code className="break-all rounded-lg bg-muted px-2 py-1 font-mono text-xs">{url}</code>
      <span className={active ? "text-kept" : "text-muted-foreground"}>
        {active ? labels.active : labels.inactive}
      </span>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted-foreground">{labels.useCount}</dt>
        <dd>
          <MonoNumber value={useCount} />
        </dd>
        <dt className="text-muted-foreground">{labels.expiresAt}</dt>
        <dd>
          {expiresAt === null ? (
            labels.notSet
          ) : (
            <time dateTime={expiresAt} className="font-mono">
              {formatExpiry(expiresAt)}
            </time>
          )}
        </dd>
        <dt className="text-muted-foreground">{labels.maxUses}</dt>
        <dd>{maxUses === null ? labels.notSet : <MonoNumber value={maxUses} />}</dd>
      </dl>
    </div>
  );
}
