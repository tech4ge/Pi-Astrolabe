import { describe, it, expect, beforeAll } from "vitest";
import { TreeSitterRuntime } from "@/runtime";
import { getOutline } from "@/tools/outline";
import { getImports, getExports } from "@/tools/imports-exports";
import { getCallees } from "@/tools/callees";
import path from "node:path";

const fixtures = path.join(process.cwd(), "test/fixtures");

// ── Python ──

describe("Python: ast_outline", () => {
  let runtime: TreeSitterRuntime;
  let parsed: any;

  beforeAll(async () => {
    runtime = new TreeSitterRuntime();
    const result = await runtime.parseFile(path.join(fixtures, "sample.py"));
    if (result.kind === "success") parsed = result.data;
  });

  it("extracts functions", () => {
    const items = getOutline(parsed);
    const fn = items.find((i) => i.name === "greet");
    expect(fn).toBeDefined();
    expect(fn!.kind).toBe("function");
    expect(fn!.params).toContain("name");
  });

  it("extracts classes with methods", () => {
    const items = getOutline(parsed);
    const cls = items.find((i) => i.name === "Config");
    expect(cls).toBeDefined();
    expect(cls!.kind).toBe("class");
    expect(cls!.children).toBeDefined();

    const display = cls!.children!.find((m) => m.name === "display");
    expect(display).toBeDefined();
    expect(display!.kind).toBe("method");
  });

  it("hides private methods", () => {
    const items = getOutline(parsed);
    const cls = items.find((i) => i.name === "Config");
    const privateMethod = cls?.children?.find((m) => m.name === "_private_method");
    expect(privateMethod).toBeUndefined();
  });

  it("extracts decorated classes", () => {
    const items = getOutline(parsed);
    const cls = items.find((i) => i.name === "Config");
    expect(cls).toBeDefined();
  });
});

describe("Python: ast_imports", () => {
  let runtime: TreeSitterRuntime;
  let parsed: any;

  beforeAll(async () => {
    runtime = new TreeSitterRuntime();
    const result = await runtime.parseFile(path.join(fixtures, "sample.py"));
    if (result.kind === "success") parsed = result.data;
  });

  it("extracts import statements", () => {
    const items = getImports(parsed);
    const osImport = items.find((i) => i.source === "os");
    expect(osImport).toBeDefined();
    expect(osImport!.kind).toBe("namespace");
  });

  it("extracts from-import statements", () => {
    const items = getImports(parsed);
    const dataclassImport = items.find((i) => i.source === "dataclasses");
    expect(dataclassImport).toBeDefined();
    expect(dataclassImport!.names).toContain("dataclass");
  });
});

describe("Python: ast_callees", () => {
  let runtime: TreeSitterRuntime;
  let parsed: any;

  beforeAll(async () => {
    runtime = new TreeSitterRuntime();
    const result = await runtime.parseFile(path.join(fixtures, "sample.py"));
    if (result.kind === "success") parsed = result.data;
  });

  it("extracts callees from functions", () => {
    const scopes = getCallees(parsed);
    const greet = scopes.find((s) => s.scope === "greet");
    expect(greet).toBeDefined();
    const names = greet!.callees.map((c) => c.name);
    expect(names).toContain("print");
  });

  it("extracts callees from methods", () => {
    const scopes = getCallees(parsed);
    const display = scopes.find((s) => s.scope === "display");
    expect(display).toBeDefined();
    const names = display!.callees.map((c) => c.name);
    expect(names).toContain("os.path.basename");
  });
});

// ── Rust ──

describe("Rust: ast_outline", () => {
  let runtime: TreeSitterRuntime;
  let parsed: any;

  beforeAll(async () => {
    runtime = new TreeSitterRuntime();
    const result = await runtime.parseFile(path.join(fixtures, "sample.rs"));
    if (result.kind === "success") parsed = result.data;
  });

  it("extracts functions", () => {
    const items = getOutline(parsed);
    const fn = items.find((i) => i.name === "process");
    expect(fn).toBeDefined();
    expect(fn!.kind).toBe("function");
  });

  it("extracts structs", () => {
    const items = getOutline(parsed);
    const s = items.find((i) => i.name === "Store");
    expect(s).toBeDefined();
    expect(s!.kind).toBe("struct");
  });

  it("extracts struct methods from impl blocks", () => {
    const items = getOutline(parsed);
    const store = items.find((i) => i.name === "Store");
    expect(store).toBeDefined();

    const add = store!.children?.find((m) => m.name === "add");
    expect(add).toBeDefined();
    expect(add!.kind).toBe("method");
  });

  it("hides non-pub methods in Rust", () => {
    const items = getOutline(parsed);
    const store = items.find((i) => i.name === "Store");
    const priv = store?.children?.find((m) => m.name === "private_helper");
    expect(priv).toBeUndefined();
  });

  it("extracts enums, traits, type aliases, and mod items", () => {
    const items = getOutline(parsed);
    expect(items.find((i) => i.name === "Color" && i.kind === "enum")).toBeDefined();
    expect(items.find((i) => i.name === "Drawable" && i.kind === "trait")).toBeDefined();
    expect(items.find((i) => i.name === "Alias" && i.kind === "type")).toBeDefined();
    expect(items.find((i) => i.name === "submodule" && i.kind === "module")).toBeDefined();
  });
});

describe("Rust: ast_imports", () => {
  let runtime: TreeSitterRuntime;
  let parsed: any;

  beforeAll(async () => {
    runtime = new TreeSitterRuntime();
    const result = await runtime.parseFile(path.join(fixtures, "sample.rs"));
    if (result.kind === "success") parsed = result.data;
  });

  it("extracts use declarations", () => {
    const items = getImports(parsed);
    const stdCollections = items.find((i) => i.source === "std::collections");
    expect(stdCollections).toBeDefined();
    expect(stdCollections!.names).toContain("HashMap");
  });

  it("extracts use with multiple items", () => {
    const items = getImports(parsed);
    const stdFs = items.find((i) => i.source === "std::fs");
    expect(stdFs).toBeDefined();
    expect(stdFs!.names).toContain("read_to_string");
  });
});

describe("Rust: ast_callees", () => {
  let runtime: TreeSitterRuntime;
  let parsed: any;

  beforeAll(async () => {
    runtime = new TreeSitterRuntime();
    const result = await runtime.parseFile(path.join(fixtures, "sample.rs"));
    if (result.kind === "success") parsed = result.data;
  });

  it("extracts callees from functions", () => {
    const scopes = getCallees(parsed);
    const process = scopes.find((s) => s.scope === "process");
    expect(process).toBeDefined();
    const names = process!.callees.map((c) => c.name);
    expect(names).toContain("read_to_string");
  });

  it("extracts macro invocations as callees", () => {
    const scopes = getCallees(parsed);
    const process = scopes.find((s) => s.scope === "process");
    if (!process) return;
    const names = process!.callees.map((c) => c.name);
    expect(names.some((n) => n === "println")).toBe(true);
  });
});
