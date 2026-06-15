import type { ParsedFile } from "../runtime.js";
import type { Parser } from "web-tree-sitter";

// ── Types ──

export interface ImportItem {
  source: string;
  names: string[];
  kind: "named" | "default" | "namespace" | "side-effect";
  line: number;
}

export interface ExportItem {
  name: string;
  kind: "named" | "default" | "re-export";
  source?: string;
  line: number;
}

// ── Extraction ──

function isSupportedLanguage(lang: string): boolean {
  return lang === "typescript" || lang === "tsx" || lang === "javascript";
}

export function getImports(parsed: ParsedFile): ImportItem[] {
  if (!isSupportedLanguage(parsed.language)) return [];
  return extractImports(parsed.rootNode);
}

export function getExports(parsed: ParsedFile): ExportItem[] {
  if (!isSupportedLanguage(parsed.language)) return [];
  return extractExports(parsed.rootNode);
}

// ── Import extraction ──

function extractImports(rootNode: Parser.SyntaxNode): ImportItem[] {
  const items: ImportItem[] = [];

  for (const child of rootNode.children) {
    if (child.type === "import_statement") {
      const item = parseImportStatement(child);
      if (item) items.push(item);
    }
  }

  return items;
}

function parseImportStatement(node: Parser.SyntaxNode): ImportItem | null {
  const sourceNode = node.children.find((c) => c.type === "string");
  if (!sourceNode) return null;
  const source = stripQuotes(sourceNode.text);
  const line = node.startPosition.row + 1;

  const clause = node.children.find((c) => c.type === "import_clause");

  // No import_clause → side-effect import
  if (!clause) {
    return { source, names: [], kind: "side-effect", line };
  }

  // namespace import: import * as X from '...'
  const namespaceImport = clause.children.find((c) => c.type === "namespace_import");
  if (namespaceImport) {
    const nameNode = namespaceImport.children.find((c) => c.type === "identifier");
    const names = nameNode ? [nameNode.text] : [];
    return { source, names, kind: "namespace", line };
  }

  // named imports: import { a, b as c } from '...'
  const namedImports = clause.children.find((c) => c.type === "named_imports");
  if (namedImports) {
    // Might have default + named combo
    const defaultId = clause.children.find((c) => c.type === "identifier");
    const names: string[] = [];
    if (defaultId) names.push(defaultId.text);

    const specifiers = namedImports.children.filter((c) => c.type === "import_specifier");
    for (const spec of specifiers) {
      const alias = spec.children.find((c) => c.type === "identifier" && c !== spec.children[0]);
      const firstName = spec.children.find((c) => c.type === "identifier");
      // If there are 2 identifiers, the second is the alias
      const ids = spec.children.filter((c) => c.type === "identifier");
      names.push(ids.length > 1 ? ids[1].text : ids[0].text);
    }

    return {
      source,
      names,
      kind: defaultId ? "default" : "named",
      line,
    };
  }

  // Default import: import X from '...'  (clause is just identifier)
  const defaultId = clause.children.find((c) => c.type === "identifier");
  if (defaultId) {
    return { source, names: [defaultId.text], kind: "default", line };
  }

  return { source, names: [], kind: "side-effect", line };
}

// ── Export extraction ──

function extractExports(rootNode: Parser.SyntaxNode): ExportItem[] {
  const items: ExportItem[] = [];

  for (const child of rootNode.children) {
    if (child.type === "export_statement") {
      const exports = parseExportStatement(child);
      items.push(...exports);
    }
  }

  return items;
}

function parseExportStatement(node: Parser.SyntaxNode): ExportItem[] {
  const line = node.startPosition.row + 1;

  // Check for re-export: export { ... } from '...'
  const sourceNode = findStringChild(node);
  if (sourceNode) {
    const source = stripQuotes(sourceNode.text);
    const exportClause = node.children.find((c) => c.type === "export_clause");
    if (exportClause) {
      return extractExportSpecifiers(exportClause, "re-export", source, line);
    }
    // export * from '...'
    return [{ name: "*", kind: "re-export", source, line }];
  }

  // Check for default export
  const hasDefault = node.children.some((c) => c.type === "default");
  if (hasDefault) {
    const decl = node.children.find((c) =>
      ["function_declaration", "class_declaration", "abstract_class_declaration", "identifier"].includes(c.type)
    );
    const name = decl
      ? (decl.type === "identifier" ? decl.text : (decl.childForFieldName("name")?.text ?? "default"))
      : "default";
    return [{ name, kind: "default", line }];
  }

  // Check for named export clause: export { a, b }
  const exportClause = node.children.find((c) => c.type === "export_clause");
  if (exportClause) {
    return extractExportSpecifiers(exportClause, "named", undefined, line);
  }

  // Export with declaration: export function foo, export class Bar, etc.
  const declTypes = [
    "function_declaration", "class_declaration", "abstract_class_declaration",
    "interface_declaration", "type_alias_declaration", "enum_declaration",
    "lexical_declaration",
  ];
  const decl = node.children.find((c) => declTypes.includes(c.type));
  if (decl) {
    return extractDeclarationExports(decl, line);
  }

  return [];
}

function extractDeclarationExports(decl: Parser.SyntaxNode, line: number): ExportItem[] {
  if (decl.type === "lexical_declaration") {
    // export const a = 1, b = 2
    const items: ExportItem[] = [];
    for (const child of decl.children) {
      if (child.type === "variable_declarator") {
        const nameNode = child.childForFieldName("name");
        if (nameNode) {
          items.push({ name: nameNode.text, kind: "named", line });
        }
      }
    }
    return items;
  }

  const nameNode = decl.childForFieldName("name");
  if (!nameNode) return [];
  return [{ name: nameNode.text, kind: "named", line }];
}

function extractExportSpecifiers(
  clause: Parser.SyntaxNode,
  kind: "named" | "re-export",
  source: string | undefined,
  line: number,
): ExportItem[] {
  const items: ExportItem[] = [];
  for (const child of clause.children) {
    if (child.type === "export_specifier") {
      // alias takes precedence: export { foo as bar }
      const alias = child.childForFieldName("alias");
      const nameNode = child.childForFieldName("name");
      const name = (alias ?? nameNode)?.text ?? "";
      items.push({ name, kind, ...(source ? { source } : {}), line });
    }
  }
  return items;
}

// ── Formatting ──

export function formatImports(items: ImportItem[]): string {
  return items
    .map((i) => {
      switch (i.kind) {
        case "default":
          return `${i.line}  default  ${i.names.join(", ")} from '${i.source}'`;
        case "named":
          return `${i.line}  named    ${i.names.join(", ")} from '${i.source}'`;
        case "namespace":
          return `${i.line}  namespace  ${i.names.join(", ")} from '${i.source}'`;
        case "side-effect":
          return `${i.line}  side-effect  '${i.source}'`;
      }
    })
    .join("\n");
}

export function formatExports(items: ExportItem[]): string {
  return items
    .map((e) => {
      switch (e.kind) {
        case "named":
          return `${e.line}  named  ${e.name}`;
        case "default":
          return `${e.line}  default ${e.name}`;
        case "re-export":
          return `${e.line}  re-export ${e.name} from '${e.source}'`;
      }
    })
    .join("\n");
}

// ── Helpers ──

function stripQuotes(text: string): string {
  return text.replace(/^["']|["']$/g, "");
}

function findIdentifier(node: Parser.SyntaxNode): Parser.SyntaxNode | null {
  return node.children.find((c) => c.type === "identifier") ?? null;
}

function findStringChild(node: Parser.SyntaxNode): Parser.SyntaxNode | null {
  return node.children.find((c) => c.type === "string") ?? null;
}
