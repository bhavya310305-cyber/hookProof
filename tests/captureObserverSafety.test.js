
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

import { countCapturedActions } from "../src/observers/captureObserver.js";

const params = {
  eventId: "evt_capture_safety",
  kind: "email",
};

test("capture observer rejects external URLs before fetch", async (t) => {
  const fetchMock = t.mock.method(
    globalThis,
    "fetch",
    async () => {
      throw new Error("Unexpected HTTP request");
    }
  );

  const unsafeUrls = [
    "https://example.com",
    "http://192.168.1.10:4000",
    "http://localhost.evil.com:4000",
  ];

  for (const captureBaseUrl of unsafeUrls) {
    await assert.rejects(
      countCapturedActions({
        captureBaseUrl,
        ...params,
      }),
      /Capture Server URL must point to localhost/
    );
  }

  assert.equal(fetchMock.mock.callCount(), 0);
});

test("capture observer rejects malformed URLs and credentials", async (t) => {
  const fetchMock = t.mock.method(
    globalThis,
    "fetch",
    async () => {
      throw new Error("Unexpected HTTP request");
    }
  );

  const cases = [
    {
      url: "",
      message: /non-empty string/,
    },
    {
      url: "not-a-url",
      message: /Invalid Capture Server URL/,
    },
    {
      url: "file:///test",
      message: /must use HTTP or HTTPS/,
    },
    {
      url: "http://user:pass@127.0.0.1:4000",
      message: /must not contain credentials/,
    },
  ];

  for (const item of cases) {
    await assert.rejects(
      countCapturedActions({
        captureBaseUrl: item.url,
        ...params,
      }),
      item.message
    );
  }

  assert.equal(fetchMock.mock.callCount(), 0);
});

test("capture observer does not follow HTTP redirects", async () => {
  let originalRequests = 0;
  let redirectedRequests = 0;

  // Destination server must receive ZERO requests
  const destination = createServer((req, res) => {
    redirectedRequests++;

    res.writeHead(200, {
      "Content-Type": "application/json",
    });

    res.end(JSON.stringify({ captures: [] }));
  });

  const redirectServer = createServer((req, res) => {
    originalRequests++;

    res.writeHead(302, {
      Location: destinationUrl + "/captures",
    });

    res.end("Redirect");
  });

  let destinationUrl;

  try {
    await new Promise((resolve) => {
      destination.listen(0, "127.0.0.1", resolve);
    });

    destinationUrl =
      `http://127.0.0.1:${destination.address().port}`;

    await new Promise((resolve) => {
      redirectServer.listen(0, "127.0.0.1", resolve);
    });

    const captureBaseUrl =
      `http://127.0.0.1:${redirectServer.address().port}`;

    await assert.rejects(
      countCapturedActions({
        captureBaseUrl,
        ...params,
      }),
      /Capture Server returned HTTP 302/
    );

    assert.equal(originalRequests, 1);
    assert.equal(redirectedRequests, 0);
  } finally {
    if (redirectServer.listening) {
      await new Promise((resolve) => {
        redirectServer.close(resolve);
      });
    }

    if (destination.listening) {
      await new Promise((resolve) => {
        destination.close(resolve);
      });
    }
  }
});
