// @ts-nocheck — Node fs/path test (repo has no @types/node)
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = resolve(__dirname, "../..");
const SRC_DIR = join(REPO_ROOT, "src");
const TAURI_LIB_RS = join(REPO_ROOT, "src-tauri/src/lib.rs");
const BRIDGE_TS = join(REPO_ROOT, "src/lib/bridge.ts");

function walkSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkSourceFiles(full));
    } else if (
      /\.(ts|tsx)$/.test(entry.name) &&
      !/\.test\.(ts|tsx)$/.test(entry.name)
    ) {
      results.push(full);
    }
  }
  return results;
}

describe("architecture invariants (mechanically enforced)", () => {
  const prodFiles = walkSourceFiles(SRC_DIR);

  it("forbids importing @tauri-apps/api outside src/lib/bridge.ts", () => {
    const violations: string[] = [];
    for (const file of prodFiles) {
      const rel = relative(REPO_ROOT, file).replace(/\\/g, "/");
      if (rel === "src/lib/bridge.ts") continue;
      const content = readFileSync(file, "utf8");
      if (/from\s+["']@tauri-apps\/api/.test(content)) {
        violations.push(rel);
      }
    }
    expect(violations).toEqual([]);
  });

  it("forbids direct external HTTP/WebSocket calls from frontend code", () => {
    const violations: string[] = [];
    const networkPattern = /\b(fetch\s*\(|new\s+XMLHttpRequest\b|new\s+WebSocket\b)/;
    for (const file of prodFiles) {
      const rel = relative(REPO_ROOT, file).replace(/\\/g, "/");
      const content = readFileSync(file, "utf8");
      if (networkPattern.test(content)) {
        violations.push(rel);
      }
    }
    expect(violations).toEqual([]);
  });

  it("forbids referencing backend secret env vars in frontend code", () => {
    const violations: string[] = [];
    const secretPattern =
      /\b(PIPEDRIVE_API_TOKEN|N8N_WEBHOOK_SECRET|SUPABASE_ANON_KEY|VITE_PIPEDRIVE|VITE_N8N|VITE_SUPABASE)\b/;
    for (const file of prodFiles) {
      const rel = relative(REPO_ROOT, file).replace(/\\/g, "/");
      const content = readFileSync(file, "utf8");
      if (secretPattern.test(content)) {
        violations.push(rel);
      }
    }
    expect(violations).toEqual([]);
  });

  it("keeps all Tauri invoke commands in bridge.ts in sync with src-tauri/src/lib.rs", () => {
    const libRs = readFileSync(TAURI_LIB_RS, "utf8");
    const handlerMatch = libRs.match(/tauri::generate_handler!\[([\s\S]*?)\]/);
    expect(handlerMatch).not.toBeNull();

    const rustCommands = new Set(
      Array.from(handlerMatch![1].matchAll(/commands::([a-z0-9_]+)/g)).map(
        (m) => m[1]
      )
    );

    const bridgeTs = readFileSync(BRIDGE_TS, "utf8");
    const tsCommands = new Set(
      Array.from(bridgeTs.matchAll(/invoke(?:<[^>]*>)?\(\s*"([a-z0-9_]+)"/g)).map(
        (m) => m[1]
      )
    );

    const missingInRust = [...tsCommands].filter((c) => !rustCommands.has(c));
    const unusedInBridge = [...rustCommands].filter((c) => !tsCommands.has(c));

    expect(missingInRust).toEqual([]);
    expect(unusedInBridge).toEqual([]);
  });
});
