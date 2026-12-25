# Ultimate REA product report

- version: 0.1.0
- generated_at: 2026-12-24T10:46:42.134Z
- offline: yes
- readiness: ready

## Readiness checks

| Check | Status | Detail |
| --- | --- | --- |
| product_meta | ok | package rea-agents@7.1.0 against runtime 0.1.0 |
| unified_entry | ok | scripts/rea.mjs front door is present |
| templates | ok | 5 prompt templates, rules 1537 chars, skill 1742 chars |
| tool_counts | ok | base default 17, extended 7, unified default 18, unified total 25 |
| doctor_required | ok | all required doctor checks are satisfied |
| offline | ok | local-only workflows; no network access is required |

## Doctor checks

| Check | Status | Required | Detail |
| --- | --- | --- | --- |
| node | ok | yes | v26.15.1 on win32/x64 |
| sqlite | ok | yes | node:sqlite 3.54.1 |
| cwd_writable | ok | yes | D:\Rive clone: write probe succeeded |
| store | ok | yes | schema 2, integrity ok, 14 evidence, 1 claims |
| store_dir_writable | ok | yes | D:\Rive clone\.ultimate-rea: write probe succeeded |
| isolation | warning | no | Reduced isolation: no usable OS sandbox backend was detected on this host. Policy path checks, resource limits and the Node-scope network monitor remain active, but they are not an operating-system security boundary. |
| python | ok | no | Python 3.14.11 (C:\Python314\python.exe) |
| provider:z3 | missing | no | z3 Python package not importable |
| provider:capstone | missing | no | capstone Python package not importable |
| provider:unicorn | missing | no | unicorn Python package not importable |
| provider:frida | missing | no | frida Python package not importable (optional observers) |
| provider:ghidra | ok | no | Ghidra 12.2 at C:\tools\ghidra\ghidra_12.2_PUBLIC |
| unified_entry | ok | yes | rea entry dispatches Ultimate commands and stock bridge (32 allowlisted stock commands, stock compiled runtime present) |

## Tools

- base default: 17
- extended: 7
- base total: 24
- unified default: 18
- unified total: 25

## Templates

- rules: 1537 chars
- skill: 1742 chars
- prompts: investigate, hypothesize, experiment, verify, record

## Store

- status: healthy
- schema version: 2
- integrity: ok
- evidence: 14
- claims: 1

## Missions

No mission reports found.

## Corpus

No private corpus found.

## Limitations

- Reports are generated locally from on-disk state; no network requests are made.
- Private corpus entries are evaluation material and are not published by this report.
- Host capabilities depend on installed optional providers such as Python packages, Ghidra and a sandbox backend.
- A live website recapture for G-FINAL still requires network access and a fresh capture.
