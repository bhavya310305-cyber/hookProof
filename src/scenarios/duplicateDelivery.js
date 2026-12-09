
import { buildEvent } from "../events/buildEvent.js";
import { sendWebhook } from "../executor/sendWebhook.js";
import { observeMatchingDocuments } from "../observers/mongoObserver.js";
import { countCapturedActions } from "../observers/captureObserver.js";
import { assertEqual } from "../assertions/assertEqual.js";

export async function runDuplicateDelivery({
  targetUrl = "http://127.0.0.1:3000/webhook",

  mongo = {
    uri: "mongodb://127.0.0.1:27017",
    database: "hookproof_learning",
    collection: "payments",
  },

  deliveries = 3,
  expectedCount = 1,

  // Optional side-effect observation
  capture = null,

  // Optional database observation settings
  observation = null,

} = {}) {
  if (!Number.isInteger(deliveries) || deliveries < 1) {
    throw new Error("Deliveries must be a positive integer");
  }

  const event = buildEvent();
  const responses = [];

  // Deliver the same webhook sequentially
  for (let i = 0; i < deliveries; i++) {
    const response = await sendWebhook(targetUrl, event);
    responses.push(response);
  }

  // Observe MongoDB state

  // Observe database changes over a 500ms window

  const paymentObservation = await observeMatchingDocuments({
    uri: mongo.uri,
    database: mongo.database,
    collection: mongo.collection,
    filter: { eventId: event.eventId },

    // Use configured timing, or existing defaults
    windowMs: observation?.windowMs ?? 500,
    intervalMs: observation?.intervalMs ?? 100,
  });



  const assertions = [

    assertEqual(
      "paymentCount",
      expectedCount,
      paymentObservation.finalCount
    ),

    assertEqual(
      "maxPaymentCount",
      expectedCount,
      paymentObservation.maxCount
    ),


    assertEqual(
      "successfulResponses",
      deliveries,
      responses.filter((response) => response.ok).length
    ),
  ];

  // Observe side effects only when capture is configured
  if (capture) {
    const kind = capture.kind ?? "email";

    const capturedCount = await countCapturedActions({
      captureBaseUrl: capture.baseUrl,
      eventId: event.eventId,
      kind,
    });

    assertions.push(
      assertEqual(
        `${kind}Captures`,
        capture.expectedCount ?? 1,
        capturedCount
      )
    );
  }

  return {
    scenario: "duplicate-delivery",
    passed: assertions.every((assertion) => assertion.passed),
    assertions,

    evidence: {
      targetUrl,
      eventId: event.eventId,
      deliveries,
      httpStatuses: responses.map(
        (response) => response.status
      ),
      paymentObservation,
    },

    finishedAt: new Date().toISOString(),
  };
}
