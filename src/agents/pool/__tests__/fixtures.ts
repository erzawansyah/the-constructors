/**
 * TEST ONLY fixtures for the pool core tests. All texts, ids and names are
 * obviously fake.
 */
import {
  coverageDecisionSubject,
  itemStatusSubject,
  itemVersionSubject,
  revisionRequestSubject,
} from "../subjects";
import type {
  CoverageDecision,
  ItemStatusPayload,
  ItemVersion,
  PoolEntry,
  RevisionRequest,
} from "../schemas";

export const TEST_UUID = "00000000-0000-4000-8000-000000000001"; // TEST ONLY

export function itemVersion(
  n: number,
  version: number,
  over: Partial<ItemVersion> = {},
): ItemVersion {
  return {
    itemId: `it-${n}`,
    version,
    text: `TEST ONLY item ${n} v${version}`,
    dimensionId: "d1",
    indicatorId: "d1.i1",
    direction: "aligned",
    feature: "feeling",
    context: "global",
    origin: version === 1 ? "ai_initial" : "ai_revision",
    round: 0,
    basedOnVersion: version === 1 ? null : version - 1,
    ...over,
  };
}

export function versionEntry(seq: number, p: ItemVersion): PoolEntry {
  return { seq, kind: "item_version", subject: itemVersionSubject(p), payload: p };
}

export function statusPayload(
  itemId: string,
  status: ItemStatusPayload["status"],
  round = 0,
): ItemStatusPayload {
  return {
    itemId,
    status,
    stage: "item_writer",
    reason: "TEST ONLY reason",
    round,
  };
}

export function statusEntry(seq: number, p: ItemStatusPayload): PoolEntry {
  return { seq, kind: "item_status", subject: itemStatusSubject(p), payload: p };
}

export function requestEntry(seq: number, p: RevisionRequest): PoolEntry {
  return {
    seq,
    kind: "revision_request",
    subject: revisionRequestSubject(p),
    payload: p,
  };
}

export function decisionPayload(
  dimensionId: string,
  choice: CoverageDecision["choice"],
  round: number,
  toDimensionId: string | null = null,
): CoverageDecision {
  return {
    dimensionId,
    choice,
    toDimensionId,
    decidedBy: "creator",
    round,
    stage: "content_panel",
    interruptId: null,
    decisionId: null,
  };
}

export function decisionEntry(seq: number, p: CoverageDecision): PoolEntry {
  return {
    seq,
    kind: "coverage_decision",
    subject: coverageDecisionSubject(p),
    payload: p,
  };
}
