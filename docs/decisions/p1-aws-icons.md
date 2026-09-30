# P1: AWS Architecture Icons — can we bundle them?

Checked 2026-09-29. This is a reading of public terms by an engineer, **not legal advice**.

## Decision

**UNCLEAR, and no licence to redistribute was found → do not bundle AWS artwork.** No AWS icons were added to the app.

AWS lets people use the icons *to create architecture diagrams*. Nothing we found gives a third party the right to ship the icon files inside its own software, whether offline, as a PWA or desktop app, or commercially. The package has no licence file. The general AWS terms that apply when no separate licence exists rule out redistribution, derivative use and commercial use.

## What the sources say

### 1. Icons page — https://aws.amazon.com/architecture/icons/

> "To help you build diagrams, this page has Amazon Web Services (AWS) product icons, resources, and tools you can use. We allow customers and partners to use these toolkits and assets to create architecture diagrams."

> "AWS architecture icons are designed to be simple, so you can easily use them in diagrams. You can also put icons in materials like whitepapers, presentations, data sheets, and posters."

> "You can build diagrams with preexisting libraries on third-party tools. Check that you're using up-to-date icons, because some libraries may contain legacy icon sets."

The page lists 20 "Drawing and diagramming tools", including Draw.io (linked as `app.diagrams.net/?splash=0&libs=aws4`), Figma, Cacoo, Creately, Cloudcraft and Cloudviz.io. The page has no FAQ and no statement about building the icons into a tool. We don't know whether those vendors have their own agreements with AWS.

- The page now links the package directly with no click-through (`.../architecture-icon-release/Icon-package_07312026.<hash>.zip`, 07/31/2026 release). This supersedes the p0 note "must accept terms to download".
- The package was fetched into the scratchpad once, only to look for a licence file, and then deleted. It holds 8,426 entries: SVG and PNG icons plus `__MACOSX`/`.DS_Store` debris. **There is no LICENSE, README, NOTICE or terms file.** The only "license" matches are icon names such as `Arch_AWS-License-Manager_*`.

### 2. AWS Site Terms — https://aws.amazon.com/terms/ (last updated June 4, 2025)

These apply to downloads from the AWS site "unless otherwise specified by AWS in a separate license". For the icons, AWS has published no separate licence beyond the "create architecture diagrams" sentence.

> "All content included on the AWS Site, such as text, graphics, logos, button icons, images, ... digital downloads ... is the property of AWS or its content suppliers and protected by United States and international copyright laws."

> "AWS grants you a limited license to access and make personal use of the AWS Site and not to download (other than page caching) or modify it, or any portion of it, except with express written consent of AWS. This license does not include any resale or commercial use of the AWS Site or its contents; any derivative use of the AWS Site or its contents; ... Unless otherwise specified by AWS in a separate license, your right to use any software, data, documentation or other materials that you access or download through the AWS Site is subject to these Site Terms or, if you have an AWS account, the Agreement."

### 3. AWS Trademark Guidelines & License Terms — https://aws.amazon.com/trademark-guidelines/ (last updated July 17, 2026)

Service names (EC2, S3, CloudFront, DynamoDB, ...) are listed as AWS Marks in §17. Relevant clauses:

> §4 "You will only use the specific trademarks provided to you by AWS and only in materials that have been approved in advance by AWS. ... AWS may revoke your right to use AWS Marks at any time."

> §10 "You will not imitate the trade dress or "look and feel" of any AWS website, including without limitation, the branding, color combinations, fonts, graphic designs, product icons, or other elements associated with AWS."

> §15 "In most cases, AWS does not provide licenses or other authorization for use of AWS content in third party publications, including screenshots, diagrams, code, documentation, or other copyrightable materials. However, AWS does not object to limited fair use of such materials for educational or non-profit purposes."

> §3(d) "Any use of the AWS Marks or Program Content outside the scope of the foregoing licenses requires Licensor's prior written permission."

> §16 "If you have questions regarding your obligations under these AWS Trademark Guidelines or questions about any AWS Mark, please contact trademarks@amazon.com."

The only licences §3 grants are for (a) the "Powered by AWS" logo, for AWS customers, (b) APN Partner Program Content, and (c) Strategic Collaboration Agreement parties. None of them covers the architecture icons in a third-party app.

## The draw.io `mxgraph.aws4` alternative

The jgraph/drawio README (https://github.com/jgraph/drawio, `README.md`, dev branch) says:

> "The source code in this repository is licensed under the Apache License 2.0."

> "The icon sets, stencil libraries, and diagram templates are provided under the following terms: The icon sets and stencil libraries included in this software, and any derivatives thereof (including conversions to other formats, traced reproductions, ...), may not be used as software assets in, distributed for use with, or incorporated into Atlassian products or products distributed through the Atlassian marketplace or plugin ecosystem, without explicit written permission."

> "Some icons are originally defined by third-party copyright holders; we have verified that all original licenses permit use in this project."

The `mxgraph.aws4` shapes are XML path stencils (`src/main/webapp/stencils/aws4.xml`) that reproduce AWS's icons. The README does not put the stencils under Apache-2.0. It gives them their own terms and says some icons belong to third-party copyright holders. jgraph's check that the original licences "permit use in this project" covers draw.io, not us. The artwork is still AWS's, so copying those stencils would leave us exactly where we are with the official package. **This agrees with p0-status: draw.io stencil libraries are not to be used.** The draw.io route is not a way around AWS's terms.

Not affected by this decision:
- Opening `.drawio` files that *reference* `shape=mxgraph.aws4.*` by name. The file stores the style string, not the artwork. Without the stencil those shapes render as a fallback, and the style is preserved on save.

## What the user must do or decide

1. **Get written permission.** The guidelines name trademarks@amazon.com. If AWS grants it in writing, file the permission with this note, and the lazy "AWS" chunk can be added as planned: a separate `import()` module, a starter set of about 25 services, and a notice file.
2. **Alternative with no permission needed: "Import icon library".** The user downloads the AWS package themselves and loads its SVGs into a local custom library (IndexedDB). The app ships no AWS artwork. That kind of use is between the user and AWS.
3. **Keep using the vendor-neutral glyphs** in `app/src/icons/library.ts`, as is done today.

GCP, Azure and Cloudflare kits have not been checked.

## Decision (2026-09-29)

The user chose generic icons only. No AWS artwork is shipped, and AWS is dropped from the Phase 1 plan. The other options (written permission from AWS, or an "import icon library" feature where users load the package themselves) remain open for later.
