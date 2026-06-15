import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { TreeSitterRuntime } from "./runtime.ts";
import { getOutline, formatOutline } from "./tools/outline.ts";

export default function (pi: ExtensionAPI) {
  const runtime = new TreeSitterRuntime();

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
      const result = await runtime.parseFile(params.file_path);

      if (result.kind === "unsupported-language") {
        return {
          content: [{ type: "text", text: `Unsupported language: ${result.message}` }],
          details: { kind: result.kind },
        };
      }

      if (result.kind === "file-access-error") {
        return {
          content: [{ type: "text", text: `File access error: ${result.message}` }],
          details: { kind: result.kind },
        };
      }

      if (result.kind === "runtime-error") {
        return {
          content: [{ type: "text", text: `Runtime error: ${result.message}` }],
          details: { kind: result.kind },
        };
      }

      const items = getOutline(result.data);
      const text = formatOutline(items);

      return {
        content: [{ type: "text", text: text || "(no outline items found)" }],
        details: { kind: "success", items },
      };
    },
  });

  pi.on("session_shutdown", async () => {
    // No explicit cleanup needed — WASM modules are GC'd with the runtime
  });
}
