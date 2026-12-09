
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { MongoClient } from "mongodb";

import { observeMatchingDocuments } from "../../src/observers/mongoObserver.js";

test("MongoDB observer detects a delayed insert", async () => {
  const uri = "mongodb://127.0.0.1:27017";

  const database =
    `hookproof_observation_test_${randomUUID().replaceAll("-", "")}`;

  const eventId = `evt_${randomUUID()}`;

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  let connected = false;
  let pendingWrite;

  try {
    await client.connect();
    connected = true;

    const collection = client
      .db(database)
      .collection("payments");

    // Initially no records exist for this event
    assert.equal(
      await collection.countDocuments({ eventId }),
      0
    );

    // Simulate a background database write
    pendingWrite = delay(250).then(() =>
      collection.insertOne({ eventId })
    );

    // Observe database changes during a 900ms window
    const result = await observeMatchingDocuments({
      uri,
      database,
      collection: "payments",
      filter: { eventId },
      windowMs: 900,
      intervalMs: 50,
    });

    await pendingWrite;

    // Delayed insert should become visible
    assert.equal(result.finalCount, 1);
    assert.equal(result.maxCount, 1);

    assert.ok(result.samples.includes(1));

    // No unexpected duplicates
    assert.ok(
      result.samples.every(
        (count) => count === 0 || count === 1
      )
    );

    // Confirm actual MongoDB state
    assert.equal(
      await collection.countDocuments({ eventId }),
      1
    );

  } finally {
    // Ensure background write finishes before cleanup
    if (pendingWrite) {
      await pendingWrite.catch(() => {});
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
