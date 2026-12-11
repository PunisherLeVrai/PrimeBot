const {
    SlashCommandBuilder,
    ActionRowBuilder,
    UserSelectMenuBuilder,
    StringSelectMenuBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
    PermissionFlagsBits,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle
} = require('discord.js');
const { authorized, reject } = require('../core/staffTools');
const { embed } = require('../core/primeTheme');
const m = require('../core/mvp');
const store = require('../core/mvpStore');
const { fetchReactionUsers } = require('../core/reactionService');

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
        .addStringOption(o => o.setName('equipe').setDescription('Équipe (défaut si vide)').setAutocomplete(true))
        .addAttachmentOption(o => o.setName('photo').setDescription('Photo indépendante de la composition'))
        .addRoleOption(o => o.setName('convoque').setDescription('Rôle à attribuer aux joueurs'))
        .addRoleOption(o => o.setName('mention').setDescription('Rôle à notifier'))
        .addBooleanOption(o => o.setName('everyone').setDescription('Notifier @everyone')),

    async autocomplete(i) {
        if (i.options.getFocused(true).name === 'equipe') return i.respond(require('../core/teamChoices').choices(i.guildId, i.options.getFocused()));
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
        const actions = ['compo-edit-published', 'compo-report', 'compo-photo', 'compo-photo-remove'];
        const modal = i.isModalSubmit() && i.customId.startsWith('compo-photo-url:');
        if (!modal && (!i.isButton() || !actions.includes(i.customId))) return false;
        if (!authorized(i)) { await reject(i); return true; }
        const messageId = modal ? i.customId.split(':')[1] : i.message.id;
        const entry = Object.entries(store.get(i.guildId).compos).find(([, c]) => c.messageId === messageId && c.channelId === i.channelId);
        if (!entry) {
            await i.reply({ content: 'Cette composition n’est plus active.', flags: MessageFlags.Ephemeral });
            return true;
        }
        if (i.customId === 'compo-photo') {
            await i.showModal(new ModalBuilder().setCustomId('compo-photo-url:' + messageId)
                .setTitle('Modifier la photo')
                .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder()
                    .setCustomId('url').setLabel('Lien HTTPS direct vers une image')
                    .setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(2000))));
            return true;
        }
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        try {
            if (i.customId === 'compo-report') {
                await report(i, entry[1]);
            } else if (modal || i.customId === 'compo-photo-remove') {
                if (publishing.has(i.guildId)) throw Error('Une modification est déjà en cours.');
                publishing.add(i.guildId);
                try {
                    const current = store.get(i.guildId).compos[entry[0]];
                    if (current?.messageId !== messageId) throw Error('Composition remplacée.');
                    const message = await i.channel.messages.fetch({ message: messageId, force: true });
                    if (modal) {
                        const url = new URL(i.fields.getTextInputValue('url').trim());
                        // Limiter les téléchargements aux pièces jointes Discord, pas aux hôtes arbitraires.
                        if (url.protocol !== 'https:' || !['cdn.discordapp.com', 'media.discordapp.net'].includes(url.hostname) || url.port || url.username || url.password || !/^\/attachments\/\d+\/\d+\/[^/]+\.(png|jpe?g|gif|webp)$/i.test(url.pathname)) throw Error('Utilise le lien direct d’une image jointe sur Discord (PNG, JPG, GIF ou WEBP).');
                        if (!i.channel.permissionsFor(i.guild.members.me)?.has(PermissionFlagsBits.AttachFiles)) throw Error('Permission Joindre des fichiers requise.');
                        await message.edit({ attachments: [], files: [{ attachment: url.href, name: 'composition.' + url.pathname.split('.').pop().toLowerCase() }], components: publishedButtons(), allowedMentions: { parse: [] } });
                    } else {
                        await message.edit({ attachments: [], components: publishedButtons(), allowedMentions: { parse: [] } });
                    }
                    await i.editReply({ content: 'Photo actualisée : ' + message.url });
                } finally { publishing.delete(i.guildId); }
            } else {
                await editSession(i, { team: entry[0], formation: entry[1].formation, existing: entry[1], roleId: entry[1].roleId });
            }
        } catch (error) { await i.editReply({ content: error.message }); }
        return true;
    }
};

// Boutons persistants : le gestionnaire global les reçoit après redémarrage.
function publishedButtons() {
    return require('../core/componentRows').checkedRows([new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('compo-edit-published').setLabel('Modifier la composition').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('compo-photo').setLabel('Modifier la photo').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('compo-photo-remove').setLabel('Supprimer la photo').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('compo-report').setLabel('Rapport').setStyle(ButtonStyle.Primary)
    )]);
}

// Tous les répondants humains sont comptés, même hors composition.
// Seuls les joueurs convoqués peuvent être considérés comme sans réponse.
function reportGroups(composition, responses) {
    const convocations = new Set(composition.ids.filter(Boolean));
    const respondents = new Set(responses.flatMap(users => [...users]));
    const groups = [[], [], [], [], []];
    for (const id of new Set([...convocations, ...respondents])) {
        const choices = responses.map((users, n) => users.has(id) ? n : -1).filter(n => n !== -1);
        const group = choices.length === 0 ? 3 : choices.length > 1 ? 4 : choices[0];
        groups[group].push({ id, outside: !convocations.has(id), choices });
    }
    return {
        groups,
        convocations: convocations.size,
        respondents: respondents.size,
        outside: [...respondents].filter(id => !convocations.has(id)).length
    };
}

// Découper avant de construire les embeds : primeTheme tronque à 4096 caractères.
// Les mentions ne sont jamais coupées, et aucun répondant n'est masqué.
function reportPages(data) {
    const emojis = ['✅', '❌', '🎽'];
    const labels = ['✅ Présents', '❌ Absents', '🎽 Remplaçants', '⏳ Sans réponse (convoqués uniquement)', '⚠️ Réponses multiples'];
    const summary = `**Convoqués : ${data.convocations} · Répondants : ${data.respondents}**\nHors composition : ${data.outside} · Sans réponse : ${data.groups[3].length}\nActualisé <t:${Math.floor(Date.now() / 1000)}:R>`;
    const limit = 3800;
    const pages = [];
    let page = summary;
    for (const [n, group] of data.groups.entries()) {
        const heading = `**${labels[n]} — ${group.length}**`;
        const lines = group.length ? group.map(({ id, outside, choices }) =>
            `<@${id}>${outside ? ' · Hors compo' : ''}${n === 4 ? ' · ' + choices.map(choice => emojis[choice]).join(' ') : ''}`
        ) : ['Aucun'];
        let first = true;
        for (const line of lines) {
            let addition = first ? `\n\n${heading}\n${line}` : `\n${line}`;
            if (page.length + addition.length > limit) {
                pages.push(page);
                page = summary;
                addition = `\n\n${heading}${first ? '' : ' (suite)'}\n${line}`;
            }
            page += addition;
            first = false;
        }
    }
    pages.push(page);
    return pages;
}

async function report(i, composition, { followUp = false } = {}) {
    if (!authorized(i)) throw Error('Accès réservé au staff.');
    const channel = await i.guild.channels.fetch(composition.channelId);
    if (!channel?.permissionsFor(i.member)?.has(PermissionFlagsBits.ViewChannel) || !channel.permissionsFor(i.member)?.has(PermissionFlagsBits.ReadMessageHistory)) throw Error('Salon de composition inaccessible.');
    const message = await channel.messages.fetch({ message: composition.messageId, force: true });
    const emojis = ['✅', '❌', '🎽'];
    const responses = await Promise.all(emojis.map(async emoji => {
        const reaction = message.reactions.cache.find(r => r.emoji.name === emoji);
        return reaction ? fetchReactionUsers(reaction) : new Set();
    }));
    const pages = reportPages(reportGroups(composition, responses));
    for (const [n, description] of pages.entries()) {
        const title = 'RAPPORT DE CONVOCATION' + (pages.length > 1 ? ` · ${n + 1}/${pages.length}` : '');
        const payload = { embeds: [embed(title, description)], allowedMentions: { parse: [] } };
        if (followUp || n > 0) {
            await i.followUp({ ...payload, flags: MessageFlags.Ephemeral });
        } else {
            await i.editReply(payload);
        }
    }
}

// Une seule publication simultanée par serveur, pour protéger les rôles partagés.
const publishing = require('../core/compoLock');
function lineupFor(formation, initial) {
    const posts = m.formations[formation].split(' ');
    const oldPosts = initial && m.formations[initial.formation]?.split(' ');
    return posts.map(post => oldPosts ? initial.ids[oldPosts.indexOf(post)] || null : null);
}
function assignPlayer(ids, position, id) {
    const previousPosition = ids.findIndex((value, n) => value === id && n !== position);
    if (previousPosition !== -1) ids[previousPosition] = ids[position] || null;
    ids[position] = id;
}

async function editSession(i, options) {
    const { team, formation, existing, photo, roleId, mentionId, everyone, copy, targetChannel, availabilityHint } = options;
    const baseline = store.get(i.guildId).compos[team];
    const posts = m.formations[formation].split(' ');
    const ids = lineupFor(formation, existing || copy);
    const session = require('../core/sessionCenter');
    const draftOwner = i.user.id;
    const draftScope = { formation, messageId: baseline?.messageId || null, compoAt: baseline?.at || null,
        editing: Boolean(existing), channelId: (targetChannel || i.channel)?.id || null };
    function matchingDraft() {
        const draft = session.getDraft(i.guildId, team, draftOwner);
        if (!draft || Date.now() - draft.at > 7 * 86400000 || !Array.isArray(draft.ids) || draft.ids.length !== posts.length) return null;
        return Object.keys(draftScope).every(key => draft[key] === draftScope[key]) ? draft : null;
    }
    const effectiveRole = roleId || baseline?.roleId || i.guild.roles.cache.find(r => r.name.toLowerCase() === 'convoqué')?.id;
    if (!effectiveRole) throw Error('Crée le rôle Convoqué ou sélectionne-le avec l’option convoque.');
    if (everyone && !i.memberPermissions.has(PermissionFlagsBits.MentionEveryone)) throw Error('Permission MentionEveryone requise.');
    if (mentionId) {
        const role = await i.guild.roles.fetch(mentionId);
        if (!role || (!role.mentionable && !i.memberPermissions.has(PermissionFlagsBits.MentionEveryone))) throw Error('Ce rôle ne peut pas être mentionné.');
    }
    const role = await i.guild.roles.fetch(effectiveRole);
    if (!m.safeReward(i.guild, role)) throw Error('Le rôle Convoqué doit être modifiable et sans permission privilégiée.');

            const prefix = `compo:${i.id}:`;
            let position = 0;
            let busy = false;
            let finished = false;
            const title = 'COMPOSITION • ' + formationLabel(formation);

            // Le sélecteur natif Discord recherche les membres sans charger tout le serveur.
            function payload(note = '') {
                const description = posts.map((p, n) =>
                    `${n === position ? '▶ ' : ''}**${p}** · ${ids[n] ? `<@${ids[n]}>` : 'IA / poste libre'}`
                ).join('\n');
                const select = new UserSelectMenuBuilder()
                    .setCustomId(prefix + 'select:' + position)
                    .setPlaceholder(`Joueur / échange — ${posts[position]}`)
                    .setMinValues(1).setMaxValues(1);
                const draft = matchingDraft();
                const buttons = new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId(prefix + 'prev').setLabel('Précédent').setStyle(ButtonStyle.Secondary).setDisabled(position === 0),
                    new ButtonBuilder().setCustomId(prefix + 'next').setLabel('Suivant / passer').setStyle(ButtonStyle.Secondary).setDisabled(position === posts.length - 1),
                    new ButtonBuilder().setCustomId(prefix + 'clear').setLabel('Retirer').setStyle(ButtonStyle.Secondary).setDisabled(!ids[position]),
                    new ButtonBuilder().setCustomId(prefix + 'publish').setLabel('Publier').setStyle(ButtonStyle.Success).setDisabled(!ids.some(Boolean)),
                    new ButtonBuilder().setCustomId(prefix + 'cancel').setLabel('Annuler').setStyle(ButtonStyle.Danger)
                );
                return {
                    embeds: [embed(title, `${description}\n\n**${ids.filter(Boolean).length}/${posts.length} joueurs**\nChoisis un poste directement. Sélectionner un joueur déjà placé échange les deux postes.${availabilityHint ? '\n\n**Disponibilités (instantané)**\n' + String(availabilityHint).slice(0,1000) : ''}${note ? '\n' + note : ''}`)],
                    components: require('../core/componentRows').checkedRows([
                        new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
                            .setCustomId(prefix + 'position').setPlaceholder('Accéder directement à un poste')
                            .addOptions(posts.map((p, n) => ({ label: `${p} — ${ids[n] ? 'Attribué' : 'IA'}`, value: String(n), default: n === position })))),
                        new ActionRowBuilder().addComponents(select), buttons,
                        new ActionRowBuilder().addComponents(
                            new ButtonBuilder().setCustomId(prefix + 'resumeDraft').setLabel('Reprendre brouillon').setStyle(ButtonStyle.Secondary).setDisabled(!draft),
                            new ButtonBuilder().setCustomId(prefix + 'forgetDraft').setLabel('Effacer brouillon').setStyle(ButtonStyle.Secondary).setDisabled(!session.getDraft(i.guildId, team, draftOwner))
                        )
                    ]),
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
                        await i.editReply({ embeds: [embed(title, 'Éditeur fermé. Le brouillon reste disponible pendant 7 jours.')], components: [] });
                        finished = true;
                        collector.stop('cancelled');
                        return;
                    }
                    if (action === 'publish') {
                        const selected = ids.filter(Boolean);
                        if (!selected.length || new Set(selected).size !== selected.length) throw Error('Sélectionne au moins un joueur, sans doublon.');
                        // Vérification individuelle uniquement, sans requête globale opcode 8.
                        for (const id of selected) {
                            const member = await i.guild.members.fetch({ user: id, force: true });
                            if (member.user.bot) throw Error('Un bot ne peut pas figurer dans la composition.');
                        }
                        m.teamId(i.guildId, team === 'principal' ? null : team);
                        if (publishing.has(i.guildId)) throw Error('Une publication est déjà en cours.');
                        publishing.add(i.guildId);
                        try {
                            const current = store.get(i.guildId).compos[team];
                            const today=session.local().date;
                            if(session.getSession(i.guildId,team,today)?.closedAt)throw Error('La session du jour est clôturée. Publie la prochaine composition à la date de sa session.');
                            if(existing&&require('../core/convocationCleanup').isClosedVersion(store.get(i.guildId),team,current))throw Error('Cette composition est archivée. Crée une nouvelle composition.');
                            if (JSON.stringify(current) !== JSON.stringify(baseline)) throw Error('La composition a changé. Relance la commande.');
                            const channel = targetChannel || i.channel;
                            if (!channel.permissionsFor(c.member)?.has(PermissionFlagsBits.ViewChannel) || !channel.permissionsFor(c.member)?.has(PermissionFlagsBits.SendMessages)) throw Error('Salon de publication inaccessible.');
                            const permissions = channel.permissionsFor(i.guild.members.me);
                            for (const permission of [PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AddReactions, PermissionFlagsBits.ReadMessageHistory]) {
                                if (!permissions?.has(permission)) throw Error('Permissions de publication ou de réactions insuffisantes.');
                            }
                            if (photo && !permissions.has(PermissionFlagsBits.AttachFiles)) throw Error('Permission Joindre des fichiers requise.');
                            if (everyone && !permissions.has(PermissionFlagsBits.MentionEveryone)) throw Error('PrimeBot ne peut pas mentionner everyone.');
                            const content = everyone ? '@everyone' : mentionId ? `<@&${mentionId}>` : '';
                            const schedule = require('../core/sessionCenter').config(i.guildId, team);
                            const hour = value => value.replace(':', 'h');
                            const official = {
                                embeds: [embed('COMPOSITION OFFICIELLE', [
                                    `📋 Merci de valider avant **${hour(schedule.confirm)}**`,
                                    `🎙️ RDV à **${hour(schedule.meeting)} en voc**`,
                                    `⏱️ Fin prévue : **${hour(schedule.end)} max** (susceptible de changer selon les événements)`,
                                    `⚽ Formation : **${formationLabel(formation)}**`,
                                    '',
                                    ...posts.map((p, n) => `**${p} :** ${ids[n] ? `<@${ids[n]}>` : 'IA'}`),
                                    '',
                                    '**Réponse à la convocation**',
                                    '✅ Présent · ❌ Absent · 🎽 Remplaçant'
                                ].join('\n'))],
                                components: publishedButtons(),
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
                                session.archiveComposition(g, team, current, g.compos[team], c.user.id);
                                if (g.session35?.drafts) delete g.session35.drafts['draft:' + team + ':' + draftOwner];
                            });
                            require("../core/primeAudit").log(i.guildId, c.user.id, existing ? "compo.edit" : "compo.publish", team, { count: selected.length });
                            const failures = [];
                            for (const emoji of ['✅', '❌', '🎽']) {
                                try { await published.react(emoji); } catch (e) { failures.push('Réaction ' + emoji); console.error('[COMPO]', e); }
                            }
                            for (const id of selected) {
                                try { const member = await i.guild.members.fetch(id); await member.roles.add(effectiveRole, 'Convocation PRIME'); }
                                catch (e) { failures.push('Attribution ' + id); console.error('[COMPO]', e); }
                            }
                            if (current?.roleId) {
                                for (const id of current.ids.filter(Boolean)) {
                                    if (require('../core/convocationCleanup').needed(store.get(i.guildId),current.roleId,id)) continue;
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
                    if (action === 'resumeDraft') {
                        const draft = matchingDraft();
                        if (!draft) throw Error('Brouillon expiré ou incompatible avec cette composition.');
                        if (new Set(draft.ids.filter(Boolean)).size !== draft.ids.filter(Boolean).length) throw Error('Brouillon invalide.');
                        ids.splice(0, ids.length, ...draft.ids);
                        position = Math.min(posts.length - 1, Math.max(0, Number(draft.position) || 0));
                    } else if (action === 'forgetDraft') {
                        session.clearDraft(i.guildId, team, draftOwner);
                    } else if (action === 'position') {
                        const n = Number(c.values[0]);
                        if (!Number.isInteger(n) || n < 0 || n >= posts.length) throw Error('Poste invalide.');
                        position = n;
                    }
                    else if (action === 'prev') position = Math.max(0, position - 1);
                    else if (action === 'next') position = Math.min(posts.length - 1, position + 1);
                    else if (action === 'clear') ids[position] = null;
                    else if (action.startsWith('select:')) {
                        if (action !== 'select:' + position) throw Error('Ce sélecteur a expiré. Réessaie.');
                        const id = c.values[0];
                        const valid = await m.members(i.guild, [id]);
                        if (valid.length !== 1) throw Error('Sélectionne un membre humain du serveur.');
                        assignPlayer(ids, position, id);
                        if (position < posts.length - 1) position++;
                    }
                    if (action === 'resumeDraft' || action === 'clear' || action.startsWith('select:')) {
                        session.saveDraft(i.guildId, team, draftOwner, { ...draftScope, ids: [...ids], position });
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
                if (!finished && !busy) i.editReply({ embeds: [embed(title, 'Session expirée. Relance /compo avec la même formation, équipe et salon pour reprendre ton brouillon.')], components: [] }).catch(console.error);
            });
}

// Réutilisation des assistants depuis le centre PRIME, sans simuler une commande slash.
module.exports.editSession = editSession;
module.exports.report = report;
module.exports.formationLabel = formationLabel;
module.exports.lineupFor = lineupFor;
module.exports.assignPlayer = assignPlayer;

// Fonctions pures testables sans connexion à Discord.
module.exports.reportGroups = reportGroups;
module.exports.reportPages = reportPages;
