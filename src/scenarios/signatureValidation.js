
import { buildEvent } from "../events/buildEvent.js";
import { sendWebhook } from "../executor/sendWebhook.js";
import { assertEqual } from "../assertions/assertEqual.js";
import { observeMatchingDocuments } from "../observers/mongoObserver.js";

export async function runSignatureValidation({
  targetUrl,
  signingSecret,
  expectedValidStatus = 200,
  expectedInvalidStatus = 401,
  expectedUnsignedStatus = 401,
  mongo = null,
observation = null,
}) {
  if (
    typeof signingSecret !== "string" ||
    !signingSecret.trim()
  ) {
    throw new Error(
      "A non-empty signing secret is required"
    );
  }

  // Use different events to avoid interference
  // from the receiver's duplicate-event handling
  const validEvent = buildEvent();
  const invalidEvent = buildEvent();
  const unsignedEvent = buildEvent();

  // Case 1: Correct signature
  const validResponse = await sendWebhook(
    targetUrl,
    validEvent,
    {
      signingSecret,
    }
  );

  // Case 2: Signature generated using a wrong secret
  const invalidResponse = await sendWebhook(
    targetUrl,
    invalidEvent,
    {
      signingSecret: `${signingSecret}_invalid`,
    }
  );

  // Case 3: No signature header
  const unsignedResponse = await sendWebhook(
    targetUrl,
    unsignedEvent
  );

  // Compare actual HTTP responses with expectations
  const assertions = [
    assertEqual(
      "validSignatureStatus",
      expectedValidStatus,
      validResponse.status
    ),

    assertEqual(
      "invalidSignatureStatus",
      expectedInvalidStatus,
      invalidResponse.status
    ),

    assertEqual(
      "missingSignatureStatus",
      expectedUnsignedStatus,
      unsignedResponse.status
    ),
  ];


  // Optional: verify rejected webhooks caused no DB writes
  let rejectedEventObservations = null;

  if (mongo) {
    const observeEvent = (eventId) =>
      observeMatchingDocuments({
        uri: mongo.uri,
        database: mongo.database,
        collection: mongo.collection,
        filter: { eventId },

        windowMs: observation?.windowMs ?? 500,
        intervalMs: observation?.intervalMs ?? 100,
      });

    // Observe both rejected events independently
    const [invalid, unsigned] = await Promise.all([
      observeEvent(invalidEvent.eventId),
      observeEvent(unsignedEvent.eventId),
    ]);

    rejectedEventObservations = {
      invalid,
      unsigned,
    };

    // Even one unauthorized write is a security failure
    assertions.push(
      assertEqual(
        "invalidSignatureMaxPaymentCount",
        0,
        invalid.maxCount
      ),

      assertEqual(
        "missingSignatureMaxPaymentCount",
        0,
        unsigned.maxCount
      )
    );
  }

  return {
    scenario: "signature-validation",

    passed: assertions.every(
      (assertion) => assertion.passed
    ),

    assertions,

    evidence: {
      targetUrl,

      requests: [
        {
          case: "valid-signature",
          eventId: validEvent.eventId,
          status: validResponse.status,
        },
        {
          case: "invalid-signature",
          eventId: invalidEvent.eventId,
          status: invalidResponse.status,
        },
        {
          case: "missing-signature",
          eventId: unsignedEvent.eventId,
          status: unsignedResponse.status,
        },
      ],
      ...(rejectedEventObservations
        ? { rejectedEventObservations }
        : {}),
    },

    finishedAt: new Date().toISOString(),
  };
}
