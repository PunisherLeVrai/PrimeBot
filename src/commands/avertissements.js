const { brandedEmbed } = require("../core/primeTheme");
const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require("discord.js");
const { authorized, reject, team, teams } = require("../core/staffTools");
const { getGuildConfig } = require("../core/guildConfig");

module.exports = {
  data: new SlashCommandBuilder().setName("avertissements").setDescription("Gérer les avertissements des joueurs")
    .addStringOption(o => o.setName("action").setDescription("Action").setRequired(true)
      .addChoices({name:"Voir tous",value:"tous"},{name:"Consulter",value:"voir"},
        {name:"Retirer un niveau",value:"retirer"},{name:"Remettre à zéro",value:"reset"}))
    .addUserOption(o => o.setName("joueur").setDescription("Joueur concerné")),
  async execute(interaction) {
    if (!authorized(interaction)) return reject(interaction);
    try {
      const store = require("../core/disciplineStore");
      const action = interaction.options.getString("action");
      const user = interaction.options.getUser("joueur");
      if (action === "tous") {
        const players = Object.entries(store.listPlayers(interaction.guildId))
          .filter(([,p]) => p.level > 0);
        return interaction.reply({ embeds: [brandedEmbed().setTitle("Avertissements — serveur")
          .setDescription(players.length ? players.slice(0,50).map(([id,p]) =>
            `<@${id}> | A${p.level} | ${p.updatedAt?.slice(0,10) || "—"}`).join("\n") : "Aucun avertissement enregistré.")],
          flags: MessageFlags.Ephemeral });
      }
      if (!user) return interaction.reply({ content: "Sélectionne un joueur.", flags: MessageFlags.Ephemeral });
      const p = store.getPlayer(interaction.guildId, user.id);
      if (action === "voir") return interaction.reply({ content:
        `${user} | ${p.level ? `A${p.level}` : "Aucun"} | ${p.updatedAt || "—"}\n` +
        p.events.slice(-8).map(e => `${e.at.slice(0,10)} : A${e.from} → A${e.to} (${e.source || "staff"})`).join("\n"),
        flags: MessageFlags.Ephemeral });
      const member = await interaction.guild.members.fetch(user.id);
      const ids = [...new Set(teams(interaction.guildId).flatMap(t =>
        t.automations?.avertissement?.roleIds || []))].filter(Boolean);
      const currentLevel = Math.max(
        p.level || 0,
        ...ids.map((id, index) => member.roles.cache.has(id) ? (index % 3) + 1 : 0)
      );
      const target = action === "reset" ? 0 : Math.max(0, currentLevel - 1);

      const role = teams(interaction.guildId)
        .map(t => t.automations?.avertissement?.roleIds?.[target - 1])
        .find(Boolean);
      if (target && !role) throw new Error("Rôle avertissement cible non configuré");
      if (ids.some(id => !require("../core/mvp").safeReward(interaction.guild, interaction.guild.roles.cache.get(id)))) throw new Error("Rôle avertissement non sécurisé.");
      const roles = new Set(member.roles.cache.keys());
      for (const id of ids) roles.delete(id);
      if (target && role) roles.add(role);
      await member.roles.set([...roles], `PRIME : discipline modifiée par ${interaction.user.id}`);
      store.recordWarning(interaction.guildId, user.id, target, {source:"staff", actor:interaction.user.id});
      require("../core/primeAudit").log(interaction.guildId, interaction.user.id, action === "reset" ? "warning.reset" : "warning.lower", user.id, { from: currentLevel, to: target });
      return interaction.reply({ content: `${user} : niveau A${target} enregistré.`, flags: MessageFlags.Ephemeral });
    } catch (error) {
      console.error("[PRIME][AVERTISSEMENTS]", error);
      const payload = { content: "Erreur pendant l'exécution.", flags: MessageFlags.Ephemeral };
      if (interaction.deferred || interaction.replied) return interaction.editReply(payload);
      return interaction.reply(payload);
    }
  },
};
