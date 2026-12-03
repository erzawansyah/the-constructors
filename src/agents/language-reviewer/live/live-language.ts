// BILLABLE, owner-only entry: `npm run language:live -- --confirm-billable`. Logic lives in ./main so nothing runs at import.
import("./main")
  .then(({ runLiveLanguage, realLiveDeps }) => runLiveLanguage(realLiveDeps()))
  .then(
    (code) => {
      process.exitCode = code;
      process.exit();
    },
    (error: unknown) => {
      console.error(
        `Live language run setup failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      process.exitCode = 1;
      process.exit();
    },
  );
