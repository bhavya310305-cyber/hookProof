
import { setTimeout as delay } from "node:timers/promises";

export async function observeCountOverWindow({
  readCount,
  windowMs = 500,
  intervalMs = 100,
}) {
  if (typeof readCount !== "function") {
    throw new Error("readCount must be a function");
  }

  if (!Number.isInteger(windowMs) || windowMs < 0) {
    throw new Error("windowMs must be a non-negative integer");
  }

  if (!Number.isInteger(intervalMs) || intervalMs < 1) {
    throw new Error("intervalMs must be a positive integer");
  }

  const samples = [];
  const deadline = Date.now() + windowMs;

  while (true) {
    const count = await readCount();

    if (!Number.isInteger(count) || count < 0) {
      throw new Error(
        "Observed count must be a non-negative integer"
      );
    }

    samples.push(count);

    const remaining = deadline - Date.now();

    if (remaining <= 0) {
      break;
    }

    await delay(Math.min(intervalMs, remaining));
  }

  return {
    finalCount: samples.at(-1),
    maxCount: Math.max(...samples),
    samples,
  };
}
