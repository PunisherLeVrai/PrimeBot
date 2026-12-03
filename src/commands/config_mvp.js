// Configuration du module MVP — administrateur uniquement.
const { SlashCommandBuilder, MessageFlags, ChannelType, PermissionFlagsBits } = require("discord.js");
const store = require("../core/mvpStore");
const { safeReward } = require("../core/mvp");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("config_mvp")
    .setDescription("Configurer le module MVP")
    .addBooleanOption(o => o.setName("actif").setDescription("Activer le module"))
    .addChannelOption(o => o.setName("votes").setDescription("Salon des votes").addChannelTypes(ChannelType.GuildText))
    .addChannelOption(o => o.setName("resultats").setDescription("Salon des résultats").addChannelTypes(ChannelType.GuildText))
    .addRoleOption(o => o.setName("votants").setDescription("Rôle autorisé à voter"))
    .addRoleOption(o => o.setName("recompense").setDescription("Rôle MVP non privilégié"))
    .addIntegerOption(o => o.setName("duree").setDescription("Durée en minutes").setMinValue(1).setMaxValue(1440)),

  async execute(interaction) {
    if (!interaction.inGuild() || !interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) {
      return interaction.reply({ content: "Administrateur requis.", flags: MessageFlags.Ephemeral });
    }

    const reward = interaction.options.getRole("recompense");
    if (reward && !safeReward(interaction.guild, reward)) {
      return interaction.reply({ content: "Rôle MVP non autorisé.", flags: MessageFlags.Ephemeral });
    }

    const values = {
      enabled: interaction.options.getBoolean("actif"),
      voteChannel: interaction.options.getChannel("votes")?.id,
      resultChannel: interaction.options.getChannel("resultats")?.id,
      voterRole: interaction.options.getRole("votants")?.id,
      rewardRole: reward?.id,
      duration: interaction.options.getInteger("duree"),
    };
    const config = store.change(interaction.guildId, guild => {
      for (const [key, value] of Object.entries(values)) {
        if (value != null) guild.config[key] = value;
      }
      return guild.config;
    });

    require("../core/primeAudit").log(interaction.guildId, interaction.user.id, "config.mvp", interaction.guildId);
    await interaction.reply({
      content: `Configuration MVP : ${config.enabled === false ? "désactivé" : "actif"} · ${config.duration || 30} min`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
