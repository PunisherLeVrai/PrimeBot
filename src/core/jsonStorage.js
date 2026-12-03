// Ne jamais remplacer une base illisible par une base vide.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
function readObject(file, fallback, validate = () => true) {
    let raw;
    try { raw = fs.readFileSync(file, 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data) || !validate(data)) {
        throw new Error(`Structure de données invalide : ${path.basename(file)}`);
    }
    return data;
}
function hasGuilds(data) {
    return Boolean(data.guilds && typeof data.guilds === 'object' && !Array.isArray(data.guilds));
}
function atomicWrite(file, content) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
        fs.writeFileSync(temporary, content, { mode: 0o600, flag: 'wx' });
        fs.renameSync(temporary, file);
    } finally {
        if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
}
module.exports = { readObject, hasGuilds, atomicWrite };
