import { MongoClient } from "mongodb";
import { observeCountOverWindow } from "./observeCountOverWindow.js";

export async function countMatchingDocuments({
  uri,
  database,
  collection,
  filter,
}) {
  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  try {
    await client.connect();

    const db = client.db(database);

    const count = await db
      .collection(collection)
      .countDocuments(filter);

    return count;
  } finally {
    await client.close();
  }
}


export async function observeMatchingDocuments({
  uri,
  database,
  collection,
  filter,
  windowMs = 500,
  intervalMs = 100,
}) {
  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  try {
    // Open MongoDB connection only once
    await client.connect();

    const db = client.db(database);
    const payments = db.collection(collection);

    // Reuse the same MongoDB client for every sample
    return await observeCountOverWindow({
      readCount: () => payments.countDocuments(filter),
      windowMs,
      intervalMs,
    });
  } finally {
    // Always close, even if observation fails
    await client.close();
  }
}
