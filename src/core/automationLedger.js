// Exécutions planifiées durables. Un résultat incertain après crash ne déclenche
// jamais une seconde opération à effet externe dans le même créneau.
const store=require('./mvpStore');
const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function local(date=new Date()){
    const p=Object.fromEntries(formatter.formatToParts(date).map(x=>[x.type,x.value]));
    const day=p.year+'-'+p.month+'-'+p.day;
    return {date:day,time:p.hour+':'+p.minute,weekday:new Date(day+'T12:00:00Z').getUTCDay(),hour:Number(p.hour),minute:Number(p.minute)};
}
function recent(guildId){return Object.values(store.get(guildId).automation40||{}).sort((a,b)=>b.startedAt-a.startedAt);}
async function once(guildId,scope,task,slot,fn,now=Date.now()){
    const key=JSON.stringify([scope,task,slot]);
    const old=store.get(guildId).automation40;
    if(old?.[key])return {skipped:true,reason:'already_claimed'};
    const claimed=store.change(guildId,g=>{
        const entries=g.automation40||={};
        if(Object.hasOwn(entries,key))return false;
        // Conservation au moins 48 h des créneaux, même en cas d'un grand nombre d'équipes.
        for(const [k,v] of Object.entries(entries))if(now-v.startedAt>30*86400000)delete entries[k];
        entries[key]={scope,task,slot,startedAt:now,status:'started'};
        return true;
    });
    if(!claimed)return {skipped:true,reason:'already_claimed'};
    let result, status='ok',reason=null;
    try{
        result=await fn();
        if(result?.ok===false||result?.failed>0){status='error';reason=String(result.reason||'Opération partiellement échouée').slice(0,160);}
        else if(result?.skipped){status='skipped';reason=String(result.reason||'Déjà traité').slice(0,160);}
    }catch(error){status='error';reason=String(error.message||error).slice(0,160);console.error('[AUTOMATION]',guildId,scope,task,reason);}
    store.change(guildId,g=>{const e=g.automation40?.[key];if(e)Object.assign(e,{status,reason,finishedAt:Date.now()});});
    return {status,result,reason};
}
module.exports={once,recent,local};
