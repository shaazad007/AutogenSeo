"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getPakistanProcessingDate,
  normalizeProductMetafields,
} = require("../lib/productMetafields");

test("normalizes verified fabrics, season, occasion, set count, and derived collection label", () => {
  const result = normalizeProductMetafields({
    fabric: "Lawn",
    shirt_fabric: "Lawn",
    dupatta_fabric: "Chiffon",
    trouser_fabric: "Cotton",
    season: ["Winter"],
    occasion: ["Mehndi", "Wedding", "Indoor", "Outdoor"],
    stitching_type: "Ready to Wear",
    piece_count: 1,
    outfit_type: "Shalwar Kameez",
    collection_name: "Wrong AI label",
    collection_year: 1999,
  }, {
    product: {
      title: "Embroidered Suit 2026",
      originalDescriptionHtml: "<p>Shirt: Lawn, dupatta: chiffon and trouser: cotton. Ready to wear, 3 piece suit.</p>",
    },
    currentYear: 2026,
  });

  assert.equal(result.fabric, "Lawn");
  assert.equal(result.shirt_fabric, "Lawn");
  assert.equal(result.dupatta_fabric, "Chiffon");
  assert.equal(result.trouser_fabric, "Cotton");
  assert.deepEqual(result.season, ["Summer"]);
  assert.deepEqual(result.occasion, ["Mehndi", "Wedding Guest"]);
  assert.equal(result.stitching_type, "Ready to Wear");
  assert.equal(result.piece_count, 3);
  assert.equal(result.outfit_type, "Shalwar Kameez");
  assert.equal(result.collection_name, "Summer Lawn");
  assert.equal(result.collection_year, 2026);
});

test("does not infer fabric, stitching, or piece count from unsupported image-only values", () => {
  const result = normalizeProductMetafields({
    fabric: "Silk",
    shirt_fabric: "Velvet",
    season: ["Winter"],
    stitching_type: "Ready to Wear",
    piece_count: 3,
    occasion: ["Outdoor", "Indoor", "Party Wear"],
  }, {
    product: {
      title: "Embroidered Suit",
      originalDescriptionHtml: "<p>Detailed embroidery with shirt and dupatta.</p>",
    },
    currentYear: 2026,
  });

  assert.equal(result.fabric, null);
  assert.equal(result.shirt_fabric, null);
  assert.equal(result.stitching_type, null);
  assert.equal(result.piece_count, 2);
  assert.deepEqual(result.occasion, ["Party Wear"]);
  assert.equal(result.collection_name, null);
});

test("uses title year or the current Pakistan year and recognizes unstitched wording", () => {
  const titleYear = normalizeProductMetafields({}, {
    product: { title: "Winter Khaddar Suit 2024", descriptionHtml: "Unstitched shirt and dupatta" },
    currentYear: 2026,
  });
  assert.equal(titleYear.collection_year, 2024);
  assert.equal(titleYear.stitching_type, "Unstitched");
  assert.equal(titleYear.piece_count, 2);

  const currentYear = normalizeProductMetafields({}, {
    product: { title: "Embroidered Suit", descriptionHtml: "" },
    currentYear: 2026,
  });
  assert.equal(currentYear.collection_year, 2026);
});

test("ignores future product codes that look like years", () => {
  const result = normalizeProductMetafields({}, {
    product: { title: "Jazmin Hand-Crafted Velvet Formal Vf-2066", descriptionHtml: "" },
    currentYear: 2026,
  });
  assert.equal(result.collection_year, 2026);
});

test("processing date uses Pakistan local month and year", () => {
  const date = getPakistanProcessingDate(new Date("2026-12-31T20:00:00.000Z"));
  assert.deepEqual(date, { month: "January", year: 2027 });
});
