import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { TreeSitterRuntime } from "./runtime.ts";
import { getOutline, formatOutline } from "./tools/outline.ts";
import { getImports, getExports, formatImports, formatExports } from "./tools/imports-exports.ts";
import { getNodeAt, formatNodeAt } from "./tools/node-at.ts";
import { getCallees, formatCallees } from "./tools/callees.ts";

export default function (pi: ExtensionAPI) {
  const runtime = new TreeSitterRuntime();

  // Helper to handle parse results consistently across tools
  function handleParseResult<T>(
    parseResult: Awaited<ReturnType<typeof runtime.parseFile>>,
    onSuccess: (data: T) => { text: string; details: unknown },
  ) {
    if (parseResult.kind === "unsupported-language") {
      return {
        content: [{ type: "text", text: `Unsupported language: ${parseResult.message}` }],
        details: { kind: parseResult.kind },
      };
    }
    if (parseResult.kind === "file-access-error") {
      return {
        content: [{ type: "text", text: `File access error: ${parseResult.message}` }],
        details: { kind: parseResult.kind },
      };
    }
    if (parseResult.kind === "runtime-error") {
      return {
        content: [{ type: "text", text: `Runtime error: ${parseResult.message}` }],
        details: { kind: parseResult.kind },
      };
    }

    const result = onSuccess(parseResult.data as T);
    return {
      content: [{ type: "text", text: result.text }],
      details: result.details,
    };
  }

  pi.registerTool({
    name: "ast_outline",
    label: "AST Outline",
    description:
      "Get a structural outline of a source file — top-level declarations, class methods with visibility, export status, and parameter names. Shows ~30 lines from a 400-line file. Supports TypeScript, JavaScript, and TSX.",
    promptSnippet: "Get structural outline of a source file (declarations, methods, exports)",
    promptGuidelines: [
      "Use ast_outline when you need a quick overview of a file's structure without reading the entire file.",
      "ast_outline is more efficient than reading the whole file when you only need to see what declarations exist.",
      "ast_outline hides implementation details — use read or ast_node_at for deeper inspection.",
    ],
    parameters: Type.Object({
      file_path: Type.String({ description: "Absolute path to the source file" }),
    }),
    async execute(_toolCallId, params) {
      const parseResult = await runtime.parseFile(params.file_path);
      return handleParseResult(parseResult, (data) => {
        const items = getOutline(data);
        return { text: formatOutline(items) || "(no outline items found)", details: { kind: "success", items } };
      });
    },
  });

  pi.registerTool({
    name: "ast_imports",
    label: "AST Imports",
    description:
      "Get the import statements of a source file — module sources, imported names, import kinds (named, default, namespace, side-effect). Supports TypeScript, JavaScript, and TSX.",
    promptSnippet: "Get import statements of a source file",
    promptGuidelines: [
      "Use ast_imports to quickly see what a file depends on without reading the whole file.",
      "ast_imports is useful for understanding a file's dependencies and module graph.",
    ],
    parameters: Type.Object({
      file_path: Type.String({ description: "Absolute path to the source file" }),
    }),
    async execute(_toolCallId, params) {
      const parseResult = await runtime.parseFile(params.file_path);
      return handleParseResult(parseResult, (data) => {
        const items = getImports(data);
        return { text: formatImports(items) || "(no imports found)", details: { kind: "success", items } };
      });
    },
  });

  pi.registerTool({
    name: "ast_exports",
    label: "AST Exports",
    description:
      "Get the export statements of a source file — exported names, export kinds (named, default, re-export), and re-export sources. Supports TypeScript, JavaScript, and TSX.",
    promptSnippet: "Get export statements of a source file",
    promptGuidelines: [
      "Use ast_exports to quickly see a file's public surface without reading the whole file.",
      "ast_exports is useful for understanding what a module exposes to consumers.",
    ],
    parameters: Type.Object({
      file_path: Type.String({ description: "Absolute path to the source file" }),
    }),
    async execute(_toolCallId, params) {
      const parseResult = await runtime.parseFile(params.file_path);
      return handleParseResult(parseResult, (data) => {
        const items = getExports(data);
        return { text: formatExports(items) || "(no exports found)", details: { kind: "success", items } };
      });
    },
  });

  pi.registerTool({
    name: "ast_node_at",
    label: "AST Node At Position",
    description:
      "Get the syntax node at a specific line and character position in a source file. Returns the node type, text, and its ancestry chain (parent to root). Works for any supported grammar.",
    promptSnippet: "Get syntax node at a specific position in a source file",
    promptGuidelines: [
      "Use ast_node_at when you need to understand what AST node exists at a particular position — useful for debugging parse errors or understanding tree structure.",
      "ast_node_at is language-agnostic — it works for any grammar that tree-sitter supports.",
    ],
    parameters: Type.Object({
      file_path: Type.String({ description: "Absolute path to the source file" }),
      line: Type.Number({ description: "1-based line number" }),
      character: Type.Number({ description: "1-based column number" }),
    }),
    async execute(_toolCallId, params) {
      const parseResult = await runtime.parseFile(params.file_path);

      if (parseResult.kind === "unsupported-language") {
        return {
          content: [{ type: "text", text: `Unsupported language: ${parseResult.message}` }],
          details: { kind: parseResult.kind },
        };
      }
      if (parseResult.kind === "file-access-error") {
        return {
          content: [{ type: "text", text: `File access error: ${parseResult.message}` }],
          details: { kind: parseResult.kind },
        };
      }
      if (parseResult.kind === "runtime-error") {
        return {
          content: [{ type: "text", text: `Runtime error: ${parseResult.message}` }],
          details: { kind: parseResult.kind },
        };
      }

      const result = getNodeAt(parseResult.data, params.line, params.character);
      if (!result) {
        return {
          content: [{ type: "text", text: "No node found at the given position (out of bounds)" }],
          details: { kind: "validation-error", message: "Position out of bounds" },
        };
      }

      return {
        content: [{ type: "text", text: formatNodeAt(result) }],
        details: { kind: "success", ...result },
      };
    },
  });

  pi.registerTool({
    name: "ast_callees",
    label: "AST Callees",
    description:
      "Get the function/method calls made within each scope in a source file. Without a line number, returns all scopes and their callees. With a line number, returns only the enclosing scope and its callees. Supports TypeScript, JavaScript, and TSX.",
    promptSnippet: "Get function/method calls within scopes in a source file",
    promptGuidelines: [
      "Use ast_callees to understand what a function calls — useful for tracing data flow and understanding dependencies.",
      "ast_callees without line returns all scopes; with line, narrows to the enclosing scope.",
      "ast_callees excludes calls from nested functions — only direct calls in each scope are shown.",
    ],
    parameters: Type.Object({
      file_path: Type.String({ description: "Absolute path to the source file" }),
      line: Type.Optional(Type.Number({ description: "1-based line number to narrow to enclosing scope" })),
    }),
    async execute(_toolCallId, params) {
      const parseResult = await runtime.parseFile(params.file_path);
      return handleParseResult(parseResult, (data) => {
        const scopes = getCallees(data, params.line);
        return { text: formatCallees(scopes) || "(no scopes with callees found)", details: { kind: "success", scopes } };
      });
    },
  });

  pi.on("session_shutdown", async () => {
    // No explicit cleanup needed — WASM modules are GC'd with the runtime
  });
}
