import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Info } from "lucide-react";
import { DisclaimerText } from "@/components/atoms/DisclaimerText";
import { FieldError } from "@/components/atoms/FieldError";
import { IconLabel } from "@/components/atoms/IconLabel";
import { MonoNumber } from "@/components/atoms/MonoNumber";
import { StatusLabel } from "@/components/atoms/StatusLabel";
import { TierBadge } from "@/components/atoms/TierBadge";
import { RunStateChip } from "@/components/atoms/RunStateChip";
import { RunNotFound } from "@/components/molecules/RunNotFound";
import { MemberPortrait } from "@/components/atoms/MemberPortrait";
import { CommitteeBench } from "@/components/molecules/CommitteeBench";
import { FloorCard } from "@/components/molecules/FloorCard";
import { StageList } from "@/components/molecules/StageList";
import { StubNotice } from "@/components/molecules/StubNotice";
import { TerminalPanel } from "@/components/molecules/TerminalPanel";
import { RunList } from "@/components/organisms/RunList";
import { CatalogCard } from "@/components/molecules/CatalogCard";
import { DimensionFeedback } from "@/components/molecules/DimensionFeedback";
import { ProgressBar } from "@/components/molecules/ProgressBar";
import { ShareLinkRow } from "@/components/molecules/ShareLinkRow";
import { TemplateText } from "@/components/molecules/TemplateText";
import { ValidityBadge } from "@/components/molecules/ValidityBadge";
import { ValidityLadderFull } from "@/components/molecules/ValidityLadderFull";
import { CatalogSection } from "@/components/organisms/CatalogSection";
import { DashboardList } from "@/components/organisms/DashboardList";
import { ResultView } from "@/components/organisms/ResultView";
import { ScaleDetail } from "@/components/organisms/ScaleDetail";
import { ShareButton } from "@/components/organisms/ShareButton";
import { PageShell } from "@/components/templates/PageShell";
import { SiteChromeProvider } from "@/components/templates/SiteChrome";
import { SiteFooter } from "@/components/templates/SiteFooter";
import { SiteHeader } from "@/components/templates/SiteHeader";
import { BrandMark } from "@/components/atoms/BrandMark";
import { NavLink } from "@/components/atoms/NavLink";
import { ThemeToggle } from "@/components/atoms/ThemeToggle";
import { CatalogSearch } from "@/components/molecules/CatalogSearch";
import { CommitteeStack } from "@/components/molecules/CommitteeStack";
import { CommitteeStripe } from "@/components/atoms/CommitteeStripe";
import { CommitteeParade } from "@/components/molecules/CommitteeParade";
import { CommitteeRoster } from "@/components/molecules/CommitteeRoster";
import { DimensionBars } from "@/components/molecules/DimensionBars";
import { ReportTabs } from "@/components/organisms/report/ReportTabs";
import { MinutesList } from "@/components/molecules/MinutesList";
import { ReportSection } from "@/components/molecules/ReportSection";
import { ReportTable } from "@/components/molecules/ReportTable";
import { ReportDropped } from "@/components/organisms/report/ReportDropped";
import { ReportHeader } from "@/components/organisms/report/ReportHeader";
import { ReviewHeader } from "@/components/organisms/ReviewHeader";
import { DimensionWarning } from "@/components/molecules/DimensionWarning";
import { DisclaimerBox } from "@/components/molecules/DisclaimerBox";
import { EvidenceCard } from "@/components/molecules/EvidenceCard";
import { MemberChip } from "@/components/molecules/MemberChip";
import { Button } from "@/components/ui/button";
import { GalleryInteractive } from "./GalleryInteractive";
import {
  cancelledOutcome,
  cancelledStageTemplate,
  minutesSample,
  runPageLayout,
  runPageFinished,
  stepProgressFloorCard,
  stepProgressTemplate,
  atomSamples,
  catalogCards,
  catalogEmptyText,
  catalogErrorText,
  committeeBenches,
  floorCards,
  memberSeatSamples,
  countTemplate,
  dashboardList,
  dimensionFeedbacks,
  emptyDashboardList,
  emptyRunList,
  runList,
  runNotFound,
  runStateChips,
  stageList,
  stubNoticeText,
  terminalPanels,
  progressTemplate,
  evidenceCardSample,
  reportDroppedSample,
  reportHeaderSample,
  reportSectionSample,
  reviewSample,
  resultViews,
  rosterSample,
  reportTabsSample,
  dimensionBarsSample,
  rungLabels,
  scaleDetail,
  shareControl,
  shareLinkRows,
  shellSample,
  siteChromeSample,
  validity,
} from "./samples";

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-lg border p-4">
      <h2 className="font-mono text-xs text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

/**
 * Component_Gallery (Requirements 13.6, 13.7): development only. Every sample
 * prop is marked TEST ONLY and none comes from copy-text.yaml.
 */
export default function ComponentGalleryPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  return (
    <PageShell>
      <div className="flex min-w-0 flex-col gap-6">
        <h1 className="text-xl font-medium">Component gallery (TEST ONLY sample props)</h1>

        <h2 className="text-lg font-medium">Atoms</h2>
        <Block title="DisclaimerText">
          <DisclaimerText text={atomSamples.disclaimer} />
        </Block>
        <Block title="FieldError">
          <FieldError message={atomSamples.fieldError} />
        </Block>
        <Block title="IconLabel">
          <IconLabel icon={Info} label={atomSamples.iconLabel} />
        </Block>
        <Block title="MonoNumber">
          <MonoNumber value={atomSamples.monoNumber} />
        </Block>
        <Block title="StatusLabel">
          <div className="flex flex-wrap gap-2">
            <StatusLabel status="draft" label={atomSamples.status.draft} />
            <StatusLabel status="published" label={atomSamples.status.published} />
            <StatusLabel status="archived" label={atomSamples.status.archived} />
          </div>
        </Block>
        <Block title="TierBadge">
          <TierBadge tier={3} before={atomSamples.tierBefore} after={atomSamples.tierAfter} />
        </Block>

        <h2 className="text-lg font-medium">Molecules</h2>
        <Block title="ValidityBadge">
          <ValidityBadge tier={validity.tier} label={validity.label} template={validity.template} />
        </Block>
        <Block title="ValidityLadderFull">
          <ValidityLadderFull
            tier={validity.tier}
            rungLabels={rungLabels}
            humanGate={validity.humanGate}
            disclaimer={validity.disclaimer}
            heading="TEST ONLY ladder heading"
            maxRungNote="TEST ONLY max rung note"
          />
        </Block>
        <Block title="CatalogCard">
          {catalogCards.map((card) => (
            <CatalogCard key={card.name} {...card} />
          ))}
        </Block>
        <Block title="DimensionFeedback">
          {dimensionFeedbacks.map((feedback) => (
            <DimensionFeedback key={feedback.dimensionName} {...feedback} />
          ))}
        </Block>
        <Block title="ProgressBar">
          <ProgressBar
            current={2}
            total={5}
            template={progressTemplate}
            templateName="TEST ONLY progress template"
            placeholders={{ current: "current", total: "total" }}
          />
        </Block>
        <Block title="ShareLinkRow">
          {shareLinkRows.map((row) => (
            <ShareLinkRow key={row.url} {...row} />
          ))}
        </Block>
        <Block title="TemplateText">
          <p>
            <TemplateText
              templateName="TEST ONLY template"
              template={countTemplate}
              values={{ count: <MonoNumber value={7} />, target: <MonoNumber value={100} /> }}
            />
          </p>
        </Block>

        <h2 className="text-lg font-medium">Organisms</h2>
        <Block title="CatalogSection (cards)">
          <CatalogSection cards={catalogCards} emptyText={catalogEmptyText} />
        </Block>
        <Block title="CatalogSection (empty)">
          <CatalogSection cards={[]} emptyText={catalogEmptyText} />
        </Block>
        <Block title="CatalogSection (error)">
          <CatalogSection cards={[]} emptyText={catalogEmptyText} error errorText={catalogErrorText} />
        </Block>
        <Block title="DashboardList">
          <DashboardList {...dashboardList} />
        </Block>
        <Block title="DashboardList (empty)">
          <DashboardList {...emptyDashboardList} />
        </Block>
        <Block title="ScaleDetail">
          <ScaleDetail {...scaleDetail} />
        </Block>
        <Block title="ShareButton">
          <ShareButton {...shareControl} />
        </Block>
        {resultViews.map((view) => (
          <Block key={view.body.kind} title={`ResultView (${view.body.kind})`}>
            <ResultView {...view} />
          </Block>
        ))}

        <h2 className="text-lg font-medium">Run screen</h2>
        <Block title="RunStateChip (every tone)">
          <div className="flex flex-wrap gap-2">
            {runStateChips.map((chip) => (
              <RunStateChip key={chip.tone} {...chip} />
            ))}
          </div>
        </Block>
        <Block title="MemberPortrait (light and dark)">
          {[false, true].map((isDark) => (
            <div
              key={String(isDark)}
              className={(isDark ? "dark " : "") + "flex flex-wrap gap-3 rounded-lg bg-background p-3"}
            >
              {memberSeatSamples.map((s) => (
                <MemberPortrait
                  key={`${s.stage}-${s.state}`}
                  stage={s.stage}
                  state={s.state}
                  size="md"
                />
              ))}
            </div>
          ))}
        </Block>
        {committeeBenches.map((bench, index) => (
          <Block key={index} title={`CommitteeBench (${index})`}>
            <CommitteeBench {...bench} />
          </Block>
        ))}
        {floorCards.map(({ child, ...card }) => (
          <Block key={card.state} title={`FloorCard (${card.state})`}>
            <FloorCard {...card}>{child}</FloorCard>
          </Block>
        ))}
        <Block title="StageList (all nine statuses)">
          <StageList {...stageList} />
        </Block>
        {terminalPanels.map((panel, index) => (
          <Block key={index} title={`TerminalPanel (${panel.terminal.kind} ${index})`}>
            <TerminalPanel {...panel} />
          </Block>
        ))}
        <Block title="StubNotice">
          <StubNotice text={stubNoticeText} />
        </Block>
        <Block title="RunNotFound">
          <RunNotFound {...runNotFound} />
        </Block>
        <Block title="RunList (filled, long Request_Text)">
          <RunList {...runList} />
        </Block>
        <Block title="RunList (empty)">
          <RunList {...emptyRunList} />
        </Block>

        <h2 className="text-lg font-medium">Run page parts (Tier B), light and dark</h2>
        {[false, true].map((isDark) => {
          const { step, ...card } = stepProgressFloorCard;
          return (
            <div
              key={String(isDark)}
              className={(isDark ? "dark " : "") + "flex min-w-0 flex-col gap-4 rounded-lg bg-background p-3 text-foreground"}
            >
              <Block title={`MinutesList (${isDark ? "dark" : "light"})`}>
                <MinutesList {...minutesSample} />
              </Block>
              <Block title={`FloorCard with step progress (${isDark ? "dark" : "light"})`}>
                <FloorCard
                  {...card}
                  stepProgress={
                    <TemplateText
                      templateName="run_page.step_progress_template"
                      template={stepProgressTemplate}
                      values={{
                        n: <MonoNumber value={step.n} />,
                        total: <MonoNumber value={step.total} />,
                      }}
                    />
                  }
                />
              </Block>
              <Block title={`TerminalPanel cancelled with stage body (${isDark ? "dark" : "light"})`}>
                <TerminalPanel
                  terminal={cancelledOutcome.terminal}
                  cancelledLabel={cancelledOutcome.cancelledLabel}
                  cancelledBody={
                    <TemplateText
                      templateName="run_page.cancelled_stage_template"
                      template={cancelledStageTemplate}
                      values={{ stage: cancelledOutcome.stageRoleName }}
                    />
                  }
                />
              </Block>
              <Block title={`CommitteeBench one row (${isDark ? "dark" : "light"})`}>
                <CommitteeBench {...runPageLayout.bench} />
              </Block>
              <Block title={`Run page layout: bench, floor card and Minutes (${isDark ? "dark" : "light"})`}>
                <div className="flex min-w-0 flex-col gap-6">
                  <CommitteeBench {...runPageLayout.bench} />
                  <div className="grid min-w-0 gap-6 min-[960px]:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
                    <div className="min-w-0">
                      <FloorCard
                        {...card}
                        stepProgress={
                          <TemplateText
                            templateName="run_page.step_progress_template"
                            template={stepProgressTemplate}
                            values={{
                              n: <MonoNumber value={step.n} />,
                              total: <MonoNumber value={step.total} />,
                            }}
                          />
                        }
                      />
                    </div>
                    <MinutesList {...runPageLayout.minutes} />
                  </div>
                </div>
              </Block>
              <Block title={`Run page layout, finished: bench and full-width Minutes (${isDark ? "dark" : "light"})`}>
                <div data-slot="gallery-finished-layout" className="flex min-w-0 flex-col gap-6">
                  <CommitteeBench {...runPageFinished.bench} />
                  <MinutesList {...runPageFinished.minutes} />
                </div>
              </Block>
            </div>
          );
        })}

        <h2 className="text-lg font-medium">Committee in Color part C, light and dark</h2>
        {[false, true].map((isDark) => {
          const mode = isDark ? "dark" : "light";
          return (
            <div
              key={mode}
              className={(isDark ? "dark " : "") + "flex min-w-0 flex-col gap-4 rounded-lg bg-background p-3 text-foreground"}
            >
              <Block title={`Buttons: primary, outline, wrapping row (${mode})`}>
                <div className="flex flex-wrap gap-3">
                  <Button type="button">TEST ONLY primary</Button>
                  <Button type="button" variant="outline">TEST ONLY outline</Button>
                  <Button type="button" disabled>TEST ONLY disabled</Button>
                </div>
              </Block>
              <Block title={`ValidityLadderFull, narrow 360 px (${mode})`}>
                <div data-slot="ladder-narrow" className="w-[360px] max-w-full">
                  <ValidityLadderFull
                    tier={validity.tier}
                    rungLabels={rungLabels}
                    humanGate={validity.humanGate}
                    disclaimer={validity.disclaimer}
                    heading={`TEST ONLY ladder narrow ${mode}`}
                    maxRungNote="TEST ONLY max rung note"
                  />
                </div>
              </Block>
              <Block title={`ValidityLadderFull, wide 720 px (${mode})`}>
                <div data-slot="ladder-wide" className="w-[720px] max-w-full">
                  <ValidityLadderFull
                    tier={validity.tier}
                    rungLabels={rungLabels}
                    humanGate={validity.humanGate}
                    disclaimer={validity.disclaimer}
                    heading={`TEST ONLY ladder wide ${mode}`}
                    maxRungNote="TEST ONLY max rung note"
                  />
                </div>
              </Block>
              <Block title={`CatalogCard: app-built and external (${mode})`}>
                {catalogCards.map((card) => (
                  <CatalogCard key={card.name} {...card} />
                ))}
              </Block>
              <Block title={`Report section with a wide table (${mode})`}>
                <ReportSection id={`${reportSectionSample.id}-${mode}`} heading={reportSectionSample.heading}>
                  <ReportTable
                    columns={reportSectionSample.columns}
                    rows={reportSectionSample.rows.map((row) =>
                      row.map((cell, i) => (i === 5 ? <MonoNumber key={i} value={cell} /> : cell)),
                    )}
                  />
                </ReportSection>
              </Block>
              <Block title={`ReportDropped with stage chips (${mode})`}>
                <ReportDropped {...reportDroppedSample} />
              </Block>
              <Block title={`ReportHeader with the ladder card (${mode})`}>
                <ReportHeader {...reportHeaderSample} />
              </Block>
              <Block title={`ReviewHeader and DimensionWarning (${mode})`}>
                <div className="flex flex-col gap-4">
                  <ReviewHeader
                    name={reviewSample.name}
                    tier={validity.tier}
                    badgeLabel={validity.label}
                    badgeTemplate={validity.template}
                    disclaimers={reviewSample.disclaimers}
                    tierNote={reviewSample.tierNote}
                    report={reviewSample.report}
                    renameSlot={null}
                    back={reviewSample.back}
                    statusLabel={reviewSample.statusLabel}
                    eyebrow={reviewSample.eyebrow}
                  />
                  <DimensionWarning
                    dimension={reviewSample.dimensions[1]}
                    count={1}
                    minimum={3}
                    template={reviewSample.warningTemplate}
                  />
                </div>
              </Block>
              <Block title={`EvidenceCard, MemberChip and DisclaimerBox (${mode})`}>
                <div className="flex flex-col gap-4">
                  <EvidenceCard
                    stage="content_panel"
                    title={evidenceCardSample.title}
                    memberName={evidenceCardSample.memberName}
                    statement={evidenceCardSample.statement}
                    facts={evidenceCardSample.facts.map((f) => ({ label: f.label, value: <MonoNumber value={f.value} /> }))}
                  />
                  <div className="flex flex-wrap gap-2">
                    <MemberChip stage="content_panel" name={evidenceCardSample.memberName} />
                    <MemberChip stage="structural_screening" name={reportDroppedSample.memberNames.structural_screening} />
                  </div>
                  <DisclaimerBox texts={[reportHeaderSample.screeningDisclaimer, reportHeaderSample.businessDisclaimer]} />
                </div>
              </Block>
              <Block title={`RunList and DashboardList (${mode})`}>
                <RunList {...runList} />
                <DashboardList {...dashboardList} />
              </Block>
            </div>
          );
        })}

        <h2 className="text-lg font-medium">App shell, light and dark</h2>
        <SiteChromeProvider value={siteChromeSample}>
          {[false, true].map((isDark) => {
            const mode = isDark ? "dark" : "light";
            return (
              <div
                key={mode}
                data-slot={`shell-samples-${mode}`}
                className={(isDark ? "dark " : "") + "flex min-w-0 flex-col gap-4 rounded-lg bg-background p-3 text-foreground"}
              >
                <Block title={`SiteHeader with page navigation (${mode})`}>
                  <SiteHeader nav={<NavLink href="/dashboard">{shellSample.navLabel}</NavLink>} />
                </Block>
                <Block title={`SiteHeader without navigation (${mode})`}>
                  <SiteHeader />
                </Block>
                <Block title={`SiteFooter with a page link (${mode})`}>
                  <SiteFooter>
                    <a href="/dev/components">{shellSample.footerLink}</a>
                  </SiteFooter>
                </Block>
                <Block title={`BrandMark and ThemeToggle (${mode})`}>
                  <div className="flex flex-wrap items-center gap-4">
                    <BrandMark name={siteChromeSample.brand} href="/" />
                    <ThemeToggle label={siteChromeSample.themeToggle} />
                  </div>
                </Block>
                <Block title={`NavLink (${mode})`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <NavLink href="/dashboard">{shellSample.navLabel}</NavLink>
                    <NavLink href="/dashboard" compact>
                      {shellSample.navLabel}
                    </NavLink>
                  </div>
                </Block>
                <Block title={`CommitteeStack (${mode})`}>
                  <div className="rounded-3xl bg-card p-4">
                    <CommitteeStack note={shellSample.committeeNote} />
                  </div>
                </Block>
                <Block title={`CatalogSection heading row${isDark ? "" : " with CatalogSearch"}, cards (${mode})`}>
                  {/* CatalogSearch has a fixed input id, so the page shows it once (light). */}
                  <CatalogSection
                    heading={shellSample.catalogHeading}
                    aside={isDark ? undefined : <CatalogSearch {...shellSample.search} />}
                    cards={catalogCards}
                    emptyText={shellSample.catalogEmpty}
                  />
                </Block>
                <Block title={`Catalog empty and error states (${mode})`}>
                  <CatalogSection cards={[]} emptyText={shellSample.catalogEmpty} />
                  <CatalogSection
                    cards={[]}
                    emptyText={shellSample.catalogEmpty}
                    error
                    errorText={shellSample.catalogError}
                  />
                </Block>
              </div>
            );
          })}
        </SiteChromeProvider>

        <h2 className="text-lg font-medium">Committee motifs, light and dark</h2>
        {[false, true].map((isDark) => {
          const mode = isDark ? "dark" : "light";
          return (
            <div
              key={mode}
              data-slot={`motif-samples-${mode}`}
              className={(isDark ? "dark " : "") + "flex min-w-0 flex-col gap-4 rounded-lg bg-background p-3 text-foreground"}
            >
              <Block title={`CommitteeStripe (${mode})`}>
                <CommitteeStripe className="overflow-hidden rounded-full" />
              </Block>
              <Block title={`CommitteeParade, colour and idle (${mode})`}>
                <CommitteeParade />
                <CommitteeParade tone="idle" size="md" />
              </Block>
              <Block title={`CommitteeRoster (${mode})`}>
                <CommitteeRoster label={rosterSample.label} members={rosterSample.members} />
              </Block>
              <Block title={`DimensionBars (${mode})`}>
                <DimensionBars rows={dimensionBarsSample} />
              </Block>
              {isDark ? null : (
                <Block title="ReportTabs with three sections (one shows at a time)">
                  <ReportTabs label={reportTabsSample.label} entries={reportTabsSample.entries} />
                  {reportTabsSample.sections.map((section) => (
                    <ReportSection key={section.id} id={section.id} heading={section.heading}>
                      <p>{section.body}</p>
                    </ReportSection>
                  ))}
                </Block>
              )}
            </div>
          );
        })}

        <GalleryInteractive />
      </div>
    </PageShell>
  );
}
