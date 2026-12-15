"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { runBatch } = require("../lib/processor");
const { todayDateString } = require("../lib/util");

const response = {
  description_content: {
    intro: "A green organza suit with gold embroidery.",
    design_summary: "Gold work is visible on the front.",
  },
  roman_urdu_description_content: {
    intro: "Green organza suit par gold karhai hai.",
    design_summary: "Gold ka kaam samnay nazar aata hai.",
  },
  faqs: [{ question: "Where is the embroidery?", answer: "On the front." }],
  roman_urdu_faqs: [{ question: "Karhai kahan hai?", answer: "Samnay." }],
  key_visual_detail: "gold embroidery",
  tags: ["green organza", "gold embroidery"],
  image_alt_text: "Green organza suit with gold embroidery",
  product_metafields: {
    fabric: "Organza",
    occasion: ["Party Wear", "Outdoor"],
    season: ["Winter"],
    stitching_type: "",
    piece_count: null,
    shirt_fabric: "Organza",
    dupatta_fabric: "",
    trouser_fabric: "",
    outfit_type: "Shalwar Kameez",
    collection_name: "",
    collection_year: 2026,
  },
  design_profile: {
    brand: { value: "Sara Clothes", source: "shopify_vendor", confidence: 1 },
    colours: { primary: { value: "green", source: "image", confidence: 0.9 } },
    fabric: { shirt: { value: "organza", source: "shopify_description", confidence: 0.9 } },
    neckline: { shape: { value: "unknown", source: "unknown", confidence: 0 } },
    design_style: { value: "festive", source: "image", confidence: 0.8 },
    matching_keywords: ["green organza", "gold embroidery"],
  },
};

function makeConfig(root, enabled) {
  const paths = {
    progress: path.join(root, "progress.json"),
    failedCsv: path.join(root, "failed.csv"),
    preview: path.join(root, "preview"),
    history: path.join(root, "history.json"),
  };
  fs.writeFileSync(paths.progress, JSON.stringify({
    today_date: todayDateString(),
    today_done: 0,
    total_done: 0,
    total_products: 1,
    status: "idle",
  }));
  fs.writeFileSync(paths.failedCsv, "");
  return {
    promptConfig: {
      detect: "garment colours, embroidery, sleeves",
      extra_rules: "Use confirmed evidence only.",
      language: "English",
      brand_name: "Sara Clothes",
      brand_url: "https://example.test",
      banned_phrases: [],
      meta_description_min_chars: 150,
      meta_description_max_chars: 160,
      daily_cap: 100,
      delay_seconds: 0,
      gemini_model_vision: "vision-model",
      gemini_model_text: "text-model",
      collection_filter: [],
    },
    designers: [],
    models: [],
    env: {
      GEMINI_API_KEY: "test-key",
      GROQ_API_KEY: null,
      CLOUDFLARE_API_TOKEN: null,
      CLOUDFLARE_ACCOUNT_ID: null,
      AI_DESIGN_PROFILE_ENABLED: enabled,
      AI_DESIGN_PROFILE_LIVE_ENABLED: false,
    },
    paths,
  };
}

function installMockFetch(t) {
  const originalFetch = global.fetch;
  let generationRequests = 0;
  global.fetch = async (_url, options = {}) => {
    if (!options.method) {
      const image = Buffer.from("product image fixture");
      return {
        ok: true,
        headers: { get: () => "image/png" },
        arrayBuffer: async () => image.buffer.slice(
          image.byteOffset,
          image.byteOffset + image.byteLength,
        ),
      };
    }
    generationRequests += 1;
    return {
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(response) }] } }] }),
    };
  };
  t.after(() => { global.fetch = originalFetch; });
  return () => generationRequests;
}

function fakeShopify({ failProfileWrites = 0, failOriginalDescriptionRead = false, aiDone = false } = {}) {
  const counters = {
    backups: 0,
    updates: 0,
    altUpdates: 0,
    profileWrites: 0,
    productMetafieldWrites: 0,
    oldDetailWrites: 0,
    romanUrduWrites: 0,
  };
  const events = [];
  const productMetafieldValues = [];
  const products = [{
    id: "gid://shopify/Product/42",
    title: "Green Organza Suit",
    handle: "green-organza-suit",
    publishedAt: "2026-07-01T00:00:00Z",
    vendor: "Sara Clothes",
    tags: aiDone ? ["ai-done"] : [],
    descriptionHtml: "<p>Organza fabric</p>",
    media: { nodes: [{ id: "gid://shopify/MediaImage/1", image: { url: "https://cdn.example.test/product.png" } }] },
  }];
  return {
    counters,
    events,
    productMetafieldValues,
    products,
    async countTotalProducts() { return 1; },
    async countUnprocessedProducts() { return 1; },
    async fetchUnprocessedProducts() {
      const rows = products.splice(0, products.length);
      return { products: rows, hasNextPage: false, endCursor: null };
    },
    async fetchProfileBackfillProducts() {
      const rows = products.splice(0, products.length);
      return { products: rows, hasNextPage: false, endCursor: null };
    },
    async fetchOriginalDescription() {
      if (failOriginalDescriptionRead) throw new Error("temporary Shopify read failure");
      return "";
    },
    async backupOriginalDescription() { counters.backups += 1; events.push("description-backup"); },
    async updateProduct(_productId, updates) {
      assert.match(updates.descriptionHtml, /<style>/);
      assert.match(updates.descriptionHtml, /<label[^>]*>English<\/label>/);
      assert.match(updates.descriptionHtml, /<label[^>]*>Roman Urdu<\/label>/);
      counters.updates += 1;
      events.push("product-update");
    },
    async updateMediaAltText() { counters.altUpdates += 1; },
    async writeProductMetafields(_productId, values) {
      counters.productMetafieldWrites += 1;
      productMetafieldValues.push(values);
      events.push("product-metafields");
      return { written: 11, verified: true };
    },
    async writeOldDetail() {
      counters.oldDetailWrites += 1;
      events.push("old-detail-snapshot");
      return { verified: true, replaced: false };
    },
    async writeRomanUrduDescription(_productId, html) {
      counters.romanUrduWrites += 1;
      assert.match(html, /Green organza suit par gold karhai/);
      events.push("roman-urdu-description");
      return { verified: true, unchanged: false };
    },
    async writeDesignProfile() {
      counters.profileWrites += 1;
      if (counters.profileWrites <= failProfileWrites) throw new Error("temporary profile write failure");
      return { verified: true };
    },
  };
}

test("Preview includes the Design Profile and performs no Shopify writes", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "design-profile-preview-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const config = makeConfig(root, false);
  const shopify = fakeShopify();
  delete shopify.fetchOriginalDescription;
  const generationRequests = installMockFetch(t);

  const result = await runBatch({
    shopify,
    config,
    mode: "preview",
    limit: 1,
    runLog: [],
  });

  const preview = fs.readFileSync(
    path.join(config.paths.preview, "01-green-organza-suit.txt"),
    "utf8",
  );
  assert.equal(result.processed, 1);
  assert.match(preview, /SHOPIFY PUBLISH DATE: 2026-07-01T00:00:00Z/);
  assert.match(preview, /AI DESIGN PROFILE:/);
  assert.match(preview, /"schema_version": 1/);
  assert.equal(generationRequests(), 1);
  assert.deepEqual(shopify.counters, {
    backups: 0, updates: 0, altUpdates: 0, profileWrites: 0,
    productMetafieldWrites: 0, oldDetailWrites: 0, romanUrduWrites: 0,
  });
  assert.match(preview, /PRE-UPDATE PRODUCT SNAPSHOT/);
  assert.match(preview, /"value": "Description: "/);
  assert.match(preview, /"value": "Organza fabric"/);
  assert.match(preview, /ROMAN URDU DESCRIPTION HTML/);
  assert.match(preview, /Green organza suit par gold karhai/);
  assert.match(preview, /<details><summary>Where is the embroidery\?/);
  assert.match(preview, /<style>/);
  assert.match(preview, /<label[^>]*>English<\/label>/);
  assert.match(preview, /<label[^>]*>Roman Urdu<\/label>/);
});

test("backup description read failure falls back per product and continues", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "design-profile-backup-read-fallback-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const config = makeConfig(root, false);
  const shopify = fakeShopify({ failOriginalDescriptionRead: true });
  const generationRequests = installMockFetch(t);
  const runLog = [];

  const result = await runBatch({ shopify, config, mode: "preview", limit: 1, runLog });
  const preview = fs.readFileSync(path.join(config.paths.preview, "01-green-organza-suit.txt"), "utf8");
  assert.equal(result.processed, 1);
  assert.equal(generationRequests(), 1);
  assert.match(runLog.join("\n"), /using current Shopify description/);
  assert.match(preview, /AI DESIGN PROFILE:/);
});

test("profile backfill writes only the profile for ai-done products", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "design-profile-backfill-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const config = makeConfig(root, true);
  const shopify = fakeShopify({ aiDone: true });
  const generationRequests = installMockFetch(t);

  const result = await runBatch({
    shopify,
    config,
    mode: "profile-backfill",
    limit: 1,
    runLog: [],
  });

  const progress = JSON.parse(fs.readFileSync(config.paths.progress, "utf8"));
  assert.equal(result.processed, 1);
  assert.equal(generationRequests(), 1);
  assert.equal(shopify.counters.profileWrites, 1);
  assert.equal(shopify.counters.backups, 0);
  assert.equal(shopify.counters.updates, 0);
  assert.equal(shopify.counters.altUpdates, 0);
  assert.equal(progress.today_done, 0);
});

test("live profile feature flag OFF keeps SEO processing and skips profile generation/write", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "design-profile-live-off-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const config = makeConfig(root, false);
  const shopify = fakeShopify();
  const generationRequests = installMockFetch(t);
  const result = await runBatch({ shopify, config, mode: "live", limit: 1, runLog: [] });
  assert.equal(result.processed, 1);
  assert.equal(generationRequests(), 1);
  assert.equal(shopify.counters.updates, 1);
  assert.equal(shopify.counters.profileWrites, 0);
  assert.equal(shopify.counters.productMetafieldWrites, 1);
  assert.equal(shopify.counters.oldDetailWrites, 1);
  assert.equal(shopify.counters.romanUrduWrites, 1);
  assert.ok(shopify.events.indexOf("old-detail-snapshot") < shopify.events.indexOf("product-update"));
  assert.ok(shopify.events.indexOf("roman-urdu-description") < shopify.events.indexOf("product-update"));
  assert.deepEqual(shopify.productMetafieldValues[0].occasion, ["Party Wear"]);
  assert.equal(shopify.productMetafieldValues[0].fabric, "Organza");
});

test("live profile feature flag ON generates and writes profile in the same AI request", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "design-profile-live-on-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const config = makeConfig(root, false);
  config.env.AI_DESIGN_PROFILE_LIVE_ENABLED = true;
  const shopify = fakeShopify();
  const generationRequests = installMockFetch(t);
  const result = await runBatch({ shopify, config, mode: "live", limit: 1, runLog: [] });
  assert.equal(result.processed, 1);
  assert.equal(generationRequests(), 1, "profile must not trigger a second AI request");
  assert.equal(shopify.counters.updates, 1);
  assert.equal(shopify.counters.profileWrites, 1);
});

test("profile backfill retries a saved profile without another AI request", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "design-profile-backfill-retry-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const config = makeConfig(root, true);
  const progress = JSON.parse(fs.readFileSync(config.paths.progress, "utf8"));
  progress.design_profile_retries = [{
    product_id: "gid://shopify/Product/42",
    title: "Green Organza Suit",
    profile: response.design_profile,
    attempts: 1,
  }];
  fs.writeFileSync(config.paths.progress, JSON.stringify(progress));
  const shopify = fakeShopify({ aiDone: true });
  const generationRequests = installMockFetch(t);

  const result = await runBatch({
    shopify,
    config,
    mode: "profile-backfill",
    limit: 1,
    runLog: [],
  });

  const completed = JSON.parse(fs.readFileSync(config.paths.progress, "utf8"));
  assert.equal(result.processed, 1);
  assert.equal(generationRequests(), 0);
  assert.equal(shopify.counters.profileWrites, 1);
  assert.equal(shopify.counters.updates, 0);
  assert.deepEqual(completed.design_profile_retries, []);
});

test("profile backfill refuses to run unless explicitly enabled", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "design-profile-backfill-disabled-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const config = makeConfig(root, false);
  const shopify = fakeShopify({ aiDone: true });

  await assert.rejects(runBatch({
    shopify,
    config,
    mode: "profile-backfill",
    limit: 1,
    runLog: [],
  }), /requires AI_DESIGN_PROFILE_ENABLED=true/);
  assert.deepEqual(shopify.counters, {
    backups: 0, updates: 0, altUpdates: 0, profileWrites: 0,
    productMetafieldWrites: 0, oldDetailWrites: 0, romanUrduWrites: 0,
  });
});

test("profile write failure persists retry and recovers next run without another vision call", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "design-profile-retry-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const config = makeConfig(root, true);
  config.env.AI_DESIGN_PROFILE_LIVE_ENABLED = true;
  const shopify = fakeShopify({ failProfileWrites: 1 });
  const generationRequests = installMockFetch(t);

  const first = await runBatch({
    shopify,
    config,
    mode: "live",
    limit: 1,
    runLog: [],
  });
  const pending = JSON.parse(fs.readFileSync(config.paths.progress, "utf8"));
  assert.equal(first.processed, 1);
  assert.equal(shopify.counters.updates, 1);
  assert.equal(shopify.counters.profileWrites, 1);
  assert.equal(pending.design_profile_retries.length, 1);
  assert.equal(pending.design_profile_retries[0].attempts, 1);
  assert.equal(generationRequests(), 1);

  shopify.countUnprocessedProducts = async () => 0;
  const second = await runBatch({
    shopify,
    config,
    mode: "live",
    limit: 1,
    runLog: [],
  });
  const completed = JSON.parse(fs.readFileSync(config.paths.progress, "utf8"));
  assert.equal(second.processed, 0);
  assert.equal(shopify.counters.profileWrites, 2);
  assert.deepEqual(completed.design_profile_retries, []);
  assert.equal(generationRequests(), 1, "profile retry must not rerun vision or SEO generation");
});
