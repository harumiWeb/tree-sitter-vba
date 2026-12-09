# Exported Conditional Event Attributes

An exported `Event` declaration inside a conditional-compilation branch may
be followed immediately by one or more newline-terminated `Attribute` lines.
Both dialects preserve these as `attribute_statement` siblings of
`event_declaration` inside that branch's `preprocessor_block`, matching the
sibling representation at module level. They must not become calls whose
callee is `Attribute`, even when a tree has no `ERROR` or `MISSING` nodes.

The Event's existing `visibility`, `name`, `parameters`, and source range
describe only the declaration. Attributes retain their own `name`, `value`,
and source range. No new public node or field is introduced; only the child
types of `preprocessor_block` gain `attribute_statement`. Later branches and
declarations keep their existing ownership and ranges.

The Event's newline and the subsequent attribute list are independently
optional in the hidden preprocessor item. Requiring the newline changes the
existing bare Event separator behavior, including colon-separated Events.
Consuming a newline while requiring attributes can put an attribute-free
branch into recovery. Both paths must remain valid, including trailing blank
lines and comments, without making attributes arbitrary statements or
arbitrary preprocessor items. The allowance ends at the next non-attribute
item; it does not match attributes to an Event by semantic name lookup.

Existing conditional procedure attributes continue to use the branch-body
ownership in [ADR 0003](../adr/0003-conditional-procedure-branch-bodies.md).
Compilation constants, active-branch selection, and compiler acceptance are
not evaluated.

Both dialects pin these shapes in `test/corpus/conditional_event_attributes.txt`.
Native binding tests assert fields, ranges, branch ownership, later calls, and
ordinary Event/module Attribute controls. Native/browser parity includes the
multiple-branch fixture.
