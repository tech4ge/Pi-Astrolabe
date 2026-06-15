import { describe, it, expect, beforeAll } from "vitest";
import { TreeSitterRuntime, type AstResult } from "@/runtime";
import { getOutline, formatOutline, type OutlineItem } from "@/tools/outline";
import path from "node:path";

const fixtures = path.join(process.cwd(), "test/fixtures");

describe("ast_outline", () => {
  let runtime: TreeSitterRuntime;

  beforeAll(() => {
    runtime = new TreeSitterRuntime();
  });

  it("extracts top-level declarations from a TypeScript file", async () => {
    const filePath = path.join(fixtures, "sample.ts");
    const parseResult = await runtime.parseFile(filePath);
    expect(parseResult.kind).toBe("success");
    if (parseResult.kind !== "success") return;

    const items = getOutline(parseResult.data);
    const topNames = items.map((i) => i.name);

    expect(topNames).toContain("greet");
    expect(topNames).toContain("UserService");
    expect(topNames).toContain("Config");
    expect(topNames).toContain("Options");
    expect(topNames).toContain("Status");
    expect(topNames).toContain("exportedConst");
    expect(topNames).not.toContain("internalHelper");
  });

  it("marks items as exported or not", async () => {
    const filePath = path.join(fixtures, "edge-cases.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    const items = getOutline(parseResult.data);

    // Container is exported
    const container = items.find((i) => i.name === "Container");
    expect(container?.export).toBe(true);

    // helper is not exported but is a bare function — should be visible with export: false
    const helper = items.find((i) => i.name === "helper");
    expect(helper).toBeDefined();
    expect(helper?.export).toBe(false);

    // Imports should be hidden
    const importItem = items.find((i) => i.name.includes("readFileSync"));
    expect(importItem).toBeUndefined();
  });

  it("extracts class methods with visibility and parameters", async () => {
    const filePath = path.join(fixtures, "sample.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    const items = getOutline(parseResult.data);
    const userService = items.find((i) => i.name === "UserService");
    expect(userService).toBeDefined();
    if (!userService) return;

    const methods = userService.children ?? [];
    const methodNames = methods.map((m) => m.name);

    expect(methodNames).toContain("addUser");
    expect(methodNames).toContain("getUser");
    expect(methodNames).not.toContain("users");
  });

  it("shows parameter names without types", async () => {
    const filePath = path.join(fixtures, "sample.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    const items = getOutline(parseResult.data);
    const greet = items.find((i) => i.name === "greet");
    expect(greet?.params).toEqual(["name"]);

    const userService = items.find((i) => i.name === "UserService");
    const addUser = userService?.children?.find((m) => m.name === "addUser");
    expect(addUser?.params).toEqual(["id", "name"]);
  });

  it("hides constructors, private fields, and private methods", async () => {
    const filePath = path.join(fixtures, "edge-cases.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    const items = getOutline(parseResult.data);
    const container = items.find((i) => i.name === "Container");
    const methodNames = (container?.children ?? []).map((m) => m.name);

    // Constructor hidden
    expect(methodNames).not.toContain("constructor");
    // Private field hidden (all fields hidden, not just private)
    expect(methodNames).not.toContain("items");
  });

  it("shows protected methods with visibility", async () => {
    const filePath = path.join(fixtures, "edge-cases.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    const items = getOutline(parseResult.data);
    const container = items.find((i) => i.name === "Container");
    const onItem = container?.children?.find((m) => m.name === "onItem");

    expect(onItem).toBeDefined();
    expect(onItem?.visibility).toBe("protected");
    expect(onItem?.params).toEqual(["item"]);
  });

  it("hides non-exported consts and imports", async () => {
    const filePath = path.join(fixtures, "sample.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    const items = getOutline(parseResult.data);
    const names = items.map((i) => i.name);
    expect(names).not.toContain("internalHelper");
  });

  it("formats outline as compact text", async () => {
    const filePath = path.join(fixtures, "sample.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    const items = getOutline(parseResult.data);
    const text = formatOutline(items);

    expect(text).toContain("1 export fn greet(name)");
    expect(text).toContain("5 export class UserService");
    expect(text).toContain("addUser(id, name)");
    expect(text).toContain("getUser(id)");
    expect(text).toContain("17 export interface Config");
    expect(text).toContain("21 export type Options");
    expect(text).toContain("23 export enum Status");
    expect(text).toContain("30 export const exportedConst");
  });

  it("formats protected visibility in output", async () => {
    const filePath = path.join(fixtures, "edge-cases.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    const items = getOutline(parseResult.data);
    const text = formatOutline(items);

    expect(text).toContain("protected method onItem(item)");
  });

  it("extracts React components and hooks from TSX", async () => {
    const filePath = path.join(fixtures, "sample.tsx");
    const parseResult = await runtime.parseFile(filePath);
    expect(parseResult.kind).toBe("success");
    if (parseResult.kind !== "success") return;

    const items = getOutline(parseResult.data);
    const names = items.map((i) => i.name);
    expect(names).toContain("App");
    expect(names).toContain("useCounter");
    expect(names).toContain("Store");

    // Import should be hidden
    expect(names).not.toContain("React");
  });

  it("extracts functions, classes, and arrow-function variables from JavaScript", async () => {
    const filePath = path.join(fixtures, "sample.js");
    const parseResult = await runtime.parseFile(filePath);
    expect(parseResult.kind).toBe("success");
    if (parseResult.kind !== "success") return;

    const items = getOutline(parseResult.data);
    const names = items.map((i) => i.name);

    expect(names).toContain("parseInput");
    expect(names).toContain("Handler");
    expect(names).toContain("createThing");

    const handler = items.find((i) => i.name === "Handler");
    expect(handler?.kind).toBe("class");
    expect(handler?.export).toBe(true);

    const processMethod = handler?.children?.find((m) => m.name === "process");
    expect(processMethod?.kind).toBe("method");
    expect(processMethod?.params).toEqual(["item"]);

    const createThing = items.find((i) => i.name === "createThing");
    expect(createThing?.kind).toBe("function");
  });

  it("returns empty array for unsupported languages", () => {
    const fakeParsed = {
      rootNode: {} as any,
      source: "code",
      language: "haskell",
    };

    const items = getOutline(fakeParsed);
    expect(items).toEqual([]);
  });
});
