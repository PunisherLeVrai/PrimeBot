// SIMPLICITY : scénarios reproductibles avec stockage et interactions Discord simulés.
async function run(load,createHash){
    let checks=0;
    const assert=(ok,label)=>{if(!ok)throw Error(label);checks++};
    const equal=(a,b,label)=>assert(JSON.stringify(a)===JSON.stringify(b),label);
    const data={};
    const initial=()=>({config:{},compos:{},polls:{}});
    const store={get:id=>data[id]||initial(),change:(id,fn)=>{const copy=JSON.parse(JSON.stringify(store.get(id)));const out=fn(copy);data[id]=copy;return out},results:()=>({counts:{},winners:[]})};
    const teams=Array.from({length:27},(_,n)=>({id:'team'+n,nom:'Équipe '+n,playerRoleIds:['role'+n]}));
    const staff={teams:()=>teams,authorized:i=>i.staff===true};
    function builder(){
        const o={data:{},components:[]};let p;
        p=new Proxy(o,{get(obj,k){if(k in obj)return obj[k];if(String(k).startsWith('set'))return v=>{obj.data[k]=v;if(k==='setCustomId')obj.data.custom_id=v;return p};if(k==='addComponents')return (...v)=>{obj.components.push(...v.flat());return p};if(k==='addOptions')return (...v)=>{obj.data.options=v.flat();return p};return undefined}});return p;
    }
    const B=class{constructor(){return builder()}};
    const discord={ActionRowBuilder:B,ButtonBuilder:B,StringSelectMenuBuilder:B,ChannelSelectMenuBuilder:B,ModalBuilder:B,TextInputBuilder:B,ButtonStyle:{Primary:1,Secondary:2,Success:3,Danger:4,Link:5},ChannelType:{GuildVoice:2},TextInputStyle:{Short:1,Paragraph:2},MessageFlags:{Ephemeral:64},PermissionFlagsBits:{Administrator:1,ViewChannel:2,ReadMessageHistory:3}};
    const common={'./mvpStore':store,'./primeReminder':{systems:()=>teams},'./staffTools':staff,'discord.js':discord};
    const session=load('src/core/sessionCenter.js',{...common,'./primeLive':{},'./reactionService':{}});
    const oneTouch=load('src/core/oneTouch.js',{});
    const simple=load('src/core/simplicity.js',{...common,'./oneTouch':oneTouch,'./componentRows':{checkedRows:require('../src/core/componentRows').checkedRows},'node:crypto':{createHash},'./sessionCenter':session,'./primeTheme':{embed:(title,description)=>({title,description}),safe:s=>String(s)},'./primeAudit':{log:()=>{}},'./guildConfig':{getGuildConfig:()=>({})},'./disciplineStore':{getPlayer:()=>({level:0})},'./pseudoStore':{getUserPseudos:()=>null}});
    const actor={id:'111111111111111111',username:'Joueur'},guildId='guildA';
    function interaction(options={}){
        const i={id:'222222222222222222',guildId,user:actor,staff:false,member:{roles:{cache:new Map([['role0',{}],['role1',{}]])}},memberPermissions:{has:()=>false},inGuild:()=>true,isMessageComponent:()=>true,isModalSubmit:()=>false,isFromMessage:()=>false,...options};
        i.reply=async p=>{i.out=p;i.replied=true};
        i.update=async p=>{i.out=p;i.replied=true};
        i.deferUpdate=async()=>{i.deferred=true};
        i.deferReply=async p=>{i.deferred=true;i.flags=p.flags};
        i.editReply=async p=>{i.out=p};
        i.followUp=async p=>{i.out=p};
        i.showModal=async p=>{i.modal=p;i.replied=true};
        return i;
    }
    function layout(p){
        assert(p.components.length<=5,'maximum 5 rangées');
        const ids=new Set();
        for(const row of p.components){
            assert(row.components.length<=5,'maximum 5 composants');
            for(const b of row.components){
                if(b.data.setCustomId){assert(b.data.setCustomId.length<=100,'identifiant Discord valide');assert(!ids.has(b.data.setCustomId),'identifiant unique');ids.add(b.data.setCustomId);}
                if(b.data.options)assert(b.data.options.length<=25,'maximum 25 options');
            }
        }
    }
    const player=interaction(),boss=interaction({staff:true,memberPermissions:{has:n=>n===1}});
    equal(simple.eligible(player,'p').map(t=>t.id),['team0','team1'],'équipes joueur filtrées');
    equal(simple.eligible(player,'s'),[],'pas d’accès staff');
    assert(simple.eligible(boss,'s').length===27,'accès staff');
    assert(!simple.roleMember(player,{playerRoleIds:[guildId]}),'everyone exclu');
    simple.remember(player,'p',teams[1]);
    equal(simple.preferred(player,'p').id,'team1','préférence mémorisée');
    equal(simple.preferred(interaction({guildId:'guildB'}),'p').id,'team0','préférence isolée par serveur');
    equal(simple.preferred(interaction({member:{roles:{cache:new Map([['role0',{}]])}}}),'p').id,'team0','préférence revalidée');
    const page=simple.teamPicker(boss,'s',1);
    equal(page.components[0].components[0].data.options.length,2,'pagination équipes');
    layout(page);layout(simple.playerHome(player,teams[1]));layout(simple.staffHome(boss,teams[0]));layout(simple.staffDetails(boss,teams[0]));layout(simple.playerLanding());
    await simple.open(player,'p');
    equal(player.out.flags,64,'espace joueur privé');
    const outsider=interaction({member:{roles:{cache:new Map()}}});
    await simple.open(outsider,'p');assert(outsider.out.content.includes('Aucun rôle'),'joueur sans rôle refusé');
    const forged=interaction({customId:'simp:p:home:'+simple.token('team8')});
    await simple.handle(forged);assert(forged.out.content.includes('accès retiré'),'équipe forgée refusée');
    const forbidden=interaction({customId:'simp:s:home:'+simple.token('team0')});
    await simple.handle(forbidden);assert(forbidden.out.content.includes('staff'),'bouton staff protégé');
    const notAdmin=interaction({staff:true,customId:'simp:s:settings:'+simple.token('team0')});
    await simple.handle(notAdmin);assert(notAdmin.out.content.includes('Administrateur'),'réglages administrateur');
    const date=session.local().date,tok=simple.token('team0');
    const modal=interaction({customId:'simp:p:declare:'+tok+':retard'});
    await simple.handle(modal);assert(modal.modal?.data.setTitle==='Retard','formulaire joueur');
    const submit=interaction({customId:'simp:p:submit:'+tok+':retard',isMessageComponent:()=>false,isModalSubmit:()=>true,fields:{getTextInputValue:k=>k==='date'?date:'note privée'}});
    await simple.handle(submit);
    equal(submit.flags,64,'formulaire privé');
    equal(session.declarations(guildId,'team0',date)[0].note,'note privée','déclaration enregistrée');
    const revoked=interaction({id:'revoked',customId:'simp:p:submit:'+tok+':retard',isMessageComponent:()=>false,isModalSubmit:()=>true,member:{roles:{cache:new Map()}},fields:submit.fields});
    await simple.handle(revoked);assert(revoked.out.content.includes('accès retiré'),'rôle revérifié au formulaire');
    const decision=interaction({staff:true,customId:'simp:s:decide:'+tok+':'+date+':'+submit.id+':accepted'});
    await simple.handle(decision);
    assert(decision.modal?.data.setTitle==='Valider la déclaration','confirmation avec motif');
    const save=interaction({staff:true,customId:'simp:s:decisionSave:'+tok+':'+date+':'+submit.id+':accepted',isModalSubmit:()=>true,isFromMessage:()=>true,fields:{getTextInputValue:()=> 'Motif staff'}});
    await simple.handle(save);
    equal(session.declarations(guildId,'team0',date)[0].status,'accepted','décision sans saisie ID');
    equal(session.declarations(guildId,'team0',date)[0].decisionReason,'Motif staff','motif enregistré');
    const open=interaction({staff:true,customId:'simp:s:open:'+tok+':'+date});
    await simple.handle(open);assert(session.getSession(guildId,'team0',date),'ouverture bouton');
    const close=interaction({staff:true,customId:'simp:s:close:'+tok+':'+date});
    await simple.handle(close);assert(!session.getSession(guildId,'team0',date).closedAt,'clôture avec confirmation');
    assert(close.out.components[0].components[0].data.setCustomId.includes('confirmClose'),'bouton confirmation');
    const scheduled='guildSchedule',when=Date.parse('2026-12-09T08:00:00Z');
    equal(session.maybeOpenScheduled(scheduled,'bot',when),0,'automatisation inactive par défaut');
    session.configure(scheduled,'team0',{autoOpen:true,openDays:[3],openTime:'08:30'});
    equal(session.maybeOpenScheduled(scheduled,'bot',Date.parse('2026-12-09T07:00:00Z')),0,'avant heure locale');
    equal(session.maybeOpenScheduled(scheduled,'bot',when),1,'ouverture planifiée');
    equal(session.maybeOpenScheduled(scheduled,'bot',when+60000),0,'pas de doublon');
    equal(session.maybeOpenScheduled(scheduled,'bot',Date.parse('2026-12-10T08:00:00Z')),0,'jour non sélectionné');
    let rejected=false;try{session.configure(scheduled,'team0',{openDays:[8]})}catch{rejected=true}
    assert(rejected,'jour invalide refusé');
    equal(session.config(scheduled,'team0').openDays,[3],'configuration précédente conservée');
    return checks;
}
module.exports={run};
if(require.main===module){
    const fs=require('node:fs'),path=require('node:path');
    const load=(name,mocks)=>{const m={exports:{}};new Function('require','module','exports',fs.readFileSync(path.join(__dirname,'..',name),'utf8'))(n=>{if(!(n in mocks))throw Error('Import inattendu '+n);return mocks[n]},m,m.exports);return m.exports};
    run(load,require('node:crypto').createHash).then(n=>console.log('SIMPLICITY : '+n+' vérifications simulées réussies.')).catch(e=>{console.error(e);process.exitCode=1});
}
