
import { classifyDeliveryResult } from "./classifyDeliveryResult.js";

export async function executeRetrySequence({
  event,
  deliver,
  maxAttempts = 2,
}) {
  if (
    !event ||
    typeof event !== "object" ||
    typeof event.eventId !== "string" ||
    !event.eventId.trim()
  ) {
    throw new Error("A valid event with eventId is required");
  }

  if (typeof deliver !== "function") {
    throw new Error("deliver must be a function");
  }

  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new Error("maxAttempts must be a positive integer");
  }

  const attempts = [];

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let result;

    try {
      // The SAME event is used for every attempt
      result = await deliver(event);

        } catch (error) {
        // A safety violation is NOT a network failure.
        // Stop immediately and preserve the original error.
        if (error?.code === "UNSAFE_WEBHOOK_URL") {
            throw error;
        }

        // Ordinary network failures remain retryable
        result = {
            status: null,
            ok: false,
            error:
            error instanceof Error
                ? error.message
                : String(error),
        };
    }


    const classification = classifyDeliveryResult(result);

    attempts.push({
      attempt,
      eventId: event.eventId,
      status: result.status,
      classification,
      ...(result.error ? { error: result.error } : {}),
    });

    // Stop when successful or permanently rejected
    if (classification !== "retryable-failure") {
      break;
    }
  }

  const finalClassification =
    attempts[attempts.length - 1].classification;

  const recovered =
    attempts.length > 1 &&
    attempts[0].classification === "retryable-failure" &&
    finalClassification === "success";

  return {
    eventId: event.eventId,
    recovered,
    finalClassification,
    totalAttempts: attempts.length,
    attempts,
  };
}
