; Syntactic candidates only. Preserve nested/coextensive matches separately.
(call_statement callee: (_) @call.callee) @call.site
(call_expression function: (_) @call.callee) @call.site
(call_statement !callee) @call.site @call.opaque
