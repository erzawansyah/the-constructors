/**
 * Type-only check: the service-role client must stay assignable to the
 * sink's structural client type. Loads nothing at runtime (import type only).
 */
import type { createServiceRoleClient } from "@/lib/supabase/service-role";

import type { AgentCallsClient } from "../trace/supabase-sink";

type Expect<T extends true> = T;
type Assignable<From, To> = [From] extends [To] ? true : false;

export type ServiceRoleClientFitsSink = Expect<
  Assignable<ReturnType<typeof createServiceRoleClient>, AgentCallsClient>
>;
