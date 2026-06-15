import type { ParsedFile } from "../runtime.js";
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

// ── Extraction ──
//
// Phase 1 uses AST walking. Tree-sitter queries require the Language object
// (for Query construction) which isn't propagated through ParsedFile yet.
// When Language propagation is added, queries will replace this walker,
// making language addition a config-only change (ADR-001).

export function getOutline(parsed: ParsedFile): OutlineItem[] {
  const { rootNode, language: lang } = parsed;

  if (lang === "typescript" || lang === "tsx" || lang === "javascript") {
    return extractOutline(rootNode);
  }
  if (lang === "python") {
    return extractPythonOutline(rootNode);
  }
  if (lang === "rust") {
    return extractRustOutline(rootNode);
  }
  return [];
}

function extractOutline(rootNode: Parser.SyntaxNode): OutlineItem[] {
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

// ── Python outline ──

function extractPythonOutline(rootNode: Parser.SyntaxNode): OutlineItem[] {
  const items: OutlineItem[] = [];

  for (const child of rootNode.children) {
    // decorated_definition wraps the actual definition
    if (child.type === "decorated_definition") {
      const def = child.children.find((c) =>
        ["function_definition", "class_definition"].includes(c.type)
      );
      if (def) {
        const item = extractPythonDefinition(def);
        if (item) items.push(item);
      }
      continue;
    }

    const item = extractPythonDefinition(child);
    if (item) items.push(item);
  }

  return items;
}

function extractPythonDefinition(node: Parser.SyntaxNode): OutlineItem | null {
  if (node.type === "function_definition") {
    return extractPythonFunction(node);
  }
  if (node.type === "class_definition") {
    return extractPythonClass(node);
  }
  return null;
}

function extractPythonFunction(node: Parser.SyntaxNode): OutlineItem | null {
  const nameNode = node.childForFieldName("name");
  if (!nameNode) return null;
  const params = extractPythonParamNames(node);
  return { name: nameNode.text, kind: "function", line: nameNode.startPosition.row + 1, export: true, params };
}

function extractPythonClass(node: Parser.SyntaxNode): OutlineItem | null {
  const nameNode = node.childForFieldName("name");
  if (!nameNode) return null;
  const children = extractPythonClassMembers(node);
  return { name: nameNode.text, kind: "class", line: nameNode.startPosition.row + 1, export: true, children };
}

function extractPythonClassMembers(classNode: Parser.SyntaxNode): OutlineItem[] {
  const body = classNode.childForFieldName("body");
  if (!body) return [];

  const members: OutlineItem[] = [];
  for (const child of body.children) {
    // Handle decorated methods
    if (child.type === "decorated_definition") {
      const def = child.children.find((c) => c.type === "function_definition");
      if (def) {
        const item = extractPythonMethod(def);
        if (item) members.push(item);
      }
      continue;
    }
    if (child.type === "function_definition") {
      const item = extractPythonMethod(child);
      if (item) members.push(item);
    }
  }
  return members;
}

function extractPythonMethod(node: Parser.SyntaxNode): OutlineItem | null {
  const nameNode = node.childForFieldName("name");
  if (!nameNode) return null;

  // Hide private methods (name starts with _)
  if (nameNode.text.startsWith("_") && !nameNode.text.startsWith("__")) return null;

  const params = extractPythonParamNames(node);
  return { name: nameNode.text, kind: "method", line: nameNode.startPosition.row + 1, export: false, params };
}

function extractPythonParamNames(node: Parser.SyntaxNode): string[] {
  const paramsNode = node.childForFieldName("parameters");
  if (!paramsNode) return [];

  const names: string[] = [];
  for (const child of paramsNode.children) {
    if (child.type === "identifier") {
      // Skip 'self' and 'cls'
      if (child.text === "self" || child.text === "cls") continue;
      names.push(child.text);
    }
    if (child.type === "typed_parameter") {
      // name field doesn't work for typed_parameter — walk children
      const id = child.children.find((c) => c.type === "identifier");
      if (id) names.push(id.text);
    }
    if (child.type === "default_parameter") {
      const nameNode = child.childForFieldName("name");
      if (nameNode) {
        names.push(nameNode.text);
      } else {
        const id = child.children.find((c) => c.type === "identifier");
        if (id) names.push(id.text);
      }
    }
    if (child.type === "list_splat_pattern" || child.type === "dictionary_splat_pattern") {
      const nameNode = child.childForFieldName("name");
      if (nameNode) names.push(nameNode.text);
    }
  }
  return names;
}

// ── Rust outline ──

function extractRustOutline(rootNode: Parser.SyntaxNode): OutlineItem[] {
  const items: OutlineItem[] = [];
  const implMethods = new Map<string, OutlineItem[]>(); // struct name → methods

  // First pass: collect impl methods by type name
  for (const child of rootNode.children) {
    if (child.type === "impl_item") {
      const nameNode = child.childForFieldName("type");
      if (!nameNode) continue;
      const body = child.childForFieldName("body");
      if (!body) continue;

      const methods: OutlineItem[] = [];
      for (const fn of body.children) {
        if (fn.type === "function_item") {
          const isPub = hasPubModifier(fn);
          if (!isPub) continue;
          const method = extractRustFunction(fn, isPub);
          if (method) {
            method.kind = "method";
            methods.push(method);
          }
        }
      }
      if (methods.length > 0) {
        implMethods.set(nameNode.text, methods);
      }
    }
  }

  // Second pass: extract top-level items, merging impl methods into structs
  for (const child of rootNode.children) {
    if (child.type === "impl_item") continue; // already handled
    const item = extractRustItem(child);
    if (item) {
      // Merge impl methods into matching struct
      if (item.children && implMethods.has(item.name)) {
        item.children.push(...(implMethods.get(item.name) ?? []));
      } else if (!item.children && implMethods.has(item.name)) {
        item.children = implMethods.get(item.name);
      }
      items.push(item);
    }
  }

  return items;
}

function extractRustItem(node: Parser.SyntaxNode): OutlineItem | null {
  const isPub = hasPubModifier(node);

  switch (node.type) {
    case "function_item":
      return extractRustFunction(node, isPub);
    case "struct_item":
      return extractRustStruct(node, isPub);
    case "enum_item":
      return extractRustEnum(node, isPub);
    case "trait_item":
      return extractRustTrait(node, isPub);
    case "type_item":
      return extractRustTypeAlias(node, isPub);
    case "mod_item":
      return extractRustMod(node, isPub);
    default:
      return null;
  }
}

function hasPubModifier(node: Parser.SyntaxNode): boolean {
  return node.children.some((c) => c.type === "visibility_modifier" && c.text.startsWith("pub"));
}

function extractRustFunction(node: Parser.SyntaxNode, isPub: boolean): OutlineItem | null {
  const nameNode = node.childForFieldName("name");
  if (!nameNode) return null;
  const params = extractRustParamNames(node);
  return { name: nameNode.text, kind: "function", line: nameNode.startPosition.row + 1, export: isPub, params };
}

function extractRustStruct(node: Parser.SyntaxNode, isPub: boolean): OutlineItem | null {
  const nameNode = node.childForFieldName("name");
  if (!nameNode) return null;
  // Methods are in impl blocks, not directly in struct body
  return { name: nameNode.text, kind: "struct", line: nameNode.startPosition.row + 1, export: isPub, children: [] };
}

function extractRustEnum(node: Parser.SyntaxNode, isPub: boolean): OutlineItem | null {
  const nameNode = node.childForFieldName("name");
  if (!nameNode) return null;
  return { name: nameNode.text, kind: "enum", line: nameNode.startPosition.row + 1, export: isPub };
}

function extractRustTrait(node: Parser.SyntaxNode, isPub: boolean): OutlineItem | null {
  const nameNode = node.childForFieldName("name");
  if (!nameNode) return null;
  return { name: nameNode.text, kind: "trait", line: nameNode.startPosition.row + 1, export: isPub };
}

function extractRustTypeAlias(node: Parser.SyntaxNode, isPub: boolean): OutlineItem | null {
  const nameNode = node.childForFieldName("name");
  if (!nameNode) return null;
  return { name: nameNode.text, kind: "type", line: nameNode.startPosition.row + 1, export: isPub };
}

function extractRustMod(node: Parser.SyntaxNode, isPub: boolean): OutlineItem | null {
  const nameNode = node.childForFieldName("name");
  if (!nameNode) return null;
  return { name: nameNode.text, kind: "module", line: nameNode.startPosition.row + 1, export: isPub };
}

function extractRustParamNames(node: Parser.SyntaxNode): string[] {
  const paramsNode = node.childForFieldName("parameters");
  if (!paramsNode) return [];

  const names: string[] = [];
  for (const child of paramsNode.children) {
    if (child.type === "parameter") {
      const pattern = child.childForFieldName("pattern");
      if (pattern) {
        names.push(pattern.text);
      } else {
        // Fallback: first identifier child
        const id = child.children.find((c) => c.type === "identifier");
        if (id) names.push(id.text);
      }
    }
    if (child.type === "self_parameter") {
      const name = child.text.replace(/&?/, "").replace(/mut /, "");
      names.push(name.startsWith("self") ? "self" : name);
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
  struct: "struct",
  trait: "trait",
  module: "mod",
  impl: "impl",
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
