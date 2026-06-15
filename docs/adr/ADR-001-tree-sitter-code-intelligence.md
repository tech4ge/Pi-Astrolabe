# ADR-001: Tree-sitter Code Intelligence Extension (Astrolabe)

Build a Pi extension that provides AST-level structural code intelligence via tree-sitter. Agents today navigate codebases with `grep` and `read`, burning 15–25K tokens per task on file-scanning heuristics. Astrolabe gives agents precise structural maps in single tool calls, reducing exploration to 3–5K tokens.

## Platform context

Astrolabe is a **Pi coding-agent extension**. [Pi](https://github.com/earendil-works/pi-mono) is a terminal-based coding agent harness that runs LLM-driven development sessions. Extensions extend Pi's behavior by:

1. **Registering custom tools** via `pi.registerTool()` — tools appear in the LLM's tool schema and can be called during agent turns
2. **Subscribing to lifecycle events** via `pi.on()` — `session_start`, `session_shutdown`, `tool_call`, etc.
3. **Interacting with the user** via `ctx.ui` — notifications, confirmations, custom TUI components

The extension lifecycle: Pi loads extensions from `~/.pi/agent/extensions/` (global) or `.pi/extensions/` (project-local). The default export is a factory function receiving `ExtensionAPI`. Pi calls `session_start` → extension registers tools → LLM calls tools during turns → extension handles `session_shutdown` for cleanup.

Tool registration uses [TypeBox](https://github.com/sinclairzx81/typebox) for parameter schemas. Tool results are `{ content: [{ type: "text", text: string }], details: {} }`. Tools can provide `promptSnippet` (one-liner in system prompt) and `promptGuidelines` (bullets the LLM sees when the tool is active).

## Tool surface

5 tools, all substrate-specific (`ast_*` naming). All tools support all 4 grammars (JS/TS/TSX, Python, Rust) unless noted:

| Tool | Parameters | What it returns | Language notes |
|---|---|---|---|
| `ast_outline` | `{ file }` | Top-level declarations with line numbers and visibility | All 4 grammars |
| `ast_imports` | `{ file }` | Static import statements | All 4 grammars |
| `ast_exports` | `{ file }` | Exported declarations | All 4 grammars |
| `ast_node_at` | `{ file, line, character }` | Syntax node + ancestry at position | Language-agnostic (uses tree-sitter generic API) |
| `ast_callees` | `{ file, line? }` | Outgoing callees per scope (per-file default, optional line filter) | All 4 grammars |

## Key decisions

### web-tree-sitter with vendored WASM grammars (not node-tree-sitter)

`web-tree-sitter` (WASM) over `node-tree-sitter` (native). No native build step — works wherever Node.js works. Grammars vendored as `.wasm` files under `resources/grammars/`, resolved via `import.meta.url`. No runtime npm resolution needed. Lazy grammar loading on first use.

### 4 grammars in Phase 1

JS/TS/TSX (1 WASM — tree-sitter-typescript bundles all three), Python, Rust. Per-grammar query strings sourced from [syms](https://github.com/saifulapm/syms) (MIT — a Rust-based project-wide symbol search tool using tree-sitter) for outline and from SuPi for callees. Other languages (C++, Go, SQL, etc.) added on demand — adding a language is just adding query strings.

### No capability broker

Tools call `TreeSitterRuntime` directly — no `WorkspaceRuntime`, no `StructuralProvider` interface, no `Planner`, no `globalThis` singleton. If LSP is added later, it ships as separate `lsp_*` tools. The `ast_*` naming convention makes the substrate explicit to the LLM — no routing layer needed.

### No architecture overview injection

The `before_agent_start` injection pattern is only valuable for multi-package workspaces. User's projects are single-package Next.js apps. The agent can build its own model on demand with `ast_outline`.

### No parse cache

Tree-sitter parses a typical source file in <1ms. The bottleneck is grammar loading (one-time per session), not repeated parsing. Cache hit rate would be low since agents typically parse a file twice at most (before and after edit — the second parse invalidates the cache anyway). Add if profiling shows it matters.

### Per-file callees default

`ast_callees` returns all scopes in a file when `line` is omitted. With `line`, narrows to the enclosing scope. One call maps a file's entire call surface — fewer tool calls means less agent thrashing.

### Outline format

Show: top-level declarations (classes, functions, types, interfaces, enums), class methods with visibility (`public`/`private`/`protected`), line numbers, export status, parameter names (no types). Hide: constructors (boilerplate), private fields (implementation detail), non-exported consts, imports (that's `ast_imports`). This produces ~30 lines from a 400-line file — a map, not a transcript.

### Tools only, not skills

The extension ships AST tools. Development skills (TDD, diagnose, triage, etc.) remain project-local via `.agents/skills/` and are scaffolded by the existing `setup-matt-pocock-skills` skill. Decoupled distribution: `pi install` gives tools; `setup-matt-pocock-skills` gives workflow.

### Dropped from SuPi's design

- `ast_query` — LLMs can't write reliable tree-sitter S-expression queries. Covered by `rg` fallback.
- `Schema-driven tool registration` — not needed for 5 tools with stable schemas.
- `Diagnostic injection` — tree-sitter doesn't produce diagnostics; deferred to LSP if ever added.
- LSP integration — the 20% gap (cross-file callers, type disambiguation) doesn't justify 30+ source files of LSP client management. Solve later if needed.

## Discriminated result type

Every operation returns `AstResult<T>`:

```typescript
type AstResult<T> =
  | { kind: "success"; data: T }
  | { kind: "unsupported-language"; file: string; message: string }
  | { kind: "file-access-error"; file: string; message: string }
  | { kind: "validation-error"; message: string }
  | { kind: "runtime-error"; message: string }
```

The LLM always gets clear, actionable feedback instead of a stack trace.

## Query-based multi-grammar approach (from syms)

The long-term architecture uses tree-sitter queries to extract symbols. Each grammar maps to query strings — one per symbol kind. Adding a language is just adding query strings, not writing a new AST walker. This matches the [syms](https://github.com/saifulapm/syms) approach: per-grammar query definitions compiled once, executed against any tree.

**Phase 1 uses AST walking** as a stepping stone. Queries require the `Language` object (for `Query` construction) which isn't yet propagated through `ParsedFile`. When `Language` propagation is added, queries replace the walker and adding a language becomes config-only. This is tracked as a future refactor.

Outline query definitions sourced from [syms](https://github.com/saifulapm/syms) (MIT). Callee queries and enclosing scope types from [SuPi](https://github.com/mrclrchtr/supi) (MIT — a curated Pi extension stack by @mrclrchtr that integrates tree-sitter and LSP for code intelligence). Import/export queries written for all 4 grammars (JS/TS: `import_statement`/`export_statement`, Python: `import_statement`/`import_from_statement`, Rust: `use_declaration`).

## Package structure

```
astrolabe/
├── package.json
├── tsconfig.json
├── src/
│   ├── extension.ts           # Entry point: session lifecycle, tool registration
│   ├── tree-sitter/
│   │   ├── runtime.ts          # Parser management (web-tree-sitter + lazy init)
│   │   ├── language.ts         # Grammar detection + WASM path resolution
│   │   ├── coordinates.ts      # Position conversion helpers
│   │   ├── types.ts            # AstResult<T>, OutlineItem, CalleeInfo, etc.
│   │   ├── queries/
│   │   │   ├── outline.ts      # Per-grammar outline query definitions (from syms)
│   │   │   ├── callees.ts       # Per-grammar callee queries + scope types (from SuPi)
│   │   │   └── imports.ts      # Per-grammar import/export query definitions (all 4 grammars)
│   │   └── tools/
│   │       ├── specs.ts        # Tool metadata, schemas, prompt snippets/guidelines
│   │       ├── register.ts     # Tool registration loop
│   │       ├── outline.ts      # Outline handler (runs queries, returns captures)
│   │       ├── imports.ts      # Import handler
│   │       ├── exports.ts      # Export handler
│   │       ├── node-at.ts      # Node-at-position lookup (language-agnostic)
│   │       ├── callees.ts      # Callee handler (runs queries, filters by scope)
│   │       └── formatting.ts   # Result → text formatting for LLM
├── resources/
│   └── grammars/               # Vendored WASM grammars
│       ├── typescript/
│       ├── python/
│       └── rust/
└── scripts/
    └── vendor-wasm.mjs        # Script to vendor WASM grammars from npm packages
```

## Research reference

Full investigation of SuPi's architecture (9 patterns, code excerpts, weaknesses analysis) preserved in [`ADR-001-tree-sitter-code-intelligence-research.md`](./ADR-001-tree-sitter-code-intelligence-research.md).
