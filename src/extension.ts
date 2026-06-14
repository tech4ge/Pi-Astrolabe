import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { TreeSitterRuntime } from "./runtime.ts";

export default function (pi: ExtensionAPI) {
  const runtime = new TreeSitterRuntime();

  pi.on("session_shutdown", async () => {
    // Runtime has no open resources to clean up — grammars are WASM modules
    // loaded into the Parser's memory. Decision: no explicit cleanup needed.
  });
}
