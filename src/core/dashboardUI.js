// Tableaux de bord permanents. Les interactions privées restent isolées par utilisateur.
// Pas de données nominatives sur un message partagé, même dans un salon staff.
const {ActionRowBuilder,ButtonBuilder,ButtonStyle,StringSelectMenuBuilder,ChannelSelectMenuBuilder,ChannelType,MessageFlags,PermissionFlagsBits,ModalBuilder,TextInputBuilder,TextInputStyle}=require('discord.js');
const {checkedRows}=require('./componentRows'),{embed,safe}=require('./primeTheme');
const {authorized,reject}=require('./staffTools'),{isStaffChannel}=require('./staffVisibility');
const {getGuildConfig}=require('./guildConfig'),{systems,DAYS}=require('./primeReminder');
const store=require('./mvpStore'),session=require('./sessionCenter'),ledger=require('./automationLedger');
const {liveStatus}=require('./primeLive'),trials=require('./trialCenter');
const settings=require('./automationSettings');
const simple=()=>require('./simplicity'),quiet={parse:[]},eph=MessageFlags.Ephemeral;
const kinds={session:'SESSION CENTER',player:'PLAYER CENTER',staff:'STAFF CENTER',recruitment:'RECRUITMENT CENTER',automation:'AUTOMATION CENTER',admin:'ADMIN CENTER'};
const row=(...c)=>new ActionRowBuilder().addComponents(...c);
const b=(id,label,style=ButtonStyle.Secondary,disabled=false)=>new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled);
const sel=(id,placeholder,options)=>new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder).addOptions(options);
const p=(title,desc,rows)=>({embeds:[embed(title,desc)],components:checkedRows(rows),allowedMentions:quiet});
const admin=i=>Boolean(i.memberPermissions?.has(PermissionFlagsBits.Administrator));
const teamKey=(gid,t)=>session.resolveTeam(gid,String(t.id)).key;
const token=t=>simple().token(t.id);
const chosen=(i,tok)=>{const a=simple().eligible(i,'s').filter(t=>token(t)===tok);if(a.length!==1)throw Error('Équipe introuvable.');return a[0];};
function registry(gid){return store.get(gid).dashboards40||{};}
function shared(gid,kind,team=null){
    if(!Object.hasOwn(kinds,kind))throw Error('Tableau de bord inconnu.');
    if(kind==='player')return simple().playerLanding();
    const t=systems(gid).find(x=>String(x.id)===String(team)),k=t?teamKey(gid,t):null,date=session.local().date;
    const desc=['Ouvre ton espace privé avec les boutons ci-dessous.'];
    let rows;
    if(kind==='session'){
        if(t){const r=session.getSession(gid,k,date),c=session.sameDayCompo(gid,k,date);
            desc.unshift('**'+safe(t.nom||t.id,90)+' • '+date+'**',r?.closedAt?'Session clôturée':r?'Session ouverte':'Session non ouverte',
                'Composition : '+(c?c.ids.filter(Boolean).length+'/11':'non publiée'),
                'Contrôle vocal : '+(r?.voice?r.voice.present.length+' dans le vocal (dernier relevé)':'en attente'),
                'Déclarations en attente : '+session.declarations(gid,k,date).filter(d=>d.status==='pending').length);
            const a=require('./dispoHistory').getGuild(gid)?.[k]?.[date];
            if(a){const multiple=new Set([...(a.conflicting||[]),...(a.yes||[]).filter(id=>(a.no||[]).includes(id))]);desc.push('Disponibilités archivées : '+(a.yes||[]).filter(id=>!multiple.has(id)).length+' disponibles · '+(a.no||[]).filter(id=>!multiple.has(id)).length+' indisponibles · '+multiple.size+' multiples · '+(a.missing?.length||0)+' sans réponse');}else desc.push('Disponibilités : ouvrir le rapport en direct.');
            const polls=Object.values(store.get(gid).polls||{}).filter(x=>String(x.team)===k&&Number.isFinite(x.started)&&session.local(x.started).date===date);
            desc.push('MVP : '+(polls.some(x=>!x.closed||!x.published)?'en cours / publication en attente':polls.length?'publié':'non lancé'));
        }
        rows=[row(b(t?'dash:session:'+token(t):'simp:staff','Ma soirée',ButtonStyle.Primary),b(t?'dash:availability:'+token(t):'simp:staff','Disponibilités')),row(b('simp:staff','Autre équipe'),b('dash:automation','Automatisations'))];
        // Sans équipe, éviter deux boutons de même ID.
        if(!t)rows=[row(b('simp:staff','Ma soirée',ButtonStyle.Primary),b('dash:automation','Automatisations'))];
    }else if(kind==='staff')rows=[row(b('simp:staff','Ma soirée',ButtonStyle.Primary),b('cc:effectif','Mon effectif')),row(b('fluid:roster','Annuaire & discipline'),b('simp:club','Mon club'))];
    else if(kind==='recruitment'){
        const all=trials.list(gid);
        desc.unshift(all.filter(x=>x.status==='waiting').length+' en attente · '+all.filter(x=>x.status==='active').length+' dossier(s) actif(s) · '+all.filter(x=>x.status==='active'&&x.endDate<=date).length+' à échéance');
        rows=[row(b('cc:test','Ouvrir le recrutement',ButtonStyle.Primary),b('cc:effectif','Mon effectif'))];
    }else if(kind==='automation')rows=[row(b('dash:automation','Ouvrir le centre',ButtonStyle.Primary),b('simp:club','Réglages'))];
    else rows=[row(b('fluid:system','Outils administratifs',ButtonStyle.Primary),b('fluid:exportClub','Exports')),row(b('dash:install','Installer / gérer les panneaux'),b('fluid:setup','Configuration'))];
    return p('PRIMEBOT • '+kinds[kind],desc.join('\n'),rows);
}
function permissions(channel,guild,kind){
    if(!channel||String(channel.guildId)!==String(guild.id)||channel.type!==ChannelType.GuildText||!guild.members.me)return false;
    const perms=channel.permissionsFor(guild.members.me);
    if(!perms||![PermissionFlagsBits.ViewChannel,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.SendMessages,PermissionFlagsBits.EmbedLinks].every(x=>perms.has(x)))return false;
    return kind==='player'||isStaffChannel(channel,guild);
}
function installPanel(i){
    const records=registry(i.guildId);
    return p('INSTALLER LES TABLEAUX DE BORD','Choisis un tableau de bord, puis son salon. Les panneaux staff exigent un salon strictement staff. Le panneau joueur ne contient aucune donnée personnelle.\n\n'+Object.keys(kinds).map(k=>kinds[k]+' : '+(records[k]?'<#'+records[k].channelId+'>':'non installé')).join('\n'),[
        row(sel('dash:kind','Choisir un tableau de bord',Object.entries(kinds).map(([value,label])=>({label,value})))),
        row(sel('dash:removePick','Désinstaller un tableau de bord',Object.entries(kinds).map(([value,label])=>({label,value})))),
        row(b('dash:install','Actualiser'),b('fluid:system','Administration'))
    ]);
}
const busy=new Set(),lastRefresh=new Map();
async function install(i,kind,channelId){
    if(!admin(i)||!Object.hasOwn(kinds,kind))throw Error('Administrateur requis.');
    const gid=i.guildId,lock=gid+':'+kind;
    if(busy.has(lock))throw Error('Installation déjà en cours.');
    busy.add(lock);
    try{
        const channel=await i.guild.channels.fetch(channelId);
        if(!permissions(channel,i.guild,kind)||!channel.permissionsFor(i.member)?.has(PermissionFlagsBits.ViewChannel))throw Error('Salon incompatible ou non réservé au staff.');
        const old=registry(gid)[kind];
        if(old&&old.channelId!==channel.id)throw Error('Désinstalle d’abord le tableau de bord actuel pour le déplacer.');
        const t=kind==='session'?simple().preferred(i,'s'):null;
        const team=t?String(t.id):null,body=shared(gid,kind,team);
        let message;
        if(old){
            try{message=await channel.messages.fetch(old.messageId);}catch(e){if(e.code!==10008)throw e;}
            if(message&&message.author?.id!==i.client.user.id)throw Error('Ce message n’appartient pas à PrimeBot.');
        }
        if(message)await message.edit(body);else message=await channel.send(body);
        store.change(gid,g=>{(g.dashboards40||={})[kind]={channelId:channel.id,messageId:message.id,team,installedAt:Date.now(),installedBy:i.user.id};});
        lastRefresh.set(lock,JSON.stringify(body.embeds.map(x=>x.toJSON()))+':true');
        require('./primeAudit').log(gid,i.user.id,'dashboard.install',kind,{channelId:channel.id});
    }finally{busy.delete(lock);}
}
async function remove(i,kind){
    if(!admin(i)||!Object.hasOwn(kinds,kind))throw Error('Administrateur requis.');
    const lock=i.guildId+':'+kind;
    if(busy.has(lock))throw Error('Opération en cours.');
    busy.add(lock);
    try{
        const old=registry(i.guildId)[kind];
        if(!old)throw Error('Aucun panneau installé.');
        try{
            const c=await i.guild.channels.fetch(old.channelId);
            const m=await c.messages.fetch(old.messageId);
            if(m.author?.id!==i.client.user.id)throw Error('Message non détenu par PrimeBot.');
            await m.edit({embeds:[embed('TABLEAU DE BORD DÉSACTIVÉ','Ce panneau a été désinstallé.')],components:[],allowedMentions:quiet});
        }catch(e){if(![10008,10003].includes(e.code))throw e;}
        store.change(i.guildId,g=>{delete g.dashboards40[kind];});
        lastRefresh.delete(lock);
        require('./primeAudit').log(i.guildId,i.user.id,'dashboard.remove',kind,{});
    }finally{busy.delete(lock);}
}
async function refreshInstalled(guild){
    if(!guild.available||!guild.client.isReady())return;
    for(const [kind,rec] of Object.entries(registry(guild.id))){
        if(!Object.hasOwn(kinds,kind))continue;
        const lock=guild.id+':'+kind;if(busy.has(lock))continue;
        busy.add(lock);
        try{
            const c=await guild.channels.fetch(rec.channelId);
            if(!c)continue;
            const allowed=permissions(c,guild,kind);
            const body=allowed?shared(guild.id,kind,rec.team):{embeds:[embed('TABLEAU DE BORD SUSPENDU','Vérifie les permissions du salon.')],components:[],allowedMentions:quiet};
            const sig=JSON.stringify(body.embeds.map(x=>x.toJSON()))+':'+allowed;
            if(lastRefresh.get(lock)===sig)continue;
            const m=await c.messages.fetch(rec.messageId);
            if(m.author?.id!==guild.client.user.id)continue;
            await m.edit(body);lastRefresh.set(lock,sig);
        }catch(e){console.error('[DASHBOARD][REFRESH]',guild.id,kind,e.message);}
        finally{busy.delete(lock);}
    }
}
function automationEntries(gid,t){
    const cfg=getGuildConfig(gid)||{},global=cfg.automations||{},team=t.automations||{},k=teamKey(gid,t),s=session.config(gid,k),tr=trials.settings(gid,k);
    const enabled=x=>Boolean(global.enabled&&x?.enabled),times=x=>(x?.times||[]).join(', ')||'non configuré';
    const last=[...(team.checkDispo?.times||[])].sort().at(-1)||'non configuré';
    return [
        ['server','pseudo','Synchronisation des pseudos',enabled(global.pseudo),'Chaque heure à :'+String(global.pseudo?.minute??10).padStart(2,'0')],
        [k,'check','Contrôles des disponibilités',enabled(team.checkDispo),times(team.checkDispo)],
        [k,'rappel','Rappels des disponibilités',enabled(team.rappel),times(team.rappel)],
        [k,'lastChance','Dernière chance',enabled(team.derniereChance),String(team.derniereChance?.minutesBefore??30)+' min avant '+last],
        [k,'warning','Avertissements',enabled(team.avertissement),'Dernier contrôle : '+last],
        [k,'archiveAvailability','Archivage des disponibilités',enabled(team.checkDispo),'Dernier contrôle : '+last],
        ['server','weeklyRoster','Rapport hebdomadaire',enabled(global.rapportEffectif),String(global.rapportEffectif?.day??0)+' (0=lun) · '+(global.rapportEffectif?.time||'20:00')],
        [k,'autoOpen','Ouverture de session',s.autoOpen,s.openTime+' · jours '+(s.openDays||[]).join(', ')],
        [k,'voice','Contrôle vocal',s.auto,s.meeting],
        [k,'voiceTracking','Suivi vocal',s.voiceTracking,'Pendant la session'],
        [k,'autoArchive','Archivage de session',s.autoArchive,'Après '+s.end+' et MVP publié'],
        [k,'trialDue','Échéances de test',tr.dueAlerts,'À partir de 09:00'],
        [k,'roleCleanup','Retrait rôle Convoqué',true,'Après clôture, composition vérifiée'],
        ['server','mvp','Clôture des votes MVP existants',true,'À échéance des votes'],
        ['server','backup','Sauvegardes',true,'Quotidien (UTC), moteur CONTROL'],
        ['server','integrity','Contrôle intégrité',true,'09:00'],
        ['server','dashboards','Actualisation des tableaux',Object.keys(registry(gid)).length>0,'À chaque changement observé']
    ];
}
function automationPanel(i,t,page=0){
    const entries=automationEntries(i.guildId,t),size=7,max=Math.ceil(entries.length/size)-1;
    if(!Number.isInteger(page)||page<0||page>max)throw Error('Page invalide.');
    const runs=ledger.recent(i.guildId);
    const lines=entries.slice(page*size,(page+1)*size).map(([scope,task,label,on,schedule])=>{
        const last=runs.find(x=>x.scope===scope&&x.task===task);
        return '**'+label+'** · '+(on?'ACTIF':'INACTIF')+'\n'+schedule+(last?'\nDernière tentative : '+last.slot+' · '+({ok:'réussie',error:'échec',started:'incertaine / en cours',skipped:'ignorée'}[last.status]||last.status):'\nPas de journal unifié disponible');
    });
    return p('AUTOMATION CENTER',safe(t.nom||t.id,80)+' · Europe/Paris · page '+(page+1)+'/'+(max+1)+'\n\n'+lines.join('\n\n')+'\n\nLes horaires sont indicatifs. Les tâches historiques gardent leurs réglages. Aucun test ne déclenche de sanction ou de message.',[
        row(b('dash:autoPage:'+token(t)+':'+(page-1),'Précédent',ButtonStyle.Secondary,page===0),b('dash:autoPage:'+token(t)+':'+(page+1),'Suivant',ButtonStyle.Secondary,page===max),b('dash:autoPage:'+token(t)+':'+page,'Actualiser')),
        row(b('dash:autoTeams:0','Équipe'),b('dash:autoConfig:'+token(t),'Réglages rapides',ButtonStyle.Primary,!admin(i)),b('dash:preview:'+token(t),'Aperçu sans action'))
    ]);
}
function configPanel(i,t){
    if(!admin(i))throw Error('Administrateur requis.');
    const cfg=getGuildConfig(i.guildId);
    return p('AUTOMATIONS • RÉGLAGES RAPIDES',safe(t.nom||t.id,90)+'\nInterrupteur historique : '+(cfg?.automations?.enabled?'ACTIF':'INACTIF')+'\nChoisis un réglage. Aucun envoi ni changement de rôle n’est déclenché par ces menus.',[
        row(sel('dash:autoTask:'+token(t),'Choisir une automatisation',Object.entries(settings.definitions).map(([value,d])=>({label:d.label,value})))),
        row(b('simp:club','Session, vocal & configuration'),b('cc:test','Échéances des tests'),b('dash:autoPage:'+token(t)+':0','Retour'))
    ]);
}
function taskPanel(i,t,task){
    if(!admin(i))throw Error('Administrateur requis.');
    const {definition:d,value:v,master}=settings.read(i.guildId,String(t.id),task);
    const schedule=d.schedule==='times'?(v.times||[]).join(', ')||'non configurés':d.schedule==='minute'?String(v.minute??10):d.schedule==='delay'?String(v.minutesBefore??30)+' min':d.schedule==='weekly'?'Jour '+((v.day??0)+1)+' à '+(v.time||'20:00'):'Géré par les réglages existants';
    const rows=[row(b('dash:autoToggle:'+token(t)+':'+task+':'+(v.enabled?'0':'1'),v.enabled?'Désactiver':'Activer',v.enabled?ButtonStyle.Secondary:ButtonStyle.Success,task==='warning'&&!v.enabled),b('dash:autoSchedule:'+token(t)+':'+task,'Modifier horaire',ButtonStyle.Secondary,!d.schedule))];
    if(task==='warning')rows.push(row(b('fluid:setup','Configurer les avertissements')));
    rows.push(row(b('dash:autoConfig:'+token(t),'Retour')));
    return p('RÉGLAGE • '+d.label,'Portée : '+(d.scope==='global'?'serveur entier':safe(t.nom||t.id,90))+'\nRéglage : '+(v.enabled?'ACTIF':'INACTIF')+'\nInterrupteur historique : '+(master?'ACTIF':'INACTIF')+'\nHoraire / délai : '+schedule+(task==='warning'?'\nActivation réservée à l’assistant de contrôle des rôles.':''),rows);
}
function scheduleModal(i,t,task){
    const {definition:d,value:v}=settings.read(i.guildId,String(t.id),task);
    if(!d.schedule)throw Error('Horaire non configurable.');
    const field=(id,label,value,max)=>{const x=new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short).setMaxLength(max).setRequired(true);if(value)x.setValue(value);return row(x);};
    const m=new ModalBuilder().setCustomId('dash:autoScheduleSave:'+token(t)+':'+task).setTitle('Modifier le planning');
    if(d.schedule==='times')m.addComponents(field('value','Horaires HH:MM séparés par des virgules',(v.times||[]).join(', '),100));
    else if(d.schedule==='minute')m.addComponents(field('value','Minute de chaque heure (0 à 59)',String(v.minute??10),2));
    else if(d.schedule==='delay')m.addComponents(field('value','Minutes avant dernier contrôle (5 à 180)',String(v.minutesBefore??30),3));
    else m.addComponents(field('day','Jour : 1=lundi ... 7=dimanche',String((v.day??0)+1),1),field('value','Heure HH:MM',v.time||'20:00',5));
    return m;
}
function autoTeams(i,page){const list=simple().eligible(i,'s'),max=Math.max(0,Math.ceil(list.length/25)-1);if(!Number.isInteger(page)||page<0||page>max||!list.length)throw Error('Page invalide.');
    return p('AUTOMATIONS • ÉQUIPE','Choisis l’équipe.',[row(sel('dash:autoChoose','Équipe',list.slice(page*25,page*25+25).map(t=>({label:safe(t.nom||t.id,100),value:token(t)})))),row(b('dash:autoTeams:'+(page-1),'Précédent',ButtonStyle.Secondary,page===0),b('dash:autoTeams:'+(page+1),'Suivant',ButtonStyle.Secondary,page===max),b('dash:automation','Retour'))]);}
const groups={yes:'Disponibles',no:'Indisponibles',conflicting:'Réponses multiples',missing:'Sans réponse',outside:'Hors effectif'};
async function availability(i,t,day,group='yes',page=0){
    if(!Object.hasOwn(groups,group)||!Number.isInteger(day)||day<0||day>6)throw Error('Filtre invalide.');
    const c=await i.guild.channels.fetch(t.disposChannelId);
    if(!c||!c.permissionsFor(i.member)?.has(PermissionFlagsBits.ViewChannel)||!c.permissionsFor(i.member)?.has(PermissionFlagsBits.ReadMessageHistory))throw Error('Salon de disponibilités inaccessible.');
    const r=await liveStatus(i.guild,t,day),items=r[group]||[],max=Math.max(0,Math.ceil(items.length/20)-1);
    if(!Number.isInteger(page))throw Error('Page invalide.');page=Math.min(Math.max(0,page),max);
    const outside=new Set(r.outside.map(m=>m.id));
    const text=Object.entries(groups).map(([k,label])=>label+' : '+(r[k]?.length||0)).join(' · ');
    const lines=items.slice(page*20,page*20+20).map(m=>'<@'+m.id+'>'+(outside.has(m.id)&&group!=='outside'?' · hors effectif':''));
    return p('DISPONIBILITÉS • '+DAYS[day],safe(t.nom||t.id,80)+' • '+r.total+' joueurs attendus\n'+text+'\n\n**'+groups[group]+'** • page '+(page+1)+'/'+(max+1)+'\n'+(lines.join('\n')||'Aucun')+'\n\nLes réponses multiples ne sont pas des oublis.',[
        row(sel('dash:avDay:'+token(t)+':'+group,'Jour',DAYS.map((label,n)=>({label,value:String(n),default:n===day})))),
        row(sel('dash:avGroup:'+token(t)+':'+day,'Catégorie',Object.entries(groups).map(([value,label])=>({label,value,default:value===group})))),
        row(b('dash:avPage:'+token(t)+':'+day+':'+group+':'+(page-1),'Précédent',ButtonStyle.Secondary,page===0),b('dash:avPage:'+token(t)+':'+day+':'+group+':'+(page+1),'Suivant',ButtonStyle.Secondary,page===max),b('dash:avPage:'+token(t)+':'+day+':'+group+':'+page,'Actualiser')),
        row(b('dash:reminder:'+token(t),'Assistant de rappel'),b('dash:session:'+token(t),'Ma soirée'))
    ]);
}
async function handle(i){
    if(!(i.isMessageComponent?.()||i.isModalSubmit?.())||!i.customId?.startsWith('dash:'))return false;
    try{
        if(!authorized(i))throw Error('Accès réservé au staff.');
        const [,action,tok,a,bv,cv]=i.customId.split(':');
        if(['install','kind','channel','removePick','remove','autoConfig','autoTask','autoToggle','autoApply','autoSchedule','autoScheduleSave'].includes(action)&&!admin(i))throw Error('Administrateur requis.');
        if(action==='install'){await i.reply({...installPanel(i),flags:eph});return true;}
        if(action==='kind'){
            const kind=i.values[0];if(!Object.hasOwn(kinds,kind))throw Error('Panneau inconnu.');
            await i.update(p('INSTALLER • '+kinds[kind],'Sélectionne le salon de publication. Pour Session Center, l’équipe staff préférée est utilisée.',[row(new ChannelSelectMenuBuilder().setCustomId('dash:channel:'+kind).setPlaceholder('Salon du tableau de bord').setChannelTypes(ChannelType.GuildText).setMinValues(1).setMaxValues(1)),row(b('dash:install','Retour'))]));return true;
        }
        if(action==='channel'){await i.deferUpdate();await install(i,tok,i.values[0]);await i.editReply(installPanel(i));return true;}
        if(action==='removePick'){
            const kind=i.values[0];if(!Object.hasOwn(kinds,kind))throw Error('Panneau inconnu.');
            await i.update(p('DÉSINSTALLER',kinds[kind]+' : le message sera désactivé, aucune donnée de club supprimée.',[row(b('dash:remove:'+kind,'Confirmer',ButtonStyle.Danger),b('dash:install','Annuler'))]));return true;
        }
        if(action==='remove'){await i.deferUpdate();await remove(i,tok);await i.editReply(installPanel(i));return true;}
        if(action==='automation'){
            const t=simple().preferred(i,'s');if(!t)throw Error('Aucune équipe.');
            await i.reply({...automationPanel(i,t),flags:eph});return true;
        }
        if(action==='autoTeams'){await i.update(autoTeams(i,Number(tok)));return true;}
        if(action==='autoChoose'){const t=chosen(i,i.values[0]);simple().remember(i,'s',t);await i.update(automationPanel(i,t));return true;}
        const t=chosen(i,tok);
        if(action==='session'){simple().remember(i,'s',t);await i.reply({...simple().staffHome(i,t),flags:eph});return true;}
        if(action==='autoPage'){await i.update(automationPanel(i,t,Number(a)));return true;}
        if(action==='autoConfig'){await i.update(configPanel(i,t));return true;}
        if(action==='autoTask'){await i.update(taskPanel(i,t,i.values[0]));return true;}
        if(action==='autoToggle'){
            const {definition:d}=settings.read(i.guildId,String(t.id),a);if(!['0','1'].includes(bv))throw Error('Valeur invalide.');
            await i.update(p('CONFIRMER LE RÉGLAGE',(bv==='1'?'Activer ':'Désactiver ')+d.label+(a==='master'&&bv==='1'?' ? Toutes les automations historiques déjà configurées, y compris les avertissements activés, reprendront.':' ?'),[row(b('dash:autoApply:'+token(t)+':'+a+':'+bv,'Confirmer',ButtonStyle.Primary),b('dash:autoConfig:'+token(t),'Annuler'))]));return true;
        }
        if(action==='autoApply'){
            if(!['0','1'].includes(bv))throw Error('Valeur invalide.');settings.update(i.guildId,String(t.id),a,{enabled:bv==='1'});require('./primeAudit').log(i.guildId,i.user.id,'automation.config',a,{team:String(t.id)});
            await i.update(taskPanel(i,t,a));return true;
        }
        if(action==='autoSchedule'){await i.showModal(scheduleModal(i,t,a));return true;}
        if(action==='autoScheduleSave'){
            if(!i.isModalSubmit?.()||!i.isFromMessage?.())throw Error('Formulaire requis.');
            const {definition:d}=settings.read(i.guildId,String(t.id),a);const values={value:i.fields.getTextInputValue('value')};if(d.schedule==='weekly')values.day=i.fields.getTextInputValue('day');
            settings.update(i.guildId,String(t.id),a,settings.parseSchedule(d.schedule,values));require('./primeAudit').log(i.guildId,i.user.id,'automation.schedule',a,{team:String(t.id)});await i.update(taskPanel(i,t,a));return true;
        }
        if(action==='preview'){
            const entries=automationEntries(i.guildId,t);
            await i.update(p('APERÇU DES AUTOMATISATIONS',entries.map(([, ,label,on,schedule])=>(on?'ACTIF':'INACTIF')+' • '+label+' • '+schedule).join('\n')+'\n\nAucune exécution réelle.',[row(b('dash:autoPage:'+token(t)+':0','Retour'))]));return true;
        }
        if(action==='reminder')return await require('./fluidity').openAssistant(i,'dispo',String(t.id)),true;
        if(['availability','avDay','avGroup','avPage'].includes(action)){
            let day=(new Date(session.local().date+'T12:00:00Z').getUTCDay()+6)%7,group='yes',page=0;
            if(action==='avDay'){day=Number(i.values[0]);group=a;}
            if(action==='avGroup'){day=Number(a);group=i.values[0];}
            if(action==='avPage'){day=Number(a);group=bv;page=Number(cv);}
            if(action==='availability')await i.deferReply({flags:eph});else await i.deferUpdate();
            await i.editReply(await availability(i,t,day,group,page));return true;
        }
        throw Error('Action inconnue.');
    }catch(error){const body={content:'⚠️ '+safe(error.message,300),flags:eph,allowedMentions:quiet};if(i.deferred||i.replied)await i.followUp(body).catch(()=>{});else await i.reply(body).catch(()=>{});}
    return true;
}
module.exports={handle,refreshInstalled,shared,automationEntries,automationPanel,installPanel,availability,permissions,configPanel,taskPanel,install,remove};
