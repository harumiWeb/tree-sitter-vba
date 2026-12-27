# Item257: PR86 main integration

- Preserve initial clean tracked state and all ignored build evidence in `tmp/item257/before-build`.
- Merge fetched main `021081d` into existing PR branch without rewriting history; keep Case condition and ReDim Preserve changes.
- Regenerate with CLI 0.26.9 / ABI15; derive new raw/packed pins, synchronize Go and both schemas, retain table/Wasm gates.
- Run full pnpm check, compiled table proof, Go, PR/push event comparisons; inspect exact CST/Query Pack differences and stale approvals before push.
- Recheck remote head/main, normal push only if comparisons allow it; save Japanese report and latest remote CI/review snapshot, without merge/release/comments.

# Item127: Pass2 display-encoding regression remediation

- Start: `57d3256d57c8a60f83789740c3876d503be184b8`; base `34d5d0d9ad4c6b77352105944d482ab074544d5d`. Preserve all previous evidence; Pass2 found valid backtick text rejected by JSON-style comparison.
- [x] Confirm pinned CLI 0.26.9 CST/query display implementations and systematically observe VBA escape/control/Unicode/CRLF cases on both dialects before changing code; record raw NUL separately as parser recovery, not a clean source.
- [x] Add parameterized display and real CLI/checker-process regressions; prove failure with tests alone on the old target. Implement a small strict display adapter, retaining unknown/truncated output exit2 and previous tests. Focused unit76/runtime11 pass, including 168 clean real CLI display cases.
- [x] Document JSON/display differences and lesson; require exact seven-diff equality and unchanged approval entry fields in the recorded input_digest-only rebind procedure.
- Pin the final tracked SHA before validation, then record exact-SHA full pnpm check/test, Go, unit/runtime/fixed-base/immutable 481 comparison, C/node-types/Wasm bytes and all tracked-file consistency in `.implementation-item127-pass2-fix/`. Keep completion evidence untracked to preserve the tested SHA.
- Save Japanese cause/display contract/matrix/commands/logs/JSON/ZIP; local commits only. Coordinator owns limited exception Pass3; do not assume further unrestricted review.

# Item127: Pass1 output-parser remediation

- Start: `ffff24f5f6be310f850db373bc6d20fe71965d30`, base `34d5d0d9ad4c6b77352105944d482ab074544d5d`; preserve all prior evidence. Review P2 concerns ignored nonempty stdout in CST/query adapters.
- [x] Reproduce on pinned CLI 0.26.9 output and injected process output, add focused regression tests and prove failure on the old target before implementation.
- [x] Consume every nonempty CST/query stdout line with explicit syntax and status/position validation; preserve normal/recovery and legitimate zero captures. Audit adjacent fail-open paths without unrelated policy changes.
- [x] Document the pinned output formats and lesson; rebind only the existing three exact bootstrap diffs after checking unchanged before/after IDs.
- Pin the final tracked tree before full validation, then record exact-SHA pnpm check/test, unit/runtime/fixed-base gate/Go, immutable 481 CST comparison and C/Wasm results in `.implementation-item127-review-fixes/`. Keep completion evidence untracked so the tested SHA is not changed afterward.
- Save Japanese report, before/after matrix, commands/logs/JSON/ZIP there; local commits only, coordinator owns independent Pass2. Initial focused results: unit45/runtime9 pass; new pure-parser tests on the old implementation fail19/pass4.

# Item127: public CST compatibility detection

- Base fixed after fetch: `34d5d0d9ad4c6b77352105944d482ab074544d5d`; branch `feat/cst-contract-item127`. Item124 report and errata read; node-types are tracked generated artifacts in both dialects.
- [x] Implement Git-blob schema comparison, conservative classification, exact approvals and explicit bootstrap; keep generation freshness and runtime layers separate.
- [x] Add three human-authored declaration/call/unresolved fixtures per dialect, positioned CLI CST and capture multisets; repair only VB6 highlights and test dialect query drift.
- [x] Add PR actual head/base CI, artifact reporting, package entrypoints, migration/spec/ADR0007 and README policy. ADR required: augments ADR0004 without removing xlflow lint validation; owner approved Item124 e1359.
- [x] Prove failure injection matrix; run full pnpm check/test, Go, both-dialect freshness/query/runtime and 481 examples; preserve generated C, version and WASM pins.
- [x] Self-review, preserve all previous evidence, prepare Japanese report/JSON/log/ZIP and local commits; coordinator owns independent review. No push/PR/publication.
- Results: unit22/runtime6 and Go pass; full pnpm check passes on canonical archive 044b7c0, with latest checker changes verified by focused tests and the final fixed-base replay. Three known bootstrap VB6 highlights differences require exact manifests, four fixture introductions are additive, schema differences zero; base=candidate differences zero. Independent immutable archives show all 481 example CST pairs equal/nonempty/clean. Existing 14,347 evidence files retain exact hashes. Raw/packed VBA and VB6 C are unchanged; Wasm remains 7,861,188 bytes with 3,132-byte margin. Remote CI, performance comparison, real Excel/COM and coordinator independent review remain unperformed.

# Item82: independent Pass1 remediation

- Start: `708df920cf7cbc4201105344fe35094041ecaae7`, base `be61eda1631d68cf3065756a4f02707bb15892e5`; preserve prior evidence and keep parser hashes/CST/ABI/CLI/VB6/gate unchanged.
- [x] Validate all three P2 findings against implementation, specification and isolated reproductions; all three are confirmed. New assertions fail in three places on the pre-fix target and pass after remediation.
- [x] Invalidate the generated VBA parser around every supported VBA generation attempt so CLI/spawn/compaction failure cannot leave a usable stale artifact; regress syntax failure, independent native/install/Wasm/Go guards, and successful regeneration recovery.
- [x] Fix the tracked Go C checkout EOL contract without normalizing unknown generator output; test real Git checkouts with core.autocrlf=true/false, exact hashes and non-EOL corruption rejection.
- [x] Remove the constant-only sentinel self-comparison and all current proof/count claims; state runtime sentinel paths are outside this table verifier, preserving all actual lookup/iterator verification.
- [x] Run focused tests, full pnpm check (including pnpm test), Go, all lookup/iterator proof, 481-example CST and related positioned/recovery/native-Wasm comparisons; measure Wasm against the unchanged gate.
- [x] Prepare a local corrective commit and Japanese report/JSON/log/ZIP under `.implementation-item82-review-fixes/`; distinguish deferred broad-matrix/performance/remote checks and leave independent Pass2 to the coordinator.
- Results: pre-fix regressions 1 pass / 3 failures; corrected 4/4 pass; pnpm check exit0 (677.12s), Go exit0, 6,727,883 lookups and 16,057 iterator sequences equal. Runtime sentinel paths are explicitly not exercised; the prior claimed count is withdrawn. 481 CSTs unchanged, 63 related full-position fixtures / 126 native-Wasm pairs and 2,198 recovery pairs unchanged. Wasm remains 7,861,188 bytes / 3,132-byte margin with identical SHA. Wider original real-code/acceptance matrices and performance/remote checks are not rerun for these byte-identical parser artifacts.

# Item 80: VBA form component references

- Base: PR76 squash `c69e0db0c28d8247fd08d03f9049e63f0aa0e239`; branch `fix/vba-form-com-reference`; preserve all existing untracked evidence.
- [x] Reproduce Item69 COM-reference failures on current VBA and compare VB6 fields and recovery.
- [x] Share only the existing designer-value `frm_object_reference` rule; add both-dialect corpus, ordinary Object/procedure controls and structural/native-WASM coverage. Keep resource offsets separate.
- [x] Regenerate node-types and synchronize Go C; measure states, C bytes and locked CLI0.26.9/ABI15 WASM against the unchanged gate.
- [x] Run pnpm test/check, Go, 481-example CST diff, full token/field/range comparisons, pinned real-code and fixed VB6 raw/transcoded acceptance.
- [x] Document the ADR0005 scoped exception and syntax contract; prepare Japanese report and JSON/log/ZIP under `.implementation-item80/`; local commit only. No external publication.
- Results: pnpm check exit0 (374.66s), final pnpm test exit0, Go exit0; VBA301 / VB6-specific121 / shared265 pass, shared36 skips (existing35 + one invalid-procedure recovery difference). Existing481 example CSTs unchanged; full-tree before/after comparisons1,336 and native-WASM comparisons1,696 show only intentional new-reference differences and zero platform differences. WASM7,853,788 bytes (+15,678), unchanged gate headroom10,532; VBA+6 states, VB6 generated output unchanged. Raw acceptance remains9 failing files /485 ERROR, explicitly transcoded non-excluded1,433 clean, existing3 exclusions. Performance/xlflow/real COM are unmeasured; hex offsets and independent review remain separate.

# Item 78: literal inline

- Base: merged main `1f2fbfb9087f31e42ecae0124c54a65bea75778c`; branch `perf/literal-inline`; preserve all existing untracked evidence.
- [x] Inline only `_literal`; leave literal choices, regex, precedence, fields, scanner, runtime, ABI and gate unchanged.
- [x] Add focused literal/call-ownership/boundary corpus regressions to both dialects and structural field/token/range checks (VBA +7, VB6 +8, Node binding +1).
- [x] Generate both dialects and synchronize Go C; confirm unchanged node-types and state counts, and compare generated outputs with and without new corpus files.
- [x] Run pnpm check (including pnpm test), Go binding, 481-example CST comparison, all-child/field/position/native-WASM comparisons and fixed VB6 raw/transcode acceptance.
- [x] Re-measure baseline/final C/WASM hashes and headroom; prepare Japanese report, JSON, logs and ZIP under `.implementation-item78/`; make local commit only.
- Results: pnpm check 366.38s, examples 481 clean / CST delta 0, full-tree position comparisons 1,240 / native-WASM 1,616 with zero differences; raw acceptance unchanged (9 failures / 485 ERROR), transcoded non-excluded 1,433 clean, exclusions 3. WASM 7,838,110 bytes, gate headroom 26,210; state counts and node-types unchanged. Exact sources in the final LF snapshot match the workspace; new corpus source is unchanged by final EOF whitespace cleanup and all new cases pass on both base and candidate parsers.
- Independent review is coordinator-owned; COM/hex-offset implementation, release preparation and external publishing are outside this task.

# Item 75: conditional Event attributes

- Base: merged main `d19ba8fd36a0e564612268661ea0d99ebe0e0aad`; dedicated branch `fix/conditional-event-attributes`; existing untracked evidence preserved.
- [x] Reproduce both dialects, compare ordinary/conditional Event and Attribute ownership, and preserve baseline structural evidence.
- [x] Add eight focused cases per dialect and structural regression; accept attributes only immediately after Events in conditional branches while preserving existing declaration fields and procedure regressions.
- [x] Regenerate both dialects and Go artifact; pnpm check and Go binding pass, all 481 example CSTs match, pinned VB6 raw/transcoded acceptance is unchanged, and each real RichTextBox input loses six false Attribute calls without other definition/call/error range changes.
- [x] Measure states/C/WASM; keep the 7,864,320-byte gate unchanged. Final WASM 7,858,288 bytes (+8,640, headroom 6,032); states +12 per dialect. Initial oversized candidates were rejected without raising the gate.
- [x] Verify affected xlflow AST/calls/callgraph/symbols/procedure/formatter/lint/LSP consumers via local replacement. Full suite/doctor/COM and independent review remain separate.
- [x] Review the scoped tracked changes and prepare local commit and Japanese report/JSON/ZIP under untracked `.implementation-item75/`; no push/PR/release.
- Final check: VBA 285, VB6-specific 104, shared 251; 34 shared cases skipped by design. Fixed acceptance: 1,433 non-excluded transcoded files clean, 3 exclusions; raw 9 failing files / 485 ERROR / 0 MISSING. See the report for measured sizes, exact hashes, and limits.

# Issue #68: colon-separated For/For Each body ending in single-line If

- [x] Reproduce all four reduced cases and identify the ownership conflict.
- [x] Add VBA corpus coverage for `For` and `For Each`, including the reported Japanese procedure.
- [x] Preserve `body: block` while admitting a colon-prefixed first-line sequence.
- [x] Regenerate and test VBA, VB6, and the shared corpus; run the stress suite through a short Windows drive path.
- [x] Synchronize `bindings/go/parser.c` and pass the generated Go parser check.
- [x] Parse all 481 examples and compare their CSTs with `main` (0 differences).
- [x] Review generated parser impact: VBA states 15,318 -> 15,899; VB6 states 22,387 -> 22,569.

## PR #69 review follow-up and v0.14.4

- [x] Reproduce and assess both review comments with focused `For` and `For Each` corpus cases.
- [x] Fix valid nested-loop terminator ownership and trailing-colon parsing without weakening existing expectations.
- [x] Bump release metadata to v0.14.4 and document all fixes since v0.14.3.
- [x] Regenerate both dialects, synchronize the Go parser, and run the full required validation.
- [x] Commit, push, update the PR description, and verify the GitHub read-back and checks.

## Item 70: conditional procedure branch attributes

- Start: HEAD `7c1fd727bc1175f031275c4e4549d0ca98e0cd2c`; tracked tree clean; existing untracked `.investigation-item69/` preserved.
- [x] Keep existing header/body fields; admit procedure attributes only at the start of conditional branch bodies.
- [x] Add Sub/Function/Get/Let/Set, ElseIf/Else, attribute/no-attribute, branch/shared body, normal attributes and recovery controls in both dialects.
- [x] Regenerate node-types and Go parser; compare all 481 example CSTs (zero differences) and Item69 minimal/VBCCR extraction.
- [x] Run pnpm test/check (exit 0), Go binding tests, VB6 raw/transcoded acceptance, state/C/WASM size checks without changing the gate.
- [x] Validate affected xlflow consumers with local dependency replacement; document limits and final SHA in an attachable Japanese report (`.implementation-item70/report.ja.md`).
- VBA/VB6 states each +10; VBA C +44,420 bytes, VB6 C +42,903 bytes; WASM 7,849,648 bytes with 14,672 bytes gate headroom.
- VBCCR procedure extraction now survives outside ERROR; residual Event attributes and VBA7/other syntax remain outside this change.
- VB6 acceptance: 1,433 non-excluded transcoded files clean, 3 existing exclusions; raw remains 9 failing files / 485 ERROR. Shared corpus skips 33 by design.
- xlflow full suite attempted with local replacement: analyze hit its default 10-minute timeout; real bridge doctor failed, and isolated baseline/current reruns skip on CS0579. Lint/LSP/formatter/AST/symbol/procedure consumers passed; the analyze retry passed in 648.793s with `-timeout=30m -parallel=4`. Do not claim an unconditionally green xlflow full suite or real bridge validation.
# Item148 Pass1 remediation

- Target `f055ca2030f2a75d5d7cc709cb89e127421dc57a`, base `892576909b4fd4c274582c2dbc9597af34036327`; existing branch and all previous evidence retained. No annotation/source/grammar/query/pin changes.
- [x] Reproduce three P2 findings with new tests on the old target only: four intended assertion failures after parser preparation; only the runtime test file differs from old target. Validate source/query/cwd/CLI invocation aliases and adjacent provenance fields in the same boundary.
- [x] Bind raw invocation paths to recorded measurement root, expected dialect query and hashed inputs; validate fixed limitations and structured tracked-input status against fixed Git blobs and measured bytes, without claiming execution authentication.
- [x] Classify overlapping invalid intervals before primary scoring; preserve zero-width/endpoints, partial-range mismatches, spanning diagnostics and healthy successor denominator.
- [x] Update spec/README/machine report format 2 (annotation format/bytes stay 1), record lesson, and pass focused unit47/runtime52. ADR decision: not needed; this implements ADR0008's existing strict measurement policy without changing its decision.
- Final verification: pin final local commit; validate exact canonical archive with full pnpm check/test, Go, benchmark/revalidation and top-level failure injections, main contract gate and real unapproved-query rejection, independent 481 CST and C/WASM equality. Japanese remediation report/matrix/logs/JSON/ZIP and exact outcomes belong under untracked `.implementation-item148-review-fixes/` to preserve the tested SHA; independent Pass2 remains coordinator-owned.

# Item148: source-first extraction benchmark

- Base: `892576909b4fd4c274582c2dbc9597af34036327`; local `ef2b5ea7` has identical tracked tree. Preserve all existing untracked evidence. Dedicated branch; local commits only.
- [x] Save six authored sources and manual meaning annotations before extractor execution; lock their bytes/hash. Explicit structural scope, branch/shared ownership, role, UTF-8 anchors, validity and negative reasons. Independent annotation review is coordinator-owned and pending. Verbatim Git attributes protect the original CRLF bytes.
- [x] Implement test-only walker and strict multiset evaluator, reusing PR79 CLI/position adapters. Keep real product query captures separate; invalid/recovery/opaque/unresolved diagnostics required. MISSING parent ownership follows ordered depth, not interval guessing.
- [x] Add failure injection tests, benchmark CLI/JSON validation/provenance and sequential CI artifact collection without parser regeneration in benchmark. Unit34 passed; runtime evidence includes whole-run bad stdout/query failure injection.
- [x] Document evaluation units, limits, two-party update review and report-only policy. ADR decision: recommended (new independent measurement policy); record ADR0008, without changing ADR0007 compatibility approvals.
- Final verification plan: pin tracked SHA, validate canonical archive bytes, full pnpm check/test, Go, 481 CST comparison, fixed-base contract gate and unchanged generated C/WASM. Exact final outcomes, annotation self-check, coordinator-independent-review-pending status, Japanese mapping/matrix/logs/ZIP go under untracked `.implementation-item148/` so tested tracked bytes remain fixed.
# Item181: minimal Code Intelligence Query Pack (Issue #82)

- Base: `564e60716a0e94fb69ea95b940bf59821284fc33`; branch `feat/code-intelligence-item181`. Owner approved Item178 e1709 recommendations. Preserve all prior evidence and user changes; local commits only.
- [x] Read design Issue81 and investigation proposals/evidence, check duplicate issues, create implementation Issue82 with validated exact decoded readback before product/test edits.
- [x] Record ADR/spec, freeze source-authored fixture expectations and hashes before query execution. New oracle/adapter independent review remains coordinator-owned.
- [x] Implement additive tags, role/name/owner symbols, site/callee/opaque calls, explicit registry and minimal consumer/resource examples.
- [x] Add strict grouped CLI adapter and group multiset compatibility observations with exact approvals; retain existing trusted checker, flat/CST/schema/benchmark protections.
- [ ] Test real CLI grouping/field ownership, negatives/recovery/Unicode/duplicates and real-process failures; actual npm pack paths/hash and Node/browser resource loading.
- [ ] Commit then validate exact canonical archive and tracked bytes with pnpm check/test, Go, 481 examples and existing/new contract checks. Confirm unchanged parser/C/node-types/ABI/table/Wasm pins.
- [ ] Save Japanese report, mapping, provenance/raw matches, failure matrix, commands/logs/JSON/ZIP in `.implementation-item181/`. No push/PR/merge/release/tag/version bump; independent review pending.

# Item184: PR #85 CI fix attempt 1

- [x] Download both failed CI artifacts: legacy gate exits 0; new pack rejects nonempty CLI stderr. Reproduce missing parser-directory configuration on clean Linux; preserve evidence under `reports/item184-fix1/`.
- [x] Initialize the pinned CLI configuration before CI comparisons; keep strict stderr rejection, trusted base ownership, pins and approval rules unchanged. Add a fresh-user real-process regression proving failure before initialization and identical query output after initialization.
- Windows query/process (25 tests) and corpus/stress tests pass. Linux observes the identical 72 differences (excluding only the approval-result annotation); rebind only the existing input digest, preserving every entry/base/reason/migration/expiry. Final gate, push and PR-readback results belong in `reports/item184-fix1/`; do not merge or poll CI.
- Coordinator approved a bounded Issue82 introduction selection correction after push replay exposed the single-base manifest conflict. Implement strict feature-only main merge-base selection for the pack, preserving legacy push before/after, exact approval checks, removal protection and next-base authority. Record real event/negative evidence and final digest-bound local commit under `reports/item184-fix1/`; stop for limited independent review before any push or PR-body update.
# Issue #93 / Item303: fixed VBA boundary 6500

- Base: current upstream main and v0.15.1 both `d815f43a802d65675d6669fbde707088e9525c46`; no divergence, clean workspace. Owner approved Item292 boundary6500. Preserve all trial evidence under `C:/Users/HARUMI/orca/artifacts/issue93-20261212`.
- [x] Read Issue93, layout contract, generation guards and trial measurement machinery; keep grammar/runtime/ABI/queries/VB6/gate unchanged.
- [ ] Update only the supported fixed layout, independent proof expectations and representative corruption control; regenerate and synchronize tracked Go C.
- [ ] Freeze local implementation commit, then validate its canonical committed tree with full standard checks, positioned CST/recovery, committed-tree CST/Query Pack, extraction, Go, native/Wasm/browser and standalone C consumers.
- [ ] Rerun fixed serial full/incremental and build/RSS comparisons with unchanged toolchain/fixtures; record spreads, deltas, actual artifact bytes/headroom and limits in persistent Japanese report. No push/PR/publication/tag changes; independent review belongs to coordinator.

## Rust bindings (Issue #107)

- [x] Fix base/main at abe8b2c0f9a976bc453a34b5f23e0f72ce06606b, version 0.18.0; read contracts.
- [x] Create upstream Issue #107; validate body before submission and decoded readback.
- [x] Implement and verify standard LanguageFn/resources, source controls and independent native observations.
- [x] Build fixed-source self-contained crate twice; verify inventories, dry-run, offline consumers and runtime matrix.
- [x] Add CI/docs and handoff with fixed local commit, evidence and limitations.
- Evidence is retained under `tmp/item472-evidence/`, outside node-gyp's disposable `build/` tree. Final standard-check status and unexecuted macOS/hosted CI are recorded in `docs/reports/rust-bindings-item472.*`.

## Item472 Pass 1 F1 remediation

- [x] Verify the immutable Pass 1 report/hash and confirm Windows/macOS source rows have no distributed-crate consumer route.
- [x] Extract the existing offline consumer into a shared helper and add delivered-artifact source/tree/version, SHA/size and full inventory verification.
- [x] Upload one Ubuntu producer crate plus provenance; require Windows/Linux/macOS x both runtimes to download it and execute without generation.
- [x] Add focused negative controls, audit before/after workflow reachability and validate YAML/expressions.
- [x] Execute Windows MSVC/Linux consumers, run required pnpm test, and report macOS/hosted CI as unexecuted.
- [x] Freeze a local implementation commit and save Japanese Pass 2 handoff with path/blob OIDs, logs and crate-input impact; no push/publication. Final report commit/clean status is recorded in external handoff.json.

Results: source be3f2d3, 11 focused controls, actionlint/PyYAML route audit, two identical crate builds (2,877,102 bytes), Windows/Linux x exact runtimes 0.25.10/0.26.13 offline consumers and required WSL pnpm test passed. Hosted jobs/artifact transport, macOS execution and independent Pass 2 remain unexecuted.

## Item472 Pass 2 NB1 Windows line-ending finish

- [x] Verify the immutable Pass 2 report/probe and reproduce the old focused test failure with normal core.autocrlf=true Windows checkout bytes (10 pass / 1 fail).
- [x] Normalize CRLF only inside the workflow routing assertion; retain all routing expectations and add source-derived LF/CRLF success and missing-job/broken-route controls (17 pass for each actual workflow checkout).
- [x] Run Windows focused tests, node syntax check and actionlint. Preserve all non-test/plan/lesson Git OIDs and packaging inputs; do not rebuild the verified crate. External final audit/logs are under artifacts/item472/rust-nb1-crlf-remediation.
- [x] Freeze a local commit from 2c26ed9; final target/tree/diff/OIDs, clean state and required pnpm test outcome are recorded externally after commit. No push/publication; macOS/hosted remain unmeasured.

## Item472 PR108 hosted producer cold-cache correction

- [x] Open one draft PR from the fixed reviewed branch, validate/read back its body and verify remote head/tree.
- [x] Diagnose hosted producer run 51953518246: package/dry-run succeeded, extracted crate offline tests failed because dev dependencies had not been prefetched.
- [x] Prefetch the extracted crate's locked dependencies before its offline tests; preserve offline failure checks and every crate input.
- [x] Verify an empty Cargo cache fails offline before fetch, then passes locked offline tests/doctest after fetch with unchanged lock; focused17, syntax and actionlint pass. Normal push and exact-head jobs/reviews are recorded in the external PR handoff, without polling.

## Item472 / Issue109: coordinated v0.19.0 preparation

- [x] Freeze current main 5cfad7e on a new release-prep branch, preserve the old Rust branch/evidence, verify Issue109 body and main CI snapshot.
- [x] Synchronize current release metadata/docs/changelog to 0.19.0 without editing historical evidence; generate baseline/new C and audit version-only changes before updating strict pins and the Go copy. Windows compiled table proof and schema/Go byte checks passed.
- [x] Re-establish compiled raw/packed proof, generation/Go synchronization and full required contract/native/Wasm/browser/npm/C/Go gates at fixed source. Full pnpm check (including pnpm test), Go tests, fixed-base CST/Query zero-diff and final Wasm-size checks passed.
- [x] Build the self-contained Rust crate twice, measure inventory/hash/size and guard controls, and execute Windows/Linux exact-runtime offline consumers. Both builds: 32 files, 2,877,833 bytes, SHA256 cf52a1d9a0eb789d9ce1a4c9057186bd5a6bfdcf9bf54ae12bc76103071e9575.
- [x] Save fixed commit/tree/path OIDs, generated deltas, logs, original crate and precise owner-only staged-manifest publication instructions externally for scoped review; no push/PR/remote tag/merge/publication in this phase.

Measured source: 6062426d2877890f84d84f9a33b076ead316a22f, tree 9ed53cf88c0504a8fd537088ff875262ef867c07. This completion note is separate from that measurement; staging inputs remain identical. Evidence and the retained owner publication manifest are under artifacts/item472/v019-preparation. v0.19.0 hosted CI remains for the later PR. The old main Rust run failed only because one macOS arm64 consumer runner was not acquired; other jobs succeeded, and no gate/rerun workaround was applied.

