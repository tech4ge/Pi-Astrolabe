# Astrolabe

AST-level structural code intelligence for [Pi](https://github.com/earendil-works/pi-coding-agent), powered by [tree-sitter](https://tree-sitter.github.io/tree-sitter/).

Astrolabe gives coding agents cheap, structured access to a file's declarations, imports, exports, and call graph — without reading the entire file. Tools parse via WASM in <1ms and return ~5 lines of compact output instead of hundreds of lines of source code.

## Tools

| Tool | What it does | When to reach for it |
|------|-------------|---------------------|
| `ast_outline` | Declarations, classes, methods, exports | "What's in this file?" — before reading it |
| `ast_imports` | Import statements with kind and source | "What does this file depend on?" |
| `ast_exports` | Export statements with kind | "What does this module expose?" |
| `ast_node_at` | Syntax node at a line:column position | "What sits at this position?" — structural inspection |
| `ast_callees` | Function/method calls within each scope | "What does this function call?" — data flow tracing |

## Output format

All tools produce compact text — one item per line, abbreviated kinds, no types. Designed for LLM consumption, not human reading.

```
ast_outline →  6 export fn greet(name)
                12 export class Config
                  16 method display()

ast_imports →  1  default  fs from 'fs'
                2  named    readFileSync, write from 'node:fs'

ast_callees →  3  fn processFile: readFileSync, JSON.parse, handleData
                9  fn handleData: console.log
```

## Supported languages

| Language | Extensions | Notes |
|----------|-----------|-------|
| TypeScript | `.ts` | Full support |
| TSX | `.tsx` | Full support |
| JavaScript | `.js` | Uses TypeScript grammar |
| Python | `.py` | Functions, classes, decorators, from-imports |
| Rust | `.rs` | Functions, structs, impls, traits, enums, use, macros |

`ast_node_at` works for **any** tree-sitter grammar — it's language-agnostic.

## Install

### In a Pi project (recommended)

```bash
pi install -l /path/to/astrolabe
```

This installs to project settings (`.pi/settings.json`). Remove `-l` for a global install.

### Try without installing

```bash
pi -e /path/to/astrolabe
```

### Manual

Symlink into your project's `.pi/extensions/`:

```bash
mkdir -p .pi/extensions
ln -s /path/to/astrolabe .pi/extensions/astrolabe
cd .pi/extensions/astrolabe && npm install --production
```

## Usage

Once installed, the tools appear automatically in Pi sessions. The LLM discovers them via the system prompt. No configuration needed.

Example workflow for exploring a file:

```
ast_outline src/auth/login.ts     → see what's declared
ast_imports src/auth/login.ts     → see dependencies
ast_callees src/auth/login.ts      → see what login() calls
read src/auth/login.ts             → only if you need implementation detail
```

To encourage the LLM to prefer AST tools over blanket file reads, add this to your project's `AGENTS.md`:

```markdown
## Codebase Navigation
ALWAYS run `ast_outline` on a file before reading it. Use `ast_imports`, `ast_exports`, and `ast_callees` to understand dependencies and call flow without reading the full file. Read files only for specific sections after orientation.
```

## Architecture

- **tree-sitter via WASM** — parsing runs in-process, sub-millisecond per file. No external servers.
- **Vendored grammars** — WASM grammars live in `resources/grammars/` and load lazily on first parse of each language.
- **AST walkers** (Phase 1) — direct tree traversal. Adding a language = adding walker cases + data entries to existing maps. No new handler code.
- **Discriminated result type** — `AstResult<T>` returns `success | unsupported-language | file-access-error | validation-error | runtime-error`. Every tool handles all variants.
- **No cache** — tree-sitter parsing is fast enough without one.
- **No broker** — tools call `TreeSitterRuntime` directly. No intermediary.

See `docs/adr/ADR-001-tree-sitter-code-intelligence.md` for full architecture decisions.

## Development

```bash
npm install
npm test            # vitest run (52 tests)
npx tsc --noEmit    # type check
```

### Project structure

```
src/
  extension.ts          Pi extension entry point — registers all 5 tools
  runtime.ts            TreeSitterRuntime — lazy init, grammar loading, parseFile
  tools/
    outline.ts          ast_outline — declaration extraction + formatting
    imports-exports.ts  ast_imports + ast_exports — import/export extraction
    node-at.ts          ast_node_at — position-based node lookup + ancestry
    callees.ts          ast_callees — per-scope call extraction
resources/grammars/     Vendored WASM grammars (typescript, tsx, python, rust)
test/
  fixtures/             Sample source files for each language
  tools/                Per-tool test suites
docs/adr/              Architecture decision records
```

### Adding a language

1. Vendor the WASM grammar to `resources/grammars/<language>/`
2. Add the extension mapping in `src/runtime.ts` (`EXTENSION_TO_LANGUAGE`)
3. Add walker cases in `outline.ts`, `imports-exports.ts`, `callees.ts`
4. Add `ENCLOSING_SCOPE_TYPES` entries in `callees.ts`
5. Add fixture files and tests
6. Update tool descriptions in `extension.ts`

## License

MIT

---

Built and used in production by [Tech4ge](https://tech4ge.au) — managed agentic systems for Australian mid-market businesses. We run our own company on these tools.

