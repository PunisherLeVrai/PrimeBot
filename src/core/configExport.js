// Export local de configuration : aucun accès aux votes individuels ni aux historiques.
// Le format version/guilds reste compatible avec l'ancien export servers.json.
const { DEFAULT_DATA, getGuildConfig } = require('./guildConfig');
const { get: getMvpData } = require('./mvpStore');
const { PermissionFlagsBits } = require('discord.js');

const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const onOff = value => value ? 'ON' : 'OFF';
const list = value => Array.isArray(value) ? value : [];
const idOrNull = value => typeof value === 'string' && /^\d{15,25}$/.test(value) ? value : null;
const permissions = value => value?.bitfield == null ? null : String(value.bitfield);
const permissionNames = value => typeof value?.toArray === 'function' ? value.toArray() : [];

function roleInfo(role, detailed) {
    const result = {
        id: role.id,
        name: role.name,
        position: role.position ?? null,
        managed: Boolean(role.managed),
        mentionable: Boolean(role.mentionable),
        editableByBot: Boolean(role.editable),
    };
    if (detailed) Object.assign(result, {
        color: role.hexColor ?? null,
        hoist: Boolean(role.hoist),
        permissions: permissions(role.permissions),
        permissionNames: permissionNames(role.permissions),
    });
    return result;
}

function channelInfo(channel, detailed, guildId) {
    const result = {
        id: channel.id,
        name: channel.name,
        type: channel.type ?? null,
        parentId: channel.parentId ?? null,
        position: channel.position ?? null,
    };
    if (detailed) {
        const overrides = [...(channel.permissionOverwrites?.cache?.values() || [])];
        // Les dérogations nominatives ne sont pas exportées : seulement leur nombre.
        result.roleOverwrites = overrides.filter(o => o.type === 0).map(o => ({
            roleId: o.id,
            allow: permissions(o.allow),
            deny: permissions(o.deny),
            allowNames: permissionNames(o.allow),
            denyNames: permissionNames(o.deny),
        }));
        result.memberOverwriteCount = overrides.filter(o => o.type === 1).length;
        result.everyoneRoleId = guildId;
    }
    return result;
}

function mvpSettings(data) {
    const saved = data.config || {};
    // Uniquement les réglages utilisés par les commandes, jamais les objets polls/votes.
    return {
        enabled: saved.enabled !== false,
        duration: saved.duration || 30,
        voteChannel: idOrNull(saved.voteChannel),
        resultChannel: idOrNull(saved.resultChannel),
        voterRole: idOrNull(saved.voterRole),
        rewardRole: idOrNull(saved.rewardRole),
        rules: {
            minCandidates: 2,
            maxCandidates: 25,
            minDurationMinutes: 1,
            maxDurationMinutes: 1440,
            changeVote: true,
            withdrawVote: true,
            selfVote: false,
            earlyClose: false,
            provisionalResults: 'staff',
        },
    };
}

function collectReferences(config, mvp, compositions, guildId) {
    const roles = new Set([guildId]);
    const channels = new Set();
    const add = (set, ...values) => values.flat().forEach(value => {
        const id = idOrNull(value);
        if (id) set.add(id);
    });
    const auto = config?.automations || {};
    add(roles, config?.staffRoleIds || [], config?.playerRoleIds || [], config?.postRoleIds || [], config?.displayRoleId,
        auto.avertissement?.roleIds || [], auto.avertissement?.roleId, mvp.voterRole, mvp.rewardRole);
    add(channels, config?.disposChannelId, config?.staffReportsChannelId, config?.pseudoScanChannelId,
        config?.checkDispoChannelId, auto.rapportEffectif?.channelId, mvp.voteChannel, mvp.resultChannel);
    for (const team of list(config?.disponibilites)) {
        add(roles, team.playerRoleIds || [], team.automations?.avertissement?.roleIds || [], team.automations?.avertissement?.roleId);
        add(channels, team.disposChannelId, team.checkDispoChannelId, team.reportChannelId);
    }
    for (const compo of compositions) {
        add(roles, compo.roleId);
        add(channels, compo.channelId);
    }
    return { roles, channels };
}

function buildExport(interaction) {
    const guildId = String(interaction.guildId);
    const guild = interaction.guild;
    const config = getGuildConfig(guildId);
    const mvpData = getMvpData(guildId);
    const mvp = mvpSettings(mvpData);
    const admin = Boolean(interaction.memberPermissions?.has?.(PermissionFlagsBits.Administrator) ||
        interaction.member?.permissions?.has?.(PermissionFlagsBits.Administrator));
    const compositionSettings = Object.entries(mvpData.compos || {}).map(([teamId, compo]) => ({
        teamId,
        formation: compo.formation || null,
        roleId: idOrNull(compo.roleId),
        channelId: idOrNull(compo.channelId),
        // Pas d'IDs de joueurs, de photo, de contenu ou de votes.
    }));
    // Export des seuls réglages SESSION ; jamais les dossiers, brouillons, présences ou archives.
    const sessionSettings = Object.entries(mvpData.session35?.config || {}).filter(([key]) => key.startsWith('team:')).map(([key, cfg]) => ({
        teamId: key.slice(5), voiceChannel: idOrNull(cfg.voiceChannel),
        confirm: cfg.confirm || '19:45', meeting: cfg.meeting || '20:45', end: cfg.end || '23:00', auto: cfg.auto === true, autoOpen: cfg.autoOpen === true, autoArchive: cfg.autoArchive === true, voiceTracking: cfg.voiceTracking === true, voiceGrace: cfg.voiceGrace ?? 0, openDays: cfg.openDays || [1,2,3,4,5,7], openTime: cfg.openTime || '08:00'
    }));
    const trialSettings=Object.entries(mvpData.trialSettings36||{}).filter(([key])=>key.startsWith('team:')).map(([key,cfg])=>({teamId:key.slice(5),testRoleId:idOrNull(cfg.testRoleId),dueAlerts:cfg.dueAlerts===true}));
    const refs = collectReferences(config, mvp, compositionSettings, guildId);
    for(const cfg of trialSettings)if(cfg.testRoleId)refs.roles.add(cfg.testRoleId);
    for (const cfg of sessionSettings) if (cfg.voiceChannel) refs.channels.add(cfg.voiceChannel);
    const rolesCache = guild?.roles?.cache;
    const channelsCache = guild?.channels?.cache;
    // Les permissions de salon ne prouvent pas l'appartenance à un fil privé.
    const canSee = channel => admin || (!channel?.isThread?.() && Boolean(channel?.permissionsFor?.(interaction.member)?.has?.(PermissionFlagsBits.ViewChannel)));
    const roles = [...(rolesCache?.values() || [])]
        .filter(role => admin || refs.roles.has(role.id))
        .map(role => roleInfo(role, admin));
    const channels = [...(channelsCache?.values() || [])]
        .filter(channel => (!channel.guildId || String(channel.guildId) === guildId) && canSee(channel))
        .map(channel => channelInfo(channel, admin, guildId));
    const references = {
        roles: [...refs.roles].map(id => ({ id, status: rolesCache?.has(id) ? 'in_cache' : 'not_in_cache' })),
        channels: [...refs.channels].map(id => ({ id, status: !channelsCache?.has(id) ? 'not_in_cache' : canSee(channelsCache.get(id)) ? 'in_cache' : 'restricted' })),
    };
    return {
        version: DEFAULT_DATA.version,
        guilds: config ? { [guildId]: config } : {},
        export: {
            schemaVersion: 2,
            createdAt: new Date().toISOString(),
            scope: 'current_guild_only',
            guildId,
            guildName: guild?.name || null,
            configured: Boolean(config),
            timezones: {
                automations: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
                weeklyRoster: 'Europe/Paris',
                mvpDisplay: 'Europe/Paris',
            },
            botVersion: require('../../package.json').version,
            inventorySource: 'discord_cache',
            inventoryScope: admin ? 'admin' : 'staff_visible_channels_and_configured_roles',
        },
        mvp,
        compositions: {
            // Valeurs par défaut, surchargeables par équipe dans SESSION.
            defaults: { confirmBefore: '19:45', voiceMeeting: '20:45', expectedEnd: '23:00', endMayChange: true, minPlayers: 1, maxPlayers: 11 },
            lastKnownSettingsByTeam: compositionSettings,
        },
        session: { timezone: 'Europe/Paris', settingsByTeam: sessionSettings },
        trials: { settingsByTeam: trialSettings },
        discord: { roles, channels, references },
    };
}

function formatReport(data) {
    const meta = data.export;
    const cfg = data.guilds[meta.guildId] || {};
    const auto = cfg.automations || {};
    const roleNames = new Map(data.discord.roles.map(r => [r.id, r.name]));
    const channelNames = new Map(data.discord.channels.map(c => [c.id, c.name]));
    const role = id => id ? `${roleNames.get(id) || 'Rôle non résolu'} (${id})` : 'Non configuré';
    const channel = id => id ? `${channelNames.get(id) || 'Salon non résolu / accès restreint'} (${id})` : 'Non configuré';
    const roleList = ids => list(ids).map(role).join(' ; ') || 'Aucun';
    const times = item => `${onOff(item?.enabled)} — ${list(item?.times).join(', ') || 'aucun horaire'}`;
    const warning = item => `${onOff(item?.enabled)} — ${[0, 1, 2].map(n => `N${n + 1}: ${role(item?.roleIds?.[n] || (n === 0 ? item?.roleId : null))}`).join(' ; ')}`;
    const messages = (ids, channelId) => DAYS.map((day, i) => `${day} : ${ids?.[i] ? (channelId ? `https://discord.com/channels/${meta.guildId}/${channelId}/${ids[i]}` : ids[i]) : 'Non configuré'}`);
    const lines = [
        'PRIMEBOT — EXPORT COMPLET DE CONFIGURATION',
        `Serveur : ${meta.guildName || meta.guildId} (${meta.guildId})`,
        `Export : ${meta.createdAt} (UTC) | PrimeBot ${meta.botVersion}`,
        `Fuseau du runner des automations : ${meta.timezones.automations}`,
        `Fuseau du rapport effectif et de l’affichage MVP : ${meta.timezones.weeklyRoster}`,
        `Configuration enregistrée : ${meta.configured ? 'Oui' : 'Non'}`,
        '', '01 — CONFIGURATION GÉNÉRALE',
        `Rôles staff : ${roleList(cfg.staffRoleIds)}`,
        `Rôles joueurs (équipe principale) : ${roleList(cfg.playerRoleIds)}`,
        `Rôles postes : ${roleList(cfg.postRoleIds)}`,
        `Rôle affichage : ${role(cfg.displayRoleId)}`,
        `Salon disponibilités : ${channel(cfg.disposChannelId)}`,
        `Salon contrôle : ${channel(cfg.checkDispoChannelId)}`,
        `Salon rapports : ${channel(cfg.staffReportsChannelId)}`,
        `Salon pseudos : ${channel(cfg.pseudoScanChannelId)}`,
        `Dernière mise à jour : ${cfg.updatedAt || 'Non renseignée'}`,
        '', '02 — AUTOMATIONS',
        `Global : ${onOff(auto.enabled)}`,
        `Synchronisation pseudos : ${onOff(auto.pseudo?.enabled)} — minute ${auto.pseudo?.minute ?? 'non renseignée'}`,
        `CheckDispo principal : ${times(auto.checkDispo)}`,
        `Rappels principaux : ${times(auto.rappel)}`,
        `Dernière chance : ${onOff(auto.derniereChance?.enabled)} — ${auto.derniereChance?.minutesBefore ?? '—'} min avant contrôle`,
        `Avertissements principaux : ${warning(auto.avertissement)}`,
        `Rapport effectif : ${onOff(auto.rapportEffectif?.enabled)} — ${DAYS[auto.rapportEffectif?.day] || 'jour non configuré'} ${auto.rapportEffectif?.time || ''} — ${channel(auto.rapportEffectif?.channelId)}`,
        '', '03 — ÉQUIPES ET DISPONIBILITÉS',
        `Équipes configurées : ${list(cfg.disponibilites).length}`,
    ];
    for (const team of list(cfg.disponibilites)) {
        const a = team.automations || {};
        lines.push('', `${team.nom || team.id} [${team.id}]`,
            `  Joueurs : ${roleList(team.playerRoleIds)}`,
            `  Disponibilités : ${channel(team.disposChannelId)}`,
            `  Contrôle : ${channel(team.checkDispoChannelId)}`,
            `  Rapports : ${channel(team.reportChannelId)}`,
            `  CheckDispo : ${times(a.checkDispo)}`,
            `  Rappels : ${times(a.rappel)}`,
            `  Dernière chance : ${onOff(a.derniereChance?.enabled)} — ${a.derniereChance?.minutesBefore ?? '—'} min`,
            `  Avertissements : ${warning(a.avertissement)}`,
            ...messages(team.dispoMessageIds, team.disposChannelId).map(line => `  ${line}`));
    }
    if (!list(cfg.disponibilites).length) lines.push(...messages(cfg.dispoMessageIds, cfg.disposChannelId));
    const mvp = data.mvp;
    lines.push('', '04 — MVP', `Module : ${onOff(mvp.enabled)}`, `Durée par défaut : ${mvp.duration} min`,
        `Salon votes : ${channel(mvp.voteChannel)} (sinon salon de la commande /mvp)`,
        `Salon résultats : ${channel(mvp.resultChannel)} (sinon salon du vote)`,
        `Rôle votants : ${mvp.voterRole ? role(mvp.voterRole) : 'Candidats uniquement'}`,
        `Rôle récompense : ${role(mvp.rewardRole)}`,
        'Vote modifiable / retirable, pas de vote pour soi, durée intégrale, résultats provisoires réservés au staff.',
        '', '05 — COMPOSITIONS',
        'Horaires par défaut : validation 19h45 ; vocal 20h45 ; fin prévue 23h00 (variable). Réglages par équipe ci-dessous.',
        'Composition de 1 à 11 joueurs. Derniers paramètres enregistrés par équipe (sans effectif) :');
    for (const compo of data.compositions.lastKnownSettingsByTeam) lines.push(
        `  ${compo.teamId} — ${compo.formation || 'Formation non renseignée'} — ${channel(compo.channelId)} — ${role(compo.roleId)}`);
    if (!data.compositions.lastKnownSettingsByTeam.length) lines.push('  Aucune composition enregistrée.');
    lines.push('', 'SESSION — RÉGLAGES PAR ÉQUIPE', 'Fuseau : Europe/Paris');
    for (const s of data.session.settingsByTeam) lines.push(`${s.teamId} — validation ${s.confirm} — vocal ${s.meeting} — fin ${s.end} — ${channel(s.voiceChannel)} — contrôle auto ${onOff(s.auto)} — ouverture auto ${onOff(s.autoOpen)} (${s.openTime} ; jours ${s.openDays.join(', ')}) — archivage auto ${onOff(s.autoArchive)} — suivi vocal ${onOff(s.voiceTracking)} — tolérance ${s.voiceGrace} min`);
    if (!data.session.settingsByTeam.length) lines.push('Aucun réglage spécifique ; horaires par défaut.');
    lines.push('', 'TEST CENTER — RÉGLAGES PAR ÉQUIPE');
    for(const t of data.trials?.settingsByTeam||[])lines.push(`${t.teamId} — rôle Test ${role(t.testRoleId)} — échéances ${onOff(t.dueAlerts)}`);
    lines.push('', '06 — INVENTAIRE DISCORD (CACHE)',
        `Rôles : ${data.discord.roles.length} | Salons : ${data.discord.channels.length}`,
        'Une référence non présente dans le cache ne prouve pas sa suppression.',
        'Administrateur : inventaire du cache et permissions des rôles / dérogations de rôles.',
        'Staff : rôles configurés et salons accessibles uniquement (hors fils).', '', 'RÔLES');
    for (const r of data.discord.roles) lines.push(`${r.name} (${r.id}) | position ${r.position ?? '—'} | modifiable par le bot : ${r.editableByBot ? 'oui' : 'non'}`);
    lines.push('', 'SALONS');
    for (const c of data.discord.channels) lines.push(`${c.name} (${c.id}) | type ${c.type ?? '—'} | catégorie : ${c.parentId || 'aucune'}`);
    lines.push('', 'RÉFÉRENCES À CONTRÔLER');
    const unresolved = [...data.discord.references.roles.map(r => ({ ...r, kind: 'Rôle' })), ...data.discord.references.channels.map(c => ({ ...c, kind: 'Salon' }))].filter(r => r.status !== 'in_cache');
    for (const ref of unresolved) lines.push(`${ref.kind} ${ref.id} : ${ref.status === 'restricted' ? 'accès restreint' : 'non présent dans le cache'}`);
    if (!unresolved.length) lines.push('Aucune référence non résolue dans le cache.');
    lines.push('', '07 — PÉRIMÈTRE ET LIMITES',
        'Ce fichier est un rapport de configuration, pas une sauvegarde intégrale.',
        'Le JSON joint contient les paramètres, les identifiants, les états techniques et, pour les administrateurs, les permissions détaillées.',
        'Aucun vote individuel, historique de joueurs, contenu de message, secret Railway ou donnée d’un autre serveur n’est exporté.',
        'Les dérogations de permissions nominatives ne sont pas exportées.',
        'La restauration complète reste réservée à l’exploitant via les sauvegardes CONTROL.');
    return lines.join('\n') + '\n';
}

module.exports = { buildExport, formatReport };
