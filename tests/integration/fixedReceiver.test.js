import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";

import { runConcurrentDuplicate } from "../../src/scenarios/concurrentDuplicate.js";

test("concurrent scenario passes for a duplicate-safe receiver", async () => {
  const uri = "mongodb://127.0.0.1:27017";

  const database =
    `hookproof_fixed_test_${randomUUID().replaceAll("-", "")}`;

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  let connected = false;
  let listening = false;

  const collection = client.db(database).collection("payments");

  // Temporary receiver with duplicate protection
  const server = createServer(async (req, res) => {
    try {
      let body = "";

      for await (const chunk of req) {
        body += chunk;
      }

      const event = JSON.parse(body);

      try {
        await collection.insertOne({
          eventId: event.eventId,
        });
      } catch (error) {
        // Duplicate event: safely acknowledge it
        if (error.code !== 11000) {
          throw error;
        }
      }

      res.writeHead(200);
      res.end("OK");
    } catch (error) {
      res.writeHead(500);
      res.end("Internal Server Error");
    }
  });

  try {
    await client.connect();
    connected = true;

    // Enforce uniqueness at database level
    await collection.createIndex(
      { eventId: 1 },
      { unique: true }
    );

    await new Promise((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });

    listening = true;

    const port = server.address().port;

    // Execute the actual HookProof scenario
    const result = await runConcurrentDuplicate({
      targetUrl: `http://127.0.0.1:${port}/webhook`,

      mongo: {
        uri,
        database,
        collection: "payments",
      },

      deliveries: 3,
      repeats: 2,
      expectedCount: 1,
    });

    // Correct receiver should PASS
    assert.equal(result.passed, true);

    assert.deepEqual(result.summary, {
      totalRuns: 2,
      passedRuns: 2,
      failedRuns: 0,
      duplicateRuns: 0,
      failureRatePercent: 0,
    });

    for (const run of result.runs) {
      const paymentAssertion = run.assertions.find(
        (assertion) => assertion.name === "paymentCount"
      );

      assert.equal(paymentAssertion.actual, 1);
      assert.equal(run.passed, true);

      assert.ok(
        run.responses.every((response) => response.ok)
      );
    }
  } finally {
    try {
      if (listening) {
        await new Promise((resolve) => {
          server.close(resolve);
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