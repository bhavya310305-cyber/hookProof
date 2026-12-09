
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";

import { runRetryAfterFailure } from "../../src/scenarios/retryAfterFailure.js";

test("retry scenario recovers after HTTP 503 without duplicate payment", async () => {
  const uri = "mongodb://127.0.0.1:27017";

  const database =
    `hookproof_retry_test_${randomUUID().replaceAll("-", "")}`;

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  const collection = client.db(database).collection("payments");

  let connected = false;
  let listening = false;
  let deliveryCount = 0;

  const receivedEventIds = [];

  // Temporary webhook receiver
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

      // Save payment, but prevent duplicate inserts
      try {
        await collection.insertOne({
          eventId: event.eventId,
        });
      } catch (error) {
        if (error.code !== 11000) {
          throw error;
        }
      }

      // First attempt: payment saved, but HTTP 503 returned
      if (deliveryCount === 1) {
        res.writeHead(503);
        res.end("Temporary failure");
        return;
      }

      // Second attempt: duplicate safely handled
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

    // Unique index provides database-level protection
    await collection.createIndex(
      { eventId: 1 },
      { unique: true }
    );

    await new Promise((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });

    listening = true;

    const port = server.address().port;
    const targetUrl = `http://127.0.0.1:${port}/webhook`;

    // Real HTTP delivery callback
    const deliver = async (event, url) => {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(event),
        signal: AbortSignal.timeout(5000),
      });

      return {
        status: response.status,
        ok: response.ok,
      };
    };

    // Run the HookProof retry scenario
    const result = await runRetryAfterFailure({
      targetUrl,
      mongo: {
        uri,
        database,
        collection: "payments",
      },
      deliver,
      maxAttempts: 2,
      expectedCount: 1,
    });

    // Scenario should pass
    assert.equal(result.scenario, "retry-after-failure");
    assert.equal(result.passed, true);

    // Receiver should have received exactly two attempts
    assert.equal(deliveryCount, 2);

    // Both attempts must use the SAME eventId
    assert.equal(receivedEventIds.length, 2);
    assert.equal(receivedEventIds[0], receivedEventIds[1]);
    assert.equal(receivedEventIds[0], result.evidence.eventId);

    // Check the HTTP responses
    assert.equal(result.evidence.attempts[0].status, 503);
    assert.equal(result.evidence.attempts[1].status, 200);

    // Check recovery
    assert.equal(result.evidence.totalAttempts, 2);
    assert.equal(result.evidence.finalClassification, "success");

    // Every assertion must pass
    assert.ok(
      result.assertions.every((assertion) => assertion.passed)
    );

    // Database should contain exactly ONE payment
    const paymentCount = await collection.countDocuments({
      eventId: result.evidence.eventId,
    });

    assert.equal(paymentCount, 1);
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
