import type { ParsedFile } from "../runtime.js";
import type { Language } from "web-tree-sitter";
import type { Parser } from "web-tree-sitter";

export interface OutlineItem {
  name: string;
  kind: string;
  line: number;
  export: boolean;
  visibility?: string;
  params?: string[];
  children?: OutlineItem[];
}

interface RawMatch {
  nameNode: Parser.SyntaxNode;
  defNode: Parser.SyntaxNode;
  kind: string;
}

// ── Query strings (from syms, adapted for web-tree-sitter) ──

const TYPESCRIPT_OUTLINE_QUERIES: { queryStr: string; kind: string }[] = [
  // Export queries MUST come before bare queries — dedup prefers first match
  { queryStr: "(export_statement (function_declaration name: (identifier) @name)) @def", kind: "function" },
  { queryStr: "(export_statement (class_declaration name: (type_identifier) @name)) @def", kind: "class" },
  { queryStr: "(export_statement (interface_declaration name: (type_identifier) @name)) @def", kind: "interface" },
  { queryStr: "(export_statement (type_alias_declaration name: (type_identifier) @name)) @def", kind: "type" },
  { queryStr: "(export_statement (enum_declaration name: (identifier) @name)) @def", kind: "enum" },
  { queryStr: "(export_statement (lexical_declaration (variable_declarator name: (identifier) @name value: (arrow_function) @_val))) @def", kind: "function" },
  // Bare declarations
  { queryStr: "(function_declaration name: (identifier) @name) @def", kind: "function" },
  { queryStr: "(class_declaration name: (type_identifier) @name) @def", kind: "class" },
  { queryStr: "(interface_declaration name: (type_identifier) @name) @def", kind: "interface" },
  { queryStr: "(type_alias_declaration name: (type_identifier) @name) @def", kind: "type" },
  { queryStr: "(enum_declaration name: (identifier) @name) @def", kind: "enum" },
  { queryStr: "(method_definition name: (property_identifier) @name) @def", kind: "method" },
  { queryStr: "(lexical_declaration (variable_declarator name: (identifier) @name value: (arrow_function) @_val)) @def", kind: "function" },
];

// ── Extraction ──

export function getOutline(parsed: ParsedFile): OutlineItem[] {
  const { rootNode, language: lang } = parsed;

  // Only TS/TSX/JS supported
  if (lang !== "typescript" && lang !== "tsx" && lang !== "javascript") {
    return [];
  }

  // We need the Language object to create a Query — but ParsedFile doesn't carry it.
  // For now, re-derive matches by walking the AST directly.
  // Query support will be added when we refactor to pass the Language object through.
  return extractOutline(rootNode, parsed.source);
}

function extractOutline(rootNode: Parser.SyntaxNode, _source: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  const seen = new Set<number>(); // dedup by start position

  // Walk top-level children
  for (const child of rootNode.children) {
    // Unwrap export_statement
    if (child.type === "export_statement") {
      const decl = child.children.find((c) =>
        ["function_declaration", "class_declaration", "interface_declaration", "type_alias_declaration", "enum_declaration", "lexical_declaration"].includes(c.type)
      );
      if (decl) {
        const item = extractDeclaration(decl, true /* exported */);
        if (item && !seen.has(decl.startIndex)) {
          seen.add(decl.startIndex);
          items.push(item);
        }
      }
      continue;
    }

    const item = extractDeclaration(child, false /* not exported */);
    if (item && !seen.has(child.startIndex)) {
      seen.add(child.startIndex);
      items.push(item);
    }
  }

  return items;
}

function extractDeclaration(node: Parser.SyntaxNode, exported: boolean): OutlineItem | null {
  switch (node.type) {
    case "function_declaration":
      return extractFunction(node, exported);
    case "class_declaration":
      return extractClass(node, exported);
    case "interface_declaration":
      return extractInterface(node, exported);
    case "type_alias_declaration":
      return extractTypeAlias(node, exported);
    case "enum_declaration":
      return extractEnum(node, exported);
    case "lexical_declaration": {
      const declarator = node.children.find((c) => c.type === "variable_declarator");
      if (!declarator) return null;
      const nameNode = declarator.childForFieldName("name");
      if (!nameNode) return null;
      const valueNode = declarator.childForFieldName("value");
      const isArrowFn = valueNode?.type === "arrow_function";
      const isConst = node.children.some((c) => c.type === "const");

      // Hide non-exported const/variable (per filtering rules)
      if (!exported) return null;

      if (isArrowFn) {
        const params = extractParamNames(valueNode);
        return { name: nameNode.text, kind: "function", line: nameNode.startPosition.row + 1, export: exported, params };
      }

      // Exported const variable (not arrow fn)
      return { name: nameNode.text, kind: "variable", line: nameNode.startPosition.row + 1, export: exported };
    }
    default:
      return null;
  }
}

function extractFunction(node: Parser.SyntaxNode, exported: boolean): OutlineItem | null {
  const nameNode = node.childForFieldName("name");
  if (!nameNode) return null;
  const params = extractParamNames(node);
  return { name: nameNode.text, kind: "function", line: nameNode.startPosition.row + 1, export: exported, params };
}

function extractClass(node: Parser.SyntaxNode, exported: boolean): OutlineItem | null {
  const nameNode = node.childForFieldName("name");
  if (!nameNode) return null;
  const children = extractClassMembers(node);
  return { name: nameNode.text, kind: "class", line: nameNode.startPosition.row + 1, export: exported, children };
}

function extractInterface(node: Parser.SyntaxNode, exported: boolean): OutlineItem | null {
  const nameNode = node.childForFieldName("name");
  if (!nameNode) return null;
  const children = extractInterfaceMembers(node);
  return { name: nameNode.text, kind: "interface", line: nameNode.startPosition.row + 1, export: exported, children };
}

function extractTypeAlias(node: Parser.SyntaxNode, exported: boolean): OutlineItem | null {
  const nameNode = node.childForFieldName("name");
  if (!nameNode) return null;
  return { name: nameNode.text, kind: "type", line: nameNode.startPosition.row + 1, export: exported };
}

function extractEnum(node: Parser.SyntaxNode, exported: boolean): OutlineItem | null {
  const nameNode = node.childForFieldName("name");
  if (!nameNode) return null;
  return { name: nameNode.text, kind: "enum", line: nameNode.startPosition.row + 1, export: exported };
}

// ── Class members ──

function extractClassMembers(classNode: Parser.SyntaxNode): OutlineItem[] {
  const body = classNode.childForFieldName("body");
  if (!body) return [];

  const members: OutlineItem[] = [];
  for (const child of body.children) {
    if (child.type === "method_definition") {
      const item = extractMethodDefinition(child);
      if (item) members.push(item);
    }
    // Skip: constructors, private fields, public_field_definition (for now)
  }
  return members;
}

function extractMethodDefinition(node: Parser.SyntaxNode): OutlineItem | null {
  const nameNode = node.childForFieldName("name");
  if (!nameNode) return null;

  // Hide constructors
  if (nameNode.text === "constructor") return null;

  const visibility = extractVisibility(node);
  // Hide private methods
  if (visibility === "private") return null;

  const params = extractParamNames(node);
  return { name: nameNode.text, kind: "method", line: nameNode.startPosition.row + 1, export: false, visibility, params };
}

function extractVisibility(node: Parser.SyntaxNode): string | undefined {
  const accessor = node.children.find((c) => c.type === "accessibility_modifier");
  if (!accessor) return undefined;
  if (accessor.text === "public") return "public";
  if (accessor.text === "private") return "private";
  if (accessor.text === "protected") return "protected";
  return undefined;
}

// ── Interface members ──

function extractInterfaceMembers(ifaceNode: Parser.SyntaxNode): OutlineItem[] {
  const body = ifaceNode.childForFieldName("body");
  if (!body) return [];

  const members: OutlineItem[] = [];
  for (const child of body.children) {
    if (child.type === "method_signature") {
      const nameNode = child.childForFieldName("name");
      if (!nameNode) continue;
      const params = extractParamNames(child);
      members.push({ name: nameNode.text, kind: "method", line: nameNode.startPosition.row + 1, export: false, params });
    }
    if (child.type === "property_signature") {
      const nameNode = child.childForFieldName("name");
      if (!nameNode) continue;
      members.push({ name: nameNode.text, kind: "property", line: nameNode.startPosition.row + 1, export: false });
    }
  }
  return members;
}

// ── Parameters ──

function extractParamNames(node: Parser.SyntaxNode): string[] {
  const paramsNode = node.childForFieldName("parameters");
  if (!paramsNode) return [];

  const names: string[] = [];
  for (const child of paramsNode.children) {
    if (child.type === "required_parameter" || child.type === "optional_parameter") {
      const pattern = child.childForFieldName("pattern");
      const nameNode = pattern ?? child.childForFieldName("name");
      if (nameNode) names.push(nameNode.text);
    }
  }
  return names;
}

// ── Formatting ──

const KIND_ABBR: Record<string, string> = {
  function: "fn",
  class: "class",
  interface: "interface",
  type: "type",
  enum: "enum",
  method: "method",
  variable: "const",
  field: "field",
  property: "prop",
};

export function formatOutline(items: OutlineItem[], indent: number = 0): string {
  const lines: string[] = [];
  const prefix = "  ".repeat(indent);

  for (const item of items) {
    const kind = KIND_ABBR[item.kind] ?? item.kind;
    const exportMarker = item.export ? "export " : "";
    const vis = item.visibility && item.visibility !== "public" ? `${item.visibility} ` : "";
    const params = item.params ? `(${item.params.join(", ")})` : "";

    lines.push(`${prefix}${item.line} ${exportMarker}${vis}${kind} ${item.name}${params}`);

    if (item.children?.length) {
      lines.push(formatOutline(item.children, indent + 1));
    }
  }

  return lines.join("\n");
}
