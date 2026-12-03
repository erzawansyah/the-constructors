"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createPollLoop, type PollOutcome } from "./run-poller";
import {
  RUN_STATUSES,
  STUB_COVERAGE_VALUES,
  shouldStopPolling,
  type RunScreenView,
} from "./view";
import type { RunStatus } from "@/pipeline/state-machine";

export type UseRunPollerArgs = {
  runId: string;
  initialStatus: RunStatus;
  initialView: RunScreenView;
  pollIntervalSeconds: number;
};

export type UseRunPollerResult = {
  view: RunScreenView;
  notFound: boolean;
  pollError: boolean;
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Small shape check of a poll body; anything else becomes { kind: "error" }. */
function parsePollBody(body: unknown): PollOutcome {
  if (!isRecord(body)) return { kind: "error" };
  if (body.kind === "not_found") return { kind: "not_found" };
  if (body.kind === "reload") return { kind: "reload" };
  if (body.kind === "view" && isRecord(body.view)) {
    const v = body.view;
    if (
      typeof v.status === "string" &&
      (RUN_STATUSES as readonly string[]).includes(v.status) &&
      Array.isArray(v.stages) &&
      typeof v.stubCoverage === "string" &&
      (STUB_COVERAGE_VALUES as readonly string[]).includes(v.stubCoverage) &&
      typeof v.preparingNextQuestion === "boolean"
    ) {
      return { kind: "view", view: v as unknown as RunScreenView };
    }
  }
  return { kind: "error" };
}

async function pollOnce(runId: string): Promise<PollOutcome> {
  try {
    const res = await fetch(`/api/runs/${encodeURIComponent(runId)}`, {
      cache: "no-store",
      headers: { accept: "application/json" },
    });
    if (!res.ok) return { kind: "error" };
    return parsePollBody(await res.json());
  } catch {
    return { kind: "error" };
  }
}

export function useRunPoller({
  runId,
  initialStatus,
  initialView,
  pollIntervalSeconds,
}: UseRunPollerArgs): UseRunPollerResult {
  const router = useRouter();
  const routerRef = useRef(router);
  routerRef.current = router;

  const [view, setView] = useState<RunScreenView>(initialView);
  const [notFound, setNotFound] = useState(false);
  const [pollError, setPollError] = useState(false);

  // A fresh server render (router.refresh) hands in a new initialView.
  const [seenInitialView, setSeenInitialView] = useState(initialView);
  if (seenInitialView !== initialView) {
    setSeenInitialView(initialView);
    setView(initialView);
  }

  useEffect(() => {
    if (shouldStopPolling(initialStatus)) return;
    const loop = createPollLoop({
      poll: () => pollOnce(runId),
      schedule: (fn, ms) => {
        const id = setTimeout(fn, ms);
        return () => clearTimeout(id);
      },
      intervalMs: pollIntervalSeconds * 1000,
      onOutcome: (o) => {
        switch (o.kind) {
          case "view":
            setView(o.view);
            setPollError(false);
            return;
          case "not_found":
            setNotFound(true);
            return;
          case "reload":
            routerRef.current.refresh();
            return;
          case "error":
            setPollError(true);
            return;
        }
      },
    });
    loop.start();
    return () => loop.stop();
  }, [runId, initialStatus, pollIntervalSeconds]);

  return { view, notFound, pollError };
}
