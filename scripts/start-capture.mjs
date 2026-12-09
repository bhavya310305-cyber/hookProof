
import { createCaptureServer } from "../src/capture-server/createCaptureServer.js";

const capture = createCaptureServer();

const PORT = 4000;
const HOST = "127.0.0.1";

capture.server.listen(PORT, HOST, () => {
  console.log("HookProof Capture Server started!");
  console.log(`Listening at http://${HOST}:${PORT}/capture`);
  console.log("Ready to capture simulated email/API calls.");
});

capture.server.on("error", (error) => {
  console.error("Capture Server error:", error.message);
  process.exitCode = 1;
});
