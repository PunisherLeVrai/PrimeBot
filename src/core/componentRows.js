// Contrôle global à la construction des panneaux : les IDs doivent être uniques
// dans tout le message, y compris les boutons désactivés et les menus de sélection.
// Ne jamais renommer automatiquement un ID : il détermine l'action à exécuter.
function checkedRows(rows) {
    const ids = new Set();
    if (rows.length > 5) throw Error('Panneau Discord : plus de 5 rangées.');
    for (const row of rows) {
        const children = row.components || row.data?.components || [];
        if (children.length < 1 || children.length > 5) throw Error('Panneau Discord : nombre de composants invalide.');
        for (const component of children) {
            const id = component.data?.custom_id ?? component.custom_id;
            if (id == null) continue; // Bouton lien, sans custom_id.
            if (typeof id !== 'string' || id.length < 1 || id.length > 100)
                throw Error('Panneau Discord : custom_id invalide.');
            if (ids.has(id)) throw Error('Panneau Discord : identifiant de composant dupliqué (' + id + ').');
            ids.add(id);
        }
    }
    return rows;
}
module.exports = { checkedRows };
