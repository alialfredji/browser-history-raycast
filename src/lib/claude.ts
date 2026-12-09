import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";

const CANDIDATES = [
  join(homedir(), ".local/bin/claude"),
  join(homedir(), ".claude/local/claude"),
  "/opt/homebrew/bin/claude",
  "/usr/local/bin/claude",
  join(homedir(), ".npm-global/bin/claude"),
  join(homedir(), ".bun/bin/claude"),
];

export function resolveClaude(override?: string): string {
  const o = override?.trim();
  if (o) {
    const p = o.startsWith("~") ? join(homedir(), o.slice(1)) : o;
    if (existsSync(p)) return p;
    throw new Error(`No Claude CLI at ${p}`);
  }
  const found = CANDIDATES.find((p) => existsSync(p));
  if (!found) throw new Error("Claude Code CLI not found. Install it, or set its path in preferences.");
  return found;
}

/**
 * Environment for `claude -p`. Raycast starts extensions without USER or PATH, and Claude Code
 * reads its login from the keychain under $USER (same fix as Ask Claude).
 */
export function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  const me = userInfo();
  env.USER = env.USER || me.username;
  env.LOGNAME = env.LOGNAME || me.username;
  env.HOME = env.HOME || me.homedir || homedir();
  env.SHELL = env.SHELL || me.shell || "/bin/zsh";
  env.LANG = env.LANG || "en_US.UTF-8";
  delete env.NODE_OPTIONS;
  delete env.ELECTRON_RUN_AS_NODE;
  // Bill the subscription, never an API key, and never route the login elsewhere.
  for (const k of [
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_BASE_URL",
    "ANTHROPIC_AUTH_TOKEN",
    "ANTHROPIC_CUSTOM_HEADERS",
    "CLAUDE_CODE_USE_BEDROCK",
    "CLAUDE_CODE_USE_VERTEX",
    "CLAUDE_CODE_USE_FOUNDRY",
  ]) {
    delete env[k];
  }
  for (const k of Object.keys(env)) {
    if (
      k === "CLAUDECODE" ||
      k === "CLAUDE_PID" ||
      /^CLAUDE_CODE_(SESSION|CHILD|MESSAGING|ENTRYPOINT|EXECPATH)/.test(k)
    ) {
      delete env[k];
    }
  }
  const extra = [join(env.HOME!, ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"];
  env.PATH = [...extra, env.PATH ?? ""].filter(Boolean).join(":");
  return env;
}

/** One plain question to Claude: no tools, no hooks, no MCP, nothing saved. Returns the answer text. */
export function askOnce(
  prompt: string,
  opts: { model?: string; claudePath?: string; system?: string; timeoutMs?: number } = {},
): Promise<string> {
  const bin = resolveClaude(opts.claudePath);
  const args = [
    "-p",
    "--output-format",
    "json",
    "--model",
    opts.model || "haiku",
    "--setting-sources",
    "",
    "--strict-mcp-config",
    "--disable-slash-commands",
    "--no-session-persistence",
    "--tools",
    "",
  ];
  if (opts.system) args.push("--system-prompt", opts.system);
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { env: childEnv(), cwd: homedir(), stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error("Claude took too long (no answer in 90 s)."));
    }, opts.timeoutMs ?? 90_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const j = JSON.parse(out);
        if (j.is_error) return reject(new Error(String(j.result || "Claude returned an error")));
        return resolve(String(j.result ?? ""));
      } catch {
        const msg = (err || out).trim().split("\n").slice(-3).join(" ");
        reject(new Error(code === 0 ? "Could not read Claude's answer." : msg || `claude exited with ${code}`));
      }
    });
    child.stdin.end(prompt);
  });
}
