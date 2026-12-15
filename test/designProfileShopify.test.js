"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { ShopifyClient } = require("../lib/shopify");
const { PRODUCT_METAFIELD_DEFINITIONS } = require("../lib/productMetafields");

const productId = "gid://shopify/Product/42";
const designProfile = {
  schema_version: 1,
  brand: { value: "Sara Clothes", source: "shopify_vendor", confidence: 1 },
  colours: { primary: { value: "green", source: "image", confidence: 0.9 } },
  fabric: { shirt: { value: "organza", source: "shopify_description", confidence: 0.9 } },
  neckline: { shape: { value: "v_neck", source: "image", confidence: 0.8 } },
  design_style: { value: "festive", source: "image", confidence: 0.8 },
  matching_keywords: ["green organza", "gold embroidery"],
  metadata: {
    schema_version: 1,
    evidence_source: "ai_vision+shopify_product_context",
    confidence: 0.88,
    image_fingerprint: "a".repeat(64),
  },
};

function definition(overrides = {}) {
  return {
    id: "gid://shopify/MetafieldDefinition/1",
    name: "AI Design Profile",
    namespace: "custom",
    key: "custom_ai_design",
    ownerType: "PRODUCT",
    type: { name: "json" },
    ...overrides,
  };
}

function mockClient(handler) {
  const client = new ShopifyClient({
    store: "example.myshopify.com",
    clientId: "test-client-id",
    clientSecret: "test-client-secret",
  });
  client.graphql = handler;
  return client;
}

test("creates compatible product JSON definition, writes profile, verifies readback and is idempotent", async () => {
  let definitionExists = false;
  let stored = null;
  const calls = [];
  const client = mockClient(async (query, variables = {}) => {
    calls.push({ query, variables });
    if (query.includes("CreateDesignProfileDefinition")) {
      definitionExists = true;
      return { metafieldDefinitionCreate: { createdDefinition: definition(), userErrors: [] } };
    }
    if (query.includes("DesignProfileDefinition")) {
      return { metafieldDefinitions: { nodes: definitionExists ? [definition()] : [] } };
    }
    if (query.includes("ExistingDesignProfile")) {
      return { product: { metafield: stored ? { type: "json", value: stored } : null } };
    }
    if (query.includes("SetDesignProfile")) {
      const input = variables.metafields[0];
      assert.equal(input.ownerId, productId);
      assert.equal(input.namespace, "custom");
      assert.equal(input.key, "custom_ai_design");
      assert.equal(input.type, "json");
      assert.equal(input.compareDigest, null);
      stored = input.value;
      return { metafieldsSet: { metafields: [], userErrors: [] } };
    }
    throw new Error("Unexpected GraphQL query");
  });

  const first = await client.writeDesignProfile(productId, designProfile);
  assert.deepEqual(first, { unchanged: false, verified: true });
  const second = await client.writeDesignProfile(productId, designProfile);
  assert.deepEqual(second, { unchanged: true, verified: true });
  assert.equal(calls.filter((call) => call.query.includes("CreateDesignProfileDefinition")).length, 1);
  assert.equal(calls.filter((call) => call.query.includes("SetDesignProfile")).length, 1);
  assert.deepEqual(JSON.parse(stored).metadata.image_fingerprint, "a".repeat(64));
});

test("writes typed product metafields after verifying Shopify definitions", async () => {
  let savedInputs;
  const client = mockClient(async (query, variables = {}) => {
    if (query.includes("ProductMetafieldDefinitions")) {
      return {
        metafieldDefinitions: {
          nodes: PRODUCT_METAFIELD_DEFINITIONS.map((item) => ({
            namespace: "custom",
            key: item.key,
            ownerType: "PRODUCT",
            type: { name: item.type },
          })),
        },
      };
    }
    if (query.includes("SetProductMetafields")) {
      savedInputs = variables.metafields;
      return {
        metafieldsSet: {
          metafields: savedInputs.map(({ namespace, key, type, value }) => ({ namespace, key, type, value })),
          userErrors: [],
        },
      };
    }
    throw new Error("Unexpected GraphQL query");
  });

  const result = await client.writeProductMetafields(productId, {
    fabric: "Lawn",
    occasion: ["Mehndi", "Wedding Guest"],
    season: ["Summer"],
    stitching_type: "Unstitched",
    piece_count: 3,
    shirt_fabric: "Lawn",
    dupatta_fabric: "Chiffon",
    trouser_fabric: "Cotton",
    outfit_type: "Shalwar Kameez",
    collection_name: "Summer Lawn",
    collection_year: "2026",
  });

  assert.deepEqual(result, { written: 11, verified: true });
  assert.equal(savedInputs.find((item) => item.key === "occasion").type, "list.single_line_text_field");
  assert.equal(savedInputs.find((item) => item.key === "occasion").value, '["Mehndi","Wedding Guest"]');
  assert.equal(savedInputs.find((item) => item.key === "piece_count").type, "number_integer");
  assert.equal(savedInputs.find((item) => item.key === "piece_count").value, "3");
  assert.equal(savedInputs.find((item) => item.key === "collection_year").type, "single_line_text_field");
  assert.equal(savedInputs.find((item) => item.key === "collection_year").value, "2026");
});

test("refuses to write product metafields when a configured definition is missing", async () => {
  let mutationCalled = false;
  const client = mockClient(async (query) => {
    if (query.includes("ProductMetafieldDefinitions")) {
      return { metafieldDefinitions: { nodes: [] } };
    }
    mutationCalled = true;
    throw new Error("unexpected mutation");
  });

  await assert.rejects(
    client.writeProductMetafields(productId, { collection_year: "2026" }),
    /missing: custom\.fabric/,
  );
  assert.equal(mutationCalled, false);
});

test("overwrites custom.old_detail with the latest verified pre-update snapshot", async () => {
  let storedValue = JSON.stringify({ type: "root", children: [] });
  let writeInput;
  const client = mockClient(async (query, variables = {}) => {
    if (query.includes("OldDetailDefinition")) {
      return { metafieldDefinitions: { nodes: [{
        namespace: "custom",
        key: "old_detail",
        ownerType: "PRODUCT",
        type: { name: "rich_text_field" },
      }] } };
    }
    if (query.includes("ExistingOldDetail")) {
      return { product: { metafield: {
        type: "rich_text_field",
        value: storedValue,
        compareDigest: "previous-snapshot-digest",
      } } };
    }
    if (query.includes("SetOldDetail")) {
      writeInput = variables.metafields[0];
      storedValue = writeInput.value;
      return { metafieldsSet: { metafields: [{
        namespace: "custom",
        key: "old_detail",
        type: "rich_text_field",
        value: storedValue,
      }], userErrors: [] } };
    }
    throw new Error("Unexpected GraphQL query");
  });

  const result = await client.writeOldDetail(productId, {
    title: "Current Product Title",
    descriptionHtml: "<p>Current description</p>",
    seo: { description: "Current SEO description" },
    handle: "current-product-handle",
    tags: ["existing-tag"],
  });

  assert.deepEqual(result, { verified: true, replaced: true });
  assert.equal(writeInput.ownerId, productId);
  assert.equal(writeInput.type, "rich_text_field");
  assert.equal(writeInput.compareDigest, "previous-snapshot-digest");
  const snapshot = JSON.parse(storedValue);
  assert.ok(snapshot.children.some((paragraph) =>
    paragraph.children.some((node) => node.value === "Current SEO description")));
});

test("refuses to write custom.old_detail when its Shopify definition is not rich text", async () => {
  let mutationCalled = false;
  const client = mockClient(async (query) => {
    if (query.includes("OldDetailDefinition")) {
      return { metafieldDefinitions: { nodes: [{
        namespace: "custom",
        key: "old_detail",
        ownerType: "PRODUCT",
        type: { name: "single_line_text_field" },
      }] } };
    }
    mutationCalled = true;
    throw new Error("unexpected mutation");
  });

  await assert.rejects(
    client.writeOldDetail(productId, { title: "Current title" }),
    /custom\.old_detail is missing or incompatible/,
  );
  assert.equal(mutationCalled, false);
});

test("writes a verified Roman Urdu rich-text description using compareDigest", async () => {
  let storedValue = JSON.stringify({
    type: "root",
    children: [{ type: "paragraph", children: [{ type: "text", value: "Old description." }] }],
  });
  let setInput;
  const client = mockClient(async (query, variables = {}) => {
    if (query.includes("RomanUrduDescriptionDefinition")) {
      return { metafieldDefinitions: { nodes: [{
        namespace: "custom",
        key: "roman_urdu_description",
        ownerType: "PRODUCT",
        type: { name: "rich_text_field" },
      }] } };
    }
    if (query.includes("ExistingRomanUrduDescription")) {
      return { product: { metafield: storedValue ? {
        type: "rich_text_field",
        value: storedValue,
        compareDigest: "current-digest",
      } : null } };
    }
    if (query.includes("SetRomanUrduDescription")) {
      setInput = variables.metafields[0];
      storedValue = setInput.value;
      return { metafieldsSet: { metafields: [{
        namespace: "custom",
        key: "roman_urdu_description",
        type: "rich_text_field",
        value: storedValue,
      }], userErrors: [] } };
    }
    throw new Error("Unexpected GraphQL query");
  });

  const html = "<h2>Design ki Tafseel</h2><p>Green rang ke sath gold karhai.</p>" +
    "<details><summary>Karhai kahan hai?</summary><p>Samnay ke panel par.</p></details>";
  const first = await client.writeRomanUrduDescription(productId, html);
  assert.deepEqual(first, { unchanged: false, verified: true });
  assert.equal(setInput.ownerId, productId);
  assert.equal(setInput.type, "rich_text_field");
  assert.equal(setInput.compareDigest, "current-digest");
  const richText = JSON.parse(storedValue);
  assert.equal(richText.type, "root");
  assert.ok(richText.children.some((node) =>
    node.children[0].value === "Green rang ke sath gold karhai."));
  assert.ok(richText.children.some((node) =>
    node.children[0].value === "Karhai kahan hai?"));

  const second = await client.writeRomanUrduDescription(productId, html);
  assert.deepEqual(second, { unchanged: true, verified: true });
});

test("refuses to write custom.roman_urdu_description when definition is missing or incompatible", async () => {
  let mutationCalled = false;
  const client = mockClient(async (query) => {
    if (query.includes("RomanUrduDescriptionDefinition")) {
      return { metafieldDefinitions: { nodes: [] } };
    }
    mutationCalled = true;
    throw new Error("unexpected query");
  });

  await assert.rejects(
    client.writeRomanUrduDescription(productId, "<p>Urdu tafseel</p>"),
    /custom\.roman_urdu_description is missing or incompatible/,
  );
  assert.equal(mutationCalled, false);
  await assert.rejects(
    client.writeRomanUrduDescription(productId, "  "),
    /Roman Urdu product description is empty/,
  );
});

test("profile backfill fetch selects only ai-done products missing custom.custom_ai_design", async () => {
  const client = mockClient(async (query, variables = {}) => {
    assert.match(query, /metafield\(namespace: "custom", key: "custom_ai_design"\)/);
    assert.equal(variables.query, "tag:ai-done");
    return { products: {
      nodes: [
        { id: "missing", tags: ["ai-done"], designProfile: null },
        { id: "present", tags: ["ai-done"], designProfile: { value: "{}" } },
        { id: "pending", tags: [], designProfile: null },
      ],
      pageInfo: { hasNextPage: true, endCursor: "next-page" },
    } };
  });

  const page = await client.fetchProfileBackfillProducts({ first: 3 });
  assert.deepEqual(page, {
    products: [{ id: "missing", tags: ["ai-done"], designProfile: null }],
    hasNextPage: true,
    endCursor: "next-page",
  });
});

test("profile backfill honors the selected collection", async () => {
  const client = mockClient(async (query, variables = {}) => {
    if (query.includes("CollectionByHandle")) {
      assert.equal(variables.handle, "spring-edit");
      return { collectionByHandle: { id: "gid://shopify/Collection/7", title: "Spring Edit" } };
    }
    assert.match(query, /CollectionProfileBackfill/);
    assert.equal(variables.id, "gid://shopify/Collection/7");
    return { collection: { products: {
      nodes: [{ id: "in-collection", tags: ["ai-done"], designProfile: null }],
      pageInfo: { hasNextPage: false, endCursor: null },
    } } };
  });

  const page = await client.fetchProfileBackfillProducts({
    first: 5,
    collectionHandles: ["spring-edit"],
  });
  assert.deepEqual(page.products.map((product) => product.id), ["in-collection"]);
});

test("refuses incompatible existing definitions without overwriting them", async () => {
  let mutationCalled = false;
  const client = mockClient(async (query) => {
    if (query.includes("DesignProfileDefinition")) {
      return { metafieldDefinitions: { nodes: [definition({ type: { name: "single_line_text_field" } })] } };
    }
    mutationCalled = true;
    throw new Error("unexpected mutation");
  });

  await assert.rejects(client.ensureDesignProfileDefinition(), /incompatible/);
  assert.equal(mutationCalled, false);
});

test("surfaces metafieldsSet userErrors", async () => {
  const client = mockClient(async (query) => {
    if (query.includes("DesignProfileDefinition")) {
      return { metafieldDefinitions: { nodes: [definition()] } };
    }
    if (query.includes("ExistingDesignProfile")) return { product: { metafield: null } };
    if (query.includes("SetDesignProfile")) {
      return { metafieldsSet: { userErrors: [{ field: ["metafields", "0"], message: "Access denied" }] } };
    }
    throw new Error("readback should not occur after userErrors");
  });

  await assert.rejects(client.writeDesignProfile(productId, designProfile), /Access denied/);
});

test("uses Shopify compareDigest when replacing an existing profile", async () => {
  let currentValue = JSON.stringify({ schema_version: 0 });
  let setInput;
  const client = mockClient(async (query, variables = {}) => {
    if (query.includes("DesignProfileDefinition")) {
      return { metafieldDefinitions: { nodes: [definition()] } };
    }
    if (query.includes("ExistingDesignProfile")) {
      return { product: { metafield: {
        type: "json",
        value: currentValue,
        compareDigest: "existing-profile-digest",
      } } };
    }
    if (query.includes("SetDesignProfile")) {
      setInput = variables.metafields[0];
      currentValue = setInput.value;
      return { metafieldsSet: { userErrors: [] } };
    }
    throw new Error("Unexpected GraphQL query");
  });

  await client.writeDesignProfile(productId, designProfile);
  assert.equal(setInput.compareDigest, "existing-profile-digest");
});

test("rejects a metafield write that does not match verified readback", async () => {
  let setCalled = false;
  const client = mockClient(async (query) => {
    if (query.includes("DesignProfileDefinition")) {
      return { metafieldDefinitions: { nodes: [definition()] } };
    }
    if (query.includes("ExistingDesignProfile")) {
      return { product: { metafield: setCalled
        ? { type: "json", value: JSON.stringify({ schema_version: 1, brand: "wrong" }) }
        : null } };
    }
    if (query.includes("SetDesignProfile")) {
      setCalled = true;
      return { metafieldsSet: { userErrors: [] } };
    }
    throw new Error("Unexpected GraphQL query");
  });

  await assert.rejects(client.writeDesignProfile(productId, designProfile), /readback did not match/);
});

test("original description backup is write-once and preserves existing HTML", async () => {
  const calls = [];
  const client = mockClient(async (query, variables = {}) => {
    calls.push({ query, variables });
    if (query.includes("ExistingOriginalDescription")) {
      return { product: { metafield: { value: "<p>first original</p>" } } };
    }
    throw new Error("backup mutation must not run when a backup exists");
  });

  const result = await client.backupOriginalDescription(productId, "<p>new live HTML</p>");
  assert.deepEqual(result, { preserved: true, value: "<p>first original</p>" });
  assert.equal(calls.length, 1);
  assert.match(calls[0].query, /namespace: "ai_backup"/);
});

test("original description falls back to current description when backup is absent", async () => {
  const client = mockClient(async (query) => {
    assert.match(query, /descriptionHtml/);
    return { product: { descriptionHtml: "<p>current original</p>", metafield: null } };
  });

  assert.equal(await client.fetchOriginalDescription(productId), "<p>current original</p>");
});
