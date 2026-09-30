# Terraform fixtures: origin and licence

All seven files are `terraform show -json` output (state or plan) written by someone else and committed to a public
repository under a permissive or file-level-copyleft licence. They are used unmodified as test input. Terraform was not
installed on the machine that built this set, so nothing here was generated locally; the versions below are the
`terraform_version` and `format_version` fields inside each file. Licences were read from each repository's licence
file through the GitHub API on 2026-09-30. Files with an unclear licence were left out (see the end).

| File | Kind | format / terraform | Origin (repository, path, commit at fetch) | Licence | Covers |
|---|---|---|---|---|---|
| `aws-vpc-modules-state.json` | state | 1.0 / 1.4.0 | joatmon08/backstage-plugin-terraform, `plugins/terraform/dev/fixtures/raw-state.json`, c2177b4f13 | MPL-2.0 | terraform-aws-modules VPC as a child module (`module.vpc`, 3 public and 3 private subnets, NAT, route tables), a second module, data sources, count-indexed resources, sensitive values already redacted |
| `aws-vpc-modules-plan.json` | plan | 1.2 / 1.9.8 | Lamatic/AgentKit, `kits/terraform-plan-gate/apps/public/samples/real-vpc-plan.json`, 63a765bbf7 | MIT | plan with a VPC module, subnets, NAT, log group, S3; no `configuration` block |
| `azure-network-vm-plan.json` | plan | 1.1 / 1.2.2 | ned1313/env0-app-example, `tfplan.json`, c3cc09e6fb | MIT | Azure resource group, virtual network, two subnets, NIC, NSG, public IP, Linux VM (one child module); `configuration` references; `admin_password` masked by Terraform |
| `gcp-network-state.json` | state | 0.1 / 0.14.5 | joatmon08/manning-book, `ch06/s02/network.state.json`, fd656f029b | MPL-2.0 | GCP network with three subnetworks |
| `aws-pricing-all-resources-plan.json` | plan | 0.1 / 0.14.4 | terraform-aws-modules/terraform-aws-pricing, `examples/fixtures/all-resources/plan.json`, 552d88fb81 | Apache-2.0 | 32 resources of 11 types, no network containers: instances, LBs, RDS, EBS, NAT, plus `configuration` references |
| `aws-vpc-subnet-plan.json` | plan | 1.2 / 1.5.7 | autoiac-project/iac-eval, `templates/aws_subnet/tfplan.json`, b75a90b32a | MIT | smallest VPC > subnet plan with `configuration` |
| `aws-vpc-nacl-module-plan.json` | plan | 0.1 / 1.0.0 | terraform-compliance/cli, `tests/functional/test_issue-514/plan.out.json`, a5ddc56609 | MIT | VPC, two subnets, network ACL inside a child module |

MPL-2.0 files (`aws-vpc-modules-state.json`, `gcp-network-state.json`) are unmodified copies kept in their own directory;
MPL-2.0 is file-level, so it applies to these files only. Apache-2.0 file: unmodified; licence at
https://github.com/terraform-aws-modules/terraform-aws-pricing/blob/master/LICENSE.

Checked before commit: no plaintext credentials (searched attribute names containing password, secret, token,
private_key, access_key, credential: every value is `REDACTED`, masked with asterisks, or absent).

## Provenance caveats

- The Lamatic sample is called "real" in its repository but the repository does not say how it was produced. It has the
  structure of genuine output (`terraform_version`, provider names, `schema_version`); treat it as unverified.
- None of these files was regenerated with a current Terraform, so newer `format_version` values (1.3 and later) are not
  covered by a real file. The parser accepts any 0.x and 1.x.
- No large real-world state (hundreds of resources) with a clear licence was found; the 500-resource guard is tested with
  a generated state in `app/test/interop-terraform.test.ts`.

## Left out (licence unclear or content synthetic)

- Oskar-Bonde/Generating-Terraform-configuration-files, AsteriusIT/groundplan, TorvusBog/gcp-k8s-cluster,
  patrickbeane/tfstride: no licence file found through the API.
- thomast1906/terraform-review-ai-action `large_*_plan.json`: MIT, but hand-written or generated (placeholder ids such as
  `vpc-12345678`, no `configuration`), not real `terraform show` output.
