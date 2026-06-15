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
      "Get a structural outline of a source file — top-level declarations, class methods with visibility, export status, and parameter names. Shows ~30 lines from a 400-line file. Supports TypeScript, JavaScript, TSX, Python, and Rust.",
    promptSnippet: "Get structural outline of a source file (~5 lines vs ~400 reading a file)",
    promptGuidelines: [
      "Prefer ast_outline over reading an entire file when you only need to see what declarations, classes, and functions exist.",
      "ast_outline saves ~90% tokens vs reading the full file — use it for orientation before deciding what to inspect deeper.",
      "Use ast_outline first, then read or ast_node_at only for specific sections you need to understand in detail.",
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
      "Get the import statements of a source file — module sources, imported names, import kinds (named, default, namespace, side-effect). Supports TypeScript, JavaScript, TSX, Python, and Rust.",
    promptSnippet: "Get import statements of a source file",
    promptGuidelines: [
      "Prefer ast_imports over reading or grepping a file to find its dependencies.",
      "ast_imports gives you the full import list in one call — much cheaper than scanning the file yourself.",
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
      "Get the export statements of a source file — exported names, export kinds (named, default, re-export), and re-export sources. Supports TypeScript, JavaScript, TSX, Python, and Rust.",
    promptSnippet: "Get export statements of a source file",
    promptGuidelines: [
      "Prefer ast_exports over reading a file to find its public surface.",
      "ast_imports + ast_exports together show the full module boundary — what goes in and what comes out.",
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
    promptSnippet: "Get the AST node at a line:character position",
    promptGuidelines: [
      "Use ast_node_at to inspect what sits at a specific position — useful for understanding parse structure, verifying symbol locations, or debugging why a pattern wasn't found.",
      "ast_node_at shows the ancestry chain (node → parent → root), helping you understand structural context without reading the file.",
    ],
    parameters: Type.Object({
      file_path: Type.String({ description: "Absolute path to the source file" }),
      line: Type.Number({ description: "1-based line number" }),
      character: Type.Number({ description: "1-based column number" }),
    }),
    async execute(_toolCallId, params) {
      const parseResult = await runtime.parseFile(params.file_path);
      return handleParseResult(parseResult, (data) => {
        const result = getNodeAt(data, params.line, params.character);
        if (!result) {
          return {
            text: "No node found at the given position (out of bounds)",
            details: { kind: "validation-error", message: "Position out of bounds" },
          };
        }
        return { text: formatNodeAt(result), details: { kind: "success", ...result } };
      });
    },
  });

  pi.registerTool({
    name: "ast_callees",
    label: "AST Callees",
    description:
      "Get the function/method calls made within each scope in a source file. Without a line number, returns all scopes and their callees. With a line number, returns only the enclosing scope and its callees. Supports TypeScript, JavaScript, TSX, Python, and Rust.",
    promptSnippet: "Get function/method calls within each scope in a source file",
    promptGuidelines: [
      "Prefer ast_callees over grepping for function calls — it gives structured per-scope call lists with deduplication.",
      "Use ast_callees to trace data flow: what does this function call? What calls does this scope make?",
      "ast_callees without line returns all scopes; with line, narrows to the enclosing scope only.",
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
