// Identifiants inchangés : les libellés lisibles ne modifient pas les données existantes.
const { teams } = require('./staffTools');
function choices(guildId, query = '') {
    const search = String(query).toLocaleLowerCase('fr');
    return teams(guildId).map(t => ({ name: String(t.nom || t.name || t.id).slice(0, 100), value: String(t.id) }))
        .filter(t => t.name.toLocaleLowerCase('fr').includes(search) || t.value.toLowerCase().includes(search)).slice(0, 25);
}
module.exports = { choices };
