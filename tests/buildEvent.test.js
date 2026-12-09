import test from "node:test";
import assert from "node:assert/strict";

import { buildEvent } from "../src/events/buildEvent.js";

test("buildEvent creates an event with required fields", () => {
  const event = buildEvent();

  assert.ok(event.eventId.startsWith("evt_"));
  assert.ok(event.paymentId.startsWith("pay_"));
  assert.ok(event.orderId.startsWith("order_"));

  assert.equal(event.type, "payment.success");
  assert.equal(event.amount, 1000);
});

test("buildEvent generates unique IDs for each event", () => {
  const firstEvent = buildEvent();
  const secondEvent = buildEvent();

  assert.notEqual(firstEvent.eventId, secondEvent.eventId);
  assert.notEqual(firstEvent.paymentId, secondEvent.paymentId);
  assert.notEqual(firstEvent.orderId, secondEvent.orderId);
});