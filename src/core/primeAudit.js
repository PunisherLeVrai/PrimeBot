// Audit append-only : aucune donnée de jeton, aucun contenu de message.
const fs = require("fs");
const path = require("path");
const FILE = require("./dataPaths").files["primeAudit.jsonl"];
function log(guildId, actorId, action, targetId, details = {}) {
  const event = { at: new Date().toISOString(), guildId, actorId, action, targetId, details };
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.appendFileSync(FILE, JSON.stringify(event) + "\n", { encoding: "utf8", mode: 0o600 });
  } catch (error) { console.error("[PRIME][AUDIT]", error); }
}
// Lecture limitée aux deux derniers Mio ; aucune donnée d’un autre serveur n’est renvoyée.
function recent(guildId, limit = 20) {
  let fd;
  try { fd = fs.openSync(FILE, 'r'); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  try {
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - 2 * 1024 * 1024);
    const buffer = Buffer.alloc(size - start);
    fs.readSync(fd, buffer, 0, buffer.length, start);
    const lines = buffer.toString('utf8').split('\n');
    if (start) lines.shift();
    const events = [];
    for (const line of lines.reverse()) {
      if (!line) continue;
      try {
        const event = JSON.parse(line);
        if (String(event.guildId) === String(guildId)) events.push(event);
      } catch { /* Ligne incomplète : ne pas exposer le contenu brut. */ }
      if (events.length >= Math.max(1, Math.min(50, limit))) break;
    }
    return events;
  } finally { fs.closeSync(fd); }
}
module.exports = { log, recent };
