"use strict";

function getProductCode(product) {
  const variantSkus = (product.variants && product.variants.nodes || [])
    .map((variant) => String(variant.sku || "").trim())
    .filter(Boolean);
  const source = [...variantSkus, product.title || "", product.handle || "", ...(product.tags || [])].join(" ");
  const match = source.match(/\b[A-Z][A-Z0-9-]*\d[A-Z0-9-]*\b/i);
  return match ? match[0] : "";
}

function appendProductCodeToHandle(handle, productCode) {
  const base = String(handle || "").trim().toLowerCase().replace(/-+$/g, "");
  const suffix = String(productCode || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!base || !suffix) return "";
  if (base === suffix || base.endsWith(`-${suffix}`)) return base;
  return `${base}-${suffix}`;
}

module.exports = { getProductCode, appendProductCodeToHandle };
