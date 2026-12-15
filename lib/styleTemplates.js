"use strict";

const crypto = require("node:crypto");

const LAYOUT_FAMILIES = [
  { id: "design-first", headings: ["Design & Embroidery", "Product Details", "Styling Notes"] },
  { id: "craft-first", headings: ["Craft Details", "Fabric & Components", "Finishing Details"] },
  { id: "colour-first", headings: ["Colour, Print & Craft", "Product Details"] },
  { id: "silhouette-first", headings: ["Silhouette & Details", "Dupatta & Trouser"] },
  { id: "compact-catalog", headings: ["Key Details", "Design Notes"] },
];

const ROMAN_URDU_HEADINGS = {
  "Design & Embroidery": "Design aur Karhai",
  "Product Details": "Product ki Tafseel",
  "Styling Notes": "Styling ki Tafseel",
  "Craft Details": "Karhai aur Kaam",
  "Fabric & Components": "Kapra aur Shamil Hissay",
  "Finishing Details": "Finishing ki Tafseel",
  "Colour, Print & Craft": "Rang, Print aur Kaam",
  "Silhouette & Details": "Cut aur Design ki Tafseel",
  "Dupatta & Trouser": "Dupatta aur Trouser",
  "Key Details": "Aham Tafseel",
  "Design Notes": "Design ki Tafseel",
  "Frequently Asked Questions": "Aksar Poochay Janay Walay Sawalat",
};

function selectLayoutFamily(product = {}) {
  const stableKey = String(product.id || product.handle || product.title || "product");
  const digest = crypto.createHash("sha256").update(stableKey).digest();
  return LAYOUT_FAMILIES[digest.readUInt32BE(0) % LAYOUT_FAMILIES.length];
}

function getLayoutDirective(product = {}) {
  const layout = selectLayoutFamily(product);
  return `Use the ${layout.id} layout family, selected deterministically for this product. Use only these optional H2 sections when their content exists: ${layout.headings.join("; ")}.`;
}

function renderDescriptionContent(content = {}, product = {}, { language = "en" } = {}) {
  const sections = [];
  const intro = safeText(content.intro);
  const design = safeText(content.design_summary);
  const visual = safeText(content.visual_details);
  const fabric = safeText(content.fabric_components);
  const styling = safeText(content.styling_note);
  const featureBullets = safeList(content.feature_bullets);
  const componentBullets = safeList(content.component_bullets);
  const tailoringBullets = safeList(content.tailoring_bullets);
  const specificationTable = safeTable(content.specification_table);
  const faqs = safeFaqs(content.faqs);
  const paragraph = (value) => value ? `<p>${escapeHtml(value)}</p>` : "";
  const heading = (name, body) => body
    ? `<h2>${escapeHtml(language === "roman-urdu" ? ROMAN_URDU_HEADINGS[name] || name : name)}</h2>${body}`
    : "";
  const list = (items) => items.length ? `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>` : "";
  const faqSection = faqs.length
    ? `${heading("Frequently Asked Questions", faqs.map(({ question, answer }) =>
      `<details><summary>${escapeHtml(question)}</summary><p>${escapeHtml(answer)}</p></details>`,
    ).join(""))}`
    : "";

  if (intro) sections.push(paragraph(intro));
  if (language !== "roman-urdu") {
    const overviewHeading = safeText(content.design_heading) ||
      "Design & Visual Details";
    sections.push(heading(
      overviewHeading,
      paragraph(design || visual),
    ));
  } else if (design || visual) {
    sections.push(heading("Design aur Visual Tafseel", paragraph(design || visual)));
  }

  if (language !== "roman-urdu" && specificationTable.length) {
    const rows = specificationTable.map(({ detail, specification }) =>
      `<tr><td>${escapeHtml(detail)}</td><td>${escapeHtml(specification)}</td></tr>`,
    ).join("");
    sections.push(
      `<h2>Fabric &amp; Specifications</h2>` +
      `<table><thead><tr><th>Detail</th><th>Specification</th></tr></thead><tbody>${rows}</tbody></table>`,
    );
  } else if (language !== "roman-urdu" && (fabric || componentBullets.length)) {
    sections.push(
      heading("Fabric & Components", paragraph(fabric) + list(componentBullets)),
    );
  }

  const tailoring = tailoringBullets.length
    ? tailoringBullets
    : styling
      ? [styling]
      : featureBullets;
  if (tailoring.length) {
    sections.push(heading(
      language === "roman-urdu" ? "Tailoring aur Styling Tips" : "Tailoring & Styling Tips",
      list(tailoring),
    ));
  }
  if (faqSection) sections.push(faqSection);

  return sections.filter(Boolean).join("\n");
}

function renderDescriptionLanguageTabs(englishHtml, romanUrduHtml, product = {}) {
  if (!englishHtml || !romanUrduHtml) return englishHtml || "";

  const stableKey = String(product.id || product.handle || product.title || "product");
  const suffix = crypto.createHash("sha256").update(stableKey).digest("hex").slice(0, 12);
  const scope = `autogen-seo-language-${suffix}`;
  const englishId = `${scope}-english`;
  const romanUrduId = `${scope}-roman-urdu`;
  const englishPanelId = `${englishId}-panel`;
  const romanUrduPanelId = `${romanUrduId}-panel`;
  const css = `
<style>
.${scope} { margin: 0; }
.${scope} > input[type="radio"] {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
.${scope} .autogen-seo-language-tabs__controls {
  display: flex;
  gap: 0.5rem;
  margin: 0 0 1rem;
  border-bottom: 1px solid currentColor;
}
.${scope} .autogen-seo-language-tabs__controls label {
  padding: 0.6rem 1rem;
  border-bottom: 2px solid transparent;
  cursor: pointer;
  font: inherit;
}
.${scope} .autogen-seo-language-tabs__panel { display: none; }
.${scope} table {
  width: 100%;
  border-collapse: collapse;
  margin: 0 0 1.25rem;
}
.${scope} th,
.${scope} td {
  border: 1px solid currentColor;
  padding: 0.65rem 0.8rem;
  text-align: left;
  vertical-align: top;
}
.${scope} th { font-weight: 600; }
.${scope} #${englishId}:checked ~ .autogen-seo-language-tabs__controls label[for="${englishId}"],
.${scope} #${romanUrduId}:checked ~ .autogen-seo-language-tabs__controls label[for="${romanUrduId}"] {
  border-bottom-color: currentColor;
  font-weight: 600;
}
.${scope} #${englishId}:checked ~ .autogen-seo-language-tabs__panels #${englishPanelId},
.${scope} #${romanUrduId}:checked ~ .autogen-seo-language-tabs__panels #${romanUrduPanelId} {
  display: block;
}
.${scope} #${englishId}:focus-visible ~ .autogen-seo-language-tabs__controls label[for="${englishId}"],
.${scope} #${romanUrduId}:focus-visible ~ .autogen-seo-language-tabs__controls label[for="${romanUrduId}"] {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}
</style>`;

  return `${css}
<div class="autogen-seo-language-tabs ${scope}" role="radiogroup" aria-label="Product description language">
  <input type="radio" id="${englishId}" name="${scope}" aria-controls="${englishPanelId}" checked>
  <input type="radio" id="${romanUrduId}" name="${scope}" aria-controls="${romanUrduPanelId}">
  <div class="autogen-seo-language-tabs__controls">
    <label for="${englishId}">English</label>
    <label for="${romanUrduId}">Roman Urdu</label>
  </div>
  <div class="autogen-seo-language-tabs__panels">
    <div class="autogen-seo-language-tabs__panel" id="${englishPanelId}" role="region" aria-label="English product description">${englishHtml}</div>
    <div class="autogen-seo-language-tabs__panel" id="${romanUrduPanelId}" role="region" aria-label="Roman Urdu product description">${romanUrduHtml}</div>
  </div>
</div>`;
}

function safeText(value) {
  return typeof value === "string"
    ? value.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
      .replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()
    : "";
}

function safeList(value) {
  return Array.isArray(value) ? value.map(safeText).filter(Boolean).slice(0, 12) : [];
}

function safeFaqs(value) {
  return Array.isArray(value)
    ? value.slice(0, 5).map((item) => ({
      question: safeText(item && item.question),
      answer: safeText(item && item.answer),
    })).filter((item) => item.question && item.answer)
    : [];
}

function safeTable(value) {
  return Array.isArray(value)
    ? value.slice(0, 12).map((row) => ({
      detail: safeText(row && row.detail),
      specification: safeText(row && row.specification),
    })).filter((row) => row.detail && row.specification)
    : [];
}

function escapeHtml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

module.exports = {
  LAYOUT_FAMILIES,
  selectLayoutFamily,
  getLayoutDirective,
  renderDescriptionContent,
  renderDescriptionLanguageTabs,
};
