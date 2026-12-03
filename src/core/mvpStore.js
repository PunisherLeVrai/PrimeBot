const fs = require('node:fs');
const path = require('node:path');
const file = process.env.PRIME_MVP_FILE || path.join(__dirname, '../config/mvp.json');
function read() {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    }
    catch (e) {
        if (e.code === 'ENOENT')
            return {};
        throw e;
    }
}
function get(id) { return read()[id] || { config: {}, compos: {}, polls: {} }; }
function change(id, fn) {
    const all = read();
    const guild = all[id] ||= { config: {}, compos: {}, polls: {} };
    const result = fn(guild);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(all, null, 2), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
    return result;
}
function vote(guild, poll, voter, candidate, now = Date.now()) {
    return change(guild, g => {
        const p = g.polls[poll];
        if (!p || p.closed || now >= p.ends)
            throw Error('Vote terminé.');
        if (!p.candidates.includes(candidate) || voter === candidate)
            throw Error('Candidat non autorisé.');
        const previous = p.votes[voter];
        p.votes[voter] = candidate;
        return previous ? (previous === candidate ? 'unchanged' : 'changed') : 'new';
    });
}
// Retirer uniquement son propre vote, avant l'échéance, sans toucher aux autres.
function withdraw(guild, poll, voter, now = Date.now()) {
    return change(guild, g => {
        const p = g.polls[poll];
        if (!p || p.closed || now >= p.ends) throw Error('Vote terminé.');
        const existed = Object.hasOwn(p.votes, voter);
        delete p.votes[voter];
        return existed;
    });
}
function results(p) {
    const counts = Object.fromEntries(p.candidates.map(id => [id, 0]));
    for (const id of Object.values(p.votes))
        if (id in counts)
            counts[id]++;
    const max = Math.max(0, ...Object.values(counts));
    return { counts, winners: max ? Object.keys(counts).filter(id => counts[id] === max) : [] };
}
function ranking(guild, since = 0, team = null) {
    const counts = {};
    for (const p of Object.values(get(guild).polls))
        if (p.closed && p.closed >= since && (!team || p.team === team)) {
            for (const id of results(p).winners)
                counts[id] = (counts[id] || 0) + 1;
        }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
}
module.exports = { get, change, vote, withdraw, results, ranking };
