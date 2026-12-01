/**
 * Run page poll endpoint (run-screen design "Poll endpoint").
 * GET /api/runs/[id] answers with a PollResult as JSON. A read failure gives 500
 * with an empty body. No error message reaches a response body, and no log line
 * contains a Request_Text, an answer or a question.
 */
import { ConfigError } from "@/lib/config/errors";
import { toScreenView } from "@/lib/run-screen/project";
import type { PollResult } from "@/lib/run-screen/view";
import { getRunView } from "@/pipeline/read-model";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function json(body: PollResult): Response {
  return Response.json(body, { status: 200, headers: NO_STORE });
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;

  let view;
  try {
    view = await getRunView(id);
  } catch (error) {
    console.error(`[run-poll] read failed for run ${id}: ${messageOf(error)}`);
    return new Response(null, { status: 500, headers: NO_STORE });
  }

  if (view === null) return json({ kind: "not_found" });

  try {
    return json({ kind: "view", view: toScreenView(id, view) });
  } catch (error) {
    if (error instanceof ConfigError || error instanceof Error) {
      console.error(`[run-poll] ${error.message}`);
      return json({ kind: "reload" });
    }
    throw error;
  }
}
