import { randomUUID } from "node:crypto";

export function buildEvent() {
  const id = randomUUID();

  return {
    eventId: `evt_${id}`,
    paymentId: `pay_${id}`,
    orderId: `order_${id}`,
    type: "payment.success",
    amount: 1000,
  };
}

