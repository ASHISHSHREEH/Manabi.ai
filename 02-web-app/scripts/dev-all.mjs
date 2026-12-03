// Starts the FastAPI backend (03-backend) and the Next.js frontend (02-web-app)
// together in one terminal, with prefixed output and a shared shutdown. Auth has no
// offline fallback, so the backend must be up for login/signup to work — this keeps
// the two in lockstep. Ctrl+C (or either process dying) tears both down.
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(__dirname, "..");
const backendDir = path.resolve(appDir, "..", "03-backend");

const pythonBin = process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");
const webPort = Number(process.env.PORT || 3000);
const apiPort = Number(process.env.API_PORT || 8000);

// Prefix every output line so interleaved api/web logs stay readable.
function pipe(proc, label, color) {
  const prefix = `\x1b[${color}m[${label}]\x1b[0m `;
  const forward = (stream, out) => {
    let buffer = "";
    stream.on("data", (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) out.write(prefix + line + "\n");
    });
    stream.on("end", () => {
      if (buffer) out.write(prefix + buffer + "\n");
    });
  };
  forward(proc.stdout, process.stdout);
  forward(proc.stderr, process.stderr);
}

const api = spawn(
  pythonBin,
  ["-m", "uvicorn", "app.main:app", "--reload", "--host", "127.0.0.1", "--port", String(apiPort)],
  { cwd: backendDir, stdio: ["ignore", "pipe", "pipe"], env: process.env }
);

const nextBin = path.join(appDir, "node_modules", "next", "dist", "bin", "next");
const web = spawn(
  process.execPath,
  [nextBin, "dev", "-p", String(webPort)],
  { cwd: appDir, stdio: ["ignore", "pipe", "pipe"], env: process.env }
);

pipe(api, "api", "36"); // cyan
pipe(web, "web", "35"); // magenta

console.log(`Backend  -> http://127.0.0.1:${apiPort}  (${backendDir})`);
console.log(`Frontend -> http://localhost:${webPort}`);
console.log("Press Ctrl+C to stop both.\n");

let shuttingDown = false;
function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const proc of [api, web]) {
    if (!proc.killed) proc.kill();
  }
  process.exit(code ?? 0);
}

api.on("error", (err) => {
  console.error(`\x1b[36m[api]\x1b[0m failed to start: ${err.message}`);
  console.error(`      Is Python on PATH? Try: ${pythonBin} -m uvicorn --version`);
  shutdown(1);
});
web.on("error", (err) => {
  console.error(`\x1b[35m[web]\x1b[0m failed to start: ${err.message}`);
  shutdown(1);
});

// If either half dies, take the other down so you never get a half-running stack.
api.on("exit", (code) => {
  if (!shuttingDown) {
    console.error(`\x1b[36m[api]\x1b[0m exited (code ${code ?? 1}); stopping frontend.`);
    shutdown(code ?? 1);
  }
});
web.on("exit", (code) => {
  if (!shuttingDown) {
    console.error(`\x1b[35m[web]\x1b[0m exited (code ${code ?? 1}); stopping backend.`);
    shutdown(code ?? 1);
  }
});

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
