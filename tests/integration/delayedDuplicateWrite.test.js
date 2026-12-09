
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";

import { runDuplicateDelivery } from "../../src/scenarios/duplicateDelivery.js";

test("duplicate scenario detects delayed duplicate database writes", async () => {
  const uri = "mongodb://127.0.0.1:27017";

  const database =
    `hookproof_delayed_duplicate_${randomUUID().replaceAll("-", "")}`;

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

  // Temporary receiver with an intentional background bug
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

      // Respond successfully before background processing
      res.writeHead(200);
      res.end("OK");

      // Simulate buggy background processing
      if (deliveryCount === 3 && !delayedWrite) {
        delayedWrite = new Promise((resolve) => {
          setTimeout(async () => {
            try {
              // BUG: Two records for the SAME eventId
              await collection.insertMany([
                {
                  eventId: event.eventId,
                  paymentId: randomUUID(),
                },
                {
                  eventId: event.eventId,
                  paymentId: randomUUID(),
                },
              ]);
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

    // Intentionally NO unique index on eventId,
    // so the buggy receiver can create duplicates.

    await new Promise((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });

    listening = true;

    const targetUrl =
      `http://127.0.0.1:${server.address().port}/webhook`;

    const result = await runDuplicateDelivery({
      targetUrl,
      mongo: {
        uri,
        database,
        collection: "payments",
      },
      deliveries: 3,
      expectedCount: 1,
      observation: {
        windowMs: 2000,
        intervalMs: 100,
      },
    });

    if (delayedWrite) {
      await delayedWrite;
    }

    assert.equal(writeError, null);

    // All webhook deliveries succeeded
    assert.equal(deliveryCount, 3);
    assert.equal(new Set(receivedEventIds).size, 1);

    assert.deepEqual(
      result.evidence.httpStatuses,
      [200, 200, 200]
    );

    // Observation window should detect both records
    const observation = result.evidence.paymentObservation;

    assert.equal(observation.finalCount, 2);
    assert.equal(observation.maxCount, 2);
    assert.ok(observation.samples.includes(2));

    // Payment count assertion must FAIL
    const paymentAssertion = result.assertions.find(
      (item) => item.name === "paymentCount"
    );

    assert.equal(paymentAssertion.expected, 1);
    assert.equal(paymentAssertion.actual, 2);
    assert.equal(paymentAssertion.passed, false);

    // Maximum count assertion must also FAIL
    const maxAssertion = result.assertions.find(
      (item) => item.name === "maxPaymentCount"
    );

    assert.equal(maxAssertion.expected, 1);
    assert.equal(maxAssertion.actual, 2);
    assert.equal(maxAssertion.passed, false);

    // HTTP success assertion must PASS
    const responseAssertion = result.assertions.find(
      (item) => item.name === "successfulResponses"
    );

    assert.equal(responseAssertion.passed, true);

    // Overall scenario must FAIL because of duplicates
    assert.equal(result.passed, false);

    // Confirm real MongoDB state
    const paymentCount = await collection.countDocuments({
      eventId: result.evidence.eventId,
    });

    assert.equal(paymentCount, 2);
  } finally {
    if (delayedWrite) {
      await delayedWrite;
    }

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
