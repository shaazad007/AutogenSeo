"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { buildOldDetailRichText, htmlToPlainText } = require("../lib/oldDetail");

test("builds a Shopify rich-text snapshot of the existing product details", () => {
  const document = JSON.parse(buildOldDetailRichText({
    title: "Green Lawn Suit",
    descriptionHtml: "<p>Original <strong>supplier</strong> copy.</p><ul><li>Three pieces</li></ul>",
    seo: { title: "Old SEO title", description: "Old meta description" },
    handle: "green-lawn-suit",
    tags: ["summer", "ai-done"],
  }));

  assert.equal(document.type, "root");
  assert.equal(document.children[0].children[0].value, "Title: ");
  assert.equal(document.children[0].children[0].bold, true);
  assert.equal(document.children[0].children[1].value, "Green Lawn Suit");
  assert.ok(document.children.some((paragraph) =>
    paragraph.children.some((node) => node.value === "Original supplier copy.")));
  assert.ok(document.children.some((paragraph) =>
    paragraph.children.some((node) => node.value === "Meta description: ")));
  assert.ok(document.children.some((paragraph) =>
    paragraph.children.some((node) => node.value === "Old meta description")));
  assert.ok(document.children.some((paragraph) =>
    paragraph.children.some((node) => node.value === "Handle: ")));
  assert.ok(document.children.some((paragraph) =>
    paragraph.children.some((node) => node.value === "summer, ai-done")));
});

test("converts HTML to readable text and rejects snapshots exceeding Shopify's limit", () => {
  assert.equal(htmlToPlainText("<p>A &amp; B</p><p>Second<br>line</p>"), "A & B\nSecond\nline");
  assert.throws(() => buildOldDetailRichText({
    title: "Oversized",
    descriptionHtml: `<p>${"x".repeat(66 * 1024)}</p>`,
  }), /exceeds Shopify/);
});
