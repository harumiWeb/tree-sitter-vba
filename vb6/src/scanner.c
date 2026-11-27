// External scanner for the VB6 dialect.
//
// Job 1: tell a dot (or bang) that touches the token before it from one that
// follows whitespace. VB6 reads `Foo .Bar, x` as a call to Foo with two
// arguments and `Foo.Bar , x` as a call to Foo.Bar with an omitted first
// argument; the grammar cannot see the space, so the scanner emits four tokens
// and the grammar chains members only on the immediate ones. A dot at the start
// of a continued line counts as immediate, because `x("y") _` / `    .Add(...)`
// is a chain. A dot followed by a digit is left to the internal lexer (`.5`).
//
// Job 2: a line label (`Retry:`) exists only at the start of a line (MS-VBAL
// 5.4.1.1, LINE-START); elsewhere `name:` is a call followed by a separator, as
// in `Case Else: Beep2: Exit Sub`. The grammar cannot see the line start, so a
// named label begins with LABEL_START, a zero-width token emitted only when the
// line starts with `name:` (not `name:=`). A line continued with ` _` does not
// start a new line. Statement keywords are excluded: `Else:`, `End:` and the
// like stay statements followed by a colon.
//
// For both jobs the scanner must know whether the line it is on was continued.
// It therefore also produces the `newline` and `line_continuation` tokens (the
// grammar keeps their definitions as the internal fallback) and remembers which
// of the two it produced last. That one byte is the whole state.

#include "tree_sitter/alloc.h"
#include "tree_sitter/parser.h"

#include <string.h>

enum TokenType {
  DOT_IMMEDIATE,
  DOT_SPACED,
  BANG_IMMEDIATE,
  BANG_SPACED,
  LABEL_START,
  NEWLINE,
  LINE_CONTINUATION,
};

// What the scanner produced last, of the tokens that end a physical line.
enum LineEnd {
  ENDED_BY_NEWLINE,
  ENDED_BY_CONTINUATION,
};

typedef struct {
  uint8_t line_end;
} Scanner;

void *tree_sitter_vb6_external_scanner_create(void) {
  Scanner *scanner = ts_calloc(1, sizeof(Scanner));
  scanner->line_end = ENDED_BY_NEWLINE;
  return scanner;
}

void tree_sitter_vb6_external_scanner_destroy(void *payload) { ts_free(payload); }

unsigned tree_sitter_vb6_external_scanner_serialize(void *payload, char *buffer) {
  buffer[0] = (char)((Scanner *)payload)->line_end;
  return 1;
}

void tree_sitter_vb6_external_scanner_deserialize(void *payload, const char *buffer, unsigned length) {
  ((Scanner *)payload)->line_end = length > 0 ? (uint8_t)buffer[0] : ENDED_BY_NEWLINE;
}

static bool is_blank(int32_t c) { return c == ' ' || c == '\t' || c == '\f'; }

static bool is_name_start(int32_t c) {
  return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || c >= 0xC0;
}

static bool is_name_char(int32_t c) {
  return is_name_start(c) || (c >= '0' && c <= '9') || c == '_';
}

// The words that can begin a VB6 statement, or end the enclosing block, as a
// keyword. At the start of a line the internal lexer reads most of them as
// keywords, so `Else:` was never a label; excluding them all means none of them
// can name a label. Lower case, sorted.
static const char *const STATEMENT_KEYWORDS[] = {
  "addressof", "attribute", "beep", "call", "case", "circle", "close", "const",
  "declare", "defbool", "defbyte", "defcur", "defdate", "defdbl", "defdec", "defint",
  "deflng", "defobj", "defsng", "defstr", "defvar", "dim", "do", "else",
  "elseif", "empty", "end", "enum", "erase", "event", "exit", "false",
  "for", "friend", "function", "get", "global", "gosub", "goto", "if",
  "implements", "input", "let", "line", "load", "lock", "loop", "lset",
  "name", "new", "next", "not", "nothing", "null", "on", "open",
  "option", "print", "private", "property", "pset", "public", "put", "raiseevent",
  "redim", "rem", "reset", "resume", "return", "rset", "scale", "seek",
  "select", "set", "static", "stop", "sub", "true", "type", "typeof",
  "unload", "unlock", "wend", "while", "with", "write",
};

static bool is_statement_keyword(const char *word) {
  size_t count = sizeof(STATEMENT_KEYWORDS) / sizeof(STATEMENT_KEYWORDS[0]);
  for (size_t i = 0; i < count; i++) {
    if (strcmp(word, STATEMENT_KEYWORDS[i]) == 0) return true;
  }
  return false;
}

// At the first non-blank character of a line: is this `name:` (and not
// `name:=`)? The token stays zero-width at the name; the name, the blanks and
// the colon are only looked at.
static bool scan_label_start(TSLexer *lexer) {
  lexer->mark_end(lexer);
  char word[16];
  unsigned length = 0;
  bool too_long = false;
  while (is_name_char(lexer->lookahead)) {
    int32_t c = lexer->lookahead;
    if (length + 1 < sizeof(word) && c < 0x80) {
      word[length++] = (char)((c >= 'A' && c <= 'Z') ? c - 'A' + 'a' : c);
    } else {
      too_long = true;  // longer than any keyword, or not ASCII: not a keyword
    }
    lexer->advance(lexer, false);
  }
  while (is_blank(lexer->lookahead)) lexer->advance(lexer, false);
  if (lexer->lookahead != ':') return false;
  lexer->advance(lexer, false);
  if (lexer->lookahead == '=') return false;
  word[length] = '\0';
  if (!too_long && is_statement_keyword(word)) return false;
  lexer->result_symbol = LABEL_START;
  return true;
}

bool tree_sitter_vb6_external_scanner_scan(void *payload, TSLexer *lexer, const bool *valid_symbols) {
  Scanner *scanner = (Scanner *)payload;
  bool want_dot = valid_symbols[DOT_IMMEDIATE] || valid_symbols[DOT_SPACED] ||
                  valid_symbols[BANG_IMMEDIATE] || valid_symbols[BANG_SPACED];
  bool want_label = valid_symbols[LABEL_START];
  bool want_newline = valid_symbols[NEWLINE];
  bool want_continuation = valid_symbols[LINE_CONTINUATION];
  if (!want_dot && !want_label && !want_newline && !want_continuation) return false;

  // Column 0 means the previous token ended a line; the state says how. A token
  // produced in between would have moved the position off column 0.
  bool at_column_zero = lexer->get_column(lexer) == 0;
  bool continued = at_column_zero && scanner->line_end == ENDED_BY_CONTINUATION;
  bool line_start = at_column_zero && !continued;

  bool spaced = false;
  while (is_blank(lexer->lookahead)) {
    spaced = true;
    lexer->advance(lexer, true);
  }
  // The continued line's indentation does not count as spacing.
  if (continued) spaced = false;

  if (lexer->lookahead == '_') {
    // A line continuation is `_`, optional blanks, then a newline. Anything
    // else starting with `_` is an identifier and not ours; the lexer position
    // is reset when we return false.
    if (!want_continuation) return false;
    lexer->advance(lexer, false);
    while (is_blank(lexer->lookahead)) lexer->advance(lexer, false);
    if (lexer->lookahead == '\r') lexer->advance(lexer, false);
    if (lexer->lookahead != '\n') return false;
    lexer->advance(lexer, false);
    lexer->result_symbol = LINE_CONTINUATION;
    scanner->line_end = ENDED_BY_CONTINUATION;
    return true;
  }

  if (lexer->lookahead == '\r' || lexer->lookahead == '\n') {
    if (!want_newline) return false;
    if (lexer->lookahead == '\r') lexer->advance(lexer, false);
    if (lexer->lookahead != '\n') return false;
    lexer->advance(lexer, false);
    lexer->result_symbol = NEWLINE;
    scanner->line_end = ENDED_BY_NEWLINE;
    return true;
  }

  if (want_dot && lexer->lookahead == '.') {
    lexer->advance(lexer, false);
    if (lexer->lookahead >= '0' && lexer->lookahead <= '9') return false;
    lexer->result_symbol = spaced ? DOT_SPACED : DOT_IMMEDIATE;
    return valid_symbols[lexer->result_symbol];
  }
  if (want_dot && lexer->lookahead == '!') {
    lexer->advance(lexer, false);
    lexer->result_symbol = spaced ? BANG_SPACED : BANG_IMMEDIATE;
    return valid_symbols[lexer->result_symbol];
  }
  if (want_label && line_start && is_name_start(lexer->lookahead)) return scan_label_start(lexer);
  return false;
}
