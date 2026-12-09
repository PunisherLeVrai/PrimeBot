// SESSION — scénarios locaux, aucune connexion à Discord.
async function run(session, store) {
    const assert = (ok, message) => { if (!ok) throw Error(message); };
    const equal = (actual, expected, message) => assert(JSON.stringify(actual) === JSON.stringify(expected), message);
    function throws(fn, part) {
        let error;
        try { fn(); } catch (e) { error = e; }
        assert(error && error.message.includes(part), 'Erreur attendue : ' + part);
    }
    async function rejects(fn, part) {
        let error;
        try { await fn(); } catch (e) { error = e; }
        assert(error && error.message.includes(part), 'Erreur attendue : ' + part);
    }
    const A = '111111111111111111', B = '222222222222222222', team = 'suisse';
    const u1 = '333333333333333333', u2 = '444444444444444444', u3 = '555555555555555555';
    const channelId = '666666666666666666';
    const now = Date.parse('2026-12-08T23:30:00Z'), date = '2026-12-09';
    equal(session.local(now), {date,time:'00:30'}, 'Fuseau de Paris');
    equal(session.local(Date.parse('2026-07-01T22:30:00Z')), {date:'2026-07-02',time:'00:30'}, 'Heure été');
    throws(()=>session.dateKey('2026-02-30'),'Date invalide');
    throws(()=>session.clock('24:00'),'Horaire attendu');
    equal(session.config(A,team).meeting,'20:45','Valeur par défaut');
    throws(()=>session.configure(A,team,{auto:true}),'Configure un salon');
    session.configure(A,team,{voiceChannel:channelId,meeting:'20:30',auto:true});
    throws(()=>session.configure(A,team,{end:'18:00'}),'fin doit être');
    equal(session.config(A,team).meeting,'20:30','Configuration conservée');
    equal(session.config(B,team).meeting,'20:45','Configuration isolée');
    session.open(A,team,date,u1,now);
    throws(()=>session.open(A,team,date,u1,now),'existe déjà');
    assert(!session.getSession(B,team,date),'Session isolée');
    assert(!session.getSession(A,'belgique',date),'Équipe isolée');
    session.declare(A,team,date,'d1',u2,'retard','test',now);
    throws(()=>session.decide(A,'belgique','d1',u1,'accepted'),'introuvable');
    session.decide(A,team,'d1',u1,'accepted',now);
    throws(()=>session.decide(A,team,'d1',u1,'refused'),'déjà été traitée');
    equal(session.declarations(A,team,date)[0].status,'accepted','Décision enregistrée');
    equal(session.declarations(B,team,date),[],'Déclarations isolées');
    session.saveDraft(A,team,u1,{formation:'433',ids:[u1,null,u2]});
    equal(session.getDraft(A,team,u1).ids,[u1,null,u2],'Brouillon sauvegardé');
    assert(!session.getDraft(A,team,u2)&&!session.getDraft(B,team,u1),'Brouillon privé et isolé');
    session.clearDraft(A,team,u1);
    assert(!session.getDraft(A,team,u1),'Brouillon effacé');
    const messageId = String((BigInt(now)-1420070400000n)<<22n);
    const compo = {messageId,channelId,formation:'433',ids:[u1,u2,null],at:now};
    store.change(A,g=>{g.compos[team]=compo;session.archiveComposition(g,team,null,compo,u1);});
    equal(session.history(A,team).length,1,'Historique publication');
    store.change(A,g=>session.archiveComposition(g,team,compo,compo,u1));
    equal(session.history(A,team).length,1,'Historique sans doublon');
    assert(session.sameDayCompo(A,team,date),'Compo du jour de publication');
    assert(!session.sameDayCompo(A,team,'2026-12-10'),'Compo ancienne exclue');
    const groups=session.classify(compo.ids,[new Set([u1,u3]),new Set([u3]),new Set()]);
    equal(groups.yes,[u1],'Présent');
    equal(groups.missing,[u2],'Sans réponse convoqué seulement');
    equal(groups.conflicting,[u3],'Réponse multiple hors compo');
    const channel={id:channelId,guildId:A,isVoiceBased:()=>true,permissionsFor:m=>({has:()=>Boolean(m?.allow)})};
    const guild={id:A,available:true,client:{isReady:()=>true},channels:{fetch:async()=>channel},voiceStates:{cache:new Map([[u1,{channelId}],[u2,{channelId:'other'}]])}};
    const snap=await session.voiceSnapshot(guild,team,date,{allow:true},now);
    equal(snap.present,[u1],'Présence vocale');
    equal(snap.other,[u2],'Autre vocal');
    equal(snap.absent,[],'Absence non inventée');
    await rejects(()=>session.voiceSnapshot(guild,team,date,{allow:false},now),'inaccessible');
    await rejects(()=>session.voiceSnapshot({...guild,available:false},team,date,{allow:true},now),'non disponible');
    session.saveVoice(A,team,date,snap,true);
    session.saveVoice(A,team,date,{...snap,at:now+1000});
    equal(session.getSession(A,team,date).voiceScheduled.at,now,'Contrôle programmé conservé');
    equal(session.getSession(A,team,date).voice.at,now+1000,'Dernier contrôle actualisé');
    const unavailable=await session.collect(guild,{},team,date,{allow:false},now+86400000);
    assert(unavailable.composition===null && unavailable.errors.some(e=>e.includes('Réactions')),'Échec de lecture explicite');
    throws(()=>session.close(A,team,date,u1,{date,team,mvp:[{closed:false}]},now),'MVP');
    session.close(A,team,date,u1,{date,team,mvp:[],errors:[],config:session.config(A,team),declarations:{pending:0,accepted:1,refused:0}},now);
    assert(session.getSession(A,team,date).closedAt,'Archive persistante');
    throws(()=>session.close(A,team,date,u1,{date,team,mvp:[]},now),'déjà terminée');
    throws(()=>session.saveVoice(A,team,date,snap),'terminée');
    return 'SESSION : contrôles locaux réussis.';
}
module.exports={run};
if(require.main===module){
    const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'prime-session-'));
    process.env.PRIME_DATA_DIR=dir;
    delete process.env.PRIME_MVP_FILE;
    const Module=require('node:module');
    const originalLoad=Module._load;
    Module._load=function(name,...args){ return name==='discord.js' ? { PermissionFlagsBits:{ ViewChannel:1 }, MessageFlags:{ Ephemeral:64 } } : originalLoad.call(this,name,...args); };
    const session=require('../src/core/sessionCenter'), store=require('../src/core/mvpStore');
    Module._load=originalLoad;
    run(session,store).then(console.log).catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
}
