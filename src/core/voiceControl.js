// VOCAL CONTROL V2. Observations Discord uniquement, jamais d'audio.
// Les périodes hors ligne, les changements de composition et les interruptions restent inconnus.
const store=require('./mvpStore');
const {PermissionFlagsBits}=require('discord.js');
const {randomUUID}=require('node:crypto');
const session=require('./sessionCenter');
let epoch=randomUUID();
const maxGap=90000;
const maxEvents=120;
function interrupt(){epoch=randomUUID();}
function observation(previous, status, now, run, event=false){
    const p=previous?{...previous,events:[...previous.events]}:{first:null,last:null,lastLeave:null,joins:0,leaves:0,presentMs:0,unknownMs:0,events:[],status:null,lastAt:null,run:null};
    const delta=p.lastAt===null?0:Math.max(0,now-p.lastAt);
    const continuous=p.lastAt!==null&&p.run===run&&delta<=maxGap;
    if(p.lastAt!==null&&now<p.lastAt)return p;
    if(p.lastAt!==null&&!continuous){p.unknownMs+=delta;p.events.push({at:now,status:'gap'});}
    if(continuous&&p.status==='present'&&(status==='present'||event))p.presentMs+=delta;
    else if(continuous&&p.status!==status&&!event)p.unknownMs+=delta;
    if(status==='present'){
        if(p.first===null)p.first=now;
        p.last=now;
        if(continuous&&p.status!=='present'&&event)p.joins++;
    }
    if(continuous&&p.status==='present'&&status!=='present'&&event){p.leaves++;p.lastLeave=now;}
    if(p.status!==status||!continuous)p.events.push({at:now,status,source:event&&continuous?'event':'observation'});
    if(p.events.length>maxEvents){p.omitted=(p.omitted||0)+p.events.length-maxEvents;p.events=p.events.slice(-maxEvents);}
    Object.assign(p,{status,lastAt:now,run});
    return p;
}
function update(record,compo,channelId,states,now,run,event=false){
    const previous=record.voiceTracking;
    if(previous&&now<previous.lastAt)return previous;
    const v=previous?{...previous,players:{...previous.players}}:{startedAt:now,players:{},revisions:0};
    const revisionChanged=Boolean(previous&&(previous.compoAt!==compo.at||previous.messageId!==compo.messageId||previous.channelId!==channelId));
    if(revisionChanged)v.revisions++;
    const ids=[...new Set(compo.ids.filter(Boolean))];
    for(const id of ids){
        const p=v.players[id];
        const playerRun=run+':'+compo.messageId+':'+compo.at+':'+channelId;
        v.players[id]=observation(p,states[id]||'absent',now,playerRun,event&&!revisionChanged);
    }
    // Ne jamais prolonger artificiellement les durées des joueurs retirés du onze.
    v.roster=ids;v.lastAt=now;v.channelId=channelId;v.messageId=compo.messageId;v.compoAt=compo.at;v.compoChannelId=compo.channelId;
    v.sourceChannels=[...new Set([...(previous?.sourceChannels||[]),previous?.channelId,previous?.compoChannelId,channelId,compo.channelId].filter(Boolean))];
    record.voiceTracking=v;
    return v;
}
function readable(guild,id){
    const c=guild.channels.cache.get(id);
    return c&&String(c.guildId)===String(guild.id)&&!c.isThread?.()&&c.permissionsFor(guild.members.me)?.has(PermissionFlagsBits.ViewChannel)?c:null;
}
function sampleGuild(guild,now=Date.now(),eventUser=null){
    if(!guild?.available||!guild.client.isReady()||!guild.members.me)return 0;
    const stamp=session.local(now);
    let count=0;
    // Stockage synchrone, aucune requête globale de membres.
    const candidates=Object.values(session.state(guild.id).sessions||{}).filter(r=>r.date===stamp.date&&!r.closedAt);
    for(const record of candidates){
        const cfg=session.config(guild.id,record.team);
        if(!cfg.voiceTracking||!cfg.voiceChannel||stamp.time>cfg.end)continue;
        const c=session.sameDayCompo(guild.id,record.team,record.date);
        if(!c||!readable(guild,c.channelId)||!readable(guild,cfg.voiceChannel)?.isVoiceBased?.())continue;
        if(eventUser&&!c.ids.includes(eventUser))continue;
        const states=Object.fromEntries([...new Set(c.ids.filter(Boolean))].map(id=>{
            const ch=guild.voiceStates.cache.get(id)?.channelId;
            return [id,ch===cfg.voiceChannel?'present':ch?'other':'absent'];
        }));
        store.change(guild.id,g=>{
            const r=g.session35?.sessions?.[record.date+'|'+record.team];
            const latest=g.compos[record.team];
            if(!r||r.closedAt||!latest||latest.messageId!==c.messageId||latest.at!==c.at)return;
            // Une transition exacte n'est attribuée qu'au joueur dont Discord a envoyé l'événement.
            if(r.voiceTracking&&r.voiceTracking.lastAt>now)return;
            const v=update(r,c,cfg.voiceChannel,states,now,epoch,false);
            v.meeting=cfg.meeting;v.end=cfg.end;v.grace=cfg.voiceGrace||0;
            if(eventUser){
                // update() a déjà enregistré l'échantillon ; recalculer la transition du seul joueur concerné
                // à partir de l'état persistant antérieur, avant cette écriture.
                const p=record.voiceTracking?.players?.[eventUser];
                v.players[eventUser]=observation(p,states[eventUser],now,epoch+':'+c.messageId+':'+c.at+':'+cfg.voiceChannel,true);
            }
            count++;
        });
    }
    return count;
}
function report(record,cfg,now=Date.now(),includeAll=false){
    const v=record?.voiceTracking;
    if(!v)return null;
    const roster=v.roster||[],ids=includeAll?Object.keys(v.players||{}):roster;
    return {startedAt:v.startedAt,lastAt:v.lastAt,channelId:v.channelId,revisions:v.revisions,
        stale:!record.closedAt&&now-v.lastAt>maxGap,meeting:v.meeting||cfg.meeting,end:v.end||cfg.end,
        players:ids.map(id=>{
            const p=v.players[id],first=p.first,firstTime=first===null?null:session.local(first).time;
            const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5));
            const delta=firstTime===null?null:Math.max(0,minutes(firstTime)-minutes(v.meeting||cfg.meeting));
            const end=v.end||cfg.end,observedEnd=record.closedAt||now;
            const earlyObserved=Boolean(p.lastLeave&&p.status!=='present'&&session.local(p.lastLeave).date===record.date&&session.local(p.lastLeave).time<end&&(session.local(observedEnd).date>record.date||session.local(observedEnd).time>=end));
            return {id,inCurrentRoster:roster.includes(id),status:p.status,first,last:p.last,lastLeave:p.lastLeave,joins:p.joins,leaves:p.leaves,presentMs:p.presentMs,unknownMs:p.unknownMs,observedDelay:delta,lateObserved:delta!==null&&delta>(v.grace??cfg.voiceGrace??0),earlyObserved,events:p.events,omitted:p.omitted||0};
        })};
}
// Relance manuelle avec confirmation UI, réservation persistante anti-doublon et délai de 15 minutes.
async function remindMissing(i,team,date){
    if(!require('./staffTools').authorized(i))throw Error('Accès réservé au staff.');
    const now=Date.now();
    if(session.local(now).date!==date)throw Error('Date changée. Actualise le panneau.');
    const cfg=session.config(i.guildId,team),stamp=session.local(now);
    if(stamp.time<cfg.meeting||stamp.time>=cfg.end)throw Error('Les relances sont possibles du rendez-vous à la fin prévue.');
    const rec=session.getSession(i.guildId,team,date);
    if(!rec||rec.closedAt)throw Error('Session non ouverte ou terminée.');
    const snap=await session.voiceSnapshot(i.guild,team,date,i.member,now);
    const candidates=[...new Set([...snap.absent,...snap.other])].slice(0,11);
    const targets=store.change(i.guildId,g=>{
        const r=g.session35?.sessions?.[date+'|'+team],c=g.compos[team],fresh=session.config(i.guildId,team);
        if(!r||r.closedAt||!c||c.messageId!==snap.messageId||c.at!==snap.compoAt||fresh.voiceChannel!==snap.channelId)throw Error('Session ou composition modifiée.');
        const excluded=new Set(Object.values(g.session35.declarations||{}).filter(d=>d.team===team&&d.date===date&&['pending','accepted'].includes(d.status)).map(d=>d.userId));
        const sent=r.voiceReminders||={};
        const ids=candidates.filter(id=>!excluded.has(id)&&(!sent[id]||now-sent[id]>=900000));
        for(const id of ids)sent[id]=now;
        return ids;
    });
    let sent=0,failed=0,skipped=0;
    for(const id of targets){
        try{
            const member=await i.guild.members.fetch(id);
            const c=session.sameDayCompo(i.guildId,team,date),r=session.getSession(i.guildId,team,date);
            const excluded=session.declarations(i.guildId,team,date).some(d=>d.userId===id&&['pending','accepted'].includes(d.status));
            if(!member||member.user.bot||!c||c.messageId!==snap.messageId||c.at!==snap.compoAt||!r||r.closedAt||session.config(i.guildId,team).voiceChannel!==snap.channelId||excluded||i.guild.voiceStates.cache.get(id)?.channelId===snap.channelId){skipped++;continue;}
            if(!i.guild.available||!i.guild.client.isReady()){skipped++;continue;}
            await member.send({content:'PRIMEBOT • Rappel vocal\nLe staff te rappelle le rendez-vous vocal de la session du '+date+'. Si ta situation a changé, informe le staff ou utilise /moi.',allowedMentions:{parse:[]}});
            sent++;
        }catch{failed++;}
    }
    require('./primeAudit').log(i.guildId,i.user.id,'session.voiceReminder',team,{date,sent,failed,skipped});
    return {sent,failed,skipped,eligible:targets.length};
}
function start(client){
    const onVoice=(old,next)=>{
        if(old.channelId===next.channelId)return;
        try{sampleGuild(next.guild,Date.now(),next.id);}catch(e){console.error('[VOCAL V2]',e.message);}
    };
    client.on('voiceStateUpdate',onVoice);
    for(const name of ['shardDisconnect','shardReconnecting','shardResume','guildUnavailable'])client.on(name,interrupt);
}
module.exports={observation,update,sampleGuild,report,start,interrupt,remindMissing};
