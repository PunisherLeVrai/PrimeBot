const { ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const store = require('./mvpStore');
const { authorized, teams } = require('./staffTools');
const { embed } = require('./primeTheme');
const quiet = { parse: [] };
// Le rôle de récompense ne doit jamais être un rôle de staff.
const { getGuildConfig } = require('./guildConfig');
function safeReward(guild, role) {
    const cfg = getGuildConfig(guild.id);
    return role && role.id !== guild.id && !role.managed && role.editable && role.permissions.bitfield === 0n && !(cfg?.staffRoleIds || []).includes(role.id);
}
const formations = {
    '3412': 'GK DCG DC DCD MG MDCG MDCD MD MOC BUG BUD',
    '3421': 'GK DCG DC DCD MG MDCG MDCD MD MOG MOD BU',
    '4213': 'GK DG DCG DCD DD MDCG MDCD MOC AG BU AD',
    '433': 'GK DG DCG DCD DD MDC MCG MCD AG BU AD',
    '4231': 'GK DG DCG DCD DD MDCG MDCD MOG MOC MOD BU'
};
function teamId(guild, id) {
    const list = teams(guild);
    if (!id)
        return list[0]?.id || 'principal';
    if (!list.some(t => t.id === id))
        throw Error('Équipe inconnue : utilise son identifiant /setup.');
    return id;
}
function ids(text) { return [...new Set([...String(text).matchAll(/<@!?(\d{17,20})>/g)].map(m => m[1]))]; }
async function members(guild, candidates) {
    const valid = [];
    for (const id of new Set(candidates)) {
        try {
            const member = guild.members.cache.get(id) || await guild.members.fetch(id);
            if (!member.user.bot) valid.push(id);
        } catch (error) {
            if (Number(error.code) !== 10007) throw error;
        }
    }
    return valid;
}
function card(p) {
    const r = store.results(p);
    const description = p.closed ? (r.winners.length ? `**${r.winners.length > 1 ? 'Égalité' : 'MVP'} :** ${r.winners.map(id => `<@${id}>`).join(' · ')}` : 'Aucun vote enregistré.') : `Vote anonyme · Clôture <t:${Math.floor(p.ends / 1000)}:R>\n${p.candidates.length} candidats · ${Object.keys(p.votes).length} votes`;
    return embed(p.closed ? 'MVP • RÉSULTATS' : 'MVP • PLAYER OF THE NIGHT', description + '\n\n' + p.candidates.map(id => `<@${id}>${p.closed ? ` — ${r.counts[id]} vote(s)` : ''}`).join('\n'));
}
function controls(p, guild) {
    if (p.closed)
        return [];
    return [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`mvp3:vote:${p.id}`).setPlaceholder('Choisir ton MVP').addOptions(p.candidates.map(id => ({ label: p.names[id].slice(0, 100), value: id })))), new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`mvp3:close:${p.id}`).setLabel('Clôturer (staff)').setStyle(ButtonStyle.Secondary))];
}
async function launch(i, candidates, team, duration) {
    const cfg = store.get(i.guildId).config;
    if (!authorized(i))
        throw Error('Accès réservé au staff.');
    if (cfg.enabled === false)
        throw Error('Module MVP désactivé.');
    candidates = await members(i.guild, candidates);
    if (candidates.length < 2 || candidates.length > 25)
        throw Error('Il faut entre 2 et 25 candidats humains.');
    const channel = await i.guild.channels.fetch(cfg.voteChannel || i.channelId);
    if (!channel?.isTextBased() || typeof channel.send !== 'function')
        throw Error('Salon de vote invalide.');
    const p = { id: i.id, team, candidates, names: Object.fromEntries(candidates.map(id => [id, i.guild.members.cache.get(id).displayName])), votes: {}, ends: Date.now() + duration * 60000, channel: channel.id, voterRole: cfg.voterRole || null, resultChannel: cfg.resultChannel || null, rewardRole: cfg.rewardRole || null };
    store.change(i.guildId, g => { g.polls[p.id] = p; });
    try {
        const msg = await channel.send({ embeds: [card(p)], components: controls(p), allowedMentions: quiet });
        store.change(i.guildId, g => { g.polls[p.id].message = msg.id; });
        return msg.url;
    }
    catch (e) {
        store.change(i.guildId, g => { delete g.polls[p.id]; });
        throw e;
    }
}
const locks = new Set();
async function close(guild, id) {
    const key = `${guild.id}:${id}`;
    if (locks.has(key))
        return;
    locks.add(key);
    try {
        const p = store.change(guild.id, g => { const p = g.polls[id]; if (!p)
            throw Error('Scrutin inconnu.'); p.closed ||= Date.now(); return p; });
        if (p.published)
            return;
        const channel = await guild.channels.fetch(p.channel);
        if (!p.message)
            throw Error('Message de vote introuvable.');
        const msg = await channel.messages.fetch(p.message);
        await msg.edit({ embeds: [card(p)], components: [], allowedMentions: quiet });
        if (p.rewardRole && safeReward(guild, guild.roles.cache.get(p.rewardRole)))
            for (const winner of store.results(p).winners) {
                const member = await guild.members.fetch(winner);
                await member.roles.add(p.rewardRole, 'MVP PRIME').catch(e => console.error('[MVP][ROLE]', e));
            }
        if (p.resultChannel && p.resultChannel !== p.channel && !p.resultMessage) {
            const dest = await guild.channels.fetch(p.resultChannel);
            const result = await dest.send({ embeds: [card(p)], allowedMentions: quiet, nonce: p.id, enforceNonce: true });
            store.change(guild.id, g => { g.polls[id].resultMessage = result.id; });
        }
        store.change(guild.id, g => { g.polls[id].published = true; });
    }
    finally {
        locks.delete(key);
    }
}
async function handle(i) {
    if (!i.inGuild() || !(i.isMessageComponent() || i.isModalSubmit()) || !i.customId.startsWith('mvp3:'))
        return false;
    try {
        const [, action, id] = i.customId.split(':');
        // Lancement depuis PRIME : aperçu privé puis confirmation explicite.
        if (action === 'launch') {
            if (!authorized(i)) throw Error('Accès réservé au staff.');
            const team = teamId(i.guildId);
            const compo = store.get(i.guildId).compos[team];
            if (!compo) throw Error('Aucune composition enregistrée pour cette équipe.');
            const response = await i.reply({
                embeds: [embed('MVP • CONFIRMATION', compo.ids.map(id => `<@${id}>`).join('\n'))],
                components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`mvpConfirm:${i.id}`).setLabel('Confirmer le lancement').setStyle(ButtonStyle.Success))],
                flags: MessageFlags.Ephemeral, fetchReply: true, allowedMentions: quiet,
            });
            try {
                const click = await response.awaitMessageComponent({time: 60000, filter: x => x.user.id === i.user.id && x.customId === `mvpConfirm:${i.id}`});
                await click.deferUpdate();
                if (!authorized(click)) throw Error('Accès réservé au staff.');
                const url = await launch(click, compo.ids, team, store.get(i.guildId).config.duration || 30);
                await click.editReply({content: `Vote publié : ${url}`, embeds: [], components: []});
            } catch (error) {
                await i.editReply({content: String(error.message).slice(0,300), embeds: [], components: []});
            }
            return true;
        }
        if (action === 'settings') {
            if (!i.memberPermissions?.has('Administrator'))
                throw Error('Administrateur requis.');
            const { ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
            const cfg = store.get(i.guildId).config;
            const fields = [
                ['enabled', 'Actif : oui / non', cfg.enabled === false ? 'non' : 'oui'],
                ['duration', 'Durée en minutes (1 à 1440)', String(cfg.duration || 30)],
                ['voteChannel', 'ID salon votes (vide = salon courant)', cfg.voteChannel || ''],
                ['resultChannel', 'ID salon résultats (facultatif)', cfg.resultChannel || ''],
                ['voterRole', 'ID rôle votants (vide = candidats)', cfg.voterRole || ''],
            ];
            await i.showModal(new ModalBuilder().setCustomId('mvp3:save:settings').setTitle('Configuration MVP').addComponents(...fields.map(([key, label, value]) => {
                const input = new TextInputBuilder().setCustomId(key).setLabel(label).setStyle(TextInputStyle.Short).setRequired(key === 'enabled' || key === 'duration');
                if (value)
                    input.setValue(value);
                return new ActionRowBuilder().addComponents(input);
            })));
            return true;
        }
        if (action === 'save' && i.isModalSubmit()) {
            if (!i.memberPermissions?.has('Administrator'))
                throw Error('Administrateur requis.');
            await i.deferReply({ flags: MessageFlags.Ephemeral });
            const value = key => i.fields.getTextInputValue(key).trim();
            const enabled = value('enabled').toLowerCase();
            const duration = Number(value('duration'));
            if (!['oui', 'non'].includes(enabled) || !Number.isInteger(duration) || duration < 1 || duration > 1440)
                throw Error('Paramètres invalides.');
            const voteChannel = value('voteChannel');
            const resultChannel = value('resultChannel');
            const voterRole = value('voterRole');
            for (const channelId of [voteChannel, resultChannel].filter(Boolean)) {
                const channel = await i.guild.channels.fetch(channelId);
                if (!channel?.isTextBased() || typeof channel.send !== 'function')
                    throw Error('Salon invalide.');
            }
            if (voterRole && !(await i.guild.roles.fetch(voterRole)))
                throw Error('Rôle invalide.');
            store.change(i.guildId, g => Object.assign(g.config, { enabled: enabled === 'oui', duration, voteChannel, resultChannel, voterRole }));
            await i.editReply('Configuration MVP enregistrée.');
            return true;
        }
        if (action === 'dashboard') {
            if (!authorized(i))
                throw Error('Accès réservé au staff.');
            const rows = store.ranking(i.guildId);
            await i.reply({ embeds: [embed('COMPÉTITION • MVP', rows.slice(0, 20).map(([id, n]) => `<@${id}> · ${n} MVP`).join('\n') || 'Aucun MVP enregistré.')], components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('mvp3:settings:open').setLabel('Configuration').setStyle(ButtonStyle.Secondary))], allowedMentions: quiet, flags: MessageFlags.Ephemeral });
            return true;
        }
        const p = store.get(i.guildId).polls[id];
        if (!p || p.message !== i.message.id)
            throw Error('Scrutin introuvable.');
        if (action === 'close') {
            if (!authorized(i))
                throw Error('Clôture réservée au staff.');
            await i.deferReply({ flags: MessageFlags.Ephemeral });
            await close(i.guild, id);
            await i.editReply('Scrutin clôturé.');
        }
        else if (action === 'vote') {
            if (p.voterRole ? !i.member.roles.cache.has(p.voterRole) : !p.candidates.includes(i.user.id))
                throw Error('Tu ne fais pas partie des votants autorisés.');
            store.vote(i.guildId, id, i.user.id, i.values[0]);
            await i.reply({ content: 'Vote enregistré anonymement.', flags: MessageFlags.Ephemeral });
        }
    }
    catch (e) {
        const content = String(e.message).slice(0, 300);
        if (i.deferred)
            await i.editReply(content);
        else if (!i.replied)
            await i.reply({ content, flags: MessageFlags.Ephemeral });
    }
    return true;
}
function start(client) {
    let busy = false;
    async function tick() {
        if (busy)
            return;
        busy = true;
        try {
            for (const guild of client.guilds.cache.values())
                for (const p of Object.values(store.get(guild.id).polls))
                    if (!p.published && p.message && (!p.retryAt || p.retryAt <= Date.now()) && (p.closed || p.ends <= Date.now()))
                        await close(guild, p.id).catch(e => {
                            console.error('[MVP][CLOSE]', e);
                            store.change(guild.id, g => { g.polls[p.id].retryAt = Date.now() + 300000; });
                        });
        }
        finally {
            busy = false;
        }
    }
    const run = () => tick().catch(e => console.error('[MVP]', e));
    run();
    setInterval(run, 15000).unref();
}
module.exports = { safeReward, formations, teamId, ids, members, launch, handle, start, card, quiet };
