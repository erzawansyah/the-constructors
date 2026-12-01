"use server";

import type { SubmitOutcome } from "@/components/organisms/ItemRunner";
import { performSubmit, type RpcClient } from "@/lib/respondent/submit-flow";
import { createClient as createServiceRoleClient } from "@/lib/supabase/admin";
import { createClient as createSessionClient } from "@/lib/supabase/server";
import type { Answers } from "@/lib/respondent/submission";

/**
 * Respondent submit action (ui-shell Requirements 8.7, 8.9-8.11, 9.3).
 * The page binds the token: `submitResponse.bind(null, token)` gives the
 * `ItemRunner.submitAction` of shape `(answers, startedAt, endedAt)`.
 *
 * `submit_response` runs through the Session_Client as `anon`; the
 * Service_Role_Client is created only for `respondent_feedback`, server side.
 */
export async function submitResponse(
  token: string,
  answers: Answers,
  startedAt: number,
  endedAt: number,
): Promise<SubmitOutcome> {
  return performSubmit(
    {
      sessionClient: async () => (await createSessionClient()) as unknown as RpcClient,
      serviceClient: () => createServiceRoleClient() as unknown as RpcClient,
    },
    token,
    answers,
    startedAt,
    endedAt,
  );
}
