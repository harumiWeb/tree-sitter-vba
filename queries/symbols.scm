; One match per name occurrence. Owner ranges can repeat across headers.
(sub_declaration name: (identifier) @symbol.name) @symbol.sub
(function_declaration name: [(bang_identifier) (identifier)] @symbol.name) @symbol.function
(property_get_declaration name: (identifier) @symbol.name) @symbol.property_get
(property_let_declaration name: (identifier) @symbol.name) @symbol.property_let
(property_set_declaration name: (identifier) @symbol.name) @symbol.property_set
(event_declaration name: (identifier) @symbol.name) @symbol.event
(declare_sub_statement name: (identifier) @symbol.name) @symbol.declare_sub
(declare_function_statement name: (identifier) @symbol.name) @symbol.declare_function
(type_declaration name: (identifier) @symbol.name) @symbol.type
(enum_declaration name: (identifier) @symbol.name) @symbol.enum
(variable_declarator name: [(bang_identifier) (identifier)] @symbol.name) @symbol.variable
(const_declarator name: [(bang_identifier) (identifier)] @symbol.name) @symbol.constant
(parameter name: [(bang_identifier) (identifier)] @symbol.name) @symbol.parameter
(conditional_sub_declaration name: (identifier) @symbol.name) @symbol.sub
(conditional_function_declaration name: [(bang_identifier) (identifier)] @symbol.name) @symbol.function
; Named-child adjacency pairs only the accessor immediately before this name.
(conditional_property_declaration
  accessor: [(get_accessor) (let_accessor) (set_accessor)] @symbol.accessor
  . name: (identifier) @symbol.name) @symbol.property
