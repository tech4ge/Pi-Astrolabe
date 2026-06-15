# Astrolabe

AST-level structural code intelligence for [Pi](https://github.com/earendil-works/pi-coding-agent), powered by tree-sitter.

## Tools

| Tool | Description | Languages |
|------|-------------|-----------|
| `ast_outline` | Structural outline — declarations, methods, exports | TS/JS/TSX, Python, Rust |
| `ast_imports` | Import statements with kind and source | TS/JS/TSX, Python, Rust |
| `ast_exports` | Export statements with kind | TS/JS/TSX, Python, Rust |
| `ast_node_at` | Syntax node at line:character position (language-agnostic) | All supported grammars |
| `ast_callees` | Function/method calls within each scope, with optional line filter | TS/JS/TSX, Python, Rust |

## Output format

All tools produce compact text formatted for LLM consumption — one item per line, abbreviated kinds, no types.

```
ast_outline →  6 export fn greet(name)
                12 export class Config
                  16 method display()

ast_imports →  1  default  fs from 'fs'
                2  named    readFileSync, write from 'node:fs'

ast_callees →  3  fn processFile: readFileSync, JSON.parse, handleData
                9  fn handleData: console.log
```

## Installing as a local Pi extension

1. **Copy or symlink** this directory into your project's `.pi/extensions/`:

```bash
# Option A: symlink (recommended — stays in sync)
mkdir -p .pi/extensions
ln -s /path/to/astrolabe .pi/extensions/astrolabe

# Option B: copy
mkdir -p .pi/extensions
cp -r /path/to/astrolabe .pi/extensions/astrolabe
```

2. **Install dependencies** in the extension directory:

```bash
cd .pi/extensions/astrolabe
npm install --production
```

3. **Start Pi** — the extension loads automatically:

```bash
pi
```

Pi discovers extensions via `.pi/extensions/*/package.json` → `pi.extensions` field. No configuration needed.

## Installing as a Pi package (global)

Add to any Pi project's `package.json`:

```json
{
  "dependencies": {
    "astrolabe": "file:/path/to/astrolabe"
  }
}
```

Or publish to npm and install by name.

## Supported languages

| Language | File extensions | Grammar |
|----------|----------------|---------|
| TypeScript | `.ts` | `tree-sitter-typescript.wasm` |
| TSX | `.tsx` | `tree-sitter-tsx.wasm` |
| JavaScript | `.js` | `tree-sitter-typescript.wasm` |
| Python | `.py` | `tree-sitter-python.wasm` |
| Rust | `.rs` | `tree-sitter-rust.wasm` |

Grammars are vendored in `resources/grammars/` and loaded lazily on first parse.

## Architecture

- **tree-sitter via WASM** — parsing runs in-process, sub-millisecond per file
- **AST walkers** (Phase 1) — direct tree traversal, not queries. Adding a language = adding walker cases + data entries
- **Discriminated result type** — `AstResult<T>` with `success | unsupported-language | file-access-error | validation-error | runtime-error`
- **No cache** — tree-sitter parsing is fast enough without one
- **No broker/planner** — tools call `TreeSitterRuntime` directly

See `docs/adr/ADR-001-tree-sitter-code-intelligence.md` for full architecture decisions.

## Development

```bash
npm install
npm test          # vitest run
npx tsc --noEmit  # type check
```

## License

MIT
