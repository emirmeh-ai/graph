# CDP/LLDP fixtures: origin and licence

Real samples are copied unmodified from the `tests/` directories of
[networktocode/ntc-templates](https://github.com/networktocode/ntc-templates) (branch `master`, fetched 2026-09-30 from
`raw.githubusercontent.com`). That repository is licensed under the **Apache License 2.0** (Copyright 2015 Jason Edelman,
Network to Code, LLC; the `LICENSE` file at the repository root states the licence header, verified on fetch).
Only the `.raw` device output is used, renamed to `.txt` (content untouched); the `.yml` expected-parse files are not copied.
Names and addresses are already scrubbed upstream. Each real file is one device's output with no prompt line, so tests pass
the local device name the way the import dialog does.

| File | Upstream `tests/<platform>/<command>/` | Covers |
|---|---|---|
| `cisco_ios_show_cdp_neighbors_detail.txt` | `cisco_ios/show_cdp_neighbors_detail/` | IOS CDP detail: switch, router, VMware host |
| `cisco_ios_show_cdp_neighbors_detail2.txt` | same | IOS CDP detail, one neighbour |
| `cisco_nxos_show_cdp_neighbors_detail.txt` | `cisco_nxos/show_cdp_neighbors_detail/` | NX-OS CDP detail: `(serial)` in Device ID, `System Name`, one neighbour on several ports |
| `cisco_nxos_show_cdp_neighbors_detail1.txt` | same | NX-OS CDP detail |
| `cisco_nxos_show_cdp_neighbors_detail2.txt` | same | NX-OS CDP detail, non-Cisco neighbour (MikroTik) |
| `cisco_ios_show_lldp_neighbors_detail1.txt` | `cisco_ios/show_lldp_neighbors_detail/` | IOS LLDP detail: numeric and MAC port ids, no system name |
| `cisco_ios_show_lldp_neighbors_detail2.txt` | same | LLDP detail with no local interface at all (records start at `Chassis id`); ports at the local end stay blank |
| `cisco_ios_show_lldp_neighbors_detail_chassis-colon.txt` | same | IOS LLDP detail, colon-form chassis id |
| `cisco_nxos_show_lldp_neighbors_detail.txt`, `..._detail2.txt` | `cisco_nxos/show_lldp_neighbors_detail/` | NX-OS LLDP detail (`Chassis id` first, `Local Port id`) |
| `arista_eos_show_lldp_neighbors_detail.txt` | `arista_eos/show_lldp_neighbors_detail/` | EOS LLDP detail, many interfaces |
| `arista_eos_show_lldp_neighbors.txt`, `..._neighbors2.txt` | `arista_eos/show_lldp_neighbors/` | EOS short table |
| `juniper_junos_show_lldp_neighbors.txt` | `juniper_junos/show_lldp_neighbors/` | Junos short table |
| `juniper_junos_show_lldp_neighbors_ae7.txt` | same | Junos short table, four members of aggregate `ae7` |
| `cisco_ios_show_cdp_neighbors.txt`, `..._neighbors_2.txt` | `cisco_ios/show_cdp_neighbors/` | IOS CDP short table |
| `cisco_nxos_show_cdp_neighbors.txt` | `cisco_nxos/show_cdp_neighbors/` | NX-OS CDP short table, wrapped device ids |
| `cisco_ios_show_lldp_neighbors.txt` | `cisco_ios/show_lldp_neighbors/` | IOS LLDP short table, device name with spaces |
| `cisco_nxos_show_lldp_neighbors.txt`, `..._multiline.txt` | `cisco_nxos/show_lldp_neighbors/` | NX-OS LLDP short table, wrapped ids, run-together capability codes (`BR`), prompt line |

## SYNTHETIC files (not captured from real devices)

| File | Why | Covers |
|---|---|---|
| `synthetic-campus.txt` | ntc-templates holds single-device captures only, so no coherent multi-device set exists upstream. Written for this repo: 4 devices with their own output (core1, dist1, acc1, tor1) plus leaves, with prompt lines between blocks. | a link seen from both ends is one edge; two parallel 10G links (LAG hint); FQDN vs prompt name; IOS CDP, IOS LLDP and Arista short output in one paste; firewall, AP and phone leaves; abbreviated vs full interface names |
| `junos-lldp-detail-synthetic.txt` | ntc-templates has no Junos `detail` capture. Written from the layout in Juniper's documentation for `show lldp neighbors interface`. | Junos detail parser, `user@host>` prompts |

Shortfalls: Arista has one real detail sample and two real short tables; Junos has two real short tables (one with an
aggregate) and no real detail sample; there is no real coherent multi-device capture. Lab or containerlab captures would
replace the synthetic files.
