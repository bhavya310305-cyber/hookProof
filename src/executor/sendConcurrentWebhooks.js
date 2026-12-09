import { sendWebhook } from "./sendWebhook.js";

export async function sendConcurrentWebhooks(url, event, count = 3) {
  if (!Number.isInteger(count) || count < 1) {
    throw new Error("Delivery count must be a positive integer");
  }

  // Start all webhook requests without waiting individually
  const requests = Array.from({ length: count }, () =>
    sendWebhook(url, event)
  );

  // Wait for every request, even if some fail

  const results = await Promise.allSettled(requests);

  // Safety violations must stop the scenario.
  // Do not report them as ordinary delivery failures.
  const safetyFailure = results.find(
    (result) =>
      result.status === "rejected" &&
      result.reason?.code === "UNSAFE_WEBHOOK_URL"
  );

  if (safetyFailure) {
    throw safetyFailure.reason;
  }

  return results.map((result) => {

    if (result.status === "fulfilled") {
      return result.value;
    }


  return {
    status: null,
    ok: false,
    error: result.reason?.message ?? String(result.reason),

    ...(result.reason?.code === "UNSAFE_WEBHOOK_URL"
      ? { code: "UNSAFE_WEBHOOK_URL" }
      : {}),
  };

  });
}
