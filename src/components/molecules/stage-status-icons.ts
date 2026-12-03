import {
  Ban,
  CircleCheck,
  CircleDashed,
  CirclePause,
  CircleX,
  Flag,
  Loader,
  MessageCircleQuestion,
  MessageCircleReply,
  Undo2,
  type LucideIcon,
} from "lucide-react";

import type { StageDisplayStatus } from "@/lib/run-screen/view";

const STATUS_ICONS = new Map<StageDisplayStatus, LucideIcon>([
  ["not_started", CircleDashed],
  ["running", Loader],
  ["succeeded", CircleCheck],
  ["failed", CircleX],
  ["asked", MessageCircleQuestion],
  ["answered", MessageCircleReply],
  ["ended_early", Flag],
  ["looped_back", Undo2],
  ["abandoned", CirclePause],
  ["cancelled", Ban],
]);

export function iconFor(status: StageDisplayStatus): LucideIcon {
  const icon = STATUS_ICONS.get(status);
  if (icon === undefined) {
    throw new Error(`No stage icon for attempt status "${String(status)}".`);
  }
  return icon;
}
