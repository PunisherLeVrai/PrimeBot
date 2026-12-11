// SESSION 3.5 — commandes de gestion, toutes les réponses restent privées.
const { SlashCommandBuilder, ChannelType, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { authorized, reject } = require('../core/staffTools');
const { embed, safe } = require('../core/primeTheme');
const { log } = require('../core/primeAudit');
const { systems } = require('../core/primeReminder');
const session = require('../core/sessionCenter');

const ephemeral = MessageFlags.Ephemeral;
const allowedMentions = { parse: [] };
const teamOption = o => o.setName('equipe').setDescription('Équipe (par défaut : principale)').setAutocomplete(true);
const dateOption = o => o.setName('date').setDescription('Date AAAA-MM-JJ (aujourd’hui par défaut)');
const timeOption = (o, name, label) => o.setName(name).setDescription(label + ' HH:MM, heure de Paris');
const labels = { retard: 'Retard', absence: 'Absence', prolongee: 'Absence prolongée', depart: 'Départ anticipé' };
const statusLabels = { pending: 'En attente', accepted: 'Validée', refused: 'Refusée', withdrawn: 'Retirée' };
const tags = ids => ids.map(id => '<@' + id + '>').join(' · ') || 'Aucun';
const decisionInfo=d=>d.decidedBy?'\nTraité par <@'+d.decidedBy+'>'+(d.decidedAt?' · <t:'+Math.floor(d.decidedAt/1000)+':f>':'')+(d.decisionReason?'\nMotif : '+safe(d.decisionReason,250):''):'';
const command = new SlashCommandBuilder().setName('session').setDescription('Gestion quotidienne des sessions PRIME')
    .addSubcommand(s => s.setName('configurer').setDescription('Administrateur : horaires et contrôle vocal')
        .addStringOption(teamOption)
        .addChannelOption(o => o.setName('vocal').setDescription('Salon vocal de rendez-vous').addChannelTypes(ChannelType.GuildVoice))
        .addStringOption(o => timeOption(o, 'validation', 'Validation des convocations'))
        .addStringOption(o => timeOption(o, 'rdv', 'Rendez-vous vocal'))
        .addStringOption(o => timeOption(o, 'fin', 'Fin prévue'))
        .addBooleanOption(o => o.setName('auto').setDescription('Activer le contrôle vocal automatique')))
    .addSubcommand(s => s.setName('ouvrir').setDescription('Ouvrir une session').addStringOption(teamOption).addStringOption(dateOption))
    .addSubcommand(s => s.setName('rapport').setDescription('Rapport staff de la session').addStringOption(teamOption).addStringOption(dateOption))
    .addSubcommand(s => s.setName('vocal').setDescription('Contrôler les convoqués en vocal maintenant').addStringOption(teamOption))
    .addSubcommand(s => s.setName('terminer').setDescription('Archiver le rapport de session')
        .addBooleanOption(o => o.setName('confirmer').setDescription('Confirmer la clôture définitive').setRequired(true))
        .addStringOption(teamOption).addStringOption(dateOption))
    .addSubcommand(s => s.setName('declarer').setDescription('Déclarer un retard ou une absence en privé')
        .addStringOption(o => o.setName('type').setDescription('Type de déclaration').setRequired(true)
            .addChoices(...Object.entries(labels).map(([value,name])=>({name,value}))))
        .addStringOption(teamOption).addStringOption(dateOption)
        .addStringOption(o=>o.setName('precision').setDescription('Précision facultative, visible par le staff').setMaxLength(350)))
    .addSubcommand(s => s.setName('declarations').setDescription('Consulter les déclarations de la session')
        .addStringOption(teamOption).addStringOption(dateOption)
        .addIntegerOption(o=>o.setName('page').setDescription('Page').setMinValue(1)))
    .addSubcommand(s => s.setName('compositions').setDescription('Historique des compositions de l’équipe')
        .addStringOption(teamOption).addIntegerOption(o=>o.setName('page').setDescription('Page').setMinValue(1)))
    .addSubcommand(s => s.setName('decision').setDescription('Valider ou refuser une déclaration')
        .addStringOption(o=>o.setName('dossier').setDescription('Identifiant affiché dans /session declarations').setRequired(true))
        .addStringOption(o=>o.setName('decision').setDescription('Décision').setRequired(true)
            .addChoices({name:'Valider',value:'accepted'},{name:'Refuser',value:'refused'}))
        .addStringOption(teamOption));

function roleMember(i, system) {
    return (system.playerRoleIds || []).some(id => String(id) !== String(i.guildId) &&
        (i.member?.roles?.cache?.has(id) || (Array.isArray(i.member?.roles) && i.member.roles.includes(id))));
}
function reportEmbed(report, name, record) {
    const a=report.availability, c=report.composition, v=report.voice;
    const lines=[
        '**' + safe(name, 100) + ' • ' + report.date + '**',
        record?.closedAt ? 'Session archivée' : record ? 'Session ouverte' : 'Session non ouverte',
        'Validation : ' + report.config.confirm + ' | Vocal : ' + report.config.meeting + ' | Fin : ' + report.config.end,
        '', '**Disponibilités**',
        a ? a.total+' joueurs · '+a.present+' présents · '+a.absent+' absents · '+a.missing+' sans réponse · '+a.conflicting+' multiples'+(a.outside?' · '+a.outside+' répondants hors effectif':'') : 'Non vérifiées.',
        '', '**Composition et convocations**',
        c ? c.players.length+'/11 joueurs · '+safe(c.formation,80)+' · '+c.groups.yes.length+' présents · '+c.groups.no.length+' absents · '+c.groups.substitute.length+' remplaçants · '+c.groups.missing.length+' sans réponse · '+c.groups.conflicting.length+' multiples' : 'Aucune composition vérifiée pour cette date.',
        '', '**Contrôle vocal**',
        v ? v.present.length+' dans le vocal · '+v.other.length+' dans un autre vocal · '+v.absent.length+' non connectés — <t:'+Math.floor(v.at/1000)+':t>' : 'Pas de contrôle enregistré.',
        ...(report.voiceTracking?['Suivi V2 : '+report.voiceTracking.players+' joueurs · '+report.voiceTracking.minutes+' min cumulées estimées · '+report.voiceTracking.observedLate+' écarts au rendez-vous · '+report.voiceTracking.observedEarly+' sorties anticipées à vérifier']:[]),
        '', '**Retards et absences**',
        report.declarations.pending+' en attente · '+report.declarations.accepted+' validées · '+report.declarations.refused+' refusées · '+(report.declarations.withdrawn||0)+' retirées',
        '', '**MVP**',
        report.mvp.length ? report.mvp.filter(p=>p.closed).length+' scrutin(s) terminé(s) · '+report.mvp.filter(p=>!p.closed).length+' en cours / en attente de clôture' : 'Aucun scrutin enregistré pour cette date.',
        ...(report.visiblePodiums || []),
        ...report.errors.map(e=>'⚠️ '+e),
        '', 'Les présences vocales ne prouvent pas la participation à un match. Aucune sanction automatique.'
    ];
    return embed('PRIME SESSION CENTER',lines.join('\n')).setTimestamp(new Date(report.at));
}
async function visibleReport(i, report) {
    const visiblePodiums=[];
    // Les podiums ne sont affichés que si les résultats sont déjà publiés et le salon accessible.
    for (const p of report.mvp.filter(p=>p.closed && p.channelId && p.podium?.length).slice(0,3)) {
        try {
            const channel=await i.guild.channels.fetch(p.channelId);
            if(!channel||channel.guildId!==i.guildId||!channel.permissionsFor(i.member)?.has(PermissionFlagsBits.ViewChannel))continue;
            visiblePodiums.push(p.podium.map((ids,n)=>['🥇','🥈','🥉'][n]+' '+tags(ids)).join(' | '));
        } catch { /* Résultat non accessible : conserver uniquement le compteur. */ }
    }
    return {...report,visiblePodiums};
}
async function reportPayload(i, system, team, date) {
    if (!authorized(i)) throw Error('Accès réservé au staff.');
    const data=await session.collect(i.guild,system,team,date,i.member);
    const record=session.getSession(i.guildId,team,date);
    // Rapport de synthèse : pas d'identité nominative ni de motif privé dans les archives.
    return { embeds:[reportEmbed(await visibleReport(i,data),system.nom||team,record)], allowedMentions };
}
// Même logique pour les boutons et les commandes slash.
async function voiceReport(i,key,date) {
    if(!authorized(i))throw Error('Accès réservé au staff.');
            const record=session.getSession(i.guildId,key,date);
            if(!record||record.closedAt)throw Error('Ouvre la session avec /session ouvrir.');
            const snap=await session.voiceSnapshot(i.guild,key,date,i.member);
            session.saveVoice(i.guildId,key,date,snap);
            log(i.guildId,i.user.id,'session.voice',key,{date,present:snap.present.length});
            return {embeds:[embed('SESSION • CONTRÔLE VOCAL',[
                'Salon : <#'+snap.channelId+'>','✅ Dans le vocal : '+tags(snap.present),'Autre vocal : '+tags(snap.other),'❌ Non connectés : '+tags(snap.absent),
                'Instantané enregistré. Aucun avertissement automatique. Le détail des observations est accessible via /prime → Ma soirée → Contrôle vocal.'
            ].join('\n')).setTimestamp()],allowedMentions};
}
async function closeSession(i,system,key,date) {
    if(!authorized(i))throw Error('Accès réservé au staff.');
            const record=session.getSession(i.guildId,key,date);
            if(!record||record.closedAt)throw Error('Session non ouverte ou déjà terminée.');
            const summary=await session.collect(i.guild,system,key,date,i.member);
            // Ne pas archiver silencieusement des lectures manquantes.
            if(summary.errors.some(e=>e!=='Disponibilités en direct non consultées pour une autre date.'))throw Error('Rapport incomplet : corrige les accès ou réessaie.');
            session.close(i.guildId,key,date,i.user.id,summary);
            log(i.guildId,i.user.id,'session.close',key,{date});
            const cleanup=require('../core/convocationCleanup');
            if(cleanup.status(i.guildId,key,date))try{await cleanup.run(i.guild,{team:key,date,force:true});}catch(e){console.error('[SESSION][ROLE_CLEANUP]',e.message);}
            const result=cleanup.status(i.guildId,key,date);
            return {embeds:[reportEmbed(await visibleReport(i,summary),system.nom||key,{closedAt:Date.now()}),embed('RÔLE CONVOQUÉ',cleanup.describe(result))],allowedMentions};
}
async function execute(i) {
    if (!i.inGuild()) return i.reply({content:'Commande réservée aux serveurs.',flags:ephemeral});
    const action=i.options.getSubcommand();
    if (action!=='declarer' && !authorized(i)) return reject(i);
    if (action==='configurer' && !i.memberPermissions?.has(PermissionFlagsBits.Administrator))
        return i.reply({content:'Configuration réservée aux administrateurs.',flags:ephemeral});
    await i.deferReply({flags:ephemeral});
    try {
        const {system,key}=session.resolveTeam(i.guildId,i.options.getString('equipe'));
        const date=session.dateKey(['configurer','vocal','decision','compositions'].includes(action)?null:i.options.getString('date'));
        if(action==='configurer') {
            const changes={};
            const channel=i.options.getChannel('vocal');
            if(channel) {
                if(channel.guildId!==i.guildId || channel.type!==ChannelType.GuildVoice || !channel.permissionsFor(i.member)?.has(PermissionFlagsBits.ViewChannel)) throw Error('Salon vocal non autorisé.');
                changes.voiceChannel=channel.id;
            }
            for(const [option,key] of [['validation','confirm'],['rdv','meeting'],['fin','end']]){
                const value=i.options.getString(option); if(value!==null)changes[key]=session.clock(value);
            }
            const auto=i.options.getBoolean('auto'); if(auto!==null)changes.auto=auto;
            const cfg=Object.keys(changes).length?session.configure(i.guildId,key,changes):session.config(i.guildId,key);
            if(Object.keys(changes).length)log(i.guildId,i.user.id,'session.config',key,{});
            return i.editReply({embeds:[embed('SESSION • CONFIGURATION',[
                'Équipe : '+safe(system.nom||key), 'Vocal : '+(cfg.voiceChannel?'<#'+cfg.voiceChannel+'>':'Non configuré'),
                'Validation : '+cfg.confirm,'RDV : '+cfg.meeting,'Fin : '+cfg.end,'Contrôle automatique : '+(cfg.auto?'ON':'OFF'),
                'Horaires Europe/Paris. Ces horaires seront utilisés lors de la prochaine publication ou modification de /compo.'
            ].join('\n'))],allowedMentions});
        }
        if(action==='ouvrir'){
            if(date!==session.local().date) throw Error('Seule une session du jour peut être ouverte.');
            session.open(i.guildId,key,date,i.user.id);
            log(i.guildId,i.user.id,'session.open',key,{date});
            return i.editReply({content:'Session ouverte pour '+safe(system.nom||key)+' — '+date,allowedMentions});
        }
        if(action==='rapport')return i.editReply(await reportPayload(i,system,key,date));
        if(action==='vocal')return i.editReply(await voiceReport(i,key,date));
        if(action==='terminer'){
            if(!i.options.getBoolean('confirmer'))throw Error('Confirmation requise.');
            return i.editReply(await closeSession(i,system,key,date));
        }
        if(action==='declarer'){
            if(!roleMember(i,system))throw Error('Cette déclaration est réservée aux joueurs de cette équipe.');
            if(date<session.local().date)throw Error('Date passée non autorisée.');
            const entry=session.declare(i.guildId,key,date,i.id,i.user.id,i.options.getString('type'),i.options.getString('precision'));
            return i.editReply({content:'Déclaration enregistrée pour le '+date+' (dossier '+entry.id+'). Le staff peut la consulter. Aucun avertissement n’est supprimé automatiquement.',allowedMentions});
        }
        if(action==='declarations'){
            const all=session.declarations(i.guildId,key,date);
            const size=5,page=i.options.getInteger('page')||1;
            const max=Math.max(1,Math.ceil(all.length/size));
            if(page>max)throw Error('Page inexistante.');
            const lines=all.slice((page-1)*size,page*size).map(d=>'<@'+d.userId+'> • '+labels[d.type]+' • '+statusLabels[d.status]+'\nDossier : `'+d.id+'`\n'+safe(d.note||'Aucune précision',350)+decisionInfo(d));
            return i.editReply({embeds:[embed('SESSION • DÉCLARATIONS',date+' · '+all.length+' dossier(s) · page '+page+'/'+max+'\n\n'+(lines.join('\n\n')||'Aucune déclaration.'))],allowedMentions});
        }
        if(action==='compositions'){
            const all=session.history(i.guildId,key);
            const page=i.options.getInteger('page')||1, size=5, max=Math.max(1,Math.ceil(all.length/size));
            if(page>max)throw Error('Page inexistante.');
            const lines=[];
            for(const item of all.slice((page-1)*size,page*size)){
                try {
                    const channel=await i.guild.channels.fetch(item.channelId);
                    if(!channel||channel.guildId!==i.guildId||!channel.permissionsFor(i.member)?.has(PermissionFlagsBits.ViewChannel))continue;
                    lines.push('<t:'+Math.floor(item.at/1000)+':F> • '+safe(item.formation,80)+' • '+item.ids.filter(Boolean).length+'/11\n'+tags(item.ids.filter(Boolean)));
                } catch { /* Ne pas afficher les données d’un salon non accessible. */ }
            }
            return i.editReply({embeds:[embed('SESSION • HISTORIQUE COMPO','Page '+page+'/'+max+' — jusqu’à 100 versions enregistrées\n\n'+(lines.join('\n\n')||'Aucune version accessible sur cette page.'))],allowedMentions});
        }
        if(action==='decision'){
            const dossier=i.options.getString('dossier');
            const entry=session.decide(i.guildId,key,dossier,i.user.id,i.options.getString('decision'));
            log(i.guildId,i.user.id,'session.decision',entry.id,{team:key,status:entry.status});
            return i.editReply({content:'Dossier '+entry.id+' : '+statusLabels[entry.status]+'. Aucun changement disciplinaire automatique.',allowedMentions});
        }
        throw Error('Action inconnue.');
    }catch(error){
        console.error('[SESSION][COMMAND]',error);
        return i.editReply({content:'⚠️ '+safe(error.message,350),allowedMentions});
    }
}
module.exports={data:command,execute,reportPayload,voiceReport,closeSession,async autocomplete(i){
    if(!i.inGuild())return i.respond([]);
    const q=String(i.options.getFocused()).toLowerCase();
    await i.respond(systems(i.guildId).filter(t=>authorized(i)||roleMember(i,t)).map(t=>({name:String(t.nom||t.id).slice(0,100),value:String(t.id)})).filter(t=>t.name.toLowerCase().includes(q)||t.value.toLowerCase().includes(q)).slice(0,25));
}};
