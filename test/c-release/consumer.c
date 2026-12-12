#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <tree_sitter/api.h>

extern const TSLanguage *GRAMMAR(void);

static void require(bool condition, const char *message) {
  if (!condition) {
    fprintf(stderr, "%s\n", message);
    exit(EXIT_FAILURE);
  }
}

static TSQuery *load_query(const TSLanguage *language, const char *path) {
  FILE *file = fopen(path, "rb");
  require(file != NULL, path);
  require(fseek(file, 0, SEEK_END) == 0, path);
  long size = ftell(file);
  require(size > 0 && size <= UINT32_MAX, path);
  rewind(file);
  char *source = malloc(size);
  require(source != NULL, "cannot allocate query buffer");
  require(fread(source, 1, size, file) == (size_t)size, path);
  fclose(file);

  uint32_t offset;
  TSQueryError error;
  TSQuery *query = ts_query_new(language, source, size, &offset, &error);
  free(source);
  if (!query) {
    fprintf(stderr, "%s: query error %u at byte %u\n", path, error, offset);
    exit(EXIT_FAILURE);
  }
  return query;
}

static void print_captures(TSQuery *query, const char *group, TSNode root) {
  TSQueryCursor *cursor = ts_query_cursor_new();
  TSQueryMatch match;
  ts_query_cursor_exec(cursor, query, root);
  while (ts_query_cursor_next_match(cursor, &match)) {
    for (uint16_t i = 0; i < match.capture_count; i++) {
      TSQueryCapture capture = match.captures[i];
      uint32_t length;
      const char *name = ts_query_capture_name_for_id(query, capture.index, &length);
      printf("%s %.*s %u %u\n", group, (int)length, name,
             ts_node_start_byte(capture.node), ts_node_end_byte(capture.node));
    }
  }
  require(!ts_query_cursor_did_exceed_match_limit(cursor), "query exceeded match limit");
  ts_query_cursor_delete(cursor);
}

int main(int argc, char **argv) {
  const char *groups[] = { "tags", "symbols", "calls", "highlights", "folds" };
  require(argc == 7, "expected version and five query paths");
  const TSLanguage *language = GRAMMAR();
  require(ts_language_abi_version(language) == ABI, "unexpected parser ABI");
  const TSLanguageMetadata *metadata = ts_language_metadata(language);
  require(metadata != NULL, "missing parser version metadata");
  char version[16];
  snprintf(version, sizeof(version), "%u.%u.%u",
           metadata->major_version, metadata->minor_version, metadata->patch_version);
  require(strcmp(version, argv[1]) == 0, "unexpected generated parser version");

#ifdef VB6
  // Retry: needs the scanner's LABEL_START. obj.Work uses DOT_IMMEDIATE.
  const char source[] = "Sub Demo()\nRetry:\n  Call obj.Work()\nEnd Sub\n";
#else
  const char source[] = "Sub Demo()\n  Call Work()\nEnd Sub\n";
#endif
  TSParser *parser = ts_parser_new();
  require(ts_parser_set_language(parser, language), "runtime rejected parser language");
  TSTree *tree = ts_parser_parse_string(parser, NULL, source, sizeof(source) - 1);
  require(tree != NULL, "no parse tree");
  TSNode root = ts_tree_root_node(tree);
  if (ts_node_has_error(root)) {
    fprintf(stderr, "%s\n", ts_node_string(root));
    return EXIT_FAILURE;
  }

  fprintf(stderr, "Parsed fixture with ABI %u, version %s\n", ts_language_abi_version(language), version);
  for (int i = 0; i < 5; i++) {
    const char *path = argv[i + 2];
    TSQuery *query = load_query(language, path);
    fprintf(stderr, "Compiled %s\n", path);
    if (i < 3) print_captures(query, groups[i], root);
    ts_query_delete(query);
  }
  ts_tree_delete(tree);
  ts_parser_delete(parser);
  return EXIT_SUCCESS;
}
