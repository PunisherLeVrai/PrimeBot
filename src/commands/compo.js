const {
    SlashCommandBuilder,
    ActionRowBuilder,
    UserSelectMenuBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags
} = require('discord.js');
const { authorized, reject } = require('../core/staffTools');
const { embed } = require('../core/primeTheme');
const m = require('../core/mvp');
const store = require('../core/mvpStore');

const formationLabels = {
    '41212n': '4-1-2-1-2 (resserré)',
    '4231w': '4-2-3-1 (large)',
    '433h': '4-3-3 (à plat)',
    '433a': '4-3-3 (offensif)',
    '433d': '4-3-3 (défensif)',
    '433f': '4-3-3 (faux 9)',
    '442h': '4-4-2 (défensif)',
    '451f': '4-5-1 (à plat)',
    '343d': '3-4-3 (losange)'
};
function formationLabel(value) {
    return formationLabels[value] || value.split('').join('-');
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('compo')
        .setDescription('Publier et enregistrer une composition PRIME')
        .addStringOption(o => o.setName('formation').setDescription('Formation')
            .setRequired(true).setAutocomplete(true))
        .addStringOption(o => o.setName('equipe').setDescription('Identifiant équipe (défaut si vide)')),

    async autocomplete(i) {
        const query = i.options.getFocused().toLowerCase().replace(/[-\s]/g, '');
        const choices = Object.keys(m.formations)
            .filter(value => formationLabel(value).toLowerCase().replace(/[-\s]/g, '').includes(query) || value.includes(query))
            .map(value => ({ name: formationLabel(value), value }));
        await i.respond(choices.slice(0, 25));
    },

    async execute(i) {
        if (!authorized(i)) return reject(i);
        await i.deferReply();
        try {
            const team = m.teamId(i.guildId, i.options.getString('equipe'));
            const formation = i.options.getString('formation');
            if (!Object.prototype.hasOwnProperty.call(m.formations, formation)) throw Error('Formation inconnue. Sélectionne une formation proposée.');
            const posts = m.formations[formation].split(' ');
            const ids = Array(posts.length).fill(null);
            const prefix = `compo:${i.id}:`;
            let position = 0;
            let busy = false;
            let finished = false;
            const title = 'COMPOSITION • ' + formationLabel(formation);

            // Le sélecteur natif Discord recherche les membres sans charger tout le serveur.
            function payload(note = '') {
                const description = posts.map((p, n) =>
                    `${n === position ? '▶ ' : ''}**${p}** · ${ids[n] ? `<@${ids[n]}>` : 'À sélectionner'}`
                ).join('\n');
                const select = new UserSelectMenuBuilder()
                    .setCustomId(prefix + 'select:' + position)
                    .setPlaceholder(`Sélectionner le joueur — ${posts[position]}`)
                    .setMinValues(1).setMaxValues(1);
                const buttons = new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId(prefix + 'prev').setLabel('Précédent').setStyle(ButtonStyle.Secondary).setDisabled(position === 0),
                    new ButtonBuilder().setCustomId(prefix + 'next').setLabel('Suivant').setStyle(ButtonStyle.Secondary).setDisabled(position === posts.length - 1),
                    new ButtonBuilder().setCustomId(prefix + 'clear').setLabel('Retirer').setStyle(ButtonStyle.Secondary).setDisabled(!ids[position]),
                    new ButtonBuilder().setCustomId(prefix + 'publish').setLabel('Publier').setStyle(ButtonStyle.Success).setDisabled(ids.some(id => !id)),
                    new ButtonBuilder().setCustomId(prefix + 'cancel').setLabel('Annuler').setStyle(ButtonStyle.Danger)
                );
                return {
                    embeds: [embed(title, `${description}\n\n**${ids.filter(Boolean).length}/${posts.length} joueurs**${note ? '\n' + note : ''}`)],
                    components: [new ActionRowBuilder().addComponents(select), buttons],
                    allowedMentions: m.quiet
                };
            }

            const message = await i.editReply(payload());
            const collector = message.createMessageComponentCollector({
                filter: c => c.customId.startsWith(prefix), time: 15 * 60 * 1000
            });
            collector.on('collect', async c => {
                if (c.user.id !== i.user.id || !authorized(c)) {
                    return c.reply({ content: 'Seul le staff ayant lancé cette composition peut la modifier.', flags: MessageFlags.Ephemeral }).catch(console.error);
                }
                if (busy || finished) {
                    return c.reply({ content: 'Une action est déjà en cours.', flags: MessageFlags.Ephemeral }).catch(console.error);
                }
                busy = true;
                try {
                    await c.deferUpdate();
                    const action = c.customId.slice(prefix.length);
                    if (action === 'cancel') {
                        await i.editReply({ embeds: [embed(title, 'Composition annulée.')], components: [] });
                        finished = true;
                        collector.stop('cancelled');
                        return;
                    }
                    if (action === 'publish') {
                        if (ids.some(id => !id) || new Set(ids).size !== posts.length) throw Error('Composition incomplète.');
                        // Vérification individuelle uniquement, sans requête globale opcode 8.
                        for (const id of ids) {
                            const member = await i.guild.members.fetch({ user: id, force: true });
                            if (member.user.bot) throw Error('Un bot ne peut pas figurer dans la composition.');
                        }
                        m.teamId(i.guildId, team === 'principal' ? null : team);
                        store.change(i.guildId, g => {
                            g.compos[team] = { formation, ids: [...ids], at: Date.now() };
                        });
                        await i.editReply({
                            embeds: [embed('COMPOSITION OFFICIELLE • ' + formationLabel(formation), posts.map((p, n) => `**${p}** · <@${ids[n]}>`).join('\n'))],
                            components: [], allowedMentions: m.quiet
                        });
                        finished = true;
                        collector.stop('published');
                        return;
                    }
                    if (action === 'prev') position = Math.max(0, position - 1);
                    else if (action === 'next') position = Math.min(posts.length - 1, position + 1);
                    else if (action === 'clear') ids[position] = null;
                    else if (action.startsWith('select:')) {
                        if (action !== 'select:' + position) throw Error('Ce sélecteur a expiré. Réessaie.');
                        const id = c.values[0];
                        if (ids.some((value, n) => value === id && n !== position)) throw Error('Ce joueur occupe déjà un autre poste.');
                        const valid = await m.members(i.guild, [id]);
                        if (valid.length !== 1) throw Error('Sélectionne un membre humain du serveur.');
                        ids[position] = id;
                        if (position < posts.length - 1) position++;
                    }
                    await i.editReply(payload());
                } catch (error) {
                    console.error('[COMPO]', error);
                    if (!finished) await i.editReply(payload('Action impossible : ' + String(error.message).slice(0, 250))).catch(console.error);
                } finally {
                    busy = false;
                    if (collector.ended && !finished) await i.editReply({ components: [] }).catch(console.error);
                }
            });
            collector.on('end', () => {
                if (!finished && !busy) i.editReply({ embeds: [embed(title, 'Session expirée. Relance /compo.')], components: [] }).catch(console.error);
            });
        } catch (error) {
            await i.editReply({ content: error.message, components: [] });
        }
    }
};
