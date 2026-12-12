# Minimal Code Intelligence Query Pack

The resources implement the scope approved from design Issue #81 in implementation
Issue #82 and ADR 0009. They expose syntax, not semantic symbols or a bound call
graph. New source controls and the grouped adapter require separate independent
review; the previously reviewed Item148 annotations do not certify them.

## Entrypoints and delivery

`queries/code-intelligence.json` format 1 explicitly maps `vba` and `vb6` to the
shared `tags.scm`, `symbols.scm` and `calls.scm`. Format version is a registry
format, not a second release version. Paths are relative to package/repository
root. Standard `tree-sitter.json` still selects the shared tags and separate
`highlights.scm` (VBA) / `highlights-vb6.scm` (VB6); the existing highlights drift
check is retained. Folds remain shared. Custom keys do not enter Tree-sitter's
standard grammar registry.

The npm `queries/*` inventory includes all four pack resources. Read the registry
and its resource paths from the same package version. For a repository example:

```js
import { readFile } from 'node:fs/promises';
import { loadQueryResources } from './examples/code-intelligence/consumer.mjs';
const packageRoot = new URL('./', import.meta.url);
const queries = await loadQueryResources(
  path => readFile(new URL(path, packageRoot), 'utf8'), 'vba');
```

For installed npm resources, set `packageRoot` to the installed package root.
The example module lives in this repository; it is not an added Node binding API.
Browser builds copy the resources beside the Wasm and expose `query-consumer.mjs`:

```js
import { loadQueryResources } from './query-consumer.mjs';
const queries = await loadQueryResources(async path => {
  const response = await fetch(new URL(path, import.meta.url));
  if (!response.ok) throw new Error(`Query resource HTTP ${response.status}`);
  return response.text();
}, 'vba');
```

Resource loading is separate from compiling queries with a consumer's chosen
Tree-sitter binding. The browser smoke test verifies HTTP retrieval; both dialects
compile through the pinned native CLI. Go vendoring and standalone release Wasm
do **not** automatically include queries. Go users must deliver matching resources
separately. Go embed APIs are deferred. The
[generated C release archives](c-release-artifacts.md) include the registry and
matching query files.

## Capture contracts

Every capture targets a named node. Ranges cover the complete captured node as
zero-based UTF-8 byte offsets `[start,end)`, retaining spelling, bang suffixes,
CRLF and Unicode bytes. No trimming, case folding or suffix removal occurs.
Different matches may repeat identical owner ranges. Each name occurrence stays
separate; duplicate captures and duplicate groups retain multiplicity.

### Tags

Existing 14 patterns retain names, targets, spans and multiplicity. Four appended
patterns add conditional Sub/Function/Property and Event definitions. Each match
has exactly one `name` and one definition capture. The name is an `identifier`,
except conditional Function also permits `bang_identifier`. Tags for ordinary
bang Function/variable/constant are not newly promised: their old identifier-only
patterns remain unchanged.

| Capture | Captured owner node |
| --- | --- |
| `definition.function` | Sub, Function, Declare Sub/Function, conditional Sub/Function |
| `definition.method` | Property Get/Let/Set, conditional Property, Event |
| `definition.type` / `definition.enum` | Type / Enum declaration |
| `definition.var` / `definition.constant` | Variable / const declarator |
| `definition.label` | Label / line-number statement |

Function/method follow standard tags categories; type/enum/var/constant/label are
existing repository extensions. Event uses standard method classification; its
precise event role is available in symbols. Conditional matches repeat the full
conditional declaration as owner, one match per header name, without choosing
an active branch. Tags add no call/reference captures.

### Symbols

One match has one `symbol.name` and one owner role below. `symbol.name` targets
the owner's `name` field. It accepts `identifier`, with `bang_identifier` also
accepted for Function, variable, const and parameter. The owner capture covers
the entire declaration/declarator/parameter. No `symbol.owner` capture is needed:
the role capture itself supplies the owner node.

| Owner role capture | Root type |
| --- | --- |
| `symbol.sub` | `sub_declaration`, `conditional_sub_declaration` |
| `symbol.function` | `function_declaration`, `conditional_function_declaration` |
| `symbol.property_get` / `_let` / `_set` | Respective ordinary Property declaration |
| `symbol.property` | `conditional_property_declaration` |
| `symbol.event` | `event_declaration` |
| `symbol.declare_sub` / `_function` | Corresponding Declare statement |
| `symbol.type` / `symbol.enum` | Type / Enum declaration |
| `symbol.variable` / `symbol.constant` | `variable_declarator` / `const_declarator` |
| `symbol.parameter` | `parameter` |

Only conditional Property additionally requires exactly one `symbol.accessor`,
targeting its `get_accessor`, `let_accessor` or `set_accessor` node. Named-child
adjacency to this match's name prevents combining another header's accessor.
The example derives precise Get/Let/Set role from that capture. Do not flatten
all accessors and names and take a cross product, zip by emission order, or join
by spelling. Ordinary accessor role is encoded directly in its role capture.
One owner with repeated conditional names legitimately produces multiple matches.

`symbol.type` means a Type declaration role, never a type annotation. Public
type/visibility/modifier captures, UDT members and Enum members are deferred.
Optional `As`/visibility/modifier fields do not change capture optionality: a
present matched declaration still has one name and one role. Zero-argument
headers have no parameter matches; comma-separated variables have separate
declarator matches. Each parameter match is separate from its procedure match.

### Calls

| Capture | Node / per-match cardinality |
| --- | --- |
| `call.site` | Entire `call_statement` or `call_expression`; exactly one |
| `call.callee` | Statement `callee` or expression `function` field; exactly one when structured, absent when opaque |
| `call.opaque` | Entire `call_statement !callee`, coextensive with site; exactly one only when opaque |

Structured and opaque patterns are mutually exclusive. Callee accepts any named
field node: it may be an identifier, a whole member wrapper, or a nested call
expression. Do not convert it to a terminal member name by range-only guessing.
Nested and coextensive nodes remain distinct matches. A call expression remains
call-or-index-unbound; no array/Function/default-property distinction is made.
VBA `Foo .Bar, x` has no callee field: return site/opaque without a fabricated
Foo callee. VB6 currently exposes a structured Foo for this source. Neither result
resolves a runtime binding, With receiver, COM member or compilation condition.

## Consumer context and demonstrated subset

`examples/code-intelligence/consumer.mjs` illustrates per-match role/name pairing,
nearest syntactic procedure scope, conditional header byte identities,
If/ElseIf/Else branches and shared bodies. It consumes an application's normalized
positioned CST records and query groups; it is not the benchmark walker or a
new parser/binding API. Parent and direct field ownership distinguish coextensive
wrappers. Application adapters must preserve those relationships, not just spans.
Shared Property bodies retain the owner plus all header occurrences; a single
accessor role is not assigned to a shared body. Active branches are never selected.

Recovery needs CST context outside the query. ERROR ancestors/descendants and
MISSING nodes owned through the ordered CST keep invalid sites separate from
healthy successors. Metadata, Attribute, COM references, resource/numeric hex,
strings and comments are not converted from text into calls. Query results alone
do not certify VBA semantic validity or valid execution.

Nine source-first fixtures cover declarations/Event/Declare/Type/Enum, ordinary
Get/Let/Set, conditional Sub and Function including bang names, conditional
Get/Let/Set and ElseIf, zero arguments, multiple variables, VBA-only PtrSafe,
explicit/implicit/bare/member/nested/expression/call-or-index calls, CRLF/non-BMP,
VBA opaque syntax, coextensive Print wrappers, metadata negatives and incomplete
member-call recovery. Their exact expectations and source hashes were authored
before executing those queries. The bang fixture's initial unsupported VBA
bang-suffixed return assignments were removed before executing its queries;
the guarantee concerns bang declarations, not bang assignments. Mixed conditional
accessor fixtures are syntactic controls with VBE semantic validity unverified.
Unlisted forms and general third-party accuracy are not guaranteed by these samples.

## Grouped compatibility and strict adapter

The existing ordered CST/schema/flat capture observations remain. The new test-only
adapter observes a multiset of groups: each contains root type/span and its
capture multiset (name/type/span/text). Pattern indices, CLI match numbers and
capture emission order are diagnostics, never public stable identities. Groups
with identical roots still preserve different name occurrences and duplicates.
Changing group partitions can therefore fail even if the flat multiset is equal.

The pinned CLI 0.26.9 query writer emits one `pattern:` line per match and raw
single-row capture text; multirow captures omit text/ID. Reuse the existing
strict framing/UTF-8/raw query text handling. Unknown output, bad IDs, partial
groups, field/root ambiguity, empty stdout, warnings (including match-limit
warnings), compile/spawn/signal failures and unsupported query syntax fail with
exit2. Filename-only stdout is legitimate zero matches. Format validation cannot
detect all complete-record truncation; independent source expectations and base
comparisons remain necessary. `queryShapes` deliberately recognizes only the
shipped shallow named-field query subset, not arbitrary predicates/quantifiers.
New query syntax requires adapter review rather than a generic fallback.

On a fresh CLI environment, run `pnpm exec tree-sitter init-config` before
comparisons or query tests. Otherwise CLI 0.26.9 emits a parser-directory
configuration warning even when queries succeed using the current dialect.
CI initializes this configuration before both the trusted-base and candidate
checks; the strict adapter still rejects all nonempty query stderr.

### Issue82 introduction correction in CI

The legacy CST gate keeps its normal PR merge-base or push before/after comparison.
The pack gate has one bounded correction rule for `feat/code-intelligence-item181`:
only a non-forced push descended from reviewed head
`ae576840c226c0eaf0cf8a2b57ba55026d8c88f8`, with registry/checker tracked in both
before and head, can use the PR's fixed main merge-base
`564e60716a0e94fb69ea95b940bf59821284fc33` while main still lacks both resources.
The default branch must be fetched successfully and still equal that fixed base.
The head must preserve all 72 reviewed approval entries exactly; its input digest
is still checked normally. Stale, unused, expired or unapproved differences fail.

This is necessary because the same exact manifest cannot bind both main and a
feature correction's previous head. It does not introduce multiple-base manifests
or relax approval validation. Other feature branches and main/default-branch pushes
keep the normal event base. Once fetched main owns the registry/checker, this
feature branch also keeps its event base and the base-owned checker. A registry or
checker removal stays on that trusted event base instead of selecting the older
introduction baseline. Missing default metadata, unavailable refs, inconsistent
default pack state, unknown events, force-pushes and non-ancestor push history fail.
If fetched main owns the pack but an old event base does not, fail and require
integration of the current default base instead of restarting candidate introduction.
`build/query-pack-selection.json` records the selected/legacy base, before/head/target
SHAs, ref, reason and actual checker authority; selection failures record exit2.

Run `pnpm test:query-pack` after parser preparation. Compare fixed commits with:

```sh
node scripts/check-query-pack.mjs --repo . --base <SHA> --head <SHA> --report pack.json
```

Registry/path/resource hashes, capture vocabulary, source/expected coverage,
flat captures and grouped differences require exact approvals. Query additions
are not automatically schema-pure-additive changes. Pack approvals live in
`test/query-pack/approvals.json`, using the existing exact `{base,input_digest,
entries:[{id,reason,migration,expires}]}` rules. Its input digest covers every
candidate tracked mode/blob/path except both approval files, preventing circular
approval dependencies. The legacy manifest still uses its original digest,
which includes the pack approval file; bind the pack manifest first, then legacy.
Expired, unused, wildcard and stale approvals fail. Owner review is required;
manifest content is not owner authentication.

First introduction keeps the base-owned legacy checker and separately runs the
candidate pack checker, recording its untrusted introduction authority. Subsequent
bases run the base-owned pack checker and observe candidate removal as differences.
No permanent bootstrap or silent skip is added. Existing extraction report format
2 is unchanged; this independent test-only observation series uses format 1.
No version bump, tag, release, remote CI, real fork, performance or Excel validation
is performed by this contract change.
