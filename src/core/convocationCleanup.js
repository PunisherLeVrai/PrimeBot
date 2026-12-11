// Nettoyage durable des rôles : tâches créées avec l'archive, reprises après redémarrage.
// Pas de retrait en masse à partir du nom d'un rôle. Uniquement les joueurs d'une compo vérifiée.
const store=require('./mvpStore');
const locks=require('./compoLock');
const {getGuildConfig}=require('./guildConfig');
function isClosedVersion(data,team,c){
    if(!c)return false;
    return Object.values(data.session35?.sessions||{}).some(r=>r.team===team&&r.closedAt&&
        r.summary?.composition?.id===c.messageId&&r.summary?.composition?.compoAt===c.at);
}
function needed(data,roleId,userId){
    return Object.entries(data.compos||{}).some(([team,c])=>c.roleId===roleId&&c.ids?.includes(userId)&&!isClosedVersion(data,team,c));
}
function makeJob(guildId,team,date,summary,now){
    const c=store.get(guildId).compos?.[team];
    if(!c||!c.roleId||!summary.composition||c.messageId!==summary.composition.id||c.at!==summary.composition.compoAt)
        return null;
    const ids=[...new Set((c.ids||[]).filter(Boolean))];
    return {roleId:c.roleId,messageId:c.messageId,compoAt:c.at,createdAt:now,pending:ids,removed:[],protected:[],gone:[],failures:{},lastAttempt:null,doneAt:ids.length?null:now};
}
function allowedRole(guild,role,data){
    if(!role||!require('./mvp').safeReward(guild,role))return false;
    const cfg=getGuildConfig(guild.id)||{};
    const used=new Set([...(cfg.playerRoleIds||[]),...(cfg.staffRoleIds||[]),...(cfg.postRoleIds||[]),data.config?.rewardRole,data.config?.voterRole]);
    const addWarnings=a=>{for(const r of a?.avertissement?.roleIds||[])used.add(r);used.add(a?.avertissement?.roleId);};
    addWarnings(cfg.automations);
    for(const t of cfg.disponibilites||[]){for(const id of t.playerRoleIds||[])used.add(id);addWarnings(t.automations);}
    for(const t of Object.values(data.trialSettings36||{}))used.add(t.testRoleId);
    return !used.has(role.id);
}
function status(guildId,team,date){return store.get(guildId).session35?.sessions?.[date+'|'+team]?.roleCleanup||null;}
async function run(guild,{team=null,date=null,force=false,now=Date.now()}={}){
    if(!guild?.available||!guild.client.isReady()||!guild.members.me||locks.has(guild.id))return {processed:0,busy:true};
    locks.add(guild.id);let processed=0;
    try{
        const jobs=Object.entries(store.get(guild.id).session35?.sessions||{}).filter(([,r])=>r.closedAt&&r.roleCleanup?.pending?.length&&(!team||r.team===team)&&(!date||r.date===date)).slice(0,20);
        for(const [key,r] of jobs){
            const job=r.roleCleanup;
            if(!force&&job.lastAttempt&&now-job.lastAttempt<300000)continue;
            store.change(guild.id,g=>{g.session35.sessions[key].roleCleanup.lastAttempt=now;});
            let role;
            try{role=await guild.roles.fetch(job.roleId);}catch(e){store.change(guild.id,g=>{g.session35.sessions[key].roleCleanup.blocked='Rôle non vérifiable : '+String(e.message||'erreur Discord').slice(0,100);});continue;}
            if(!allowedRole(guild,role,store.get(guild.id))){
                store.change(guild.id,g=>{g.session35.sessions[key].roleCleanup.blocked='Rôle non vérifiable, privilégié, réutilisé ou non modifiable.';});continue;
            }
            for(const id of job.pending){
                let result=null,err=null;
                try{
                    const member=await guild.members.fetch({user:id,force:true});
                    if(!member)throw Error('Membre non vérifiable.');
                    const fresh=store.get(guild.id);
                    if(!allowedRole(guild,role,fresh))throw Error('Le rôle n’est plus autorisé.');
                    if(needed(fresh,job.roleId,id))result='protected';
                    else if(!member.roles.cache.has(job.roleId))result='removed';
                    else{await member.roles.remove(job.roleId,'Session PRIME clôturée');result='removed';}
                }catch(e){if(e.code===10007)result='gone';else err=String(e.message||'Échec Discord').slice(0,160);}
                store.change(guild.id,g=>{
                    const j=g.session35.sessions[key].roleCleanup;
                    if(result){j.pending=j.pending.filter(x=>x!==id);j[result].push(id);delete j.failures[id];}
                    else j.failures[id]=err;
                    if(!j.pending.length)j.doneAt=Date.now();
                    delete j.blocked;
                });
            }
            processed++;
            const end=store.get(guild.id).session35.sessions[key].roleCleanup;
            require('./primeAudit').log(guild.id,guild.client.user.id,'session.roleCleanup',r.team,{date:r.date,removed:end.removed.length,protected:end.protected.length,pending:end.pending.length});
        }
    }finally{locks.delete(guild.id);}
    return {processed,busy:false};
}
function describe(j){return !j?'Aucune composition vérifiée à nettoyer.':(j.removed.length+' retiré(s) ou déjà absent(s) · '+j.protected.length+' conservé(s) pour une autre convocation · '+j.gone.length+' membre(s) parti(s) · '+j.pending.length+' à traiter'+(j.blocked?' · '+j.blocked:''));}
module.exports={makeJob,needed,isClosedVersion,run,status,describe};
