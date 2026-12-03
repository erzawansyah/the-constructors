// Owner script: `npm run r:health`. Free and local: calls GET /health on the
// R service at R_SERVICE_URL and prints the body, or one error line.
// No test imports this file.
export {};

async function main(): Promise<number> {
  try {
    const { createRClientFromEnv } = await import("@/lib/r-service");
    const body = await createRClientFromEnv().health();
    console.log(JSON.stringify(body));
    return 0;
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    console.error(`R service health check failed: ${text.split("\n")[0]}`);
    return 1;
  }
}

main().then((code) => {
  process.exitCode = code;
  process.exit();
});
