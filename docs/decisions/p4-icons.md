# P4a: Cloud icon kits, terms per provider

Read 2026-09-30. This is an engineer's reading of public terms, **not legal advice**. Items marked *unverified* could not be confirmed from a primary source this session. Extends `p1-aws-icons.md` (AWS, 2026-09-29).

## Summary

| Provider | Diagrams allowed | Redistribute inside a tool | Kit has licence file | Recommendation |
|---|---|---|---|---|
| AWS | Yes ("create architecture diagrams") | No grant found; site terms forbid | No | User-import only |
| Google Cloud | Likely yes (only secondary quote; primary page silent) | No grant found | No | User-import only |
| Azure | Yes (explicit) | Only "for the permitted use"; a bundled tool is not clearly that | Yes (`Microsoft_Terms_of_Use.pdf`) | User-import only |
| Cloudflare | Logos: written permission needed, except Web Badges | No | Not in kit | User-import only; ship no Cloudflare logo |

Overall recommendation: matches Open Decision 1 of the phase 4 plan. **Ship no vendor artwork. Users import the kit they downloaded themselves.** Nothing found grants a third party the right to embed the files in its own software.

## AWS Architecture Icons

- URL: https://aws.amazon.com/architecture/icons/ (read 2026-09-30); terms https://aws.amazon.com/terms/ and https://aws.amazon.com/trademark-guidelines/ (read 2026-09-29, see `p1-aws-icons.md` for full quotes).
- Quotes: "We allow customers and partners to use these toolkits and assets to create architecture diagrams." Icons can go in "materials like whitepapers, presentations, data sheets, and posters." Site terms: the licence "does not include any resale or commercial use of the AWS Site or its contents; any derivative use". Trademark guidelines s15: "In most cases, AWS does not provide licenses or other authorization for use of AWS content in third party publications".
- Use in diagrams: yes. Redistribution or bundling in a tool: no grant found. Attribution wording: none prescribed on the page.
- Brand rules: trademark guidelines s10 forbids imitating AWS "look and feel ... product icons". Recolour, distortion and minimum size rules: not found on the page. *unverified* whether the PPTX toolkit carries such guidance.
- Download: page (2026-09-30) offers a PPTX toolkit and an icon package, both dated 07312026; releases are quarterly (end Jan, Apr, Jul). No terms file in the zip (checked 2026-09-29).
- Folder/file naming: from the 2026-09-29 inspection, files are named like `Arch_AWS-License-Manager_<size>.svg`, plus PNGs and `__MACOSX`/`.DS_Store` debris; 8,426 entries. Full tree layout (`Architecture-Service-Icons_<date>/Arch_<Category>/<size>/`, `Resource-Icons_*`, `Category-Icons_*`, `Architecture-Group-Icons_*`) is from memory, *unverified* for the current kit; the adapter must be checked against the real kit.
- Recommendation: **user-import**. Get written permission from trademarks@amazon.com if bundling is ever wanted.

## Google Cloud icons

- URL: https://cloud.google.com/icons (read 2026-09-30, raw HTML). Linked terms: "Site terms" https://policies.google.com/terms and "Google Cloud terms" https://cloud.google.com/product-terms. Overview PDF: https://services.google.com/fh/files/misc/google-cloud-product-icons.pdf (banner "Updated: May 2026", footer "Proprietary & Confidential").
- The icons page itself contains **no permitted-use sentence**; it only links generic site and product terms. Nothing verbatim about diagrams, redistribution or attribution was found on the page or in the PDF.
- Secondary claim only (web search summary, quoted text not located on a Google page): "Product logos contained in this icon library may be used freely and without permission to accurately reference Google's technology and tools, for instance in books or architecture diagrams." *unverified* against a primary source; older versions of the icon deck may have carried it.
- Use in diagrams: probably yes, but not verified on the current page. Redistribution/bundling: no grant found. The zips contain no licence or terms file (checked). Another project (cloudburrow issue 684) reached the same finding: "Neither download contains a licence or terms file."
- Attribution wording, recolour, distortion, minimum size: none found. Google's general brand guidance is at https://about.google/brand-resource-center/ (not read in depth, *unverified*). The PDF describes the icon system (4-colour core icons, 2-colour category icons) and says the old 2-tone blue icons are being deprecated.
- Downloads (all SVG + PNG): `core-products-icons.zip` (19 SVG), `category-icons.zip` (26 SVG, one `.ai` file), `google-cloud-legacy-icons.zip` (not opened), all under https://services.google.com/fh/files/misc/. Since early 2025 the set was cut from about 250 unique icons to about 40.
- Folder/file naming (verified from the two zips): `Unique Icons/<Product>/{SVG,PNG}/<Product>-512-color[-rgb].(svg|png)`, e.g. `Unique Icons/Cloud Storage/SVG/Cloud_Storage-512-color.svg`; `Category Icons/<Category>/{SVG,PNG}/<Category>-512-color.svg`, e.g. `Category Icons/AI _ Machine Learning/SVG/AIMachineLearning-512-color.svg`. Folder names contain spaces and `_` for `/`; `.DS_Store` files throughout. Many products map to a shared category icon, so an adapter needs a product-to-category table (the PDF lists it).
- Recommendation: **user-import**.

## Microsoft Azure architecture icons

- URL: https://learn.microsoft.com/en-us/azure/architecture/icons/ (read 2026-09-30; page metadata `ms.date` 2026-07-09). Kit: https://arch-center.azureedge.net/icons/Azure_Public_Service_Icons_V24.zip (downloaded 2026-09-30, HTTP 200; the azureedge host may be retired later, *unverified*).
- Quote (page and identical text in the kit's `Microsoft_Terms_of_Use.pdf`): "Microsoft permits the use of these icons in architectural diagrams, training materials, or documentation. You can copy, distribute, and display the icons only for the permitted use unless granted explicit permission by Microsoft. Microsoft reserves all other rights."
- Use in diagrams: yes, explicit. Redistribution: only "for the permitted use" (diagrams, training, documentation). Shipping the files inside a software product is not among those uses, so treat as not allowed without permission. The page has an "I agree to the above terms" gate before download.
- Attribution: no wording required. Do: "we recommend including the product name somewhere close to the icon". The FAQ in the kit: "the full name of the service should always appear near the icon, but not so close that it looks like it's overlapping the icon."
- Brand rules (page): "Don't crop, flip, or rotate icons." "Don't distort or change icon shape in any way." "Don't use Microsoft product icons to represent your product or service." "Use the icons as they would appear within Azure." Resize is allowed (SVG). Minimum size: none found. Recolour: not named, but "change icon shape in any way" plus "as they would appear within Azure" implies no recolour. *unverified* explicit ruling.
- Format: SVG only, no Visio stencils ("There are no plans to provide these icons as Visio stencils.").
- Folder/file naming (verified): `Azure_Public_Service_Icons/Icons/<category>/<5-digit id>-icon-service-<Name-With-Hyphens>.svg`, e.g. `Icons/ai + machine learning/00031-icon-service-Genomics.svg`. 714 entries incl. about 19 category folders with lowercase names and spaces/`+` (ai + machine learning, analytics, app services, compute, containers, databases, devops, general, identity, integration, iot, management + governance, monitor, networking, security, storage, web, other, new icons, ...). Some icons appear in more than one folder (same id in `identity/` and `other/`), and `Azure_Icons_FAQ.pdf` and `Microsoft_Terms_of_Use.pdf` sit at the root. Dedupe by id in the adapter.
- Recommendation: **user-import**. The kit's terms explicitly limit distribution to the permitted use, so bundling is the riskiest of the four to guess at. Plan text said "Azure wording from memory"; that is now replaced by these verified quotes.

## Cloudflare brand and logo assets

- URLs (read 2026-09-30): https://www.cloudflare.com/trademark/ (no effective date shown), press kit https://www.cloudflare.com/press-kit/, logo zip via https://www.cloudflare.com/logo/ (redirects to a `Logos.zip` on cf-assets.www.cloudflare.com).
- Quotes: "You are permitted to use Cloudflare trademarks in word form only (word marks, not logos) to identify Cloudflare products or services". "Use of the Cloudflare logos (other than the use of Web Badges described below) requires our written permission." "You may not modify Cloudflare trademarks, abbreviate them, or combine them with any other symbols, words, or images". "Use of Cloudflare trademarks and logos is prohibited, unless expressly authorized under these guidelines or you have first obtained written permission from Cloudflare".
- Use in diagrams: word marks (text) yes. Logos: written permission, except Web Badges for customers' own sites. Redistribution or bundling of logos: no.
- Attribution wording (for word marks): "Cloudflare, the Cloudflare logo, and Cloudflare Workers are trademarks and/or registered trademarks of Cloudflare, Inc. in the United States and other jurisdictions." Placed at the bottom of the first page where a mark is used. Also: do not use as verb, always capitalised, use "Cloudflare, Inc." on first company reference, must not be built into your own product, service, logo or company names.
- Brand rules: no modification or recolouring beyond approved variations (full colour, white, black; the latter list is from search results, *unverified* on a primary page). Distortion and minimum size: not found.
- Download/naming: the logo zip is tiny (4 entries: `CF Logo 2.jpg`, `CF-Logo 1.png`, plus `__MACOSX`), no SVG, no terms file. **Cloudflare publishes no architecture-diagram icon kit that we found.** Third-party sites (cloudflareicons.com, GitHub `kyouheicf/cf-icons`) redistribute icons extracted from Cloudflare docs or npm packages; whether they are authorised is *unverified*, and they are not a licence source. A search summary calling cloudflareicons.com "official" was not confirmed.
- Recommendation: **user-import for any Cloudflare artwork, and ship no Cloudflare logo.** A text label "Cloudflare" is fine. The `cloudflare` adapter should be treated as generic import (user picks SVGs), with no fixed kit layout.

## Consequences for adapter design (4a-3)

- Zip and folder layouts differ, and all contain junk (`__MACOSX`, `.DS_Store`, `.ai`, PDFs): filter to `.svg` (and `.png` fallback) and ignore the rest.
- Derive name and category from path, per provider: AWS `Arch_<Name>_<size>.svg` with parent folders; GCP `<Product>-512-color.svg` under `Unique Icons/` or `Category Icons/`; Azure `<id>-icon-service-<Name>.svg` under a category folder; Cloudflare and generic: file name only.
- Azure duplicates across folders, GCP shared category icons, AWS multiple sizes per icon: pick one size (largest SVG), dedupe by name.
- Never recolour, crop, flip, rotate or distort (Azure explicit, others implied). Show the service name next to the icon (Azure explicit). Record kit date and origin per pack (AWS 07312026, GCP May 2026 PDF, Azure V24 July 2026).
- Palette note per pack should say the artwork belongs to the vendor and is used under the vendor's terms; do not add licence claims of our own.

## Open items

1. Google Cloud: no primary permitted-use text found; check https://cloud.google.com/icons in a browser for a FAQ not present in the raw HTML, and the Google brand resource centre.
2. AWS PPTX toolkit and Azure page for any minimum size or recolour rule: not checked beyond quotes above.
3. Cloudflare: check for an approved variations page and whether any diagram icon set is officially offered; contact press@cloudflare.com if needed.
4. Real-kit layout for AWS to be re-verified when the adapter is written (kit changes quarterly).
