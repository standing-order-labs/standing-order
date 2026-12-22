#!/usr/bin/env node
// Starts the production build of the site and runs axe-core against it,
// failing CI if any accessibility violations are found.
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const PORT = process.env.A11Y_PORT ?? "4173";
const URL = `http://localhost:${PORT}/`;

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: "inherit", ...opts });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited with ${code}`))));
    child.on("error", reject);
  });
}

async function waitForServer(url, attempts = 30) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // not ready yet
    }
    await delay(1000);
  }
  throw new Error(`Server at ${url} did not become ready in time`);
}

async function main() {
  const server = spawn("npx", ["next", "start", "-p", PORT], {
    stdio: "inherit",
    env: { ...process.env },
  });

  let exitCode = 0;
  try {
    await waitForServer(URL);
    // CI installs with --ignore-scripts, so the chromedriver package never
    // downloads its binary. GitHub runners ship one and set CHROMEWEBDRIVER.
    const driverDir = process.env.CHROMEWEBDRIVER;
    const driverArgs = driverDir ? ["--chromedriver-path", `${driverDir}/chromedriver`] : [];
    await run("npx", ["@axe-core/cli", URL, "--exit", ...driverArgs]);
  } catch (err) {
    console.error(err.message);
    exitCode = 1;
  } finally {
    server.kill("SIGTERM");
  }
  process.exit(exitCode);
}

main();
