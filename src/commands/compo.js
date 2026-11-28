const { SlashCommandBuilder } = require('discord.js');
const { authorized, reject } = require('../core/staffTools');
const { embed } = require('../core/primeTheme');
const m = require('../core/mvp');
const store = require('../core/mvpStore');
module.exports = { data: new SlashCommandBuilder().setName('compo').setDescription('Publier et enregistrer une composition PRIME')
        .addStringOption(o => o.setName('formation').setDescription('Formation').setRequired(true).addChoices(...Object.keys(m.formations).map(value => ({ name: value.split('').join('-'), value }))))
        .addStringOption(o => o.setName('joueurs').setDescription('11 mentions dans l’ordre GK, défense, milieu, attaque').setRequired(true))
        .addStringOption(o => o.setName('equipe').setDescription('Identifiant équipe (défaut si vide)')),
    async execute(i) {
        if (!authorized(i))
            return reject(i);
        await i.deferReply();
        try {
            const team = m.teamId(i.guildId, i.options.getString('equipe'));
            const formation = i.options.getString('formation');
            const posts = m.formations[formation].split(' ');
            const ids = m.ids(i.options.getString('joueurs'));
            const valid = await m.members(i.guild, ids);
            if (ids.length !== 11 || valid.length !== 11)
                throw Error('11 joueurs distincts du serveur sont requis.');
            store.change(i.guildId, g => { g.compos[team] = { formation, ids, at: Date.now() }; });
            await i.editReply({ embeds: [embed('COMPOSITION OFFICIELLE • ' + formation.split('').join('-'), posts.map((p, n) => `**${p}** · <@${ids[n]}>`).join('\n'))], allowedMentions: m.quiet });
        }
        catch (e) {
            await i.editReply({ content: e.message });
        }
    } };
