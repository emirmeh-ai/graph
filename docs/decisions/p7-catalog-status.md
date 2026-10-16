# P7 icons and catalog: status

Branch `feature/p7-catalog-compare` (plan: `docs/plans/2026-10-16-gravelgraph-parity-gaps.md`, phase P7). **No official vendor artwork was imported.** The licensing check the plan asks for before any import is written up below; the outcome is the same as the standing decision (`docs/decisions/p1-aws-icons.md`): official sets stay a user-imported pack.

## Where we stand against their catalog

| | GravelGraph (counts from `replica/features.csv`, captured earlier) | This app |
|---|---|---|
| AWS | 805 official icons | none built in (user pack import, `icons/packs/adapters/aws.ts`) |
| Azure | 638 | none built in (user pack import) |
| Google Cloud | 238 | none built in (user pack import) |
| Cloudflare | 9 | none built in |
| Built in | the above, with a category taxonomy per provider | **83 original vendor-neutral glyphs in 12 categories** (was 72 in 10) |

The gap in count is by design and stays: 800+ icons per provider means shipping the vendors' artwork. Their catalog data itself was not re-captured for this phase (the counts are from the earlier capture).

## Licensing check (not legal advice)

- **AWS**: read in P1 (`p1-aws-icons.md`): icons may be used to create architecture diagrams; no right to ship the files inside other software was found; trademark guidelines forbid imitating the icons' look. Do not bundle.
- **Azure** (read 2026-10-16, https://learn.microsoft.com/en-us/azure/architecture/icons/): "Microsoft permits the use of these icons in architectural diagrams, training materials, or documentation. You can copy, distribute, and display the icons only for the permitted use unless granted explicit permission by Microsoft. Microsoft reserves all other rights." Do and don't rules: no cropping, flipping, rotating or distorting; the icons must not represent your own product. A built-in catalog is distribution of the files inside a product, which is not one of the three permitted uses. Do not bundle without written permission.
- **Google Cloud**: the icon library page (cloud.google.com/icons) is script-rendered and its terms could not be read here; a search found only third-party pages. **Unresolved.** Treat as not bundleable until the terms are read from the page or the download package.
- **Cloudflare**: not checked.

So the plan's condition for importing ("a licensing check first") is not met for any vendor; none was imported.

## Built instead (inside the licence limits)

- **Search that finds what people type** (`icons/search.ts`, used by the palette): case, accents and punctuation ignored ("Pub/Sub", "pub-sub"), every typed word must match in any order, a word may match inside a word, "route53" finds "route 53", and a provider word typed with other words ("azure functions") is ignored because the icons are vendor-neutral.
- **Service and product names as search words** (names are facts, not artwork; used the way a nominative reference is): about 330 aliases added as tags on the existing generic icons, for example `lambda`, `azure functions`, `cloud functions`, `workers` on Function; `kinesis`, `kafka`, `service bus` on Message queue; `rds`, `aurora`, `cloud sql`, `postgres` on Database; `fargate`, `cloud run` on Container.
- **11 new original glyphs** (drawn here, not traced from any vendor) for families that had no icon at all: Event bus, Stream processing, Data transfer (new category "Cloud integration"); Data pipeline, Analytics cluster, ML platform, Search service (new category "Cloud analytics & AI"); CI/CD pipeline, Infrastructure as code, Threat detection, Bastion host (added to "Cloud security & ops"). Count: 72 to 83 icons in total.
- **Regression test** (`icon-search.test.ts`): about 220 service and product names (AWS, Azure, Google Cloud, Cloudflare, general tools and devices) must each find at least one built-in icon, so the coverage cannot drift back.

## Verified

`tsc` clean; full suite 1805 tests pass. In real Chrome (headless, `vite preview`): the palette shows the two new categories with their tiles; searches "azure functions" gives Function and Workflow, "lambda" Function, "kinesis" Message queue and Stream processing, "terraform" Infrastructure as code, "route 53" DNS, "github actions" CI/CD pipeline, a nonsense word gives none; no console errors.

## Not checked

- Their real catalog structure (category taxonomy per provider, their search behaviour): not looked at again.
- The Google Cloud and Cloudflare icon terms.
- The look of the 11 new glyphs next to the old ones beyond one screenshot; dark theme tiles for the two new category colours (`#b54708`, `#7a3ee0`).
- Whether users want brand logos (Docker, Kubernetes, Postgres...): not added; they are trademarks and the same bundling question applies.
