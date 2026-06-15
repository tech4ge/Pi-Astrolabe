import type { ParsedFile } from "../runtime.js";
import type { Parser } from "web-tree-sitter";

export interface NodeAtResult {
  type: string;
  text: string;
  range: {
    startLine: number;
    startCol: number;
    endLine: number;
    endCol: number;
  };
  ancestry: Array<{ type: string; text: string }>;
}

export function getNodeAt(
  parsed: ParsedFile,
  line: number,
  character: number,
): NodeAtResult | null {
  const { rootNode } = parsed;

  // Convert 1-based to 0-based
  const row = line - 1;
  const col = character - 1;

  // Bounds check
  if (row < 0 || col < 0 || row > rootNode.endPosition.row) {
    return null;
  }

  const node = rootNode.descendantForPosition({ row, column: col });
  if (!node) return null;

  // Truncate text for display
  const text = node.text.length > 200 ? node.text.substring(0, 200) + "…" : node.text;

  // Build ancestry (parent → root)
  const ancestry: Array<{ type: string; text: string }> = [];
  let parent = node.parent;
  while (parent) {
    const parentText = parent.text.length > 80 ? parent.text.substring(0, 80) + "…" : parent.text;
    ancestry.push({ type: parent.type, text: parentText });
    parent = parent.parent;
  }

  return {
    type: node.type,
    text,
    range: {
      startLine: node.startPosition.row + 1,
      startCol: node.startPosition.column + 1,
      endLine: node.endPosition.row + 1,
      endCol: node.endPosition.column + 1,
    },
    ancestry,
  };
}

export function formatNodeAt(result: NodeAtResult): string {
  const { type, text, range, ancestry } = result;
  const firstLine = text.split("\n")[0] ?? "";
  const displayText = firstLine.length > 60 ? firstLine.substring(0, 60) + "…" : firstLine;

  let out = `${type} '${displayText}' L${range.startLine}:${range.startCol}–L${range.endLine}:${range.endCol}`;

  for (const ancestor of ancestry) {
    const aFirstLine = ancestor.text.split("\n")[0] ?? "";
    const aDisplay = aFirstLine.length > 40 ? aFirstLine.substring(0, 40) + "…" : aFirstLine;
    out += `\n  ${ancestor.type} '${aDisplay}'`;
  }

  return out;
}
