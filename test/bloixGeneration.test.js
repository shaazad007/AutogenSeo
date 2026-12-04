"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const { runBloixGeneration } = require("../scripts/bloix-generation");

const jobId = "33333333-3333-4333-8333-333333333333";
const product = {
  id: "22222222-2222-4222-8222-222222222222",
  title: "Sage Green Embroidered Suit",
  brand: "Example Studio",
  sourceUrl: "https://brand.example/products/sage-suit",
  sourceDescription: "Verified organza shirt and embroidered dupatta.",
  imageUrls: ["https://cdn.brand.example/sage-suit.jpg"],
  price: "120.00",
  currency: "USD",
};
const env = {
  BLOIX_JOB_ID: jobId,
  BLOIX_CONTRACT_VERSION: "1",
  BLOIX_API_BASE_URL: "https://bloix.example",
  BLOIX_OIDC_AUDIENCE: "bloix-api",
  BLOIX_GITHUB_CALLBACK_HMAC_SECRET: "t010-test-secret-value-at-least-thirty-two-bytes",
  ACTIONS_ID_TOKEN_REQUEST_URL: "https://token.actions.githubusercontent.com/id-token",
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: "runner-request-token",
  GITHUB_RUN_ID: "123456789",
  GITHUB_RUN_ATTEMPT: "1",
};

function fixtureFetch(payload = { jobId, product }, { callbackStatuses = [200] } = {}) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).startsWith("https://token.actions.githubusercontent.com/")) {
      return { ok: true, status: 200, json: async () => ({ value: "signed-oidc-token" }) };
    }
    if (String(url).endsWith(`/v1/integrations/github/jobs/${jobId}/payload`)) {
      assert.equal(options.headers.authorization, "Bearer signed-oidc-token");
      return { ok: true, status: 200, json: async () => payload };
    }
    const status = callbackStatuses.shift() ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => ({ accepted: status >= 200 && status < 300, jobId, status: JSON.parse(options.body).status }),
    };
  };
  return { calls, fetchImpl };
}

test("Bloix success reuses vision SEO output and posts signed schema payload", async () => {
  const { calls, fetchImpl } = fixtureFetch();
  const ack = await runBloixGeneration({
    env,
    fetchImpl,
    generate: async (input, imageUrls) => {
      assert.equal(input.id, product.id);
      assert.deepEqual(imageUrls, product.imageUrls);
      return {
        description_html: "<p>A sage green suit with verified embroidery.</p>",
        meta_description: "Sage Green Embroidered Suit with detailed embroidery. View product details and available options.",
      };
    },
    now: () => Date.parse("2026-12-05T12:00:00.000Z"),
    randomId: () => "44444444-4444-4444-8444-444444444444",
    delay: async () => {},
  });
  assert.equal(ack.accepted, true);
  assert.equal(calls.length, 3);
  const callbackRequest = calls[2].options;
  const body = JSON.parse(callbackRequest.body);
  assert.equal(body.status, "succeeded");
  assert.equal(body.result.seoTitle, product.title);
  assert.equal(body.result.slug, "sage-green-embroidered-suit");
  assert.equal(body.result.schemaJson.brand.name, product.brand);
  assert.equal(body.result.html.includes("<script"), false);
  const signature = crypto.createHmac("sha256", env.BLOIX_GITHUB_CALLBACK_HMAC_SECRET)
    .update(`${callbackRequest.headers["x-bloix-timestamp"]}.${callbackRequest.headers["x-bloix-delivery-id"]}.${callbackRequest.body}`)
    .digest("hex");
  assert.equal(callbackRequest.headers["x-bloix-signature"], `v1=${signature}`);
});

test("provider failure reports only the allow-listed sanitized callback error", async () => {
  const { calls, fetchImpl } = fixtureFetch();
  await assert.rejects(runBloixGeneration({
    env,
    fetchImpl,
    generate: async () => { throw new Error("provider key=do-not-leak raw prompt"); },
    now: () => Date.parse("2026-12-05T12:00:00.000Z"),
    randomId: () => "44444444-4444-4444-8444-444444444444",
    delay: async () => {},
  }), /sanitized failure callback/);
  const callback = JSON.parse(calls[2].options.body);
  assert.equal(callback.status, "failed");
  assert.deepEqual(callback.error, { code: "generation_failed", message: "Generation did not complete." });
  assert.equal(calls[2].options.body.includes("do-not-leak"), false);
  assert.equal(calls[2].options.body.includes("raw prompt"), false);
});

test("payloads for a different generation job are rejected before AI calls", async () => {
  const otherJobId = "55555555-5555-4555-8555-555555555555";
  const { calls, fetchImpl } = fixtureFetch({ jobId: otherJobId, product });
  let generationCalls = 0;
  await assert.rejects(runBloixGeneration({
    env,
    fetchImpl,
    generate: async () => { generationCalls += 1; return {}; },
    now: () => Date.parse("2026-12-05T12:00:00.000Z"),
    randomId: () => "44444444-4444-4444-8444-444444444444",
    delay: async () => {},
  }), /sanitized failure callback/);
  assert.equal(generationCalls, 0);
  const callback = JSON.parse(calls[2].options.body);
  assert.equal(callback.jobId, jobId);
  assert.equal(callback.status, "failed");
});

test("callback retries are bounded and reuse one signed delivery", async () => {
  const { calls, fetchImpl } = fixtureFetch(undefined, { callbackStatuses: [503, 200] });
  await runBloixGeneration({
    env,
    fetchImpl,
    generate: async () => ({ description_html: "<p>Details</p>", meta_description: "Product details and available options." }),
    now: () => Date.parse("2026-12-05T12:00:00.000Z"),
    randomId: () => "44444444-4444-4444-8444-444444444444",
    delay: async () => {},
  });
  assert.equal(calls.length, 4);
  assert.equal(calls[2].options.body, calls[3].options.body);
  assert.equal(calls[2].options.headers["x-bloix-delivery-id"], calls[3].options.headers["x-bloix-delivery-id"]);
});

test("Bloix API configuration rejects non-origin path suffixes", async () => {
  await assert.rejects(runBloixGeneration({
    env: { ...env, BLOIX_API_BASE_URL: "https://bloix.example/api" },
    fetchImpl: async () => assert.fail("network must not be called for an invalid API origin"),
    generate: async () => assert.fail("AI must not run for an invalid API origin"),
  }), /without a path suffix/);
});
