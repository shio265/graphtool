import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createEditorWorkspace } from "./editor-workspace";

function port(value: string | undefined, fallback: number): number {
  const parsed = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) throw new Error(`Invalid editor port: ${value ?? fallback}`);
  return parsed;
}

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("The Anime.js workspace is development-only.");
  const workspacePort = port(process.argv[2] ?? process.env.ANIMEJS_EDITOR_PORT, 7348);
  const savePort = port(process.env.ANIMEJS_EDITOR_SAVE_PORT, workspacePort + 1);
  const appOrigin = process.env.ANIMEJS_APP_ORIGIN ?? "http://localhost:3000";
  if (workspacePort === savePort || [workspacePort, savePort].includes(Number(new URL(appOrigin).port || 80))) {
    throw new Error("App, workspace and internal save server must use different ports.");
  }
  const saveOrigin = `http://localhost:${savePort}`;
  // Never silently reuse a save server belonging to another project.
  await new Promise<void>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", () => reject(new Error(`Internal save port ${savePort} is in use. Set ANIMEJS_EDITOR_SAVE_PORT to a free port.`)));
    probe.listen(savePort, "localhost", () => probe.close(() => resolve()));
  });
  const require = createRequire(import.meta.url);
  const cli = join(dirname(require.resolve("@animatorkit/editor")), "cli.js");
  const workspace = createEditorWorkspace({ appOrigin, saveOrigin });
  await new Promise<void>((resolve, reject) => {
    workspace.server.once("error", reject);
    workspace.server.listen(workspacePort, "localhost", resolve);
  });
  // Use the official save server unchanged; only the workspace is custom.
  const child = spawn(process.execPath, [cli, "serve", String(savePort)], {
    cwd: fileURLToPath(new URL("../../", import.meta.url)),
    stdio: ["ignore", "ignore", "inherit"],
  });
  let spawnError: Error | undefined;
  child.once("error", (error) => { spawnError = error; });
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    await workspace.close();
    if (child.exitCode === null && !child.killed) child.kill();
  };
  try {
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (spawnError) throw spawnError;
      if (child.exitCode !== null) throw new Error(`Anime.js save server exited with code ${child.exitCode}.`);
      try {
        const response = await fetch(`${saveOrigin}/__tweaks__/ping`, { signal: AbortSignal.timeout(500) });
        ready = response.ok;
        await response.body?.cancel();
      } catch { /* The child may still be starting. */ }
      if (ready) break;
      await delay(50);
    }
    if (!ready) throw new Error(`Anime.js save server did not start on port ${savePort}.`);
    console.info(`\nAnime.js workspace: http://localhost:${workspacePort}`);
    console.info(`App dev server:    ${appOrigin}`);
    console.info(`Save API:          /__tweaks__/ (internal port ${savePort})\n`);
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      process.once(signal, () => { void shutdown(); });
    }
    child.once("exit", (code) => {
      if (!closing) {
        console.error("The Anime.js save server stopped.");
        process.exitCode = code || 1;
        void shutdown();
      }
    });
  } catch (error) {
    await shutdown();
    throw error;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
