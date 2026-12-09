
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHmac, timingSafeEqual, randomUUID} from "node:crypto";

import { runScenarios } from "../../src/runner/runScenarios.js";
import { MongoClient } from "mongodb";

const envName = "HOOKPROOF_INTEGRATION_TEST_SECRET";

function createConfig(targetUrl) {
  return {
    targetUrl,

    mongo: {
      uri: "mongodb://127.0.0.1:27017",
      database: "unused_signature_test",
      collection: "payments",
    },

    scenarios: {
      duplicateDelivery: {
        enabled: false,
      },

      concurrentDuplicate: {
        enabled: false,
      },

      retryAfterFailure: {
        enabled: false,
      },

      signatureValidation: {
        enabled: true,
        signingSecretEnv: envName,
        expectedValidStatus: 200,
        expectedInvalidStatus: 401,
        expectedUnsignedStatus: 401,
      },
    },

    capture: {
      enabled: false,
    },
  };
}

test("runner executes signature validation using environment secret", async () => {
  const secret = "local-integration-signing-secret";
  const previousSecret = process.env[envName];

  process.env[envName] = secret;

  const receivedStatuses = [];
  const acceptedEventIds = [];

  // Temporary local receiver that verifies HMAC
  const server = createServer(async (req, res) => {
    try {
      const chunks = [];

      for await (const chunk of req) {
        chunks.push(chunk);
      }

      const rawBody = Buffer.concat(chunks);

      const signature =
        req.headers["x-hookproof-signature"];

      const validFormat =
        typeof signature === "string" &&
        /^sha256=[a-f0-9]{64}$/.test(signature);

      let valid = false;

      if (validFormat) {
        const expected = createHmac("sha256", secret)
          .update(rawBody)
          .digest();

        const received = Buffer.from(
          signature.slice(7),
          "hex"
        );

        valid = timingSafeEqual(received, expected);
      }

      const status = valid ? 200 : 401;

      receivedStatuses.push(status);

      if (valid) {
        const event = JSON.parse(rawBody.toString("utf8"));
        acceptedEventIds.push(event.eventId);
      }

      res.writeHead(status);
      res.end(valid ? "OK" : "Invalid signature");
    } catch {
      res.writeHead(500);
      res.end("Internal Server Error");
    }
  });

  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });

    const targetUrl =
      `http://127.0.0.1:${server.address().port}/webhook`;

    // Execute the Central Runner
    const result = await runScenarios(
      createConfig(targetUrl)
    );

    assert.equal(result.totalScenarios, 1);
    assert.equal(result.status, "passed");
    assert.equal(result.passed, true);

    const signatureResult = result.results[0];

    assert.equal(
      signatureResult.scenario,
      "signature-validation"
    );

    assert.equal(signatureResult.status, "passed");
    assert.equal(signatureResult.passed, true);

    // Valid, invalid and unsigned HTTP responses
    assert.deepEqual(
      receivedStatuses,
      [200, 401, 401]
    );

    assert.ok(
      signatureResult.assertions.every(
        (assertion) => assertion.passed
      )
    );

    // Only the valid webhook was accepted
    assert.equal(acceptedEventIds.length, 1);

    // All three requests use distinct event IDs
    const eventIds =
      signatureResult.evidence.requests.map(
        (request) => request.eventId
      );

    assert.equal(new Set(eventIds).size, 3);

    // Secret must never appear in the result
    assert.equal(
      JSON.stringify(result).includes(secret),
      false
    );
  } finally {
    if (server.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) =>
          error ? reject(error) : resolve()
        );
      });
    }

    if (previousSecret === undefined) {
      delete process.env[envName];
    } else {
      process.env[envName] = previousSecret;
    }
  }
});

test("runner reports ERROR when signing secret is missing", async (t) => {
  const previousSecret = process.env[envName];

  delete process.env[envName];

  // Ensure no HTTP request is attempted
  const fetchMock = t.mock.method(
    globalThis,
    "fetch",
    async () => {
      throw new Error("Unexpected HTTP request");
    }
  );

  try {
    const config = createConfig(
      "http://127.0.0.1:3000/webhook"
    );

    const result = await runScenarios(config);

    assert.equal(result.totalScenarios, 1);

    const signatureResult = result.results[0];

    assert.equal(
      signatureResult.scenario,
      "signature-validation"
    );

    assert.equal(signatureResult.status, "error");
    assert.equal(signatureResult.passed, false);

    assert.match(
      signatureResult.error.message,
      /Missing signing secret in environment variable/
    );

    assert.equal(result.status, "error");
    assert.equal(result.passed, false);

    // No webhook should have been sent
    assert.equal(fetchMock.mock.callCount(), 0);
  } finally {
    if (previousSecret === undefined) {
      delete process.env[envName];
    } else {
      process.env[envName] = previousSecret;
    }
  }
});


test("runner detects unauthorized writes from invalid signatures", async () => {
  const uri = "mongodb://127.0.0.1:27017";

  const database =
    `hookproof_signature_security_${randomUUID().replaceAll("-", "")}`;

  const secret = "local-security-integration-secret";
  const previousSecret = process.env[envName];

  process.env[envName] = secret;

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  const collection = client.db(database).collection("payments");

  let connected = false;
  const receivedStatuses = [];

  // Intentionally vulnerable local receiver
  const server = createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/webhook") {
      res.writeHead(404);
      res.end("Not Found");
      return;
    }

    try {
      const chunks = [];

      for await (const chunk of req) {
        chunks.push(chunk);
      }

      const rawBody = Buffer.concat(chunks);
      const event = JSON.parse(rawBody.toString("utf8"));

      const signature = req.headers["x-hookproof-signature"];

      const validFormat =
        typeof signature === "string" &&
        /^sha256=[a-f0-9]{64}$/.test(signature);

      let valid = false;

      if (validFormat) {
        const expected = createHmac("sha256", secret)
          .update(rawBody)
          .digest();

        const received = Buffer.from(
          signature.slice(7),
          "hex"
        );

        valid = timingSafeEqual(received, expected);
      }

      // INTENTIONAL SECURITY BUG:
      // Save payment even if the signature is wrong,
      // as long as a signature header is present.
      if (validFormat) {
        await collection.insertOne({
          eventId: event.eventId,
        });
      }

      // HTTP response still looks correct
      const status = valid ? 200 : 401;

      receivedStatuses.push(status);

      res.writeHead(status);
      res.end(valid ? "OK" : "Invalid signature");
    } catch {
      res.writeHead(500);
      res.end("Internal Server Error");
    }
  });

  try {
    await client.connect();
    connected = true;

    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });

    const targetUrl =
      `http://127.0.0.1:${server.address().port}/webhook`;

    // Reuse the existing configuration helper
    const config = createConfig(targetUrl);

    // Use a temporary database
    config.mongo.database = database;

    // Enable unauthorized database write detection
    config.scenarios.signatureValidation.verifyRejectedWrites = true;

    // Execute through CENTRAL RUNNER
    const result = await runScenarios(config);

    assert.equal(result.totalScenarios, 1);

    const signatureResult = result.results[0];

    assert.equal(
      signatureResult.scenario,
      "signature-validation"
    );

    // HTTP responses look correct
    assert.deepEqual(receivedStatuses, [200, 401, 401]);

    // All HTTP status assertions pass
    for (const name of [
      "validSignatureStatus",
      "invalidSignatureStatus",
      "missingSignatureStatus",
    ]) {
      const assertion = signatureResult.assertions.find(
        (item) => item.name === name
      );

      assert.equal(assertion.passed, true);
    }

    // Invalid signature caused an unauthorized payment
    const invalidAssertion = signatureResult.assertions.find(
      (item) =>
        item.name === "invalidSignatureMaxPaymentCount"
    );

    assert.ok(invalidAssertion);

    assert.equal(invalidAssertion.expected, 0);
    assert.equal(invalidAssertion.actual, 1);
    assert.equal(invalidAssertion.passed, false);

    // Missing signature caused no database write
    const unsignedAssertion = signatureResult.assertions.find(
      (item) =>
        item.name === "missingSignatureMaxPaymentCount"
    );

    assert.ok(unsignedAssertion);

    assert.equal(unsignedAssertion.actual, 0);
    assert.equal(unsignedAssertion.passed, true);

    // Central Runner must report FAILED
    assert.equal(signatureResult.status, "failed");
    assert.equal(signatureResult.passed, false);

    assert.equal(result.status, "failed");
    assert.equal(result.passed, false);

    // Independently verify the unauthorized record
    const invalidEventId = signatureResult.evidence.requests.find(
      (request) => request.case === "invalid-signature"
    ).eventId;

    const count = await collection.countDocuments({
      eventId: invalidEventId,
    });

    assert.equal(count, 1);

    // Secret must not appear in the result
    assert.equal(
      JSON.stringify(result).includes(secret),
      false
    );

  } finally {
    try {
      if (server.listening) {
        await new Promise((resolve, reject) => {
          server.close((error) =>
            error ? reject(error) : resolve()
          );
        });
      }
    } finally {
      try {
        if (connected) {
          await client.db(database).dropDatabase();
        }
      } finally {
        try {
          await client.close();
        } finally {
          if (previousSecret === undefined) {
            delete process.env[envName];
          } else {
            process.env[envName] = previousSecret;
          }
        }
      }
    }
  }
});
