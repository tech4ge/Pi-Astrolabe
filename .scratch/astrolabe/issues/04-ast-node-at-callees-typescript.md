Status: ready-for-agent

## Parent

`.scratch/astrolabe/PRD.md`

## What to build

`ast_node_at` and `ast_callees` tools for TypeScript/JavaScript/TSX files.

`ast_node_at` takes a file path, line, and character (1-based), finds the syntax node at that position, and returns the node type, its text range, and its ancestry chain (parent → root). This is language-agnostic — it uses tree-sitter's generic `descendantForPosition` API.

`ast_callees` takes a file path and optional line. Without `line`, it returns all scopes in the file and their outgoing callees. With `line`, it narrows to the enclosing scope only. Uses callee query definitions and enclosing scope types from SuPi.

Follows the same discriminated result type, query-based handler pattern, and formatting layer.

Includes: node-at handler (language-agnostic), callee query definitions + enclosing scope types for TS/JS/TSX (from SuPi), callees handler with scope filtering, result formatting, tool registration, and fixture files + vitest tests.

## Acceptance criteria

- [ ] `ast_node_at` and `ast_callees` registered as Pi tools, callable by the LLM
- [ ] Both return `AstResult<T>` with discriminated union for success/errors
- [ ] `ast_node_at`: returns node type, start/end positions, and ancestry chain for valid positions
- [ ] `ast_node_at`: returns `validation-error` for out-of-bounds positions
- [ ] `ast_node_at`: works for any grammar without language-specific code
- [ ] `ast_callees` without `line`: returns all scopes in file with their callees
- [ ] `ast_callees` with `line`: returns only the enclosing scope and its callees
- [ ] `ast_callees`: identifies function calls, method calls, and constructor calls within TS scopes
- [ ] `ast_callees`: enclosing scope types match SuPi's definitions for TS/JS/TSX
- [ ] `unsupported-language` and `file-access-error` returned appropriately
- [ ] Output is compact text formatted for LLM consumption
- [ ] All vitest tests passing with real parser + real WASM grammar

## Blocked by

- `02-ast-outline-typescript` (query-based handler pattern established here)

## User stories covered

4, 5, 6, 7, 12, 13, 18, 19, 20, 23, 29, 30
