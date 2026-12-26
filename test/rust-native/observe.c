#include <tree_sitter/api.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

extern const TSLanguage *tree_sitter_vba(void);
extern const TSLanguage *tree_sitter_vb6(void);

static void walk(TSNode node, const char *field, unsigned depth) {
  TSPoint a = ts_node_start_point(node), b = ts_node_end_point(node);
  printf("%u\t%s\t%s\t%d\t%d\t%d\t%d\t%d\t%u\t%u\t%u\t%u\t%u\t%u\n",
    depth, field ? field : "-", ts_node_type(node), ts_node_is_named(node),
    ts_node_is_extra(node), ts_node_is_error(node), ts_node_is_missing(node),
    ts_node_has_error(node), ts_node_start_byte(node), ts_node_end_byte(node),
    a.row, a.column, b.row, b.column);
  for (uint32_t i = 0; i < ts_node_child_count(node); i++)
    walk(ts_node_child(node, i), ts_node_field_name_for_child(node, i), depth + 1);
}

int main(int argc, char **argv) {
  if (argc != 3) return 2;
  const TSLanguage *language = strcmp(argv[1], "vba") == 0 ? tree_sitter_vba() :
    strcmp(argv[1], "vb6") == 0 ? tree_sitter_vb6() : NULL;
  if (!language || ts_language_abi_version(language) != 15) return 3;
  FILE *file = fopen(argv[2], "rb");
  if (!file || fseek(file, 0, SEEK_END)) return 4;
  long size = ftell(file);
  if (size < 0 || (unsigned long)size > UINT32_MAX) return 5;
  rewind(file);
  char *source = malloc((size_t)size + 1);
  if (!source || fread(source, 1, (size_t)size, file) != (size_t)size) return 6;
  fclose(file);
  TSParser *parser = ts_parser_new();
  if (!ts_parser_set_language(parser, language)) return 7;
  TSTree *tree = ts_parser_parse_string(parser, NULL, source, (uint32_t)size);
  if (!tree) return 8;
  walk(ts_tree_root_node(tree), NULL, 0);
  ts_tree_delete(tree);
  ts_parser_delete(parser);
  free(source);
  return 0;
}
