"use strict";

function getProductCode(product) {
  const validCode = (value) => {
    const code = String(value || "").trim();
    return /^(?=.*\d)[A-Z0-9][A-Z0-9._/-]{1,63}$/i.test(code) && !/^0+$/.test(code) ? code : "";
  };
  for (const variant of product.variants?.nodes || []) {
    const sku = validCode(variant.sku);
    if (sku) return sku;
  }
  const html = String(product.originalDescriptionHtml || product.descriptionHtml || "");
  for (const row of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)]
      .map((cell) => cell[1].replace(/<[^>]*>/g, "").replace(/&nbsp;|&#160;/gi, " ").trim());
    if (/^(?:design|product|article|style)\s*(?:code|no\.?|number|id)$|^sku$|^mpn$/i.test((cells[0] || "").replace(/:$/, "").trim())) {
      const code = validCode(cells[1]);
      if (code) return code;
    }
  }
  for (const match of String(product.title || "").matchAll(/\b[A-Z][A-Z0-9-]*\d[A-Z0-9-]*\b/gi)) {
    if (/^(?:collection|winter|summer|spring|autumn|fall|edition|volume|vol)-?\d{1,4}$/i.test(match[0])) continue;
    const code = validCode(match[0]);
    if (code) return code;
  }
  const slug = String(product.handle || "");
  const tail = slug.match(/(?:^|-)([a-z]{1,8}\d+[a-z0-9]*(?:-\d+[a-z0-9]*)*|[a-z]{1,5}-\d{1,5}(?:-\d+[a-z0-9]*)+)(?:-|$)/gi);
  if (tail && tail.length) return validCode(tail[tail.length - 1].replace(/^-|-$/g, ""));
  return "";
}

function draftTitleToHandle(title) {
  return String(title || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

// Preserve the position of the verified code in an already canonical title.
// The legacy suffix fallback remains for callers with an old-style title.
function appendProductCodeToHandle(title, productCode) {
  const base = draftTitleToHandle(title);
  const code = draftTitleToHandle(productCode);
  if (!base || !code) return "";
  const pattern = new RegExp("(^|-)" + code + "(?=-|$)", "g");
  let found = false;
  const cleaned = base.replace(pattern, (match, prefix) => {
    if (found) return prefix;
    found = true;
    return match;
  }).replace(/-{2,}/g, "-").replace(/^-+|-+$/g, "");
  return found ? cleaned : cleaned + "-" + code;
}

function formatDraftTitle(generatedTitle, vendor, productCode) {
  const brand = String(vendor || "").trim();
  const code = String(productCode || "").trim().toUpperCase();
  const title = String(generatedTitle || "").replace(/\s+/g, " ").trim();
  if (!brand || !code || !title) throw new Error("Draft title requires a vendor, verified code and generated details.");
  const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const brandPrefix = new RegExp("^" + escape(brand).replace(/\s+/g, "\\s+") + "(?=$|[\\s:–—-])", "i");
  if (!brandPrefix.test(title)) throw new Error("Generated draft title must begin with the exact Shopify vendor: " + brand);
  const codePattern = code.split(/[-._/\s]+/).map(escape).join("[-._/\\s]*");
  const repeatedCode = new RegExp("(^|[^A-Z0-9])" + codePattern + "(?=$|[^A-Z0-9])", "gi");
  const details = title.replace(brandPrefix, "").replace(repeatedCode, "$1")
    .replace(/\(\s*\)|\[\s*\]/g, "").replace(/^[\s:;,–—-]+|[\s:;,–—-]+$/g, "")
    .replace(/\s+/g, " ").trim();
  if (!details) throw new Error("Generated draft title has no product details after brand and SKU.");
  return brand + " " + code + " " + details;
}

module.exports = { getProductCode, appendProductCodeToHandle, formatDraftTitle, draftTitleToHandle };
