Status: ready-for-agent

## Parent

`.scratch/astrolabe/PRD.md`

## What to build

Pi extension scaffold + tree-sitter runtime proving web-tree-sitter + vendored WASM grammar loading works end-to-end. The extension loads in Pi, initialises the Parser on first use, loads the TypeScript WASM grammar lazily, and successfully parses a TypeScript file to produce a tree root node. No tools yet — just the scaffold and runtime.

This is a HITL slice because the user must validate that the extension actually loads and runs inside Pi before building tools on top.

Includes: package.json, tsconfig.json, extension entry point (default export factory), TreeSitterRuntime module (Parser init, lazy grammar loading, WASM path resolution via `import.meta.url`), vendor script for WASM grammars, and the vendored TypeScript WASM grammar.

## Acceptance criteria

- [ ] `pi -e ./path/to/extension` starts without errors
- [ ] Extension logs successful tree-sitter Parser initialisation on first tool use
- [ ] Extension logs successful TypeScript grammar loading from vendored WASM
- [ ] Parsing a TypeScript fixture file produces a non-null tree with a root node
- [ ] Vitest smoke test passes: parse TS file → assert root node exists
- [ ] No native compilation step required — pure WASM via web-tree-sitter
- [ ] WASM grammar resolved from `resources/grammars/` via `import.meta.url`, no runtime npm resolution

## Blocked by

None — can start immediately
