// Export complet de la configuration du serveur courant — CommonJS / discord.js v14.
const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    AttachmentBuilder,
    MessageFlags,
} = require('discord.js');
const { getGuildConfig } = require('../core/guildConfig');
const { buildExport, formatReport } = require('../core/configExport');
const { log } = require('../core/primeAudit');

function isStaff(interaction) {
    if (!interaction.inGuild()) return false;
    if (interaction.memberPermissions?.has?.(PermissionFlagsBits.Administrator) ||
        interaction.member?.permissions?.has?.(PermissionFlagsBits.Administrator)) return true;
    const config = getGuildConfig(interaction.guildId);
    const roles = interaction.member?.roles;
    return (config?.staffRoleIds || []).some(id => String(id) !== String(interaction.guildId) &&
        (roles?.cache?.has?.(String(id)) || (Array.isArray(roles) && roles.includes(String(id)))));
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('export_config')
        .setDescription('Exporter la configuration de ce serveur uniquement.')
        .setDefaultMemberPermissions(0n),

    async execute(interaction) {
        try {
            if (!interaction.inGuild()) {
                return interaction.reply({ content: '⛔ Commande disponible uniquement sur un serveur.', flags: MessageFlags.Ephemeral });
            }
            if (!isStaff(interaction)) {
                return interaction.reply({ content: '⛔ Accès réservé au STAFF.', flags: MessageFlags.Ephemeral });
            }
            // Pas de requête de membres, de messages ou de réactions : lecture locale uniquement.
            const data = buildExport(interaction);
            const cfg = data.guilds[data.export.guildId] || {};
            const stamp = data.export.createdAt.replace(/[:.]/g, '-');
            const prefix = `prime_${data.export.guildId}_${stamp}`;
            const json = Buffer.from(JSON.stringify(data, null, 2), 'utf8');
            const report = Buffer.from(formatReport(data), 'utf8');
            // Rester sous la limite conservative de 8 Mio par réponse, sans export tronqué.
            if (json.length + report.length > 8 * 1024 * 1024) {
                return interaction.reply({ content: '⚠️ Export trop volumineux pour Discord. Demande à l’exploitant un export local sécurisé.', flags: MessageFlags.Ephemeral });
            }
            const files = [
                new AttachmentBuilder(json, { name: `${prefix}.json` }),
                new AttachmentBuilder(report, { name: `${prefix}_rapport.txt` }),
            ];
            const response = await interaction.reply({
                content: [
                    '✅ **PRIMEBOT — Export complet de configuration**',
                    'Deux fichiers : configuration JSON + rapport détaillé en français.',
                    `Serveur courant uniquement · ${cfg.disponibilites?.length || 0} équipe(s) configurée(s)`,
                    `Automations : **${cfg.automations?.enabled ? 'ON' : 'OFF'}** · MVP : **${data.mvp.enabled ? 'ON' : 'OFF'}** (${data.mvp.duration} min)`,
                    `Inventaire Discord (cache) : ${data.discord.roles.length} rôle(s), ${data.discord.channels.length} salon(s)`,
                    data.export.configured ? 'Aucune donnée d’un autre serveur ni vote individuel.' : '⚠️ Aucun réglage principal enregistré pour ce serveur.',
                    '🔒 Export privé de configuration, distinct des sauvegardes CONTROL.',
                ].join('\n'),
                files,
                flags: MessageFlags.Ephemeral,
                allowedMentions: { parse: [] },
            });
            log(interaction.guildId, interaction.user.id, 'config.export', interaction.guildId, { schemaVersion: 2 });
            return response;
        } catch (error) {
            console.error('[PRIME][EXPORT_CONFIG]', error);
            const payload = { content: '⚠️ Export impossible. Vérifie les fichiers de configuration et les logs du bot. Aucune donnée n’a été modifiée.', allowedMentions: { parse: [] } };
            try {
                if (interaction.deferred) return await interaction.editReply(payload);
                if (interaction.replied) return await interaction.followUp({ ...payload, flags: MessageFlags.Ephemeral });
                return await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
            } catch (replyError) {
                console.error('[PRIME][EXPORT_CONFIG][REPLY]', replyError);
            }
        }
    },
};
