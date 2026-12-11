// Configuration rapide des automations historiques, sans exécuter de tâche.
const {getGuildConfig,upsertGuildConfig}=require('./guildConfig');
const definitions={
    master:{label:'Interrupteur général (automations historiques)',scope:'global',field:null,schedule:null},
    pseudo:{label:'Synchronisation des pseudos',scope:'global',field:'pseudo',schedule:'minute'},
    check:{label:'Contrôles des disponibilités',scope:'team',field:'checkDispo',schedule:'times'},
    rappel:{label:'Rappels des disponibilités',scope:'team',field:'rappel',schedule:'times'},
    lastChance:{label:'Dernière chance',scope:'team',field:'derniereChance',schedule:'delay'},
    warning:{label:'Avertissements',scope:'team',field:'avertissement',schedule:null},
    weeklyRoster:{label:'Rapport hebdomadaire',scope:'global',field:'rapportEffectif',schedule:'weekly'}
};
function read(gid,tid,task){
    const definition=definitions[task];
    if(!Object.hasOwn(definitions,task))throw Error('Automatisation inconnue.');
    const config=getGuildConfig(gid);
    if(!config)throw Error('Configure le serveur depuis /setup.');
    const team=(config.disponibilites||[]).find(t=>String(t.id)===String(tid));
    if(definition.scope==='team'&&!team)throw Error('Configure d’abord cette équipe depuis /setup.');
    const root=definition.scope==='global'?config.automations:team.automations;
    const value=definition.field?(root?.[definition.field]||{}):{enabled:root?.enabled};
    return {definition,config,team,value,master:Boolean(config.automations?.enabled)};
}
function parseSchedule(type,values){
    const text=String(values.value||'').trim();
    if(type==='times'){
        const times=[...new Set(text.split(/[,; ]+/).filter(Boolean))].sort();
        if(!times.length||times.length>12||times.some(v=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)))throw Error('Saisis 1 à 12 horaires HH:MM séparés par des virgules.');
        return {times};
    }
    if(type==='minute'||type==='delay'){
        if(!/^\d{1,3}$/.test(text))throw Error('Nombre entier requis.');
        const n=Number(text);
        if(type==='minute'&&(n<0||n>59))throw Error('Minute entre 0 et 59.');
        if(type==='delay'&&(n<5||n>180))throw Error('Délai entre 5 et 180 minutes.');
        return type==='minute'?{minute:n}:{minutesBefore:n};
    }
    if(type==='weekly'){
        if(!/^[1-7]$/.test(String(values.day))||!/^([01]\d|2[0-3]):[0-5]\d$/.test(text))throw Error('Jour 1 à 7 et heure HH:MM.');
        return {day:Number(values.day)-1,time:text};
    }
    throw Error('Horaire non configurable ici.');
}
function update(gid,tid,task,patch){
    const {definition:d,config,team,value}=read(gid,tid,task);
    const next={...value,...patch};
    // Les avertissements ne sont activables que depuis l'assistant de configuration des rôles.
    if(task==='warning'&&patch.enabled===true)throw Error('Active les avertissements depuis /setup après avoir contrôlé les rôles.');
    if(patch.enabled===true){
        if(task==='pseudo'&&!config.pseudoScanChannelId)throw Error('Configure le salon pseudo.');
        if(['check','rappel','lastChance'].includes(task)){
            if(!team.disposChannelId||!(team.playerRoleIds||[]).length||!(team.dispoMessageIds||[]).some(Boolean))throw Error('Configure le salon, les rôles et les messages de disponibilités.');
            if(task==='check'&&!team.reportChannelId)throw Error('Configure le salon staff de rapport.');
            if(task!=='lastChance'&&!(next.times||[]).length)throw Error('Configure au moins un horaire.');
            if(task==='lastChance'&&!(team.automations?.checkDispo?.times||[]).length)throw Error('Configure le dernier contrôle de disponibilités.');
        }
        if(task==='weeklyRoster'&&!next.channelId)throw Error('Configure le salon du rapport hebdomadaire.');
    }
    if(!d.field)return upsertGuildConfig(gid,{automations:{enabled:next.enabled}});
    if(d.scope==='global')return upsertGuildConfig(gid,{automations:{[d.field]:next}});
    const list=config.disponibilites.map(t=>String(t.id)===String(tid)?{...t,automations:{...t.automations,[d.field]:next}}:t);
    return upsertGuildConfig(gid,{disponibilites:list});
}
module.exports={definitions,read,parseSchedule,update};
