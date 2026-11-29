const {
    SlashCommandBuilder,
    ActionRowBuilder,
    UserSelectMenuBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
    PermissionFlagsBits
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
        .addStringOption(o => o.setName('equipe').setDescription('Identifiant équipe (défaut si vide)'))
        .addAttachmentOption(o => o.setName('photo').setDescription('Photo indépendante de la composition'))
        .addRoleOption(o => o.setName('convoque').setDescription('Rôle à attribuer aux joueurs'))
        .addRoleOption(o => o.setName('mention').setDescription('Rôle à notifier'))
        .addBooleanOption(o => o.setName('everyone').setDescription('Notifier @everyone')),

    async autocomplete(i) {
        const query = i.options.getFocused().toLowerCase().replace(/[-\s]/g, '');
        const choices = Object.keys(m.formations)
            .filter(value => formationLabel(value).toLowerCase().replace(/[-\s]/g, '').includes(query) || value.includes(query))
            .map(value => ({ name: formationLabel(value), value }));
        await i.respond(choices.slice(0, 25));
    },

    async execute(i) {
        if (!authorized(i)) return reject(i);
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        try {
            const team = m.teamId(i.guildId, i.options.getString('equipe'));
            const formation = i.options.getString('formation');
            if (!Object.prototype.hasOwnProperty.call(m.formations, formation)) throw Error('Formation inconnue. Sélectionne une formation proposée.');
            const photo = i.options.getAttachment('photo');
            if (photo && !photo.contentType?.startsWith('image/')) throw Error('La pièce jointe doit être une image.');
            const role = i.options.getRole('convoque');
            const mention = i.options.getRole('mention');
            const everyone = i.options.getBoolean('everyone') === true;
            if (everyone && mention) throw Error('Choisis une seule notification.');
            await editSession(i, { team, formation, photo, roleId: role?.id, mentionId: mention?.id, everyone });
        } catch (error) {
            await i.editReply({ content: error.message, components: [] });
        }
    },
    async handle(i) {
        if (!i.isButton() || i.customId !== 'compo-edit-published') return false;
        if (!authorized(i)) { await reject(i); return true; }
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        try {
            const entry = Object.entries(store.get(i.guildId).compos).find(([, c]) => c.messageId === i.message.id && c.channelId === i.channelId);
            if (!entry) throw Error('Cette composition a été remplacée ou n’est plus enregistrée.');
            await editSession(i, { team: entry[0], formation: entry[1].formation, existing: entry[1], roleId: entry[1].roleId });
        } catch (error) { await i.editReply({ content: error.message }); }
        return true;
    }
};

// Une seule publication simultanée par serveur, pour protéger les rôles partagés.
const publishing = new Set();
async function editSession(i, options) {
    const { team, formation, existing, photo, roleId, mentionId, everyone } = options;
    const baseline = store.get(i.guildId).compos[team];
    const posts = m.formations[formation].split(' ');
    const ids = existing ? [...existing.ids] : Array(posts.length).fill(null);
    const effectiveRole = roleId || baseline?.roleId || i.guild.roles.cache.find(r => r.name.toLowerCase() === 'convoqué')?.id;
    if (!effectiveRole) throw Error('Crée le rôle Convoqué ou sélectionne-le avec l’option convoque.');
    if (everyone && !i.memberPermissions.has(PermissionFlagsBits.MentionEveryone)) throw Error('Permission MentionEveryone requise.');
    if (mentionId) {
        const role = await i.guild.roles.fetch(mentionId);
        if (!role || (!role.mentionable && !i.memberPermissions.has(PermissionFlagsBits.MentionEveryone))) throw Error('Ce rôle ne peut pas être mentionné.');
    }
    const role = await i.guild.roles.fetch(effectiveRole);
    if (!role || !role.editable || role.managed || role.id === i.guild.id) throw Error('Le rôle Convoqué doit être modifiable par PrimeBot.');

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
                        if (publishing.has(i.guildId)) throw Error('Une publication est déjà en cours.');
                        publishing.add(i.guildId);
                        try {
                            const current = store.get(i.guildId).compos[team];
                            if (JSON.stringify(current) !== JSON.stringify(baseline)) throw Error('La composition a changé. Relance la commande.');
                            const channel = i.channel;
                            const permissions = channel.permissionsFor(i.guild.members.me);
                            for (const permission of [PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AddReactions, PermissionFlagsBits.ReadMessageHistory]) {
                                if (!permissions?.has(permission)) throw Error('Permissions de publication ou de réactions insuffisantes.');
                            }
                            if (photo && !permissions.has(PermissionFlagsBits.AttachFiles)) throw Error('Permission Joindre des fichiers requise.');
                            if (everyone && !permissions.has(PermissionFlagsBits.MentionEveryone)) throw Error('PrimeBot ne peut pas mentionner everyone.');
                            const content = everyone ? '@everyone' : mentionId ? `<@&${mentionId}>` : '';
                            const official = {
                                embeds: [embed('COMPOSITION OFFICIELLE', [
                                    '📋 Merci de valider avant **19h45**',
                                    '🎙️ RDV à **20h45 en voc**',
                                    '⏱️ Fin prévue : **23h00 max** (susceptible de changer selon les événements)',
                                    `⚽ Formation : **${formationLabel(formation)}**`,
                                    '',
                                    ...posts.map((p, n) => `**${p} :** <@${ids[n]}>`),
                                    '',
                                    '**Réponse à la convocation**',
                                    '✅ Présent · ❌ Absent · 🎽 Remplaçant'
                                ].join('\n'))],
                                components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('compo-edit-published').setLabel('Modifier la composition').setStyle(ButtonStyle.Secondary))],
                                allowedMentions: { parse: [] }
                            };
                            let published;
                            if (existing) {
                                published = await channel.messages.fetch(existing.messageId);
                                await published.edit(official);
                            } else {
                                published = await channel.send({ ...official, content, allowedMentions: { parse: everyone ? ['everyone'] : [], roles: mentionId ? [mentionId] : [] }, ...(photo ? { files: [{ attachment: photo.url, name: photo.name }] } : {}) });
                            }
                            store.change(i.guildId, g => {
                                g.compos[team] = { formation, ids: [...ids], at: Date.now(), channelId: channel.id, messageId: published.id, roleId: effectiveRole };
                            });
                            const failures = [];
                            for (const emoji of ['✅', '❌', '🎽']) {
                                try { await published.react(emoji); } catch (e) { failures.push('Réaction ' + emoji); console.error('[COMPO]', e); }
                            }
                            for (const id of ids) {
                                try { const member = await i.guild.members.fetch(id); await member.roles.add(effectiveRole, 'Convocation PRIME'); }
                                catch (e) { failures.push('Attribution ' + id); console.error('[COMPO]', e); }
                            }
                            if (current?.roleId) {
                                const active = Object.values(store.get(i.guildId).compos);
                                for (const id of current.ids) {
                                    if (active.some(c => c.roleId === current.roleId && c.ids.includes(id))) continue;
                                    try { const member = await i.guild.members.fetch(id); await member.roles.remove(current.roleId, 'Fin de convocation PRIME'); }
                                    catch (e) { failures.push('Retrait ' + id); console.error('[COMPO]', e); }
                                }
                            }
                            if (!existing && current?.messageId) {
                                try { const oldChannel = await i.guild.channels.fetch(current.channelId); const old = await oldChannel.messages.fetch(current.messageId); await old.edit({ components: [] }); }
                                catch (e) { console.error('[COMPO] Ancienne composition', e); }
                            }
                            finished = true;
                            await i.editReply({ content: `Composition publiée : ${published.url}` + (failures.length ? `\nActions à vérifier : ${failures.join(', ').slice(0, 1200)}` : ''), embeds: [], components: [] });
                        } finally { publishing.delete(i.guildId); }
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
}
