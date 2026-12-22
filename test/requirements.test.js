"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const AdmZip = require("adm-zip");
const { installRequirement, loadRequirementDefs } = require("../lib/requirements");

for (const kind of ["zip", "folder"]) {
  test(`installs the bundled signature bypass from a ${kind}`, async (t) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "jjk-req-"));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const app = path.join(root, "app");
    const game = path.join(root, "game");
    await fs.mkdir(path.join(app, "install"), { recursive: true });
    await fs.mkdir(game);
    const req = loadRequirementDefs().find((r) => r.checkPaths.includes("dsound.dll"));
    const source = path.join(__dirname, "..", req.zipPath);
    const target = path.join(app, req.zipPath);
    if (kind === "zip") await fs.copyFile(source, target);
    else new AdmZip(source).extractAllTo(target.replace(/\.zip$/, ""));
    await installRequirement(req, path.join(game, "game.exe"), app);
    for (const file of req.checkPaths) assert.ok((await fs.stat(path.join(game, file))).size > 0, file);
  });
}
