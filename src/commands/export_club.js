// Export à la demande : configuration classique, activité agrégée, complet admin.
const {SlashCommandBuilder,MessageFlags,AttachmentBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle,StringSelectMenuBuilder}=require('discord.js');
const {authorized,reject}=require('../core/staffTools');
const {embed,safe}=require('../core/primeTheme');
const exporter=require('../core/clubExport');
const session=require('../core/sessionCenter');
const {systems}=require('../core/primeReminder');
const {log}=require('../core/primeAudit');
const eph=MessageFlags.Ephemeral,quiet={parse:[]};
const exportLocks=new Set(),lastExport=new Map();
const periods=[['Historique disponible','all'],['Aujourd’hui','today'],['7 derniers jours','week'],['30 derniers jours','month'],['Saison depuis juillet','season']];
const row=(...components)=>new ActionRowBuilder().addComponents(...components);
const button=(id,label,style=ButtonStyle.Secondary,disabled=false)=>new ButtonBuilder().setCustomId('export36:'+id).setLabel(label).setStyle(style).setDisabled(disabled);
function panel(i){
    return {embeds:[embed('PRIME EXPORT V3','Choisis un export. Les fichiers sont privés et limités au serveur. L’activité est agrégée ; le complet est réservé aux administrateurs.')],components:[row(button('mode:activity','Activité',ButtonStyle.Primary),button('mode:full','Complet admin',ButtonStyle.Secondary,!exporter.isAdmin(i)),new ButtonBuilder().setCustomId('fluid:export').setLabel('Configuration').setStyle(ButtonStyle.Secondary))],allowedMentions:quiet};
}
async function open(i){if(!authorized(i))return reject(i);return i.reply({...panel(i),flags:eph});}
function teamSelect(i,mode,period,page=0){
    exporter.validate(i,mode);
    const teams=systems(i.guildId).map(t=>({name:safe(t.nom||t.id,90),key:session.resolveTeam(i.guildId,String(t.id)).key}));
    const max=Math.max(0,Math.ceil(teams.length/24)-1);
    if(!Number.isInteger(page)||page<0||page>max)throw Error('Page invalide.');
    const options=[{label:'Toutes les équipes',value:'all'},...teams.slice(page*24,page*24+24).map(t=>({label:t.name,value:'team:'+require('../core/simplicity').token(t.key)}))];
    return {embeds:[embed('EXPORT • ÉQUIPE','Période : '+periods.find(p=>p[1]===period)?.[0]+'\nPage '+(page+1)+'/'+(max+1)+'\nLes données générales nominatives (effectif, discipline, journal) nécessitent toutes les équipes et tout l’historique.')],components:[row(new StringSelectMenuBuilder().setCustomId('export36:team:'+mode+':'+period).setPlaceholder('Équipe').addOptions(options)),row(button('page:'+mode+':'+period+':'+(page-1),'Précédent',ButtonStyle.Secondary,page===0),button('page:'+mode+':'+period+':'+(page+1),'Suivant',ButtonStyle.Secondary,page===max),button('home','Retour'))],allowedMentions:quiet};
}
async function handle(i){
    if(!i.isMessageComponent?.()||!i.customId?.startsWith('export36:'))return false;
    try{
        if(!authorized(i))throw Error('Accès réservé au staff.');
        const [,action,mode,period,page]=i.customId.split(':');
        if(action==='home'){await i.update(panel(i));return true;}
        exporter.validate(i,mode);
        if(action==='mode'){
            await i.update({embeds:[embed('EXPORT • PÉRIODE','Choisis la période.')],components:[row(new StringSelectMenuBuilder().setCustomId('export36:period:'+mode).setPlaceholder('Période').addOptions(periods.map(([label,value])=>({label,value})))),row(button('home','Retour'))],allowedMentions:quiet});return true;
        }
        if(action==='period'){await i.update(teamSelect(i,mode,i.values[0],0));return true;}
        if(action==='page'){await i.update(teamSelect(i,mode,period,Number(page)));return true;}
        if(action==='team'){
            const value=i.values[0];let team=null;
            if(value!=='all'){
                const matches=systems(i.guildId).map(t=>session.resolveTeam(i.guildId,String(t.id)).key).filter(k=>'team:'+require('../core/simplicity').token(k)===value);
                if(matches.length!==1)throw Error('Équipe introuvable.');
                team=matches[0];
            }
            const lock=String(i.guildId);
            if(exportLocks.has(lock)||Date.now()-(lastExport.get(lock)||0)<15000)throw Error('Un export est en cours ou vient d’être généré. Réessaie dans quelques secondes.');
            exportLocks.add(lock);
            try{
                await i.deferReply({flags:eph});
                const data=exporter.build(i,{mode,period,team}),archive=exporter.zip(exporter.entries(data));
                const name='PRIMEBOT_'+mode.toUpperCase()+'_'+session.local().date+'.zip';
                await i.editReply({content:'Export terminé. Consulte le manifeste pour les limites et le périmètre des données.',files:[new AttachmentBuilder(archive,{name})],allowedMentions:quiet});
                lastExport.set(lock,Date.now());
                for(const [k,v] of lastExport)if(Date.now()-v>60000)lastExport.delete(k);
                log(i.guildId,i.user.id,'club.export',i.guildId,{mode,period,team});
            }finally{exportLocks.delete(lock);}
            return true;
        }
        throw Error('Action inconnue.');
    }catch(error){const p={content:'⚠️ '+safe(error.message,300),allowedMentions:quiet};if(i.deferred)await i.editReply(p).catch(()=>{});else await i.reply({...p,flags:eph}).catch(()=>{});}
    return true;
}
module.exports={data:new SlashCommandBuilder().setName('export_club').setDescription('Exporter les données et rapports du club'),execute:open,open,handle,panel,teamSelect};
