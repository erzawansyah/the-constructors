// Next.js 16 Proxy (formerly middleware). Lives in `src/` because the app directory
// is `src/app`: Next looks for proxy.ts next to `app`.
import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // Every path except Next.js static assets, image optimization, the favicon
    // and static image files.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
