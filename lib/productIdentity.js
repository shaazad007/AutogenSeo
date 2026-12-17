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
  const base = String(handle || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const suffix = String(productCode || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!base || !suffix) return "";

  // Remove every exact occurrence first, then append one canonical SKU suffix.
  // This handles codes already embedded in the original handle as well as
  // products whose current handle already contains the same code more than once.
  const escapedSuffix = suffix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const codePattern = new RegExp(`(^|-)${escapedSuffix}(?=-|$)`, "g");
  const baseWithoutCode = base
    .replace(codePattern, "$1")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");

  return baseWithoutCode ? `${baseWithoutCode}-${suffix}` : suffix;
}

module.exports = { getProductCode, appendProductCodeToHandle };
