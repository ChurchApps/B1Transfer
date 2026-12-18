// Run from B1Transfer. All three listeners are loopback-only and use new, disposable demo data.
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { createServer } from "vite";

const api = resolve(process.env.B1_API_DIR || "../Api-dev-sqlite");
const admin = resolve(process.env.B1_ADMIN_DIR || "../B1Admin-selfhost");
const host = "127.0.0.1";
const base = "http://" + host + ":19887";
const fixture = spawn(process.execPath, ["--import", "tsx", "tools/selfhost/dev.mjs", "--fixture", "19887"], {
  cwd: api, stdio: ["ignore", "pipe", "inherit"]
});
const servers = [];
let preview;
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  await Promise.allSettled(servers.map(s => s.close()));
  preview?.kill();
  fixture.kill();
}
process.on("SIGINT", close);
process.on("SIGTERM", close);
fixture.once("exit", code => {
  if (!closing) {
    process.exitCode = code || 1;
    void close();
  }
});
try {
  await new Promise((ready, fail) => {
    fixture.once("error", fail);
    fixture.once("exit", () => fail(new Error("The disposable API stopped.")));
    fixture.stdout.on("data", chunk => {
      if (chunk.toString().includes("Local SQLite fixture ready 19887")) ready();
    });
  });
  const local = { host, strictPort: true, open: false };
  process.env.VITE_API_BASE_URL = base;
  process.env.VITE_B1_ROOT = "http://127.0.0.1:19108";
  process.env.VITE_REHEARSAL = "1";
  const transfer = await createServer({ server: { ...local, port: 19107 } });
  servers.push(transfer);
  await transfer.listen();
  // Admin derives service URLs from its own origin in selfhost mode.
  preview = spawn(process.execPath, ["--input-type=module", "-e", `
    import { createServer } from "vite";
    const server = await createServer({ server: { host: "127.0.0.1", strictPort: true, open: false, port: 19108, proxy: {
      "/api": { target: "${base}", changeOrigin: true, rewrite: path => path.slice(4) },
      "/files": "${base}"
    } } });
    await server.listen();
    process.send("ready");
  `], { cwd: admin, stdio: ["ignore", "inherit", "inherit", "ipc"], env: { ...process.env, REACT_APP_STAGE: "selfhost", VITE_BASE_PATH: "/" } });
  await new Promise((ready, fail) => {
    preview.once("message", ready);
    preview.once("error", fail);
    preview.once("exit", () => { fail(new Error("B1Admin stopped.")); void close(); });
  });
  console.log("Disposable SQLite demo ready. Use synthetic data only. Close with Ctrl+C.");
  console.log("Transfer http://127.0.0.1:19107/login    Admin http://127.0.0.1:19108/login");
} catch (error) {
  await close();
  throw error;
}
