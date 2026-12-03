// Sauvegardes de l'instance : accès exclusivement depuis le stockage de l'exploitant.
// Aucun fichier de sauvegarde global ne doit être transmis sur Discord.
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { DATA_DIR, files } = require('./dataPaths');
const { atomicWrite, hasGuilds } = require('./jsonStorage');
const directory = path.resolve(process.env.PRIME_BACKUP_DIR || path.join(DATA_DIR, 'backups'));
const digest = value => createHash('sha256').update(value).digest('hex');
const validName = /^\d{4}-\d{2}-\d{2}T[\d-]+Z-[a-f0-9-]{36}$/;
function validateContent(name, buffer) {
    if (name.endsWith('.jsonl')) {
        for (const line of buffer.toString('utf8').split('\n').filter(Boolean)) {
            const event = JSON.parse(line);
            if (!event || typeof event !== 'object' || Array.isArray(event)) throw Error('Journal invalide.');
        }
        return;
    }
    const data = JSON.parse(buffer.toString('utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data) || (name !== 'mvp.json' && !hasGuilds(data))) throw Error(`Structure invalide : ${name}`);
}
function snapshotNames() {
    if (!fs.existsSync(directory)) return [];
    return fs.readdirSync(directory, { withFileTypes: true }).filter(e => e.isDirectory() && validName.test(e.name)).map(e => e.name).sort().reverse();
}
function createBackup({ reason = 'manual' } = {}) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const now = new Date().toISOString();
    const name = `${now.replace(/[:.]/g, '-')}-${randomUUID()}`;
    const destination = path.join(directory, name);
    const staging = destination + '.partial';
    const manifest = { version: 1, createdAt: now, reason, files: {} };
    fs.mkdirSync(staging, { mode: 0o700 });
    try {
        // Aucun await : les écritures synchrones du bot ne peuvent pas s'intercaler dans ce processus.
        for (const [fileName, source] of Object.entries(files)) {
            let data;
            try { data = fs.readFileSync(source); }
            catch (error) { if (error.code === 'ENOENT') { manifest.files[fileName] = null; continue; } throw error; }
            validateContent(fileName, data);
            fs.writeFileSync(path.join(staging, fileName), data, { mode: 0o600, flag: 'wx' });
            manifest.files[fileName] = { sha256: digest(data), bytes: data.length };
        }
        if (!manifest.files['servers.json']) throw Error('Configuration principale absente : sauvegarde refusée.');
        fs.writeFileSync(path.join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600 });
        fs.renameSync(staging, destination);
    } catch (error) { fs.rmSync(staging, { recursive: true, force: true }); throw error; }
    return { name, manifest };
}
function verifyBackup(name) {
    if (!validName.test(name)) throw Error('Nom de sauvegarde invalide.');
    const folder = path.join(directory, name);
    const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8'));
    if (manifest.version !== 1 || !manifest.files || Object.keys(manifest.files).length !== Object.keys(files).length) throw Error('Manifeste invalide.');
    const contents = {};
    for (const fileName of Object.keys(files)) {
        if (!Object.hasOwn(manifest.files, fileName)) throw Error(`Entrée absente : ${fileName}`);
        const expected = manifest.files[fileName];
        if (expected === null) { contents[fileName] = null; continue; }
        const data = fs.readFileSync(path.join(folder, fileName));
        if (expected.sha256 !== digest(data) || expected.bytes !== data.length) throw Error(`Intégrité invalide : ${fileName}`);
        validateContent(fileName, data);
        contents[fileName] = data;
    }
    if (!contents['servers.json']) throw Error('Configuration principale absente.');
    return { manifest, contents };
}
function restoreBackup(name) {
    // À exécuter uniquement hors ligne, avec une seule instance et le volume monté.
    const { contents } = verifyBackup(name);
    // Une base corrompue ne doit pas empêcher la restauration. Conserver les octets
    // originaux, même invalides, dans un dossier de secours indépendant.
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const rescueName = `rescue-${randomUUID()}`;
    const rescue = path.join(directory, rescueName);
    fs.mkdirSync(rescue, { mode: 0o700 });
    const original = {};
    for (const [fileName, source] of Object.entries(files)) {
        try { original[fileName] = fs.readFileSync(source); }
        catch (error) { if (error.code === 'ENOENT') { original[fileName] = null; continue; } throw error; }
        fs.writeFileSync(path.join(rescue, fileName), original[fileName], { mode: 0o600 });
    }
    fs.writeFileSync(path.join(rescue, 'manifest.json'), JSON.stringify({ createdAt: new Date().toISOString(), missing: Object.keys(original).filter(key => original[key] === null) }, null, 2), { mode: 0o600 });
    try {
        for (const [fileName, data] of Object.entries(contents)) {
            if (data === null) fs.rmSync(files[fileName], { force: true });
            else atomicWrite(files[fileName], data);
        }
    } catch (error) {
        try {
            for (const [fileName, data] of Object.entries(original)) {
                if (data === null) fs.rmSync(files[fileName], { force: true });
                else atomicWrite(files[fileName], data);
            }
        } catch (rollbackError) { throw Error(`Restauration et retour arrière incomplets. Secours : ${rescueName}. ${rollbackError.message}`); }
        throw error;
    }
    return rescueName;
}

function dailyBackup() {
    const date = new Date().toISOString().slice(0, 10);
    const existing = snapshotNames().find(name => name.startsWith(date) && (() => {
        try { return verifyBackup(name).manifest.reason === 'daily'; } catch { return false; }
    })());
    if (existing) return existing;
    const saved = createBackup({ reason: 'daily' });
    // Ne supprimer que les anciennes sauvegardes quotidiennes, jamais celles faites avant une action sensible.
    const daily = snapshotNames().filter(name => {
        try { return JSON.parse(fs.readFileSync(path.join(directory, name, 'manifest.json'), 'utf8')).reason === 'daily'; }
        catch { return false; }
    });
    for (const name of daily.slice(14)) fs.rmSync(path.join(directory, name), { recursive: true, force: true });
    return saved.name;
}
function startBackups() {
    const tick = () => { try { dailyBackup(); } catch (error) { console.error('[PRIME][BACKUP]', error.message); } };
    tick();
    const timer = setInterval(tick, 60 * 60 * 1000);
    timer.unref?.();
    return timer;
}
module.exports = { directory, createBackup, verifyBackup, restoreBackup, snapshotNames, dailyBackup, startBackups };
