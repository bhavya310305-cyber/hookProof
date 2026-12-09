
export function classifyDeliveryResult(result) {
  if (
    result === null ||
    typeof result !== "object" ||
    Array.isArray(result)
  ) {
    throw new Error("Delivery result must be an object");
  }

  const { status, ok } = result;

  // Network error: no HTTP response received
  if (status === null && ok === false) {
    return "retryable-failure";
  }

  if (
    !Number.isInteger(status) ||
    status < 100 ||
    status > 599
  ) {
    throw new Error("Invalid HTTP status in delivery result");
  }

  // Successful HTTP response
  if (status >= 200 && status < 300) {
    return "success";
  }

  // Temporary failures
  if (
    status === 408 ||
    status === 429 ||
    status >= 500
  ) {
    return "retryable-failure";
  }

  // Other responses do not trigger retries by default
  return "permanent-failure";
}
