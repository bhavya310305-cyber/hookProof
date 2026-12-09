
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";

import { runDuplicateDelivery } from "../../src/scenarios/duplicateDelivery.js";

test("duplicate scenario detects delayed database writes", async () => {
  const uri = "mongodb://127.0.0.1:27017";

  const database =
    `hookproof_delayed_${randomUUID().replaceAll("-", "")}`;

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  const collection = client.db(database).collection("payments");

  let connected = false;
  let listening = false;
  let deliveryCount = 0;
  let delayedWrite = null;
  let writeError = null;

  const receivedEventIds = [];

  // Temporary receiver that writes to MongoDB later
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

      // Acknowledge the webhook immediately
      res.writeHead(200);
      res.end("OK");

      // Simulate background processing after all deliveries
      if (deliveryCount === 3) {
        delayedWrite = new Promise((resolve) => {
          setTimeout(async () => {
            try {
              await collection.updateOne(
                { eventId: event.eventId },
                {
                  $setOnInsert: {
                    eventId: event.eventId,
                  },
                },
                { upsert: true }
              );
            } catch (error) {
              writeError = error;
            } finally {
              resolve();
            }
          }, 150);
        });
      }
    } catch {
      if (!res.headersSent) {
        res.writeHead(500);
        res.end("Internal Server Error");
      }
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

    const targetUrl =
      `http://127.0.0.1:${server.address().port}/webhook`;

    // Run actual HookProof Duplicate Delivery scenario
    const result = await runDuplicateDelivery({
      targetUrl,
      mongo: {
        uri,
        database,
        collection: "payments",
      },
      deliveries: 3,
      expectedCount: 1,
    });

    if (delayedWrite) {
      await delayedWrite;
    }

    assert.equal(writeError, null);

    // All three webhook requests were received
    assert.equal(deliveryCount, 3);

    // All deliveries used the same event ID
    assert.equal(
      new Set(receivedEventIds).size,
      1
    );

    // The delayed payment should be detected
    const observation = result.evidence.paymentObservation;

    assert.equal(observation.finalCount, 1);
    assert.equal(observation.maxCount, 1);
    assert.ok(observation.samples.includes(1));

    // Both database assertions must pass
    const paymentAssertion = result.assertions.find(
      (item) => item.name === "paymentCount"
    );

    const maxAssertion = result.assertions.find(
      (item) => item.name === "maxPaymentCount"
    );

    assert.equal(paymentAssertion.passed, true);
    assert.equal(maxAssertion.passed, true);

    // Overall scenario must PASS
    assert.equal(result.passed, true);

    // Verify real MongoDB state
    const paymentCount = await collection.countDocuments({
      eventId: result.evidence.eventId,
    });

    assert.equal(paymentCount, 1);
  } finally {
    // Finish any pending background database write
    if (delayedWrite) {
      await delayedWrite;
    }

    if (listening) {
      await new Promise((resolve) => {
        server.close(resolve);
      });
    }

    if (connected) {
      await client.db(database).dropDatabase();
    }

    await client.close();
  }
});
