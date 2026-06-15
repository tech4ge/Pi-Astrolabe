import { Parser, Language } from "web-tree-sitter";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

export type AstResult<T> =
  | { kind: "success"; data: T }
  | { kind: "unsupported-language"; file: string; message: string }
  | { kind: "file-access-error"; file: string; message: string }
  | { kind: "validation-error"; message: string }
  | { kind: "runtime-error"; message: string };

export interface ParsedFile {
  rootNode: Parser.SyntaxNode;
  source: string;
  language: string;
  /** Tree reference kept alive to prevent GC of rootNode */
  _tree: Parser.Tree | null;
}

const EXTENSION_TO_LANGUAGE: Record<string, string> = {
  ".ts": "typescript",
  ".tsx": "tsx",
  ".js": "javascript",
  ".py": "python",
  ".rs": "rust",
};

export class TreeSitterRuntime {
  private parser: Parser | null = null;
  private initPromise: Promise<void> | null = null;
  private loadedLanguages = new Set<string>();

  async ensureInit(): Promise<void> {
    if (this.parser) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      await Parser.init();
      this.parser = new Parser();
      console.log("[astrolabe] Tree-sitter Parser initialised");
    })();

    return this.initPromise;
  }

  isInitialized(): boolean {
    return this.parser !== null;
  }

  getLoadedLanguageCount(): number {
    return this.loadedLanguages.size;
  }

  private async loadLanguage(language: string): Promise<Language> {
    // Resolve grammar WASM relative to package root
    // In Pi (jiti), import.meta.url points to this source file
    // In vitest, it may differ, so we resolve from package root
    const thisDir = fileURLToPath(new URL(".", import.meta.url));
    const packageRoot = join(thisDir, "..");
    const grammarDir = join(
      packageRoot,
      "resources/grammars",
      language === "tsx" || language === "javascript" ? "typescript" : language,
    );
    const wasmName =
      language === "tsx"
        ? "tree-sitter-tsx.wasm"
        : language === "javascript"
          ? "tree-sitter-typescript.wasm"
          : `tree-sitter-${language}.wasm`;
    const wasmPath = join(grammarDir, wasmName);

    const lang = await Language.load(wasmPath);
    this.loadedLanguages.add(language);
    console.log(`[astrolabe] Grammar loaded: ${language}`);
    return lang;
  }

  async parseFile(filePath: string): Promise<AstResult<ParsedFile>> {
    const ext = extname(filePath);
    const language = EXTENSION_TO_LANGUAGE[ext];

    if (!language) {
      return {
        kind: "unsupported-language",
        file: filePath,
        message: `No grammar for extension "${ext}"`,
      };
    }

    let source: string;
    try {
      source = await readFile(filePath, "utf-8");
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return {
        kind: "file-access-error",
        file: filePath,
        message: msg,
      };
    }

    try {
      await this.ensureInit();

      if (!this.loadedLanguages.has(language)) {
        const lang = await this.loadLanguage(language);
        this.parser!.setLanguage(lang);
      }

      const tree = this.parser!.parse(source);
      if (!tree) {
        return {
          kind: "runtime-error",
          message: "Parser returned null tree",
        };
      }

      return {
        kind: "success",
        data: {
          rootNode: tree.rootNode,
          source,
          language,
          _tree: tree,
        },
      };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return {
        kind: "runtime-error",
        message: msg,
      };
    }
  }
}
