"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { generateProductContent } = require("../lib/generate");
const { generateWithGroq } = require("../lib/groq");
const { generateWithCloudflare } = require("../lib/cloudflare");
const { runProviderFallback } = require("../lib/providerFallback");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_HTML_BYTES = 500000;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30000;
const CALLBACK_ATTEMPTS = 2;

function requireHttpsBaseUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("Bloix API URL is not configured."); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("Bloix API URL must be a public HTTPS origin without a path suffix.");
  }
  return url.toString().replace(/\/$/u, "");
}

function validateProductPayload(payload, expectedJobId) {
  const product = payload?.product;
  if (!payload || !UUID.test(payload.jobId || "") || (expectedJobId && payload.jobId !== expectedJobId) || !product || !UUID.test(product.id || "") ||
      typeof product.title !== "string" || !product.title.trim() || product.title.length > 500 ||
      typeof product.brand !== "string" || !product.brand.trim() || product.brand.length > 200 ||
      typeof product.sourceDescription !== "string" || product.sourceDescription.length > 100000 ||
      !Array.isArray(product.imageUrls) || product.imageUrls.length < 1 || product.imageUrls.length > 4) {
    throw new Error("Bloix product payload is invalid.");
  }
  for (const value of [product.sourceUrl, ...product.imageUrls]) {
    let url;
    try { url = new URL(value); } catch { throw new Error("Bloix product media URL is invalid."); }
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("Bloix product media URL is invalid.");
  }
  return product;
}

function buildSeoResult(product, generated) {
  const seoTitle = String(product.title).replace(/\s+/gu, " ").trim().slice(0, 200);
  const slug = seoTitle.normalize("NFKD").replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "").slice(0, 200).replace(/-+$/u, "");
  const metaDescription = typeof generated.meta_description === "string"
    ? generated.meta_description.trim().slice(0, 500) : "";
  const html = typeof generated.description_html === "string" ? generated.description_html.trim() : "";
  if (!seoTitle || !slug || !metaDescription || !html || Buffer.byteLength(html, "utf8") > MAX_HTML_BYTES) {
    throw new Error("SEO generation returned incomplete content.");
  }

  const schemaJson = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.title,
    brand: { "@type": "Brand", name: product.brand },
    url: product.sourceUrl,
    image: product.imageUrls,
    description: metaDescription,
  };
  if (product.price !== null && product.price !== undefined && product.currency) {
    const price = Number(product.price);
    if (Number.isFinite(price) && price >= 0 && /^[A-Z]{3}$/u.test(product.currency)) {
      schemaJson.offers = { "@type": "Offer", price: String(product.price), priceCurrency: product.currency };
    }
  }
  return { seoTitle, slug, metaDescription, html, schemaJson };
}

function loadJson(filename, fallback) {
  const file = path.resolve(__dirname, "..", filename);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : fallback;
}

async function generateWithExistingProviders(productData, imageUrls, env = process.env) {
  const config = loadJson("config.json", {});
  const product = {
    id: productData.id,
    handle: productData.id,
    title: productData.title,
    vendor: productData.brand,
    brandCollectionTitle: "",
    originalDescriptionHtml: productData.sourceDescription,
    descriptionHtml: productData.sourceDescription,
    tags: [],
    options: [],
  };
  const providers = [
    {
      name: "Gemini",
      configured: Boolean(env.GEMINI_API_KEY),
      generate: () => generateProductContent({
        apiKey: env.GEMINI_API_KEY,
        visionModel: config.gemini_model_vision,
        textModel: config.gemini_model_text,
        product,
        imageUrls,
        promptConfig: config,
        designers: loadJson("designers.json", []),
        models: loadJson("models.json", []),
        includeDesignProfile: true,
      }),
    },
    {
      name: "Groq",
      configured: Boolean(env.GROQ_API_KEY),
      generate: () => generateWithGroq({
        apiKey: env.GROQ_API_KEY,
        model: config.groq_model,
        product,
        imageUrls,
        promptConfig: config,
        designers: loadJson("designers.json", []),
        models: loadJson("models.json", []),
        includeDesignProfile: true,
      }),
    },
    {
      name: "Cloudflare Workers AI",
      configured: Boolean(env.CLOUDFLARE_API_TOKEN && env.CLOUDFLARE_ACCOUNT_ID),
      generate: () => generateWithCloudflare({
        apiToken: env.CLOUDFLARE_API_TOKEN,
        accountId: env.CLOUDFLARE_ACCOUNT_ID,
        model: config.cloudflare_model,
        product,
        imageUrls,
        promptConfig: config,
        designers: loadJson("designers.json", []),
        models: loadJson("models.json", []),
        includeDesignProfile: true,
      }),
    },
  ];

  const unavailableProviders = new Map();
  const originalFetch = global.fetch;
  const originalLog = console.log;
  global.fetch = async (input, init = {}) => {
    const requestUrl = new URL(typeof input === "string" ? input : input.url);
    if (requestUrl.protocol !== "https:") throw new Error("Outbound generation requests require HTTPS.");
    const response = await originalFetch(input, {
      ...init,
      signal: init.signal || AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!init.method || init.method.toUpperCase() === "GET") {
      if (!/^image\/(?:jpeg|png|webp|gif|avif)$/iu.test(response.headers.get("content-type") || "")) {
        throw new Error("Product image response type is invalid.");
      }
      const contentLength = Number(response.headers.get("content-length"));
      if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_BYTES) {
        throw new Error("Product image exceeds the size limit.");
      }
      const readArrayBuffer = response.arrayBuffer.bind(response);
      response.arrayBuffer = async () => {
        const reader = response.body?.getReader();
        if (!reader) return readArrayBuffer();
        const chunks = [];
        let size = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > MAX_IMAGE_BYTES) {
            await reader.cancel();
            throw new Error("Product image exceeds the size limit.");
          }
          chunks.push(Buffer.from(value));
        }
        const buffer = Buffer.concat(chunks);
        return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
      };
    }
    return response;
  };
  // Existing provider utilities include detailed provider errors in their retry logs.
  // Keep those logs out of Actions output; only sanitized step outcomes are printed.
  console.log = () => {};
  try {
    const { result } = await runProviderFallback(providers, { unavailableProviders });
    return result;
  } finally {
    global.fetch = originalFetch;
    console.log = originalLog;
  }
}

async function responseJson(fetchImpl, url, options, timeoutMs = 15000) {
  let response;
  try {
    response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  } catch {
    throw new Error("A required Bloix workflow request failed.");
  }
  if (!response.ok) throw new Error("A required Bloix workflow request was rejected.");
  try { return await response.json(); } catch { throw new Error("A required Bloix workflow response was invalid."); }
}

async function getOidcToken({ env, fetchImpl }) {
  if (!env.ACTIONS_ID_TOKEN_REQUEST_URL || !env.ACTIONS_ID_TOKEN_REQUEST_TOKEN) {
    throw new Error("GitHub Actions OIDC is unavailable.");
  }
  const tokenUrl = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
  tokenUrl.searchParams.set("audience", env.BLOIX_OIDC_AUDIENCE || "bloix-api");
  const response = await responseJson(fetchImpl, tokenUrl, {
    headers: { authorization: `Bearer ${env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}`, accept: "application/json" },
  });
  if (typeof response.value !== "string" || !response.value) throw new Error("GitHub Actions OIDC token was unavailable.");
  return response.value;
}

function buildCallback({ jobId, status, result, runId, runAttempt, now }) {
  const callback = {
    schemaVersion: 1,
    jobId,
    workflowRunId: Number(runId),
    runAttempt: Number(runAttempt),
    status,
    completedAt: new Date(now()).toISOString(),
  };
  if (status === "succeeded") callback.result = result;
  else callback.error = { code: "generation_failed", message: "Generation did not complete." };
  return callback;
}

async function sendSignedCallback({ env, apiBaseUrl, callback, fetchImpl, randomId, now, delay }) {
  const secret = env.BLOIX_GITHUB_CALLBACK_HMAC_SECRET;
  if (typeof secret !== "string" || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("Callback signing is not configured.");
  }
  const timestamp = String(Math.floor(now() / 1000));
  const deliveryId = randomId();
  const rawBody = JSON.stringify(callback);
  const signature = crypto.createHmac("sha256", secret)
    .update(`${timestamp}.${deliveryId}.${rawBody}`, "utf8").digest("hex");
  const url = `${apiBaseUrl}/v1/integrations/github/generation-callback`;
  for (let attempt = 0; attempt < CALLBACK_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        method: "POST",
        signal: AbortSignal.timeout(15000),
        headers: {
          "content-type": "application/json",
          "x-bloix-timestamp": timestamp,
          "x-bloix-delivery-id": deliveryId,
          "x-bloix-signature": `v1=${signature}`,
        },
        body: rawBody,
      });
      if (response.ok) {
        const acknowledgement = await response.json().catch(() => null);
        if (acknowledgement?.accepted === true && acknowledgement.jobId === callback.jobId && acknowledgement.status === callback.status) return acknowledgement;
        throw new Error("Bloix callback acknowledgement was invalid.");
      }
      if (response.status < 500 || attempt === CALLBACK_ATTEMPTS - 1) {
        throw new Error("Bloix callback was rejected.");
      }
    } catch (error) {
      if (attempt === CALLBACK_ATTEMPTS - 1 || error?.message === "Bloix callback acknowledgement was invalid." || error?.message === "Bloix callback was rejected.") {
        throw new Error("Bloix callback could not be confirmed.");
      }
    }
    await delay(250);
  }
  throw new Error("Bloix callback could not be confirmed.");
}

async function runBloixGeneration({ env = process.env, fetchImpl = fetch, generate = generateWithExistingProviders, now = Date.now, randomId = crypto.randomUUID, delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  const jobId = env.BLOIX_JOB_ID || env.INPUT_LOGICAL_JOB_ID || "";
  const contractVersion = env.BLOIX_CONTRACT_VERSION || "1";
  const runId = env.GITHUB_RUN_ID;
  const runAttempt = env.GITHUB_RUN_ATTEMPT;
  const apiBaseUrl = requireHttpsBaseUrl(env.BLOIX_API_BASE_URL);
  if (!UUID.test(jobId) || contractVersion !== "1" || !/^\d{1,20}$/u.test(runId || "") || Number(runAttempt) !== 1) {
    throw new Error("Bloix workflow identity or contract input is invalid.");
  }

  let product;
  let result;
  try {
    const token = await getOidcToken({ env, fetchImpl });
    const payload = await responseJson(fetchImpl, `${apiBaseUrl}/v1/integrations/github/jobs/${encodeURIComponent(jobId)}/payload`, {
      headers: { authorization: `Bearer ${token}`, accept: "application/json" },
    });
    product = validateProductPayload(payload, jobId);
    const generated = await generate(product, product.imageUrls.slice(0, 4), env);
    result = buildSeoResult(product, generated);
  } catch {
    const failure = buildCallback({ jobId, status: "failed", runId, runAttempt, now });
    await sendSignedCallback({ env, apiBaseUrl, callback: failure, fetchImpl, randomId, now, delay });
    throw new Error("Bloix SEO generation failed; a sanitized failure callback was submitted.");
  }

  const success = buildCallback({ jobId, status: "succeeded", result, runId, runAttempt, now });
  const acknowledgement = await sendSignedCallback({ env, apiBaseUrl, callback: success, fetchImpl, randomId, now, delay });
  return acknowledgement;
}

if (require.main === module) {
  runBloixGeneration().then(() => {
    console.log("Bloix generation completed and the callback was accepted.");
  }).catch(() => {
    console.error("Bloix generation failed. Check the Bloix job status for sanitized details.");
    process.exitCode = 1;
  });
}

module.exports = { buildCallback, buildSeoResult, runBloixGeneration, sendSignedCallback, validateProductPayload };
