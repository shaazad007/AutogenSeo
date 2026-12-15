"use strict";

const PRODUCT_METAFIELD_DEFINITIONS = [
  { key: "fabric", type: "single_line_text_field" },
  { key: "occasion", type: "list.single_line_text_field" },
  { key: "season", type: "list.single_line_text_field" },
  { key: "stitching_type", type: "single_line_text_field" },
  { key: "piece_count", type: "number_integer" },
  { key: "shirt_fabric", type: "single_line_text_field" },
  { key: "dupatta_fabric", type: "single_line_text_field" },
  { key: "trouser_fabric", type: "single_line_text_field" },
  { key: "outfit_type", type: "single_line_text_field" },
  { key: "collection_name", type: "single_line_text_field" },
  { key: "collection_year", type: "number_integer" },
];

const OCCASIONS = new Map([
  ["bridal", "Bridal"],
  ["bridal wear", "Bridal"],
  ["casual", "Casual Wear"],
  ["casual wear", "Casual Wear"],
  ["daily wear", "Daily Wear"],
  ["eid", "Eid Wear"],
  ["eid wear", "Eid Wear"],
  ["engagement", "Engagement"],
  ["engagement wear", "Engagement"],
  ["festive", "Festive Wear"],
  ["festive wear", "Festive Wear"],
  ["formal", "Formal Wear"],
  ["formal wear", "Formal Wear"],
  ["get together", "Get-together"],
  ["get-together", "Get-together"],
  ["mehndi", "Mehndi"],
  ["mehndi wear", "Mehndi"],
  ["office", "Office Wear"],
  ["office wear", "Office Wear"],
  ["party", "Party Wear"],
  ["party wear", "Party Wear"],
  ["reception", "Reception"],
  ["reception wear", "Reception"],
  ["school", "School Wear"],
  ["school wear", "School Wear"],
  ["university", "University Wear"],
  ["university wear", "University Wear"],
  ["wedding", "Wedding Guest"],
  ["wedding guest", "Wedding Guest"],
  ["wedding guest wear", "Wedding Guest"],
]);

const SEASONS = new Map([
  ["all season", "All Season"],
  ["all seasons", "All Season"],
  ["autumn", "Autumn"],
  ["fall", "Autumn"],
  ["spring", "Spring"],
  ["summer", "Summer"],
  ["winter", "Winter"],
]);

const WARM_WEATHER_FABRICS = /\b(?:lawn|cotton|cambric|voile|linen)\b/i;
const COLD_WEATHER_FABRICS = /\b(?:khaddar|karandi|velvet|wool|pashmina)\b/i;

function stripHtml(value) {
  return String(value || "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanText(value, maxLength = 255) {
  if (typeof value !== "string") return null;
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned && cleaned.length <= maxLength ? cleaned : null;
}

function containsFact(sourceText, value) {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(sourceText);
}

function verifiedFabric(value, sourceText) {
  const cleaned = cleanText(value, 80);
  return cleaned && containsFact(sourceText, cleaned) ? cleaned : null;
}

function canonicalList(value, allowedValues, maxItems) {
  const values = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  const normalized = [];
  for (const item of values) {
    if (typeof item !== "string") continue;
    const key = item.toLowerCase().replace(/[_\s]+/g, " ").trim();
    const canonical = allowedValues.get(key);
    if (canonical && !normalized.includes(canonical)) normalized.push(canonical);
    if (normalized.length >= maxItems) break;
  }
  return normalized;
}

function deriveStitchingType(sourceText) {
  if (/\bun[\s-]?stitched\b/i.test(sourceText)) return "Unstitched";
  if (/\b(?:ready[\s-]?to[\s-]?wear|ready[\s-]?made|pre[\s-]?stitched)\b/i.test(sourceText)) {
    return "Ready to Wear";
  }
  if (/\b(?:fit\s*size|sizes?\s+(?:available|from)|available\s+in\s+sizes?)\b/i.test(sourceText)) {
    return "Ready to Wear";
  }
  if (/\bstitch(?:ed|ing)\b/i.test(sourceText)) return "Stitched";
  return null;
}

function derivePieceCount(sourceText) {
  const numberWords = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
  };
  const explicit = sourceText.match(
    /\b(one|two|three|four|five|six|\d+)[\s-]*(?:piece|pieces|pc|pcs)\b/i,
  );
  if (explicit) {
    const count = numberWords[explicit[1].toLowerCase()] || Number(explicit[1]);
    if (Number.isInteger(count) && count >= 1 && count <= 12) return count;
  }

  const components = new Set();
  if (/\b(?:shirt|kurti|kurta|kameez|top)\b/i.test(sourceText)) components.add("top");
  if (/\bdupatta\b/i.test(sourceText)) components.add("dupatta");
  if (/\b(?:trouser|trousers|pant|pants|shalwar|salwar)\b/i.test(sourceText)) components.add("bottom");
  return components.size >= 2 ? components.size : null;
}

function extractTitleYear(title, currentYear) {
  const matches = String(title || "").match(/\b(?:19|20)\d{2}\b/g) || [];
  return matches
    .map(Number)
    .find((year) => year >= 1900 && year <= currentYear + 1) || null;
}

function getPakistanProcessingDate(date = new Date()) {
  const month = new Intl.DateTimeFormat("en", {
    month: "long",
    timeZone: "Asia/Karachi",
  }).format(date);
  const year = Number(new Intl.DateTimeFormat("en", {
    year: "numeric",
    timeZone: "Asia/Karachi",
  }).format(date));
  return { month, year };
}

function normalizeProductMetafields(raw, { product = {}, currentYear = getPakistanProcessingDate().year } = {}) {
  const sourceText = stripHtml([
    product.title,
    product.originalDescriptionHtml || product.descriptionHtml,
  ].join(" ")).toLowerCase();
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};

  const shirtFabric = verifiedFabric(input.shirt_fabric, sourceText);
  const dupattaFabric = verifiedFabric(input.dupatta_fabric, sourceText);
  const trouserFabric = verifiedFabric(input.trouser_fabric, sourceText);
  const fabric = verifiedFabric(input.fabric, sourceText) || shirtFabric ||
    (dupattaFabric && dupattaFabric === trouserFabric ? dupattaFabric : null);
  const dominantFabric = fabric || shirtFabric || dupattaFabric || trouserFabric || "";

  let season = canonicalList(input.season, SEASONS, 3);
  if (WARM_WEATHER_FABRICS.test(dominantFabric)) season = ["Summer"];
  else if (COLD_WEATHER_FABRICS.test(dominantFabric)) season = ["Winter"];

  const occasion = canonicalList(input.occasion, OCCASIONS, 5);
  const safeOccasions = occasion.filter((value) => !/indoor|outdoor/i.test(value));
  const mainSeason = season[0] || "";
  const collectionFabric = dominantFabric;
  const collectionName = mainSeason && collectionFabric
    ? `${mainSeason} ${collectionFabric}`.slice(0, 255)
    : null;

  return {
    fabric,
    occasion: safeOccasions,
    season,
    stitching_type: deriveStitchingType(sourceText),
    piece_count: derivePieceCount(sourceText),
    shirt_fabric: shirtFabric,
    dupatta_fabric: dupattaFabric,
    trouser_fabric: trouserFabric,
    outfit_type: cleanText(input.outfit_type, 100),
    collection_name: collectionName || null,
    collection_year: extractTitleYear(product.title, currentYear) || currentYear,
  };
}

module.exports = {
  PRODUCT_METAFIELD_DEFINITIONS,
  getPakistanProcessingDate,
  normalizeProductMetafields,
};
