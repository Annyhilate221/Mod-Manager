const path = require("node:path");
const fs = require("node:fs/promises");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { inspectExtras, installExtras, uninstallExtras, checkExtras, listInstalledExtras } = require("./extras");

const run = promisify(execFile);

function gameDirectory(gameExePath) {
  if (!gameExePath) throw new Error("No game executable configured.");
  return path.resolve(path.dirname(gameExePath), "../..");
}

async function assertGameClosed(gameExePath) {
  if (process.platform !== "win32") throw new Error("Game installation is supported on Windows only.");
  const image = path.basename(gameExePath);
  let result;
  try { result = await run("tasklist.exe", ["/FI", `IMAGENAME eq ${image}`, "/FO", "CSV", "/NH"], { windowsHide: true }); }
  catch { throw new Error("Could not check whether the game is running. Close it and retry."); }
  const lower = image.toLowerCase();
  if (result.stdout.split(/\r?\n/).some(line => line.toLowerCase().startsWith(`"${lower}",`))) {
    throw new Error("Close Jujutsu Kaisen Cursed Clash before installing or removing Extras.");
  }
}

async function hasManifest(packDir) {
  try { return (await fs.stat(path.join(packDir, "Extras", "extras-manifest.json"))).isFile(); }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
}

async function planExtras({ gameExePath, modsFolder, enabledIds }) {
  const gameDir = gameDirectory(gameExePath);
  const enabledPacks = [];
  for (const id of enabledIds) {
    const packDir = path.join(modsFolder, id);
    if (!(await hasManifest(packDir))) continue;
    const info = await inspectExtras({ gameDir, packDir });
    if (info.supported) enabledPacks.push({ ...info, packDir });
  }
  if (enabledPacks.length > 1) throw new Error("More than one enabled Shibuya pack contains Extras that use the same game files. Disable the older pack and try again.");
  const records = await listInstalledExtras({ gameDir });
  return { gameDir, gameExePath, wanted: enabledPacks[0] || null, records };
}

function hasExtrasWork(plan) { return Boolean(plan.wanted || plan.records.length); }

function assertOk(result) {
  if (!result || result.ok === false) throw new Error(result?.message || "Extras operation failed.");
  return result;
}

async function applyExtrasPlan(plan, options = {}) {
  const guard = options.assertGameClosed || (() => assertGameClosed(plan.gameExePath));
  if (!hasExtrasWork(plan)) return null;
  await guard();
  const onProgress = options.onProgress;
  const common = { gameDir: plan.gameDir, assertGameClosed: guard, onProgress };
  const same = plan.wanted && plan.records.length === 1 && plan.records[0].packId === plan.wanted.packId && plan.records[0].version === plan.wanted.version;
  // Uninstall relies on the recorded files and backups rather than a still
  // existing library folder. This also handles a removed or upgraded pack.
  if (plan.records.length && !same) assertOk(await uninstallExtras(common));
  if (!plan.wanted) return { ok: true, status: "uninstalled", message: "Extras removed and original files restored." };
  const packDir = plan.wanted.packDir;
  if (same) {
    const check = await checkExtras({ gameDir: plan.gameDir, packDir });
    if (check.status === "ready" || check.status === "needs-launch") return { ok: true, status: "installed", message: "Extras are already installed and verified." };
    // Core repairs existing ownership without replacing its original backup.
  }
  return assertOk(await installExtras({ ...common, packDir }));
}

module.exports = { gameDirectory, assertGameClosed, planExtras, hasExtrasWork, applyExtrasPlan, checkExtras, inspectExtras };
