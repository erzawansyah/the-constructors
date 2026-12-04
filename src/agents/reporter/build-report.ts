/**
 * buildRunReport (report-and-review task 3.1, FR-REP-24 to FR-REP-38).
 * Pure: no clock read (`generatedAt` is an argument), no IO, no model. The
 * result is parsed with `runReportSchema`, so it is JSON-safe.
 */
import { runReportSchema, type RunReport } from "./schemas";
import type { ReportSource } from "./source";
import { computeTier, deriveEvidence } from "./tier";

type Json = NonNullable<RunReport["rehearsal"]["results"]>;

/** Deep copy through JSON so no Map, Date or class instance survives (FR-REP-38). */
function toJson(value: unknown): Json | null {
  if (value === undefined || value === null) return null;
  return JSON.parse(JSON.stringify(value)) as Json;
}

function hasOwn<T extends object>(o: T, key: string): key is Extract<keyof T, string> {
  return Object.hasOwn(o, key);
}

export function buildRunReport(
  source: ReportSource,
  generatedAt: string,
): RunReport {
  const lit = source.input.report;
  const { evidence, rows } = deriveEvidence(source);
  const tier = computeTier(evidence);

  const selected: readonly string[] =
    source.structural?.output.selectedItemIds ?? [];
  const reserveIds: readonly string[] =
    source.structural?.output.reserveItemIds ?? [];
  const selectedSet = new Set(selected);

  const dimensionNames = Object.fromEntries(
    lit.framework.dimensions.map((d) => [d.id, d.name]),
  );
  const nameOf = (dimensionId: string): string =>
    hasOwn(dimensionNames, dimensionId)
      ? dimensionNames[dimensionId]
      : dimensionId;

  // The effective dimension is the stored dimension unless a merge decision moved it.
  const effectiveDimension = (itemId: string): string => {
    const item = hasOwn(source.pool.items, itemId)
      ? source.pool.items[itemId]
      : undefined;
    if (item === undefined) return "";
    let target: string | null = null;
    for (const e of source.pool.entries) {
      if (
        e.kind === "coverage_decision" &&
        e.payload.choice === "merge" &&
        e.payload.dimensionId === item.current.dimensionId &&
        e.payload.toDimensionId !== null
      ) {
        target = e.payload.toDimensionId;
      }
    }
    return target ?? item.current.dimensionId;
  };

  const items: RunReport["items"] = [];
  for (const id of selected) {
    if (!hasOwn(source.pool.items, id)) continue;
    const state = source.pool.items[id];
    const dimensionId = effectiveDimension(id);
    items.push({
      itemId: id,
      text: state.current.text,
      dimensionId,
      dimensionName: nameOf(dimensionId),
      indicatorId: state.current.indicatorId,
      feature: state.current.feature,
      context: state.current.context,
      origin: state.current.origin,
      versionCount: state.versions.length,
      labelAiWritten: true,
    });
  }

  const reserve: RunReport["reserve"] = [];
  for (const id of reserveIds) {
    if (!hasOwn(source.pool.items, id)) continue;
    const state = source.pool.items[id];
    const dimensionId = effectiveDimension(id);
    reserve.push({
      itemId: id,
      text: state.current.text,
      dimensionId,
      dimensionName: nameOf(dimensionId),
      indicatorId: state.current.indicatorId,
    });
  }

  const textOfRef = (ref: string): string | null => {
    const match = /^(.+)@v([1-9][0-9]*)$/.exec(ref);
    if (match === null || !hasOwn(source.pool.items, match[1])) return null;
    const version = source.pool.items[match[1]].versions.find(
      (v) => v.version === Number(match[2]),
    );
    return version?.text ?? null;
  };

  const dropped: RunReport["dropped"] = source.dropped.map((row) => ({
    itemRef: row.item_ref,
    itemText: textOfRef(row.item_ref),
    stage: row.stage,
    reason: row.reason,
    metricValues: toJson(row.metric_values),
    thresholdValue: row.threshold_value,
    configHash: row.config_hash,
    createdAt: row.created_at,
  }));

  // Language flags of the final items' current versions: raised attribute
  // flags with their trigger quote, and every flag of an Uncertain answer.
  const flags: RunReport["flags"] = [];
  for (const entry of source.pool.entries) {
    if (entry.kind !== "language_flag") continue;
    const p = entry.payload;
    if (p.part !== "decision" || p.scope !== "item") continue;
    if (p.itemId === null || p.version === null) continue;
    if (!selectedSet.has(p.itemId) || !hasOwn(source.pool.items, p.itemId)) continue;
    if (source.pool.items[p.itemId].current.version !== p.version) continue;
    const uncertain = p.answer.kind === "uncertain";
    const quoteEntry = source.pool.entries.find(
      (q) =>
        q.kind === "language_flag" &&
        q.payload.part === "quote" &&
        q.payload.itemId === p.itemId &&
        q.payload.version === p.version &&
        q.payload.decisionKey === p.decisionKey,
    );
    const quote =
      quoteEntry !== undefined &&
      quoteEntry.kind === "language_flag" &&
      quoteEntry.payload.part === "quote"
        ? quoteEntry.payload.quote
        : null;
    for (const f of p.flags) {
      if (uncertain || (f.raised && f.kind === "attribute")) {
        flags.push({
          itemId: p.itemId,
          version: p.version,
          flag: f.flag,
          kind: f.kind,
          raised: f.raised,
          uncertain,
          quote: f.raised ? quote : null,
        });
      }
    }
  }

  const cp = source.contentPanel?.output ?? null;
  const panel: RunReport["panel"] =
    cp === null
      ? null
      : {
          judges: cp.panel.map((j) => ({
            judgeId: j.judgeId,
            vendor: j.vendor,
            modelId: j.modelId,
          })),
          uncertainRule: cp.uncertainRule,
          sCviAve: cp.sCviAve,
          sCviMeetsThreshold: cp.sCviMeetsThreshold,
          revisionRoundsUsed: cp.revisionRoundsUsed,
          items: cp.items
            .filter((i) => selectedSet.has(i.itemId))
            .map((i) => ({ ...i, failed: [...i.failed] })),
        };

  const metricsOf = (itemId: string): Json | null => {
    const row = source.dropped.find(
      (r) =>
        r.stage === "structural_screening" &&
        r.item_ref.startsWith(`${itemId}@`),
    );
    return row === undefined ? null : toJson(row.metric_values);
  };
  const st = source.structural?.output ?? null;
  const structural: RunReport["structural"] =
    st === null
      ? null
      : {
          embedding: { ...st.embedding },
          removed: {
            uva: st.removed.uva.map((itemId) => ({
              itemId,
              metricValues: metricsOf(itemId),
            })),
            bootega: st.removed.bootega.map((itemId) => ({
              itemId,
              metricValues: metricsOf(itemId),
            })),
          },
          nmi: { initial: st.nmi.initial, final: st.nmi.final },
          nmiDrop: st.nmiDrop,
          selectedItemIds: [...st.selectedItemIds],
          reserveItemIds: [...st.reserveItemIds],
        };

  const sim = source.input.rehearsal;
  const rehearsal: RunReport["rehearsal"] =
    source.input.skipped || sim === null
      ? {
          skipped: true,
          labelText: null,
          outcome: null,
          personaCount: null,
          converged: null,
          results: null,
        }
      : {
          skipped: false,
          labelText: source.rehearsal?.labelText ?? null,
          outcome: sim.outcome,
          personaCount: sim.personaCount,
          converged: sim.converged,
          results: toJson(source.rehearsal?.results),
        };

  const report: RunReport = {
    reportVersion: 1,
    runId: source.runId,
    generatedAt,
    creatorRole: source.creatorRole,
    tier,
    evidence: rows,
    disclaimers: {
      screeningDraft: "screening_draft_disclaimer",
      business: source.creatorRole === "business" ? "business_disclaimer" : null,
    },
    brief: {
      constructName: lit.brief.constructName,
      constructDefinition: lit.brief.checklist.construct_definition,
      targetPopulation: lit.brief.checklist.target_population,
      timeFrame: lit.brief.checklist.time_frame,
      classification: lit.brief.clinical.classification,
      interviewTurns: lit.brief.interviewTurns,
    },
    framework: lit.framework,
    works: lit.works.map((w) => ({
      workKey: w.workKey,
      title: w.title,
      authors: [...w.authors],
      year: w.year,
      doi: w.doi,
    })),
    existingScales: {
      found: lit.existingScales,
      gate: {
        asked: lit.existingScaleGate.asked,
        choice: lit.existingScaleGate.choice,
      },
    },
    theoryChoices: lit.theoryChoices,
    items,
    reserve,
    dropped,
    flags,
    panel,
    structural,
    rehearsal,
    decisions: source.decisions.map((d) => ({
      stage: d.stage,
      decision: d.decision,
      rationale: d.rationale,
      details: toJson(d.details),
      createdAt: d.created_at,
    })),
    questions: source.interrupts.map((q) => ({
      stage: q.stage,
      question: q.question,
      options: toJson(q.options),
      answer: toJson(q.answer),
      purpose: q.purpose,
      createdAt: q.created_at,
      answeredAt: q.answered_at,
    })),
    models: source.modelUse.map((m) => ({
      stage: m.stage,
      judgeId: m.judge_id,
      promptStage: m.prompt_stage,
      promptVersion: m.prompt_version,
      vendor: m.vendor,
      modelId: m.model_id,
      modelVersion: m.model_version,
      temperature: m.temperature,
      calls: m.calls,
    })),
    config: {
      hashes: { ...source.configSnapshot.hashes },
      values: source.configSnapshot.values.map((v) => ({
        file: v.file,
        key: v.key,
        value: toJson(v.value),
      })),
    },
  };
  // JSON copy first, so the parse sees plain data and returns a plain object.
  return runReportSchema.parse(JSON.parse(JSON.stringify(report)));
}
