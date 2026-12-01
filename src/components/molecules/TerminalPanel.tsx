import type { TerminalDisplay } from "@/lib/run-screen/view";

export type TerminalPanelProps = {
  terminal: TerminalDisplay;
  cancelledLabel: string;
};

/** Terminal outcome of a run (Requirement 9). Shows only the fields TerminalDisplay carries. */
export function TerminalPanel({ terminal, cancelledLabel }: TerminalPanelProps) {
  return (
    <section
      data-slot="terminal-panel"
      data-kind={terminal.kind}
      className="space-y-2 rounded-md border p-4 [overflow-wrap:anywhere]"
    >
      {terminal.kind === "cancelled" ? (
        <p>{cancelledLabel}</p>
      ) : terminal.kind === "succeeded" ? (
        <p>{terminal.body}</p>
      ) : terminal.kind === "early_end" ? (
        <>
          <h2 className="text-base font-semibold">{terminal.heading}</h2>
          <p>{terminal.body}</p>
          <p>{terminal.stageLine}</p>
        </>
      ) : (
        <>
          <p>{terminal.body}</p>
          {terminal.configFileLine !== null ? (
            <p>{terminal.configFileLine}</p>
          ) : null}
        </>
      )}
    </section>
  );
}
