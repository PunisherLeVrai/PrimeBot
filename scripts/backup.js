// Outil réservé à l'exploitant. Exécuter avec le volume Railway monté.
require('dotenv').config();
const backup = require('../src/core/backupService');
try {
    const [action, name, confirmation] = process.argv.slice(2);
    if (action === 'list') console.log(backup.snapshotNames().join('\n') || 'Aucune sauvegarde.');
    else if (action === 'create') console.log('Sauvegarde :', backup.createBackup().name);
    else if (action === 'verify' && name) console.log('Intégrité vérifiée :', backup.verifyBackup(name).manifest.createdAt);
    else if (action === 'restore' && name && confirmation === '--bot-arrete') {
        console.log('Restauration terminée. Sauvegarde précédente :', backup.restoreBackup(name));
    } else throw Error('Usage : node scripts/backup.js list|create|verify NOM|restore NOM --bot-arrete');
} catch (error) { console.error(error.message); process.exitCode = 1; }
