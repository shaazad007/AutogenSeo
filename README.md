# Shopify Cloth AI Automation

Aap ke Shopify store ke purane ~80,000 products ki title, description, meta
description, tags aur image alt text ko Google Gemini AI se roz thora-thora
(default: 1,000/din) khud behtar karne wala system. Sirf aap ke apne store
ke liye — koi embedded app, koi public OAuth login screen nahi.

---

## Pehle yeh samajh lein

- GitHub Actions har din chaar martaba (taqreeban har 6 ghantay) nayi aur baqi unprocessed products ko live update karta hai — aap ka laptop band ho tab bhi.
- Fabric ka naam image se nahi gharha jata — sirf agar purani title/description mein pehle se ho, tabhi.
- Designer aur model/celebrity ke naam sirf `designers.json` / `models.json` se aate hain — AI kabhi andaza nahi lagata.
- Draft product ka URL handle AI-generated title se banta hai, aur verified SKU/code handle ke aakhir mein ek hi baar aata hai. Active products ke handles nahi badalte.
- Har product ki purani description apne-aap ek metafield mein backup ho jati hai, isliye wapas bhi jaya ja sakta hai.
- **`preview` mode se hamesha shuru karein** — yeh sirf `/preview` folder mein files likhta hai, Shopify mein kuch nahi badalta.

### Optional live Design Profile writes

The four daily scheduled runs use `live` mode and create the product description, SEO content, tags, alt text and configured metafields. They process untagged draft products first, then active products, prioritizing the newest Shopify publish dates within each status; the configured `daily_cap` still limits the number updated each Pakistan day. A draft stays Draft while its title, handle, description, SEO, category, tags, alt text and configured metafields are processed. Only at the final step, after those updates finish, it is set to Active and tagged `ai-done` in Shopify. Uncategorized products receive Shopify's `Apparel & Accessories > Clothing > Dresses` category; an existing category is preserved. For draft products, the AI creates a Shopify product title using the Blogger guide title rules: vendor, verified colour/fabric/type, with no product code in the title. The Shopify URL handle is built from that generated title, with the verified product code/SKU appended once at the end. Active product titles and handles remain unchanged. If a draft lacks a verified vendor or product code, its title and handle stay unchanged. Profile-only backfill remains available as a manual mode.

Normal live and queue-worker runs also write `custom.custom_ai_design` only when the repository Actions variable `AI_DESIGN_PROFILE_LIVE_ENABLED` is exactly `true`. It defaults to off when unset; description processing continues while it is off. To enable profile writing, open **Settings → Secrets and variables → Actions → Variables**, add `AI_DESIGN_PROFILE_LIVE_ENABLED=true`, and save. To roll back, set it to `false` or remove the variable.

Collection brand names are accepted only from `brand_collection_handles` in `config.json`; this is an explicit allow-list of Shopify collection handles. Unlisted sale/category collections are ignored and Shopify vendor is used as fallback. Leave the list empty to use vendor for brand facts.

### Product detail metafields

Live processing also writes these existing product definitions in the `custom` namespace. Their Shopify definitions must exist with the listed types; the worker checks the definitions before writing and reports missing or incompatible definitions instead of silently changing them.

Before a live product update, `custom.old_detail` is refreshed with a Shopify `rich_text_field` snapshot of the product's current title, description, SEO title/description, handle, and tags. Description HTML is rendered as readable text in the rich-text value. Each new processing attempt replaces this snapshot with the latest pre-update state; preview shows the snapshot but does not write it.

The Shopify product description includes self-contained English/Roman Urdu tabs, with English selected by default. Each product description includes its own scoped CSS and uses radio inputs for switching without JavaScript. The same AI pass also produces the Roman Urdu version separately and live processing writes it to the existing Product `custom.roman_urdu_description` (`rich_text_field`) metafield. The definition must exist with that exact owner and type; incompatible or missing definitions fail the product before its main description is updated. Preview shows both versions and performs no Shopify writes.

Descriptions aim for 300–400 English words, not counting the FAQ section, but remain shorter when the verified text and image cannot support more detail. The English tab uses a natural visual heading, a `Fabric & Specifications` table, practical tailoring/styling bullets, and product-specific FAQs. The Roman Urdu tab contains the full translated visual, fabric/component, cutting/tailoring detail and Roman Urdu FAQs, without repeating the English table. Image observations can enrich visible design details; fabric, included components, lengths, breathability, fit, care, and other non-visible specifications must come from verified product text.

| Metafield | Shopify type | Value rules |
|---|---|---|
| `custom.fabric` | Single line text | Main fabric, verified from title/original description |
| `custom.occasion` | List of single line text | Supported event/wear labels; never Indoor/Outdoor or guessed from a staged background |
| `custom.season` | List of single line text | AI visual suitability, dominant verified fabric, and Shopify publish season; processing month is a weak tie-breaker |
| `custom.stitching_type` | Single line text | Explicit title/description wording only |
| `custom.piece_count` | Integer | Explicit count or clearly named components in title/description; never image-counted |
| `custom.shirt_fabric` | Single line text | Verified description/title |
| `custom.dupatta_fabric` | Single line text | Verified description/title |
| `custom.trouser_fabric` | Single line text | Verified description/title |
| `custom.outfit_type` | Single line text | Garment type from image plus supported component details |
| `custom.collection_name` | Single line text | Shopify vendor/brand followed by `Collection`, e.g. `Khaadi Collection`; not Shopify collection membership |
| `custom.collection_year` | Single line text | Plain four-digit year, e.g. `2026`; title year or current Pakistan year |

Preview mode includes the normalized values in each preview file and does not write them to Shopify. Live mode writes the values during the same AI product pass; no second image-analysis request is made. Unverified single-value fields are left untouched rather than populated with guesses.

### Product content specification

The AI Vision, Design Profile, editorial description, factual SEO metadata, semantic HTML, and preview requirements are documented in the [AI Vision + SEO Product Content Master Spec](docs/AUTOGENSEO_AI_VISION_SEO_PRODUCT_CONTENT_MASTER_SPEC.md).

---

## Setup — Step by Step

### A) Gemini API Key

1. [aistudio.google.com](https://aistudio.google.com) par apne Google account se login karein.
2. **"Get API Key"** par click karke key copy karein.

### B) Shopify Custom App banana (Client Credentials tareeqa — koi OAuth popup nahi)

1. Shopify Admin → **Settings → Apps and sales channels → Develop apps** → **Create an app**.
2. Configuration mein scopes dein: `read_products`, `write_products` (image alt text ke liye zaroorat pare to `write_files`/`write_media` bhi).
3. **Client credentials** section se **Client ID** aur **Client Secret** copy karein.
4. App ko apne hi store par install karein (Distribution: yeh pehle se aap ke store ke liye hi hota hai).

> Code har baar in dono se khud access token bana leta hai (`grant_type=client_credentials`) — isme koi browser "Authorize this app?" wali screen nahi aati, yeh server-to-server hai.

### C) GitHub par Repo banana

1. [github.com](https://github.com) par free account banayein.
2. **New repository** → naam `shopify-cloth-ai`, **Public** chunein (free minutes zyada milte hain).
3. Yeh sare files (jo aap ko mile hain) us repo mein upload kar dein — folder structure bilkul waise hi rakhein (zip ko pehle extract karke, folder/files upload karein — zip file ko waise hi upload na karein).
4. **Settings → Secrets and variables → Actions → New repository secret** — yeh 4 secrets banayein:

   | Name | Value |
   |---|---|
   | `SHOPIFY_STORE` | `aapkastore.myshopify.com` |
   | `SHOPIFY_CLIENT_ID` | (B se) |
   | `SHOPIFY_CLIENT_SECRET` | (B se) |
   | `GEMINI_API_KEY` | (A se) |

   **Keys kabhi bhi chat mein, code mein, ya kisi file mein hardcode na karein — hamesha Secrets mein hi.**

### C.5) Groq (optional — daily throughput badhane ke liye)

Gemini ki daily quota/rate limit par system **Groq** par switch kar sakta hai — agar aap yeh key add karein:

1. [console.groq.com](https://console.groq.com) par free account banayein (credit card nahi chahiye)
2. **API Keys** section se ek key banayein
3. GitHub repo → Settings → Secrets → **New repository secret**:
   - Name: `GROQ_API_KEY`
   - Value: (Groq se mili key)

**Agar yeh secret nahi banate**, Groq skip hoga. Gemini ke baad Cloudflare configured ho to woh fallback karega; dono optional providers na hon to run quota limit par cleanly ruk jayegi aur agli scheduled run se continue hogi.

### C.6) Cloudflare Workers AI (optional — teesra image fallback)

Gemini aur Groq ki daily quota/rate limit lagne par configured Cloudflare provider current product ko continue karta hai. Cloudflare use karne ke liye:

1. Cloudflare dashboard mein Workers AI enable karein aur apna Account ID lein.
2. Workers AI ke liye API token banayein.
3. GitHub repo → **Settings → Secrets and variables → Actions** mein yeh secrets add karein:
   - `CLOUDFLARE_ACCOUNT_ID` — Cloudflare Account ID
   - `CLOUDFLARE_API_TOKEN` — Workers AI API token

Router Gemini → Groq → Cloudflare order mein chalta hai. Dono Cloudflare secrets hon tabhi provider enable hota hai; secrets na hon to existing providers kaam karte rahenge. Default vision model `@cf/qwen/qwen3.8-27b` hai. Cloudflare ki daily free allocation khatam hone par fallback ruk sakta hai; paid plan par allocation se zyada usage bill ho sakti hai.

### D) Pehla Test

1. Repo ke **Actions** tab mein jayein. Agar **"Test"** workflow nahi dikh rahi, kuch seconds wait karein (GitHub ko nayi repo ke workflows index karne mein thora waqt lagta hai).
2. **"Test"** workflow chunein → **Run workflow** → 1-2 minute mein green ✅ tick aana chahiye. Isse pata chalega Actions chal raha hai.
3. Ab **"Auto Process Products"** workflow chunein → **Run workflow** → `mode: preview`, `limit: 10` rakhein → Run karein.
4. Run pura hone par repo ke `/preview` folder mein 10 `.txt` files ban jayengi — har ek mein nayi title, description, meta, tags, alt text. **Inhein parh kar check karein.**
5. Santusht hone ke baad, `mode: live`, `limit: 10` se ek chota asli test chalayein aur Shopify Admin mein jakar 1-2 products khud dekh lein.
6. Sab theek lage to nightly automatic run (`0 21 * * *` UTC, yani roz raat) apne-aap chalti rahegi — kuch karne ki zaroorat nahi.

---

## Rozana Progress kahan dekhein

- **GitHub → Actions tab**: har run ka pura log (kitne products hue, koi fail hua ya nahi).
- **Dashboard**: `docs/index.html` ko GitHub Pages par publish karein (repo **Settings → Pages → Source: main branch, /docs folder**) — phir ek link milega jahan professional dashboard dikhega: total progress, aaj ka batch, ETA days, live-jaisa activity log, failed items list. Isse kholne se pehle `docs/index.html` mein `GITHUB_REPO` constant apne asli `username/repo` se badal dein.
- **Shopify Admin**: processed products par `ai-done` tag lag jata hai, filter karke gin sakte hain.
- `progress.json` aur `failed.csv` (`docs/` folder ke andar) hamesha latest sthiti rakhte hain — yahan isliye hain taake GitHub Pages dashboard bhi inhein padh sake.

---

## Config Files (bezijhak GitHub par edit karein)

- **`config.json`** — AI kya detect kare (`detect`), tone rules (`extra_rules`), banned phrases, brand name/link, daily cap, delay, Gemini model names, collection filter. Doosri category (jaise electronics) ke liye bas `detect` badal dein, ya iski ek copy (`electronics-config.json`) banakar code mein select karne ki suvidha jori ja sakti hai.
- **`designers.json`** — designer ka naam, use pehchanne wale keywords (`match`), collection link, Instagram. Isme placeholder example hai — ise apne asli designers se bharein/mitayein.
- **`models.json`** — model/celebrity ka naam + Instagram, sirf yahan maujood naam hi description mein ayenge.

### Collections ka order kaise set karein

`config.json` mein `collection_filter` ek **ordered list** hai:

```json
"collection_filter": []
```

- **Khali `[]`** rakhein → poora catalog process hoga, koi particular collection-order nahi (jo bhi product ID ke hisab se mile).
- **Collection handles list mein order se daal dein** → system pehli collection ko **pura khatam** karega (ya us run ki `limit` tak pahunch jaye), tabhi doosri collection shuru hogi:
  ```json
  "collection_filter": ["new-arrivals", "eid-collection", "winter-sale"]
  ```
  Yahan pehle `new-arrivals` ke saare products hongे, phir `eid-collection`, phir `winter-sale`.

**Collection ka "handle" kahan se milega:** Shopify Admin → Products → Collections → us collection ko kholein → browser ke URL mein `.../collections/XXXXX` wala hissa hi handle hai।

---

## Folder Structure

```
shopify-cloth-ai/
├── index.js                       # entry point (preview/live mode)
├── config.json                    # editable AI prompt + settings
├── designers.json                 # designer name -> collection link, Instagram
├── models.json                    # model/celebrity name -> Instagram
├── lib/
│   ├── config.js                  # env + JSON config loader
│   ├── shopify.js                 # Shopify GraphQL client (client-credentials auth)
│   ├── analyzer.js                # Gemini vision — image -> attributes JSON
│   ├── description.js             # Gemini text — attributes -> final SEO copy
│   ├── processor.js               # batch loop, rate limiting, backup, tagging
│   └── util.js                    # retry/backoff, logging, CSV helpers
├── docs/
│   ├── index.html                 # dashboard (host via GitHub Pages)
│   ├── progress.json              # auto-updated — current status (lives here so the dashboard can read it)
│   ├── failed.csv                 # auto-updated — products that errored
│   └── last-run-log.json          # auto-updated — last run's activity log
├── preview/                       # preview-mode output yahan aata hai
└── .github/workflows/
    ├── auto-process.yml           # manual + nightly cron run
    └── test.yml                   # simple connectivity test
```

---

## Zaroori Ehtiyaat

- Hamesha `preview` mode se naya category/collection shuru karein.
- `config.json` mein `daily_cap` aur `delay_seconds` free-tier limits ke hisab se rakhein — asli limits [aistudio.google.com](https://aistudio.google.com) mein apni key ke andar zaroor verify kar lein, yeh badalti rehti hain.
- Public repo mein kabhi bhi asli keys, `.env` file, ya customer data push na karein (`.gitignore` mein `.env` pehle se excluded hai).
- Agar koi run 60 din tak na chale, GitHub public repos par scheduled workflows apne-aap band ho sakte hain — rozana commit hone wali `progress.json` ise rokti rahegi, bas repo ko puri tarah mat chorhiye.
