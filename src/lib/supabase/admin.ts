import "server-only";
// Service_Role client for Next.js server code — never import in browser code.
// The `server-only` guard lives here; the factory body is in `service-role.ts`.

export { createServiceRoleClient as createClient } from "./service-role";
