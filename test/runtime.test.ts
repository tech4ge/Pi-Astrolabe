import { describe, it, expect, beforeAll } from "vitest";
import { TreeSitterRuntime, type AstResult } from "@/runtime";
import path from "node:path";
import { readFile } from "node:fs/promises";

const fixtures = path.join(process.cwd(), "test/fixtures");

describe("TreeSitterRuntime", () => {
  let runtime: TreeSitterRuntime;

  beforeAll(() => {
    runtime = new TreeSitterRuntime();
  });

  it("parses a valid TypeScript file and returns a tree with a root node", async () => {
    const filePath = path.join(fixtures, "sample.ts");
    const result = await runtime.parseFile(filePath);

    expect(result.kind).toBe("success");
    if (result.kind !== "success") return;

    expect(result.data.rootNode.type).toBe("program");
    expect(result.data.rootNode.childCount).toBeGreaterThan(0);
    expect(result.data.language).toBe("typescript");
  });

  it("returns unsupported-language for unsupported file extensions", async () => {
    const filePath = path.join(fixtures, "sample.java");
    const result = await runtime.parseFile(filePath) as AstResult<never>;

    expect(result.kind).toBe("unsupported-language");
  });

  it("returns file-access-error for missing files", async () => {
    const filePath = path.join(fixtures, "nonexistent.ts");
    const result = await runtime.parseFile(filePath) as AstResult<never>;

    expect(result.kind).toBe("file-access-error");
  });

  it("loads grammar lazily on first use, not at construction", async () => {
    const fresh = new TreeSitterRuntime();
    expect(fresh.isInitialized()).toBe(false);
    expect(fresh.getLoadedLanguageCount()).toBe(0);

    const filePath = path.join(fixtures, "sample.ts");
    await fresh.parseFile(filePath);

    expect(fresh.isInitialized()).toBe(true);
    expect(fresh.getLoadedLanguageCount()).toBe(1);
  });
});
