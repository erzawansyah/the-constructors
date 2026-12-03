import { answerInterrupt, cancelRun } from "@/app/actions/pipeline-run";
import { RunNotFound } from "@/components/molecules/RunNotFound";
import { RunScreen } from "@/components/organisms/RunScreen";
import { PageShell } from "@/components/templates/PageShell";
import { get } from "@/lib/config";
import { withConfigErrorSurfaced } from "@/lib/config/surface-config-error";
import { committeeLabels } from "@/lib/run-screen/committee-labels";
import { runScreenLabels, toScreenView } from "@/lib/run-screen/project";
import { getRunView } from "@/pipeline/read-model";

export const dynamic = "force-dynamic";

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withConfigErrorSurfaced(async () => {
    // Config and copy are read before the run, so an unset key stops every open (10.2, 6.6).
    const labels = runScreenLabels();
    const committee = committeeLabels();
    const pollIntervalSeconds = get("runtime", "ui.poll_interval_seconds");
    const maxAnswerChars = get("runtime", "runs.max_answer_chars");
    const view = await getRunView(id);
    if (view === null) {
      return (
        <PageShell>
          <RunNotFound text={labels.notFound} backLabel={labels.backToDashboard} />
        </PageShell>
      );
    }
    const screen = toScreenView(id, view);
    return (
      <PageShell>
        <RunScreen
          runId={id}
          requestText={view.requestText}
          initialView={screen}
          labels={labels}
          committee={committee}
          pollIntervalSeconds={pollIntervalSeconds}
          maxAnswerChars={maxAnswerChars}
          answerAction={answerInterrupt}
          cancelAction={cancelRun}
        />
      </PageShell>
    );
  });
}
