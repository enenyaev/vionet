import { spawn } from "node:child_process";
import { applyRuntimeEnv } from "./env.mjs";

applyRuntimeEnv();

const [, , command, ...args] = process.argv;

function run(bin, binArgs) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, binArgs, {
      stdio: "inherit",
      env: process.env,
      shell: process.platform === "win32",
    });
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${bin} ${binArgs.join(" ")} exited with ${code}`));
    });
  });
}

async function ensureDatabase() {
  await run("npx", ["prisma", "generate"]);
  await run("npx", ["prisma", "db", "push", "--skip-generate"]);
  await run("npx", ["tsx", "prisma/seed.ts"]);
}

async function main() {
  if (command === "build") {
    await run("npx", ["prisma", "generate"]);
    await run("npx", ["next", "build"]);
    return;
  }

  if (command === "start") {
    await ensureDatabase();
    const port = process.env.PORT || "3000";
    await run("npx", ["next", "start", "-H", "0.0.0.0", "-p", port]);
    return;
  }

  if (command === "setup") {
    await ensureDatabase();
    return;
  }

  throw new Error(`Unknown command: ${command || "(empty)"}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
