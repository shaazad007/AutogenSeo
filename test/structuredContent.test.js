"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  selectLayoutFamily,
  getLayoutDirective,
  renderDescriptionContent,
  renderDescriptionLanguageTabs,
} = require("../lib/styleTemplates");
const { buildMetaDescription } = require("../lib/metaTemplates");
const {
  buildCombinedPromptText,
  postProcessResult,
  sanitizeLegacyDescription,
  validateDescriptionClaims,
} = require("../lib/promptShared");

const config = {
  detect: "visible colours, embroidery, neckline, silhouette",
  extra_rules: "Use confirmed evidence only.",
  language: "English",
  brand_name: "Sara Clothes",
  banned_phrases: [],
  meta_description_min_chars: 140,
  meta_description_max_chars: 160,
};

test("layout selection is stable by product ID and varies across products", () => {
  const product = { id: "gid://shopify/Product/123", handle: "green-suit" };
  assert.deepEqual(selectLayoutFamily(product), selectLayoutFamily(product));
  const families = new Set(Array.from({ length: 20 }, (_, i) => selectLayoutFamily({ id: `product-${i}` }).id));
  assert.equal(families.size, 5);
  assert.match(getLayoutDirective(product), /deterministically/);
});

test("structured content renders semantic HTML without empty headings or unsafe markup", () => {
  const html = renderDescriptionContent({
    intro: "Green fabric with <script>alert(1)</script> visible embroidery.",
    design_summary: "Gold floral embroidery follows the front panel.",
    feature_bullets: ["V neckline", "<img src=x onerror=alert(1)>"],
  }, { id: "product-0" });
  assert.match(html, /<p>/);
  assert.match(html, /<h2>/);
  assert.match(html, /<ul><li>/);
  assert.doesNotMatch(html, /<h1|<h3|<script|<img|<h2>\s*<\/h2>/i);
  assert.equal((html.match(/<li>/g) || []).length, (html.match(/<\/li>/g) || []).length);
  assert.equal((html.match(/<ul>/g) || []).length, (html.match(/<\/ul>/g) || []).length);
});

test("structured content renders safe FAQ accordions and Roman Urdu section headings", () => {
  const english = renderDescriptionContent({
    intro: "Green organza with gold embroidery.",
    faqs: [
      { question: "Where is the embroidery?", answer: "It is visible on the front panel." },
      { question: "<script>alert(1)</script>", answer: "No unsupported claims." },
      { question: " ", answer: "ignored" },
    ],
  }, { id: "product-0" });
  const romanUrdu = renderDescriptionContent({
    intro: "Green rang ke libaas par gold karhai hai.",
    faqs: [{ question: "Karhai kahan hai?", answer: "Yeh samnay ke panel par nazar aati hai." }],
  }, { id: "product-0" }, { language: "roman-urdu" });

  assert.match(english, /<h2>Frequently Asked Questions<\/h2><details><summary>Where is the embroidery\?<\/summary>/);
  assert.doesNotMatch(english, /<script|alert\(1\)|ignored/);
  assert.match(romanUrdu, /<h2>Aksar Poochay Janay Walay Sawalat<\/h2>/);
  assert.match(romanUrdu, /Karhai kahan hai\?/);
});

test("English content renders a specification table and Roman Urdu omits that table", () => {
  const english = renderDescriptionContent({
    intro: "Plum florals create a balanced contrast.",
    design_heading: "Plum Florals with a Charcoal Contrast",
    design_summary: "The straight shirt has scattered floral sprigs.",
    tailoring_bullets: ["Check border placement before cutting.", "Plan tapered trousers within the cut."],
    specification_table: [
      { detail: "Brand", specification: "Bonanza Satrangi" },
      { detail: "Components", specification: "3-piece unstitched suit: shirt, dupatta and trouser fabric" },
      { detail: "Shirt", specification: "Printed self jacquard, 2.5 metres" },
    ],
    faqs: [{ question: "Is the outfit stitched?", answer: "No. The fabric is unstitched." }],
  }, { id: "product-table" });
  const romanUrdu = renderDescriptionContent({
    intro: "Plum rang ke floral design khubsurat contrast banate hain.",
    design_summary: "Seedhi shirt par floral sprigs hain.",
    tailoring_bullets: ["Darzi se border ki setting check karwain."],
  }, { id: "product-table" }, { language: "roman-urdu" });

  assert.match(english, /<h2>Plum Florals with a Charcoal Contrast<\/h2>/);
  assert.match(english, /<h2>Fabric &amp; Specifications<\/h2>/);
  assert.match(english, /<table><thead><tr><th>Detail<\/th><th>Specification<\/th>/);
  assert.match(english, /<td>Printed self jacquard, 2\.5 metres<\/td>/);
  assert.match(english, /<h2>Tailoring &amp; Styling Tips<\/h2>/);
  assert.doesNotMatch(romanUrdu, /<table>|Fabric &amp; Specifications/i);
  assert.match(romanUrdu, /Tailoring aur Styling Tips/);
});

test("language tabs embed scoped CSS with English selected by default", () => {
  const first = renderDescriptionLanguageTabs(
    "<p>English details.</p>",
    "<p>Roman Urdu tafseel.</p>",
    { id: "gid://shopify/Product/101" },
  );
  const second = renderDescriptionLanguageTabs(
    "<p>English details.</p>",
    "<p>Roman Urdu tafseel.</p>",
    { id: "gid://shopify/Product/202" },
  );
  const firstScope = first.match(/class="autogen-seo-language-tabs (autogen-seo-language-[a-f0-9]+)"/)[1];
  const secondScope = second.match(/class="autogen-seo-language-tabs (autogen-seo-language-[a-f0-9]+)"/)[1];

  assert.notEqual(firstScope, secondScope);
  assert.match(first, /<style>[\s\S]*:checked[\s\S]*<\/style>/);
  assert.match(first, /<input type="radio"[^>]+checked>/);
  assert.match(first, /<label[^>]*>English<\/label>/);
  assert.match(first, /<label[^>]*>Roman Urdu<\/label>/);
  assert.match(first, /English details\.<\/p><\/div>/);
  assert.match(first, /Roman Urdu tafseel\.<\/p><\/div>/);
  assert.doesNotMatch(first, /<script|javascript:/i);
  assert.equal(renderDescriptionLanguageTabs("<p>English only.</p>", "", { id: "only-en" }), "<p>English only.</p>");
});

test("claim validation removes an FAQ accordion containing unverified product claims", () => {
  const html = "<details><summary>Is this a blue silk 3-piece set?</summary>" +
    "<p>Yes, it is blue silk.</p></details>";
  const result = validateDescriptionClaims(html, {
    profile: { fabric: {}, colours: {} },
    product: { title: "Green outfit", originalDescriptionHtml: "Embroidered front." },
  });
  assert.equal(result, "");
});

test("legacy HTML fallback removes H1 and wraps orphan list items", () => {
  const html = sanitizeLegacyDescription("<h1>Product</h1><li>Visible detail</li>");
  assert.equal(html, "<h2>Product</h2><ul><li>Visible detail</li></ul>");
  assert.doesNotMatch(html, /<h1|<li>(?![\s\S]*<\/ul>)/i);
});

test("prompt requests structured content, one stable voice, and supplier rewriting", () => {
  const prompt = buildCombinedPromptText({
    promptConfig: config,
    product: { id: "1", title: "Green Organza Suit", descriptionHtml: "Supplier original wording." },
    designer: null,
    modelMatch: null,
    includeDesignProfile: true,
  });
  assert.match(prompt, /description_content/);
  assert.match(prompt, /roman_urdu_description_content/);
  assert.match(prompt, /faqs/);
  assert.match(prompt, /300-400 words/);
  assert.match(prompt, /specification_table/);
  assert.match(prompt, /Fabric &amp; Specifications|Fabric & Specifications/);
  assert.match(prompt, /Tailoring & Styling Tips|tailoring_bullets/);
  assert.match(prompt, /Do not guess whether model-worn accessories are included/i);
  assert.match(prompt, /never copy its wording/i);
  assert.match(prompt, /fashion-magazine copy/);
  assert.match(prompt, /Do not automatically add the store brand/);
});

test("prompt requests grounded Shopify product metafields in the same vision call", () => {
  const prompt = buildCombinedPromptText({
    promptConfig: config,
    product: {
      id: "1",
      title: "Lawn Shirt and Dupatta",
      vendor: "Khaadi",
      publishedAt: "2026-05-10T00:00:00Z",
      originalDescriptionHtml: "Lawn shirt with chiffon dupatta.",
    },
    designer: null,
    modelMatch: null,
  });
  assert.match(prompt, /"product_metafields"/);
  assert.match(prompt, /Never identify fabric from an image/);
  assert.match(prompt, /Do not use Indoor or Outdoor/);
  assert.match(prompt, /shirt \+ dupatta = 2/);
  assert.match(prompt, /Shopify publish date: May 2026/);
  assert.match(prompt, /current processing month .*only a weak tie-breaker/i);
  assert.match(prompt, /exactly "\{Vendor\} Collection"/);
  assert.match(prompt, /"collection_year": "\d{4}"/);
});

test("meta description is factual and never falls back to the store brand", () => {
  const first = buildMetaDescription({ title: "Embroidered Lawn Suit", detail: "gold floral embroidery", fallbackBrand: "Sara Clothes" });
  const second = buildMetaDescription({ title: "Embroidered Lawn Suit", detail: "gold floral embroidery", fallbackBrand: "Sara Clothes" });
  assert.equal(first, second);
  assert.match(first, /Embroidered Lawn Suit/);
  assert.match(first, /gold floral embroidery/);
  assert.doesNotMatch(first, /Sara Clothes|shipped|premium quality|must-have|stunning/i);
});

test("post-processing renders structured content and strips store name from alt text", () => {
  const result = postProcessResult({
    description_content: {
      intro: "Green with gold embroidery.",
      faqs: [{ question: "Where is the work?", answer: "On the front panel." }],
    },
    roman_urdu_description_content: {
      intro: "Green rang ke sath gold karhai.",
      faqs: [{ question: "Kaam kahan hai?", answer: "Samnay ke panel par." }],
    },
    key_visual_detail: "gold embroidery",
    tags: [],
    image_alt_text: "Green suit by Sara Clothes",
  }, {
    promptConfig: config,
    product: { id: "1", title: "Green Embroidered Suit" },
    designer: null,
    modelMatch: null,
  });
  assert.match(result.description_html, /<p>Green with gold embroidery\.<\/p>/);
  assert.match(result.description_html, /<details><summary>Where is the work\?/);
  assert.match(result.description_html, /<style>/);
  assert.match(result.description_html, /<label[^>]*>English<\/label>/);
  assert.match(result.description_html, /<label[^>]*>Roman Urdu<\/label>/);
  assert.match(result.roman_urdu_description_html, /Green rang ke sath gold karhai/);
  assert.match(result.roman_urdu_description_html, /<details><summary>Kaam kahan hai\?/);
  assert.doesNotMatch(result.description_html + result.roman_urdu_description_html + result.image_alt_text + result.meta_description, /Sara Clothes/i);
});
