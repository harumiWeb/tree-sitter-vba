// Native source-byte probe. Query captures refer to the exact preorder node,
// including when parent and child cover the same source range.
#include <tree_sitter/api.h>
#include <stdio.h>
#include <stdlib.h>

extern const TSLanguage *tree_sitter_vba(void);

static TSNode *nodes;
static size_t count, capacity;

static char *read_file(const char *path, uint32_t *size) {
  FILE *file = fopen(path, "rb");
  if (!file || fseek(file, 0, SEEK_END)) exit(90);
  long n = ftell(file);
  if (n < 0 || n >= UINT32_MAX || fseek(file, 0, SEEK_SET)) exit(91);
  char *bytes = malloc((size_t)n + 1);
  if (!bytes || fread(bytes, 1, n, file) != (size_t)n || fclose(file)) exit(92);
  bytes[n] = 0;
  *size = (uint32_t)n;
  return bytes;
}

static void walk(TSNode node, unsigned depth, const char *field) {
  if (count == capacity) {
    capacity = capacity ? 2 * capacity : 1024;
    nodes = realloc(nodes, capacity * sizeof(*nodes));
    if (!nodes) exit(93);
  }
  nodes[count++] = node;
  TSPoint a = ts_node_start_point(node), b = ts_node_end_point(node);
  uint32_t children = ts_node_child_count(node);
  printf("N\t%u\t%s\t%u\t%u\t%u\t%u\t%u\t%u\t%s\t%d\t%d\t%u\n",
         depth, ts_node_type(node), ts_node_start_byte(node), ts_node_end_byte(node),
         a.row, a.column, b.row, b.column, field ? field : "",
         ts_node_is_named(node), ts_node_is_missing(node), children);
  for (uint32_t i = 0; i < children; ++i)
    walk(ts_node_child(node, i), depth + 1, ts_node_field_name_for_child(node, i));
}

static size_t index_of(TSNode node) {
  uint32_t start = ts_node_start_byte(node);
  size_t lo = 0, hi = count;
  while (lo < hi) {
    size_t mid = lo + (hi - lo) / 2;
    if (ts_node_start_byte(nodes[mid]) < start) lo = mid + 1;
    else hi = mid;
  }
  for (; lo < count && ts_node_start_byte(nodes[lo]) == start; ++lo)
    if (ts_node_eq(node, nodes[lo])) return lo;
  exit(98);
}

int main(int argc, char **argv) {
  if (argc != 5) return 89;
  uint32_t size;
  char *source = read_file(argv[1], &size);
  TSParser *parser = ts_parser_new();
  const TSLanguage *language = tree_sitter_vba();
  if (ts_language_abi_version(language) != 15 ||
      !ts_parser_set_language(parser, language)) return 94;
  TSTree *tree = ts_parser_parse_string(parser, NULL, source, size);
  if (!tree) return 95;
  TSNode root = ts_tree_root_node(tree);
  walk(root, 0, NULL);
  for (int i = 2; i < argc; ++i) {
    uint32_t length, offset;
    TSQueryError error;
    char *text = read_file(argv[i], &length);
    TSQuery *query = ts_query_new(language, text, length, &offset, &error);
    if (!query) {
      fprintf(stderr, "%s offset=%u kind=%d\n", argv[i], offset, error);
      return 96;
    }
    TSQueryCursor *cursor = ts_query_cursor_new();
    ts_query_cursor_exec(cursor, query, root);
    TSQueryMatch match;
    while (ts_query_cursor_next_match(cursor, &match)) {
      printf("M\t%d\t%u\t%u\n", i - 2, match.pattern_index, match.capture_count);
      for (unsigned j = 0; j < match.capture_count; ++j) {
        TSQueryCapture capture = match.captures[j];
        uint32_t len;
        const char *name = ts_query_capture_name_for_id(query, capture.index, &len);
        printf("C\t%.*s\t%zu\n", (int)len, name, index_of(capture.node));
      }
    }
    if (ts_query_cursor_did_exceed_match_limit(cursor)) return 97;
    ts_query_cursor_delete(cursor);
    ts_query_delete(query);
    free(text);
  }
  printf("END\t%zu\t15\n", count);
  free(nodes);
  ts_tree_delete(tree);
  ts_parser_delete(parser);
  free(source);
  return fflush(stdout) || ferror(stdout) ? 99 : 0;
}
