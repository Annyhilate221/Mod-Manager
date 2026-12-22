'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const e = require('../lib/extras');

const digest = value => createHash('sha256').update(value).digest('hex');
const HELPER = 'scripts/V3JointHelper.asi';
const MODS = 'ue4ss/Mods/mods.txt';
const ID = 'JJK_Six_Character_Pack_v262';
const put = async (root, rel, value) => { const file = path.join(root, rel); await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, value); };
const read = (root, rel) => fs.readFile(path.join(root, rel), 'utf8');

async function fixture(t) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'jjk-extras-r4-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const gameDir = path.join(root, 'game'), packDir = path.join(root, 'pack'), localAppData = path.join(root, 'local');
    const win = path.join(gameDir, 'Binaries/Win64'), payload = path.join(packDir, 'Extras/Win64');
    const files = { [HELPER]: 'new helper', 'ue4ss/Mods/Alpha/enabled.txt': '', 'ue4ss/Mods/Alpha/Scripts/main.lua': 'new script',
        'ue4ss/Mods/shared/enabled.txt': '', 'dwmapi.dll': 'new loader' };
    const man = { pack: ID, version: '5.3.43-playtest.511', mods: ['Alpha', 'shared'], files: Object.fromEntries(Object.entries(files).map(([name, body]) => [name, digest(body)])) };
    await put(win, 'Jujutsu Kaisen CC.exe', 'fake'); await put(win, 'dsound.dll', 'required');
    await put(win, HELPER, 'old helper'); await put(win, MODS, 'Alpha : 0\r\nAnother : 1\r\n');
    await put(win, 'ue4ss/Mods/DataTablePatcher/Scripts/main.lua', 'unrelated private file');
    await put(localAppData, 'Jujutsu Kaisen CC/Saved/SaveGames/save.bin', 'save');
    await put(localAppData, 'JJKCC_EmotePresets/presets.json', 'my presets');
    for (const [name, body] of Object.entries(files)) await put(payload, name, body);
    await put(packDir, 'Extras/extras-manifest.json', JSON.stringify(man));
    await put(packDir, 'example_P.pak', 'package-original'); await put(gameDir, 'Content/Paks/~mods/example_P.pak', 'package-original');
    const args = { gameDir, packDir, localAppData, assertGameClosed: async () => true };
    return { root, gameDir, packDir, localAppData, win, payload, files, man, args };
}

test('install, verify runtime + game packages, preserve and restore prior files', async t => {
    const f = await fixture(t);
    assert.equal((await e.inspectExtras(f.args)).supported, true);
    assert.equal((await e.validateExtras(f.args)).fileCount, 5);
    const installed = await e.installExtras(f.args);
    assert.equal(installed.ok, true);
    assert.equal(await read(f.win, HELPER), 'new helper');
    assert.equal(await read(f.win, 'ue4ss/Mods/DataTablePatcher/Scripts/main.lua'), 'unrelated private file');
    assert.equal(await read(installed.recordDir, 'save/SaveGames/save.bin'), 'save');
    assert.equal(await read(installed.recordDir, 'save/JJKCC_EmotePresets/presets.json'), 'my presets');
    assert.equal((await e.checkExtras(f.args)).status, 'needs-launch');
    await put(f.win, 'scripts/V3JointHelper.log', `[PackId] id=test asi=10:${f.man.files[HELPER].slice(0, 16)}\nMahito soul damage: 5/4/3 landed hits per target at CE levels 1/2/3\nUE4SS construction callbacks: stale-reference guard ready\n`);
    await put(f.win, 'ue4ss/UE4SS.log', '[V3MahitoKO] Buff icon texture bound\n[V3CombatStepHub] loaded 15/15\n');
    assert.equal((await e.checkExtras(f.args)).status, 'ready');
    await put(f.gameDir, 'Content/Paks/~mods/example_P.pak', 'package-modified');
    assert.deepEqual((await e.checkExtras(f.args)).packages, ['example_P.pak']);
    await put(f.win, MODS, 'Alpha : 1\r\nAnother : 0\r\nAddedLater : 1\r\n');
    await put(f.win, 'ue4ss/Mods/Alpha/Scripts/main.lua', 'user edited script');
    // A later uninstall works after the library folder has disappeared.
    await fs.rename(f.packDir, `${f.packDir}-gone`);
    assert.equal((await e.listInstalledExtras(f.args)).length, 1);
    assert.equal((await e.uninstallExtras(f.args)).ok, true);
    assert.equal(await read(f.win, HELPER), 'old helper');
    assert.equal(await read(f.win, 'ue4ss/Mods/Alpha/Scripts/main.lua'), 'user edited script');
    assert.match(await read(f.win, MODS), /Alpha : 0\r\nAnother : 0\r\nAddedLater : 1/);
    assert.equal(await read(f.localAppData, 'Jujutsu Kaisen CC/Saved/SaveGames/save.bin'), 'save');
    assert.equal((await e.listInstalledExtras(f.args)).length, 0);
});

test('refuse game-running, bad hashes and hostile paths before mutations', async t => {
    const f = await fixture(t);
    await assert.rejects(e.installExtras({ ...f.args, assertGameClosed: async () => false }), /Close the game/);
    await put(f.payload, HELPER, 'corrupt');
    await assert.rejects(e.installExtras(f.args), /damaged pack file/);
    assert.equal(await read(f.win, HELPER), 'old helper');
    assert.equal((await e.listInstalledExtras(f.args)).length, 0);
    await put(f.payload, HELPER, 'new helper');
    const unsafe = { ...f.man, files: { ...f.man.files, 'scripts/../../outside.dll': digest('unsafe') } };
    await put(f.packDir, 'Extras/extras-manifest.json', JSON.stringify(unsafe));
    await assert.rejects(e.validateExtras(f.args), /Unsafe Extras path/);
    await put(f.packDir, 'Extras/extras-manifest.json', JSON.stringify(f.man));
    const outside = path.join(f.root, 'outside'); await fs.mkdir(outside);
    await fs.rename(path.join(f.win, 'scripts'), path.join(f.win, 'scripts-old'));
    await fs.symlink(outside, path.join(f.win, 'scripts'), 'junction');
    await assert.rejects(e.validateExtras(f.args), /Unsafe Extras location/);
});

test('repair layers preserve originals and recognize legacy uninstall records', async t => {
    const f = await fixture(t);
    await e.installExtras(f.args);
    await put(f.win, HELPER, 'damaged or manually changed');
    await e.installExtras(f.args);
    assert.equal((await e.listInstalledExtras(f.args)).length, 2);
    await e.uninstallExtras(f.args);
    // The user's intermediate changed file is preserved, while the original
    // before the very first install remains available in the oldest backup.
    assert.equal(await read(f.win, HELPER), 'damaged or manually changed');
    const dirs = await fs.readdir(path.join(f.gameDir, 'SixPack_Backups'));
    const earliest = dirs.filter(name => name.startsWith('undone_')).sort()[0];
    assert.equal(await read(path.join(f.gameDir, 'SixPack_Backups', earliest), `files/${HELPER}`), 'old helper');
    const legacy = path.join(f.gameDir, 'SixPack_Backups/install_20260101_000000');
    await put(legacy, `files/${HELPER}`, 'legacy original');
    await put(f.win, HELPER, 'legacy installed');
    await put(legacy, 'install-record.json', '\uFEFF' + JSON.stringify({ pack: ID, version: 'old', game: f.gameDir, files: [{ rel: HELPER, sha: digest('legacy installed'), backup: true }], modsTxtBackup: false }));
    await fs.rename(f.packDir, `${f.packDir}-gone`);
    assert.equal((await e.listInstalledExtras(f.args))[0].packDir, null);
    await e.uninstallExtras({ gameDir: f.gameDir, assertGameClosed: async () => true });
    assert.equal(await read(f.win, HELPER), 'legacy original');
});
