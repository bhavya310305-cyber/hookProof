import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";

import { countMatchingDocuments } from "../src/observers/mongoObserver.js";

test("MongoDB observer counts only matching documents", async () => {
  const uri = "mongodb://127.0.0.1:27017";

  // Use a fresh database for this test
  const database = `hookproof_test_${randomUUID().replaceAll("-", "")}`;
  const collection = "payments";

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  try {
    await client.connect();

    const db = client.db(database);

    await db.collection(collection).insertMany([
      { eventId: "evt_123", amount: 1000 },
      { eventId: "evt_123", amount: 1000 },
      { eventId: "evt_456", amount: 2000 },
    ]);

    const count = await countMatchingDocuments({
      uri,
      database,
      collection,
      filter: { eventId: "evt_123" },
    });

    assert.equal(count, 2);
  } finally {
    if (client.topology?.isConnected()) {
      await client.db(database).dropDatabase();
    }

    await client.close();
  }
});