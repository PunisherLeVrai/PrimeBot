const { SlashCommandBuilder } = require('discord.js');
const store = require('../core/mvpStore');
const { embed } = require('../core/primeTheme');
module.exports = { data: new SlashCommandBuilder().setName('historique_mvp').setDescription('Dernières élections MVP'), async execute(i) { const rows = Object.values(store.get(i.guildId).polls).filter(p => p.closed).sort((a, b) => b.closed - a.closed).slice(0, 15); await i.reply({ embeds: [embed('MVP • HISTORIQUE', rows.map(p => `<t:${Math.floor(p.closed / 1000)}:d> · ${store.results(p).winners.map(id => `<@${id}>`).join(' / ') || 'Aucun vote'}`).join('\n') || 'Aucun scrutin clôturé.')], allowedMentions: { parse: [] } }); } };
