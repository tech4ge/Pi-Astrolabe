import type { ParsedFile } from "../runtime.js";
import type { Parser } from "web-tree-sitter";

// ── Types ──

export interface CalleeItem {
  name: string;
  line: number;
}

export interface ScopeCallees {
  scope: string;
  scopeKind: string;
  line: number;
  callees: CalleeItem[];
}

// ── Per-grammar config ──

const ENCLOSING_SCOPE_TYPES: Record<string, ReadonlySet<string>> = {
  typescript: new Set([
    "function_declaration",
    "method_definition",
    "arrow_function",
    "function_expression",
  ]),
  tsx: new Set([
    "function_declaration",
    "method_definition",
    "arrow_function",
    "function_expression",
  ]),
  javascript: new Set([
    "function_declaration",
    "method_definition",
    "arrow_function",
    "function_expression",
  ]),
  python: new Set([
    "function_definition",
  ]),
  rust: new Set([
    "function_item",
  ]),
};

function isSupportedLanguage(lang: string): boolean {
  return lang in ENCLOSING_SCOPE_TYPES;
}

// ── Extraction ──

export function getCallees(parsed: ParsedFile, line?: number): ScopeCallees[] {
  const { rootNode, language } = parsed;
  if (!isSupportedLanguage(language)) return [];

  const scopeTypes = ENCLOSING_SCOPE_TYPES[language];
  const allScopes = findScopes(rootNode, scopeTypes);

  if (line !== undefined) {
    const targetRow = line - 1;
    const enclosing = findEnclosingScopeAt(allScopes, targetRow);
    if (!enclosing) return [];
    if (isHiddenScope(enclosing)) return [];
    const callees = extractCallees(enclosing.node, scopeTypes, targetRow);
    return [toScopeCallees(enclosing, callees)];
  }

  return allScopes
    .filter((s) => !isHiddenScope(s))
    .map((scope) => {
      const scopeRow = scope.node.startPosition.row;
      const callees = extractCallees(scope.node, scopeTypes, scopeRow);
      return toScopeCallees(scope, callees);
    });
}

// ── Scope finding ──

interface ScopeInfo {
  node: Parser.SyntaxNode;
  name: string;
  kind: string;
}

function findScopes(
  rootNode: Parser.SyntaxNode,
  scopeTypes: ReadonlySet<string>,
): ScopeInfo[] {
  const scopes: ScopeInfo[] = [];

  function walk(node: Parser.SyntaxNode) {
    if (scopeTypes.has(node.type)) {
      const name = extractScopeName(node);
      scopes.push({ node, name, kind: node.type });
    }
    for (const child of node.children) {
      walk(child);
    }
  }

  walk(rootNode);
  return scopes;
}

function findEnclosingScopeAt(
  scopes: ScopeInfo[],
  targetRow: number,
): ScopeInfo | null {
  // Find the smallest scope that contains the target row
  let best: ScopeInfo | null = null;
  let bestSize = Infinity;

  for (const scope of scopes) {
    const start = scope.node.startPosition.row;
    const end = scope.node.endPosition.row;
    if (start <= targetRow && end >= targetRow) {
      const size = end - start;
      if (size < bestSize) {
        bestSize = size;
        best = scope;
      }
    }
  }

  return best;
}

function extractScopeName(node: Parser.SyntaxNode): string {
  // Try to get the name field
  const nameNode = node.childForFieldName("name");
  if (nameNode) return nameNode.text;

  // Arrow function: try variable_declarator parent
  if (node.type === "arrow_function" || node.type === "function_expression") {
    const parent = node.parent;
    if (parent?.type === "variable_declarator") {
      const varName = parent.childForFieldName("name");
      if (varName) return varName.text;
    }
  }

  return "anonymous";
}

// ── Callee extraction ──

function extractCallees(
  scopeNode: Parser.SyntaxNode,
  scopeTypes: ReadonlySet<string>,
  anchorRow: number,
): CalleeItem[] {
  const callees: CalleeItem[] = [];
  const seen = new Set<string>();

  // Find inner scope ranges to exclude
  const innerScopeRanges = collectInnerScopeRanges(scopeNode, scopeTypes, anchorRow);

  // Walk for call_expression, new_expression, Python call, Rust macro_invocation
  function walkForCalls(node: Parser.SyntaxNode) {
    // TypeScript/JS/TSX: call_expression
    if (node.type === "call_expression") {
      const funcNode = node.childForFieldName("function");
      if (funcNode) {
        const name = funcNode.text.replace(/\s+/g, "");
        const line = node.startPosition.row + 1;

        if (!isInInnerScope(line, innerScopeRanges) && !seen.has(name)) {
          seen.add(name);
          callees.push({ name, line });
        }
      }
      for (const child of node.children) {
        if (child !== funcNode && child.type !== "arguments" && child.type !== "argument_list") {
          walkForCalls(child);
        }
      }
      return;
    }

    // TypeScript/JS/TSX: new_expression
    if (node.type === "new_expression") {
      const ctorNode = node.childForFieldName("constructor");
      if (ctorNode) {
        const name = "new " + ctorNode.text.replace(/\s+/g, "");
        const line = node.startPosition.row + 1;

        if (!isInInnerScope(line, innerScopeRanges) && !seen.has(name)) {
          seen.add(name);
          callees.push({ name, line });
        }
      }
      return;
    }

    // Python: call
    if (node.type === "call") {
      const funcNode = node.childForFieldName("function");
      if (funcNode) {
        const name = funcNode.text.replace(/\s+/g, "");
        const line = node.startPosition.row + 1;

        if (!isInInnerScope(line, innerScopeRanges) && !seen.has(name)) {
          seen.add(name);
          callees.push({ name, line });
        }
      }
      return;
    }

    // Rust: macro_invocation
    if (node.type === "macro_invocation") {
      const macroName = node.childForFieldName("macro");
      if (macroName) {
        const name = macroName.text.replace(/\s+/g, "");
        const line = node.startPosition.row + 1;

        if (!isInInnerScope(line, innerScopeRanges) && !seen.has(name)) {
          seen.add(name);
          callees.push({ name, line });
        }
      }
      return;
    }

    for (const child of node.children) {
      walkForCalls(child);
    }
  }

  walkForCalls(scopeNode);
  return callees;
}

function collectInnerScopeRanges(
  scopeNode: Parser.SyntaxNode,
  scopeTypes: ReadonlySet<string>,
  anchorRow: number,
): Array<{ startRow: number; endRow: number }> {
  const ranges: Array<{ startRow: number; endRow: number }> = [];

  function walk(node: Parser.SyntaxNode) {
    for (const child of node.children) {
      if (scopeTypes.has(child.type)) {
        // If this inner scope does NOT contain the anchor, exclude its callees
        if (!(child.startPosition.row <= anchorRow && child.endPosition.row >= anchorRow)) {
          ranges.push({
            startRow: child.startPosition.row + 1,
            endRow: child.endPosition.row + 1,
          });
        }
        // Still recurse for deeper nesting
      }
      walk(child);
    }
  }

  walk(scopeNode);
  return ranges;
}

function isInInnerScope(
  line: number,
  innerRanges: Array<{ startRow: number; endRow: number }>,
): boolean {
  return innerRanges.some((r) => line >= r.startRow && line <= r.endRow);
}

// ── Scope visibility filtering ──

function isHiddenScope(scope: ScopeInfo): boolean {
  // Python: hide private methods (name starts with single _)
  if (scope.name.startsWith("_") && !scope.name.startsWith("__")) return true;

  // Rust/TS: hide non-pub/private methods (scope kind is method_definition inside a class)
  // For Rust, visibility is checked via the node's visibility_modifier child
  if (scope.kind === "method_definition" || scope.kind === "function_item") {
    // Check if the node has a private accessibility_modifier (TS) or no visibility_modifier (Rust)
    const visibility = scope.node.children.find((c) =>
      c.type === "accessibility_modifier" || c.type === "visibility_modifier"
    );
    if (visibility) {
      // TS: private modifier
      if (visibility.text === "private") return true;
    } else {
      // No visibility modifier — in Rust, missing pub means private if it's inside impl
      if (scope.kind === "function_item" && scope.node.parent?.type === "declaration_list") {
        return true;
      }
    }
  }

  return false;
}

// ── Formatting ──

export function formatCallees(scopes: ScopeCallees[]): string {
  const KIND_ABBR: Record<string, string> = {
    function_declaration: "fn",
    method_definition: "method",
    arrow_function: "fn",
    function_expression: "fn",
    function_definition: "fn",
    function_item: "fn",
  };

  return scopes
    .map((s) => {
      const kind = KIND_ABBR[s.scopeKind] ?? s.scopeKind;
      const calleeNames = s.callees.map((c) => c.name).join(", ");
      return `${s.line}  ${kind} ${s.scope}: ${calleeNames || "(no calls)"}`;
    })
    .join("\n");
}

// ── Helpers ──

function toScopeCallees(scope: ScopeInfo, callees: CalleeItem[]): ScopeCallees {
  return {
    scope: scope.name,
    scopeKind: scope.kind,
    line: scope.node.startPosition.row + 1,
    callees,
  };
}
