Status: ready-for-agent

## Parent

`.scratch/astrolabe/PRD.md`

## What to build

Python and Rust grammar support for all 5 tools. Vendor Python and Rust WASM grammars. Add grammar detection by file extension. Add outline queries from syms, callee queries + enclosing scope types from SuPi, and import/export queries for both languages. All 5 tools (`ast_outline`, `ast_imports`, `ast_exports`, `ast_node_at`, `ast_callees`) work for Python and Rust files exactly as they do for TypeScript.

This validates the multi-grammar architecture. Phase 1 uses AST walkers (not queries), so adding a language = adding walker cases + enclosing scope types + helper data to the existing maps. No new handler code — just new data entries.

Includes: vendored Python + Rust WASM grammars, grammar detection by extension, walker additions for outline/import/export in Python and Rust, callee enclosing scope types + callee extraction for Python and Rust, and fixture files + vitest tests for each grammar.

## Acceptance criteria

- [ ] Python WASM grammar loads lazily on first `.py` file parse
- [ ] Rust WASM grammar loads lazily on first `.rs` file parse
- [ ] Grammar detection maps `.py` → Python, `.rs` → Rust, `.ts`/`.tsx`/`.js` → TypeScript
- [ ] `ast_outline` works for Python: extracts functions, classes, methods (with decorator awareness)
- [ ] `ast_outline` works for Rust: extracts functions, structs, enums, traits, type aliases, mod items, impl methods
- [ ] `ast_imports` works for Python: extracts `import` and `from...import` statements
- [ ] `ast_imports` works for Rust: extracts `use` declarations
- [ ] `ast_exports` works for Python and Rust with appropriate query definitions
- [ ] `ast_node_at` works for Python and Rust (language-agnostic, no changes needed)
- [ ] `ast_callees` works for Python and Rust with SuPi's callee queries + enclosing scope types
- [ ] Adding a new language required only adding data entries (walker cases, scope types, imports/exports patterns) to the existing maps — no new handler code
- [ ] All vitest tests passing with real parser + real WASM grammars

## Blocked by

- `02-ast-outline-typescript` (query-based handler pattern + tool registration established here)

## User stories covered

14, 28
