Status: ready-for-agent

## Parent

`.scratch/astrolabe/PRD.md`

## What to build

`ast_outline` tool for TypeScript/JavaScript/TSX files. The agent calls `ast_outline` with a file path, the tool parses the file, runs outline query definitions (sourced from syms) against the tree, extracts `@name` captures with ranges and symbol kinds, applies filtering (hide constructors, private fields, non-exported consts, imports), and returns a compact text representation (~30 lines from a 400-line file).

This is the first real tool — it establishes the discriminated `AstResult<T>` type, the query-based handler pattern, the formatting layer, and the `pi.registerTool()` integration. All subsequent tools follow this pattern.

Includes: `AstResult<T>` type definition, outline query definitions for TS/JS/TSX (from syms), outline handler, result formatting, tool registration with TypeBox schema + promptSnippet, and fixture files + vitest tests.

## Acceptance criteria

- [ ] `ast_outline` registered as a Pi tool, callable by the LLM
- [ ] Returns `AstResult<OutlineItem[]>` with discriminated union for success/errors
- [ ] TypeScript fixtures: extracts classes, functions, interfaces, types, enums with correct names and line numbers
- [ ] JS fixture: extracts functions, classes, arrow-function variables
- [ ] TSX fixture: extracts React components and hooks
- [ ] Class methods shown with visibility (public/private/protected)
- [ ] Export status shown on each declaration
- [ ] Parameter names shown (no types)
- [ ] Constructors hidden from output
- [ ] Private fields hidden from output
- [ ] Non-exported consts hidden from output
- [ ] Imports hidden from output (that's `ast_imports`)
- [ ] `unsupported-language` returned for non-TS/JS/TSX files
- [ ] `file-access-error` returned for missing/unreadable files
- [ ] Output is compact text formatted for LLM consumption
- [ ] All vitest tests passing with real parser + real WASM grammar

## Blocked by

- `01-scaffold-runtime-hello-world` (runtime must parse first)

## User stories covered

1, 8, 9, 10, 11, 12, 13, 18, 19, 23, 24, 25, 26, 27
