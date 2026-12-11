// TEST CENTER : dossiers privés, aucune attribution de rôle ni expulsion automatique.
const store=require('./mvpStore');
const session=require('./sessionCenter');
const statuses={waiting:'En attente de test',active:'En test',recruited:'Recruté',refused:'Refusé',backup:'Dépannage'};
const clean=(s,n)=>String(s||'').trim().slice(0,n);
const list=(guildId,team)=>Object.values(store.get(guildId).trial36||{}).filter(d=>!team||d.team===team).sort((a,b)=>b.createdAt-a.createdAt);
function get(guildId,id){return list(guildId).find(d=>d.id===id)||null;}
function duration(value){const n=Number(value);if(!Number.isInteger(n)||n<1||n>90)throw Error('Durée de 1 à 90 jours.');return n;}
function datePlus(date,days){const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);}
function create(guildId,team,id,userId,actor,values={},now=Date.now()){
    const days=duration(values.days||7);
    return store.change(guildId,g=>{
        const items=g.trial36||=( {});
        if(Object.hasOwn(items,id)||Object.values(items).some(d=>d.userId===userId&&d.team===team&&['waiting','active'].includes(d.status)))throw Error('Un test est déjà en cours pour ce joueur et cette équipe.');
        const d={id,team,userId,ownerId:actor,createdAt:now,startDate:session.local(now).date,endDate:datePlus(session.local(now).date,days),status:values.waiting===true?'waiting':'active',plannedDays:days,position:clean(values.position,60),platform:clean(values.platform,40),experience:clean(values.experience,150),availability:clean(values.availability,100),evaluations:[],history:[]};
        items[id]=d;return d;
    });
}
function startTrial(guildId,team,id,actor,now=Date.now()){
    return store.change(guildId,g=>{const d=g.trial36?.[id];if(!d||d.team!==team||d.status!=='waiting')throw Error('Dossier non disponible pour démarrage.');d.status='active';d.startDate=session.local(now).date;d.endDate=datePlus(d.startDate,duration(d.plannedDays||7));d.history.push({at:now,actor,status:'started',note:''});return d;});
}
function cancelWaiting(guildId,team,id,actor,note,now=Date.now()){
    return store.change(guildId,g=>{
        const d=g.trial36?.[id];if(!d||d.team!==team||d.status!=='waiting')throw Error('Candidature non disponible.');
        d.status='refused';d.closedAt=now;d.neverStarted=true;d.history.push({at:now,actor,status:'refused',note:clean(note,500)});return d;
    });
}
function change(guildId,team,id,fn){return store.change(guildId,g=>{const d=g.trial36?.[id];if(!d||d.team!==team)throw Error('Dossier introuvable.');if(d.status!=='active')throw Error('Ce dossier est clôturé.');fn(d);return d;});}
function evaluate(guildId,team,id,actor,scores,note,now=Date.now()){
    const keys=['niveau','communication','placement','mentalite','assiduite'];
    if(keys.some(k=>!Number.isInteger(scores[k])||scores[k]<0||scores[k]>10))throw Error('Chaque note doit être comprise entre 0 et 10.');
    return change(guildId,team,id,d=>{if(d.evaluations.length>=100)throw Error('Limite de 100 évaluations atteinte.');d.evaluations.push({at:now,actor,scores:Object.fromEntries(keys.map(k=>[k,scores[k]])),note:clean(note,500)});});
}
function decide(guildId,team,id,actor,status,days,note,now=Date.now()){
    if(!['recruited','refused','backup','extend'].includes(status))throw Error('Décision invalide.');
    return change(guildId,team,id,d=>{
        const event={at:now,actor,status,note:clean(note,500)};
        if(status==='extend'){const n=duration(days);d.endDate=datePlus(d.endDate>session.local(now).date?d.endDate:session.local(now).date,n);event.endDate=d.endDate;}
        else{d.status=status;d.closedAt=now;}
        if(d.history.length>=100)throw Error('Limite d’historique atteinte.');
        d.history.push(event);
    });
}
function metrics(guildId,d){
    if(d.status==='waiting'||d.neverStarted)return {sessionsArchived:0,convocations:0,voiceObserved:0,voiceTracked:0,lateObserved:0,noPresenceObserved:0,presentMinutes:0,acceptedDeclarations:0};
    const s=session.state(guildId);
    const rows=Object.values(s.sessions||{}).filter(r=>r.team===d.team&&r.date>=d.startDate&&r.date<=d.endDate&&(!d.closedAt||r.date<=session.local(d.closedAt).date)&&r.closedAt);
    const convocations=rows.filter(r=>r.summary?.composition?.players?.includes(d.userId)).length;
    const vocal=rows.filter(r=>r.voiceTracking?.players?.[d.userId]?.first!=null).length;
    const checked=rows.filter(r=>Object.hasOwn(r.voiceTracking?.players||{},d.userId)).length;
    const observed=rows.filter(r=>r.voiceTracking?.players?.[d.userId]);
    const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5));
    const lateObserved=observed.filter(r=>{
        const v=r.voiceTracking,p=v.players[d.userId],meeting=v.meeting||r.summary?.config?.meeting;
        return p.first!=null&&meeting&&minutes(session.local(p.first).time)-minutes(meeting)>(v.grace??r.summary?.config?.voiceGrace??0);
    }).length;
    const presentMinutes=Math.floor(observed.reduce((sum,r)=>sum+(r.voiceTracking.players[d.userId].presentMs||0),0)/60000);
    const accepted=Object.values(s.declarations||{}).filter(x=>x.team===d.team&&x.userId===d.userId&&x.date>=d.startDate&&x.date<=d.endDate&&(!d.closedAt||x.date<=session.local(d.closedAt).date)&&x.status==='accepted').length;
    return {sessionsArchived:rows.length,convocations,voiceObserved:vocal,voiceTracked:checked,lateObserved,noPresenceObserved:checked-vocal,presentMinutes,acceptedDeclarations:accepted};
}
function settings(guildId,team){return {testRoleId:null,dueAlerts:false,...store.get(guildId).trialSettings36?.['team:'+team]};}
function configure(guildId,team,values){
    const patch={};
    if(Object.hasOwn(values,'testRoleId')){
        if(values.testRoleId!==null&&!/^\d{17,20}$/.test(String(values.testRoleId)))throw Error('Rôle invalide.');
        patch.testRoleId=values.testRoleId;
    }
    if(Object.hasOwn(values,'dueAlerts')){
        if(typeof values.dueAlerts!=='boolean')throw Error('Paramètre invalide.');
        patch.dueAlerts=values.dueAlerts;
    }
    return store.change(guildId,g=>{
        const cfg=g.trialSettings36||={};
        const k='team:'+team;
        cfg[k]={...settings(guildId,team),...patch};return cfg[k];
    });
}
// Alertes quotidiennes opt-in : aucun motif ni note privée dans le message.
async function notifyDue(guild,now=Date.now()){
    if(!guild.available||!guild.client.isReady()||!guild.members.me)return 0;
    const {systems}=require('./primeReminder'),{getGuildConfig}=require('./guildConfig');
    const {isStaffChannel}=require('./staffVisibility'),{PermissionFlagsBits}=require('discord.js');
    const stamp=session.local(now);
    if(stamp.time<'09:00')return 0;
    const global=getGuildConfig(guild.id);let sent=0;
    for(const t of systems(guild.id)){
        const k=session.resolveTeam(guild.id,String(t.id)).key,cfg=settings(guild.id,k);
        if(!cfg.dueAlerts||cfg.lastAttempt===stamp.date)continue;
        const due=list(guild.id,k).filter(d=>d.status==='active'&&d.endDate<=stamp.date);
        const channelId=t.reportChannelId||global?.staffReportsChannelId;
        if(!due.length||!channelId)continue;
        const claimed=store.change(guild.id,g=>{
            const x=g.trialSettings36?.['team:'+k];if(!x?.dueAlerts||x.lastAttempt===stamp.date)return false;
            x.lastAttempt=stamp.date;return true;
        });
        if(!claimed)continue;
        try{
            const channel=await guild.channels.fetch(channelId);
            if(!channel||String(channel.guildId)!==String(guild.id)||!isStaffChannel(channel,guild)||!channel.permissionsFor(guild.members.me)?.has(PermissionFlagsBits.SendMessages)||!settings(guild.id,k).dueAlerts)continue;
            const label=String(t.nom||t.id).replace(/@/g,'@\u200b').slice(0,80);
            const remaining=list(guild.id,k).filter(d=>d.status==='active'&&d.endDate<=stamp.date).length;
            if(!remaining)continue;
            await channel.send({content:'PRIME TEST CENTER • '+label+'\n'+remaining+' dossier(s) à échéance ou en retard. Consultez Mon effectif → Joueurs en test → Échéances.',allowedMentions:{parse:[]}});
            sent++;
        }catch(e){console.error('[TEST CENTER][ALERT]',guild.id,k,e.message);}
    }
    return sent;
}
module.exports={statuses,list,get,create,startTrial,cancelWaiting,evaluate,decide,metrics,duration,datePlus,settings,configure,notifyDue};
