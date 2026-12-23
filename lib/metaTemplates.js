"use strict";

const { truncate } = require("./util");

function buildMetaDescription({ title, detail, maxChars = 160 }) {
  // The title is verified Shopify data. Never add the store name as a fallback brand.
  const product = clean(title) || "Product";
  const visualDetail = clean(detail);
  const suffix = "Worldwide shipping in PKR, USD & GBP. Order on WhatsApp.";
  const cap = Number.isFinite(maxChars) && maxChars > 0 ? maxChars : 160;
  // Reserve space for the full requested CTA; prioritize the verified title.
  if (cap <= suffix.length + 2) return truncate(suffix, cap);
  const introCap = cap - suffix.length - 2;
  const detailed = visualDetail ? product + " features " + visualDetail : product;
  const intro = (detailed.length <= introCap ? detailed : truncate(product, introCap))
    .replace(/[\s,;:.!?-]+$/g, "").trim();
  return intro ? intro + ". " + suffix : suffix;
}

function clean(value) {
  return String(value || "").replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<[^>]*>/g, " ").replace(/Sara Clothes|saraclothes\.com/gi, " ")
    .replace(/\s+/g, " ").trim();
}

function extractBrandAndProduct(title, fallbackBrand) {
  const value = clean(title);
  if (!value) return { brand: "", product: fallbackBrand || "" };
  const words = value.split(/\s+/);
  const splitIndex = words.findIndex((word) => /\d/.test(word));
  if (splitIndex <= 0) return { brand: "", product: value };
  return { brand: words.slice(0, splitIndex).join(" "), product: words.slice(splitIndex).join(" ") || value };
}

module.exports = { buildMetaDescription, extractBrandAndProduct, TEMPLATES: [] };
