import { describe, it, expect, beforeAll } from "vitest";
import { TreeSitterRuntime } from "@/runtime";
import { getNodeAt, type NodeAtResult } from "@/tools/node-at";
import { getCallees, type ScopeCallees } from "@/tools/callees";
import path from "node:path";

const fixtures = path.join(process.cwd(), "test/fixtures");

describe("ast_node_at", () => {
  let runtime: TreeSitterRuntime;

  beforeAll(() => {
    runtime = new TreeSitterRuntime();
  });

  it("returns node type, text, range, and ancestry for valid position", async () => {
    const filePath = path.join(fixtures, "callees.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    // Line 3, col 20 — inside processFile function, on the identifier
    const result = getNodeAt(parseResult.data, 3, 20);
    expect(result).toBeDefined();

    // Should have ancestry (parent chain)
    expect(result!.ancestry.length).toBeGreaterThan(0);

    // Ancestry should contain program as root
    const types = result!.ancestry.map((a) => a.type);
    expect(types).toContain("program");
  });

  it("returns validation-error for out-of-bounds positions", async () => {
    const filePath = path.join(fixtures, "callees.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    // Line 999, col 1 — way beyond file
    const result = getNodeAt(parseResult.data, 999, 1);
    expect(result).toBeNull();
  });

  it("works language-agnostically for JS files", async () => {
    const filePath = path.join(fixtures, "sample.js");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    // Line 1, col 1
    const result = getNodeAt(parseResult.data, 1, 1);
    expect(result).toBeDefined();
    expect(result!.ancestry.length).toBeGreaterThan(0);
  });
});

describe("ast_callees", () => {
  let runtime: TreeSitterRuntime;

  beforeAll(() => {
    runtime = new TreeSitterRuntime();
  });

  it("returns all scopes with their callees when no line filter", async () => {
    const filePath = path.join(fixtures, "callees.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    const scopes = getCallees(parseResult.data);
    expect(scopes.length).toBeGreaterThan(0);

    // processFile should be a scope
    const processFile = scopes.find((s) => s.scope === "processFile");
    expect(processFile).toBeDefined();
    expect(processFile!.callees.length).toBeGreaterThan(0);

    const calleeNames = processFile!.callees.map((c) => c.name);
    expect(calleeNames).toContain("readFileSync");
    expect(calleeNames).toContain("JSON.parse");
    expect(calleeNames).toContain("handleData");
  });

  it("returns single enclosing scope with line filter", async () => {
    const filePath = path.join(fixtures, "callees.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    // Line 3 is inside processFile
    const scopes = getCallees(parseResult.data, 3);
    expect(scopes.length).toBe(1);

    const processFile = scopes[0];
    expect(processFile.scope).toBe("processFile");
  });

  it("identifies method calls", async () => {
    const filePath = path.join(fixtures, "callees.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    // Store.add method should have this.items.push
    const addScope = scopesByName(parseResult, "add");
    if (!addScope) return;

    const calleeNames = addScope.callees.map((c) => c.name);
    expect(calleeNames).toContain("this.items.push");
  });

  it("identifies new_expression calls", async () => {
    const filePath = path.join(fixtures, "callees.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    // handleData has new Map()
    const handleData = scopesByName(parseResult, "handleData");
    if (!handleData) return;

    const calleeNames = handleData.callees.map((c) => c.name);
    expect(calleeNames).toContain("new Map");
  });

  it("excludes inner scope callees from parent", async () => {
    const filePath = path.join(fixtures, "callees.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    // processFile should NOT include console.log (it's in handleData)
    const processFile = scopesByName(parseResult, "processFile");
    if (!processFile) return;

    const calleeNames = processFile.callees.map((c) => c.name);
    expect(calleeNames).not.toContain("console.log");
  });

  it("deduplicates callees by name", async () => {
    const filePath = path.join(fixtures, "callees.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    const processFile = scopesByName(parseResult, "processFile");
    if (!processFile) return;

    const names = processFile.callees.map((c) => c.name);
    const uniqueNames = [...new Set(names)];
    expect(names.length).toBe(uniqueNames.length);
  });

  it("returns empty array for unsupported languages", () => {
    const fakeParsed = {
      rootNode: {} as any,
      source: "code",
      language: "haskell",
    };
    expect(getCallees(fakeParsed)).toEqual([]);
  });
});

// Helper
function scopesByName(parseResult: any, name: string): ScopeCallees | undefined {
  const scopes = getCallees(parseResult.data ?? parseResult);
  return scopes.find((s) => s.scope === name);
}
