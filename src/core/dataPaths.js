// Emplacement commun des données. Le chemin historique reste le défaut.
const path = require('node:path');
const DATA_DIR = path.resolve(process.env.PRIME_DATA_DIR || path.join(__dirname, '../config'));
const files = Object.freeze({
    'servers.json': path.join(DATA_DIR, 'servers.json'),
    'pseudos.json': path.join(DATA_DIR, 'pseudos.json'),
    'discipline.json': path.join(DATA_DIR, 'discipline.json'),
    'dispoHistory.json': path.join(DATA_DIR, 'dispoHistory.json'),
    'mvp.json': path.resolve(process.env.PRIME_MVP_FILE || path.join(DATA_DIR, 'mvp.json')),
    'primeAudit.jsonl': path.join(DATA_DIR, 'primeAudit.jsonl')
});
module.exports = { DATA_DIR, files };
