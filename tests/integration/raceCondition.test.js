import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";

import { runDuplicateDelivery } from "../../src/scenarios/duplicateDelivery.js";
import { runConcurrentDuplicate } from "../../src/scenarios/concurrentDuplicate.js";

test("race-prone receiver passes sequential but fails concurrent delivery", async () => {
  const uri = "mongodb://127.0.0.1:27017";

  const database =
    `hookproof_race_test_${randomUUID().replaceAll("-", "")}`;

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  const collection = client.db(database).collection("payments");

  let connected = false;
  let listening = false;
  let raceMode = false;

  // Barrier: make all 3 requests finish their duplicate check
  // before allowing any of them to insert.
  let waitingRequests = 0;
  let releaseRequests;

  const barrier = new Promise((resolve) => {
    releaseRequests = resolve;
  });

  const server = createServer(async (req, res) => {
    try {
      let body = "";

      for await (const chunk of req) {
        body += chunk;
      }

      const event = JSON.parse(body);

      // Intentionally unsafe: check first, then insert.
      const existing = await collection.findOne({
        eventId: event.eventId,
      });

      if (!existing) {
        if (raceMode) {
          waitingRequests++;

          if (waitingRequests === 3) {
            releaseRequests();
          }

          await barrier;
        }

        await collection.insertOne({
          eventId: event.eventId,
        });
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

    await new Promise((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });

    listening = true;

    const port = server.address().port;
    const targetUrl = `http://127.0.0.1:${port}/webhook`;

    const mongo = {
      uri,
      database,
      collection: "payments",
    };

    // TEST 1: Sequential delivery should PASS
    const sequentialResult = await runDuplicateDelivery({
      targetUrl,
      mongo,
      deliveries: 3,
      expectedCount: 1,
    });

    assert.equal(sequentialResult.passed, true);

    // TEST 2: Concurrent delivery should expose the race
    raceMode = true;

    const concurrentResult = await runConcurrentDuplicate({
      targetUrl,
      mongo,
      deliveries: 3,
      repeats: 1,
      expectedCount: 1,
    });

    assert.equal(concurrentResult.passed, false);
    assert.equal(concurrentResult.summary.duplicateRuns, 1);

    const paymentAssertion =
      concurrentResult.runs[0].assertions.find(
        (assertion) => assertion.name === "paymentCount"
      );

    assert.equal(paymentAssertion.actual, 3);

    assert.ok(
      concurrentResult.runs[0].responses.every(
        (response) => response.ok
      )
    );
  } finally {
    try {
      if (listening) {
        await new Promise((resolve) => server.close(resolve));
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