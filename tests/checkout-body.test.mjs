import assert from "node:assert/strict";
import test from "node:test";
import { readCheckoutBody } from "../supabase/functions/_shared/checkout-body.mjs";

const url = "https://example.test/create-checkout-session";
const request = (body, headers) => new Request(url, { method: "POST", body, headers });

test("accepts a realistic 30-line cart, including UTF-8 text", async () => {
  const body = {
    email: "josé@example.test",
    items: Array.from({ length: 30 }, () => ({ id: crypto.randomUUID(), quantity: 20 })),
    idempotency_key: crypto.randomUUID(),
  };
  assert.deepEqual(await readCheckoutBody(request(JSON.stringify(body))), { body });
});

test("rejects malformed JSON and invalid UTF-8", async () => {
  assert.equal((await readCheckoutBody(request("{"))).status, 400);
  assert.equal((await readCheckoutBody(request(Uint8Array.of(34, 255, 34)))).status, 400);
});

test("rejects a declared oversized payload", async () => {
  assert.equal((await readCheckoutBody(request("{}", { "content-length": "16385" }))).status, 413);
});

test("rejects oversized bodies even when length is omitted or understated", async () => {
  const body = JSON.stringify("é".repeat(9000));
  assert.equal((await readCheckoutBody(request(body))).status, 413);
  assert.equal((await readCheckoutBody(request(body, { "content-length": "2" }))).status, 413);
});
