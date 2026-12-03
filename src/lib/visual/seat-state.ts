/**
 * Seat state of a committee member, derived from the displayed stage status
 * (FR-VIS-12). Type-only imports: no import-graph edge into pipeline code.
 */
import type { StageDisplayStatus } from "@/lib/run-screen/view";

export const SEAT_STATES = [
  "idle",
  "working",
  "asking",
  "done",
  "answered",
  "cancelled",
  "failed",
] as const;

export type SeatState = (typeof SEAT_STATES)[number];

const SEAT_STATE_BY_STATUS: Record<StageDisplayStatus, SeatState> = {
  not_started: "idle",
  running: "working",
  asked: "asking",
  succeeded: "done",
  ended_early: "done",
  looped_back: "idle",
  abandoned: "idle",
  cancelled: "cancelled",
  failed: "failed",
  answered: "answered",
};

export function seatStateFor(status: StageDisplayStatus): SeatState {
  if (!Object.hasOwn(SEAT_STATE_BY_STATUS, status)) {
    throw new Error(`No seat state for stage status "${String(status)}".`);
  }
  return SEAT_STATE_BY_STATUS[status];
}
