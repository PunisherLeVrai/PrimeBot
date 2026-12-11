// PRIME CENTER : accueil sans données sensibles, assistants staff privés et indépendants.
// Aucun état de navigation partagé entre deux membres du staff. Les boutons de l'accueil
// sont traités globalement et restent utilisables après un redémarrage du bot.
const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
    ChannelSelectMenuBuilder, ChannelType, UserSelectMenuBuilder, RoleSelectMenuBuilder,
    MessageFlags, PermissionFlagsBits
} = require('discord.js');
const { checkedRows } = require('./componentRows');
const { authorized, reject } = require('./staffTools');
const { embed, safe } = require('./primeTheme');
const { systems, DAYS } = require('./primeReminder');
const { liveStatus, mentionList, sendLiveReminder } = require('./primeLive');
const store = require('./mvpStore');
const mvp = require('./mvp');
const { fetchMembers } = require('./memberService');
const { log } = require('./primeAudit');
const quiet = { parse: [] };
const ephemeral = MessageFlags.Ephemeral;
const activeAssistants = new Set();

function button(id, label, style = ButtonStyle.Secondary, disabled = false) {
    return new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled);
}
function row(...components) { return new ActionRowBuilder().addComponents(...components); }
function link(url, label) { return new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(label); }
function messageUrl(guild, channel, message) { return `https://discord.com/channels/${guild}/${channel}/${message}`; }
function today() {
    const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'Europe/Paris' }).format(new Date());
    return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(weekday);
}
function home() {
    return {
        embeds: [embed('PRIME CENTER • DASHBOARD', 'Le centre de commande du staff.\nChoisis une rubrique pour ouvrir ton propre assistant. Les données internes et confirmations restent privées.\n\nLes boutons de cet accueil restent utilisables après redémarrage.')],
        components: checkedRows([
            row(button('simp:staff', 'Ma soirée', ButtonStyle.Primary), button('cc:effectif', 'Mon effectif')),
            row(button('simp:club', 'Mon club'), button('fluid:system', 'Administration')),
            row(button('dash:automation','Automatisations'),button('dash:install','Installer les tableaux de bord'))
        ]), allowedMentions: quiet
    };
}
async function open(i) {
    if (!authorized(i)) return reject(i);
    // Le message partagé ne contient ni effectif, ni rapport, ni configuration.
    if (!require("./staffVisibility").isStaffChannel(i.channel, i.guild)) {
        return i.reply({ ...home(), flags: ephemeral });
    }
    return i.reply(home());
}
function sessionTeams(guildId) { return systems(guildId).map(t => ({ ...t, id: String(t.id) })); }
function teamName(t) { return safe(t.nom || t.name || t.id, 80); }
function getCompo(guildId, team) { return store.get(guildId).compos[team]; }
function polls(guildId, team) {
    return Object.values(store.get(guildId).polls).filter(p => String(p.team) === team && !p.closed && p.ends > Date.now() && p.message).sort((a, b) => a.ends - b.ends);
}
function resolveTeam(guildId, key) {
    const team = sessionTeams(guildId).find(t => t.id === key);
    if (!team) throw Error('Équipe supprimée ou non configurée. Rouvre PRIME.');
    return team;
}
async function checkedChannel(i, id, write = false) {
    const channel = await i.guild.channels.fetch(id);
    if (!channel?.isTextBased() || !channel.permissionsFor(i.member)?.has(PermissionFlagsBits.ViewChannel) ||
        (write && (!channel.permissionsFor(i.member)?.has(PermissionFlagsBits.SendMessages) || typeof channel.send !== 'function'))) {
        throw Error('Salon inaccessible ou non autorisé.');
    }
    return channel;
}
function compoKey(guildId, team) {
    // Compatibilité avec les anciens serveurs sans système d'équipe explicite.
    return team === 'default' && !require('./staffTools').teams(guildId).length ? mvp.teamId(guildId) : team;
}

// Les assistants temporaires ne sont jamais partagés ; les boutons de l'accueil, eux, sont permanents.
async function assistant(i, initialView, initialTeam) {
    if(!authorized(i))return reject(i);
    const initialTeams = sessionTeams(i.guildId);
    if (!initialTeams.length) throw Error('Aucune équipe configurée.');
    const prefix = `fluidSession:${i.id}:`;
    const id = action => prefix + action;
    const saved=require('./simplicity').preferred(i,'s',initialTeams);
    const chosen=initialTeams.find(t=>t.id===initialTeam)||saved||initialTeams[0];
    const state = { team: chosen.id, day: today(), view: initialView, teamPage: Math.floor(initialTeams.indexOf(chosen)/25), pollPage: 0, formation: null, channel: null, copy: false, candidates: [], source: 'compo', delivery: 'salon', duration: store.get(i.guildId).config.duration || 30, preview: null };
    let busy = false, transferred = false;
    const currentTeam = () => resolveTeam(i.guildId, state.team);
    const key = () => compoKey(i.guildId, state.team);
    const go = view => { state.view = view; state.preview = null; };
    function select(action, placeholder, options) {
        return row(new StringSelectMenuBuilder().setCustomId(id(action)).setPlaceholder(placeholder).addOptions(options));
    }
    function teamRows() {
        const list = sessionTeams(i.guildId);
        const last = Math.max(0, Math.ceil(list.length / 25) - 1);
        state.teamPage = Math.min(state.teamPage, last);
        const rows = [select('team', 'Choisir une équipe', list.slice(state.teamPage * 25, state.teamPage * 25 + 25).map(t => ({ label: teamName(t), value: t.id, default: t.id === state.team })))];
        if (last) rows.push(row(button(id('teamPrev'), 'Équipes ◀', ButtonStyle.Secondary, state.teamPage === 0), button(id('teamNext'), 'Équipes ▶', ButtonStyle.Secondary, state.teamPage === last)));
        return rows;
    }
    const back = () => row(button(id('session'), 'Semaine'), button(id('mvp'), 'MVP'), button('simp:staff','Session du jour'), button(id('close'), 'Fermer'));
    function payload(note = '') {
        const team = currentTeam();
        const composition = getCompo(i.guildId, key());
        let title, description, components;
        if (state.view === 'session') {
            title = 'SESSION • ' + teamName(team);
            description = `**${DAYS[state.day] || 'Aujourd’hui'}**\nDisponibilités : ${team.dispoMessageIds?.[state.day] ? 'message configuré' : 'à configurer'}\nComposition : ${composition ? `${composition.ids.filter(Boolean).length}/11 joueurs · <t:${Math.floor(composition.at / 1000)}:R>` : 'aucune'}\nMVP actifs : ${polls(i.guildId, key()).length}`;
            components = [...teamRows(), select('day', 'Jour de la semaine', DAYS.map((label, n) => ({ label, value: String(n), default: state.day === n }))), row(button(id('dispo'), 'Rapport disponibilités', ButtonStyle.Primary), button(id('reminder'), 'Rappel'), button(id('compositions'), 'Compositions'), button(id('sessionReport'), 'Bilan du jour')), back()];
        } else if (state.view === 'compositions') {
            title = 'COMPOSITIONS • ' + teamName(team);
            description = composition ? `Dernière composition : **${require('../commands/compo').formationLabel(composition.formation)}** · ${composition.ids.filter(Boolean).length}/11\n<t:${Math.floor(composition.at / 1000)}:F>` : 'Aucune composition enregistrée.';
            const actions = [button(id('newCompo'), 'Nouvelle', ButtonStyle.Success), button(id('copyCompo'), 'Dupliquer', ButtonStyle.Secondary, !composition), button(id('editCompo'), 'Modifier', ButtonStyle.Secondary, !composition), button(id('compoReport'), 'Rapport', ButtonStyle.Primary, !composition)];
            components = [row(...actions), ...(composition?.messageId ? [row(link(messageUrl(i.guildId, composition.channelId, composition.messageId), 'Ouvrir la publication / photo'))] : []), back()];
        } else if (state.view === 'formation') {
            title = 'COMPO • Nouvelle composition';
            description = `Équipe : **${teamName(team)}**\n${state.copy ? 'Dupliquer les postes communs de la dernière composition.' : 'Créer une composition vierge.'}\nFormation : **${state.formation ? require('../commands/compo').formationLabel(state.formation) : 'à choisir'}**\nSalon : ${state.channel ? `<#${state.channel}>` : 'à choisir'}\nPour une notification ou une photo initiale, utilise /compo ; la photo peut aussi être modifiée après publication.`;
            const formations = Object.keys(mvp.formations);
            components = [
                ...[formations.slice(0, 15), formations.slice(15)].map((values, n) => select('formation' + n, `Formations ${n + 1}/2`, values.map(value => ({ label: require('../commands/compo').formationLabel(value), value, default: value === state.formation })))),
                row(new ChannelSelectMenuBuilder().setCustomId(id('channel')).setPlaceholder('Salon de publication').setChannelTypes(ChannelType.GuildText).setMinValues(1).setMaxValues(1)),
                row(button(id('startCompo'), 'Ouvrir l’éditeur', ButtonStyle.Success, !state.formation || !state.channel), button(id('compositions'), 'Retour'))
            ];
        } else if (state.view === 'dispo' || state.view === 'reminder') {
            title = (state.view === 'dispo' ? 'DISPONIBILITÉS' : 'RAPPEL') + ' • ' + teamName(team);
            const r = state.preview;
            description = `**${DAYS[state.day]}**\n` + (r ? `**${r.total} joueurs attendus** · ${r.yes.length} disponibles · ${r.no.length} indisponibles · ${r.missing.length} sans réponse · ${r.conflicting.length} multiples · ${r.outside?.length||0} hors effectif\n\n✅ Présents\n${mentionList(r.yes, 20)}\n\n❌ Absents\n${mentionList(r.no, 20)}\n\n⏳ Sans réponse\n${mentionList(r.missing, 20)}\n\n⚠️ Réponses multiples\n${mentionList(r.conflicting, 20)}\n\n[Message Discord](${r.message.url})` : 'Actualise pour lire les réponses Discord.');
            components = [select('day','Jour',DAYS.map((label,n)=>({label,value:String(n),default:state.day===n}))),row(button(id('refreshDispo'), 'Actualiser', ButtonStyle.Primary), button(id('session'), 'Semaine'), button('simp:staff','Session du jour'))];
            if(state.view==='dispo')components.push(row(button(id('reminder'),'Relancer les sans-réponse')));
            if (state.view === 'reminder') {
                components.unshift(select('delivery', 'Mode de rappel', [{ label: 'Salon', value: 'salon' }, { label: 'Messages privés', value: 'mp' }, { label: 'Salon + MP', value: 'both' }].map(x => ({ ...x, default: state.delivery === x.value }))));
                components.push(row(button(id('confirmReminder'), 'Confirmer l’envoi', ButtonStyle.Danger, !r?.missing.length)));
                description += '\n\nSeuls les joueurs sans réponse seront relancés, après un nouveau contrôle.';
            }
        } else if (state.view === 'mvp') {
            const active = polls(i.guildId, key());
            const last = Math.max(0, Math.ceil(active.length / 25) - 1);
            state.pollPage = Math.min(state.pollPage, last);
            title = 'MVP • ' + teamName(team);
            description = `**${active.length} scrutin(s) en cours**\nDurée par défaut : ${store.get(i.guildId).config.duration || 30} min\nLe classement provisoire reste privé.`;
            components = [...teamRows(), row(button(id('newMvp'), 'Lancer un MVP', ButtonStyle.Success), button(id('ranking'), 'Classement'), button(id('history'), 'Historique'))];
            if (active.length) components.push(select('poll', 'Consulter un scrutin en cours', active.slice(state.pollPage * 25, state.pollPage * 25 + 25).map(p => ({ label: `${p.candidates.length} candidats • ${new Date(p.ends).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' })}`, value: p.id, description: `${Object.keys(p.votes).length} vote(s)` }))));
            // Au plus cinq rangées ; navigation par pages pour les équipes ou les scrutins.
            const nav = [button(id('session'), 'Semaine'), button('simp:staff','Session du jour'), button(id('close'), 'Fermer')];
            if (last) nav.push(button(id('pollPrev'), 'Votes ◀', ButtonStyle.Secondary, state.pollPage === 0), button(id('pollNext'), 'Votes ▶', ButtonStyle.Secondary, state.pollPage === last));
            components.push(row(...nav));
        } else if (state.view === 'newMvp') {
            title = 'MVP • Lancement';
            const cfg = store.get(i.guildId).config;
            description = `Équipe : **${teamName(team)}**\nSource : **${state.source}**\nDurée : **${state.duration} min**\nSalon : ${cfg.voteChannel ? `<#${cfg.voteChannel}>` : 'non configuré (configure le salon dans /setup ou /config_mvp)'}\n${state.candidates.length} candidat(s) : ${state.candidates.map(id => `<@${id}>`).join(' · ') || 'aucun'}\n\nLe vote restera ouvert pendant toute la durée.`;
            components = [select('source', 'Source des candidats', [{ label: 'Dernière composition', value: 'compo' }, { label: 'Sélection des membres', value: 'manuel' }, { label: 'Rôle Discord', value: 'role' }].map(x => ({ ...x, default: x.value === state.source })))];
            if (state.source === 'manuel') components.push(row(new UserSelectMenuBuilder().setCustomId(id('candidates')).setPlaceholder('Choisir les candidats (2–25)').setMinValues(2).setMaxValues(25)));
            if (state.source === 'role') components.push(row(new RoleSelectMenuBuilder().setCustomId(id('candidateRole')).setPlaceholder('Choisir un rôle joueur').setMinValues(1).setMaxValues(1)));
            components.push(select('duration', 'Durée du vote', [...new Set([5, 10, 15, 20, 30, 45, 60, 90, 120, state.duration])].sort((a,b) => a-b).map(n => ({ label: `${n} minute(s)`, value: String(n), default: n === state.duration }))));
            components.push(row(button(id('publishMvp'), 'Publier le vote', ButtonStyle.Success, state.candidates.length < 2 || state.candidates.length > 25 || !cfg.voteChannel), button(id('mvp'), 'Retour')));
        } else {
            title = 'MVP • ' + teamName(team);
            const rows = state.view === 'ranking' ? store.ranking(i.guildId, 0, key()).slice(0, 40).map(([id,n], j) => `**${j+1}.** <@${id}> · ${n} MVP`) : Object.values(store.get(i.guildId).polls).filter(p => p.closed && String(p.team) === key()).sort((a,b) => b.closed-a.closed).slice(0, 15).map(p => `<t:${Math.floor(p.closed/1000)}:d> · ${store.results(p).winners.map(id => `<@${id}>`).join(' / ') || 'Aucun vote'}`);
            description = rows.join('\n') || 'Aucune donnée.';
            components = [back()];
        }
        return { embeds: [embed(title, description + (note ? `\n\n${safe(note, 350)}` : '')).setTimestamp()], components:checkedRows(components), allowedMentions: quiet };
    }
    if(initialView==='quickCompo') {
        // Le dernier salon et la dernière formation sont des préférences, jamais une composition préremplie.
        await i.deferReply({flags:ephemeral});
        const previous=getCompo(i.guildId,key());
        const defaults=require('./oneTouch').compositionDefaults(previous,mvp.formations);
        state.formation=defaults.formation; state.channel=defaults.channel;
        let note='';
        try {
            if(!state.formation||!state.channel)throw Error('Choisis la formation et le salon pour la première publication.');
            const channel=await checkedChannel(i,state.channel,true);
            const session=require('./sessionCenter'),current=session.sameDayCompo(i.guildId,key(),session.local().date);
            // Ne pas republier une composition existante ; ouvrir son éditeur.
            if(current&&(current.messageId!==previous.messageId||current.at!==previous.at))throw Error('La composition a changé. Réessaie.');
            let availabilityHint='Disponibilités non vérifiées.';
            try {
                const team=currentTeam();
                await checkedChannel(i,team.disposChannelId);
                const r=await liveStatus(i.guild,team,state.day);
                const available=r.expectedYes||r.yes; availabilityHint=available.length+' joueur(s) disponibles de l’effectif : '+mentionList(available,20);
            } catch {}
            if(JSON.stringify(getCompo(i.guildId,key()))!==JSON.stringify(previous))throw Error('La composition a changé. Réessaie.');
            await require('../commands/compo').editSession(i,{team:key(),formation:state.formation,targetChannel:channel,existing:current||undefined,roleId:previous?.roleId,availabilityHint});
            return;
        }catch(error){note=String(error.message);go('formation');await i.editReply(payload(note));}
    } else if(initialView==='quickMvp') {
        await i.deferReply({flags:ephemeral});
        const session=require('./sessionCenter'),date=session.local().date;
        const c=session.sameDayCompo(i.guildId,key(),date);
        const pollsForDay=Object.values(store.get(i.guildId).polls||{}).filter(p=>String(p.team)===key()&&Number.isFinite(p.started)&&session.local(p.started).date===date);
        if(pollsForDay.length){go('mvp');await i.editReply(payload('Un scrutin existe déjà pour cette date.'));}
        else if(!c){go('mvp');await i.editReply(payload('Aucune composition du jour vérifiée.'));}
        else {
            try{
                await checkedChannel(i,c.channelId);
                state.candidates=[...new Set(c.ids.filter(Boolean))];state.source='compo';
                state.quickDate=date;go('newMvp');await i.editReply(payload());
            }catch(error){go('mvp');await i.editReply(payload(String(error.message)));}
        }
    } else if(initialView==='dispo') {
        await i.deferReply({flags:ephemeral});
        let note='';
        try { const system=currentTeam(); await checkedChannel(i,system.disposChannelId); state.preview=await liveStatus(i.guild,system,state.day); } catch(error) { note=String(error.message); }
        await i.editReply(payload(note));
    } else await i.reply({ ...payload(), flags: ephemeral });
    const message = await i.fetchReply();
    activeAssistants.add(i.id);
    const collector = message.createMessageComponentCollector({ filter: c => c.customId.startsWith(prefix), time: 12 * 60 * 1000 });
    collector.on('collect', async c => {
        if (c.user.id !== i.user.id || !authorized(c)) return reject(c).catch(console.error);
        if (busy) return c.reply({ content: 'Une action est déjà en cours.', flags: ephemeral }).catch(console.error);
        busy = true;
        try {
            await c.deferUpdate();
            const action = c.customId.slice(prefix.length);
            const selected = c.values?.[0];
            // Refuser une action issue d'une ancienne page ou d'un double clic tardif.
            const validActions = {
                session: ['team','teamPrev','teamNext','day','dispo','reminder','compositions','sessionReport','session','mvp','close'],
                compositions: ['newCompo','copyCompo','editCompo','compoReport','session','mvp','close'],
                formation: ['formation0','formation1','channel','startCompo','compositions'],
                dispo: ['refreshDispo','session','reminder','day'],
                reminder: ['refreshDispo','session','delivery','confirmReminder','day'],
                mvp: ['team','teamPrev','teamNext','pollPrev','pollNext','newMvp','ranking','history','poll','session','close'],
                newMvp: ['source','candidates','candidateRole','duration','publishMvp','mvp'],
                ranking: ['session','mvp','close'], history: ['session','mvp','close']
            };
            if (!validActions[state.view]?.includes(action)) throw Error('Action expirée : utilise les boutons actuels.');
            if (action === 'close') { await c.editReply({ content: 'Panneau fermé.', embeds: [], components: [] }); transferred = true; collector.stop('closed'); return; }
            if (action === 'team') { resolveTeam(i.guildId, selected); state.team = selected; require('./simplicity').remember(c,'s',currentTeam()); state.pollPage = 0; state.preview = null; }
            else if (action === 'teamPrev') state.teamPage = Math.max(0, state.teamPage - 1);
            else if (action === 'teamNext') state.teamPage++;
            else if (action === 'pollPrev') state.pollPage = Math.max(0, state.pollPage - 1);
            else if (action === 'pollNext') state.pollPage++;
            else if (action === 'day') { const day = Number(selected); if (!Number.isInteger(day) || day < 0 || day > 6) throw Error('Jour invalide.'); state.day = day; state.preview = null; if(['dispo','reminder'].includes(state.view)){ const system=currentTeam(); await checkedChannel(c,system.disposChannelId); state.preview=await liveStatus(i.guild,system,day); } }
            else if (['session', 'mvp', 'compositions', 'ranking', 'history'].includes(action)) go(action);
            else if (['dispo', 'reminder', 'refreshDispo'].includes(action)) {
                if (action !== 'refreshDispo') go(action);
                state.preview = null;
                const system = currentTeam();
                await checkedChannel(c, system.disposChannelId);
                state.preview = await liveStatus(i.guild, system, state.day);
            } else if (action === 'sessionReport') {
                // Le bilan journalier est distinct des messages hebdomadaires de disponibilités.
                const session = require('./sessionCenter');
                const date = session.local().date;
                const payload = await require('../commands/session').reportPayload(c, currentTeam(), key(), date);
                await c.followUp({ ...payload, flags: ephemeral }); return;
            } else if (action === 'delivery') { if (!['salon','mp','both'].includes(selected)) throw Error('Mode invalide.'); state.delivery = selected; }
            else if (action === 'confirmReminder') {
                if (state.view !== 'reminder' || !state.preview) throw Error('Actualise le rapport avant l’envoi.');
                state.preview = null;
                const system = currentTeam();
                await checkedChannel(c, system.disposChannelId, state.delivery !== 'mp');
                const fresh = await liveStatus(i.guild, system, state.day);
                const sent = await sendLiveReminder(fresh, state.delivery);
                log(i.guildId, c.user.id, 'reminder.live', state.team, { day: state.day, sent: sent.sent, failed: sent.failed });
                go('session'); await c.editReply(payload(`Rappel terminé : ${sent.sent} envoi(s), ${sent.failed} échec(s) MP.`)); return;
            } else if (action === 'newCompo' || action === 'copyCompo') {
                const previous = getCompo(i.guildId, key());
                state.copy = action === 'copyCompo';
                const defaults=require('./oneTouch').compositionDefaults(previous,mvp.formations);
                state.formation = defaults.formation;
                state.channel = defaults.channel;
                go('formation');
            } else if (action === 'formation0' || action === 'formation1') {
                if (!Object.hasOwn(mvp.formations, selected)) throw Error('Formation invalide.'); state.formation = selected;
            } else if (action === 'channel') { await checkedChannel(c, selected, true); state.channel = selected; }
            else if (action === 'startCompo' || action === 'editCompo') {
                if (state.view !== (action === 'startCompo' ? 'formation' : 'compositions')) throw Error('Action expirée.');
                const previous = getCompo(i.guildId, key());
                if (action === 'editCompo' && !previous) throw Error('Composition introuvable.');
                const channel = await checkedChannel(c, action === 'editCompo' ? previous.channelId : state.channel, true);
                const formation = action === 'editCompo' ? previous.formation : state.formation;
                if (!Object.hasOwn(mvp.formations, formation)) throw Error('Formation invalide.');
                await require('../commands/compo').editSession(c, { team: key(), formation, targetChannel: channel, existing: action === 'editCompo' ? previous : undefined, copy: action === 'startCompo' && state.copy ? previous : undefined, roleId: previous?.roleId });
                transferred = true; collector.stop('editor'); return;
            } else if (action === 'compoReport') {
                if (state.view !== 'compositions') throw Error('Action expirée.');
                const previous = getCompo(i.guildId, key()); if (!previous) throw Error('Composition introuvable.');
                await require('../commands/compo').report(c, previous, { followUp: true }); return;
            } else if (action === 'poll') {
                const p = polls(i.guildId, key()).find(p => p.id === selected);
                if (!p) throw Error('Scrutin terminé ou introuvable.');
                await c.followUp({ embeds: [mvp.liveReport(p)], components: mvp.reportControls(p), flags: ephemeral, allowedMentions: quiet }); return;
            } else if (action === 'newMvp') {
                go('newMvp'); state.quickDate=null; state.source = 'compo'; state.candidates = getCompo(i.guildId, key())?.ids.filter(Boolean) || []; state.duration = store.get(i.guildId).config.duration || 30;
            } else if (action === 'source') {
                if (!['compo','manuel','role'].includes(selected)) throw Error('Source invalide.');
                state.source = selected; state.candidates = selected === 'compo' ? getCompo(i.guildId, key())?.ids.filter(Boolean) || [] : [];
            } else if (action === 'candidates') { state.candidates = await mvp.members(i.guild, c.values); }
            else if (action === 'candidateRole') {
                if (selected === i.guildId) throw Error('Choisis un rôle joueur.');
                const role = await i.guild.roles.fetch(selected); if (!role) throw Error('Rôle introuvable.');
                const all = await fetchMembers(i.guild); state.candidates = [...all.values()].filter(member => !member.user.bot && member.roles.cache.has(role.id)).map(member => member.id);
            } else if (action === 'duration') { const n = Number(selected); if (!Number.isInteger(n) || n < 1 || n > 1440) throw Error('Durée invalide.'); state.duration = n; }
            else if (action === 'publishMvp') {
                if (state.view !== 'newMvp') throw Error('Action expirée.');
                const cfg = store.get(i.guildId).config;
                if (!cfg.voteChannel) throw Error('Configure un salon de votes avant de publier depuis PRIME.');
                await checkedChannel(c, cfg.voteChannel, true);
                if(state.quickDate) {
                    const session=require('./sessionCenter');
                    if(session.local().date!==state.quickDate||session.getSession(i.guildId,key(),state.quickDate)?.closedAt)throw Error('Session terminée ou date changée.');
                    if(Object.values(store.get(i.guildId).polls||{}).some(p=>String(p.team)===key()&&Number.isFinite(p.started)&&session.local(p.started).date===state.quickDate))throw Error('Un scrutin existe déjà aujourd’hui.');
                    if(state.source==='compo'&&!session.sameDayCompo(i.guildId,key(),state.quickDate))throw Error('Composition du jour introuvable.');
                }
                const current = state.source === 'compo' ? getCompo(i.guildId, key())?.ids.filter(Boolean) || [] : state.candidates;
                if (JSON.stringify(current) !== JSON.stringify(state.candidates)) throw Error('La composition a changé. Relance le choix des candidats.');
                const url = await mvp.launch(c, current, key(), state.duration, {singleDay:state.quickDate||null});
                go('mvp'); await c.editReply(payload(`Scrutin publié : ${url}`)); return;
            } else throw Error('Action inconnue.');
            await c.editReply(payload());
        } catch (error) {
            console.error('[PRIME][FLUIDITY]', error);
            try { await c.editReply(payload(String(error.message))); }
            catch { await c.followUp({ content: 'Impossible d’effectuer cette action. Rouvre PRIME.', flags: ephemeral }).catch(() => {}); }
        } finally {
            busy = false;
            if (collector.ended && !transferred) await i.editReply({ components: [] }).catch(() => {});
        }
    });
    collector.on('end', () => {
        activeAssistants.delete(i.id);
        if (!transferred && !busy) i.editReply({ components: [] }).catch(() => {});
    });
}
async function handle(i) {
    if (i.isMessageComponent?.() && i.customId.startsWith('fluidSession:')) {
        if (activeAssistants.has(i.customId.split(':')[1])) return false;
        await i.reply({ content: 'Cet assistant a expiré. Rouvre PRIME depuis /prime.', flags: ephemeral });
        return true;
    }
    if (!i.isButton() || !i.customId.startsWith('fluid:')) return false;
    if (!authorized(i)) { await reject(i); return true; }
    const action = i.customId.split(':')[1];
    if (action === 'session' || action === 'mvp') await assistant(i, action);
    else if (action === 'roster') await require('../commands/prime').openTools(i);
    else if (action === 'setup') await require('../commands/setup').execute(i, { privateMode: true });
    else if (action === 'control') await require('../commands/control').open(i);
    else if (action === 'system') await i.reply({ embeds: [embed('PRIME • SYSTÈME', `Latence WebSocket : **${Math.round(i.client.ws.ping)} ms**\nCommandes chargées : **${i.client.commands.size}**\nLes outils restent soumis aux permissions habituelles.`)], components:[row(button('fluid:export','Exporter la configuration'),button('fluid:health','État de santé'),button('fluid:diagnostic','Diagnostic')),row(button('fluid:exportClub','Export activité / complet'),button('fluid:control','Journal staff')),row(button('fluid:help','Aide'),button('simp:staff','Ma soirée'),button('dash:install','Tableaux de bord'))], flags:ephemeral, allowedMentions:quiet });
    else if (action === 'exportClub') await require('../commands/export_club').open(i);
    else if (action === 'export') await require('../commands/export_config').execute(i);
    else if (action === 'health') await require('../commands/health').execute(i);
    else if (action === 'diagnostic') await require('../commands/diagnostic').execute(i);
    else if (action === 'help') await i.reply({ embeds: [embed('PRIME • AIDE', '**Session du jour** : équipe mémorisée, disponibilités, convocations, composition, vocal, déclarations et bilan. Les joueurs disposent de /moi.\n**MVP** : lancement, votes actifs, historique.\n**Effectif** : annuaire, discipline, pseudos et rapports.\n**Configuration** : paramètres existants.\nLes commandes slash restent disponibles. Les assistants privés expirent ; ouvre-les à nouveau depuis PRIME.')], flags: ephemeral });
    else await i.reply({ content: 'Action inconnue.', flags: ephemeral });
    return true;
}
module.exports = { open, handle, today, compoKey, openAssistant: assistant, homePayload: home };
