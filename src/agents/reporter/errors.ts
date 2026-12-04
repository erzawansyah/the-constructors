/**
 * Failure of the reporter core. The core imports nothing from `src/pipeline/`
 * (FR-REP-03), so it throws this error; the stage adapter (task 7.3) maps it to
 * a `NonRetryableStageFailure` with the same code, copy key and details.
 */
export class ReporterFailure extends Error {
  readonly code: string;
  readonly copyKey: string;
  readonly details: Readonly<Record<string, string>>;

  constructor(args: {
    code: string;
    copyKey: string;
    details?: Readonly<Record<string, string>>;
    message?: string;
  }) {
    super(args.message ?? `Reporter failure: ${args.code}`);
    this.name = "ReporterFailure";
    this.code = args.code;
    this.copyKey = args.copyKey;
    this.details = args.details ?? {};
  }
}
