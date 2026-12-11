// TEST CENTER : navigation persistante, toutes les réponses privées.
const {ActionRowBuilder,ButtonBuilder,ButtonStyle,StringSelectMenuBuilder,UserSelectMenuBuilder,RoleSelectMenuBuilder,ModalBuilder,TextInputBuilder,TextInputStyle,MessageFlags,PermissionFlagsBits}=require('discord.js');
const {authorized,reject}=require('./staffTools');
const {embed,safe}=require('./primeTheme');
const {checkedRows}=require('./componentRows');
const {log}=require('./primeAudit');
const session=require('./sessionCenter');
const trials=require('./trialCenter');
const simple=()=>require('./simplicity');
const eph=MessageFlags.Ephemeral,quiet={parse:[]};
const admin=i=>Boolean(i.memberPermissions?.has(PermissionFlagsBits.Administrator));
const row=(...c)=>new ActionRowBuilder().addComponents(...c);
const b=(id,label,style=ButtonStyle.Secondary,disabled=false)=>new ButtonBuilder().setCustomId('cc:'+id).setLabel(label).setStyle(style).setDisabled(disabled);
const sel=(id,placeholder,options)=>new StringSelectMenuBuilder().setCustomId('cc:'+id).setPlaceholder(placeholder).addOptions(options);
const input=(id,label,max,value='',long=false,required=true)=>{const t=new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(long?TextInputStyle.Paragraph:TextInputStyle.Short).setMaxLength(max).setRequired(required);if(value)t.setValue(value);return row(t);};
const p=(title,desc,rows)=>({content:null,embeds:[embed(title,desc)],components:checkedRows(rows),allowedMentions:quiet});
const tid=t=>simple().token(t.id);
const key=(i,t)=>session.resolveTeam(i.guildId,String(t.id)).key;
const name=t=>safe(t.nom||t.id,90);
const id=(action,t,...args)=>[action,tid(t),...args].join(':');
function team(i,tok){const matches=simple().eligible(i,'s').filter(t=>tid(t)===tok);if(matches.length!==1)throw Error('Équipe introuvable.');return matches[0];}
function home(i,t,view='active',page=0){
    const all=trials.list(i.guildId,key(i,t)),date=session.local().date;
    if(!['active','waiting','history','due'].includes(view))throw Error('Vue invalide.');
    const items=all.filter(d=>view==='active'?d.status==='active':view==='waiting'?d.status==='waiting':view==='due'?d.status==='active'&&d.endDate<=date:!['active','waiting'].includes(d.status));
    const max=Math.max(0,Math.ceil(items.length/10)-1);
    if(!Number.isInteger(page)||page<0||page>max)throw Error('Page invalide.');
    const rows=[row(b(id('new',t),'Ajouter un joueur',ButtonStyle.Success),b(id('tab',t,'waiting',0),'En attente'),b(id('tab',t,'active',0),'En test'),b(id('tab',t,'due',0),'Décisions à prendre ('+all.filter(d=>d.status==='active'&&d.endDate<=date).length+')')),row(b(id('tab',t,'history',0),'Historique'),b(id('settings',t),'Réglages',ButtonStyle.Secondary,!admin(i)))];
    const visible=items.slice(page*10,page*10+10);
    if(visible.length)rows.push(row(sel(id('pick',t),'Ouvrir un dossier',visible.map(d=>({label:safe(trials.statuses[d.status]+' · '+(i.guild?.members?.cache?.get(d.userId)?.displayName||d.userId),100),description:safe(d.position||d.endDate,100),value:d.id})))));
    rows.push(row(b(id('list',t,view,page-1),'Précédent',ButtonStyle.Secondary,page===0),b(id('list',t,view,page+1),'Suivant',ButtonStyle.Secondary,page===max),b('teams:0','Équipe'),b('effectif','Retour effectif')));
    return p('PRIME • RECRUITMENT CENTER','**'+name(t)+'**\n'+all.filter(d=>d.status==='waiting').length+' en attente · '+all.filter(d=>d.status==='active').length+' en test · '+all.filter(d=>d.status==='recruited').length+' recruté(s) · '+all.filter(d=>d.status==='refused').length+' refusé(s)\n'+(view==='due'?'À échéance ou en retard':view==='history'?'Historique':view==='waiting'?'En attente de démarrage':'Tests en cours')+' • page '+(page+1)+'/'+(max+1)+'\n\n'+(visible.map(d=>'<@'+d.userId+'> · '+trials.statuses[d.status]+' · '+safe(d.position,60)+(d.status==='waiting'?' · test à démarrer':' · échéance '+d.endDate)).join('\n')||'Aucun dossier.'),rows);
}
function dossier(i,t,d){
    const m=trials.metrics(i.guildId,d),last=d.evaluations.at(-1), active=d.status==='active';
    const lines=['<@'+d.userId+'> · **'+trials.statuses[d.status]+'**','Équipe : '+name(t),'Postes : '+safe(d.position,60),'Plateforme : '+safe(d.platform,40),(d.status==='waiting'?'Test à démarrer · '+(d.plannedDays||7)+' jours prévus':'Du '+d.startDate+' au '+d.endDate),'Responsable : <@'+d.ownerId+'>','Expérience : '+safe(d.experience||'Non renseignée',150),'Disponibilités annoncées : '+safe(d.availability||'Non renseignées',100),'','Sessions archivées de l’équipe : '+m.sessionsArchived,'Convocations constatées : '+m.convocations,'Présence vocale observée : '+m.voiceObserved+' / '+m.voiceTracked+' session(s) suivie(s)','Temps estimé en vocal : '+m.presentMinutes+' min','Écarts au rendez-vous : '+m.lateObserved+' · aucune présence observée : '+m.noPresenceObserved,'Déclarations validées : '+m.acceptedDeclarations,'Ces données ne prouvent pas la participation aux matchs ni une absence réelle.','','Évaluations : '+d.evaluations.length];
    if(last)lines.push('Évaluation par <@'+last.actor+'>',...Object.entries(last.scores).map(([k,v])=>k+' : '+v+'/10'),safe(last.note||'Aucune note',500));
    if(d.history.length)lines.push('Dernière décision : '+safe(d.history.at(-1).status),safe(d.history.at(-1).note||'Aucune précision',500));
    if(d.status==='waiting')return p('DOSSIER RECRUTEMENT',lines.join('\n'),[row(b(id('startTrial',t,d.id),'Démarrer le test',ButtonStyle.Success),b(id('cancelWaiting',t,d.id),'Refuser',ButtonStyle.Danger)),row(b(id('tab',t,'waiting',0),'Retour'))]);
    return p('DOSSIER JOUEUR TEST',lines.join('\n'),[
        row(b(id('evaluate',t,d.id),'Évaluer',ButtonStyle.Primary,!active),b(id('evaluations',t,d.id,0),'Évaluations')),
        row(b(id('decision',t,d.id,'recruited'),'Recruter',ButtonStyle.Success,!active),b(id('decision',t,d.id,'extend'),'Prolonger',ButtonStyle.Secondary,!active),b(id('decision',t,d.id,'backup'),'Dépannage',ButtonStyle.Secondary,!active),b(id('decision',t,d.id,'refused'),'Refuser',ButtonStyle.Danger,!active)),
        row(b(id('list',t,'active',0),'Retour'),b(id('pickId',t,d.id),'Actualiser'),b(id('roleConfirm',t,d.id),'Attribuer rôle Test',ButtonStyle.Secondary,!active||!admin(i)||!trials.settings(i.guildId,key(i,t)).testRoleId))
    ]);
}
function settingsPanel(i,t){
    if(!admin(i))throw Error('Administrateur requis.');
    const cfg=trials.settings(i.guildId,key(i,t));
    return p('TEST CENTER • RÉGLAGES',name(t)+'\nRôle Test : '+(cfg.testRoleId?'<@&'+cfg.testRoleId+'>':'Non défini')+'\nRappels des échéances : '+(cfg.dueAlerts?'ON':'OFF')+'\nRappels à partir de 09h, au plus une tentative par jour dans le salon staff vérifié. Le rôle ne sera attribué que sur confirmation explicite.',[
        row(new RoleSelectMenuBuilder().setCustomId('cc:'+id('setRole',t)).setPlaceholder('Choisir le rôle Test').setMinValues(1).setMaxValues(1)),
        row(b(id('alerts',t),cfg.dueAlerts?'Désactiver les rappels':'Activer les rappels'),b(id('clearRole',t),'Retirer le réglage de rôle',ButtonStyle.Secondary,!cfg.testRoleId)),
        row(b(id('list',t,'active',0),'Retour'))
    ]);
}
function validRole(guild,role){
    if(!require('./mvp').safeReward(guild,role))return false;
    const cfg=require('./guildConfig').getGuildConfig(guild.id)||{};
    const used=new Set([...(cfg.playerRoleIds||[]),...(cfg.postRoleIds||[]),...((cfg.disponibilites||[]).flatMap(t=>t.playerRoleIds||[])),...(cfg.automations?.avertissement?.roleIds||[]),...((cfg.disponibilites||[]).flatMap(t=>t.automations?.avertissement?.roleIds||[])),require('./mvpStore').get(guild.id).config?.rewardRole]);
    const mvp=require('./mvpStore').get(guild.id);
    for(const c of Object.values(mvp.compos||{}))used.add(c.roleId);
    used.add(mvp.config?.voterRole);
    return !used.has(role.id);
}
function requireDossier(i,t,did){const d=trials.get(i.guildId,did);if(!d||d.team!==key(i,t))throw Error('Dossier introuvable.');return d;}
function effectif(){return p('MON EFFECTIF','Choisis une rubrique. Les dossiers individuels restent privés.',[
    row(b('test','Joueurs en test',ButtonStyle.Primary),new ButtonBuilder().setCustomId('fluid:roster').setLabel('Effectif, pseudos et discipline').setStyle(ButtonStyle.Secondary)),
    row(new ButtonBuilder().setCustomId('simp:staff').setLabel('Ma soirée').setStyle(ButtonStyle.Secondary))
]);}
async function open(i){if(!authorized(i))return reject(i);const t=simple().preferred(i,'s');if(!t)return i.reply({content:'Aucune équipe configurée.',flags:eph});const all=trials.list(i.guildId,key(i,t)),date=session.local().date;const view=all.some(d=>d.status==='active'&&d.endDate<=date)?'due':all.some(d=>d.status==='waiting')?'waiting':'active';return i.reply({...home(i,t,view),flags:eph});}
async function handle(i){
    if(!(i.isMessageComponent?.()||i.isModalSubmit?.())||!i.customId?.startsWith('cc:'))return false;
    try{
        if(!authorized(i))throw Error('Accès réservé au staff.');
        const [,action,tok,...args]=i.customId.split(':');
        if(action==='effectif'){await i.reply({...effectif(),flags:eph});return true;}
        if(action==='test'){await open(i);return true;}
        if(action==='teams'){
            const list=simple().eligible(i,'s'),page=Number(tok),max=Math.max(0,Math.ceil(list.length/25)-1);
            if(!Number.isInteger(page)||page<0||page>max||!list.length)throw Error('Page invalide.');
            await i.update(p('TEST CENTER • ÉQUIPE','Choisis une équipe',[
                row(sel('choose','Équipe',list.slice(page*25,page*25+25).map(t=>({label:name(t),value:tid(t)})))),
                row(b('teams:'+(page-1),'Précédent',ButtonStyle.Secondary,page===0),b('teams:'+(page+1),'Suivant',ButtonStyle.Secondary,page===max),b('effectif','Retour'))
            ]));return true;
        }
        if(action==='choose'){const t=team(i,i.values[0]);simple().remember(i,'s',t);await i.update(home(i,t));return true;}
        const t=team(i,tok),k=key(i,t);
        if(action==='list'||action==='tab'){await i.update(home(i,t,args[0],Number(args[1])));return true;}
        if(['settings','setRole','clearRole','alerts','roleConfirm','roleApply'].includes(action)&&!admin(i))throw Error('Administrateur requis.');
        if(action==='settings'){await i.update(settingsPanel(i,t));return true;}
        if(action==='alerts'){
            const cfg=trials.settings(i.guildId,k);
            trials.configure(i.guildId,k,{dueAlerts:!cfg.dueAlerts});log(i.guildId,i.user.id,'trial.config',k,{});
            await i.update(settingsPanel(i,t));return true;
        }
        if(action==='clearRole'){trials.configure(i.guildId,k,{testRoleId:null});log(i.guildId,i.user.id,'trial.config',k,{});await i.update(settingsPanel(i,t));return true;}
        if(action==='setRole'){
            await i.deferUpdate();const role=await i.guild.roles.fetch(i.values[0]);
            if(!role||String(role.guild.id)!==String(i.guildId)||!validRole(i.guild,role))throw Error('Choisis un rôle Test distinct, modifiable et sans permission privilégiée.');
            trials.configure(i.guildId,k,{testRoleId:role.id});log(i.guildId,i.user.id,'trial.config',k,{});
            await i.editReply(settingsPanel(i,t));return true;
        }
        if(action==='new'){
            await i.update(p('NOUVEAU JOUEUR TEST',name(t)+'\nSélectionne le membre à suivre.',[
                row(new UserSelectMenuBuilder().setCustomId('cc:'+id('newUser',t)).setPlaceholder('Rechercher le joueur').setMinValues(1).setMaxValues(1)),
                row(b(id('list',t,'active',0),'Retour'))
            ]));return true;
        }
        if(action==='newUser'){
            const uid=i.values[0];
            if(!/^\d{17,20}$/.test(uid)||i.users?.get(uid)?.bot)throw Error('Joueur invalide.');
            await i.showModal(new ModalBuilder().setCustomId('cc:'+id('create',t,uid)).setTitle('Nouveau joueur test').addComponents(input('positions','Poste principal et secondaires',60),input('platform','Plateforme',40,'',false,false),input('days','Durée en jours (1 à 90)',2,'7'),input('experience','Expérience et ancien club',150,'',true,false),input('availability','Disponibilités habituelles',100,'',false,false)));return true;
        }
        if(action==='create'){
            if(!i.isModalSubmit?.())throw Error('Formulaire requis.');
            await i.deferReply({flags:eph});
            const member=await i.guild.members.fetch(args[0]);
            if(!member||member.user.bot)throw Error('Joueur invalide.');
            const f=n=>i.fields.getTextInputValue(n);
            const d=trials.create(i.guildId,k,i.id,member.id,i.user.id,{position:f('positions'),platform:f('platform'),days:f('days'),experience:f('experience'),availability:f('availability'),waiting:true});
            log(i.guildId,i.user.id,'trial.create',d.id,{team:k});
            await i.editReply(dossier(i,t,d));return true;
        }
        const did=action==='pick'?i.values[0]:args[0],d=requireDossier(i,t,did);
        if(action==='pick'||action==='pickId'){await i.update(dossier(i,t,d));return true;}
        if(action==='evaluations'){
            const page=Number(args[1]),max=Math.max(0,Math.ceil(d.evaluations.length/4)-1);
            if(!Number.isInteger(page)||page<0||page>max)throw Error('Page invalide.');
            const lines=[...d.evaluations].reverse().slice(page*4,page*4+4).map(e=>'<t:'+Math.floor(e.at/1000)+':f> · <@'+e.actor+'>\n'+Object.entries(e.scores).map(([k,v])=>k+' '+v+'/10').join(' · ')+'\n'+safe(e.note,500));
            await i.update(p('ÉVALUATIONS',lines.join('\n\n')||'Aucune évaluation.',[row(b(id('evaluations',t,d.id,page-1),'Précédent',ButtonStyle.Secondary,page===0),b(id('evaluations',t,d.id,page+1),'Suivant',ButtonStyle.Secondary,page===max),b(id('pickId',t,d.id),'Retour'))]));return true;
        }
        if(action==='startTrial'){
            const started=trials.startTrial(i.guildId,k,d.id,i.user.id);log(i.guildId,i.user.id,'trial.start',d.id,{team:k});
            await i.update(dossier(i,t,started));return true;
        }
        if(action==='cancelWaiting'){
            if(d.status!=='waiting')throw Error('Dossier non disponible.');
            await i.showModal(new ModalBuilder().setCustomId('cc:'+id('cancelSave',t,d.id)).setTitle('Refuser la candidature').addComponents(input('note','Motif facultatif',500,'',true,false)));return true;
        }
        if(action==='cancelSave'){
            if(!i.isModalSubmit?.()||d.status!=='waiting')throw Error('Dossier non disponible.');
            await i.deferReply({flags:eph});const saved=trials.cancelWaiting(i.guildId,k,d.id,i.user.id,i.fields.getTextInputValue('note'));
            log(i.guildId,i.user.id,'trial.refuse',d.id,{team:k});await i.editReply(dossier(i,t,saved));return true;
        }
        if(d.status!=='active')throw Error('Dossier clôturé.');
        if(action==='roleConfirm'){
            const role=trials.settings(i.guildId,k).testRoleId;
            if(!role)throw Error('Rôle Test non configuré.');
            await i.update(p('ATTRIBUER LE RÔLE TEST','Attribuer <@&'+role+'> à <@'+d.userId+'> ? Vérifie les accès que ce rôle donne aux salons. Il ne sera pas retiré automatiquement.',[row(b(id('roleApply',t,d.id,role),'Confirmer',ButtonStyle.Success),b(id('pickId',t,d.id),'Annuler'))]));return true;
        }
        if(action==='roleApply'){
            await i.deferUpdate();
            const role=await i.guild.roles.fetch(args[1]),member=await i.guild.members.fetch(d.userId);
            if(!role||String(role.guild.id)!==String(i.guildId)||!validRole(i.guild,role)||trials.settings(i.guildId,k).testRoleId!==role.id||requireDossier(i,t,d.id).status!=='active'||member.user.bot)throw Error('Rôle ou dossier modifié.');
            await member.roles.add(role.id,'Période de test PRIMEBOT');
            log(i.guildId,i.user.id,'trial.role',d.id,{team:k,roleId:role.id});
            await i.editReply(p('RÔLE TEST ATTRIBUÉ','Le rôle a été attribué au joueur. Aucun autre rôle n’a été modifié.',[row(b(id('pickId',t,d.id),'Retour dossier'))]));return true;
        }
        if(action==='evaluate'){
            await i.showModal(new ModalBuilder().setCustomId('cc:'+id('saveEvaluation',t,d.id)).setTitle('Évaluation joueur test').addComponents(input('scores','Niveau, comm., placement, mental, assiduité',30),input('note','Commentaire du staff',500,'',true,false)));return true;
        }
        if(action==='decision'){
            if(!['recruited','refused','backup','extend'].includes(args[1]))throw Error('Décision invalide.');
            const rows=args[1]==='extend'?[input('days','Nombre de jours supplémentaires',2,'7')]:[];
            rows.push(input('note','Motif ou précision',500,'',true,false));
            await i.showModal(new ModalBuilder().setCustomId('cc:'+id('saveDecision',t,d.id,args[1])).setTitle('Confirmer la décision').addComponents(...rows));return true;
        }
        if(action==='saveEvaluation'||action==='saveDecision'){
            if(!i.isModalSubmit?.())throw Error('Formulaire requis.');
            await i.deferReply({flags:eph});
            const f=n=>i.fields.getTextInputValue(n).trim();
            let saved;
            if(action==='saveEvaluation'){
                const v=f('scores').split(',').map(x=>x.trim());
                if(v.length!==5||v.some(x=>!/^(10|[0-9])$/.test(x)))throw Error('Saisis cinq notes de 0 à 10 séparées par des virgules.');
                saved=trials.evaluate(i.guildId,k,d.id,i.user.id,Object.fromEntries(['niveau','communication','placement','mentalite','assiduite'].map((k,n)=>[k,Number(v[n])])),f('note'));
            }else saved=trials.decide(i.guildId,k,d.id,i.user.id,args[1],args[1]==='extend'?f('days'):null,f('note'));
            log(i.guildId,i.user.id,'trial.'+action,d.id,{team:k});
            await i.editReply(dossier(i,t,saved));return true;
        }
        throw Error('Action inconnue.');
    }catch(error){const msg={content:'⚠️ '+safe(error.message,300),allowedMentions:quiet};if(i.deferred&&i.isModalSubmit?.())await i.editReply(msg).catch(()=>{});else if(i.deferred||i.replied)await i.followUp({...msg,flags:eph}).catch(()=>{});else await i.reply({...msg,flags:eph}).catch(()=>{});}
    return true;
}
module.exports={open,handle,home,dossier,effectif,settingsPanel};
