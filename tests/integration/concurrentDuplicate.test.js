import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";

import { runConcurrentDuplicate } from "../../src/scenarios/concurrentDuplicate.js";

test("concurrent scenario detects duplicate database records", async () => {
  const uri = "mongodb://127.0.0.1:27017";
  const database = `hookproof_integration_${randomUUID().replaceAll("-", "")}`;

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  let connected = false;
  let listening = false;

  // Temporary receiver that intentionally creates duplicate records
  const server = createServer(async (req, res) => {
    try {
      let body = "";

      for await (const chunk of req) {
        body += chunk;
      }

      const event = JSON.parse(body);

      await client.db(database).collection("payments").insertOne({
        eventId: event.eventId,
      });

      res.writeHead(200);
      res.end("OK");
    } catch (error) {
      res.writeHead(500);
      res.end("Error");
    }
  });

  try {
    await client.connect();
    connected = true;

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

    // The receiver is intentionally buggy
    assert.equal(result.passed, false);

    assert.deepEqual(result.summary, {
      totalRuns: 2,
      passedRuns: 0,
      failedRuns: 2,
      duplicateRuns: 2,
      failureRatePercent: 100,
    });

    for (const run of result.runs) {
      const paymentAssertion = run.assertions.find(
        (assertion) => assertion.name === "paymentCount"
      );

      assert.equal(paymentAssertion.actual, 3);
      assert.equal(run.passed, false);
    }
  } finally {
    if (listening) {
      await new Promise((resolve) => server.close(resolve));
    }

    try {
      if (connected) {
        await client.db(database).dropDatabase();
      }
    } finally {
      await client.close();
    }
  }
});