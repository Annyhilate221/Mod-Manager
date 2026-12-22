"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const AdmZip = require("adm-zip");
const { installModFromZip } = require("../lib/installModFromZip");

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "jjk-import-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const modsFolder = path.join(root, "Mods");
  await fs.mkdir(modsFolder);
  const makeZip = async (name, version, body, { rooted = false, corrupt = false } = {}) => {
    const zip = new AdmZip();
    const prefix = rooted ? "" : "MyMod/";
    zip.addFile(`${prefix}manifest.json`, Buffer.from(JSON.stringify({ title: "My Mod", version })));
    zip.addFile(`${prefix}assets/data.bin`, Buffer.from(body));
    let bytes = zip.toBuffer();
    if (corrupt) {
      // Change the stored CRC of data.bin in the central directory.
      const at = bytes.lastIndexOf(Buffer.from("assets/data.bin"));
      const header = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 1, 2]), at);
      bytes[header + 16] ^= 0xff;
    }
    const file = path.join(root, name);
    await fs.writeFile(file, bytes);
    return file;
  };
  const read = (rel) => fs.readFile(path.join(modsFolder, rel), "utf8");
  return { modsFolder, makeZip, read };
}

test("imports a mod, reports progress and replaces an older version", async (t) => {
  const { modsFolder, makeZip, read } = await fixture(t);
  const seen = [];
  const first = await installModFromZip(await makeZip("a.zip", "1.0.0", "one"), modsFolder, { notify: (p) => seen.push(p) });
  assert.equal(first.action, "installed");
  assert.ok(seen.some((p) => p.total > 0) && seen.at(-1).locked);
  const second = await installModFromZip(await makeZip("b.zip", "1.1.0", "two"), modsFolder);
  assert.equal(second.action, "updated");
  assert.equal(await read("MyMod/assets/data.bin"), "two");
  assert.deepEqual(await fs.readdir(modsFolder), ["MyMod"]);
});

test("imports a zip whose manifest is at the root", async (t) => {
  const { modsFolder, makeZip } = await fixture(t);
  const result = await installModFromZip(await makeZip("Rooted.zip", "1.0.0", "one", { rooted: true }), modsFolder);
  assert.equal(await fs.readFile(path.join(result.modFolderPath, "assets/data.bin"), "utf8"), "one");
});

test("a cancelled or damaged import keeps the installed mod and leaves no staging folder", async (t) => {
  const { modsFolder, makeZip, read } = await fixture(t);
  await installModFromZip(await makeZip("a.zip", "1.0.0", "one"), modsFolder);
  const cancel = new AbortController();
  cancel.abort();
  await assert.rejects(installModFromZip(await makeZip("b.zip", "1.1.0", "two"), modsFolder, { signal: cancel.signal }));
  await assert.rejects(installModFromZip(await makeZip("c.zip", "1.2.0", "three", { corrupt: true }), modsFolder), /verification failed/);
  assert.equal(await read("MyMod/assets/data.bin"), "one");
  assert.deepEqual(await fs.readdir(modsFolder), ["MyMod"]);
});
