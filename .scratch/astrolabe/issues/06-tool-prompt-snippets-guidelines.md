Status: done

Note: promptSnippet + promptGuidelines were added incrementally during issues 02–04 as each tool was registered. All acceptance criteria are met.

## Parent

`.scratch/astrolabe/PRD.md`

## What to build

`promptSnippet` and `promptGuidelines` for all 5 tools. These control how the LLM discovers and uses the AST tools via Pi's system prompt. Each tool gets a one-liner snippet in the "Available tools" section and specific guidelines that appear when the tool is active.

The goal is token efficiency — agents should reach for `ast_outline` instead of reading an entire file, `ast_callees` instead of grepping for function calls, etc. Guidelines must name each tool explicitly (Pi appends them flat with no prefix — "Use this tool when..." is ambiguous; "Use ast_outline when..." is clear).

This is a polishing slice — all 5 tools function correctly before this slice, but the LLM may not discover or use them efficiently without prompt guidance.

## Acceptance criteria

- [ ] Each tool has a `promptSnippet` — one-liner in system prompt's "Available tools" section
- [ ] Each tool has `promptGuidelines` — bullets that appear when the tool is active
- [ ] Guidelines name each tool explicitly (e.g. "Use ast_outline when..." not "Use this tool when...")
- [ ] `ast_outline` guideline: prefer outline over reading entire file to understand structure
- [ ] `ast_imports`/`ast_exports` guideline: prefer these over grepping for import/export patterns
- [ ] `ast_callees` guideline: prefer callees over grepping for function calls; default is per-file
- [ ] `ast_node_at` guideline: use for inspecting AST structure at a specific position
- [ ] Guidelines do not duplicate information already in tool descriptions
- [ ] LLM uses AST tools preferentially over `grep`/`read` for structural queries (verified manually)

## Blocked by

- `04-ast-node-at-callees-typescript` (all 5 tools must be registered before tuning prompts)

## User stories covered

15, 16, 17, 19
