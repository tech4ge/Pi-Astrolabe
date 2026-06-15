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

    // Non-exported arrow function const should be hidden
    expect(topNames).not.toContain("internalHelper");
  });

  it("marks items as exported or not", async () => {
    const filePath = path.join(fixtures, "sample.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    const items = getOutline(parseResult.data);
    // All items in sample.ts are exported
    for (const item of items) {
      expect(item.export).toBe(true);
    }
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

    // Public methods visible
    expect(methodNames).toContain("addUser");
    expect(methodNames).toContain("getUser");

    // Private field 'users' should be hidden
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

  it("hides constructors and private fields/methods", async () => {
    const filePath = path.join(fixtures, "sample.ts");
    const parseResult = await runtime.parseFile(filePath);
    if (parseResult.kind !== "success") return;

    const items = getOutline(parseResult.data);
    const userService = items.find((i) => i.name === "UserService");
    const methodNames = (userService?.children ?? []).map((m) => m.name);
    expect(methodNames).not.toContain("constructor");
    expect(methodNames).not.toContain("users");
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

  it("extracts React components and hooks from TSX", async () => {
    const filePath = path.join(fixtures, "sample.tsx");
    const parseResult = await runtime.parseFile(filePath);
    expect(parseResult.kind).toBe("success");
    if (parseResult.kind !== "success") return;

    const items = getOutline(parseResult.data);
    const names = items.map((i) => i.name);

    // App and useCounter are exported functions
    expect(names).toContain("App");
    expect(names).toContain("useCounter");
    expect(names).toContain("Store");
  });

  it("returns empty array for unsupported languages", () => {
    // Simulate an unsupported language parsed file
    const fakeParsed = {
      rootNode: {} as any,
      source: "code",
      language: "python",
    };

    const items = getOutline(fakeParsed);
    expect(items).toEqual([]);
  });
});
