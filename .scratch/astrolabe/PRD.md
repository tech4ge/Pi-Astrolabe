# PRD: Astrolabe — Tree-sitter Code Intelligence Extension

Status: ready-for-agent

## Problem Statement

Pi agents navigate codebases using `grep` and `read`, burning 15–25K tokens per task on file-scanning heuristics. They lack structural awareness — they can't quickly answer "what does this file export?", "what functions are in this class?", or "what does this function call?". Instead they read entire files, scan for patterns, and infer structure from text. This is slow, imprecise, and wasteful.

## Solution

Astrolabe is a Pi extension that provides 5 AST-level tools. Each tool takes a file path and returns structured information extracted via tree-sitter parsing. An agent gets a file's structural map in a single tool call instead of reading the entire file and parsing it mentally.

The tools: `ast_outline` (declarations), `ast_imports` (import statements), `ast_exports` (exported declarations), `ast_node_at` (syntax node at position), `ast_callees` (outgoing calls per scope). All 4 grammars (JS/TS/TSX, Python, Rust) supported from day one.

## User Stories

1. As a Pi agent, I want to see a file's top-level declarations with line numbers, so that I can navigate directly to the function or class I need instead of scanning the whole file
2. As a Pi agent, I want to see which symbols a file exports, so that I can understand its public surface without reading 400 lines
3. As a Pi agent, I want to see a file's imports, so that I can understand its dependencies at a glance
4. As a Pi agent, I want to see what functions are called inside a scope, so that I can trace call chains without reading implementations
5. As a Pi agent, I want to see all scopes and their callees in a file at once, so that I don't need one tool call per function
6. As a Pi agent, I want to narrow callees to a specific enclosing scope by line, so that I can see what a single function calls
7. As a Pi agent, I want to inspect the syntax node and its ancestry at a given position, so that I can understand what AST construct sits at that location
8. As a Pi agent, I want a compact outline (~30 lines from a 400-line file), so that the result fits in context without overwhelming it
9. As a Pi agent, I want to see class methods with their visibility (public/private/protected), so that I can distinguish public API from implementation detail
10. As a Pi agent, I want to see export status on declarations, so that I know which items are part of the module's public interface
11. As a Pi agent, I want to see parameter names (but not types) in outline, so that I get signature shape without verbose type information
12. As a Pi agent, I want clear error feedback when a file's language isn't supported, so that I can fall back to grep instead of guessing
13. As a Pi agent, I want clear error feedback when a file can't be read, so that I know to check the path instead of retrying
14. As a Pi agent, I want AST tools to work for TypeScript, JavaScript, TSX, Python, and Rust files, so that I can use the same structural queries across my primary codebases
15. As a Pi agent running the TDD skill, I want `ast_outline` to show me what a file contains before I write tests, so that I can identify the testing seam without reading the file
16. As a Pi agent running the diagnose skill, I want `ast_callees` to show me what a failing function calls, so that I can form hypotheses about failure propagation
17. As a Pi agent running the improve-codebase-architecture skill, I want `ast_imports` and `ast_exports` to map coupling between modules, so that I can spot tangled dependencies
18. As a Pi agent, I want AST results returned as text formatted for LLM consumption, so that I can reason about structure directly without parsing intermediate formats
19. As a Pi agent, I want the `ast_*` naming convention to signal these are AST-based tools, so that I choose them when I need structural information vs. text search
20. As a Pi agent, I want `ast_node_at` to work for any grammar without language-specific code, so that it's reliable regardless of file type
21. As a user installing Astrolabe, I want the extension to work without native compilation, so that I don't need a C++ toolchain or platform-specific binaries
22. As a user installing Astrolabe, I want WASM grammars bundled with the extension, so that there's no runtime network fetch or npm resolution
23. As a Pi agent, I want unsupported languages to return `unsupported-language` rather than crash, so that I can fall back gracefully
24. As a Pi agent, I want constructors hidden from outline, so that I see meaningful declarations instead of boilerplate
25. As a Pi agent, I want private fields hidden from outline, so that the outline shows the file's interface, not its implementation
26. As a Pi agent, I want non-exported consts hidden from outline, so that the outline isn't cluttered with internal constants
27. As a Pi agent, I want imports excluded from outline (since `ast_imports` covers them), so that the outline shows declarations only
28. As a developer adding a new language to Astrolabe, I want to only add query strings to the relevant maps, so that I don't need to write new AST walkers or tool handlers
29. As a Pi agent, I want `ast_callees` to default to returning all scopes in a file, so that I get a complete call map in one tool call
30. As a Pi agent, I want `ast_callees` with a `line` parameter to narrow to the enclosing scope only, so that I can inspect a single function's calls

## Implementation Decisions

- **web-tree-sitter (WASM) over node-tree-sitter (native)** — no native build step, works wherever Node.js works
- **WASM grammars vendored** under `resources/grammars/`, resolved via `import.meta.url` — no runtime npm resolution or network fetch
- **Lazy grammar loading** — grammars loaded on first use, not at extension startup
- **4 grammars**: JS/TS/TSX (1 WASM — tree-sitter-typescript bundles all three), Python, Rust
- **Query-based multi-grammar approach** — use tree-sitter queries (S-expressions) instead of per-language AST walkers with switch statements. Each grammar maps to query strings. The query engine handles traversal; tools read `@name` captures. Adding a language = adding query strings.
- **Outline queries sourced from syms** (MIT) — proven, tested query definitions for all 4 grammars
- **Callee queries and enclosing scope types sourced from SuPi** (MIT) — proven multi-grammar callee extraction
- **Import/export queries written for all 4 grammars** — JS/TS: `import_statement`/`export_statement`, Python: `import_statement`/`import_from_statement`, Rust: `use_declaration`
- **5 tools**: `ast_outline`, `ast_imports`, `ast_exports`, `ast_node_at`, `ast_callees`
- **No capability broker / WorkspaceRuntime / Planner** — tools call `TreeSitterRuntime` directly
- **Discriminated result type** — every operation returns `AstResult<T>`:
  ```typescript
  type AstResult<T> =
    | { kind: "success"; data: T }
    | { kind: "unsupported-language"; file: string; message: string }
    | { kind: "file-access-error"; file: string; message: string }
    | { kind: "validation-error"; message: string }
    | { kind: "runtime-error"; message: string }
  ```
- **`ast_*` naming convention** — makes substrate explicit to the LLM; if LSP added later, ships as `lsp_*` tools
- **Per-file callees default** — `ast_callees` returns all scopes when `line` is omitted; with `line`, narrows to enclosing scope
- **Outline format**: show top-level declarations, class methods with visibility, line numbers, export status, parameter names only. Hide constructors, private fields, non-exported consts, imports. Target ~30 lines from a 400-line file.
- **No parse cache** — tree-sitter parsing is sub-millisecond; premature optimization
- **No architecture overview injection** — only valuable for monorepos; not this user's workflow
- **Tool results are text-formatted for LLM consumption** — structured `AstResult<T>` internally, but formatted to plain text before returning to the LLM
- **Pi extension API contract** — default export factory receiving `ExtensionAPI`; tools registered via `pi.registerTool()` with TypeBox parameter schemas; results as `{ content: [{ type: "text", text: string }], details: {} }`; tools provide `promptSnippet` and `promptGuidelines`

## Testing Decisions

- **Testing seam: tool handlers** — test each `ast_*` tool as a black box. This is the highest possible seam. Feed fixture files, assert on `AstResult<T>` output. Survives internal refactors.
- **No mocking of tree-sitter** — use the real parser with real WASM grammars. If the tools pass with real grammars, the queries are valid. Mocking tree-sitter would only prove the mock works.
- **Fixture files per grammar** — create representative source files for TS, JS, TSX, Python, and Rust. Each fixture exercises one or more symbol kinds (function, class, method, interface, type, enum, import, export, callee).
- **Good test = tests external behavior only** — assert on the structured output (symbol names, line numbers, kinds, export status), not on internal query strings or parse tree shapes.
- **No prior art in this codebase** — greenfield. Tests establish the pattern.
- **Test runner**: vitest (consistent with Pi ecosystem, works with TypeScript natively)

## Out of Scope

- LSP integration (cross-file callers, type disambiguation — solve later if needed)
- Parse cache (premature — add if profiling shows it matters)
- `ast_query` tool (LLMs can't write reliable tree-sitter S-expressions)
- Architecture overview injection via `before_agent_start` (only useful for monorepos)
- Capability broker / WorkspaceRuntime / Planner abstractions
- Languages beyond JS/TS/TSX, Python, Rust (add on demand — just query strings)
- Diagnostic injection (tree-sitter doesn't produce diagnostics)
- Schema-driven tool registration (not needed for 5 tools with stable schemas)
- Custom TUI rendering for tool results (use default rendering; add if needed later)

## Further Notes

- Full ADR with all architectural decisions and rationale: `docs/adr/ADR-001-tree-sitter-code-intelligence.md`
- Research document with SuPi code excerpts and analysis: `docs/adr/ADR-001-tree-sitter-code-intelligence-research.md`
- SuPi source (reference implementation): `github.com/mrclrchtr/supi` — callee queries, enclosing scope types, and tool handler patterns
- syms source (outline queries): `github.com/saifulapm/syms` — per-grammar tree-sitter query definitions for 14 languages, MIT licensed
- Pi extension API documentation: bundled with Pi at `docs/extensions.md`
- Both reference repos are MIT licensed; attribution required
