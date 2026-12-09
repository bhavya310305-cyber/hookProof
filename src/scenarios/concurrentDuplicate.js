import { buildEvent } from "../events/buildEvent.js";
import { sendConcurrentWebhooks } from "../executor/sendConcurrentWebhooks.js";
import { countMatchingDocuments } from "../observers/mongoObserver.js";
import { assertEqual } from "../assertions/assertEqual.js";
import { summarizeConcurrentRuns } from "./summarizeConcurrentRuns.js";

export async function runConcurrentDuplicate({
  targetUrl = "http://127.0.0.1:3002/webhook",

  mongo = {
    uri: "mongodb://127.0.0.1:27017",
    database: "hookproof_race",
    collection: "payments",
  },

  deliveries = 3,
  repeats = 10,
  expectedCount = 1,
} = {}) {
  if (!Number.isInteger(repeats) || repeats < 1) {
    throw new Error("Repeats must be a positive integer");
  }

  if (!Number.isInteger(deliveries) || deliveries < 1) {
    throw new Error("Deliveries must be a positive integer");
  }

  const runs = [];

  for (let runNumber = 1; runNumber <= repeats; runNumber++) {
    // Every run uses a fresh event ID
    const event = buildEvent();

    // Send the same event concurrently
    const responses = await sendConcurrentWebhooks(
      targetUrl,
      event,
      deliveries
    );

    // Check database state for this event only
    const actualCount = await countMatchingDocuments({
      uri: mongo.uri,
      database: mongo.database,
      collection: mongo.collection,
      filter: { eventId: event.eventId },
    });

    const assertions = [
      assertEqual("paymentCount", expectedCount, actualCount),

      assertEqual(
        "successfulResponses",
        deliveries,
        responses.filter((response) => response.ok).length
      ),
    ];

    runs.push({
      runNumber,
      eventId: event.eventId,
      passed: assertions.every((assertion) => assertion.passed),
      assertions,
      responses,
    });
  }

  const summary = summarizeConcurrentRuns(runs);

  return {
    scenario: "concurrent-duplicate",
    passed: summary.failedRuns === 0,
    summary,
    runs,
    finishedAt: new Date().toISOString(),
  };
}