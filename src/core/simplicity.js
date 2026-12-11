// SIMPLICITY — panneaux Discord persistants, contrôles d'accès à chaque clic.
// Les panneaux publics ne contiennent jamais de données personnelles.
const { createHash } = require('node:crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
    ChannelSelectMenuBuilder, RoleSelectMenuBuilder, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle,
    MessageFlags, PermissionFlagsBits } = require('discord.js');
const { authorized, reject } = require('./staffTools');
const { embed, safe } = require('./primeTheme');
const { systems } = require('./primeReminder');
const session = require('./sessionCenter');
const oneTouch = require('./oneTouch');
const { checkedRows } = require('./componentRows');
const store = require('./mvpStore');
const { log } = require('./primeAudit');
const { getGuildConfig } = require('./guildConfig');
const { getPlayer } = require('./disciplineStore');
const { getUserPseudos } = require('./pseudoStore');
const quiet = { parse: [] }, ephemeral = MessageFlags.Ephemeral;
const prefix = 'simp:';
const labels = { retard:'Retard', absence:'Absence exceptionnelle', prolongee:'Absence prolongée', depart:'Départ anticipé' };
const statuses = { pending:'En attente', accepted:'Validée', refused:'Refusée', withdrawn:'Retirée' };
const decisionInfo=d=>d.decidedBy?'\nTraité par <@'+d.decidedBy+'>'+(d.decidedAt?' · <t:'+Math.floor(d.decidedAt/1000)+':f>':'')+(d.decisionReason?'\nMotif : '+safe(d.decisionReason,250):''):'';
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const button = (id,label,style=ButtonStyle.Secondary,disabled=false) =>
    new ButtonBuilder().setCustomId(prefix+id).setLabel(label).setStyle(style).setDisabled(disabled);
const link = (url,label) => new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(label);
const select = (id,placeholder,options) => new StringSelectMenuBuilder().setCustomId(prefix+id).setPlaceholder(placeholder).addOptions(options);
const token = id => createHash('sha256').update(String(id)).digest('hex').slice(0,20);
const admin = i => Boolean(i.memberPermissions?.has(PermissionFlagsBits.Administrator));
const roleMember = (i,t) => !i.user?.bot && (t.playerRoleIds||[]).some(id=>String(id)!==String(i.guildId) &&
    (i.member?.roles?.cache?.has(String(id)) || (Array.isArray(i.member?.roles) && i.member.roles.includes(String(id)))));
function eligible(i, scope) {
    if (!i.inGuild() || (scope==='s' && !authorized(i))) return [];
    return systems(i.guildId).filter(t=>scope==='s' || roleMember(i,t));
}
function preferred(i,scope,list=eligible(i,scope)) {
    const saved=store.get(i.guildId).simplicity?.[scope]?.[i.user.id];
    return list.find(t=>String(t.id)===saved)||list[0]||null;
}
function remember(i,scope,t) {
    if (!eligible(i,scope).some(x=>String(x.id)===String(t.id))) throw Error('Équipe non autorisée.');
    const saved=store.get(i.guildId).simplicity?.[scope]?.[i.user.id];
    if(saved===String(t.id)) return;
    store.change(i.guildId,g=>{
        const prefs=g.simplicity ||= {};
        (prefs[scope] ||= {})[i.user.id]=String(t.id);
    });
}
function resolve(i,scope,tok) {
    const matches=eligible(i,scope).filter(t=>token(t.id)===tok);
    if(matches.length!==1) throw Error('Équipe supprimée ou accès retiré. Rouvre ton panneau.');
    return matches[0];
}
function key(i,t) { return session.resolveTeam(i.guildId,String(t.id)).key; }
function heading(t) { return safe(t.nom||t.name||t.id,90); }
function id(scope,action,t,...args) { return [scope,action,token(t.id),...args].join(':'); }
function payload(title,description,components=[]) { return { content:null, embeds:[embed(title,description)], components:checkedRows(components), allowedMentions:quiet }; }
function playerLanding() {
    return payload('PRIMEBOT • ESPACE JOUEUR','Clique pour consulter tes informations personnelles, ta convocation ou déclarer un retard. Les réponses restent privées.',
        [row(button('player','Ouvrir mon espace',ButtonStyle.Primary))]);
}
// Un lien direct n'est affiché que si le salon est déjà connu et visible par le joueur.
function cachedMessageLink(i,channelId,messageId) {
    if(!/^\d{17,20}$/.test(String(channelId))||!/^\d{17,20}$/.test(String(messageId)))return null;
    const c=i.guild?.channels?.cache?.get(channelId);
    if(!c||String(c.guildId)!==String(i.guildId)||c.isThread?.()||!c.permissionsFor(i.member)?.has(PermissionFlagsBits.ViewChannel)||!c.permissionsFor(i.member)?.has(PermissionFlagsBits.ReadMessageHistory))return null;
    return 'https://discord.com/channels/'+i.guildId+'/'+channelId+'/'+messageId;
}
function playerHome(i,t) {
    const date=session.local().date,day=(new Date(date+'T12:00:00Z').getUTCDay()+6)%7;
    const url=cachedMessageLink(i,t.disposChannelId,t.dispoMessageIds?.[day]);
    return payload('MON ESPACE','**'+heading(t)+'** • '+date+'\nRéponds aux disponibilités et aux convocations sur les publications officielles.',[
        row(url?link(url,'Répondre aux disponibilités'):button(id('p','availability',t),'Mes disponibilités',ButtonStyle.Primary),button(id('p','compo',t),'Ma convocation',ButtonStyle.Primary)),
        row(button(id('p','declareMenu',t),'Signaler un retard ou une absence'),button(id('p','profile',t),'Mon profil')),
        row(button(id('p','myDeclarations',t),'Mes déclarations')),
        row(button('p:teams:0','Changer d’équipe',ButtonStyle.Secondary,eligible(i,'p').length<2),button(id('p','home',t),'Actualiser'))
    ]);
}
function declarationMenu(t) {
    return payload('SIGNALER UNE INDISPONIBILITÉ','Choisis le motif. La déclaration reste privée, sans changement automatique de sanction.',[
        row(button(id('p','declare',t,'retard'),'Retard'),button(id('p','declare',t,'absence'),'Absence exceptionnelle')),
        row(button(id('p','declare',t,'prolongee'),'Absence prolongée'),button(id('p','declare',t,'depart'),'Départ anticipé')),
        row(button(id('p','myDeclarations',t),'Mes déclarations'),button(id('p','home',t),'Retour'))
    ]);
}
function staffHome(i,t,note='') {
    const k=key(i,t),stamp=session.local(),date=stamp.date,cfg=session.config(i.guildId,k);
    const rec=session.getSession(i.guildId,k,date),c=session.sameDayCompo(i.guildId,k,date);
    const pending=session.declarations(i.guildId,k,date).filter(d=>d.status==='pending').length;
    const data=store.get(i.guildId);
    const polls=Object.values(data.polls||{}).filter(p=>String(p.team)===k&&Number.isFinite(p.started)&&session.local(p.started).date===date);
    const day=(new Date(date+'T12:00:00Z').getUTCDay()+6)%7+1;
    const plan=oneTouch.stage({time:stamp.time,day,cfg,record:rec,composition:c,pending,polls,mvpEnabled:data.config?.enabled!==false,checkpoint:oneTouch.checkTime(t)});
    const args=plan.action==='declarations'?[date,0]:['open','close','report'].includes(plan.action)?[date]:[];
    const lines=['**'+heading(t)+' • '+date+' • '+stamp.time+'**','',
        '**'+plan.title+'**',plan.description,'',
        'Session : '+(rec?.closedAt?'archivée':rec?'ouverte':'non ouverte'),
        'Composition : '+(c?c.ids.filter(Boolean).length+'/11 joueurs':'non publiée aujourd’hui'),
        'Déclarations à traiter : '+pending,
        note?'\n'+safe(note,350):'',
        '\nAction conseillée selon l’heure et les données enregistrées. Actualise pour la recalculer.'];
    return payload('PRIMEBOT • MA SOIRÉE',lines.join('\n'),[
        row(button(id('s',plan.action,t,...args),plan.label,ButtonStyle.Primary)),
        row(button(id('s','details',t),'Toutes les actions'),...(plan.action==='declarations'?[]:[button(id('s','declarations',t,date,0),'Retards & absences'+(pending?' ('+pending+')':''))]),button(id('s','home',t),'Actualiser')),
        row(button('s:teams:0','Changer d’équipe',ButtonStyle.Secondary,eligible(i,'s').length<2),button('s:main','Accueil PRIME'))
    ]);
}
function staffDetails(i,t,note='') {
    const k=key(i,t),date=session.local().date,cfg=session.config(i.guildId,k);
    const rec=session.getSession(i.guildId,k,date), c=session.sameDayCompo(i.guildId,k,date);
    const pending=session.declarations(i.guildId,k,date).filter(d=>d.status==='pending').length;
    const voice=rec?.voice;
    const lines=['**'+heading(t)+' • '+date+'**',
        rec?.closedAt?'Session terminée':rec?'Session ouverte':'Session à ouvrir',
        'Validation : '+cfg.confirm+' · Vocal : '+cfg.meeting+' · Fin : '+cfg.end,
        'Composition : '+(c?c.ids.filter(Boolean).length+'/11 joueurs':'non publiée pour ce jour'),
        'Contrôle vocal : '+(voice?voice.present.length+' présents au dernier contrôle':cfg.auto?'automatique activé':'manuel'),
        'Déclarations à traiter : '+pending,
        note?'\n'+safe(note,350):'',
        '\nLes données live sont lues à la demande via Bilan / Convocations.'];
    return payload('PRIMEBOT • SESSION DU JOUR',lines.join('\n'),[
        row(button(id('s','availability',t),'Disponibilités',ButtonStyle.Primary),button(id('s','quickCompo',t),'Composition',ButtonStyle.Primary),button(id('s','convocations',t),'Convocations'),button(id('s','voice',t),'Contrôle vocal',ButtonStyle.Secondary,!rec||Boolean(rec.closedAt))),
        row(button(id('s','declarations',t,date,0),'Retards & absences'),button(id('s','mvp',t),'MVP'),button(id('s','report',t,date),'Bilan du jour')),
        row(button(id('s','open',t,date),'Ouvrir',ButtonStyle.Success,Boolean(rec)),button(id('s','close',t,date),'Terminer',ButtonStyle.Danger,!rec||Boolean(rec.closedAt)),button(id('s','details',t),'Actualiser')),
        row(button('s:teams:0','Changer d’équipe',ButtonStyle.Secondary,eligible(i,'s').length<2),button(id('s','week',t),'Vue semaine'),button(id('s','settings',t),'Réglages',ButtonStyle.Secondary,!admin(i))),
        row(button('s:archive:'+token(t.id),'Bilans archivés'),button(id('s','pendingSessions',t),'Sessions à terminer'),button(id('s','voiceDates',t),'Historique vocal'),button(id('s','cleanupRoles',t,date),'Rôle Convoqué'),button(id('s','home',t),'Ma soirée'))
    ]);
}
function teamPicker(i,scope,page) {
    const list=eligible(i,scope);
    if(!list.length) throw Error(scope==='s'?'Accès réservé au staff.':'Aucune équipe joueur accessible.');
    const max=Math.max(0,Math.ceil(list.length/25)-1);
    if(!Number.isInteger(page)||page<0||page>max)throw Error('Page invalide.');
    const p=preferred(i,scope,list);
    return payload('CHOISIR UNE ÉQUIPE','Page '+(page+1)+'/'+(max+1),[
        row(select(scope+':choose','Équipe',list.slice(page*25,(page+1)*25).map(t=>({label:heading(t),value:token(t.id)})))),
        row(button(scope+':teams:'+(page-1),'Précédent',ButtonStyle.Secondary,page===0),
            button(scope+':teams:'+(page+1),'Suivant',ButtonStyle.Secondary,page===max),
            button(id(scope,'home',p),'Retour'))
    ]);
}
function homeFor(i,scope,t,note) { return scope==='s'?staffHome(i,t,note):playerHome(i,t); }
async function open(i,scope) {
    if(!i.inGuild())return i.reply({content:'Commande réservée aux serveurs.',flags:ephemeral});
    const t=preferred(i,scope);
    if(!t)return i.reply({content:scope==='s'?'Accès réservé au staff.':'Aucun rôle joueur configuré pour ton compte.',flags:ephemeral});
    return i.reply({...homeFor(i,scope,t),flags:ephemeral});
}
async function accessible(i,channelId,history=false) {
    if(!channelId)throw Error('Salon non configuré.');
    const c=await i.guild.channels.fetch(channelId);
    if(!c||String(c.guildId)!==String(i.guildId)||c.isThread?.()||!c.permissionsFor(i.member)?.has(PermissionFlagsBits.ViewChannel)||
        (history&&!c.permissionsFor(i.member)?.has(PermissionFlagsBits.ReadMessageHistory)))throw Error('Salon inaccessible.');
    return c;
}
async function messageLink(i,channelId,messageId) {
    if(!messageId)throw Error('Message non configuré pour cette date.');
    const c=await accessible(i,channelId,true);
    if(!c.messages?.fetch)throw Error('Salon de messages inaccessible.');
    const m=await c.messages.fetch(messageId);
    if(!m)throw Error('Message introuvable.');
    return 'https://discord.com/channels/'+i.guildId+'/'+c.id+'/'+m.id;
}
const backPlayer=t=>row(button(id('p','home',t),'Retour'));
const backStaff=t=>row(button(id('s','home',t),'Retour session'));
async function personal(i,t,action) {
    const k=key(i,t),date=session.local().date;
    if(action==='availability'){
        const day=(new Date(date+'T12:00:00Z').getUTCDay()+6)%7;
        const url=await messageLink(i,t.disposChannelId,t.dispoMessageIds?.[day]);
        return payload('MES DISPONIBILITÉS',heading(t)+' • '+date+'\nRéponds sur le message officiel avec ✅ ou ❌. Le système habituel reste inchangé.',[row(link(url,'Ouvrir les disponibilités')),backPlayer(t)]);
    }
    if(action==='compo'){
        const c=session.sameDayCompo(i.guildId,k,date);
        if(!c)return payload('MA CONVOCATION','Aucune composition du jour enregistrée pour cette équipe.',[backPlayer(t)]);
        const url=await messageLink(i,c.channelId,c.messageId);
        const fresh=session.sameDayCompo(i.guildId,k,date);
        if(!fresh||fresh.messageId!==c.messageId||fresh.at!==c.at)throw Error('La composition a changé. Actualise ton espace.');
        return payload('MA CONVOCATION',c.ids.includes(i.user.id)?'Tu figures dans la composition du jour. Confirme ta présence sur la publication.':'Tu ne figures pas dans le onze enregistré. Tu peux néanmoins répondre sur la publication si nécessaire.',[row(link(url,'Voir la composition')),backPlayer(t)]);
    }
    if(action==='myDeclarations')return myDeclarations(i,t,0);
    if(action==='profile'){
        const p=getUserPseudos(i.guildId,i.user.id), d=getPlayer(i.guildId,i.user.id);
        const published=Object.values(store.get(i.guildId).polls||{}).filter(x=>x.closed&&x.published&&String(x.team)===k);
        let wins=0,podiums=0;
        for(const poll of published){
            const r=store.results(poll), mine=r.counts[i.user.id]||0;
            if(r.winners.includes(i.user.id))wins++;
            if(mine>0&&[...new Set(Object.values(r.counts).filter(v=>v>0))].sort((a,b)=>b-a).slice(0,3).includes(mine))podiums++;
        }
        const rows=[];
        const pseudoChannel=getGuildConfig(i.guildId)?.pseudoScanChannelId;
        if(pseudoChannel)try{
            const c=await accessible(i,pseudoChannel);
            rows.push(row(link('https://discord.com/channels/'+i.guildId+'/'+c.id,'Ouvrir le salon pseudo')));
        }catch{}
        rows.push(backPlayer(t));
        return payload('MON PROFIL',heading(t)+'\nPseudo enregistré : '+safe(p?.pseudo||i.user.username,80)+'\nMVP gagnés : '+wins+'\nPodiums : '+podiums+'\nNiveau disciplinaire enregistré : '+(d.level?'A'+d.level:'0')+'\nPour modifier ton pseudo, utilise le salon prévu par ton club.',rows);
    }
    throw Error('Action inconnue.');
}
function myDeclarations(i,t,page=0,note=''){
    const k=key(i,t),all=Object.values(session.state(i.guildId).declarations).filter(d=>d.team===k&&d.userId===i.user.id).sort((a,b)=>b.at-a.at);
    const max=Math.max(0,Math.ceil(all.length/5)-1);
    if(!Number.isInteger(page)||page<0||page>max)throw Error('Page invalide.');
    const items=all.slice(page*5,page*5+5),available=items.filter(d=>session.canWithdraw(i.guildId,k,d,i.user.id));
    const rows=[];
    if(available.length)rows.push(row(select(id('p','withdrawPick',t),'Retirer une déclaration',available.map(d=>({label:d.date+' · '+labels[d.type],description:statuses[d.status],value:d.id})))));
    rows.push(row(button(id('p','withdrawPage',t,page-1),'Précédent',ButtonStyle.Secondary,page===0),button(id('p','withdrawPage',t,page+1),'Suivant',ButtonStyle.Secondary,page===max),button(id('p','home',t),'Retour')));
    return payload('MES DÉCLARATIONS', 'Page '+(page+1)+'/'+(max+1)+'\n\n'+(items.map(d=>d.date+' • '+labels[d.type]+' • '+statuses[d.status]+'\n' +safe(d.note||'Aucune précision',300)+decisionInfo(d)).join('\n\n')||'Aucune déclaration.')+(note?'\n\n'+safe(note,250):''),rows);
}
async function notifyWithdrawal(i,t,d){
    const channelId=t.reportChannelId||getGuildConfig(i.guildId)?.staffReportsChannelId;
    if(!channelId)return false;
    try{
        const channel=await i.guild.channels.fetch(channelId);
        if(!channel||String(channel.guildId)!==String(i.guildId)||!require('./staffVisibility').isStaffChannel(channel,i.guild)||!channel.permissionsFor(i.guild.members.me)?.has(PermissionFlagsBits.SendMessages))return false;
        await channel.send({content:'Déclaration retirée • '+heading(t)+' • '+d.date+' • <@'+d.userId+'>. Consultez Retards & absences.',allowedMentions:quiet});
        return true;
    }catch{return false;}
}
const fmtTime=ts=>ts==null?'—':'<t:'+Math.floor(ts/1000)+':t>';
const fmtDuration=ms=>Math.floor((ms||0)/60000)+' min';
async function voiceDetail(i,t,target,page=0,playerId=null){
    const k=key(i,t),date=session.dateKey(target),rec=session.getSession(i.guildId,k,date);
    const tracking=rec?.voiceTracking;
    if(!tracking)throw Error('Aucun suivi vocal V2 enregistré pour cette date. Active le suivi dans les réglages.');
    // Ne jamais afficher de données vocales si les salons source ne sont plus accessibles.
    await accessible(i,tracking.channelId);
    const compo= session.sameDayCompo(i.guildId,k,date);
    const compoChannel=tracking.compoChannelId||compo?.channelId||rec.summary?.composition?.channelId;
    if(!compoChannel)throw Error('Salon de composition historique non vérifiable.');
    await accessible(i,compoChannel);
    for(const source of tracking.sourceChannels||[])if(source!==tracking.channelId&&source!==compoChannel)await accessible(i,source);
    const v=require('./voiceControl').report(rec,session.config(i.guildId,k));
    const declared=session.declarations(i.guildId,k,date);
    const justification=id=>declared.filter(d=>d.userId===id&&d.status==='accepted').map(d=>labels[d.type]).join(', ');
    const rows=[];
    if(playerId){
        const p=v.players.find(x=>x.id===playerId);
        if(!p)throw Error('Joueur introuvable.');
        const max=Math.max(0,Math.ceil(p.events.length/12)-1);
        if(!Number.isInteger(page)||page<0||page>max)throw Error('Page invalide.');
        const lines=['<@'+p.id+'>','Première présence observée : '+fmtTime(p.first),'Dernière présence observée : '+fmtTime(p.last),'Dernière sortie observée : '+fmtTime(p.lastLeave),'Temps estimé dans le vocal : '+fmtDuration(p.presentMs),'Temps non vérifiable entre observations : '+fmtDuration(p.unknownMs),'Entrées / sorties confirmées : '+p.joins+' / '+p.leaves,'Écart observé au rendez-vous : '+(p.observedDelay===null?'inconnu':p.observedDelay+' min'),'Sortie avant la fin observée : '+(p.earlyObserved?'oui (à vérifier)':'non établie'),'Déclarations validées : '+(justification(p.id)||'aucune'),'', 'Chronologie '+(page+1)+'/'+(max+1)+(p.omitted?' ('+p.omitted+' événements anciens non conservés)':''),...p.events.slice(page*12,page*12+12).map(e=>fmtTime(e.at)+' • '+({present:'Vocal officiel',other:'Autre vocal',absent:'Non connecté',gap:'Interruption de suivi'}[e.status]||e.status))];
        rows.push(row(button(id('s','voicePlayer',t,date,p.id,page-1),'Précédent',ButtonStyle.Secondary,page===0),button(id('s','voicePlayer',t,date,p.id,page+1),'Suivant',ButtonStyle.Secondary,page===max),button(id('s','voiceHistory',t,date),'Retour')));
        return payload('VOCAL • FICHE INDIVIDUELLE',lines.join('\n'),rows);
    }
    const status={present:'Dans le vocal',other:'Autre vocal',absent:'Non connecté'};
    const lines=['**'+heading(t)+' • '+date+'**','Observations de '+fmtTime(v.startedAt)+' à '+fmtTime(v.lastAt)+(v.stale?' · suivi interrompu / ancien':''),'Convoqués suivis : '+v.players.length,'Dans le vocal au dernier relevé : '+v.players.filter(p=>p.status==='present').length,'Changements de composition/salon : '+v.revisions,'','**Détail des joueurs**',...v.players.map(p=>'<@'+p.id+'> • '+status[p.status]+' • arrivée '+fmtTime(p.first)+' • '+fmtDuration(p.presentMs)+(p.lateObserved?' · écart observé '+p.observedDelay+' min':'')+(p.earlyObserved?' · sortie anticipée à vérifier':'')+(justification(p.id)?' · déclaration validée':'')),'','Les temps sont estimés et les périodes hors ligne ne sont pas assimilées à des absences. Aucun avertissement automatique.'];
    if(v.players.length)rows.push(row(select(id('s','voicePick',t,date),'Consulter la chronologie d’un joueur',v.players.slice(0,25).map(p=>({label:safe(i.guild.members.cache.get(p.id)?.displayName||p.id,100),value:p.id})))));
    rows.push(row(button(id('s','voiceHistory',t,date),'Actualiser'),button(id('s','voiceDates',t),'Historique'),button(id('s','home',t),'Ma soirée')));
    if(date===session.local().date&&!rec.closedAt)rows.push(row(button(id('s','voiceReminder',t,date),'Relancer les absents')));
    return payload('VOCAL CONTROL V2',lines.join('\n'),rows);
}
function input(customId,label,style,required,max,value) {
    const b=new TextInputBuilder().setCustomId(customId).setLabel(label).setStyle(style).setRequired(required).setMaxLength(max);
    if(value)b.setValue(value);
    return row(b);
}
function declarationModal(t,type){
    if(!Object.hasOwn(labels,type))throw Error('Type invalide.');
    return new ModalBuilder().setCustomId(prefix+id('p','submit',t,type)).setTitle(labels[type]).addComponents(
        input('date','Date AAAA-MM-JJ',TextInputStyle.Short,true,10,session.local().date),
        input('note','Précision facultative',TextInputStyle.Paragraph,false,350,''));
}
function settingsPayload(i,t){
    if(!admin(i))throw Error('Administrateur requis.');
    const cfg=session.config(i.guildId,key(i,t));
    return payload('SESSION • RÉGLAGES',heading(t)+'\nValidation : '+cfg.confirm+'\nRendez-vous : '+cfg.meeting+'\nFin : '+cfg.end+'\nSalon vocal : '+(cfg.voiceChannel?'<#'+cfg.voiceChannel+'>':'Non configuré')+'\nContrôle vocal automatique : '+(cfg.auto?'ON':'OFF')+
        '\nOuverture automatique : '+(cfg.autoOpen?'ON':'OFF')+(cfg.autoOpen?' ('+cfg.openTime+' · jours '+cfg.openDays.join(', ')+')':'')+
        '\nArchivage automatique : '+(cfg.autoArchive?'ON':'OFF')+
        '\nSuivi vocal V2 : '+(cfg.voiceTracking?'ON':'OFF')+' · tolérance '+(cfg.voiceGrace||0)+' min'+
        '\nLes horaires utilisent Europe/Paris. Les compositions existantes ne sont pas modifiées.',[
        row(new ChannelSelectMenuBuilder().setCustomId(prefix+id('s','setVoice',t)).setPlaceholder('Choisir le salon vocal').setChannelTypes(ChannelType.GuildVoice).setMinValues(1).setMaxValues(1)),
        row(button(id('s','hours',t),'Modifier les horaires'),button(id('s','toggleVoice',t),cfg.auto?'Désactiver contrôle auto':'Activer contrôle auto')),
        row(button(id('s','schedule',t),'Ouverture automatique'),button(id('s','archiveToggle',t),cfg.autoArchive?'Désactiver archivage auto':'Activer archivage auto')),
        row(button(id('s','trackingToggle',t),cfg.voiceTracking?'Désactiver suivi vocal':'Activer suivi vocal'),button(id('s','voiceGrace',t),'Tolérance retard')),
        row(button('s:clubHome','Mon club'),button(id('s','home',t),'Retour session'))
    ]);
}
function hoursModal(i,t) {
    const c=session.config(i.guildId,key(i,t));
    return new ModalBuilder().setCustomId(prefix+id('s','saveHours',t)).setTitle('Horaires de session').addComponents(
        input('confirm','Validation HH:MM',TextInputStyle.Short,true,5,c.confirm),
        input('meeting','Rendez-vous HH:MM',TextInputStyle.Short,true,5,c.meeting),
        input('end','Fin HH:MM',TextInputStyle.Short,true,5,c.end));
}
function scheduleModal(i,t) {
    const c=session.config(i.guildId,key(i,t));
    return new ModalBuilder().setCustomId(prefix+id('s','saveSchedule',t)).setTitle('Ouverture automatique').addComponents(
        input('enabled','Activer : oui / non',TextInputStyle.Short,true,3,c.autoOpen?'oui':'non'),
        input('days','Jours : 1=lundi ... 7=dimanche',TextInputStyle.Short,true,20,(c.openDays||[1,2,3,4,5,7]).join(',')),
        input('time','Heure d’ouverture HH:MM',TextInputStyle.Short,true,5,c.openTime||'08:00'));
}
function declarationsPayload(i,t,date,page,note=''){
    const all=session.declarations(i.guildId,key(i,t),session.dateKey(date));
    const max=Math.max(0,Math.ceil(all.length/5)-1);
    if(!Number.isInteger(page)||page<0||page>max)throw Error('Page invalide.');
    const items=all.slice(page*5,page*5+5), pending=items.filter(d=>d.status==='pending');
    const rows=[];
    if(pending.length)rows.push(row(select(id('s','pickDecl',t,date),'Choisir un dossier à traiter',pending.map(d=>({label:safe(labels[d.type]+' · '+(i.guild?.members?.cache?.get(d.userId)?.displayName||d.userId),100),value:d.id})))));
    rows.push(row(button(id('s','declarations',t,date,page-1),'Précédent',ButtonStyle.Secondary,page===0),button(id('s','declarations',t,date,page+1),'Suivant',ButtonStyle.Secondary,page===max),button(id('s','declarations',t,date,page),'Actualiser')));
    rows.push(backStaff(t));
    return payload('RETARDS & ABSENCES',date+' · page '+(page+1)+'/'+(max+1)+'\n\n'+(items.map(d=>'<@'+d.userId+'> • '+labels[d.type]+' • '+statuses[d.status]+'\n' +safe(d.note||'Aucune précision',350)+decisionInfo(d)).join('\n\n')||'Aucune déclaration.')+(note?'\n\n'+safe(note,200):''),rows);
}
function archivePayload(i,t){
    const records=Object.values(session.state(i.guildId).sessions).filter(r=>r.team===key(i,t)&&r.closedAt).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,25);
    const rows=records.length?[row(select(id('s','archSelect',t),'Choisir un bilan',records.map(r=>({label:r.date,value:r.date}))))]:[];
    rows.push(backStaff(t));
    return payload('BILANS ARCHIVÉS','Choisis une des 25 dernières sessions clôturées.',rows);
}
function clubPayload(i,t){
    const a=admin(i);
    return payload('MON CLUB','**'+heading(t)+'**\nParamètres de session par équipe. Le MVP reste configuré pour le serveur entier. Les autres paramètres ouvrent les assistants existants.',[
        row(button(id('s','settings',t),'Sessions & horaires',ButtonStyle.Primary,!a),button(id('s','mvpSettings',t),'MVP',ButtonStyle.Secondary,!a)),
        row(new ButtonBuilder().setCustomId('fluid:setup').setLabel('Rôles, équipes & automations').setStyle(ButtonStyle.Secondary).setDisabled(!a),new ButtonBuilder().setCustomId('dash:automation').setLabel('Centre des automatisations').setStyle(ButtonStyle.Secondary)),
        row(button('s:clubTeams:0','Changer d’équipe',ButtonStyle.Secondary,eligible(i,'s').length<2),button('s:main','Accueil PRIME'))
    ]);
}
function clubTeamPicker(i,page){
    const list=eligible(i,'s'),max=Math.max(0,Math.ceil(list.length/25)-1);
    if(!list.length||!Number.isInteger(page)||page<0||page>max)throw Error('Page invalide.');
    return payload('MON CLUB • ÉQUIPES','Page '+(page+1)+'/'+(max+1),[
        row(select('s:clubChoose','Équipe',list.slice(page*25,(page+1)*25).map(t=>({label:heading(t),value:token(t.id)})))),
        row(button('s:clubTeams:'+(page-1),'Précédent',ButtonStyle.Secondary,page===0),button('s:clubTeams:'+(page+1),'Suivant',ButtonStyle.Secondary,page===max),button('s:clubHome','Retour'))
    ]);
}
function mvpSettings(i,t,view='main'){
    if(!admin(i))throw Error('Administrateur requis.');
    const cfg=store.get(i.guildId).config||{};
    const text='Module : '+(cfg.enabled===false?'OFF':'ON')+'\nDurée : '+(cfg.duration||30)+' min\nSalon des votes : '+(cfg.voteChannel?'<#'+cfg.voteChannel+'>':'Non défini')+
        '\nSalon des résultats : '+(cfg.resultChannel?'<#'+cfg.resultChannel+'>':'Salon de vote')+
        '\nRôle votants : '+(cfg.voterRole?'<@&'+cfg.voterRole+'>':'Candidats')+
        '\nRôle récompense : '+(cfg.rewardRole?'<@&'+cfg.rewardRole+'>':'Aucun');
    const back=row(button(id('s','mvpSettings',t),'Retour MVP'),button('s:clubHome','Mon club'));
    if(view==='channels')return payload('MVP • SALONS',text,[
        row(new ChannelSelectMenuBuilder().setCustomId(prefix+id('s','mvpChannel',t,'voteChannel')).setPlaceholder('Salon des votes').setChannelTypes(ChannelType.GuildText).setMinValues(1).setMaxValues(1)),
        row(new ChannelSelectMenuBuilder().setCustomId(prefix+id('s','mvpChannel',t,'resultChannel')).setPlaceholder('Salon des résultats').setChannelTypes(ChannelType.GuildText).setMinValues(1).setMaxValues(1)),
        back
    ]);
    if(view==='roles')return payload('MVP • RÔLES',text,[
        row(new RoleSelectMenuBuilder().setCustomId(prefix+id('s','mvpRole',t,'voterRole')).setPlaceholder('Rôle autorisé à voter').setMinValues(1).setMaxValues(1)),
        row(new RoleSelectMenuBuilder().setCustomId(prefix+id('s','mvpRole',t,'rewardRole')).setPlaceholder('Rôle de récompense').setMinValues(1).setMaxValues(1)),
        back
    ]);
    return payload('MVP • CONFIGURATION DU SERVEUR',text,[
        row(button(id('s','mvpToggle',t),cfg.enabled===false?'Activer':'Désactiver'),button(id('s','mvpDuration',t),'Durée du vote')),
        row(button(id('s','mvpSettings',t,'channels'),'Choisir les salons'),button(id('s','mvpSettings',t,'roles'),'Choisir les rôles')),
        row(button('s:clubHome','Mon club'),button(id('s','home',t),'Ma soirée'))
    ]);
}
function pendingSessions(i,t){
    const today=session.local().date,k=key(i,t);
    const records=Object.values(session.state(i.guildId).sessions||{}).filter(r=>r.team===k&&!r.closedAt&&r.date<today).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,25);
    const rows=records.length?[row(select(id('s','pendingSelect',t),'Choisir une session passée',records.map(r=>({label:r.date,value:r.date}))))]:[];
    rows.push(backStaff(t));
    return payload('SESSIONS À TERMINER',records.length?'Les disponibilités historiques ne seront pas relues depuis les messages hebdomadaires. Vérifie le bilan avant toute clôture.':'Aucune ancienne session ouverte.',rows);
}
function isStaffAction(i,action){
    if(!authorized(i))throw Error('Accès réservé au staff.');
    if(['settings','setVoice','hours','saveHours','toggleVoice','schedule','saveSchedule','archiveToggle','archiveEnable','mvpSettings','mvpToggle','mvpDuration','mvpSaveDuration','mvpChannel','mvpRole','trackingToggle','trackingEnable','voiceGrace','voiceGraceSave'].includes(action)&&!admin(i))throw Error('Administrateur requis.');
}
async function staffAction(i,t,action,args){
    const k=key(i,t),date=session.local().date;
    if(action==='home')return i.update(staffHome(i,t));
    if(action==='availability'){
        await i.deferUpdate();const day=(new Date(date+'T12:00:00Z').getUTCDay()+6)%7;
        return i.editReply(await require('./dashboardUI').availability(i,t,day));
    }
    if(action==='cleanupRoles'){
        await i.deferUpdate();const target=session.dateKey(args[0]);
        const cleanup=require('./convocationCleanup');
        return i.editReply(payload('RÔLE CONVOQUÉ',target+'\n'+cleanup.describe(cleanup.status(i.guildId,k,target)),[row(button(id('s','retryCleanup',t,target),'Retenter les retraits',ButtonStyle.Primary,!cleanup.status(i.guildId,k,target)?.pending?.length),button(id('s','home',t),'Ma soirée'))]));
    }
    if(action==='retryCleanup'){
        const target=session.dateKey(args[0]);await i.deferUpdate();
        const cleanup=require('./convocationCleanup');await cleanup.run(i.guild,{team:k,date:target,force:true});
        return i.editReply(payload('RÔLE CONVOQUÉ',target+'\n'+cleanup.describe(cleanup.status(i.guildId,k,target)),[row(button(id('s','cleanupRoles',t,target),'Actualiser'),button(id('s','home',t),'Ma soirée'))]));
    }
    if(action==='details')return i.update(staffDetails(i,t));
    if(['availability','compo','quickCompo','quickMvp','mvp','week'].includes(action)){
        const view={availability:'dispo',compo:'compositions',quickCompo:'quickCompo',quickMvp:'quickMvp',mvp:'mvp',week:'session'}[action];
        return require('./fluidity').openAssistant(i,view,String(t.id));
    }
    if(action==='settings')return i.update(settingsPayload(i,t));
    if(action==='trackingToggle'){
        const cfg=session.config(i.guildId,k);
        if(cfg.voiceTracking){session.configure(i.guildId,k,{voiceTracking:false});require('./voiceControl').interrupt();log(i.guildId,i.user.id,'session.config',k,{});return i.update(settingsPayload(i,t));}
        return i.update(payload('SUIVI VOCAL V2','Enregistre les états vocaux observés des joueurs convoqués, pendant les sessions ouvertes. Informe les joueurs avant activation. Aucune conversation n’est enregistrée ; aucune sanction automatique.',[row(button(id('s','trackingEnable',t),'Activer',ButtonStyle.Success),button(id('s','settings',t),'Annuler'))]));
    }
    if(action==='trackingEnable'){
        const cfg=session.config(i.guildId,k);
        await i.deferUpdate();
        const c=await accessible(i,cfg.voiceChannel);
        if(!c.isVoiceBased?.()||!i.guild.members.me||!c.permissionsFor(i.guild.members.me)?.has(PermissionFlagsBits.ViewChannel))throw Error('Salon vocal non visible par PrimeBot.');
        session.configure(i.guildId,k,{voiceTracking:true});require('./voiceControl').interrupt();
        log(i.guildId,i.user.id,'session.config',k,{});
        return i.editReply(settingsPayload(i,t));
    }
    if(action==='voiceGrace'){
        const cfg=session.config(i.guildId,k);
        return i.showModal(new ModalBuilder().setCustomId(prefix+id('s','voiceGraceSave',t)).setTitle('Tolérance de retard').addComponents(input('minutes','Minutes (0 à 30)',TextInputStyle.Short,true,2,String(cfg.voiceGrace||0))));
    }
    if(action==='voiceGraceSave'){
        if(!i.isModalSubmit?.()||!i.isFromMessage?.())throw Error('Formulaire requis.');
        const value=i.fields.getTextInputValue('minutes').trim();
        if(!/^\d{1,2}$/.test(value))throw Error('Tolérance invalide.');
        session.configure(i.guildId,k,{voiceGrace:Number(value)});
        log(i.guildId,i.user.id,'session.config',k,{});
        return i.update(settingsPayload(i,t));
    }
    if(action==='voiceDates'){
        const records=Object.values(session.state(i.guildId).sessions||{}).filter(r=>r.team===k&&r.voiceTracking).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,25);
        const rows=records.length?[row(select(id('s','voiceDatePick',t),'Sélectionner une date',records.map(r=>({label:r.date,value:r.date}))))]:[];
        rows.push(backStaff(t));return i.update(payload('HISTORIQUE VOCAL','25 dernières sessions suivies.',rows));
    }
    if(['voiceHistory','voiceDatePick','voicePick','voicePlayer'].includes(action)){
        await i.deferUpdate();
        const target=action==='voiceDatePick'?i.values[0]:args[0],player=action==='voicePick'?i.values[0]:action==='voicePlayer'?args[1]:null;
        return i.editReply(await voiceDetail(i,t,target,action==='voicePlayer'?Number(args[2]):0,player));
    }
    if(action==='archiveToggle'){
        const cfg=session.config(i.guildId,k);
        if(cfg.autoArchive){
            session.configure(i.guildId,k,{autoArchive:false});
            log(i.guildId,i.user.id,'session.config',k,{});
            return i.update(settingsPayload(i,t));
        }
        return i.update(payload('ARCHIVAGE AUTOMATIQUE','Après l’heure de fin, PrimeBot pourra clôturer la session du jour uniquement si le bilan est vérifié, les MVP sont publiés et aucune déclaration ne reste en attente. Un contrôle vocal est requis si un salon vocal est configuré. Cette option ne lance pas de MVP automatiquement.',[
            row(button(id('s','archiveEnable',t),'Activer',ButtonStyle.Success),button(id('s','settings',t),'Annuler'))
        ]));
    }
    if(action==='archiveEnable'){
        session.configure(i.guildId,k,{autoArchive:true});
        log(i.guildId,i.user.id,'session.config',k,{});
        return i.update(settingsPayload(i,t));
    }
    if(action==='mvpSettings')return i.update(mvpSettings(i,t,args[0]));
    if(action==='mvpToggle'){
        store.change(i.guildId,g=>{g.config.enabled=g.config.enabled===false;});
        log(i.guildId,i.user.id,'config.mvp',i.guildId,{});
        return i.update(mvpSettings(i,t));
    }
    if(action==='mvpDuration'){
        const cfg=store.get(i.guildId).config;
        return i.showModal(new ModalBuilder().setCustomId(prefix+id('s','mvpSaveDuration',t)).setTitle('Durée du MVP').addComponents(input('duration','Durée en minutes (1-1440)',TextInputStyle.Short,true,4,String(cfg.duration||30))));
    }
    if(action==='mvpSaveDuration'){
        if(!i.isModalSubmit?.()||!i.isFromMessage?.())throw Error('Formulaire requis.');
        const value=i.fields.getTextInputValue('duration').trim();
        if(!/^\d+$/.test(value)||Number(value)<1||Number(value)>1440)throw Error('Durée invalide.');
        store.change(i.guildId,g=>{g.config.duration=Number(value);});
        log(i.guildId,i.user.id,'config.mvp',i.guildId,{});
        return i.update(mvpSettings(i,t));
    }
    if(action==='mvpChannel'||action==='mvpRole'){
        await i.deferUpdate();
        const field=args[0],value=i.values?.[0];
        if(!value)throw Error('Sélection manquante.');
        if(action==='mvpChannel'){
            if(!['voteChannel','resultChannel'].includes(field))throw Error('Paramètre invalide.');
            const c=await accessible(i,value);
            if(c.type!==ChannelType.GuildText||!i.guild.members.me||![PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.EmbedLinks,PermissionFlagsBits.ReadMessageHistory].every(p=>c.permissionsFor(i.guild.members.me)?.has(p)))throw Error('Salon incompatible avec le MVP ou permissions du bot insuffisantes.');
        }else{
            if(!['voterRole','rewardRole'].includes(field)||value===i.guildId)throw Error('Rôle invalide.');
            const role=await i.guild.roles.fetch(value);
            if(!role||String(role.guild.id)!==String(i.guildId))throw Error('Rôle introuvable.');
            if(field==='rewardRole'&&!require('./mvp').safeReward(i.guild,role))throw Error('Le rôle récompense doit être non privilégié et modifiable par PrimeBot.');
        }
        store.change(i.guildId,g=>{g.config[field]=value;});
        log(i.guildId,i.user.id,'config.mvp',i.guildId,{});
        return i.editReply(mvpSettings(i,t,action==='mvpChannel'?'channels':'roles'));
    }
    if(action==='pendingSessions')return i.update(pendingSessions(i,t));
    if(action==='pendingSelect'){
        const target=session.dateKey(i.values[0]);
        if(target>=date||!session.getSession(i.guildId,k,target)||session.getSession(i.guildId,k,target).closedAt)throw Error('Session introuvable.');
        await i.deferUpdate();
        const p=await require('../commands/session').reportPayload(i,t,k,target);
        return i.editReply({...p,components:[row(button(id('s','pendingClose',t,target),'Confirmer la clôture',ButtonStyle.Danger),button(id('s','pendingSessions',t),'Retour'))]});
    }
    if(action==='pendingClose'){
        const target=session.dateKey(args[0]);
        if(target>=date)throw Error('Date invalide.');
        await i.deferUpdate();
        const p=await require('../commands/session').closeSession(i,t,k,target);
        return i.editReply({...p,components:[backStaff(t)]});
    }
    if(action==='hours')return i.showModal(hoursModal(i,t));
    if(action==='schedule')return i.showModal(scheduleModal(i,t));
    if(action==='setVoice'){
        await i.deferUpdate();
        const c=await accessible(i,i.values[0]);
        if(c.type!==ChannelType.GuildVoice)throw Error('Choisis un salon vocal.');
        if(!i.guild.members.me||!c.permissionsFor(i.guild.members.me)?.has(PermissionFlagsBits.ViewChannel))throw Error('PrimeBot doit pouvoir voir ce salon vocal.');
        session.configure(i.guildId,k,{voiceChannel:c.id});
        log(i.guildId,i.user.id,'session.config',k,{});
        return i.editReply(settingsPayload(i,t));
    }
    if(action==='saveHours'||action==='saveSchedule'){
        if(!i.isModalSubmit?.()||!i.isFromMessage?.())throw Error('Formulaire requis.');
        await i.deferUpdate();
        const field=n=>i.fields.getTextInputValue(n).trim();
        if(action==='saveHours')session.configure(i.guildId,k,{confirm:field('confirm'),meeting:field('meeting'),end:field('end')});
        else{
            const enabled=field('enabled').toLowerCase();
            if(!['oui','non'].includes(enabled))throw Error('Saisis oui ou non.');
            const days=field('days').split(',').map(x=>Number(x.trim()));
            session.configure(i.guildId,k,{autoOpen:enabled==='oui',openDays:days,openTime:field('time')});
        }
        log(i.guildId,i.user.id,'session.config',k,{});
        return i.editReply(settingsPayload(i,t));
    }
    if(action==='toggleVoice'){
        const c=session.config(i.guildId,k);
        session.configure(i.guildId,k,{auto:!c.auto});
        log(i.guildId,i.user.id,'session.config',k,{});
        return i.update(settingsPayload(i,t));
    }
    if(action==='declarations')return i.update(declarationsPayload(i,t,args[0],Number(args[1])));
    if(action==='pickDecl'){
        const d=session.declarations(i.guildId,k,session.dateKey(args[0])).find(x=>x.id===i.values[0]&&x.status==='pending');
        if(!d)throw Error('Dossier déjà traité ou introuvable.');
        return i.update(payload('TRAITER UNE DÉCLARATION','<@'+d.userId+'> • '+labels[d.type]+'\n'+d.date+'\n'+safe(d.note||'Aucune précision',350)+'\nAucune sanction ne sera modifiée.',[
            row(button(id('s','decide',t,d.date,d.id,'accepted'),'Valider',ButtonStyle.Success),button(id('s','decide',t,d.date,d.id,'refused'),'Refuser',ButtonStyle.Danger),button(id('s','declarations',t,d.date,0),'Retour'))
        ]));
    }
    if(action==='decide'){
        const d=session.declarations(i.guildId,k,session.dateKey(args[0])).find(x=>x.id===args[1]&&x.status==='pending');
        if(!d)throw Error('Dossier déjà traité ou introuvable.');
        if(!['accepted','refused'].includes(args[2]))throw Error('Décision invalide.');
        return i.showModal(new ModalBuilder().setCustomId(prefix+id('s','decisionSave',t,d.date,d.id,args[2])).setTitle(args[2]==='accepted'?'Valider la déclaration':'Refuser la déclaration').addComponents(input('reason','Motif facultatif (visible par le joueur)',TextInputStyle.Paragraph,false,250,'')));
    }
    if(action==='decisionSave'){
        if(!i.isModalSubmit?.()||!i.isFromMessage?.())throw Error('Formulaire requis.');
        const d=session.declarations(i.guildId,k,session.dateKey(args[0])).find(x=>x.id===args[1]&&x.status==='pending');
        if(!d)throw Error('Dossier déjà traité ou introuvable.');
        session.decide(i.guildId,k,d.id,i.user.id,args[2],Date.now(),i.fields.getTextInputValue('reason'));
        log(i.guildId,i.user.id,'session.decision',d.id,{team:k,status:args[2]});
        return i.update(declarationsPayload(i,t,d.date,0,'Dossier traité.'));
    }
    if(action==='archive')return i.update(archivePayload(i,t));
    if(action==='archSelect'){
        const target=session.dateKey(i.values[0]);
        if(!session.getSession(i.guildId,k,target)?.closedAt)throw Error('Bilan archivé introuvable.');
        await i.deferUpdate();
        const p=await require('../commands/session').reportPayload(i,t,k,target);
        return i.editReply({...p,components:[backStaff(t)]});
    }
    if(action==='open'){
        if(args[0]!==date)throw Error('Date changée. Actualise.');
        session.open(i.guildId,k,date,i.user.id);
        log(i.guildId,i.user.id,'session.open',k,{date});
        return i.update(staffHome(i,t,'Session ouverte.'));
    }
    if(action==='close'){
        if(args[0]!==date)throw Error('Date changée. Actualise.');
        const rec=session.getSession(i.guildId,k,date);
        if(!rec||rec.closedAt)throw Error('Session non ouverte ou déjà terminée.');
        return i.update(payload('TERMINER LA SESSION',heading(t)+' • '+date+'\nCette action archive définitivement le bilan du jour. Les votes MVP doivent être publiés.',[
            row(button(id('s','confirmClose',t,date),'Confirmer la clôture',ButtonStyle.Danger),button(id('s','home',t),'Annuler'))]));
    }
    if(action==='confirmClose'){
        if(args[0]!==date)throw Error('Date changée. Actualise.');
        await i.deferUpdate();
        const p=await require('../commands/session').closeSession(i,t,k,date);
        return i.editReply({...p,components:[backStaff(t)]});
    }
    if(action==='report'){
        if(args[0]!==date)throw Error('Date changée. Actualise.');
        await i.deferUpdate();
        const p=await require('../commands/session').reportPayload(i,t,k,date);
        return i.editReply({...p,components:[backStaff(t)]});
    }
    if(action==='voiceReminder'){
        if(args[0]!==date)throw Error('Date changée.');
        return i.update(payload('RELANCE VOCALE','PrimeBot relira les présences et enverra un message privé aux convoqués hors vocal. Les déclarations en attente ou validées sont exclues. Une relance par joueur toutes les 15 minutes maximum. Aucune sanction.',[
            row(button(id('s','voiceReminderConfirm',t,date),'Confirmer la relance',ButtonStyle.Danger),button(id('s','voice',t),'Annuler'))
        ]));
    }
    if(action==='voiceReminderConfirm'){
        if(args[0]!==date)throw Error('Date changée.');
        await i.deferUpdate();
        const result=await require('./voiceControl').remindMissing(i,k,date);
        return i.editReply(payload('RELANCE VOCALE','Messages envoyés : '+result.sent+'\nÉchecs d’envoi : '+result.failed+'\nSituations ayant changé : '+result.skipped+'\nAucune relance répétée dans les 15 minutes.',[row(button(id('s','voice',t),'Retour au contrôle vocal'),button(id('s','home',t),'Ma soirée'))]));
    }
    if(action==='voice'||action==='voiceSnapshot'){
        await i.deferUpdate();
        if(action==='voice'&&session.config(i.guildId,k).voiceTracking&&session.getSession(i.guildId,k,date)?.voiceTracking){
            const p=await voiceDetail(i,t,date);
            p.components.push(row(button(id('s','voiceSnapshot',t),'Contrôle instantané')));
            return i.editReply({...p,components:checkedRows(p.components)});
        }
        const p=await require('../commands/session').voiceReport(i,k,date);
        return i.editReply({...p,components:[row(button(id('s','voiceHistory',t,date),'Suivi détaillé'),button(id('s','voiceDates',t),'Historique vocal'),button(id('s','voiceReminder',t,date),'Relancer les absents')),backStaff(t)]});
    }
    if(action==='convocations'){
        const c=session.sameDayCompo(i.guildId,k,date);
        if(!c)throw Error('Aucune composition publiée aujourd’hui.');
        await i.deferUpdate();
        await require('../commands/compo').report(i,c,{followUp:true});
        return;
    }
    throw Error('Action inconnue.');
}
async function handle(i){
    if(!(i.isMessageComponent?.()||i.isModalSubmit?.())||!i.customId?.startsWith(prefix))return false;
    try{
        if(!i.inGuild())throw Error('Ce panneau fonctionne uniquement sur un serveur.');
        const [,scope,action,tok,...args]=i.customId.split(':');
        if(scope==='player'||scope==='staff'){await open(i,scope==='staff'?'s':'p');return true;}
        if(scope==='club'){
            if(!authorized(i))throw Error('Accès réservé au staff.');
            const t=preferred(i,'s');
            if(!t)throw Error('Aucune équipe configurée.');
            await i.reply({...clubPayload(i,t),flags:ephemeral});return true;
        }
        if(!['s','p'].includes(scope))throw Error('Panneau inconnu.');
        if(scope==='s')isStaffAction(i,action);
        if(action==='main'&&scope==='s'){await i.update(require('./fluidity').homePayload());return true;}
        if(action==='clubHome'&&scope==='s'){await i.update(clubPayload(i,preferred(i,'s')));return true;}
        if(action==='clubTeams'&&scope==='s'){await i.update(clubTeamPicker(i,Number(tok)));return true;}
        if(action==='clubChoose'&&scope==='s'){const t=resolve(i,'s',i.values[0]);remember(i,'s',t);await i.update(clubPayload(i,t));return true;}
        if(action==='teams'){await i.update(teamPicker(i,scope,Number(tok)));return true;}
        if(action==='choose'){
            const t=resolve(i,scope,i.values[0]);
            remember(i,scope,t);
            await i.update(homeFor(i,scope,t));return true;
        }
        const t=resolve(i,scope,tok);
        if(scope==='s'){await staffAction(i,t,action,args);return true;}
        if(action==='home'){await i.update(playerHome(i,t));return true;}
        if(action==='declareMenu'){await i.update(declarationMenu(t));return true;}
        if(action==='withdrawPage'){await i.update(myDeclarations(i,t,Number(args[0])));return true;}
        if(action==='withdrawPick'){
            const d=session.state(i.guildId).declarations[i.values[0]];
            if(!session.canWithdraw(i.guildId,key(i,t),d,i.user.id))throw Error('Déclaration non retirable.');
            await i.update(payload('RETIRER MA DÉCLARATION',d.date+' • '+labels[d.type]+'\nLe staff verra le retrait. Aucun avertissement ne sera modifié.',[row(button(id('p','withdrawConfirm',t,d.id),'Confirmer le retrait',ButtonStyle.Danger),button(id('p','myDeclarations',t),'Annuler'))]));return true;
        }
        if(action==='withdrawConfirm'){
            await i.deferUpdate();
            const d=session.withdraw(i.guildId,key(i,t),args[0],i.user.id);
            log(i.guildId,i.user.id,'session.withdraw',d.id,{team:d.team,date:d.date,previousStatus:d.previousStatus});
            const notified=await notifyWithdrawal(i,t,d);
            await i.editReply(myDeclarations(i,t,0,notified?'Déclaration retirée. Le staff a été informé.':'Déclaration retirée et visible par le staff. Notification automatique non envoyée.'));return true;
        }
        if(action==='declare'){await i.showModal(declarationModal(t,args[0]));return true;}
        if(action==='submit'){
            if(!i.isModalSubmit?.())throw Error('Formulaire requis.');
            await i.deferReply({flags:ephemeral});
            const date=session.dateKey(i.fields.getTextInputValue('date').trim());
            if(date<session.local().date)throw Error('Date passée non autorisée.');
            const note=i.fields.getTextInputValue('note');
            session.declare(i.guildId,key(i,t),date,i.id,i.user.id,args[0],note);
            await i.editReply(payload('DÉCLARATION ENREGISTRÉE',labels[args[0]]+' • '+date+'\nLe staff peut consulter ton dossier. Aucun avertissement n’est modifié automatiquement.',[backPlayer(t)]));
            return true;
        }
        await i.deferUpdate();
        await i.editReply(await personal(i,t,action));
    }catch(error){
        console.error('[SIMPLICITY]',error);
        const p={content:'⚠️ '+safe(error.message,300),flags:ephemeral,allowedMentions:quiet};
        // Préserver le panneau si une action a échoué.
        if(i.deferred&&i.isModalSubmit?.()&&i.customId.includes(':p:submit:'))await i.editReply({content:p.content,allowedMentions:quiet}).catch(()=>{});
        else if(i.deferred||i.replied)await i.followUp(p).catch(()=>{});
        else await i.reply(p).catch(()=>{});
    }
    return true;
}
module.exports={open,handle,playerLanding,eligible,preferred,remember,token,roleMember,staffHome,playerHome,teamPicker,staffDetails,clubPayload};
