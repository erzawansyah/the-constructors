import Link from "next/link";

import { NAV_LINK_CLASS } from "@/components/atoms/NavLink";
import { RunNotFound } from "@/components/molecules/RunNotFound";
import { ReportDropped } from "@/components/organisms/report/ReportDropped";
import { ReportEditHistory } from "@/components/organisms/report/ReportEditHistory";
import { ReportExistingScales } from "@/components/organisms/report/ReportExistingScales";
import { ReportFramework } from "@/components/organisms/report/ReportFramework";
import { ReportHeader } from "@/components/organisms/report/ReportHeader";
import { ReportTabs, type ReportTabsEntry } from "@/components/organisms/report/ReportTabs";
import { ReportItems } from "@/components/organisms/report/ReportItems";
import { ReportLog } from "@/components/organisms/report/ReportLog";
import { ReportModels } from "@/components/organisms/report/ReportModels";
import { ReportPanel } from "@/components/organisms/report/ReportPanel";
import { ReportRehearsal } from "@/components/organisms/report/ReportRehearsal";
import { ReportStructural } from "@/components/organisms/report/ReportStructural";
import { PageShell } from "@/components/templates/PageShell";
import { get } from "@/lib/config";
import { withConfigErrorSurfaced } from "@/lib/config/surface-config-error";
import { copy } from "@/lib/copy/copy";
import { committeeLabels } from "@/lib/run-screen/committee-labels";
import { reportLabels } from "@/lib/report/labels";
import { getReportView } from "@/lib/report/read-model";
import { classifyEdits } from "@/lib/review/edited";

export const dynamic = "force-dynamic";

/** Report page: one server-rendered route, sections in a fixed order (FR-REP-44 to FR-REP-47). */
export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withConfigErrorSurfaced(async () => {
    // Config and copy are read before the data, so an unset key stops every open.
    const labels = reportLabels();
    const decimals = get("runtime", "ui.report_decimals");
    const notFoundText = copy("run_page.not_found");
    const backToDashboard = copy("run_page.back_to_dashboard");

    const view = await getReportView(id);
    if (view.kind === "not_found") {
      return (
        <PageShell>
          <RunNotFound text={notFoundText} backLabel={backToDashboard} />
        </PageShell>
      );
    }
    const runHref = `/runs/${id}`;
    if (view.kind === "unavailable") {
      return (
        <PageShell>
          <div data-slot="report-unavailable" className="space-y-3">
            <p>{labels.text.unavailable}</p>
            <Link href={runHref} className={NAV_LINK_CLASS}>
              {labels.text.back_to_run}
            </Link>
          </div>
        </PageShell>
      );
    }

    const { report, edits, scaleExists, scaleId } = view;
    const { edited, added } = classifyEdits(edits);
    const t = labels.table;
    const { memberNames } = committeeLabels();
    const x = labels.text;
    // The report's sections in page order, each with its section_* heading; conditional ones only when shown.
    // A tab shows the member whose work the section holds (none for mixed or human work) and,
    // for a list, how many rows it has.
    const toc: ReportTabsEntry[] = [
      { id: "framework", label: x.section_framework, stage: "literature" },
      ...(report.theoryChoices.length === 0
        ? []
        : [{ id: "theory", label: x.section_theory, stage: "literature" as const }]),
      { id: "existing-scales", label: x.section_existing_scales, stage: "literature" },
      { id: "items", label: x.section_items, stage: "item_writer", count: report.items.length },
      ...(report.reserve.length === 0
        ? []
        : [{ id: "reserve", label: x.section_reserve, stage: "item_writer" as const, count: report.reserve.length }]),
      { id: "dropped", label: x.section_dropped, count: report.dropped.length },
      { id: "panel", label: x.section_panel, stage: "content_panel" },
      { id: "structural", label: x.section_structural, stage: "structural_screening" },
      { id: "rehearsal", label: x.section_rehearsal, stage: "simulation" },
      { id: "decisions", label: x.section_decisions, stage: "reporter", count: report.decisions.length },
      { id: "questions", label: x.section_questions, stage: "interviewer", count: report.questions.length },
      { id: "models", label: x.section_models, stage: "reporter", count: report.models.length },
      { id: "config", label: x.section_config, stage: "reporter" },
      { id: "edits", label: x.section_edits, count: edits.length },
    ];
    return (
      <PageShell>
        <div className="flex min-w-0 flex-col gap-11">
          <ReportHeader
            heading={labels.text.heading}
            scaleName={report.brief.constructName}
            tier={report.tier}
            badgeTemplate={labels.badgeTemplate}
            rungLabels={labels.rungLabels}
            humanGate={labels.humanGate}
            maxRungNote={labels.maxRungNote}
            ladderHeading={labels.ladderHeading}
            screeningDisclaimer={labels.screeningDisclaimer}
            businessDisclaimer={report.disclaimers.business === null ? null : labels.businessDisclaimer}
            tierNote={copy("review.tier_note")}
            backToRun={{ href: runHref, label: labels.text.back_to_run }}
            reviewLink={
              scaleExists
                ? { href: `/dashboard/scales/${scaleId}`, label: labels.text.scale_page_link }
                : null
            }
            exportLink={{ href: `${runHref}/report/export`, label: labels.text.export_link }}
            printLabel={labels.text.print_button}
          />
          <ReportTabs label={labels.text.heading} entries={toc} />
          <ReportFramework
            framework={report.framework}
            works={report.works}
            theoryChoices={report.theoryChoices}
            memberName={memberNames.literature}
            labels={{
              sectionFramework: labels.text.section_framework,
              sectionTheory: labels.text.section_theory,
              followedBrief: labels.text.followed_brief_label,
              frameworkRevisedNote: labels.text.framework_revised_note,
              emptySearchNote: labels.text.empty_search_note,
            }}
          />
          <ReportExistingScales
            existingScales={report.existingScales}
            works={report.works}
            labels={{
              section: labels.text.section_existing_scales,
              none: labels.text.no_existing_scales,
              noteLabel: labels.text.scale_note_label,
              doiVerified: labels.doiVerified,
              doiUnverified: labels.doiUnverified,
              doiMissing: labels.doiMissing,
              licenseUnknown: labels.licenseUnknown,
            }}
          />
          <ReportItems
            items={report.items}
            reserve={report.reserve}
            editedItemIds={edited}
            addedItemIds={added}
            labels={{
              sectionItems: labels.text.section_items,
              sectionReserve: labels.text.section_reserve,
              aiWritten: labels.text.label_ai_written,
              edited: copy("review.edited_label"),
              added: copy("review.added_label"),
              table: {
                item: t.item, text: t.text, dimension: t.dimension, indicator: t.indicator, feature: t.feature,
                context: t.context, origin: t.origin, versions: t.versions, label: t.label,
              },
            }}
          />
          <ReportDropped
            dropped={report.dropped}
            decimals={decimals}
            memberNames={memberNames}
            labels={{
              section: labels.text.section_dropped,
              none: labels.text.no_dropped_items,
              notComputed: labels.text.not_computed,
              table: {
                item: t.item, text: t.text, stage: t.stage, reason: t.reason, metrics: t.metrics,
                threshold: t.threshold, config_hash: t.config_hash,
              },
            }}
          />
          <ReportPanel
            panel={report.panel}
            decimals={decimals}
            memberName={memberNames.content_panel}
            labels={{
              section: labels.text.section_panel,
              screeningLabel: labels.llmContentScreening,
              statement: labels.llmJudgesStatement,
              notComputed: labels.text.not_computed,
              table: {
                judge: t.judge, vendor: t.vendor, model: t.model, item: t.item, n: t.n, a: t.a,
                uncertain: t.uncertain, i_cvi: t.i_cvi, kappa_star: t.kappa_star, verdict: t.verdict,
                method: t.method, threshold: t.threshold,
              },
            }}
          />
          <ReportStructural
            structural={report.structural}
            decimals={decimals}
            memberName={memberNames.structural_screening}
            labels={{
              section: labels.text.section_structural,
              screeningLabel: labels.structuralScreening,
              statement: labels.structuralStatement,
              notComputed: labels.text.not_computed,
              table: { item: t.item, method: t.method, score: t.score, provider: t.vendor, model: t.model },
            }}
          />
          <ReportRehearsal
            rehearsal={report.rehearsal}
            decimals={decimals}
            memberName={memberNames.simulation}
            labels={{
              section: labels.text.section_rehearsal,
              skipped: labels.text.rehearsal_skipped,
              simulationLabel: labels.simulation,
              rungLabel: labels.rehearsalRung,
              notComputed: labels.text.not_computed,
              table: {
                item: t.item, dimension: t.dimension, loading: t.loading, planted: t.planted,
                estimated: t.estimated, difference: t.difference, score: t.score, type: t.type,
              },
            }}
          />
          <ReportLog
            decisions={report.decisions}
            questions={report.questions}
            memberNames={memberNames}
            labels={{
              sectionDecisions: labels.text.section_decisions,
              sectionQuestions: labels.text.section_questions,
              table: {
                stage: t.stage, decision: t.decision, rationale: t.rationale, time: t.time,
                question: t.question, answer: t.answer, type: t.type,
              },
            }}
          />
          <ReportModels
            models={report.models}
            config={report.config}
            memberNames={memberNames}
            labels={{
              sectionModels: labels.text.section_models,
              sectionConfig: labels.text.section_config,
              table: {
                stage: t.stage, judge: t.judge, prompt: t.prompt, prompt_version: t.prompt_version,
                vendor: t.vendor, model: t.model, temperature: t.temperature, calls: t.calls,
                file: t.file, hash: t.hash, method: t.method, score: t.score,
              },
            }}
          />
          <ReportEditHistory
            edits={edits}
            labels={{
              section: labels.text.section_edits,
              none: labels.text.no_edits,
              table: { item: t.item, type: t.type, previous: t.previous, new: t.new, time: t.time },
            }}
          />
        </div>
      </PageShell>
    );
  });
}
