"use strict";

const MAX_RICH_TEXT_BYTES = 64 * 1024;

function decodeCodePoint(value, radix = 10) {
  const codePoint = parseInt(value, radix);
  if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff ||
      (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
    return "\uFFFD";
  }
  return String.fromCodePoint(codePoint);
}

function decodeHtmlEntities(value) {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => decodeCodePoint(code))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => decodeCodePoint(code, 16));
}

function htmlToPlainText(value) {
  return decodeHtmlEntities(String(value || "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|h[1-6]|blockquote|tr|summary)>/gi, "\n")
    .replace(/<[^>]*>/g, " "))
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function textNode(value, bold = false) {
  return bold
    ? { type: "text", value, bold: true }
    : { type: "text", value };
}

function buildOldDetailRichText(product = {}) {
  const seo = product.seo || {};
  const fields = [
    ["Title", product.title],
    ["Description", htmlToPlainText(product.descriptionHtml)],
    ["Meta title", seo.title],
    ["Meta description", seo.description],
    ["Handle", product.handle],
    ["Tags", Array.isArray(product.tags) ? product.tags.join(", ") : ""],
  ];
  const children = [];

  for (const [label, rawValue] of fields) {
    const value = typeof rawValue === "string" ? rawValue.trim() : "";
    const lines = (value || "(empty)").split(/\n+/);
    lines.forEach((line, index) => {
      children.push({
        type: "paragraph",
        children: index === 0
          ? [textNode(`${label}: `, true), textNode(line)]
          : [textNode(line)],
      });
    });
  }

  const document = { type: "root", children };
  const serialized = JSON.stringify(document);
  if (Buffer.byteLength(serialized, "utf8") > MAX_RICH_TEXT_BYTES) {
    throw new Error(
      `custom.old_detail snapshot exceeds Shopify's ${MAX_RICH_TEXT_BYTES}-byte rich-text limit.`,
    );
  }
  return serialized;
}

module.exports = { buildOldDetailRichText, htmlToPlainText };
