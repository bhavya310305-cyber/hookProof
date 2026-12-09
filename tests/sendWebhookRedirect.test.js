
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

import { sendWebhook } from "../src/executor/sendWebhook.js";

async function startServer(server) {
  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  return `http://127.0.0.1:${server.address().port}`;
}

async function stopServer(server) {
  if (server.listening) {
    await new Promise((resolve) => {
      server.close(resolve);
    });
  }
}

test("sendWebhook does not follow HTTP redirects", async () => {
  let redirectedRequests = 0;
  let originalRequests = 0;

  // Server B: should NEVER receive a request
  const destinationServer = createServer((req, res) => {
    redirectedRequests++;

    res.writeHead(200);
    res.end("Unexpected delivery");
  });

  // Server A: responds with HTTP 307 redirect
  const redirectServer = createServer((req, res) => {
    originalRequests++;

    res.writeHead(307, {
      Location: destinationUrl + "/webhook",
    });

    res.end("Temporary Redirect");
  });

  let destinationUrl;

  try {
    destinationUrl = await startServer(destinationServer);

    const redirectUrl = await startServer(redirectServer);

    // Send a webhook to Server A
    const result = await sendWebhook(
      `${redirectUrl}/webhook`,
      {
        eventId: "evt_redirect_test",
        type: "payment.success",
      }
    );

    // HookProof must return the original HTTP 307
    assert.equal(result.status, 307);
    assert.equal(result.ok, false);

    // Original receiver was contacted
    assert.equal(originalRequests, 1);

    // Redirect destination was NOT contacted
    assert.equal(redirectedRequests, 0);

  } finally {
    await stopServer(redirectServer);
    await stopServer(destinationServer);
  }
});
