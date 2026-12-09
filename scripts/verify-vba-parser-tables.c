/* Lookup algorithm derived from tree-sitter v0.26.9 (language.h/language.c).
 * Copyright (c) 2018 Max Brunsfeld
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 *
 * Independent consumer of compiled tables, following Tree-sitter language.h.
 * This does not parse C or call the table transformer. */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "tree_sitter/parser.h"

extern const TSLanguage *raw_language(void);
extern const TSLanguage *packed_language(void);
extern uint32_t raw_small_count(void), packed_small_count(void);
extern uint32_t raw_map_count(void), packed_map_count(void);
extern uint32_t raw_action_count(void), packed_action_count(void);

#define REQUIRE(x) do { if (!(x)) { fprintf(stderr, "table verification failed at line %d: %s\n", __LINE__, #x); exit(1); } } while (0)

/* Exact lookup algorithm used by the runtime; absent symbols return zero. */
static uint16_t lookup(const TSLanguage *self, TSStateId state, TSSymbol symbol) {
  if (state >= self->large_state_count) {
    uint32_t index = self->small_parse_table_map[state - self->large_state_count];
    const uint16_t *data = &self->small_parse_table[index];
    uint16_t group_count = *(data++);
    for (unsigned i = 0; i < group_count; i++) {
      uint16_t section_value = *(data++);
      uint16_t symbol_count = *(data++);
      for (unsigned j = 0; j < symbol_count; j++) {
        if (*(data++) == symbol) return section_value;
      }
    }
    return 0;
  }
  return self->parse_table[state * self->symbol_count + symbol];
}

/* Check bounds, duplicates and the runtime lookahead iteration order. */
static unsigned lookaheads(const TSLanguage *l, uint32_t state, uint32_t length,
                          uint16_t *symbols, uint16_t *values) {
  unsigned count = 0;
  if (state < l->large_state_count) {
    for (uint32_t sym = 0; sym < l->symbol_count; sym++) {
      uint16_t value = l->parse_table[state * l->symbol_count + sym];
      if (value) { symbols[count] = (uint16_t)sym; values[count++] = value; }
    }
  } else {
    uint32_t at = l->small_parse_table_map[state - l->large_state_count];
    REQUIRE(at < length);
    uint16_t groups = l->small_parse_table[at++];
    uint8_t seen[419] = {0};
    for (unsigned g = 0; g < groups; g++) {
      REQUIRE(at + 2 <= length);
      uint16_t value = l->small_parse_table[at++];
      uint16_t n = l->small_parse_table[at++];
      REQUIRE(n > 0 && at + n <= length && value != 0);
      for (unsigned j = 0; j < n; j++) {
        uint16_t sym = l->small_parse_table[at++];
        REQUIRE(sym < l->symbol_count && !seen[sym] && count < l->symbol_count);
        seen[sym] = 1;
        symbols[count] = sym; values[count++] = value;
      }
    }
  }
  return count;
}

/* language.c handles these sentinels before calling lookup, avoiding OOB. */
static void sentinel_entry(const TSLanguage *l, uint16_t symbol,
                           unsigned *count, int *reusable, const TSParseAction **actions) {
  (void)l;
  REQUIRE(symbol == UINT16_MAX || symbol == UINT16_MAX - 1);
  *count = 0; *reusable = 0; *actions = NULL;
}

int main(int argc, char **argv) {
  REQUIRE(argc == 3);
  const TSLanguage *a = raw_language(), *b = packed_language();
  REQUIRE(sizeof(uint16_t) == 2 && sizeof(uint32_t) == 4);
  REQUIRE(a->abi_version == 15 && b->abi_version == 15);
  REQUIRE(a->state_count == 16057 && b->state_count == 16057);
  REQUIRE(a->symbol_count == 419 && b->symbol_count == 419);
  REQUIRE(a->token_count == 181 && b->token_count == 181);
  REQUIRE(a->large_state_count == 7527 && b->large_state_count == 7511);
  REQUIRE(raw_map_count() == a->state_count - a->large_state_count);
  REQUIRE(packed_map_count() == b->state_count - b->large_state_count);
  REQUIRE(raw_action_count() == packed_action_count());
  REQUIRE(!memcmp(a->parse_actions, b->parse_actions, raw_action_count() * sizeof(TSParseActionEntry)));
  REQUIRE(!memcmp(a->lex_modes, b->lex_modes, a->state_count * sizeof(TSLexerMode)));
  REQUIRE(!memcmp(a->public_symbol_map, b->public_symbol_map, a->symbol_count * sizeof(TSSymbol)));
  REQUIRE(a->alias_count == b->alias_count && a->field_count == b->field_count);
  REQUIRE(a->keyword_capture_token == b->keyword_capture_token);
  FILE *before = fopen(argv[1], "wb"), *after = fopen(argv[2], "wb");
  REQUIRE(before && after);
  uint64_t entries = 0, zero = 0, terminals = 0, gotos = 0, sentinels = 0;
  uint32_t raw_max_map = 0, packed_max_map = 0;
  for (uint32_t i = 0; i < raw_map_count(); i++) if (a->small_parse_table_map[i] > raw_max_map) raw_max_map = a->small_parse_table_map[i];
  for (uint32_t i = 0; i < packed_map_count(); i++) if (b->small_parse_table_map[i] > packed_max_map) packed_max_map = b->small_parse_table_map[i];
  for (uint32_t state = 0; state < a->state_count; state++) {
    uint16_t sa[419], sb[419], va[419], vb[419];
    unsigned na = lookaheads(a, state, raw_small_count(), sa, va);
    unsigned nb = lookaheads(b, state, packed_small_count(), sb, vb);
    REQUIRE(na == nb && !memcmp(sa, sb, na * sizeof(uint16_t)) && !memcmp(va, vb, na * sizeof(uint16_t)));
    for (uint32_t sym = 0; sym < a->symbol_count; sym++) {
      uint16_t x = lookup(a, (TSStateId)state, (TSSymbol)sym);
      uint16_t y = lookup(b, (TSStateId)state, (TSSymbol)sym);
      if (x != y) { fprintf(stderr, "lookup mismatch state=%u symbol=%u raw=%u packed=%u\n", state, sym, x, y); return 1; }
      unsigned char xb[2] = {(unsigned char)x, (unsigned char)(x >> 8)};
      unsigned char yb[2] = {(unsigned char)y, (unsigned char)(y >> 8)};
      REQUIRE(fwrite(xb, 1, 2, before) == 2 && fwrite(yb, 1, 2, after) == 2);
      entries++; if (!x) zero++;
      if (sym < a->token_count) {
        terminals++;
        REQUIRE(x < raw_action_count() && y < packed_action_count());
        const TSParseActionEntry *ax = a->parse_actions + x, *by = b->parse_actions + y;
        REQUIRE(x + 1 + ax->entry.count <= raw_action_count());
        REQUIRE(y + 1 + by->entry.count <= packed_action_count());
        REQUIRE(ax->entry.count == by->entry.count && ax->entry.reusable == by->entry.reusable);
        REQUIRE(!memcmp(ax + 1, by + 1, ax->entry.count * sizeof(TSParseActionEntry)));
      } else { gotos++; REQUIRE(x < a->state_count); }
    }
    for (unsigned j = 0; j < 2; j++) {
      unsigned ca, cb; int ra, rb; const TSParseAction *aa, *ab;
      sentinel_entry(a, (uint16_t)(UINT16_MAX - j), &ca, &ra, &aa);
      sentinel_entry(b, (uint16_t)(UINT16_MAX - j), &cb, &rb, &ab);
      REQUIRE(ca == cb && ra == rb && aa == ab); sentinels++;
    }
  }
  REQUIRE(!fclose(before) && !fclose(after));
  printf("{\"lookupEntries\":%llu,\"zeroEntries\":%llu,\"terminalEntries\":%llu,\"gotoEntries\":%llu,\"sentinelEntryChecks\":%llu,\"lookaheadSequences\":16057,\"differences\":0,\"rawLargeStates\":7527,\"packedLargeStates\":7511,\"rawSmallValues\":%u,\"packedSmallValues\":%u,\"rawMaxMapOffset\":%u,\"packedMaxMapOffset\":%u}\n",
    (unsigned long long)entries, (unsigned long long)zero, (unsigned long long)terminals,
    (unsigned long long)gotos, (unsigned long long)sentinels,
    raw_small_count(), packed_small_count(), raw_max_map, packed_max_map);
  return 0;
}
