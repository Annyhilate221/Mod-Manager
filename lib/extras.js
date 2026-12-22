'use strict';

const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const { createHash, randomUUID } = require('node:crypto');
const path = require('node:path');
const readline = require('node:readline');

const PACK = 'JJK_Six_Character_Pack_v262';
const MODS_TXT = 'ue4ss/Mods/mods.txt';
const HELPER = 'scripts/V3JointHelper.asi';
const SHA = /^[a-f0-9]{64}$/i;
const MOD_NAME = /^[a-z0-9_][a-z0-9_.-]*$/i;
const DEVICE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

async function stat(file) {
    try { return await fs.lstat(file); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

function segments(rel) {
    if (typeof rel !== 'string' || !rel || /[\\:\0]/.test(rel)) throw new Error(`Unsafe Extras path: ${rel}`);
    const parts = rel.split('/');
    if (parts.some(part => !part || part === '.' || part === '..' || /[ .]$/.test(part) || DEVICE.test(part) || /[<>"|?*\x00-\x1f]/.test(part)))
        throw new Error(`Unsafe Extras path: ${rel}`);
    return parts;
}

function payloadPath(rel) {
    const parts = segments(rel);
    const top = parts[0].toLowerCase();
    if (!(parts.length === 1 && top === 'dwmapi.dll') && !(parts.length > 1 && ['scripts', 'ue4ss'].includes(top)))
        throw new Error(`Unsupported Extras destination: ${rel}`);
    return rel;
}

// Reject symlinks, junctions, and non-directory ancestors on every path we use.
async function safe(root, rel) {
    const parts = segments(rel);
    let file = root;
    for (let i = 0; i < parts.length; i++) {
        file = path.join(file, parts[i]);
        const info = await stat(file);
        if (!info) continue;
        if (info.isSymbolicLink() || (i < parts.length - 1 && !info.isDirectory()))
            throw new Error(`Unsafe Extras location: ${file}`);
    }
    return file;
}

async function regular(file) {
    const info = await stat(file);
    if (info && !info.isFile()) throw new Error(`Expected a regular file: ${file}`);
    return info;
}

async function sha(file) {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    return hash.digest('hex');
}

async function readJSON(file) {
    return JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
}

async function context(gameDir) {
    if (typeof gameDir !== 'string' || !path.isAbsolute(gameDir)) throw new Error('Locate the game in Mod Manager first.');
    const game = await fs.realpath(gameDir);
    const win64 = await safe(game, 'Binaries/Win64');
    if (!(await regular(await safe(win64, 'Jujutsu Kaisen CC.exe')))) throw new Error('Configured location does not contain the game executable.');
    const store = await safe(game, 'SixPack_Backups');
    return { game, win64, store };
}

async function manifest(packDir) {
    if (typeof packDir !== 'string' || !path.isAbsolute(packDir)) throw new Error('Invalid mod folder.');
    const root = await fs.realpath(packDir);
    const file = await safe(root, 'Extras/extras-manifest.json');
    if (!(await regular(file))) return null;
    const man = await readJSON(file);
    if (man?.pack !== PACK) return null;
    if (typeof man.version !== 'string' || !man.version || !Array.isArray(man.mods) || !man.files || typeof man.files !== 'object' || Array.isArray(man.files))
        throw new Error('Invalid Shibuya Extras manifest. Re-import the ZIP.');
    const names = new Set();
    for (const [rel, digest] of Object.entries(man.files)) {
        payloadPath(rel);
        if (rel.toLowerCase() === MODS_TXT.toLowerCase() || !SHA.test(digest) || names.has(rel.toLowerCase()))
            throw new Error(`Invalid or duplicate Extras entry: ${rel}`);
        names.add(rel.toLowerCase());
    }
    const mods = new Set();
    for (const name of man.mods) {
        if (typeof name !== 'string' || !MOD_NAME.test(name) || DEVICE.test(name) || /[ .]$/.test(name) || mods.has(name.toLowerCase()))
            throw new Error(`Invalid or duplicate Extras mod: ${name}`);
        mods.add(name.toLowerCase());
        if (!names.has(`ue4ss/Mods/${name}/enabled.txt`.toLowerCase())) throw new Error(`Missing Extras marker: ${name}`);
    }
    if (!man.files[HELPER]) throw new Error('The Extras manifest is missing the joint helper.');
    return { root, man, payload: await safe(root, 'Extras/Win64') };
}

async function records(ctx) {
    const info = await stat(ctx.store);
    if (!info) return [];
    if (!info.isDirectory()) throw new Error('SixPack_Backups is not a directory.');
    const dirs = (await fs.readdir(ctx.store, { withFileTypes: true }))
        .filter(entry => entry.isDirectory() && /^install_[0-9]/.test(entry.name))
        .sort((a, b) => b.name.localeCompare(a.name));
    const result = [];
    for (const entry of dirs) {
        const dir = await safe(ctx.store, entry.name);
        const file = await safe(dir, 'install-record.json');
        if (!(await regular(file))) continue;
        const rec = await readJSON(file);
        if (rec.pack !== PACK) continue;
        if (typeof rec.version !== 'string' || !Array.isArray(rec.files)) throw new Error(`Invalid Extras rollback record: ${file}`);
        const seen = new Set();
        for (const item of rec.files) {
            payloadPath(item.rel);
            if (!SHA.test(item.sha) || typeof item.backup !== 'boolean' || seen.has(item.rel.toLowerCase()))
                throw new Error(`Invalid Extras rollback entry: ${item.rel}`);
            seen.add(item.rel.toLowerCase());
        }
        if (rec.game && path.resolve(rec.game).toLowerCase() !== ctx.game.toLowerCase()) throw new Error('Extras rollback belongs to a different game folder.');
        result.push({ dir, rec });
    }
    return result;
}

async function listInstalledExtras({ gameDir }) {
    const ctx = await context(gameDir);
    return (await records(ctx)).map(({ dir, rec }) => ({
        packId: rec.pack, version: rec.version, packDir: rec.packDir || null,
        recordDir: dir, state: rec.state || 'installed',
    }));
}

async function inspectExtras({ gameDir, packDir }) {
    const pack = await manifest(packDir);
    if (!pack) return { supported: false };
    const installed = gameDir ? await listInstalledExtras({ gameDir }) : [];
    return { supported: true, packId: PACK, version: pack.man.version, packDir: pack.root,
        fileCount: Object.keys(pack.man.files).length, installed: installed.some(r => r.version === pack.man.version && r.state === 'installed') };
}

function progress(options, phase, current, total, message) {
    options.onProgress?.({ phase, current, total, message });
}

function outcome(status, code, messages, details = {}) {
    return { ok: code === 0, status, code, message: messages.join('\n'), messages, ...details };
}

async function closed(options) {
    if (typeof options.assertGameClosed !== 'function') throw new Error('Game-running check is required before changing Extras.');
    const value = await options.assertGameClosed();
    if (value === false) throw new Error('Close the game completely before changing Extras.');
}

async function newRecordDir(store, prefix) {
    await fs.mkdir(store, { recursive: true });
    const date = new Date().toISOString().replace(/[-:]/g, '').replace('T', '_').replace(/\..+/, '');
    for (let i = 0; ; i++) {
        const dir = await safe(store, `${prefix}_${date}${i ? `_${String(i).padStart(3, '0')}` : ''}`);
        try { await fs.mkdir(dir); return dir; }
        catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
}

async function moveUnique(src, dst) {
    await fs.mkdir(path.dirname(dst), { recursive: true });
    let dest = dst;
    for (let n = 1; await stat(dest); n++) dest = `${dst}.${n}`;
    await fs.rename(src, dest);
    return dest;
}

async function writeRecord(dir, record) {
    const file = await safe(dir, 'install-record.json');
    const temp = await safe(dir, `record-${randomUUID()}.tmp`);
    try {
        await fs.writeFile(temp, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
        await fs.rename(temp, file);
    } finally { await fs.rm(temp, { force: true }); }
}

function splitLines(text) { return text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line, i, lines) => i !== lines.length - 1 || line !== ''); }
function modLine(line) { return /^\s*([^:]+?)\s*:\s*([01])\s*(?:;.*)?$/.exec(line); }
function forMod(line, name) { return /^\s*([^:]+?)\s*:/.exec(line)?.[1].toLowerCase() === name.toLowerCase(); }

function mergeMods(old, mods) {
    let lines = splitLines(old);
    for (const name of mods) {
        if (name.toLowerCase() === 'shared') continue;
        let found = false;
        lines = lines.map(line => {
            if (!forMod(line, name)) return line;
            found = true; return `${name} : 1`;
        });
        if (!found) lines.push(`${name} : 1`);
    }
    return lines.join('\r\n') + (lines.length ? '\r\n' : '');
}

function restoreMods(current, original, mods) {
    let lines = splitLines(current), before = splitLines(original);
    for (const name of mods) {
        if (name.toLowerCase() === 'shared') continue;
        const previous = before.filter(line => forMod(line, name));
        // User-disabled or otherwise edited entries are not overwritten.
        if (!lines.some(line => forMod(line, name)) || lines.some(line => forMod(line, name) && line !== `${name} : 1`)) continue;
        let inserted = false;
        lines = lines.flatMap(line => {
            if (!forMod(line, name)) return [line];
            if (inserted) return [];
            inserted = true; return previous;
        });
    }
    return lines.join('\r\n') + (lines.length ? '\r\n' : '');
}

async function backupSaves(dir, localAppData, messages) {
    if (!localAppData || !path.isAbsolute(localAppData)) return;
    async function copyTree(src, dst) {
        const info = await stat(src);
        if (!info || info.isSymbolicLink()) return;
        if (info.isDirectory()) {
            await fs.mkdir(dst, { recursive: true });
            for (const name of await fs.readdir(src)) await copyTree(path.join(src, name), path.join(dst, name));
        } else if (info.isFile()) await fs.copyFile(src, dst);
    }
    for (const [rel, target] of [['Jujutsu Kaisen CC/Saved/SaveGames', 'save/SaveGames'], ['JJKCC_EmotePresets', 'save/JJKCC_EmotePresets']]) {
        const src = await safe(localAppData, rel);
        if (await stat(src)) { await copyTree(src, await safe(dir, target)); messages.push(`Save backup: ${src}`); }
    }
}

async function restoreRecord(ctx, dir, rec, out, messages, fallbackMods = []) {
    for (const item of [...rec.files].reverse()) {
        if (item.rel.toLowerCase() === MODS_TXT.toLowerCase()) continue;
        const dst = await safe(ctx.win64, item.rel);
        const backup = await safe(dir, `files/${item.rel}`);
        let removed = null;
        if (await regular(dst)) {
            if (await sha(dst) !== item.sha.toLowerCase()) { messages.push(`Kept changed file: ${item.rel}`); continue; }
            removed = await moveUnique(dst, await safe(out, item.rel));
        }
        try {
            if (item.backup && await regular(backup) && !(await stat(dst))) {
                await fs.mkdir(path.dirname(dst), { recursive: true });
                await fs.rename(backup, dst);
            }
        } catch (error) {
            if (removed && !(await stat(dst))) await fs.rename(removed, dst);
            throw error;
        }
    }
    const mt = await safe(ctx.win64, MODS_TXT);
    const previous = await safe(dir, `files/${MODS_TXT}`);
    const created = rec.files.find(item => item.rel.toLowerCase() === MODS_TXT.toLowerCase());
    const inferred = rec.files.map(item => /^ue4ss\/Mods\/([^/]+)\//i.exec(item.rel)?.[1]).filter(Boolean);
    const mods = Array.isArray(rec.mods) ? rec.mods : [...new Set([...fallbackMods, ...inferred])];
    if (rec.modsTxtBackup && await regular(previous)) {
        const original = await fs.readFile(previous, 'utf8');
        if (!(await regular(mt))) { await fs.mkdir(path.dirname(mt), { recursive: true }); await fs.rename(previous, mt); }
        else {
            const current = await fs.readFile(mt, 'utf8');
            const unchanged = rec.modsTxtHash ? await sha(mt) === rec.modsTxtHash : splitLines(current).join('\n') === splitLines(mergeMods(original, mods)).join('\n');
            await moveUnique(mt, await safe(out, MODS_TXT));
            if (unchanged) await fs.rename(previous, mt);
            else { await fs.writeFile(mt, restoreMods(current, original, mods), { flag: 'wx' }); messages.push('Preserved changes to other UE4SS mod entries.'); }
        }
    } else if (created && await regular(mt)) {
        const current = await fs.readFile(mt, 'utf8');
        await moveUnique(mt, await safe(out, MODS_TXT));
        if (createHash('sha256').update(current).digest('hex') !== created.sha.toLowerCase()) {
            const kept = restoreMods(current, '', mods);
            if (kept) await fs.writeFile(mt, kept, { flag: 'wx' });
        }
    }
    await fs.rename(dir, await safe(ctx.store, `undone_${path.basename(dir)}`));
}

async function verifySources(ctx, pack, options) {
    const entries = Object.entries(pack.man.files);
    for (let i = 0; i < entries.length; i++) {
        const [rel, expected] = entries[i], src = await safe(pack.payload, rel);
        progress(options, 'verify-source', i + 1, entries.length, rel);
        if (!(await regular(src)) || await sha(src) !== expected.toLowerCase()) throw new Error(`Missing or damaged pack file: ${rel}. Re-import the ZIP.`);
        if (ctx) await safe(ctx.win64, rel);
    }
    if (ctx) await safe(ctx.win64, MODS_TXT);
    return entries;
}

async function validateExtras(options) {
    const pack = await manifest(options.packDir);
    if (!pack) return { supported: false };
    const ctx = options.gameDir ? await context(options.gameDir) : null;
    await verifySources(ctx, pack, options);
    return { supported: true, packId: PACK, version: pack.man.version, packDir: pack.root,
        fileCount: Object.keys(pack.man.files).length };
}

async function installExtras(options) {
    const ctx = await context(options.gameDir);
    const pack = await manifest(options.packDir);
    if (!pack) throw new Error('This mod does not declare supported Shibuya Extras.');
    await closed(options);
    const messages = [];
    // Full source verification before touching game files or existing records.
    const entries = await verifySources(ctx, pack, options);
    await closed(options);
    const existing = await records(ctx);
    // R4 repairs create an additional rollback layer; older originals remain intact.
    if (existing.some(({ rec }) => rec.version !== pack.man.version)) throw new Error('Uninstall the previous Shibuya Extras before installing a different version.');
    if (!(await regular(await safe(ctx.win64, 'dsound.dll')))) messages.push('UTOC Signature Bypass is missing (dsound.dll). Use Fix in Mod Manager.');
    const dir = await newRecordDir(ctx.store, 'install');
    const rec = { pack: PACK, version: pack.man.version, when: new Date().toISOString(), game: ctx.game,
        packDir: pack.root, mods: pack.man.mods, files: [], modsTxtBackup: false, state: 'installing' };
    await writeRecord(dir, rec);
    let copied = 0, same = 0, backed = 0;
    try {
        await backupSaves(dir, options.localAppData || process.env.LOCALAPPDATA, messages);
        for (let i = 0; i < entries.length; i++) {
            const [rel, expected] = entries[i], src = await safe(pack.payload, rel), dst = await safe(ctx.win64, rel);
            progress(options, 'install', i + 1, entries.length, rel);
            const old = await regular(dst);
            if (old && await sha(dst) === expected.toLowerCase()) { same++; continue; }
            await fs.mkdir(path.dirname(dst), { recursive: true });
            const temp = `${dst}.extras-${randomUUID()}.tmp`;
            try {
                await fs.copyFile(src, temp, fs.constants.COPYFILE_EXCL);
                if (await sha(temp) !== expected.toLowerCase()) throw new Error(`Copy failed verification: ${rel}`);
                rec.files.push({ rel, sha: expected.toLowerCase(), backup: !!old });
                await writeRecord(dir, rec);
                if (old) { const backup = await safe(dir, `files/${rel}`); await fs.mkdir(path.dirname(backup), { recursive: true }); await fs.rename(dst, backup); backed++; }
                await fs.rename(temp, dst); copied++;
            } finally { await fs.rm(temp, { force: true }); }
        }
        const mt = await safe(ctx.win64, MODS_TXT), had = await regular(mt);
        const old = had ? await fs.readFile(mt, 'utf8') : '';
        const next = mergeMods(old, pack.man.mods);
        if (!had || splitLines(old).join('\n') !== splitLines(next).join('\n')) {
            rec.modsTxtHash = createHash('sha256').update(next).digest('hex');
            if (had) {
                const backup = await safe(dir, `files/${MODS_TXT}`);
                await fs.mkdir(path.dirname(backup), { recursive: true }); await fs.copyFile(mt, backup, fs.constants.COPYFILE_EXCL); rec.modsTxtBackup = true;
            } else rec.files.push({ rel: MODS_TXT, sha: rec.modsTxtHash, backup: false });
            await writeRecord(dir, rec);
            await fs.mkdir(path.dirname(mt), { recursive: true }); await fs.writeFile(mt, next);
        }
        for (let i = 0; i < entries.length; i++) {
            const [rel, expected] = entries[i], dst = await safe(ctx.win64, rel);
            progress(options, 'verify-install', i + 1, entries.length, rel);
            if (!(await regular(dst)) || await sha(dst) !== expected.toLowerCase()) throw new Error(`Installed file failed verification: ${rel}`);
        }
        rec.state = 'installed'; await writeRecord(dir, rec);
    } catch (error) {
        try { await closed(options); await restoreRecord(ctx, dir, rec, await newRecordDir(ctx.store, 'removed'), messages); }
        catch (rollbackError) { throw new Error(`${error.message}\nRollback incomplete: ${rollbackError.message}\nUndo record: ${dir}`); }
        throw new Error(`${error.message}\nExtras changes rolled back. Backup: ${dir}`);
    }
    messages.push(`Installed and verified: ${copied} copied, ${same} already identical, ${backed} originals backed up.`, `Backup + undo record: ${dir}`);
    return outcome('installed', 0, messages, { copied, same, backed, recordDir: dir, version: pack.man.version });
}

async function uninstallExtras(options) {
    const ctx = await context(options.gameDir);
    await closed(options);
    const active = await records(ctx), messages = [];
    if (!active.length) return outcome('uninstalled', 0, ['No tracked Shibuya Extras to remove.']);
    const out = await newRecordDir(ctx.store, 'removed');
    // The rollback stays usable even after the imported pack is removed.
    let fallbackMods = [];
    if (options.packDir && await stat(options.packDir)) fallbackMods = (await manifest(options.packDir))?.man.mods || [];
    for (let i = 0; i < active.length; i++) {
        const { dir, rec } = active[i];
        progress(options, 'uninstall', i + 1, active.length, `Undoing ${rec.version}`);
        await restoreRecord(ctx, dir, rec, out, messages, fallbackMods);
    }
    messages.push(`Extras removed. Earlier files restored where possible. Removed files retained at ${out}.`, 'Your save files were not changed.');
    return outcome('uninstalled', 0, messages, { removedDir: out });
}

async function logEvidence(file) {
    const result = { packId: null, soul: false, lobby: false, icon: false, loaded: null };
    if (!(await regular(file))) return result;
    const lines = readline.createInterface({ input: createReadStream(file), crlfDelay: Infinity });
    for await (const line of lines) {
        if (line.includes('[PackId] id=')) result.packId = line;
        if (line.includes('Mahito soul damage: 5/4/3 landed hits per target at CE levels 1/2/3')) result.soul = true;
        if (line.includes('UE4SS construction callbacks: stale-reference guard ready')) result.lobby = true;
        if (line.includes('[V3MahitoKO] Buff icon texture bound')) result.icon = true;
        const loaded = /V3CombatStepHub\] loaded (\d+)\/(\d+)/.exec(line);
        if (loaded) result.loaded = [Number(loaded[1]), Number(loaded[2])];
    }
    return result;
}

async function checkExtras(options) {
    const ctx = await context(options.gameDir);
    const pack = await manifest(options.packDir);
    if (!pack) throw new Error('This mod does not declare supported Shibuya Extras.');
    const messages = [], missing = [], different = [], packages = [];
    const entries = Object.entries(pack.man.files);
    for (let i = 0; i < entries.length; i++) {
        const [rel, expected] = entries[i], dst = await safe(ctx.win64, rel);
        progress(options, 'check-extras', i + 1, entries.length, rel);
        if (!(await regular(dst))) missing.push(rel);
        else if (await sha(dst) !== expected.toLowerCase()) different.push(rel);
    }
    if (missing.includes(HELPER)) messages.push('The joint helper is missing. Reinstall Extras and check your antivirus if it disappears again.');
    if (missing.length) messages.push(`${missing.length} Extras files are missing, including ${missing[0]}.`);
    if (different.length) messages.push(`${different.length} Extras files differ, including ${different[0]}.`);
    if (!(await regular(await safe(ctx.win64, 'dsound.dll')))) messages.push('UTOC Signature Bypass is missing (dsound.dll). Use Fix in Mod Manager.');
    const mt = await safe(ctx.win64, MODS_TXT);
    const lines = await regular(mt) ? splitLines(await fs.readFile(mt, 'utf8')) : [];
    const off = [];
    for (const name of pack.man.mods) if (name.toLowerCase() !== 'shared' && !lines.some(line => forMod(line, name) && modLine(line)?.[2] === '1') &&
        !(await regular(await safe(ctx.win64, `ue4ss/Mods/${name}/enabled.txt`)))) off.push(name);
    if (off.length) messages.push(`These Lua mods are not enabled: ${off.join(', ')}.`);
    const names = (await fs.readdir(pack.root, { withFileTypes: true })).filter(entry => /\.(pak|ucas|utoc)$/i.test(entry.name));
    if (!names.length) messages.push('No game package files were found in the imported mod.');
    const paks = await safe(ctx.game, 'Content/Paks/~mods');
    for (let i = 0; i < names.length; i++) {
        const name = names[i].name, src = await safe(pack.root, name), dst = await safe(paks, name);
        progress(options, 'check-packages', i + 1, names.length, name);
        const a = await regular(src), b = await regular(dst);
        if (!a || !b || a.size !== b.size || (!/^zModLoader_P\./i.test(name) && await sha(src) !== await sha(dst))) packages.push(name);
    }
    if (packages.length) messages.push(`${packages.length} of ${names.length} game packages are missing or differ, including ${packages[0]}. Enable the pack and install enabled mods.`);
    const details = { missing, different, packages, off, fileCount: entries.length, packageCount: names.length };
    if (messages.length) return outcome('not-ready', 1, ['NOT READY. Repair the installation before joining online.', ...messages], details);
    messages.push(`FILES OK: ${entries.length} Extras files and ${names.length} game packages are in place.`);
    const helper = await logEvidence(await safe(ctx.win64, 'scripts/V3JointHelper.log'));
    const expected = pack.man.files[HELPER].slice(0, 16);
    if (!helper.packId || !new RegExp(`asi=\\d+:${expected}(?:\\s|$)`, 'i').test(helper.packId))
        return outcome('needs-launch', 2, [...messages, 'CURRENT BUILD NOT SEEN. Launch the game to the title screen, then check again.'], details);
    const lua = await logEvidence(await safe(ctx.win64, 'ue4ss/UE4SS.log'));
    if (!helper.soul || !helper.lobby || !lua.icon) {
        if (!helper.soul) messages.push('Mahito soul threshold was not confirmed.');
        if (!helper.lobby) messages.push('Online Lobby construction guard was not confirmed.');
        if (!lua.icon) messages.push('Mahito icon binding was not confirmed.');
        return outcome('not-ready', 1, messages, details);
    }
    messages.push('LOBBY GUARD READY. MAHITO READY.');
    if (!lua.loaded) return outcome('needs-launch', 2, [...messages, 'Reach the title screen and check again to confirm 15/15 script loads.'], details);
    if (lua.loaded[0] !== 15 || lua.loaded[1] !== 15) return outcome('not-ready', 1, [...messages, `LAST GAME LAUNCH FAILED: loaded ${lua.loaded.join('/')}.`], details);
    return outcome('ready', 0, [...messages, 'LAST GAME LAUNCH OK: loaded 15/15.'], details);
}

module.exports = { inspectExtras, validateExtras, listInstalledExtras, installExtras, uninstallExtras, checkExtras };
