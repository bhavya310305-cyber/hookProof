import { MongoClient } from "mongodb";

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