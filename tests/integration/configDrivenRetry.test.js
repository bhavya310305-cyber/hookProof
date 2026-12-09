
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";

import { runScenarios } from "../../src/runner/runScenarios.js";

test("runner executes retry scenario from configuration", async () => {
  const uri = "mongodb://127.0.0.1:27017";

  const database =
    `hookproof_config_retry_${randomUUID().replaceAll("-", "")}`;

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  const collection = client.db(database).collection("payments");

  let connected = false;
  let listening = false;
  let deliveryCount = 0;

  const receivedEventIds = [];

  // Temporary receiver: first 503, then 200
  const server = createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/webhook") {
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    try {
      let body = "";

      for await (const chunk of req) {
        body += chunk;
      }

      const event = JSON.parse(body);

      deliveryCount++;
      receivedEventIds.push(event.eventId);

      // Store payment exactly once
      try {
        await collection.insertOne({
          eventId: event.eventId,
        });
      } catch (error) {
        if (error.code !== 11000) {
          throw error;
        }
      }

      // Simulate temporary failure after processing
      if (deliveryCount === 1) {
        res.writeHead(503);
        res.end("Temporary failure");
        return;
      }

      res.writeHead(200);
      res.end("OK");
    } catch {
      res.writeHead(500);
      res.end("Internal Server Error");
    }
  });

  try {
    await client.connect();
    connected = true;

    await collection.createIndex(
      { eventId: 1 },
      { unique: true }
    );

    await new Promise((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });

    listening = true;

    const port = server.address().port;

    // Configuration for Central Scenario Runner
    const config = {
      targetUrl: `http://127.0.0.1:${port}/webhook`,

      mongo: {
        uri,
        database,
        collection: "payments",
      },

      scenarios: {
        duplicateDelivery: {
          enabled: false,
          deliveries: 3,
          expectedCount: 1,
        },

        concurrentDuplicate: {
          enabled: false,
          deliveries: 3,
          repeats: 2,
          expectedCount: 1,
        },

        retryAfterFailure: {
          enabled: true,
          maxAttempts: 2,
          expectedCount: 1,
        },
      },

      capture: {
        enabled: false,
      },
    };

    const result = await runScenarios(config);

    // Only retry scenario should execute
    assert.equal(result.totalScenarios, 1);
    assert.equal(result.results.length, 1);

    const retry = result.results[0];

    assert.equal(retry.scenario, "retry-after-failure");
    assert.equal(retry.status, "passed");
    assert.equal(retry.passed, true);

    // Verify retry attempts
    assert.equal(deliveryCount, 2);
    assert.equal(retry.evidence.totalAttempts, 2);

    assert.deepEqual(
      retry.evidence.attempts.map((attempt) => attempt.status),
      [503, 200]
    );

    // Both attempts must use the same event ID
    assert.equal(receivedEventIds.length, 2);
    assert.equal(receivedEventIds[0], receivedEventIds[1]);

    assert.equal(
      receivedEventIds[0],
      retry.evidence.eventId
    );

    // Verify all scenario assertions
    assert.ok(
      retry.assertions.every((assertion) => assertion.passed)
    );

    // Verify exactly one payment was stored
    const paymentCount = await collection.countDocuments({
      eventId: retry.evidence.eventId,
    });

    assert.equal(paymentCount, 1);

    // Verify overall runner result
    assert.equal(result.status, "passed");
    assert.equal(result.passed, true);

  } finally {
    try {
      if (listening) {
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
        await client.close();
      }
    }
  }
});
