import { AGENT_COLORS } from "@/lib/visual/portrait-geometry";
import type { StageName } from "@/pipeline/registry";

/**
 * The eight committee members in Stage_Order, for decorative rows (brand dots,
 * the home committee stack). `AGENT_COLORS` is declared in Stage_Order; a test
 * checks this list against `STAGE_ORDER`, which client modules may not import.
 */
export const COMMITTEE_STAGES = Object.keys(AGENT_COLORS) as StageName[];
