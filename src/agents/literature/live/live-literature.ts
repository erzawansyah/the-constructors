// BILLABLE, owner-only entry: `npm run literature:live -- --confirm-billable`.
// The flag is checked here, before ./main is imported, so a run without it reads no config and makes no call.
const CONFIRM_FLAG = "--confirm-billable";

if (!process.argv.slice(2).includes(CONFIRM_FLAG)) {
  console.error(
    `This run is billable: it calls real models and real literature APIs. Run it with ${CONFIRM_FLAG} to continue.`,
  );
  process.exitCode = 2;
  process.exit();
}

import("./main")
  .then(({ runLiveLiterature, realLiveDeps }) =>
    runLiveLiterature(realLiveDeps()),
  )
  .then(
    (code) => {
      process.exitCode = code;
      process.exit();
    },
    (error: unknown) => {
      console.error(
        `Live literature setup failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      process.exitCode = 1;
      process.exit();
    },
  );
