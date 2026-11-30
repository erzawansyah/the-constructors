// Supabase environment validation.
//
// Next.js inlines NEXT_PUBLIC_* variables into browser code only for literal
// property access, so every variable is read as `process.env.NAME`, never as
// `process.env[name]`.

const PUBLISHABLE_KEY_PREFIX = "sb_publishable_";
const SECRET_KEY_PREFIX = "sb_secret_";

export interface PublicSupabaseEnv {
  url: string;
  publishableKey: string;
}

function missing(name: string): Error {
  return new Error(
    `Missing environment variable ${name}. Set it in your environment (see .env.example).`,
  );
}

function malformed(name: string, expected: string): Error {
  return new Error(`Environment variable ${name} is malformed: ${expected}.`);
}

function checkUrl(url: string | undefined): string {
  if (!url) throw missing("NEXT_PUBLIC_SUPABASE_URL");
  try {
    new URL(url);
  } catch {
    throw malformed("NEXT_PUBLIC_SUPABASE_URL", "expected a valid URL");
  }
  return url;
}

/** Checks the two public variables. Safe in browser and server code. */
export function checkPublicEnv(): PublicSupabaseEnv {
  const url = checkUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!publishableKey) throw missing("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  if (!publishableKey.startsWith(PUBLISHABLE_KEY_PREFIX)) {
    throw malformed(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      `expected a value starting with ${PUBLISHABLE_KEY_PREFIX}`,
    );
  }
  return { url, publishableKey };
}

/** Checks the secret key. Called only from admin.ts (server and worker). */
export function checkSecretEnv(): string {
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!secretKey) throw missing("SUPABASE_SECRET_KEY");
  if (!secretKey.startsWith(SECRET_KEY_PREFIX)) {
    throw malformed("SUPABASE_SECRET_KEY", `expected a value starting with ${SECRET_KEY_PREFIX}`);
  }
  return secretKey;
}
