import { execSync, spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

const STEPS = [
  ["test", "npm test"],
  ["coverage", "npm run coverage"],
  ["bench", "npm run bench"],
  ["perf", "npm run perf"],
  ["e2e", "npm run e2e -- --trace off"],
];
const PORTS = [8545, 5173];

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const evidence = path.join(root, "docs", "m5", "evidence");
const git = (args) => execSync(`git ${args}`, { cwd: root, encoding: "utf8" }).trim();

function clean(text) {
  let out = stripVTControlCharacters(text).replaceAll("\r\n", "\n");
  for (const [dir, label] of [[root, "."], [os.homedir(), "~"]]) {
    for (const form of [dir, dir.replaceAll("\\", "/"), dir.replaceAll("\\", "\\\\")]) {
      out = out.replace(new RegExp(form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), () => label);
    }
  }
  return out;
}

const save = (name, text) => writeFileSync(path.join(evidence, `${name}.txt`), clean(text));

function portInUse(port, host) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    const done = (used) => {
      socket.destroy();
      resolve(used);
    };
    socket.setTimeout(1000, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

function environment() {
  const changed = git("status --porcelain") !== "";
  return [
    `Commit: ${git("rev-parse HEAD")}`,
    changed
      ? "Working tree: uncommitted changes on top of this commit were tested"
      : "Working tree: clean",
    `Date: ${new Date().toISOString()}`,
    `OS: ${os.version()} (${os.release()}, ${os.arch()})`,
    `CPU: ${os.cpus()[0].model.trim()} (${os.cpus().length} logical cores)`,
    `Node: ${process.version}`,
    "",
  ].join("\n");
}

function run(command) {
  return new Promise((resolve) => {
    // A shell is needed on Windows, where npm is a .cmd file.
    const child = spawn(command, { cwd: root, shell: true, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    for (const [stream, target] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
      stream.setEncoding("utf8");
      stream.on("data", (text) => {
        output += text;
        target.write(text);
      });
    }
    child.on("error", (e) => resolve({ code: 1, output: output + e.message }));
    child.on("close", (code) => resolve({ code: code ?? 1, output }));
  });
}

const env = environment(); // before the evidence files change the working tree
mkdirSync(evidence, { recursive: true });
// A stopped run must not leave a mix of two runs.
for (const [name] of STEPS) rmSync(path.join(evidence, `${name}.txt`), { force: true });
save("environment", env);

for (const port of PORTS) {
  if ((await portInUse(port, "127.0.0.1")) || (await portInUse(port, "::1"))) {
    console.warn(`Warning: port ${port} is in use. The browser tests need it; stop the other program first.`);
  }
}

for (const [name, command] of STEPS) {
  console.log(`\n=== ${name}: ${command}`);
  const start = Date.now();
  const { code, output } = await run(command);
  save(name, output);
  if (code !== 0) {
    console.error(`\n${name} failed with exit code ${code}. Output: docs/m5/evidence/${name}.txt`);
    process.exit(1);
  }
  console.log(`=== ${name} passed in ${((Date.now() - start) / 1000).toFixed(1)} s`);
}
console.log("\nAll checks passed. Output: docs/m5/evidence/");
