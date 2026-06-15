import { describe, it, expect, beforeAll } from "vitest";
import { TreeSitterRuntime } from "@/runtime";
import { getImports, getExports, formatImports, formatExports } from "@/tools/imports-exports";
import path from "node:path";

const fixtures = path.join(process.cwd(), "test/fixtures");

describe("ast_imports", () => {
  let runtime: TreeSitterRuntime;

  beforeAll(() => {
    runtime = new TreeSitterRuntime();
  });

  it("extracts named, default, namespace, and side-effect imports", async () => {
    const filePath = path.join(fixtures, "imports.ts");
    const parseResult = await runtime.parseFile(filePath);
    expect(parseResult.kind).toBe("success");
    if (parseResult.kind !== "success") return;

    const items = getImports(parseResult.data);

    // Default import: fs
    const fsImport = items.find((i) => i.names.includes("fs"));
    expect(fsImport?.kind).toBe("default");
    expect(fsImport?.source).toBe("fs");

    // Named import: readFileSync, write
    const namedImport = items.find((i) => i.kind === "named");
    expect(namedImport?.names).toContain("readFileSync");
    expect(namedImport?.names).toContain("write");
    expect(namedImport?.source).toBe("node:fs");

    // Namespace import: path
    const nsImport = items.find((i) => i.kind === "namespace");
    expect(nsImport?.names).toEqual(["path"]);
    expect(nsImport?.source).toBe("path");

    // Side-effect import
    const seImport = items.find((i) => i.kind === "side-effect");
    expect(seImport?.source).toBe("./side-effect");
  });

  it("extracts JS imports", async () => {
    const filePath = path.join(fixtures, "exports-js.js");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    const items = getImports(parseResult.data);
    const namedImport = items.find((i) => i.kind === "named");
    expect(namedImport?.names).toContain("it");
    expect(namedImport?.names).toContain("expect");
    expect(namedImport?.source).toBe("vitest");
  });

  it("extracts TSX imports", async () => {
    const filePath = path.join(fixtures, "exports-tsx.tsx");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    const items = getImports(parseResult.data);
    const reactImport = items.find((i) => i.kind === "default");
    expect(reactImport?.names).toContain("React");
  });
});

describe("ast_exports", () => {
  let runtime: TreeSitterRuntime;

  beforeAll(() => {
    runtime = new TreeSitterRuntime();
  });

  it("extracts named, default, and re-exports", async () => {
    const filePath = path.join(fixtures, "exports.ts");
    const parseResult = await runtime.parseFile(filePath);
    expect(parseResult.kind).toBe("success");
    if (parseResult.kind !== "success") return;

    const items = getExports(parseResult.data);

    // Named export: parseInput
    const namedExport = items.find((i) => i.name === "parseInput" && i.kind === "named");
    expect(namedExport).toBeDefined();

    // Default export: Handler
    const defaultExport = items.find((i) => i.kind === "default");
    expect(defaultExport).toBeDefined();

    // Re-export: readFileSync from node:fs
    const reExport = items.find((i) => i.kind === "re-export");
    expect(reExport?.name).toBe("readFileSync");
    expect(reExport?.source).toBe("node:fs");
  });

  it("extracts JS exports", async () => {
    const filePath = path.join(fixtures, "exports-js.js");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    const items = getExports(parseResult.data);
    const namedExport = items.find((i) => i.name === "run");
    expect(namedExport?.kind).toBe("named");

    const reExport = items.find((i) => i.kind === "re-export");
    expect(reExport?.name).toBe("fetchData");
    expect(reExport?.source).toBe("./data.js");
  });

  it("extracts TSX exports", async () => {
    const filePath = path.join(fixtures, "exports-tsx.tsx");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    const items = getExports(parseResult.data);
    const named = items.find((i) => i.name === "App" && i.kind === "named");
    expect(named).toBeDefined();

    const defaultExport = items.find((i) => i.kind === "default");
    expect(defaultExport).toBeDefined();
  });
});

describe("import/export formatting", () => {
  let runtime: TreeSitterRuntime;

  beforeAll(() => {
    runtime = new TreeSitterRuntime();
  });

  it("formats imports as compact text", async () => {
    const filePath = path.join(fixtures, "imports.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    const items = getImports(parseResult.data);
    const text = formatImports(items);

    expect(text).toContain("default  fs from 'fs'");
    expect(text).toContain("named    readFileSync, write from 'node:fs'");
    expect(text).toContain("namespace  path from 'path'");
    expect(text).toContain("side-effect  './side-effect'");
  });

  it("formats exports as compact text", async () => {
    const filePath = path.join(fixtures, "exports.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    const items = getExports(parseResult.data);
    const text = formatExports(items);

    expect(text).toContain("named  parseInput");
    expect(text).toContain("default Handler");
    expect(text).toContain("re-export readFileSync from 'node:fs'");
  });

  it("returns empty arrays for unsupported languages", () => {
    const fakeParsed = {
      rootNode: {} as any,
      source: "code",
      language: "haskell",
    };

    expect(getImports(fakeParsed)).toEqual([]);
    expect(getExports(fakeParsed)).toEqual([]);
  });
});
