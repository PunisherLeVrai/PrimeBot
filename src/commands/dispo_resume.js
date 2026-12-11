const { requireStaffChannel } = require("../core/staffVisibility");
const { embed } = require("../core/primeTheme");
const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require("discord.js");
const { authorized, reject, team, teams } = require("../core/staffTools");
const { getGuildConfig } = require("../core/guildConfig");

module.exports = {
  data: new SlashCommandBuilder().setName("dispo_resume").setDescription("Résumé des disponibilités archivées"),
  async execute(interaction) {
    if (!authorized(interaction)) return reject(interaction);
    try {
      const history=require("../core/dispoHistory").getGuild(interaction.guildId);
      const today=require('../core/automationLedger').local().date;
      const lines=Object.entries(history).map(([name,days])=>{
        const d=days[today];if(!d)return `${name} : Pas encore archivé`;const multiple=new Set([...(d.conflicting||[]),...d.yes.filter(id=>d.no.includes(id))]);return `${name} : Disponibles ${d.yes.filter(id=>!multiple.has(id)).length}, indisponibles ${d.no.filter(id=>!multiple.has(id)).length}, multiples ${multiple.size}, sans réponse ${d.missing.length}`;
      });
      if (!await requireStaffChannel(interaction)) return;
      return interaction.reply({embeds: [embed("DISPONIBILITÉS  |  Synthèse quotidienne", `**Date :** ${today}\n\n${lines.join("\n") || "Aucune donnée archivée."}`)]});
    } catch (error) {
      console.error("[PRIME][DISPO_RESUME]", error);
      const payload = { content: "Erreur pendant l'exécution.", flags: MessageFlags.Ephemeral };
      if (interaction.deferred || interaction.replied) return interaction.editReply(payload);
      return interaction.reply(payload);
    }
  },
};
