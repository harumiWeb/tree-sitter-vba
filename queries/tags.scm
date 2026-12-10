(sub_declaration
  name: (identifier) @name) @definition.function

(function_declaration
  name: (identifier) @name) @definition.function

(property_get_declaration
  name: (identifier) @name) @definition.method

(property_let_declaration
  name: (identifier) @name) @definition.method

(property_set_declaration
  name: (identifier) @name) @definition.method

(type_declaration
  name: (identifier) @name) @definition.type

(enum_declaration
  name: (identifier) @name) @definition.enum

(declare_sub_statement
  name: (identifier) @name) @definition.function

(declare_function_statement
  name: (identifier) @name) @definition.function

(label_statement
  name: (identifier) @name) @definition.label

(label_statement
  name: (line_number_literal) @name) @definition.label

(line_number_statement
  number: (line_number_literal) @name) @definition.label

(variable_declarator
  name: (identifier) @name) @definition.var

(const_declarator
  name: (identifier) @name) @definition.constant

; Conditional headers remain separate occurrences with repeated owner ranges.
(conditional_sub_declaration name: (identifier) @name) @definition.function
(conditional_function_declaration name: [(identifier) (bang_identifier)] @name) @definition.function
(conditional_property_declaration name: (identifier) @name) @definition.method
; Standard tags category; symbols.scm exposes the precise event role.
(event_declaration name: (identifier) @name) @definition.method
