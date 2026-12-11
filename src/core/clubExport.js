// PRIME EXPORT V3 — export en lecture seule, limité au serveur courant.
// Activité : agrégats. Complet : administrateur Discord, données nominatives.
const {PermissionFlagsBits}=require('discord.js');
const {authorized}=require('./staffTools');
const store=require('./mvpStore');
const session=require('./sessionCenter');
const {buildExport,formatReport}=require('./configExport');
const {systems}=require('./primeReminder');
const {listPlayers}=require('./disciplineStore');
const {exportAllPseudos}=require('./pseudoStore');
const {getGuild}=require('./dispoHistory');
const {recent}=require('./primeAudit');
const {report:voiceReport}=require('./voiceControl');
const {list:trialList,metrics}=require('./trialCenter');
const allowedModes=['activity','full'];
function isAdmin(i){return Boolean(i.memberPermissions?.has(PermissionFlagsBits.Administrator));}
function validate(i,mode){
    if(!i.inGuild()||!authorized(i))throw Error('Accès réservé au staff.');
    if(!allowedModes.includes(mode))throw Error('Type d’export invalide.');
    if(mode==='full'&&!isAdmin(i))throw Error('L’export complet est réservé aux administrateurs.');
}
function dateOf(value){
    if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value))return value;
    const time=typeof value==='number'?value:Date.parse(value||'');
    return Number.isFinite(time)?session.local(time).date:null;
}
function periodOf(mode,now=Date.now()){
    const date=session.local(now).date, d=new Date(date+'T12:00:00Z');
    if(mode==='all')return {from:null,to:date,label:'Historique disponible jusqu’à aujourd’hui'};
    if(mode==='today')return {from:date,to:date,label:'Aujourd’hui'};
    if(mode==='week')d.setUTCDate(d.getUTCDate()-6);
    else if(mode==='month')d.setUTCDate(d.getUTCDate()-29);
    else if(mode==='season')d.setUTCFullYear(d.getUTCFullYear()-(d.getUTCMonth()<6?1:0),6,1);
    else throw Error('Période invalide.');
    return {from:d.toISOString().slice(0,10),to:date,label:mode==='week'?'7 derniers jours':mode==='month'?'30 derniers jours':'Saison indicative depuis le 1er juillet'};
}
const count=(value)=>Array.isArray(value)?value.length:0;
const arr=value=>Array.isArray(value)?value:[];
function build(i,{mode='activity',period='all',team=null,now=Date.now()}={}){
    validate(i,mode);
    const full=mode==='full',gid=String(i.guildId),p=periodOf(period,now);
    const teamKeys=systems(gid).map(t=>session.resolveTeam(gid,String(t.id)).key);
    if(team!==null&&!teamKeys.includes(team))throw Error('Équipe introuvable.');
    const matches=k=>team===null||String(k)===team;
    const within=d=>d&&(!p.from||d>=p.from)&&d<=p.to;
    const data=store.get(gid),s=data.session35||{};
    const config=buildExport(i);
    const records=Object.values(s.sessions||{}).filter(r=>matches(r.team)&&within(r.date));
    const declarations=Object.values(s.declarations||{}).filter(d=>matches(d.team)&&within(d.date));
    const dossiers=trialList(gid,team).filter(d=>d.startDate<=p.to&&(!p.from||d.endDate>=p.from));
    const rawHistory=Object.entries(s.compoHistory||{}).flatMap(([k,items])=>arr(items).map(c=>({...c,team:k.replace(/^team:/,'')})));
    // Dernière composition non encore archivée par l'ancien module.
    for(const [k,c] of Object.entries(data.compos||{}))if(!rawHistory.some(h=>h.team===k&&h.messageId===c.messageId&&h.at===c.at))rawHistory.push({...c,team:k});
    const compositions=rawHistory.filter(c=>matches(c.team)&&within(dateOf(c.at))).map(c=>({team:c.team,date:dateOf(c.at),at:c.at,formation:c.formation,players:count(c.ids?.filter(Boolean)),...(full?{ids:c.ids,channelId:c.channelId,messageId:c.messageId,actor:c.actor||null}: {})}));
    const mvp=Object.values(data.polls||{}).filter(x=>matches(x.team)&&within(dateOf(x.started))).map(x=>{
        const row={team:x.team,date:dateOf(x.started),started:x.started,ends:x.ends,closed:Boolean(x.closed),published:Boolean(x.published),candidateCount:count(x.candidates)};
        // Même les agrégats par candidat restent confidentiels avant publication.
        if(x.closed&&x.published){const result=store.results(x);row.voteCount=Object.values(result.counts).reduce((a,b)=>a+b,0);if(full){row.results=result.counts;row.winners=result.winners;}}
        return row;
    });
    const voices=[];
    const sessions=records.map(r=>{
        const cfg=r.summary?.config||session.config(gid,r.team);
        const v=voiceReport(r,cfg,now,true);
        if(v)for(const player of v.players)voices.push({team:r.team,date:r.date,...(full?{userId:player.id,inCurrentRoster:player.inCurrentRoster,status:player.status,first:player.first,last:player.last,lastLeave:player.lastLeave,joins:player.joins,leaves:player.leaves,presentMs:player.presentMs,unknownMs:player.unknownMs,observedDelay:player.observedDelay,lateObserved:player.lateObserved,earlyObserved:player.earlyObserved,events:player.events,omitted:player.omitted}:{} )});
        const a=r.summary?.availability,c=r.summary?.composition,decl=r.summary?.declarations;
        return {team:r.team,date:r.date,openedAt:r.openedAt,closedAt:r.closedAt,availability:a||null,compositionCount:c?.players?.length??null,
            declarations:decl||null,mvpCount:r.summary?.mvp?.length??null,roleCleanup:r.roleCleanup?(full?r.roleCleanup:{removed:r.roleCleanup.removed.length,protected:r.roleCleanup.protected.length,gone:r.roleCleanup.gone.length,pending:r.roleCleanup.pending.length,doneAt:r.roleCleanup.doneAt}):null,voice:v?{observedPlayers:v.players.length,presentAtLast:v.players.filter(p=>p.status==='present').length,observedMinutes:Math.floor(v.players.reduce((sum,p)=>sum+p.presentMs,0)/60000),unknownMinutes:Math.floor(v.players.reduce((sum,p)=>sum+p.unknownMs,0)/60000),startedAt:v.startedAt,lastAt:v.lastAt,revisions:v.revisions}:null,errors:r.summary?.errors||[]};
    });
    const availability=[];
    for(const [key,days] of Object.entries(getGuild(gid)||{})){
        const normalized=key==='default'&&teamKeys.includes('principal')?'principal':key;
        if(!matches(normalized))continue;
        for(const [day,value] of Object.entries(days||{})){
            const date=dateOf(day)||dateOf(value.archivedAt);
            if(!within(date))continue;
            // Les archives historiques ont plusieurs schémas : conserver l'original seulement en complet.
            availability.push({team:normalized,date,archiveKey:day,archivedAt:value.archivedAt||null,...(full?{snapshot:value}: {counts:Object.fromEntries(Object.entries(value).filter(([k,v])=>Number.isFinite(v)||Array.isArray(v)).map(([k,v])=>[k,Array.isArray(v)?v.length:v]))})});
        }
    }
    const decl=full?declarations.map(d=>({id:d.id,team:d.team,date:d.date,userId:d.userId,type:d.type,status:d.status,note:d.note,at:d.at,decidedAt:d.decidedAt,decidedBy:d.decidedBy,decisionReason:d.decisionReason,previousStatus:d.previousStatus,withdrawnAt:d.withdrawnAt})):
        Object.values(declarations.reduce((acc,d)=>{const k=d.team+'|'+d.date+'|'+d.type+'|'+d.status;const x=acc[k]||=( {team:d.team,date:d.date,type:d.type,status:d.status,count:0});x.count++;return acc;},{}));
    const trial=full?dossiers.map(d=>({...d,metrics:metrics(gid,d)})):Object.values(dossiers.reduce((a,d)=>{const k=d.team+'|'+d.status;const v=a[k]||={team:d.team,status:d.status,count:0};v.count++;return a;},{}));
    // Les données au niveau du serveur ne sont jamais présentées comme filtrées par équipe/période.
    const guildWide=full&&team===null&&period==='all';
    const pseudos=guildWide?(exportAllPseudos().guilds?.[gid]?.users||{}):null;
    const effectif=guildWide?[...i.guild.members.cache.values()].filter(m=>!m.user.bot).map(m=>({userId:m.id,displayName:m.displayName,roleIds:[...m.roles.cache.keys()],pseudo:pseudos[m.id]?.pseudo||null,psn:pseudos[m.id]?.psn||null,xbox:pseudos[m.id]?.xbox||null,ea:pseudos[m.id]?.ea||null})):null;
    const discipline=guildWide?listPlayers(gid):null;
    const audit=guildWide?recent(gid,50).map(e=>({at:e.at,actorId:e.actorId,action:e.action,targetId:e.targetId})):null;
    const meta={schemaVersion:3,mode,guildId:gid,createdAt:new Date(now).toISOString(),period:p,team,configurationScope:'serveur courant',guildWideIncluded:guildWide,
        limits:['Aucun vote individuel, token, variable Railway, contenu de conversation ou audio.', 'Effectif, rôles et salons : cache Discord, non exhaustif.', 'Compositions : historique disponible (100 versions par équipe) et dernières publications.', 'Journal staff : 50 derniers événements dans les deux derniers Mio, détails libres exclus.', 'Temps vocaux estimés, interruptions inconnues, pas de preuve de participation aux matchs.', 'Les données générales nominatives ne sont incluses que pour un export complet, toutes équipes et tout historique.', 'Dates de la saison indicatives : 1er juillet. Les archives de disponibilités reflètent le schéma historique existant. Les textes saisis par les utilisateurs sont confidentiels ; ne pas partager le ZIP complet hors du staff habilité.']};
    // L'activité ne contient pas la configuration détaillée ni les identifiants nominaux.
    return {meta,configuration:full?config:null,configurationReport:full?formatReport(config):null,availability,compositions,sessions,voice:full?voices:sessions.filter(r=>r.voice).map(r=>({team:r.team,date:r.date,...r.voice})),mvp,declarations:decl,trials:trial,effectif,pseudos,discipline,audit};
}
function csv(rows,columns){
    const escape=value=>{
        let v=value==null?'':typeof value==='object'?JSON.stringify(value):String(value);
        // Protection contre les formules CSV (Excel/Sheets).
        if(/^[\s]*[=+\-@\t\r]/.test(v))v="'"+v;
        return '"'+v.replace(/"/g,'""')+'"';
    };
    return '\uFEFF'+columns.map(escape).join(';')+'\r\n'+rows.map(r=>columns.map(k=>escape(r[k])).join(';')).join('\r\n');
}
function entries(data){
    const out={},json=(name,v)=>{if(v!==null&&v!==undefined)out[name+'.json']=JSON.stringify(v,null,2);};
    json('00_MANIFESTE',data.meta);
    if(data.configuration){
        json('01_CONFIGURATION',data.configuration);
        json('02_ROLES_ET_SALONS',data.configuration.discord);
        json('03_AUTOMATIONS',Object.values(data.configuration.guilds).map(g=>({automations:g.automations,equipes:g.disponibilites})));
    }
    if(data.effectif)out['04_EFFECTIF.csv']=csv(data.effectif,['userId','displayName','roleIds','pseudo','psn','xbox','ea']);
    json('04_PSEUDOS',data.pseudos);
    json('05_DISPONIBILITES',data.availability);json('06_COMPOSITIONS',data.compositions);json('07_SESSIONS',data.sessions);
    json('08_CONTROLE_VOCAL',data.voice);
    if(data.meta.mode==='full')out['08_CONTROLE_VOCAL.csv']=csv(data.voice,['team','date','userId','inCurrentRoster','status','first','last','lastLeave','joins','leaves','presentMs','unknownMs','observedDelay','lateObserved','earlyObserved','omitted']);
    json('09_MVP',data.mvp);json('10_DISCIPLINE',data.discipline);json('11_DECLARATIONS',data.declarations);json('12_JOUEURS_TESTS',data.trials);json('13_JOURNAL_STAFF',data.audit);
    out['14_DIAGNOSTIC.txt']='PRIMEBOT • EXPORT V3\n'+data.meta.limits.join('\n');
    out['15_RAPPORT_COMPLET.txt']=['PRIMEBOT • '+data.meta.mode.toUpperCase(),data.meta.period.label,'Équipe : '+(data.meta.team||'Toutes'),'Sessions : '+data.sessions.length,'Compositions : '+data.compositions.length,'Archives disponibilités : '+data.availability.length,'Lignes vocales : '+data.voice.length,'Scrutins MVP : '+data.mvp.length,'','LIMITES',...data.meta.limits,data.configurationReport||''].join('\n');
    return out;
}
// ZIP UTF-8 DEFLATE, sans dépendance supplémentaire. En-têtes ZIP32 et CRC32.
function zip(files){
    const {deflateRawSync}=require('node:zlib');
    const locals=[],central=[];let offset=0;
    const crc32=buf=>{let c=0xffffffff;for(const b of buf){c^=b;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
    let rawTotal=0;
    for(const [name,value] of Object.entries(files)){
        const filename=Buffer.from(name,'utf8'),raw=Buffer.from(value,'utf8');
        rawTotal+=raw.length;if(rawTotal>40*1024*1024)throw Error('Export trop volumineux : réduis la période.');
        const compressed=deflateRawSync(raw),crc=crc32(raw);
        const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(0x800,6);local.writeUInt16LE(8,8);local.writeUInt16LE(33,12);local.writeUInt32LE(crc,14);local.writeUInt32LE(compressed.length,18);local.writeUInt32LE(raw.length,22);local.writeUInt16LE(filename.length,26);
        locals.push(local,filename,compressed);
        const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(0x800,8);c.writeUInt16LE(8,10);c.writeUInt16LE(33,14);c.writeUInt32LE(crc,16);c.writeUInt32LE(compressed.length,20);c.writeUInt32LE(raw.length,24);c.writeUInt16LE(filename.length,28);c.writeUInt32LE(offset,42);
        central.push(c,filename);offset+=local.length+filename.length+compressed.length;
    }
    const directory=Buffer.concat(central),end=Buffer.alloc(22),n=Object.keys(files).length;
    end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(n,8);end.writeUInt16LE(n,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);
    const result=Buffer.concat([...locals,directory,end]);if(result.length>8*1024*1024)throw Error('Archive supérieure à 8 Mio : réduis la période.');
    return result;
}
module.exports={build,entries,zip,csv,periodOf,validate,isAdmin};
