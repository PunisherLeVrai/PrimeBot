// Vérifier les autorisations effectives, y compris les dérogations de rôles et membres.
// Politique conservatrice : un accès individuel non vérifiable bloque le partage.
const { MessageFlags, PermissionFlagsBits } = require('discord.js');
const { getGuildConfig } = require('./guildConfig');
function isStaffChannel(channel, guild, config = getGuildConfig(guild?.id)) {
  const everyone = guild?.roles?.everyone;
  if (!channel || !everyone || channel.isThread?.() || !channel.permissionOverwrites?.cache || !guild.roles.cache) return false;
  const staff = new Set((config?.staffRoleIds || []).map(String).filter(id => id !== guild.id));
  const base = channel.permissionsFor(everyone);
  if (!base || base.has(PermissionFlagsBits.ViewChannel)) return false;
  for (const role of guild.roles.cache.values()) {
    if (role.id === guild.id || staff.has(role.id) || role.permissions?.has(PermissionFlagsBits.Administrator)) continue;
    if (role.managed && role.tags?.botId === guild.client?.user?.id) continue;
    const permissions = channel.permissionsFor(role);
    if (!permissions || permissions.has(PermissionFlagsBits.ViewChannel)) return false;
  }
  for (const overwrite of channel.permissionOverwrites.cache.values()) {
    if (overwrite.type !== 1 || !overwrite.allow.has(PermissionFlagsBits.ViewChannel)) continue;
    if (overwrite.id === guild.ownerId || overwrite.id === guild.client?.user?.id) continue;
    // Même si le membre possède actuellement un rôle staff, il pourrait le perdre.
    return false;
  }
  return true;
}
async function requireStaffChannel(interaction) {
  if (isStaffChannel(interaction.channel, interaction.guild)) return true;
  await interaction.reply({ content: 'Salon non vérifié comme strictement réservé au staff. Utilise un salon staff sans accès individuel ou rôle joueur.', flags: MessageFlags.Ephemeral });
  return false;
}
module.exports = { requireStaffChannel, isStaffChannel };
