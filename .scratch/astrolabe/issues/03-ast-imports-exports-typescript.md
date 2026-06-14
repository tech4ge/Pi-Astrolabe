Status: ready-for-agent

## Parent

`.scratch/astrolabe/PRD.md`

## What to build

`ast_imports` and `ast_exports` tools for TypeScript/JavaScript/TSX files. The agent calls either tool with a file path, the tool parses the file, runs import/export queries, and returns structured information about the file's dependencies and public surface.

`ast_imports` returns: import source, imported names, import kind (named, default, namespace, side-effect). `ast_exports` returns: exported name, export kind (named, default, re-export), and source for re-exports.

Follows the same discriminated result type, query-based handler pattern, and formatting layer established by `ast_outline`.

Includes: import/export query definitions for TS/JS/TSX, import handler, export handler, result formatting, tool registration, and fixture files + vitest tests.

## Acceptance criteria

- [ ] `ast_imports` and `ast_exports` registered as Pi tools, callable by the LLM
- [ ] Both return `AstResult<T>` with discriminated union for success/errors
- [ ] TypeScript fixtures: extracts named imports, default imports, namespace imports, side-effect imports
- [ ] TypeScript fixtures: extracts named exports, default exports, re-exports
- [ ] JS and TSX fixtures: same coverage as TS
- [ ] Import source paths included in output
- [ ] Re-export source paths included in output
- [ ] `unsupported-language` returned for non-TS/JS/TSX files
- [ ] `file-access-error` returned for missing/unreadable files
- [ ] Output is compact text formatted for LLM consumption
- [ ] All vitest tests passing with real parser + real WASM grammar

## Blocked by

- `02-ast-outline-typescript` (query-based handler pattern established here)

## User stories covered

2, 3, 12, 13, 17, 18, 23
