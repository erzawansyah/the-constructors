/**
 * JSON export of the run report (report-and-review task 8.2, FR-REP-51).
 * The body holds the frozen report and the live human edits under separate
 * keys, at full precision and with no copy text. Anything but a ready report
 * is a 404 with an empty body (a bad id, another user's run and a run without
 * a report look the same). The proxy redirects a signed-out request.
 */
import { getReportExport } from "@/lib/report/read-model";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  const body = await getReportExport(id);
  if (body === null) return new Response(null, { status: 404 });
  return Response.json(body, {
    headers: {
      "Content-Disposition": `attachment; filename="${id}-report.json"`,
      "Cache-Control": "no-store",
    },
  });
}
