import { describe, expect, it } from "vitest";

import { seatStateFor, SEAT_STATES, type SeatState } from "@/lib/visual/seat-state";
import {
  STAGE_DISPLAY_STATUS_VALUES,
  type StageDisplayStatus,
} from "@/lib/run-screen/view";

const EXPECTED: Record<StageDisplayStatus, SeatState> = {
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

describe("seatStateFor", () => {
  it.each(STAGE_DISPLAY_STATUS_VALUES)("maps %s", (status) => {
    expect(seatStateFor(status)).toBe(EXPECTED[status]);
    expect(SEAT_STATES).toContain(seatStateFor(status));
  });

  it("covers exactly the ten statuses", () => {
    expect(STAGE_DISPLAY_STATUS_VALUES).toHaveLength(10);
  });

  it.each(["TEST ONLY unknown", "__proto__", "toString"])(
    "throws naming %s",
    (value) => {
      expect(() => seatStateFor(value as StageDisplayStatus)).toThrow(
        new RegExp(value),
      );
    },
  );
});
