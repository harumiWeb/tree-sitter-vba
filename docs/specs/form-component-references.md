# Form component reference syntax

Both dialects accept exported `.frm` and `.ctl` component references in the
existing header/designer property context:

```vb
Object = "{6B7E6392-850A-101B-AFC0-4210102A8DA7}#1.2#0"; "COMDLG32.OCX"
```

The existing `frm_property_statement` owns `name: identifier` (`Object`), the
anonymous `=` token, and `value: frm_object_reference`. That reference owns
`class: string_literal`, an anonymous `;`, and `file: string_literal`. Each
string includes its quotes in its range. Whitespace, trailing comments and
newlines retain their existing ownership; the reference ends at the closing
quote of the file string. VBA adds this node and the `class` / `file` fields
to its public CST; the existing VB6 contract is unchanged.

The values follow the existing string-literal syntax, including escaped
quotes. GUID, version and LCID text is opaque, as in VB6: it is not validated,
resolved or loaded. Multiple references, mixed case, tabs, CRLF and absent
OCX files require no COM registration or filesystem access. Like existing
designer properties, recognition is structural rather than filename-based;
the property grammar also applies inside `Begin` blocks. It does not enforce
the exporter-specific ordering of all header metadata or restrict property
names to `Object`.

Procedure assignments, calls and member uses of `Object` keep their existing
trees. A semicolon-separated pair of strings in a procedure remains invalid
and must not become a component reference through recovery. This extension
does not change resource offsets (`frm_blob_reference`), add a VBA scanner,
enable other VB6 features, transcode legacy input, or provide semantic analysis.

`form_component_references.txt` in each dialect, the Node structural test and
native/Wasm parity fixtures pin these boundaries. The malformed procedure
case deliberately keeps each dialect's prior recovery tree.
