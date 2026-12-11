// SESSION 3.5 — état persistant, isolé par serveur, équipe et date de Paris.
// Extension du stockage MVP existant : les sauvegardes CONTROL couvrent ces données.
const store = require('./mvpStore');
const { systems } = require('./primeReminder');
const { teams } = require('./staffTools');
const { liveStatus } = require('./primeLive');
const { fetchReactionUsers } = require('./reactionService');
const { PermissionFlagsBits } = require('discord.js');

const zone = 'Europe/Paris';
const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
function local(now = Date.now()) {
    const p = Object.fromEntries(formatter.formatToParts(new Date(now)).map(x => [x.type, x.value]));
    return { date: p.year + '-' + p.month + '-' + p.day, time: p.hour + ':' + p.minute };
}
function dateKey(input, now = Date.now()) {
    const value = input || local(now).date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Error('Date attendue : AAAA-MM-JJ.');
    const d = new Date(value + 'T12:00:00Z');
    if (!Number.isFinite(+d) || d.toISOString().slice(0, 10) !== value) throw Error('Date invalide.');
    return value;
}
function clock(value) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw Error('Horaire attendu : HH:MM.');
    return value;
}
function resolveTeam(guildId, value) {
    const list = systems(guildId);
    const system = value ? list.find(t => String(t.id) === String(value)) : list[0];
    if (!system) throw Error('Équipe introuvable.');
    return { system, key: String(system.id) === 'default' && !teams(guildId).length ? 'principal' : String(system.id) };
}
function state(guildId) {
    return store.get(guildId).session35 || { config: {}, sessions: {}, declarations: {} };
}
function change(guildId, fn) {
    return store.change(guildId, guild => {
        const data = guild.session35 ||= { config: {}, sessions: {}, declarations: {} };
        return fn(data);
    });
}
const keyOf = (team, date) => date + '|' + team;
const draftKey = (team, userId) => 'draft:' + team + ':' + userId;
function getDraft(guildId, team, userId) {
    return state(guildId).drafts?.[draftKey(team, userId)] || null;
}
function saveDraft(guildId, team, userId, draft) {
    return change(guildId, d => {
        const drafts = d.drafts ||= {};
        const now = Date.now();
        // Un brouillon par membre et équipe, conservé sept jours sans activité.
        for (const [k,v] of Object.entries(drafts)) if (now - v.at > 7 * 86400000) delete drafts[k];
        drafts[draftKey(team, userId)] = { ...draft, at: now };
    });
}
function clearDraft(guildId, team, userId) {
    return change(guildId, d => { if (d.drafts) delete d.drafts[draftKey(team,userId)]; });
}
function history(guildId, team) {
    return state(guildId).compoHistory?.['team:' + team] || [];
}
// À appeler dans la même transaction synchrone que la publication de la compo.
function archiveComposition(guild, team, previous, current, actor) {
    const d = guild.session35 ||= { config: {}, sessions: {}, declarations: {} };
    const h = d.compoHistory ||= {};
    const list = h['team:' + team] ||= [];
    function add(c, by) {
        if (!c?.messageId || !Array.isArray(c.ids) || list.some(x => x.messageId === c.messageId && x.at === c.at)) return;
        list.unshift({ formation: c.formation, ids: [...c.ids], at: c.at, channelId: c.channelId, messageId: c.messageId, actor: by || null });
    }
    add(previous, null);
    add(current, actor);
    h['team:' + team] = list.slice(0,100);
}
function config(guildId, team) {
    const saved = state(guildId).config['team:' + team] || {};
    return { voiceChannel: null, meeting: '20:45', confirm: '19:45', end: '23:00', auto: false, autoOpen: false, autoArchive: false, voiceTracking: false, voiceGrace: 0, openDays: [1,2,3,4,5,7], openTime: '08:00', ...saved };
}
function configure(guildId, team, values) {
    for (const k of ['meeting', 'confirm', 'end', 'openTime']) if (values[k] != null) clock(values[k]);
    if(values.voiceGrace!==undefined&&(!Number.isInteger(values.voiceGrace)||values.voiceGrace<0||values.voiceGrace>30))throw Error('Tolérance de 0 à 30 minutes.');
    if(values.voiceTracking!==undefined&&typeof values.voiceTracking!=='boolean')throw Error('Suivi vocal invalide.');
    if (values.openDays !== undefined && (!Array.isArray(values.openDays) || !values.openDays.length || values.openDays.some(n=>!Number.isInteger(n)||n<1||n>7))) throw Error('Choisis au moins un jour entre 1 et 7.');
    if(values.openDays) values={...values,openDays:[...new Set(values.openDays)].sort((a,b)=>a-b)};
    return change(guildId, d => {
        const key = 'team:' + team;
        d.config[key] = { ...config(guildId, team), ...values };
        if ((d.config[key].auto || d.config[key].voiceTracking) && !d.config[key].voiceChannel) throw Error('Configure un salon vocal.');
        if (d.config[key].end < d.config[key].meeting) throw Error('La fin doit être après le rendez-vous (même journée).');
        if(d.config[key].autoOpen && d.config[key].openTime>d.config[key].end)throw Error('L’ouverture doit précéder la fin de session.');
        return d.config[key];
    });
}
function getSession(guildId, team, date) {
    return state(guildId).sessions[keyOf(team, date)] || null;
}
function open(guildId, team, date, actor, now = Date.now()) {
    return change(guildId, d => {
        const key = keyOf(team, date);
        if (d.sessions[key]) throw Error('Une session existe déjà pour cette date et cette équipe.');
        const record = { team, date, openedAt: now, openedBy: actor, voice: null, closedAt: null };
        d.sessions[key] = record;
        return record;
    });
}
function sameDayCompo(guildId, team, date) {
    const c = store.get(guildId).compos?.[team];
    if (!c?.messageId || !c.channelId || !Array.isArray(c.ids)) return null;
    // Le timestamp du message initial reste inchangé lorsqu'une compo est éditée.
    if (!/^\d{17,20}$/.test(c.messageId)) return null;
    const published = Number((BigInt(c.messageId) >> 22n) + 1420070400000n);
    return local(published).date === date ? c : null;
}
function classify(ids, reactions) {
    const players = new Set(ids.filter(Boolean));
    const union = new Set([...players, ...reactions.flatMap(set => [...set])]);
    const groups = { yes: [], no: [], substitute: [], missing: [], conflicting: [] };
    const labels = ['yes', 'no', 'substitute'];
    for (const id of union) {
        const matches = reactions.map((set, n) => set.has(id) ? n : -1).filter(n => n !== -1);
        groups[matches.length > 1 ? 'conflicting' : matches.length ? labels[matches[0]] : 'missing'].push(id);
    }
    return groups;
}
async function readable(guild, id, member) {
    const c = await guild.channels.fetch(id);
    if (!c || String(c.guildId) !== String(guild.id) || !c.permissionsFor(member)?.has(PermissionFlagsBits.ViewChannel)) {
        throw Error('Salon inaccessible.');
    }
    return c;
}
async function voiceSnapshot(guild, team, date, member, now = Date.now()) {
    if (!guild.available || !guild.client.isReady()) throw Error('État vocal non disponible.');
    const c = sameDayCompo(guild.id, team, date);
    if (!c) throw Error('Aucune composition publiée pour cette date.');
    if (!config(guild.id, team).voiceChannel) throw Error('Salon vocal non configuré.');
    await readable(guild,c.channelId,member);
    const channel = await readable(guild, config(guild.id, team).voiceChannel, member);
    if (!channel.isVoiceBased?.()) throw Error('Salon vocal invalide.');
    // Ne jamais réutiliser une composition modifiée pendant la lecture du salon.
    const current = sameDayCompo(guild.id, team, date);
    if (!current || current.messageId !== c.messageId || current.at !== c.at) throw Error('Composition modifiée : réessaie.');
    const result = { at: now, channelId: channel.id, messageId: c.messageId, compoAt: c.at, present: [], other: [], absent: [] };
    for (const id of new Set(c.ids.filter(Boolean))) {
        const voice = guild.voiceStates.cache.get(id)?.channelId;
        result[voice === channel.id ? 'present' : voice ? 'other' : 'absent'].push(id);
    }
    return result;
}
function saveVoice(guildId, team, date, snapshot, scheduled = false) {
    return change(guildId, d => {
        const record = d.sessions[keyOf(team, date)];
        if (!record || record.closedAt) throw Error('Session non ouverte ou terminée.');
        if (scheduled && !record.voiceScheduled) record.voiceScheduled = snapshot;
        if (!record.voice || snapshot.at >= record.voice.at) record.voice = snapshot;
        return record;
    });
}
function declare(guildId, team, date, id, userId, type, note, now = Date.now()) {
    if (!['retard','absence','prolongee','depart'].includes(type)) throw Error('Type de déclaration invalide.');
    return change(guildId, d => {
        if (Object.hasOwn(d.declarations, id)) throw Error('Déclaration déjà enregistrée.');
        const entry = { id, team, date, userId, type, note: String(note || '').slice(0, 350), at: now, status: 'pending' };
        d.declarations[id] = entry;
        return entry;
    });
}
function canWithdraw(guildId,team,entry,userId,now=Date.now()){
    return Boolean(entry&&entry.team===team&&entry.userId===userId&&['pending','accepted'].includes(entry.status)&&
        (entry.date>=local(now).date||Boolean(getSession(guildId,team,entry.date)))&&!getSession(guildId,team,entry.date)?.closedAt);
}
function withdraw(guildId,team,id,userId,now=Date.now()){
    return change(guildId,d=>{
        const entry=d.declarations[id];
        if(!entry||entry.team!==team||entry.userId!==userId)throw Error('Déclaration introuvable.');
        if(!canWithdraw(guildId,team,entry,userId,now))throw Error('Cette déclaration ne peut plus être retirée.');
        entry.previousStatus=entry.status;
        entry.status='withdrawn';entry.withdrawnAt=now;entry.withdrawnBy=userId;
        return entry;
    });
}
function declarations(guildId, team, date) {
    return Object.values(state(guildId).declarations).filter(d => d.team === team && d.date === date).sort((a,b) => b.at - a.at);
}
function decide(guildId, team, id, actor, status, now = Date.now(), reason = '') {
    if (!['accepted','refused'].includes(status)) throw Error('Décision invalide.');
    return change(guildId, d => {
        const entry = d.declarations[id];
        if (!entry || entry.team !== team) throw Error('Déclaration introuvable pour cette équipe.');
        if (entry.status !== 'pending') throw Error('Cette déclaration a déjà été traitée.');
        Object.assign(entry, { status, decidedBy: actor, decidedAt: now, decisionReason: String(reason||'').trim().slice(0,350) });
        return entry;
    });
}
function mvpSummary(guildId, team, date) {
    return Object.values(store.get(guildId).polls || {}).filter(p => String(p.team) === team && Number.isFinite(p.started) && local(p.started).date === date).map(p => {
        const closed = Boolean(p.closed && p.published);
        const counts = closed ? store.results(p).counts : {};
        const scores = [...new Set(Object.values(counts).filter(n => n > 0))].sort((a,b)=>b-a).slice(0,3);
        return { id: p.id, closed, ends: p.ends, channelId: p.resultChannel || p.channel,
            podium: scores.map(score => Object.keys(counts).filter(id => counts[id] === score)) };
    });
}
async function collect(guild, system, team, date, member, now = Date.now()) {
    const record = getSession(guild.id, team, date);
    if (record?.closedAt) return record.summary;
    const result = { date, team, at: now, config: config(guild.id, team), availability: null, composition: null, voice: null, declarations: {}, mvp: [], errors: [] };
    if (date === local(now).date) {
        try {
            await readable(guild, system.disposChannelId, member);
            const day = (new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7;
            const live = await liveStatus(guild, system, day);
            result.availability = { total: live.total, present: (live.expectedYes||live.yes).length, absent: (live.expectedNo||live.no).length, missing: live.missing.length, conflicting: (live.expectedConflicting||live.conflicting).length, respondents: live.yes.length+live.no.length+live.conflicting.length, outside: live.outside?.length||0, multipleAll:live.conflicting.length };
        } catch { result.errors.push('Disponibilités non vérifiables.'); }
    } else result.errors.push('Disponibilités en direct non consultées pour une autre date.');
    const c = sameDayCompo(guild.id, team, date);
    if (c) {
        try {
            const channel = await readable(guild, c.channelId, member);
            const msg = await channel.messages.fetch({ message: c.messageId, force: true });
            const reactions = [];
            for (const emoji of ['✅','❌','🎽']) {
                const reaction = msg.reactions.cache.find(r => r.emoji.name === emoji);
                reactions.push(reaction ? await fetchReactionUsers(reaction) : new Set());
            }
            const latest = sameDayCompo(guild.id, team, date);
            if (!latest || latest.messageId !== c.messageId || latest.at !== c.at) throw Error('Composition modifiée.');
            const groups = classify(c.ids, reactions);
            result.composition = { id: c.messageId, channelId: c.channelId, compoAt: c.at, formation: c.formation, roleId:c.roleId||null, players: [...new Set(c.ids.filter(Boolean))], groups };
            const saved = getSession(guild.id, team, date)?.voice;
            if (saved && saved.messageId === c.messageId && saved.compoAt === c.at) {
                try { await readable(guild, saved.channelId, member); result.voice = saved; }
                catch { result.errors.push('Contrôle vocal inaccessible.'); }
            } else if (saved) result.errors.push('Composition modifiée depuis le contrôle vocal.');
        } catch { result.errors.push('Réactions de composition non vérifiables.'); }
    }
    const tracking=getSession(guild.id,team,date)?.voiceTracking;
    if(tracking&&result.composition&&tracking.messageId===result.composition.id&&tracking.compoAt===result.composition.compoAt){
        try{
            await readable(guild,tracking.channelId,member);
            const v=require('./voiceControl').report(getSession(guild.id,team,date),result.config,now);
            result.voiceTracking={players:v.players.length,lastAt:v.lastAt,minutes:Math.floor(v.players.reduce((n,p)=>n+p.presentMs,0)/60000),observedLate:v.players.filter(p=>p.lateObserved).length,observedEarly:v.players.filter(p=>p.earlyObserved).length};
        }catch{/* Suivi V2 inaccessible : conserver uniquement le bilan existant. */}
    }
    const items = declarations(guild.id, team, date);
    for (const status of ['pending','accepted','refused','withdrawn']) result.declarations[status] = items.filter(d => d.status === status).length;
    result.mvp = mvpSummary(guild.id, team, date);
    return result;
}
function close(guildId, team, date, actor, summary, now = Date.now()) {
    return change(guildId, d => {
        const record = d.sessions[keyOf(team, date)];
        if (!record || record.closedAt) throw Error('Session non ouverte ou déjà terminée.');
        if (summary.date !== date || summary.team !== team) throw Error('Rapport incohérent.');
        if (summary.mvp.some(p => !p.closed) || mvpSummary(guildId,team,date).some(p=>!p.closed)) throw Error('Un scrutin MVP est encore en cours ou en attente de publication.');
        // Le job est enregistré dans la même transaction que la clôture. Aucune action Discord ici.
        const c=store.get(guildId).compos?.[team],current=sameDayCompo(guildId,team,date);
        if(current&&Object.hasOwn(summary,'composition')&&(!summary.composition||current.messageId!==summary.composition.id||current.at!==summary.composition.compoAt))throw Error('La composition a changé. Actualise le bilan.');
        if(Object.hasOwn(summary,'composition')&&require('./compoLock').has(guildId))throw Error('Une publication de composition est en cours. Réessaie.');
        if(c?.roleId&&summary.composition&&c.messageId===summary.composition.id&&c.at===summary.composition.compoAt){
            record.roleCleanup=require('./convocationCleanup').makeJob(guildId,team,date,summary,now);
        }
        Object.assign(record, { closedAt: now, closedBy: actor, summary });
        return record;
    });
}
// Ouverture programmée opt-in : une seule session par date et équipe ; jamais de réouverture.
function maybeOpenScheduled(guildId, actor, now=Date.now()) {
    const stamp=local(now);
    const day=(new Date(stamp.date+'T12:00:00Z').getUTCDay()+6)%7+1;
    let opened=0;
    for(const t of systems(guildId)) {
        const {key}=resolveTeam(guildId,String(t.id));
        const cfg=config(guildId,key);
        if(!cfg.autoOpen || !cfg.openDays.includes(day) || stamp.time<cfg.openTime || stamp.time>cfg.end || getSession(guildId,key,stamp.date))continue;
        open(guildId,key,stamp.date,actor,now);
        opened++;
    }
    return opened;
}
// Archivage automatique opt-in. Une erreur de lecture laisse la session ouverte.
const archiveAttempts = new Map();
async function maybeAutoArchive(guild, actor, now=Date.now()) {
    if(!guild.available||!guild.members.me||!guild.client.isReady())return 0;
    const {canAutoArchive}=require('./oneTouch');
    const stamp=local(now);
    let count=0;
    for(const t of systems(guild.id)) {
        const {key}=resolveTeam(guild.id,String(t.id));
        const cfg=config(guild.id,key), rec=getSession(guild.id,key,stamp.date);
        if(!cfg.autoArchive||!rec||rec.closedAt||stamp.time<cfg.end)continue;
        if(!sameDayCompo(guild.id,key,stamp.date)||declarations(guild.id,key,stamp.date).some(d=>d.status==='pending'))continue;
        const polls=mvpSummary(guild.id,key,stamp.date);
        if(!polls.length||polls.some(p=>!p.closed))continue;
        const attemptKey=guild.id+':'+key+':'+stamp.date;
        if(archiveAttempts.has(attemptKey)&&now-archiveAttempts.get(attemptKey)<300000)continue;
        archiveAttempts.set(attemptKey,now);
        for(const [k,v] of archiveAttempts)if(now-v>86400000)archiveAttempts.delete(k);
        try {
            const report=await collect(guild,t,key,stamp.date,guild.members.me,now);
            const fresh=config(guild.id,key), c=sameDayCompo(guild.id,key,stamp.date);
            // Revalider après les appels réseau. Ne pas clôturer une version de composition remplacée.
            if(local().date!==stamp.date||local().time<fresh.end||!canAutoArchive(report,fresh)||
                !c||c.messageId!==report.composition.id||c.at!==report.composition.compoAt||
                declarations(guild.id,key,stamp.date).some(d=>d.status==='pending'))continue;
            const currentPolls=mvpSummary(guild.id,key,stamp.date);
            if(!currentPolls.length||currentPolls.some(p=>!p.closed)||
                JSON.stringify(currentPolls)!==JSON.stringify(report.mvp))continue;
            if(fresh.voiceChannel&&report.voice?.channelId!==fresh.voiceChannel)continue;
            close(guild.id,key,stamp.date,actor,report);
            require('./primeAudit').log(guild.id,actor,'session.autoArchive',key,{date:stamp.date});
            count++;
        }catch(error){console.error('[SESSION][ARCHIVE]',guild.id,key,error.message);}
    }
    return count;
}
let running = false;
let timer;
function start(client) {
    if (timer) return;
    async function tick() {
        if (running || !client.isReady()) return;
        running = true;
        try {
            const timestamp=Date.now(), now = local(timestamp);
            for (const guild of client.guilds.cache.values()) {
                if (!guild.available || !guild.members.me) continue;
                try {
                    maybeOpenScheduled(guild.id,client.user.id,timestamp);
                    const data = state(guild.id);
                    for (const record of Object.values(data.sessions)) {
                        if (record.closedAt || record.date !== now.date || record.voiceScheduled) continue;
                        const cfg = config(guild.id, record.team);
                        if (!cfg.auto || now.time < cfg.meeting || now.time > cfg.end) continue;
                        try {
                            const snap = await voiceSnapshot(guild, record.team, record.date, guild.members.me);
                            saveVoice(guild.id, record.team, record.date, snap, true);
                        } catch (error) { console.error('[SESSION][VOICE]', guild.id, record.team, error.message); }
                    }
                    try{require('./voiceControl').sampleGuild(guild,Date.now());}catch(error){console.error('[VOCAL V2]',guild.id,error.message);}
                    await maybeAutoArchive(guild,client.user.id,timestamp);
                    try{await require('./trialCenter').notifyDue(guild,Date.now());}catch(error){console.error('[TEST CENTER][ALERT]',guild.id,error.message);}
                    try{await require('./convocationCleanup').run(guild);}catch(error){console.error('[SESSION][ROLE_CLEANUP]',guild.id,error.message);}
                    try{await require('./dashboardUI').refreshInstalled(guild);}catch(error){console.error('[DASHBOARD]',guild.id,error.message);}
                } catch (error) { console.error('[SESSION][VOICE]', guild.id, error.message); }
            }
        } finally { running = false; }
    }
    require('./voiceControl').start(client);
    // Une lecture par session, après le rendez-vous, uniquement si activation explicite.
    timer = setInterval(() => tick().catch(console.error), 60_000);
    timer.unref?.();
}
module.exports = { local, dateKey, clock, resolveTeam, state, config, configure, getSession, open, sameDayCompo, classify, voiceSnapshot, saveVoice, declare, declarations, decide, withdraw, canWithdraw, collect, close, start, getDraft, saveDraft, clearDraft, history, archiveComposition, maybeOpenScheduled, maybeAutoArchive };
