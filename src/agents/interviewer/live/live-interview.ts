// BILLABLE, owner-only entry: `npm run interview:live -- --confirm-billable`. Logic lives in ./main so nothing runs at import.
import("./main")
  .then(({ runLiveInterview, realLiveDeps }) => runLiveInterview(realLiveDeps()))
  .then(
    (code) => {
      process.exitCode = code;
      process.exit();
    },
    (error: unknown) => {
      console.error(
        `Live interview setup failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      process.exitCode = 1;
      process.exit();
    },
  );
