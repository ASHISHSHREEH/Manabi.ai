// Starts the FastAPI backend (03-backend) and the Next.js frontend (02-web-app)
// together in one terminal, with prefixed output and a shared shutdown. Auth and the
// practice/question index have no offline fallback, so the backend MUST be up or the
// app looks "locked" (empty question index) and sign-in fails. This keeps them in
// lockstep: Ctrl+C (or either process dying) tears both whole process trees down.
import http from "node:http";
import path from "node:path";
import { spawn, execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(__dirname, "..");
const backendDir = path.resolve(appDir, "..", "03-backend");
const isWin = process.platform === "win32";

const pythonBin = process.env.PYTHON || (isWin ? "python" : "python3");
const webPort = Number(process.env.PORT || 3000);
const apiPort = Number(process.env.API_PORT || 8000);

let shuttingDown = false;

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

// Kill the whole process tree. On Windows, next dev and uvicorn spawn children that a
// plain SIGTERM/kill leaves orphaned (and still holding ports 3000/8000), so use taskkill.
function killTree(proc) {
  if (!proc || proc.killed || proc.exitCode !== null) return;
  if (isWin) {
    try {
      execSync(`taskkill /pid ${proc.pid} /T /F`, { stdio: "ignore" });
    } catch {
      /* already gone */
    }
  } else {
    try {
      proc.kill("SIGTERM");
    } catch {
      /* already gone */
    }
  }
}

// No --reload: watchfiles may be absent (uvicorn then forks a StatReload child that
// orphans on Windows). A clean single process is reliable; the frontend still hot-reloads
// and the backend restarts in ~3s if you need it.
const api = spawn(
  pythonBin,
  ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", String(apiPort)],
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

// Poll the backend and announce when sign-in / practice will actually work, so a slow
// first boot (it re-seeds Neon on startup) isn't mistaken for "locked".
function announceWhenReady() {
  const startedAt = Date.now();
  const check = () => {
    if (shuttingDown) return;
    const req = http.get(
      { host: "127.0.0.1", port: apiPort, path: "/health", timeout: 2000 },
      (res) => {
        res.resume();
        if (res.statusCode === 200) {
          console.log(
            `\n\x1b[32m✓ Backend READY\x1b[0m — sign-in and practice are live at http://localhost:${webPort}\n`
          );
        } else {
          setTimeout(check, 700);
        }
      }
    );
    req.on("error", () => {
      if (Date.now() - startedAt > 30000) {
        console.error(
          `\x1b[36m[api]\x1b[0m not responding on :${apiPort} after 30s — check the [api] logs above.`
        );
        return;
      }
      setTimeout(check, 700);
    });
    req.on("timeout", () => req.destroy());
  };
  check();
}
announceWhenReady();

function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  killTree(api);
  killTree(web);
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
