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
    '4231': 'GK DG DCG DCD DD MDCG MDCD MOG MOC MOD BU',
    '343': 'GK DCG DC DCD MG MDCG MDCD MD AG BU AD',
    '352': 'GK DCG DC DCD MG MDCG MDCD MD MOC BUG BUD',
    '3142': 'GK DCG DC DCD MDC MG MCG MCD MD BUG BUD',
    '343d': 'GK DCG DC DCD MDC MG MD MOC AG BU AD',
    '41212': 'GK DG DCG DCD DD MDC MG MD MOC BUG BUD',
    '41212n': 'GK DG DCG DCD DD MDC MCG MCD MOC BUG BUD',
    '4141': 'GK DG DCG DCD DD MDC MG MCG MCD MD BU',
    '4222': 'GK DG DCG DCD DD MDCG MDCD MOG MOD BUG BUD',
    '4231w': 'GK DG DCG DCD DD MDCG MDCD MG MOC MD BU',
    '424': 'GK DG DCG DCD DD MCG MCD AG BUG BUD AD',
    '4312': 'GK DG DCG DCD DD MCG MC MCD MOC BUG BUD',
    '4321': 'GK DG DCG DCD DD MCG MC MCD ATG ATD BU',
    '433h': 'GK DG DCG DCD DD MCG MC MCD AG BU AD',
    '433a': 'GK DG DCG DCD DD MCG MCD MOC AG BU AD',
    '433d': 'GK DG DCG DCD DD MDCG MDCD MC AG BU AD',
    '433f': 'GK DG DCG DCD DD MDC MCG MCD AG AT AD',
    '4411': 'GK DG DCG DCD DD MG MCG MCD MD AT BU',
    '442': 'GK DG DCG DCD DD MG MCG MCD MD BUG BUD',
    '442h': 'GK DG DCG DCD DD MG MDCG MDCD MD BUG BUD',
    '451': 'GK DG DCG DCD DD MG MC MD MOG MOD BU',
    '451f': 'GK DG DCG DCD DD MG MCG MC MCD MD BU',
    '5212': 'GK DLG DCG DC DCD DLD MCG MCD MOC BUG BUD',
    '523': 'GK DLG DCG DC DCD DLD MCG MCD AG BU AD',
    '532': 'GK DLG DCG DC DCD DLD MCG MC MCD BUG BUD',
    '541': 'GK DLG DCG DC DCD DLD MG MCG MCD MD BU'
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
    for (const id of new Set(candidates.filter(Boolean))) {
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
    if (p.closed) {
        const { counts } = store.results(p);
        const scores = [...new Set(Object.values(counts).filter(count => count > 0))]
            .sort((a, b) => b - a);
        const medals = ['🥇 1️⃣', '🥈 2️⃣', '🥉 3️⃣'];
        const podium = medals.map((medal, index) => {
            const score = scores[index];
            if (score === undefined) return `${medal} —`;
            const players = p.candidates.filter(id => counts[id] === score);
            return `${medal} ${players.map(id => `<@${id}>`).join(' · ')} — ${score} vote${score > 1 ? 's' : ''}`;
        });
        const sessionDate = new Intl.DateTimeFormat('fr-FR', {
            timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric'
        }).format(new Date(p.started || Number((BigInt(p.id) >> 22n) + 1420070400000n)));
        return embed(`Session du ${sessionDate}`, [
            '**MVP de la soirée**',
            '',
            ...podium,
            '',
            scores.length ? '**Félicitations à vous !**' : 'Aucun vote enregistré.'
        ].join('\n'));
    }
    const description = `Vote anonyme et modifiable jusqu’à la clôture · Clôture <t:${Math.floor(p.ends / 1000)}:R>\n${p.candidates.length} candidats · résultats à la clôture`;
    return embed('MVP • PLAYER OF THE NIGHT', description + '\n\n' + p.candidates.map(id => `<@${id}>`).join('\n'));
}
// Le rapport ne révèle jamais l'association votant / candidat.
function liveReport(p) {
    const { counts } = store.results(p);
    const ranked = [...p.candidates].sort((a, b) => counts[b] - counts[a]);
    const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
    const expired = Boolean(p.closed) || Date.now() >= p.ends;
    const lines = ranked.map((id, index) => {
        const rank = ranked.findIndex(other => counts[other] === counts[id]) + 1;
        const percent = total ? (100 * counts[id] / total).toFixed(1).replace('.', ',') : '0';
        return `${rank}. <@${id}> — **${counts[id]}** vote(s) · ${percent} %`;
    });
    return embed('MVP • RAPPORT STAFF', [
        `**État :** ${expired ? 'Terminé' : 'En cours'}`,
        `**Clôture :** <t:${Math.floor(p.ends / 1000)}:F>`,
        `**Votes enregistrés :** ${total}`,
        `**Candidats :** ${p.candidates.length}`,
        ...(!p.voterRole ? [`**Participation :** ${total}/${p.candidates.length}`] : []),
        '', '**Classement provisoire**', ...lines,
        '', expired ? 'Résultat définitif.' : 'Les joueurs peuvent modifier leur vote jusqu’à l’échéance.'
    ].join('\n')).setTimestamp();
}
function reportControls(p) {
    return [new ActionRowBuilder().addComponents(new ButtonBuilder()
        .setCustomId(`mvp3:refreshReport:${p.id}`).setLabel('Actualiser le rapport')
        .setStyle(ButtonStyle.Primary))];
}
function canVote(i, p) {
    if (!p.voterRole) return p.candidates.includes(i.user.id);
    return i.member?.roles?.cache?.has(p.voterRole) || (Array.isArray(i.member?.roles) && i.member.roles.includes(p.voterRole));
}
function controls(p, guild) {
    if (p.closed)
        return [];
    return require('./componentRows').checkedRows([
        new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`mvp3:vote:${p.id}`).setPlaceholder('Choisir ton MVP').addOptions(p.candidates.map(id => ({ label: String(p.names?.[id] || id).slice(0, 100), value: id })))),
        new ActionRowBuilder().addComponents(new ButtonBuilder()
            .setCustomId(`mvp3:report:${p.id}`)
            .setLabel('Rapport MVP • Staff')
            .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId(`mvp3:myVote:${p.id}`).setLabel('Mon vote').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId(`mvp3:withdraw:${p.id}`).setLabel('Annuler mon vote').setStyle(ButtonStyle.Secondary))
    ]);
}
async function launch(i, candidates, team, duration, {singleDay=null}={}) {
    const cfg = store.get(i.guildId).config;
    if (!Number.isInteger(duration) || duration < 1 || duration > 1440)
        throw Error('Durée invalide (1 à 1440 minutes).');
    if (!authorized(i))
        throw Error('Accès réservé au staff.');
    if (cfg.enabled === false)
        throw Error('Module MVP désactivé.');
    candidates = await members(i.guild, candidates);
    if (candidates.length < 2 || candidates.length > 25)
        throw Error('Il faut entre 2 et 25 candidats humains.');
    const channel = await i.guild.channels.fetch(cfg.voteChannel || i.channelId);
    if (!channel?.isTextBased() || typeof channel.send !== 'function' || !channel.permissionsFor(i.member)?.has('ViewChannel') || !channel.permissionsFor(i.member)?.has('SendMessages'))
        throw Error('Salon de vote invalide.');
    const p = { id: i.id, team, candidates, names: Object.fromEntries(candidates.map(id => [id, i.guild.members.cache.get(id)?.displayName || id])), votes: {}, started: Date.now(), ends: Date.now() + duration * 60000, channel: channel.id, voterRole: cfg.voterRole || null, resultChannel: cfg.resultChannel || null, rewardRole: cfg.rewardRole || null };
    // La réservation du scrutin se fait synchroniquement, après les appels réseau.
    // Les lancements rapides concurrents ne peuvent donc pas créer deux votes pour la même soirée.
    store.change(i.guildId, g => {
        if(singleDay){
            const session=require('./sessionCenter');
            if(session.local().date!==singleDay||session.getSession(i.guildId,team,singleDay)?.closedAt)throw Error('Session terminée ou date changée.');
            if(Object.values(g.polls||{}).some(p=>String(p.team)===String(team)&&Number.isFinite(p.started)&&session.local(p.started).date===singleDay))throw Error('Un scrutin existe déjà pour cette journée.');
        }
        g.polls[p.id] = p;
    });
    try {
        const msg = await channel.send({ embeds: [card(p)], components: controls(p), allowedMentions: quiet, nonce: p.id, enforceNonce: true });
        store.change(i.guildId, g => { g.polls[p.id].message = msg.id; });
        require("./primeAudit").log(i.guildId, i.user.id, "mvp.launch", p.id, { team, duration, candidates: candidates.length });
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
            throw Error('Scrutin inconnu.'); if (!p.closed && Date.now() < p.ends) throw Error('Le scrutin doit rester ouvert jusqu’à son échéance.'); p.closed ||= p.ends; return p; });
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
            if (!store.get(i.guildId).config.voteChannel) throw Error('Configure un salon de votes avant de lancer un MVP depuis PRIME.');
            const compo = store.get(i.guildId).compos[team];
            if (!compo) throw Error('Aucune composition enregistrée pour cette équipe.');
            const response = await i.reply({
                embeds: [embed('MVP • CONFIRMATION', compo.ids.filter(Boolean).map(id => `<@${id}>`).join('\n'))],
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
            require('./primeAudit').log(i.guildId, i.user.id, 'config.mvp', i.guildId);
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
        if (!p) throw Error('Scrutin introuvable.');
        // Le rapport privé peut être rafraîchi depuis un autre message que le sondage.
        if (action === 'refreshReport') {
            if (!authorized(i)) throw Error('Rapport réservé au staff.');
            await i.update({ embeds: [liveReport(p)], components: reportControls(p), allowedMentions: quiet });
            return true;
        }
        if (!i.message || p.message !== i.message.id) throw Error('Scrutin introuvable.');
        if (action === 'report') {
            if (!authorized(i))
                throw Error('Rapport réservé au staff.');
            await i.reply({
                embeds: [liveReport(p)],
                components: reportControls(p),
                allowedMentions: quiet,
                flags: MessageFlags.Ephemeral
            });
            return true;
        }
        if (action === 'myVote' || action === 'withdraw') {
            if (!canVote(i, p) && !Object.hasOwn(p.votes, i.user.id)) throw Error('Tu ne fais pas partie des votants autorisés.');
            if (action === 'myVote') {
                const candidate = p.votes[i.user.id];
                await i.reply({ content: candidate ? `Ton choix actuel : <@${candidate}>.` : 'Tu n’as pas encore voté.', flags: MessageFlags.Ephemeral, allowedMentions: quiet });
            } else {
                const removed = store.withdraw(i.guildId, id, i.user.id);
                await i.reply({ content: removed ? 'Vote retiré. Tu peux voter de nouveau jusqu’à la clôture.' : 'Aucun vote à retirer.', flags: MessageFlags.Ephemeral });
            }
            return true;
        }
        if (action === 'close') {
            if (!authorized(i))
                throw Error('Clôture réservée au staff.');
            if (!p.closed && Date.now() < p.ends) throw Error('Le scrutin reste ouvert jusqu’à son échéance.');
            await i.deferReply({ flags: MessageFlags.Ephemeral });
            await close(i.guild, id);
            await i.editReply('Scrutin clôturé.');
        }
        else if (action === 'vote') {
            if (!canVote(i, p))
                throw Error('Tu ne fais pas partie des votants autorisés.');
            const status = store.vote(i.guildId, id, i.user.id, i.values[0]);
            const content = status === 'changed' ? 'Vote modifié anonymement.' : status === 'unchanged' ? 'Ton choix est inchangé.' : 'Vote enregistré anonymement.';
            await i.reply({ content: `${content} Tu peux modifier ton choix jusqu’à <t:${Math.floor(p.ends / 1000)}:F>.`, flags: MessageFlags.Ephemeral });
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
module.exports = { safeReward, formations, teamId, ids, members, launch, handle, start, card, quiet, liveReport, reportControls };
