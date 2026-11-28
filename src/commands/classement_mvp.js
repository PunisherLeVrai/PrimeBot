const { SlashCommandBuilder } = require('discord.js');
const store = require('../core/mvpStore');
const { embed } = require('../core/primeTheme');
module.exports = { data: new SlashCommandBuilder().setName('classement_mvp').setDescription('Hall of fame PRIME').addIntegerOption(o => o.setName('jours').setDescription('Période en jours (vide = général)').setMinValue(1).setMaxValue(3650)), async execute(i) { const days = i.options.getInteger('jours'); const rows = store.ranking(i.guildId, days ? Date.now() - days * 86400000 : 0); await i.reply({ embeds: [embed('HALL OF FAME • MVP', rows.slice(0, 50).map(([id, n], j) => `**${j + 1}.** <@${id}> · ${n} MVP`).join('\n') || 'Aucun MVP enregistré.')], allowedMentions: { parse: [] } }); } };
