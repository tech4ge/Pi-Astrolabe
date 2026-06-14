# ADR-001: Tree-sitter Code Intelligence Extension (Astrolabe)

**Status**: Proposed  
**Date**: 2026-06-14  
**Decision scope**: Architecture and implementation approach for a Pi coding-agent extension that provides AST-level code intelligence

---

## Context and Motivation

Pi coding agents currently navigate codebases at the text level — using `grep`, `read`, and `bash` commands. This is the equivalent of navigating a city by reading every building's sign vs. using a map. Agents cannot distinguish a function definition from a call, understand scope boundaries, or trace callers without burning tokens on heuristically fragile `rg` searches.

This ADR proposes **Astrolabe**: a Pi extension that gives agents structural AST intelligence via tree-sitter, bundled with a portable harness of process-driven development skills. The name is intentional — an astrolabe is an ancient navigation instrument, and **AST**rolabe is an AST-based navigation tool.

### The concrete problem (LabHub as reference project)

LabHub is a 43K-line Next.js/TypeScript codebase with a clean layered architecture:

```
actions/   → thin UI entry points, delegate to services
services/  → business logic, transactional orchestration
repositories/ → PostgREST data access
app/api/   → webhooks, cron, plugin endpoints
```

When an agent executes any of the development skills (TDD, diagnose, zoom-out, improve-architecture, to-prd), the first step is always "explore the codebase." This exploration burns 15–25K tokens per task on file-reading and grep-based understanding. Tree-sitter could reduce this to 3–5K tokens by providing structural maps, precise references, and interface surfaces in single tool calls.

---

## Investigation Findings

### 1. SuPi — Reference Implementation

Repository: [github.com/mrclchtr/supi](https://github.com/mrclchtr/supi) (v1.12.0, MIT license)

SuPi is a curated Pi extension stack by @mrclrchtr. It is the only existing Pi extension that integrates tree-sitter and LSP for code intelligence. The relevant packages are:

| Package | Purpose |
|---|---|
| `@mrclrchtr/supi-tree-sitter` | AST-level structural analysis (6 tools) |
| `@mrclrchtr/supi-lsp` | Language Server Protocol integration (10 tools) |
| `@mrclrchtr/supi-code-intelligence` | Architecture briefs, call tracing, impact assessment (6 tools) |
| `@mrclrchtr/supi-code-runtime` | Shared capability broker between the above |
| `@mrclrchtr/supi-core` | Common utilities (project root detection, path resolution, context pruning) |

#### Architecture: Three-Layer Substrate Model

```
┌────────────────────────────────────────────────────────┐
│  supi-code-intelligence (Consumer layer)               │
│  Tools: code_brief, code_map, code_relations,          │
│         code_affected, code_pattern, code_refactor      │
│  Planner routes each request to best available substrate│
│  Auto-injects architecture overview on session_start    │
└───────────────┬────────────────────┬───────────────────┘
                │                    │
        ┌───────▼────────┐   ┌──────▼─────────────┐
        │  supi-lsp      │   │ supi-tree-sitter   │
        │  (Semantic)    │   │ (Structural)       │
        │                │   │                    │
        │  10 LSP tools  │   │ 6 AST tools        │
        │  hover, def,   │   │ outline, imports,   │
        │  refs, impl,   │   │ exports, node-at,  │
        │  rename, diag, │   │ query, callees      │
        │  symbols, etc. │   │                    │
        │                │   │ web-tree-sitter     │
        │  vscode-lsp    │   │ + 14 vendored WASM  │
        │  client libs   │   │ grammars            │
        └───────┬────────┘   └──────┬─────────────┘
                │                    │
        ┌───────▼────────────────────▼──────────────────┐
        │  supi-code-runtime (Glue layer)               │
        │                                                │
        │  WorkspaceRuntime: capability registry keyed   │
        │  by cwd (semantic + structural slots per ws)   │
        │                                                │
        │  SemanticProvider interface                    │
        │  StructuralProvider interface                  │
        │  Discriminated CodeResult<T> type              │
        │                                                │
        │  globalThis singleton for cross-package sharing│
        └────────────────────────────────────────────────┘
```

#### Key Pattern 1: WorkspaceRuntime Capability Broker

SuPi's smartest architectural decision. Instead of packages importing each other directly, `supi-lsp` and `supi-tree-sitter` register themselves as capability providers into a shared `WorkspaceRuntime` at `session_start`. The consumer (`supi-code-intelligence`) reads from it.

```typescript
// supi-code-runtime/src/workspace/runtime.ts

export class WorkspaceRuntime {
  readonly #workspaces = new Map<string, WorkspaceCapabilities>();

  getWorkspace(cwd: string): WorkspaceCapabilities {
    return this.#workspaces.get(cwd) ?? createDefaultCapabilities();
  }

  registerSemantic(cwd: string, provider: SemanticProvider): void {
    const refactorAvailable = hasRefactorCapability(provider);
    const existing = this.#workspaces.get(cwd);
    if (existing) {
      existing.semantic = { state: { kind: "ready" }, provider, refactorAvailable };
    } else {
      this.#workspaces.set(cwd, {
        semantic: { state: { kind: "ready" }, provider, refactorAvailable },
        structural: createDefaultCapabilities().structural,
      });
    }
  }

  registerStructural(cwd: string, provider: StructuralProvider): void {
    // Similar pattern — replaces structural slot without touching semantic
  }

  clearWorkspace(cwd: string): void { this.#workspaces.delete(cwd); }
}
```

The `globalThis` + `Symbol.for` singleton ensures all jiti module instances share the same registry, even when packages have duplicate `node_modules` copies:

```typescript
const RUNTIME_SYMBOL = Symbol.for("@mrclrchtr/supi-code-runtime/default-runtime");

export function getDefaultWorkspaceRuntime(): WorkspaceRuntime {
  const g = globalThis as Record<symbol, unknown>;
  let runtime = g[RUNTIME_SYMBOL] as WorkspaceRuntime | undefined;
  if (!runtime) {
    runtime = new WorkspaceRuntime();
    g[RUNTIME_SYMBOL] = runtime;
  }
  return runtime;
}
```

**Why this matters**: The capability broker means the system degrades gracefully. Only LSP installed? Semantic tools work. Only tree-sitter? Structural tools work. Both? Code-intelligence routes each request to the best substrate. Neither? Everything degrades to search. This is the right abstraction for a composable extension system.

**Our decision**: Adopt this pattern. Even as a single-substrate extension initially, it sets us up for adding LSP later and keeps the substrate cleanly separated from skill logic.

#### Key Pattern 2: web-tree-sitter + Vendored WASM Grammars

SuPi chose `web-tree-sitter` (WASM) over `node-tree-sitter` (native). This is the correct call for a Pi extension:

- No native build step — works wherever Node.js works
- Grammars vendored as `.wasm` files under `resources/grammars/<id>/` — no runtime npm resolution needed
- 14 languages supported: JS, TS, TSX, Python, Rust, Go, C, C++, Java, Kotlin, Ruby, Bash, HTML, R, SQL
- Lazy grammar loading — only parse what you need
- Concurrent parser initialization with dedup'd promises

```typescript
// supi-tree-sitter/src/session/runtime.ts (simplified)

export class TreeSitterRuntime {
  private parserModule: typeof import("web-tree-sitter") | undefined;
  private parsers = new Map<GrammarId, ParserEntry>();
  private parserPromises = new Map<GrammarId, Promise<ParserEntry>>();

  private async ensureParserInit(): Promise<typeof import("web-tree-sitter")> {
    if (this.parserModule) return this.parserModule;
    const mod = await import("web-tree-sitter");
    await mod.Parser.init();
    this.parserModule = mod;
    return mod;
  }

  async ensureGrammarParser(grammarId: GrammarId): Promise<ParserEntry> {
    const existing = this.parsers.get(grammarId);
    if (existing) return existing;
    const pending = this.parserPromises.get(grammarId);
    if (pending) return pending;
    const promise = this.createGrammarParser(grammarId);
    this.parserPromises.set(grammarId, promise);
    try { return await promise; }
    finally { this.parserPromises.delete(grammarId); }
  }

  async parseFile(filePath: string): Promise<TreeSitterResult<...>> {
    const grammarId = detectGrammar(filePath);
    if (!grammarId) return { kind: "unsupported-language", file: filePath, message: "..." };
    const source = fs.readFileSync(resolvedPath, "utf-8");
    const entry = await this.ensureGrammarParser(grammarId);
    const tree = entry.parser.parse(source);
    return { kind: "success", data: { tree, source, resolvedPath, grammarId } };
  }
}
```

Grammar resolution is fully self-contained — no runtime npm lookups:

```typescript
// supi-tree-sitter/src/language.ts

const GRAMMAR_WASM: Record<GrammarId, string> = {
  javascript: "tree-sitter-javascript.wasm",
  typescript: "tree-sitter-typescript.wasm",
  tsx: "tree-sitter-tsx.wasm",
  python: "tree-sitter-python.wasm",
  rust: "tree-sitter-rust.wasm",
  go: "tree-sitter-go.wasm",
  // ... 14 languages total
};

const resourcesDir = path.resolve(sourceDir, "../resources/grammars");

export function resolveGrammarWasmPath(grammarId: GrammarId): string {
  const wasmFile = GRAMMAR_WASM[grammarId];
  const vendoredPath = path.join(resourcesDir, grammarId, wasmFile);
  if (!fs.existsSync(vendoredPath)) {
    throw new Error(`Vendored WASM grammar not found for "${grammarId}". Run vendor script.`);
  }
  return vendoredPath;
}
```

**Our decision**: Adopt this exact approach. `web-tree-sitter` + vendored WASM grammars.

#### Key Pattern 3: Discriminated Result Type

Every tree-sitter operation returns a `TreeSitterResult<T>`:

```typescript
// supi-tree-sitter/src/types.ts

export type TreeSitterResult<T> =
  | { kind: "success"; data: T }
  | { kind: "unsupported-language"; file: string; message: string }
  | { kind: "file-access-error"; file: string; message: string }
  | { kind: "validation-error"; message: string }
  | { kind: "runtime-error"; message: string };
```

This means the LLM always gets clear, actionable feedback instead of a stack trace. `"No tree-sitter grammar configured for .yaml"` is far more useful than `Error: Cannot read property 'parse' of undefined`.

**Our decision**: Adopt this pattern exactly.

#### Key Pattern 4: Per-Language AST Queries for Callees

Instead of one generic AST walker, SuPi maintains a map of tree-sitter queries per grammar:

```typescript
// supi-tree-sitter/src/tool/callees.ts

const CALLEE_QUERIES: Partial<Record<GrammarId, string>> = {
  javascript: "(call_expression function: (_) @callee) (new_expression constructor: (_) @callee)",
  typescript: "(call_expression function: (_) @callee) (new_expression constructor: (_) @callee)",
  tsx: "(call_expression function: (_) @callee) (new_expression constructor: (_) @callee)",
  python: "(call function: (_) @callee)",
  rust: "(call_expression function: (_) @callee) (macro_invocation) @callee",
  go: "(call_expression function: (_) @callee)",
  c: "(call_expression function: (_) @callee)",
  cpp: "(call_expression function: (_) @callee)",
  java: "(method_invocation name: (_) @callee) (object_creation_expression type: (_) @callee)",
  kotlin: "(call_expression . (_) @callee)",
  ruby: "(call method: (_) @callee)",
  bash: "(command . (_) @callee)",
  r: "(call function: (_) @callee)",
};

const ENCLOSING_SCOPE_TYPES: Record<GrammarId, ReadonlySet<string>> = {
  javascript: new Set(["function_declaration", "method_definition", "arrow_function", "function_expression"]),
  typescript: new Set(["function_declaration", "method_definition", "arrow_function", "function_expression"]),
  python: new Set(["function_definition"]),
  rust: new Set(["function_item"]),
  go: new Set(["function_declaration"]),
  c: new Set(["function_definition"]),
  // etc.
};
```

This makes callees work across all 14 supported languages with correct scope nesting detection and inner-scope filtering (nested functions are excluded from parent scope callees).

**Our decision**: Adopt this pattern. Start with the same query set; expand as needed.

#### Key Pattern 5: Tool-Spec-Driven Registration

SuPi derives tool metadata, schemas, and prompt surfaces from a single spec source:

```typescript
// supi-tree-sitter/src/tool/tool-specs.ts

export const TREE_SITTER_TOOL_SPECS: readonly TreeSitterToolSpec[] = [
  {
    name: "tree_sitter_outline",
    label: "Tree-sitter Outline",
    description: "Shallow JS/TS outline of top-level declarations and supported members.",
    promptSnippet: "tree_sitter_outline — quick JS/TS outline",
    promptGuidelines: ["Use tree_sitter_outline(file) for a quick JS/TS outline."],
    paramSchemaKey: "fileOnly",
  },
  // ... 6 tools
];

// Registration iterates specs:
export function registerFocusedTreeSitterTools(pi, getRuntime) {
  for (const spec of TREE_SITTER_TOOL_SPECS) {
    pi.registerTool({
      name: spec.name,
      label: spec.label,
      description: spec.description,
      promptSnippet: spec.promptSnippet,
      promptGuidelines: spec.promptGuidelines,
      parameters: PARAM_SCHEMAS[spec.paramSchemaKey],
      execute: createExecute(HANDLER_MAP[spec.name], getRuntime),
    });
  }
}
```

This ensures the tool surface (what the LLM sees) never drifts from the metadata that drives it.

**Our decision**: Adopt this pattern.

#### Key Pattern 6: Auto-injected Architecture Overview

Code-intelligence builds a project model from `package.json` manifests at session start and injects it as a hidden context message via `before_agent_start`:

```typescript
// supi-code-intelligence/src/code-intelligence.ts

export default function codeIntelligenceExtension(pi: ExtensionAPI) {
  pi.on("before_agent_start", async (_event, ctx) => {
    if (hasInjectedOverview) return;
    hasInjectedOverview = true;

    const model = await buildArchitectureModel(ctx.cwd);
    if (!model || model.modules.length === 0) return;

    const data = buildOverviewData(model);
    const overview = renderOverview(data);
    if (!overview) return;

    return {
      message: {
        customType: "code-intelligence-overview",
        display: false,     // hidden from user, but sent to LLM
        content: overview,
      },
    };
  });
}
```

The model builder scans manifests for workspace structure, dependency edges, and entrypoints — no deep AST analysis, just cheap metadata:

```typescript
// supi-code-intelligence/src/model.ts (simplified)

export async function buildArchitectureModel(cwd: string): Promise<ArchitectureModel | null> {
  const root = findProjectRoot(cwd, PROJECT_MARKERS, cwd);
  const rootManifest = readPackageJson(root);
  const workspaceModules = await detectWorkspaceModules(root, rootManifest);
  // ... builds ModuleInfo[] with internal/external deps, leaf status, entrypoints
  // ... computes DependencyEdge[] between modules
  return { root, name, description, modules: workspaceModules, edges };
}
```

**Our decision**: Adopt this pattern. Significant token savings — the agent starts every session knowing the project structure.

#### Key Pattern 7: LSP Integration

SuPi's LSP extension is comprehensive but operationally heavy (30+ source files). It:

- Spawns and manages language server processes via `vscode-jsonrpc` / `vscode-languageserver-protocol`
- Tracks open files, sends `didOpen`/`didChange`/`didClose` notifications
- Collects and surfaces diagnostics with stale-detection and pruning
- Provides 10 full LSP tools: hover, definition, references, implementation, document symbols, workspace symbols, diagnostics, rename, code actions, recover

The LSP tools work through a `SemanticProvider` interface:

```typescript
// supi-code-runtime/src/capability/types.ts

export interface SemanticProvider {
  references(filePath: string, position: CodePosition): Promise<CodeLocation[] | null>;
  implementation(filePath: string, position: CodePosition): Promise<CodeLocation[] | null>;
  documentSymbols(filePath: string): Promise<CodeSymbol[] | null>;
  workspaceSymbols(query: string): Promise<CodeSymbol[] | null>;
  rename?(file: string, position: CodePosition, newName: string): Promise<RefactorResult>;
  codeActions?(file: string, position: CodePosition): Promise<RefactorResult[]>;
}
```

LSP is valuable (real "go to definition" across files, true "find all references") but requires a running language server binary. SuPi handles this gracefully (degrades to "unavailable" when no server exists).

**Our decision**: Defer LSP to a future phase. Tree-sitter alone handles 80% of structural needs. The capability broker is designed so we can add a `supi-lsp`-equivalent later without changing the skill layer.

#### Key Pattern 8: Confidence-Aware Routing

The code-intelligence `Planner` reads capability state and routes each tool request to the best available substrate:

```typescript
// supi-code-intelligence/src/planner/planner.ts

export function routeFor(cwd: string, tool: CodeIntelligenceToolName, relationsKind?): PlannerRoute {
  const availability = readAvailability(cwd);
  if (tool === "code_relations") {
    const preferred = relationsKind === "callees"
      ? structuralOnly(availability)   // callees → tree-sitter (structural)
      : semanticOnly(availability);    // callers → LSP (semantic)
    return withPreferred(availability, preferred);
  }
  if (tool === "code_affected") return withPreferred(availability, semanticOnly(availability));
  if (tool === "code_refactor") return withPreferred(availability, availability.refactorAvailable ? "semantic" : "unavailable");
  return withPreferred(availability, briefPreferred(availability)); // semantic preferred, structural fallback
}
```

**Our decision**: Adopt the planner concept, but simplified for tree-sitter-only. When LSP is added later, the planner expands.

#### Key Pattern 9: Diagnostic Injection

SuPi's LSP extension injects diagnostic context into every `before_agent_start` event. It:

1. Prunes deleted files from the LSP client pool
2. Refreshes open diagnostics
3. Re-syncs stale module resolution
4. Formats diagnostic results as a `lsp-context` custom message
5. Prunes old diagnostic messages from context on each turn via the `context` event

This means the agent always knows about type errors, lint issues, etc. before making changes.

```typescript
// supi-lsp/src/handlers/diagnostic-injection.ts (simplified)

pi.on("before_agent_start", async (_event, ctx) => {
  if (!state.manager || !state.lspActive) { removeLspTools(pi); return; }
  ensureLspToolsActive(pi);
  // ... refresh, prune, resync
  const diagnostics = state.manager.getOutstandingDiagnosticSummary(state.inlineSeverity);
  const content = formatDiagnosticsContext(diagnostics, 3, detailed, staleWarning);
  return {
    message: { customType: "lsp-context", content, display: true,
      details: { contextToken, promptContent: content, diagnostics } }
  };
});
```

**Our decision**: Defer to LSP phase. Tree-sitter doesn't produce diagnostics.

---

### 2. SuPi's Weaknesses (Our Improvement Opportunities)

#### W1: No AST Caching

Every SuPi tool call re-parses the file from scratch (`runtime.parseFile()` reads fs + parses). After each operation, `tree.delete()` is called. When an agent makes 5–10 calls to the same file in a session, this is wasteful.

**Our improvement**: Add a per-session parse cache with file-change invalidation. Tree-sitter supports incremental parsing via `tree.edit()` + `parser.parse(newSource, oldTree)`. We should:

1. Cache `{ tree, source, mtime }` per file path
2. On `tool_result` events for `edit`/`write` tools, invalidate the cached entry for changed files
3. Optionally: use `fs.watch` to catch external changes
4. When cache hit: return the cached tree (deep-copy if mutation is needed)
5. When cache miss: parse and cache

```typescript
// Proposed caching layer

interface CacheEntry {
  tree: Tree;
  source: string;
  mtimeMs: number;
  grammarId: GrammarId;
}

class TreeSitterCache {
  private cache = new Map<string, CacheEntry>();

  async getOrParse(filePath: string, runtime: TreeSitterRuntime): Promise<TreeSitterResult<CacheEntry>> {
    const resolvedPath = runtime.resolvePath(filePath);
    const stat = fs.statSync(resolvedPath);
    const cached = this.cache.get(resolvedPath);
    if (cached && cached.mtimeMs === stat.mtimeMs) {
      return { kind: "success", data: cached };
    }
    const result = await runtime.parseFile(filePath);
    if (result.kind !== "success") return result;
    const entry: CacheEntry = {
      tree: result.data.tree,
      source: result.data.source,
      mtimeMs: stat.mtimeMs,
      grammarId: result.data.grammarId,
    };
    this.cache.set(resolvedPath, entry);
    return { kind: "success", data: entry };
  }

  invalidate(filePath: string): void {
    this.cache.delete(path.resolve(filePath));
  }

  invalidateAll(): void {
    this.cache.clear();
  }

  dispose(): void {
    for (const [, entry] of this.cache) entry.tree.delete();
    this.cache.clear();
  }
}
```

Cache invalidation via `tool_result` event:

```typescript
pi.on("tool_result", async (event) => {
  if (event.toolName === "edit" || event.toolName === "write") {
    const filePath = (event.input as { path?: string })?.path;
    if (filePath) cache.invalidate(filePath);
  }
});
```

#### W2: JS/TS-Only Outline

SuPi's `outline()`, `imports()`, and `exports()` all check `isJsTsGrammar()` and refuse other languages:

```typescript
// supi-tree-sitter/src/session/session.ts
async outline(file: string): Promise<TreeSitterResult<OutlineItem[]>> {
  const parseResult = await runtime.parseFile(file);
  if (parseResult.kind !== "success") return parseResult;
  if (!isJsTsGrammar(parseResult.data.grammarId)) {
    return { kind: "unsupported-language", file, message: `outline is not supported for ${grammarId} files` };
  }
  // ...
}
```

This is unnecessary — tree-sitter parses all 14 grammars, and outlines are generically extractable. Only imports/exports are truly JS/TS-specific (module systems differ).

**Our improvement**: Make outline work for all grammars using the tree-sitter tags query system (which is language-agnostic) plus a generic declaration-type heuristic. For Python, extract `function_definition`, `class_definition`, `decorated_definition`. For Rust, extract `function_item`, `impl_item`, `struct_item`, etc. Fall back to a generic "named declarations" approach for any grammar.

```typescript
// Proposed: per-grammar outline node types (simplified)

const OUTLINE_DECLARATION_TYPES: Record<GrammarId, string[]> = {
  javascript: ["function_declaration", "class_declaration", "variable_declarator", "method_definition", "lexical_declaration"],
  typescript: ["function_declaration", "class_declaration", "interface_declaration", "type_alias_declaration", "enum_declaration", "variable_declarator", "method_definition", "lexical_declaration", "abstract_class_declaration"],
  tsx: ["function_declaration", "class_declaration", "interface_declaration", "type_alias_declaration", "enum_declaration", "variable_declarator", "method_definition", "lexical_declaration", "abstract_class_declaration"],
  python: ["function_definition", "class_definition", "decorated_definition"],
  rust: ["function_item", "impl_item", "struct_item", "enum_item", "trait_item", "type_item", "const_item"],
  go: ["function_declaration", "method_declaration", "type_declaration"],
  c: ["function_definition", "struct_specifier", "enum_specifier", "type_definition"],
  cpp: ["function_definition", "class_specifier", "struct_specifier", "enum_specifier", "namespace_definition", "template_declaration"],
  java: ["class_declaration", "method_declaration", "interface_declaration", "enum_declaration", "constructor_declaration"],
  kotlin: ["function_declaration", "class_declaration", "object_declaration", "companion_object"],
  ruby: ["method", "singleton_method", "class", "module"],
  bash: ["function_definition"],
  html: ["element"],  // limited value; consider skipping
  r: ["function_definition"],
  sql: ["create_function", "create_table", "create_view"],
};
```

For imports/exports, keep them JS/TS-only but provide a per-grammar adapter for Python (`import_statement`, `import_from_statement`) and Go (`import_declaration`) as a stretch goal.

#### W3: No Cross-File Symbol Resolution

Tree-sitter is used only per-file in SuPi. No symbol index, no import resolution, no "go to definition" from tree-sitter. All cross-file work is delegated to LSP. This means without an LSP server, you can't navigate across files.

**Our improvement (v2 scope)**: Build a lightweight symbol index by:
1. Scanning all files in the project (lazy, on first cross-file tool call)
2. Extracting definitions using the per-grammar outline types above
3. Building `Map<symbolName, Array<{ file, line, kind }>>`
4. For TS/JS: resolving imports by walking `import { X } from './y'` → `y.ts` / `y/index.ts`
5. Providing an `ast_find_refs` tool that uses the index for cross-file reference finding

This is complex and should be phased:

- **Phase 1**: Per-file tools only (scope of initial build)
- **Phase 2**: Symbol index + `ast_find_refs` + `ast_goto_def`
- **Phase 3**: LSP integration for full semantic analysis

#### W4: No tool_result Invalidation

SuPi doesn't watch for file changes or invalidate the TreeSitterRuntime when the agent edits files. The LSP side tracks this (via `didChange` notifications), but tree-sitter side parses whatever's on disk at call time. This means tree-sitter output can be stale mid-edit.

**Our improvement**: The caching layer + `tool_result` invalidation described in W1 solves this.

---

### 3. The Skills Harness

LabHub uses 14 skills in `.agents/skills/`, orchestrated by `AGENTS.md` which defines a process state machine:

```
TRIAGE ──► PLAN ──► BRANCH ──► TDD-LOOP ──► COMMIT ──► REVIEW ──► FIX ──► ASK-MERGE ──► DONE
```

The skills are:

| Skill | Purpose | Tree-sitter enhancement |
|---|---|---|
| `caveman` | Ultra-compressed communication mode | N/A (communication only) |
| `tdd` | Red-green-refactor loop with vertical slicing | `ast_outline` for interface surfaces, `ast_exports` for test seam identification |
| `diagnose` | Reproduce → hypothesise → instrument → fix | `ast_callees` for call chain tracing, `ast_find_refs` for impact analysis |
| `grill-with-docs` | Stress-test plans against domain model | `ast_outline` for code-vs-description comparison |
| `to-prd` | Turn conversation context into a PRD | `ast_outline` across modules for codebase state understanding |
| `to-issues` | Break PRDs into vertical-slice issues | `ast_callees` for dependency-aware slicing |
| `triage` | Move issues through state machine | N/A (issue tracker ops) |
| `improve-codebase-architecture` | Find deepening opportunities | **Critical**: `ast_imports`/`ast_exports` for deletion test, `ast_callees` for coupling analysis |
| `zoom-out` | Get a map of relevant modules and callers | **Critical**: `ast_outline` + `ast_callees` directly fulfill this skill |
| `frontend-design` | Production-grade frontend interfaces | N/A |
| `shadcn` | shadcn/ui component management | N/A |
| `supabase-postgres-best-practices` | Postgres performance rules | N/A |
| `vercel-react-best-practices` | React/Next.js optimization rules | N/A |
| `setup-matt-pocock-skills` | Scaffold per-repo skill configuration | N/A (setup only) |

**Token savings estimate for LabHub (43K lines TS)**:

| Task | Current tokens | With tree-sitter | Savings |
|---|---|---|---|
| Understand `allocation.service.ts` (35.8K) | Read full file (~5K) or skim with grep | `ast_outline` → 30-line summary + targeted `read` of 3 functions (~1K) | ~80% |
| Find all callers of `allocateOrderInventory` | `rg "allocateOrderInventory"` ~40 hits → filter noise (~3K) | `ast_find_refs` → exact call sites (~0.5K) | ~70% |
| Map service layer dependencies | `grep "^import"` across 30 services (~4K) | `ast_imports` + `ast_exports` per service (~0.5K) | ~85% |
| `zoom-out` on inventory domain | Read 6-8 files in services/repos/actions (~8K) | `ast_callees` + `ast_outline` on 3 files (~1.5K) | ~75% |
| `improve-architecture` scout pass | Read 15-20 files (~15K) | `ast_outline` on 30 files + `ast_callees` on 5 (~4K) | ~70% |

---

### 4. Pi Extension API Reference

Pi extensions are TypeScript modules that receive `ExtensionAPI` and can:

- `pi.registerTool()` — register tools callable by the LLM
- `pi.on("session_start")` — initialize at session start
- `pi.on("session_shutdown")` — cleanup at session end
- `pi.on("before_agent_start")` — inject context into the system prompt or context messages
- `pi.on("tool_result")` — intercept/modify tool results (for cache invalidation)
- `pi.on("tool_call")` — intercept/block/modify tool calls
- `pi.on("context")` — modify messages non-destructively
- `pi.registerCommand()` — register `/commands`
- `ctx.ui` — user interaction (notify, confirm, select, etc.)

Extension locations: `~/.pi/agent/extensions/*.ts` (global) or `.pi/extensions/*.ts` (project-local). Loaded via jiti (TypeScript works without compilation).

Key types for tool registration:

```typescript
pi.registerTool({
  name: "ast_outline",
  label: "AST Outline",
  description: "Structural outline of a source file — functions, classes, methods, imports, exports",
  promptSnippet: "ast_outline — structural code outline",
  promptGuidelines: ["Use ast_outline(file) for a structural outline of a source file."],
  parameters: Type.Object({ file: Type.String({ description: "File path" }) }, { additionalProperties: false }),
  async execute(toolCallId, params, signal, onUpdate, ctx) {
    // ...
    return {
      content: [{ type: "text", text: "..." }],
      details: { /* structured data */ },
    };
  },
});
```

Pi packages can be distributed via npm and installed with `pi install npm:@scope/package-name`. The `package.json` must include:

```json
{
  "pi": {
    "extensions": ["./src/extension.ts"]
  }
}
```

---

## Decision

Build **Astrolabe** — a Pi extension package that bundles:

1. **Tree-sitter AST tools** — structural code intelligence following SuPi's patterns
2. **Development skills** — the LabHub harness skills, made portable across projects
3. **Capability broker** — a `WorkspaceRuntime`-style registry for future substrate expansion
4. **Architecture overview injection** — auto-inject project context on session start

### Tool Surface

| Tool | What it does | Parameters | SuPi equivalent |
|---|---|---|---|
| `ast_outline` | Symbol outline of a file (functions, classes, methods, with line numbers) | `{ file }` | `tree_sitter_outline` (JS/TS only → we support all grammars) |
| `ast_imports` | Extract static ES/module imports | `{ file }` | `tree_sitter_imports` (same) |
| `ast_exports` | Extract exported declarations | `{ file }` | `tree_sitter_exports` (same) |
| `ast_node_at` | Return the syntax node and ancestry at a position | `{ file, line, character }` | `tree_sitter_node_at` (same) |
| `ast_query` | Run a custom tree-sitter query against a file | `{ file, query }` | `tree_sitter_query` (same) |
| `ast_callees` | List outgoing callees from the enclosing scope at a position | `{ file, line, character }` | `tree_sitter_callees` (same) |

Naming convention: `ast_*` instead of `tree_sitter_*` — shorter for the LLM, avoids underscore noise, focuses on what the tool provides (AST-level information) rather than the implementation (tree-sitter).

### Package Structure

```
astrolabe/
├── package.json
├── tsconfig.json
├── src/
│   ├── extension.ts              # Extension entry point
│   ├── index.ts                  # Public API exports
│   ├── api.ts                    # Capability broker + public types
│   ├── tree-sitter/
│   │   ├── runtime.ts            # Parser management (from SuPi pattern)
│   │   ├── language.ts           # Grammar detection + WASM resolution
│   │   ├── cache.ts              # Parse cache with file-change invalidation
│   │   ├── coordinates.ts        # Position conversion helpers
│   │   ├── types.ts              # TreeSitterResult<T>, OutlineItem, etc.
│   │   ├── tools/
│   │   │   ├── tool-specs.ts     # Tool metadata, schemas, prompt surfaces
│   │   │   ├── register-tools.ts # Tool registration loop
│   │   │   ├── handlers.ts       # Tool execute handlers
│   │   │   ├── outline.ts        # Outline extraction (multi-grammar)
│   │   │   ├── imports.ts        # Import extraction
│   │   │   ├── exports.ts        # Export extraction
│   │   │   ├── node-at.ts        # Node-at-position lookup
│   │   │   ├── callees.ts        # Callee extraction (multi-grammar queries)
│   │   │   └── formatting.ts     # Result → text formatting for LLM
│   │   └── session/
│   │       ├── session.ts        # Service factory
│   │       ├── service-registry.ts # Per-cwd service instances
│   │       └── runtime-registration.ts # Capability broker registration
│   ├── overview/
│   │   ├── model.ts              # Architecture model builder (from SuPi pattern)
│   │   ├── brief.ts             # Overview rendering
│   │   └── injection.ts         # before_agent_start hook
│   └── capability/
│       ├── types.ts              # StructuralProvider interface, CodeResult<T>
│       └── workspace-runtime.ts  # Capability broker (from SuPi pattern)
├── resources/
│   └── grammars/                 # Vendored WASM grammars (14 languages)
│       ├── javascript/
│       ├── typescript/
│       ├── tsx/
│       ├── python/
│       ├── rust/
│       ├── go/
│       ├── c/
│       ├── cpp/
│       ├── java/
│       ├── kotlin/
│       ├── ruby/
│       ├── bash/
│       ├── html/
│       ├── r/
│       └── sql/
├── scripts/
│   └── vendor-wasm.mjs          # Script to vendor WASM grammars from npm packages
└── skills/                       # Skills bundled with the extension
    └── (skills loaded via resources_discover or bundled in-package)
```

### Extension Entry Point

```typescript
// src/extension.ts

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getDefaultWorkspaceRuntime } from "./capability/workspace-runtime.ts";
import { TreeSitterRuntime } from "./tree-sitter/runtime.ts";
import { TreeSitterCache } from "./tree-sitter/cache.ts";
import { createTreeSitterService } from "./tree-sitter/session/session.ts";
import {
  registerStructuralCapabilities,
  unregisterStructuralCapabilities,
} from "./tree-sitter/session/runtime-registration.ts";
import {
  clearSessionTreeSitterService,
  setSessionTreeSitterService,
} from "./tree-sitter/session/service-registry.ts";
import { registerAstrolabeTools } from "./tree-sitter/tools/register-tools.ts";
import { injectArchitectureOverview } from "./overview/injection.ts";

export default function astrolabeExtension(pi: ExtensionAPI) {
  let treeSitterRuntime: TreeSitterRuntime | undefined;
  let cache: TreeSitterCache | undefined;
  let activeCwd: string | null = null;
  const workspaceRuntime = getDefaultWorkspaceRuntime();

  // Register tools — they get runtime+cache via thunks so they see fresh state
  registerAstrolabeTools(pi, () => treeSitterRuntime, () => cache);

  // Session lifecycle
  pi.on("session_start", (_event, ctx) => {
    // Clean up previous session if any
    if (treeSitterRuntime && activeCwd) {
      unregisterStructuralCapabilities(workspaceRuntime, activeCwd);
      clearSessionTreeSitterService(activeCwd);
      cache?.dispose();
    }

    activeCwd = ctx.cwd;
    treeSitterRuntime = new TreeSitterRuntime(ctx.cwd);
    cache = new TreeSitterCache();

    const service = createTreeSitterService(treeSitterRuntime, cache);
    setSessionTreeSitterService(ctx.cwd, service);
    registerStructuralCapabilities(workspaceRuntime, ctx.cwd, service);
  });

  pi.on("session_shutdown", () => {
    if (activeCwd) {
      unregisterStructuralCapabilities(workspaceRuntime, activeCwd);
      clearSessionTreeSitterService(activeCwd);
    }
    cache?.dispose();
    treeSitterRuntime?.dispose();
    treeSitterRuntime = undefined;
    cache = undefined;
    activeCwd = null;
  });

  // Architecture overview injection
  pi.on("before_agent_start", async (_event, ctx) => {
    return injectArchitectureOverview(ctx.cwd);
  });

  // Cache invalidation on file edits
  pi.on("tool_result", async (event) => {
    if (!cache) return;
    if (event.toolName === "edit" || event.toolName === "write") {
      const filePath = (event.input as { path?: string })?.path;
      if (filePath) cache.invalidate(filePath);
    }
  });
}
```

### Phased Build Plan

#### Phase 1: Core Tree-sitter Extension (MVP)

**Goal**: Working tree-sitter extension with 6 tools + caching + architecture overview injection.

Deliverables:
- Extension entry point with session lifecycle
- `TreeSitterRuntime` with `web-tree-sitter` + 14 vendored grammars
- `TreeSitterCache` with `tool_result` invalidation
- 6 tools: `ast_outline`, `ast_imports`, `ast_exports`, `ast_node_at`, `ast_query`, `ast_callees`
- Multi-grammar outline (not JS/TS-only)
- Per-grammar callee queries (from SuPi's pattern)
- Architecture overview auto-injection via `before_agent_start`
- Capability broker (`WorkspaceRuntime`)
- Vendored WASM grammar script

**No skills bundling yet.** The extension provides tools that any existing skill can use.

#### Phase 2: Skills Integration

**Goal**: Bundle the LabHub development skills with the extension, making them portable across projects.

Deliverables:
- Skills loaded via `resources_discover` event
- Skills updated to reference `ast_*` tools where appropriate (zoom-out, diagnose, improve-architecture, tdd, to-prd)
- `setup-astrolabe` skill (equivalent of `setup-matt-pocock-skills` — configures per-repo settings)
- Project-local skill overrides (project can customize skills without forking)

#### Phase 3: Cross-File Intelligence

**Goal**: Symbol index and cross-file navigation without LSP.

Deliverables:
- Symbol index: scan project files → `Map<symbolName, Array<{ file, line, kind }>>`
- `ast_find_refs` tool (uses symbol index for cross-file reference finding)
- `ast_goto_def` tool (resolves imports for TS/JS: `import { X } from './y'` → `y.ts`)
- Import resolution heuristics for TS/JS (path aliases, index files, extensions)
- Lazy index build on first cross-file tool call
- Index invalidation on file changes

#### Phase 4: LSP Integration

**Goal**: Full semantic analysis via language server.

Deliverables:
- `SemanticProvider` interface in capability broker
- LSP client manager (spawn, lifecycle, recovery)
- LSP tools: `lsp_hover`, `lsp_definition`, `lsp_references`, `lsp_implementation`, `lsp_document_symbols`, `lsp_workspace_symbols`, `lsp_diagnostics`, `lsp_rename`, `lsp_code_actions`
- Planner routes tools to semantic when available, structural as fallback
- Diagnostic injection on `before_agent_start`
- Context pruning for diagnostic messages

---

## Consequences

### Positive

1. **Token efficiency**: 70-85% reduction in codebase exploration tokens across all skills
2. **Precision**: No more `grep` false positives — AST-level queries distinguish definitions, calls, imports, and string literals
3. **Skill portability**: Skills bundled with the extension become reusable across projects, not locked to LabHub
4. **Composability**: The capability broker means tree-sitter works alone, or with LSP added later, or with any future substrate
5. **Architecture awareness**: Auto-injected overview means every skill starts with context already loaded
6. **Open-source leverage**: Building on SuPi's proven patterns reduces invention risk

### Negative

1. **WASM bundle size**: 14 grammar WASM files add ~20-50MB to the package. Mitigation: lazy-load grammars, only parse what's needed.
2. **No cross-file analysis initially**: Phase 1 is per-file only. Agents still need `rg` for cross-file reference finding. Mitigation: Phase 3 adds symbol index.
3. **Grammar maintenance**: Tree-sitter grammars update frequently. Vendored WASM files need periodic updates. Mitigation: `vendor-wasm.mjs` script automates this.
4. **No type information**: Tree-sitter is syntactic, not semantic. It knows `foo.bar()` is a call expression but not what type `foo` is. LSP provides this. Mitigation: Phase 4.
5. **Outline quality varies by language**: Not all grammars have equally structured node types. Python outline will be simpler than TS outline. Mitigation: per-grammar declaration types map with graceful fallback.
6. **Skills coupling**: Skills that reference `ast_*` tools become dependent on the extension being installed. Mitigation: Skills should degrade gracefully (test for tool availability, fall back to `read`/`grep`).

### Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| `web-tree-sitter` WASM incompatible with Pi's Node.js runtime | Low | High (blocks entire extension) | Test early in Phase 1; `web-tree-sitter` is mature and Node.js-compatible |
| Pi's jiti module loading can't resolve WASM files from `resources/` | Medium | High | Use `import.meta.url` + `path.resolve` like SuPi does; test early |
| Grammar quality varies (some tree-sitter grammars are incomplete) | Medium | Medium | Start with the 5 most common grammars (JS, TS, TSX, Python, Rust); validate against real code |
| Cache invalidation misses edits that happen outside Pi's tool calls | Low | Low | `mtime` check on cache hit provides a secondary guard |
| Extension startup latency from WASM initialization | Low | Low | Lazy init — `Parser.init()` only on first tool call, not at session_start |

---

## References

- SuPi repository: https://github.com/mrclchtr/supi (v1.12.0)
- Tree-sitter documentation: https://tree-sitter.github.io/tree-sitter/
- Tree-sitter code navigation: https://tree-sitter.github.io/tree-sitter/4-code-navigation.html
- Tree-sitter Node API (JS/WASM): https://tree-sitter-tree-sitter.mintlify.app/api/javascript/node
- web-tree-sitter npm: https://www.npmjs.com/package/web-tree-sitter
- ast-grep (structural search tool): https://github.com/ast-grep/ast-grep
- Pi extension docs: `~/.nvm/versions/node/v24.15.0/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`
- Pi extension examples: `~/.nvm/versions/node/v24.15.0/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/`
- LabHub AGENTS.md (process state machine + skill index): `/home/twsowerby/Documents/projects/labhub/AGENTS.md`
- LabHub CONTEXT.md (domain glossary): `/home/twsowerby/Documents/projects/labhub/CONTEXT.md`
- SuPi `supi-tree-sitter` source: `/tmp/pi-github-repos/mrclrchtr/supi/packages/supi-tree-sitter/src/` (cloned locally)
- SuPi `supi-code-runtime` source: `/tmp/pi-github-repos/mrclrchtr/supi/packages/supi-code-runtime/src/`
- SuPi `supi-code-intelligence` source: `/tmp/pi-github-repos/mrclrchtr/supi/packages/supi-code-intelligence/src/`
