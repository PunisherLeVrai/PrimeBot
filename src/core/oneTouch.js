// ONE TOUCH : décisions pures, sans appels Discord ni données inventées.
const validClock = value => typeof value==='string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
function checkTime(system, fallback='17:00') {
    const times=system?.automations?.checkDispo?.times;
    const valid=Array.isArray(times)?times.filter(validClock).sort():[];
    return valid.at(-1)||fallback;
}
function stage({ time, day, cfg, record, composition, pending=0, polls=[], mvpEnabled=true, checkpoint='17:00' }) {
    const make=(action,label,title,description)=>({action,label,title,description});
    if(record?.closedAt)return make('report','Consulter le bilan','Soirée archivée','Le bilan est enregistré. Aucun nouveau scrutin ni aucune clôture automatique ne sont nécessaires.');
    if(!record){
        if(cfg.autoOpen&&Array.isArray(cfg.openDays)&&!cfg.openDays.includes(day))return make('availability','Voir les disponibilités','Pas d’ouverture programmée aujourd’hui','Tu peux ouvrir une session manuellement depuis Toutes les actions.');
        if(cfg.autoOpen&&time<cfg.openTime)return make('availability','Voir les disponibilités','En attente d’ouverture','Ouverture programmée à '+cfg.openTime+'.');
        return make('open','Ouvrir la session','Démarrer la soirée','Une ouverture automatique non encore exécutée peut aussi être remplacée par une ouverture manuelle.');
    }
    if(time>=cfg.end){
        if(polls.some(p=>!p.closed||!p.published))return make('mvp','Suivre le MVP','Résultats en attente','Le scrutin doit être terminé et ses résultats publiés avant la clôture.');
        if(pending>0)return make('declarations','Traiter les déclarations','Déclarations à traiter',pending+' déclaration(s) en attente pour cette session.');
        if(mvpEnabled&&!polls.length&&composition)return make('quickMvp','Préparer le MVP','Élection du MVP','Les candidats sont proposés à partir de la composition du jour ; vérifie-les avant publication.');
        return make('close','Terminer la session','Clôture de la soirée','Vérifie le bilan avant de l’archiver définitivement.');
    }
    if(time<checkpoint&&!composition)return make('availability','Vérifier les disponibilités','Préparer la soirée','Heure indicative de préparation : '+checkpoint+'. Les contrôles configurés restent inchangés.');
    if(!composition)return make('quickCompo','Créer la composition','Préparer la composition','Aucune composition publiée aujourd’hui. Les derniers paramètres sont réutilisés si disponibles.');
    if(time<cfg.meeting)return make('convocations','Vérifier les convocations','Composition publiée','Validation prévue à '+cfg.confirm+' ; rendez-vous vocal à '+cfg.meeting+'.');
    if(cfg.voiceChannel&&(!record.voice||record.voice.messageId!==composition.messageId||record.voice.compoAt!==composition.at))
        return make('voice','Contrôler le vocal','Rendez-vous vocal','Vérifie les présences. Le contrôle automatique reste celui configuré pour cette équipe.');
    return make('report','Voir le bilan','Session en cours','Consulte les informations vérifiées à la demande. Fin prévue à '+cfg.end+'.');
}
function compositionDefaults(previous, formations) {
    return { formation:previous&&Object.hasOwn(formations,previous.formation)?previous.formation:null,
        channel:typeof previous?.channelId==='string'&&previous.channelId?previous.channelId:null };
}
// Clôture automatique conservatrice : jamais sans lecture complète et résultats MVP publiés.
function canAutoArchive(summary,cfg) {
    return Boolean(cfg.autoArchive && summary && Array.isArray(summary.errors)&&!summary.errors.length &&
        summary.availability && summary.composition?.players?.length &&
        summary.declarations?.pending===0 && Array.isArray(summary.mvp)&&summary.mvp.length>0&&summary.mvp.every(p=>p.closed) &&
        (!cfg.voiceChannel||summary.voice));
}
module.exports={stage,checkTime,compositionDefaults,canAutoArchive};
