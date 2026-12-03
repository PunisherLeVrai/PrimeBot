// Journal de contrôle local au serveur. Les choix individuels MVP ne sont jamais journalisés.
const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { authorized, reject } = require('../core/staffTools');
const { recent } = require('../core/primeAudit');
const { embed, safe } = require('../core/primeTheme');
const labels = {
    'config.export': 'Export configuration', 'config.save': 'Configuration enregistrée',
    'config.mvp': 'Configuration MVP', 'config.teams': 'Équipes configurées',
    'config.automation': 'Automations configurées', 'servers.cleanup': 'Nettoyage global',
    'reminder.live': 'Rappel disponibilités', 'pseudo.sync': 'Synchronisation pseudos',
    'warning.lower': 'Avertissement réduit', 'warning.reset': 'Réinitialisation avertissement', 'warning.raise': 'Avertissement ajouté',
    'compo.publish': 'Composition publiée', 'compo.edit': 'Composition modifiée',
    'mvp.launch': 'Scrutin MVP publié'
};
async function open(interaction) {
    if (!authorized(interaction)) return reject(interaction);
    const events = recent(interaction.guildId, 20);
    const lines = events.map(event => {
        const stamp = Math.floor(Date.parse(event.at) / 1000);
        const actor = /^\d{17,20}$/.test(event.actorId || '') ? `<@${event.actorId}>` : 'Système';
        return `${Number.isFinite(stamp) ? `<t:${stamp}:f>` : 'Date inconnue'} · ${safe(labels[event.action] || event.action, 70)} · ${actor}`;
    });
    return interaction.reply({ embeds: [embed('CONTROL • Journal du staff', (lines.join('\n') || 'Aucune action enregistrée récemment.') + '\n\nDernières actions instrumentées de ce serveur. Aucun choix de vote individuel.')], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
}
module.exports = {
    data: new SlashCommandBuilder().setName('control').setDescription('Consulter le journal privé du staff de ce serveur'),
    execute: open,
    open
};
