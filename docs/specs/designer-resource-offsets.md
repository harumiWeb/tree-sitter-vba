# Designer resource offsets

The hidden-token implementation preserves the existing recovery CST. Its
reviewed generated-table storage step is described in
[parser table storage](parser-table-layout.md); the unchanged browser size gate
applies to the resulting artifact.

Both dialects accept bare hexadecimal resource offsets in root header and
`Begin` designer properties, for example `Picture = "X.ctx":003B` in exported
`.frm` / `.ctl` source. Digits, uppercase/lowercase A-F, mixed case and leading
zeroes use the same `[0-9A-Fa-f]+` token already used by VB6. The property name
and resource extension are not validated or resolved.

VBA retains its existing public CST: `frm_property_statement.value` is a
`frm_blob_reference` with `string_literal`, anonymous `:`, and `number_literal`
children, without an `offset` field. The bare-hex token is aliased only here.
VB6 retains `offset: frm_blob_offset` and its optional `$` before the resource
string. VBA does not gain that `$` prefix or other VB6 designer extensions.
Neither dialect's node-types contract changes.

Bare hex offsets have no suffix. VBA also retains its pre-existing
`number_literal` alternative for compatibility, including decimal/digits-only
values with `$ % & ! # @ ^`, signed/fractional/exponent values and `&H` values.
That legacy acceptance is not a claim that an exporter writes those forms.
In particular `123&` remains accepted, whereas bare `003B&` is not extended
into a new valid offset. No new general numeric-literal syntax is introduced.

The reference ends at the offset token, excluding whitespace, comments and
CRLF. Later declarations and real calls retain their fields and ranges.
Procedure statements never gain `frm_blob_reference`. Existing permissive
statement splitting can accept invalid bare-hex-looking expressions without
ERROR; this change does not add semantic validation or repair those trees.

`designer_resource_offsets.txt` in both dialects pins the valid forms and
following declarations/calls. Node binding tests additionally pin all-child
CST/field ownership, CRLF/comment boundaries, legacy numeric forms and invalid
suffixes. The 481-example and full positioned-tree comparisons guard existing
call extraction independently of ERROR/MISSING counts.
