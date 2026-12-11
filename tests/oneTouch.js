// ONE TOUCH : tests purs et scénarios du moteur SESSION avec Discord simulé.
async function run(load){
    let checks=0;
    const assert=(ok,label)=>{if(!ok)throw Error(label);checks++};
    const equal=(a,b,label)=>assert(JSON.stringify(a)===JSON.stringify(b),label);
    const one=load('src/core/oneTouch.js',{});
    const cfg={confirm:'19:45',meeting:'20:45',end:'23:00',autoOpen:true,openDays:[1,2,3,4,5,7],openTime:'08:00',autoArchive:true,voiceChannel:'voice'};
    const c={messageId:'123',at:10,ids:['p1','p2']};
    const record={openedAt:1,closedAt:null,voice:null};
    const stage=overrides=>one.stage({time:'17:30',day:3,cfg,record,composition:null,pending:0,polls:[],...overrides}).action;
    equal(stage({record:null,time:'07:00'}),'availability','avant ouverture automatique');
    equal(stage({record:null,day:6}),'availability','jour non programmé');
    equal(stage({record:null}),'open','ouverture manuelle');
    equal(stage({time:'10:00'}),'availability','préparation matinale');
    equal(stage({}),'quickCompo','composition à préparer');
    equal(stage({time:'18:00',composition:c}),'convocations','confirmation de la convocation');
    equal(stage({time:'20:45',composition:c}),'voice','contrôle vocal');
    equal(stage({time:'21:00',composition:c,record:{...record,voice:{messageId:'123',compoAt:10}}}),'report','vocal vérifié');
    equal(stage({time:'21:00',composition:c,record:{...record,voice:{messageId:'123',compoAt:9}}}),'voice','vocal devenu obsolète');
    equal(stage({time:'23:00',composition:c}),'quickMvp','MVP à préparer');
    equal(stage({time:'23:00',composition:c,polls:[{closed:true,published:false}]}),'mvp','publication MVP en attente');
    equal(stage({time:'23:00',composition:c,polls:[{closed:true,published:true}],pending:1}),'declarations','déclaration en attente');
    equal(stage({time:'23:00',composition:c,polls:[{closed:true,published:true}]}),'close','clôture proposée');
    equal(stage({time:'23:00',composition:c,mvpEnabled:false}),'close','module MVP désactivé');
    equal(stage({record:{closedAt:1}}),'report','session archivée');
    equal(one.checkTime({automations:{checkDispo:{times:['17:00','x','18:15']}}}),'18:15','dernier contrôle valide');
    equal(one.checkTime({}),'17:00','heure indicative');
    equal(one.compositionDefaults({formation:'433',channelId:'salon',ids:['ancien']},{433:'GK'}),{formation:'433',channel:'salon'},'préremplissage sans anciens joueurs');
    equal(one.compositionDefaults({formation:'invalide'},{433:'GK'}),{formation:null,channel:null},'formation inexistante refusée');
    const good={errors:[],availability:{total:2},composition:{players:['p1','p2']},declarations:{pending:0},mvp:[{closed:true}],voice:{present:['p1']}};
    assert(one.canAutoArchive(good,cfg),'archivage complet possible');
    assert(!one.canAutoArchive(good,{...cfg,autoArchive:false}),'opt-in obligatoire');
    assert(!one.canAutoArchive({...good,errors:['lecture impossible']},cfg),'erreur de lecture bloquante');
    assert(!one.canAutoArchive({...good,availability:null},cfg),'disponibilités non vérifiées');
    assert(!one.canAutoArchive({...good,composition:null},cfg),'composition non vérifiée');
    assert(!one.canAutoArchive({...good,declarations:{pending:1}},cfg),'déclaration en attente bloquante');
    assert(!one.canAutoArchive({...good,mvp:[]},cfg),'pas de clôture sans MVP');
    assert(!one.canAutoArchive({...good,mvp:[{closed:false}]},cfg),'MVP non publié');
    assert(!one.canAutoArchive({...good,voice:null},cfg),'contrôle vocal requis');
    assert(one.canAutoArchive({...good,voice:null},{...cfg,voiceChannel:null}),'vocal facultatif si non configuré');
    const data={};
    const initial=()=>({config:{},compos:{},polls:{}});
    const store={get:id=>data[id]||initial(),change:(id,fn)=>{const copy=JSON.parse(JSON.stringify(store.get(id)));const out=fn(copy);data[id]=copy;return out;},results:p=>({counts:Object.fromEntries(p.candidates.map((id,n)=>[id,n===0?1:0]))})};
    const teams=[{id:'team',disposChannelId:'dispos',dispoMessageIds:Array(7).fill('message'),playerRoleIds:['role']}];
    const now=Date.parse('2026-12-09T22:30:00Z'),date='2026-12-09';
    class FixedDate extends Date { constructor(...args){super(...(args.length?args:[now]));} static now(){return now;} }
    const ids=['111111111111111111','222222222222222222'];
    const logs=[];
    const oneSession=load('src/core/sessionCenter.js',{
        './mvpStore':store,'./primeReminder':{systems:()=>teams},'./staffTools':{teams:()=>teams},
        './primeLive':{liveStatus:async guild=>{if(guild.id==='readFail')throw Error('lecture impossible');return {total:2,yes:ids,no:[],missing:[],conflicting:[]};}},
        './reactionService':{fetchReactionUsers:async r=>r.users},
        'discord.js':{PermissionFlagsBits:{ViewChannel:1}},
        './oneTouch':one,'./primeAudit':{log:(...args)=>logs.push(args)},'./compoLock':new Set()
    },FixedDate);
    const messageId=String((BigInt(now-3600000)-1420070400000n)<<22n);
    function fixture(guildId,{autoArchive=true,withMvp=true,pending=false,voice=false,changed=false}={}){
        oneSession.configure(guildId,'team',{autoArchive,...(voice?{voiceChannel:'voice'}:{})});
        oneSession.open(guildId,'team',date,'staff',now-7200000);
        store.change(guildId,g=>{
            g.compos.team={formation:'433',ids,channelId:'compo',messageId,at:now-3600000};
            if(withMvp)g.polls.poll={id:'poll',team:'team',started:now-1800000,ends:now-600000,closed:now-600000,published:true,candidates:ids,channel:'vote',votes:{}};
        });
        if(pending)oneSession.declare(guildId,'team',date,'d','user','retard','',now-100000);
        const reaction={emoji:{name:'✅'},users:new Set(ids)};
        const guild={id:guildId,available:true,client:{isReady:()=>true},members:{me:{id:'bot'}},channels:{fetch:async channelId=>({
            id:channelId,guildId,permissionsFor:()=>({has:()=>true}),messages:{fetch:async()=>{
                if(changed)store.change(guildId,g=>{g.compos.team.at++;});
                return {reactions:{cache:[reaction]}};
            }}
        })}};
        return guild;
    }
    const disabled=fixture('disabled',{autoArchive:false});
    equal(await oneSession.maybeAutoArchive(disabled,'bot',now),0,'automatisation désactivée');
    const noMvp=fixture('noMvp',{withMvp:false});
    equal(await oneSession.maybeAutoArchive(noMvp,'bot',now),0,'pas de clôture sans MVP');
    const pending=fixture('pending',{pending:true});
    equal(await oneSession.maybeAutoArchive(pending,'bot',now),0,'déclaration non traitée');
    const readFail=fixture('readFail');
    equal(await oneSession.maybeAutoArchive(readFail,'bot',now),0,'lecture échouée');
    assert(!oneSession.getSession('readFail','team',date).closedAt,'session ouverte après échec');
    const changed=fixture('changed',{changed:true});
    equal(await oneSession.maybeAutoArchive(changed,'bot',now),0,'composition remplacée pendant la lecture');
    const voice=fixture('voice',{voice:true});
    equal(await oneSession.maybeAutoArchive(voice,'bot',now),0,'contrôle vocal manquant');
    const ok=fixture('ok');
    equal(await oneSession.maybeAutoArchive(ok,'bot',now),1,'archive automatique réelle dans le stockage simulé');
    assert(oneSession.getSession('ok','team',date).closedAt,'archive persistée');
    equal(await oneSession.maybeAutoArchive(ok,'bot',now+60000),0,'pas de deuxième archivage');
    assert(logs.some(l=>l[0]==='ok'&&l[2]==='session.autoArchive'),'journal auto');
    return checks;
}
module.exports={run};
if(require.main===module){
    const fs=require('node:fs'),path=require('node:path');
    const load=(name,mocks,Clock=Date)=>{const m={exports:{}};new Function('require','module','exports','Date',fs.readFileSync(path.join(__dirname,'..',name),'utf8'))(n=>{if(!(n in mocks))throw Error('Import inattendu '+n);return mocks[n]},m,m.exports,Clock);return m.exports};
    run(load).then(n=>console.log('ONE TOUCH : '+n+' vérifications simulées réussies.')).catch(e=>{console.error(e);process.exitCode=1;});
}
