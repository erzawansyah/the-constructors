import type { BriefDisplay } from "@/lib/run-screen/view";

/** Read-only Interview_Brief shown after the Interview step succeeds. Texts are plain children. */
export function BriefPanel({ brief }: { brief: BriefDisplay }) {
  return (
    <section
      data-slot="brief-panel"
      className="flex min-w-0 flex-col gap-3 rounded-md border p-4 [overflow-wrap:anywhere]"
    >
      <h2 className="text-base font-semibold">{brief.heading}</h2>
      <dl className="flex flex-col gap-2 text-sm">
        <div>
          <dt className="font-medium">{brief.constructLabel}</dt>
          <dd>{brief.constructName}</dd>
        </div>
        {brief.entries.map((entry) => (
          <div key={entry.id}>
            <dt className="font-medium">{entry.label}</dt>
            <dd>{entry.value}</dd>
          </div>
        ))}
        <div>
          <dt className="font-medium">{brief.classificationLabel}</dt>
          <dd>{brief.classificationValue}</dd>
        </div>
      </dl>
    </section>
  );
}
