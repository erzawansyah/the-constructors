// PROBE ONLY entry: run with `npm run smoke:models`. Logic lives in ./main so tests import it without running it.
import { EXIT_CODES } from "./plan"; // pure module with no imports beyond types

import("./main")
  .then(({ runSmoke, realSmokeDeps }) => runSmoke(realSmokeDeps()))
  .then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.error(
        `Smoke test setup failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      process.exitCode = EXIT_CODES.setupError;
    },
  );
