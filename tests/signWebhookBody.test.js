
import test from "node:test";
import assert from "node:assert/strict";

import { signWebhookBody } from "../src/security/signWebhookBody.js";

test("generates a correct HMAC-SHA256 signature", () => {
  const body = "The quick brown fox jumps over the lazy dog";
  const secret = "key";

  // Independently known HMAC-SHA256 test vector
  const expected =
    "sha256=f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8";

  assert.equal(
    signWebhookBody(body, secret),
    expected
  );
});

test("same body and secret produce identical signatures", () => {
  const body = JSON.stringify({
    eventId: "evt_123",
    type: "payment.success",
  });

  const secret = "test-secret";

  const first = signWebhookBody(body, secret);
  const second = signWebhookBody(body, secret);

  assert.equal(first, second);
});

test("changing the webhook body changes the signature", () => {
  const secret = "test-secret";

  const original = JSON.stringify({
    eventId: "evt_123",
    amount: 1000,
  });

  const tampered = JSON.stringify({
    eventId: "evt_123",
    amount: 9000,
  });

  assert.notEqual(
    signWebhookBody(original, secret),
    signWebhookBody(tampered, secret)
  );
});

test("changing the secret changes the signature", () => {
  const body = '{"eventId":"evt_123"}';

  const first = signWebhookBody(body, "secret-one");
  const second = signWebhookBody(body, "secret-two");

  assert.notEqual(first, second);
});

test("supports exact webhook body bytes using Buffer", () => {
  const body = '{"message":"Payment received"}';
  const secret = "test-secret";

  const stringSignature = signWebhookBody(body, secret);

  const bufferSignature = signWebhookBody(
    Buffer.from(body, "utf8"),
    secret
  );

  assert.equal(bufferSignature, stringSignature);
});

test("rejects invalid bodies and signing secrets", () => {
  for (const body of [null, undefined, 123, {}]) {
    assert.throws(
      () => signWebhookBody(body, "valid-secret"),
      /Webhook body must be a string or Buffer/
    );
  }

  for (const secret of ["", "   ", null, undefined]) {
    assert.throws(
      () => signWebhookBody("valid-body", secret),
      /Webhook signing secret must be a non-empty string/
    );
  }
});
