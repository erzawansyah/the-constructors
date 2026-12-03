// BILLABLE, owner-only entry: `npm run items:live -- --confirm-billable`. Logic lives in ./main so nothing runs at import.
import("./main")
  .then(({ runLiveItems, realLiveDeps }) => runLiveItems(realLiveDeps()))
  .then(
    (code) => {
      process.exitCode = code;
      process.exit();
    },
    (error: unknown) => {
      console.error(
        `Live item run setup failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      process.exitCode = 1;
      process.exit();
    },
  );
