
import { createHmac } from "node:crypto";

export function signWebhookBody(body, secret) {
  if (
    typeof body !== "string" &&
    !Buffer.isBuffer(body)
  ) {
    throw new Error(
      "Webhook body must be a string or Buffer"
    );
  }

  if (
    typeof secret !== "string" ||
    !secret.trim()
  ) {
    throw new Error(
      "Webhook signing secret must be a non-empty string"
    );
  }

  const signature = createHmac("sha256", secret)
    .update(body)
    .digest("hex");

  return `sha256=${signature}`;
}
