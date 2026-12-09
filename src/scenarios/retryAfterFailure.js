
import { buildEvent } from "../events/buildEvent.js";
import { executeRetrySequence } from "../executor/executeRetrySequence.js";
import { countMatchingDocuments } from "../observers/mongoObserver.js";

function createAssertion(name, expected, actual) {
  return {
    name,
    expected,
    actual,
    passed: expected === actual,
  };
}

export async function runRetryAfterFailure({
  targetUrl,
  mongo,
  deliver,
  maxAttempts = 2,
  expectedCount = 1,
}) {
  if (typeof deliver !== "function") {
    throw new Error("deliver must be a function");
  }

  // Fresh event for this scenario
  const event = buildEvent();

  // Retry the SAME event until success, permanent
  // failure, or maximum attempts reached
  const retryResult = await executeRetrySequence({
    event,
    maxAttempts,
    deliver: (currentEvent) =>
      deliver(currentEvent, targetUrl),
  });

  // Observe the application's MongoDB state
  const paymentCount = await countMatchingDocuments({
    uri: mongo.uri,
    database: mongo.database,
    collection: mongo.collection,
    filter: {
      eventId: event.eventId,
    },
  });

  const assertions = [
    createAssertion(
      "firstAttemptRetryable",
      "retryable-failure",
      retryResult.attempts[0].classification
    ),

    createAssertion(
      "recovered",
      true,
      retryResult.recovered
    ),

    createAssertion(
      "paymentCount",
      expectedCount,
      paymentCount
    ),
  ];

  return {
    scenario: "retry-after-failure",

    passed: assertions.every(
      (assertion) => assertion.passed
    ),

    assertions,

    evidence: {
      targetUrl,
      eventId: event.eventId,
      totalAttempts: retryResult.totalAttempts,
      attempts: retryResult.attempts,
      finalClassification:
        retryResult.finalClassification,
    },

    finishedAt: new Date().toISOString(),
  };
}
