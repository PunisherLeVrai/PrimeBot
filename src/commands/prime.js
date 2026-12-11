// /prime : accueil permanent et assistant d’effectif privé.
const {
  SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder, MessageFlags,
} = require("discord.js");
const { authorized, reject } = require("../core/staffTools");
const { snapshot } = require("../core/rosterService");
const { embed, safe, pages } = require("../core/primeTheme");
const { getPlayer, recordWarning } = require("../core/disciplineStore");
const { log } = require("../core/primeAudit");
const { teams } = require("../core/staffTools");
const { getUserPseudos } = require("../core/pseudoStore");
const { DAYS, systems, getSystem } = require("../core/primeReminder");
const { liveStatus, mentionList, sendLiveReminder } = require("../core/primeLive");

function menu(view, page, playerId, nonce, lastPage) {
  const id = (action) => `prime3:${nonce}:${action}`;
  const nav = new ActionRowBuilder().addComponents(
    ...[["home", "Accueil"], ["players", "Joueurs"], ["posts", "Postes"], ["teams", "Équipes"], ["issues", "Contrôles"]]
      .map(([key, label]) => new ButtonBuilder().setCustomId(id(key)).setLabel(label)
        .setStyle(key === view ? ButtonStyle.Primary : ButtonStyle.Secondary))
  );
  const actions = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(id("previous")).setLabel("◀ Précédent").setStyle(ButtonStyle.Secondary).setDisabled(page === 0),
    new ButtonBuilder().setCustomId(id("next")).setLabel("Suivant ▶").setStyle(ButtonStyle.Secondary).setDisabled(page >= lastPage),
    new ButtonBuilder().setCustomId(id("profile")).setLabel("Fiche joueur").setStyle(ButtonStyle.Success).setDisabled(!playerId),
    new ButtonBuilder().setCustomId(id("discipline")).setLabel("Discipline").setStyle(ButtonStyle.Danger).setDisabled(!playerId),
  );
  const report = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(id("weeklyReport")).setLabel("Publier rapport hebdo").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(id("refresh")).setLabel("Actualiser").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(id("reminder")).setLabel("Rappels").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(id("liveReport")).setLabel("Rapport en direct").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(id("pseudos")).setLabel("Pseudos").setStyle(ButtonStyle.Secondary),
  );
  return [nav, actions, report];
}

function viewPayload(state, nonce) {
  const { roster, view, page, selected } = state;
  const { players, positions, teams, warnings } = roster;
  const rows = pages(players, 10);
  const index = Math.min(page, rows.length - 1);
  state.page = index;
  let card;
  let playerId = selected;
  if (view === "players") {
    card = embed("EFFECTIF  •  Annuaire des joueurs",
      rows[index].map((p, i) => `**${index * 10 + i + 1}.** <@${p.id}>  ·  ${safe(p.posts.join(" / ") || "Sans poste", 65)}${p.warning ? `  ·  A${p.warning}` : ""}`).join("\n") || "Aucun joueur enregistré.")
      .addFields({ name: "Pagination", value: `${index + 1} / ${rows.length}`, inline: true });
  } else if (view === "posts") {
    card = embed("EFFECTIF  •  Répartition par poste",
      Object.entries(positions).sort((a,b) => b[1] - a[1]).map(([post, n]) => `**${safe(post, 40)}**  —  ${n} joueur(s)`).join("\n") || "Aucun poste attribué.");
  } else if (view === "teams") {
    card = embed("EFFECTIF  •  Équipes", teams.map((t) => {
      const count = players.filter((p) => p.teamIds.includes(t.id)).length;
      return `**${safe(t.nom || t.name || t.id, 60)}**  —  ${count} joueur(s)`;
    }).join("\n") || "Aucune équipe configurée.");
  } else if (view === "reports") {
    const history = require("../core/dispoHistory").getGuild(state.guildId);
    const date = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Paris" });
    const lines = Object.entries(history).map(([name, days]) => {
      const d = days[date];
      return `**${safe(name, 65)}** : ${d ? `${d.yes?.length || 0} présents · ${d.no?.length || 0} absents · ${d.missing?.length || 0} sans réponse` : "Pas encore archivé aujourd’hui"}`;
    });
    card = embed("RAPPORTS  •  Centre de suivi", `**Synthèse du ${date}**\n${lines.join("\n") || "Aucune archive disponible."}\n\n**Publier rapport hebdo** : classement complet par poste.\n**Rappels** : relancer uniquement les joueurs sans réponse.`);
  } else if (view === "pseudos") {
    const { getGuildConfig } = require("../core/guildConfig");
    const cfg = getGuildConfig(state.guildId);
    card = embed("PSEUDOS  •  Synchronisation", `**Salon de saisie :** ${cfg?.pseudoScanChannelId ? `<#${cfg.pseudoScanChannelId}>` : "Non configuré"}\n\nLe scan récupère les pseudos enregistrés et actualise les surnoms des joueurs.\n\n**Attention :** cette opération modifie les surnoms Discord. Une confirmation est obligatoire.`);
  } else if (view === "issues") {
    const noPost = players.filter((p) => !p.posts.length);
    const noPseudo = players.filter((p) => !getUserPseudos(state.guildId, p.id)?.pseudo);
    const warningIds = [...new Set(teams.flatMap((t) => t.automations?.avertissement?.roleIds || []))].filter(Boolean);
    const multiple = players.filter((p) => warningIds.filter((id) => p.member.roles.cache.has(id)).length > 1);
    card = embed("EFFECTIF  •  Contrôle de cohérence", `**Sans poste :** ${noPost.length}\n**Sans pseudo enregistré :** ${noPseudo.length}\n**Rôles disciplinaires multiples :** ${multiple.length}`)
      .addFields({ name: "Détails", value: [...noPost.slice(0,8).map(p => `<@${p.id}> · sans poste`), ...multiple.slice(0,8).map(p => `<@${p.id}> · rôles multiples`)].join("\n") || "Aucune anomalie prioritaire.", inline: false });
  } else if (view === "profile" || view === "discipline") {
    const p = players.find((item) => item.id === selected);
    const warning = getPlayer(state.guildId, selected);
    card = embed(view === "profile" ? "JOUEUR  •  Fiche individuelle" : "DISCIPLINE  •  Suivi du joueur",
      p ? `<@${p.id}>\n**Postes :** ${safe(p.posts.join(" / ") || "Non renseignés")}\n**Rôle :** ${safe(p.mainRole)}\n**Avertissement :** ${warning.level ? `A${warning.level}` : "Aucun"}` : "Joueur introuvable dans l'effectif.")
      .addFields({ name: "Derniers événements", value: (warning.events || []).slice(-5).map(e => `${safe(e.at?.slice(0,10))} · A${e.from} → A${e.to}`).join("\n") || "Aucun historique." });
  } else {
    card = embed("DASHBOARD  •  Gestion de l'effectif", "Sélectionnez une rubrique ci-dessous pour accéder aux outils du staff.")
      .addFields(
        { name: "Joueurs", value: String(players.length), inline: true },
        { name: "Équipes", value: String(teams.length), inline: true },
        { name: "Joueurs avertis", value: String(warnings), inline: true },
        { name: "Postes couverts", value: String(Object.keys(positions).filter(p => p !== "SANS POSTE").length), inline: true },
        { name: "Sans poste", value: String(positions["SANS POSTE"] || 0), inline: true }
      );
  }
  const components = menu(view, index, playerId, nonce, rows.length - 1);
  if (players.length) {
    const choices = rows[index].map(p => ({ label: p.name.slice(0,100), value: p.id, description: (p.posts.join(" / ") || "Sans poste").slice(0,100) }));
    components.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
      .setCustomId(`prime3:${nonce}:select`).setPlaceholder("Choisir un joueur de cette page")
      .addOptions(choices)));
  }
  if (view === "home") {
    components.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`prime3:${nonce}:mvp`).setLabel("Compétition & MVP").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`prime3:${nonce}:reports`).setLabel("Archives disponibilités").setStyle(ButtonStyle.Secondary)
    ));
  }
  if (view === "pseudos") {
    components.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`prime3:${nonce}:runPseudos`).setLabel("Synchroniser les pseudos").setStyle(ButtonStyle.Primary)
    ));
  }
  if (view === "discipline" && playerId) {
    components.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`prime3:${nonce}:warn`).setLabel("Ajouter un avertissement").setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`prime3:${nonce}:reset`).setLabel("Réinitialiser").setStyle(ButtonStyle.Secondary)
    ));
  }
  return { embeds: [card], components: require("../core/componentRows").checkedRows(components), allowedMentions: { parse: [] } };
}

module.exports = {
  data: new SlashCommandBuilder().setName("prime").setDescription("Ouvrir le centre de gestion PRIME"),
  async execute(interaction) {
    return require("../core/fluidity").open(interaction);
  },
  async openTools(interaction) {
    if (!authorized(interaction)) return reject(interaction);
    // L’assistant d’effectif est privé, quel que soit le salon de l’accueil.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const roster = await snapshot(interaction.guild);
    const state = { roster, guildId: interaction.guildId, view: "home", page: 0, selected: null };
    const nonce = interaction.id;
    const response = await interaction.editReply(viewPayload(state, nonce));
    const collector = response.createMessageComponentCollector({
      filter: c => c.customId.startsWith(`prime3:${nonce}:`) && !c.customId.includes(":confirm:") && !c.customId.endsWith(":cancel"),
      time: 10 * 60 * 1000
    });
    collector.on("collect", async (button) => {
      if (!authorized(button)) {
        return button.reply({ content: "Cette interface est réservée au staff.", flags: MessageFlags.Ephemeral });
      }
      const action = button.customId.split(":")[2];
      if (button.user.id !== interaction.user.id) return button.reply({ content: "Ouvre ton propre panneau depuis /prime.", flags: MessageFlags.Ephemeral });
      try {
        if (action === "mvp") {
          const rows = require("../core/mvpStore").ranking(button.guildId);
          const polls = Object.values(require("../core/mvpStore").get(button.guildId).polls);
          return button.reply({
            embeds: [embed("COMPÉTITION • MVP", "**/compo** — Enregistrer une composition\n**/mvp** — Lancer un vote\n**/historique_mvp** — Historique\n\n**Classement général**\n" + (rows.slice(0, 15).map(([id, n]) => `<@${id}> · ${n} MVP`).join("\n") || "Aucun MVP"))
              .addFields({ name: "Votes en cours", value: String(polls.filter(p => !p.closed && p.ends > Date.now()).length) })],
            components: [new ActionRowBuilder().addComponents(
              new ButtonBuilder().setCustomId("mvp3:settings:open").setLabel("Configuration MVP").setStyle(ButtonStyle.Secondary),
              new ButtonBuilder().setCustomId("mvp3:launch:default").setLabel("MVP · Dernière compo").setStyle(ButtonStyle.Success)
            )],
            allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral,
          });
        }
        if (action === "liveReport" || action === "reminder") {
          const reportMode = action === "liveReport";
          const choices = systems(interaction.guildId).slice(0,25).map((s,i) => ({
            label: ((i === 0 ? "Par défaut · " : "") + (s.nom || s.id)).slice(0,100), value: String(s.id),
          }));
          if (!choices.length) return button.reply({ content: "Aucune équipe configurée dans /setup.", flags: MessageFlags.Ephemeral });
          const prefix = `primeLive:${button.id}`;
          const panel = await button.reply({
            content: `**PRIME · ${reportMode ? "Rapport en direct" : "Rappel en direct"}**\nChoisis l'équipe à contrôler.`,
            components: [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
              .setCustomId(`${prefix}:system`).setPlaceholder("Choisir une équipe").addOptions(choices))],
            flags: MessageFlags.Ephemeral, fetchReply: true,
          });
          try {
            const selected = await panel.awaitMessageComponent({ filter: i => i.user.id === button.user.id && i.customId === `${prefix}:system`, time: 60000 });
            if (!authorized(selected)) throw new Error("Accès staff retiré.");
            const team = getSystem(interaction.guildId, selected.values[0]);
            if (!team) throw new Error("Équipe introuvable.");
            await selected.update({ content: `**${team.nom || team.id}** · Choisis le jour.`,
              components: [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
                .setCustomId(`${prefix}:day`).setPlaceholder("Jour de la semaine")
                .addOptions(DAYS.map((label, value) => ({ label, value: String(value) }))))] });
            const daySelection = await panel.awaitMessageComponent({ filter: i => i.user.id === button.user.id && i.customId === `${prefix}:day`, time: 60000 });
            if (!authorized(daySelection)) throw new Error("Accès staff retiré.");
            const day = Number(daySelection.values[0]);
            await daySelection.deferUpdate();
            let delivery = 'salon';
            if (!reportMode) {
              await daySelection.editReply({ content: `**${team.nom || team.id} · ${DAYS[day]}**\nChoisis le canal d'envoi.`,
                components: [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
                  .setCustomId(`${prefix}:delivery`).setPlaceholder("Mode d'envoi").addOptions([
                    { label: "Salon de disponibilités", value: "salon" },
                    { label: "Messages privés", value: "mp" },
                    { label: "Salon et messages privés", value: "both" },
                  ]))] });
              const selectedDelivery = await panel.awaitMessageComponent({ filter: i => i.user.id === button.user.id && i.customId === `${prefix}:delivery`, time: 60000 });
              if (!authorized(selectedDelivery)) throw new Error("Accès staff retiré.");
              delivery = selectedDelivery.values[0];
              await selectedDelivery.deferUpdate();
            }
            const render = async () => {
              const result = await liveStatus(interaction.guild, team, day);
              const body = `**${team.nom || team.id} · ${DAYS[day]}**\n**Joueurs :** ${result.total}\n**Présents :** ${result.yes.length}\n**Absents :** ${result.no.length}\n**Sans réponse :** ${result.missing.length}\n**Réponses multiples :** ${result.conflicting.length}\n**Répondants hors effectif :** ${result.outside?.length||0}\n\n**Présents**\n${mentionList(result.yes, 10)}\n\n**Absents**\n${mentionList(result.no, 10)}\n\n**Sans réponse**\n${mentionList(result.missing, 10)}${result.conflicting.length ? `\n\n**À vérifier (✅ et ❌)**\n${mentionList(result.conflicting, 10)}` : ''}\n\n[Message de disponibilités](https://discord.com/channels/${interaction.guildId}/${result.channel.id}/${result.message.id})`;
              return { result, body };
            };
            let { result, body } = await render();
            const controls = () => [new ActionRowBuilder().addComponents(
              new ButtonBuilder().setCustomId(`${prefix}:refresh`).setLabel("Actualiser").setStyle(ButtonStyle.Secondary),
              new ButtonBuilder().setCustomId(`${prefix}:confirm`).setLabel("Envoyer le rappel").setStyle(ButtonStyle.Danger).setDisabled(reportMode || !result.missing.length),
              new ButtonBuilder().setCustomId(`${prefix}:close`).setLabel("Fermer").setStyle(ButtonStyle.Secondary),
            )];
            await daySelection.editReply({ content: `**PRIME · ${reportMode ? "Rapport en direct" : `Rappel en direct (${delivery})`}**\n${body}`, components: controls(), allowedMentions: { parse: [] } });
            for (let attempt = 0; attempt < 12; attempt++) {
              const next = await panel.awaitMessageComponent({ filter: i => i.user.id === button.user.id && i.customId.startsWith(`${prefix}:`), time: 120000 });
              if (!authorized(next)) throw new Error("Accès staff retiré.");
              if (next.customId.endsWith(':close')) { await next.update({ content: 'Panneau fermé.', components: [] }); break; }
              await next.deferUpdate();
              if (next.customId.endsWith(':refresh')) {
                ({ result, body } = await render());
                await next.editReply({ content: `**PRIME · ${reportMode ? "Rapport en direct" : "Rappel en direct"} · Actualisé**\n${body}`, components: controls(), allowedMentions: { parse: [] } });
                continue;
              }
              if (!reportMode && next.customId.endsWith(':confirm')) {
                const fresh = await liveStatus(interaction.guild, team, day);
                const sent = await sendLiveReminder(fresh, delivery);
                log(interaction.guildId, button.user.id, 'reminder.live', team.id, { day, delivery, sent: sent.sent, failed: sent.failed });
                await next.editReply({ content: `**Rappel terminé**\nÉquipe : ${team.nom || team.id}\nJour : ${DAYS[day]}\nEnvois : ${sent.sent}\nÉchecs MP : ${sent.failed}\nSans réponse au dernier contrôle : ${fresh.missing.length}`, components: [] });
                break;
              }
            }
          } catch (error) {
            console.error('[PRIME][LIVE]', error);
            await button.editReply({ content: `Opération interrompue : ${safe(error.message, 300)}`, components: [] }).catch(() => {});
          }
          return;
        }
        if (action === "pseudos") {
          state.view = "pseudos";
          return button.update(viewPayload(state, nonce));
        }
        if (action === "reports") {
          state.view = "reports";
          return button.update(viewPayload(state, nonce));
        }
        if (action === "runPseudos") {
          const { getGuildConfig } = require("../core/guildConfig");
          const cfg = getGuildConfig(interaction.guildId);
          if (!cfg?.pseudoScanChannelId) return button.reply({ content: "Configure d’abord le salon des pseudos dans /setup.", flags: MessageFlags.Ephemeral });
          const prompt = await button.reply({
            content: "**Confirmer la synchronisation des pseudos ?**\nLes surnoms des membres pourront être modifiés.",
            components: [new ActionRowBuilder().addComponents(
              new ButtonBuilder().setCustomId(`primePseudo:${nonce}:confirm`).setLabel("Lancer le scan").setStyle(ButtonStyle.Danger),
              new ButtonBuilder().setCustomId(`primePseudo:${nonce}:cancel`).setLabel("Annuler").setStyle(ButtonStyle.Secondary)
            )], flags: MessageFlags.Ephemeral, fetchReply: true,
          });
          try {
            const decision = await prompt.awaitMessageComponent({ filter: i => i.user.id === button.user.id && i.customId.startsWith(`primePseudo:${nonce}:`), time: 60000 });
            if (decision.customId.endsWith(":cancel")) return decision.update({ content: "Synchronisation annulée.", components: [] });
            if (!authorized(decision)) return decision.update({ content: "Accès staff retiré.", components: [] });
            await decision.update({ content: "Synchronisation en cours…", components: [] });
            const { runPseudoForGuild } = require("../automations/runner");
            const result = await runPseudoForGuild(interaction.guild, cfg, { scanLimit: 300, throttleMs: 850, requirePseudoChannel: true });
            if (!result.ok) throw new Error(`Scan impossible : ${result.reason}`);
            log(interaction.guildId, button.user.id, "pseudo.sync", "guild", { changed: result.okCount, failed: result.fail });
            return decision.editReply({ content: `**Synchronisation terminée**\nMessages scannés : ${result.scannedMessages}\nPseudos trouvés : ${result.pseudosFound}\nSurnoms modifiés : ${result.okCount}\nInchangés : ${result.skipped}\nÉchecs : ${result.fail}`, components: [] });
          } catch (error) {
            console.error("[PRIME][PSEUDOS]", error);
            return button.editReply({ content: `Synchronisation non terminée : ${safe(error.message, 300)}`, components: [] }).catch(() => {});
          }
        }
        if (action === "weeklyReport") {
          const { getGuildConfig } = require("../core/guildConfig");
          const { reportForGuild } = require("../core/weeklyRoster");
          const cfg = getGuildConfig(interaction.guildId);
          const channelId = cfg?.automations?.rapportEffectif?.channelId || cfg?.staffReportsChannelId;
          if (!channelId) return button.reply({ content: "Configure le salon du rapport dans /setup.", flags: MessageFlags.Ephemeral });
          await button.deferReply({ flags: MessageFlags.Ephemeral });
          try {
            const result = await reportForGuild(interaction.guild, channelId);
            return button.editReply(`Rapport publié dans <#${result.channelId}> pour ${result.players} joueurs.`);
          } catch (err) {
            return button.editReply(`Rapport non publié : ${err.message}`);
          }
        }
        if (action === "refresh") {
          await button.deferUpdate();
          state.roster = await snapshot(interaction.guild);
          return button.editReply(viewPayload(state, nonce));
        }
        if (action === "select") {
          state.selected = button.values[0];
          state.view = "profile";
        } else if (["home", "players", "posts", "teams", "issues"].includes(action)) {
          state.view = action;
          state.page = 0;
        } else if (action === "next") {
          state.page += 1;
        } else if (action === "previous") {
          state.page = Math.max(0, state.page - 1);
        } else if (action === "profile" || action === "discipline") {
          state.view = action;
        } else if (action === "warn" || action === "reset") {
          const player = state.roster.players.find(p => p.id === state.selected);
          if (!player) return button.reply({ content: "Joueur introuvable.", flags: MessageFlags.Ephemeral });
          const current = getPlayer(interaction.guildId, player.id).level || 0;
          const next = action === "reset" ? 0 : Math.min(3, current + 1);
          const confirmation = await button.reply({
            content: `Confirmer ${action === "reset" ? "la remise à zéro" : `le passage au niveau A${next}`} pour <@${player.id}> ?`,
            components: [new ActionRowBuilder().addComponents(
              new ButtonBuilder().setCustomId(`prime3:${nonce}:confirm:${action}:${player.id}`).setLabel("Confirmer").setStyle(ButtonStyle.Danger),
              new ButtonBuilder().setCustomId(`prime3:${nonce}:cancel`).setLabel("Annuler").setStyle(ButtonStyle.Secondary),
            )], flags: MessageFlags.Ephemeral, fetchReply: true, allowedMentions: { parse: [] },
          });
          try {
            const decision = await confirmation.awaitMessageComponent({
              filter: i => i.user.id === button.user.id && [ `prime3:${nonce}:confirm:${action}:${player.id}`, `prime3:${nonce}:cancel` ].includes(i.customId),
              time: 30000,
            });
            if (decision.customId.endsWith(":cancel")) return decision.update({ content: "Action annulée.", components: [] });
            if (!authorized(decision)) return decision.update({ content: "Accès staff retiré.", components: [] });
            await decision.deferUpdate();
            const roleIds = [...new Set(teams(interaction.guildId).flatMap(t => t.automations?.avertissement?.roleIds || []))].filter(Boolean);
            const level = getPlayer(interaction.guildId, player.id).level || 0;
            const target = action === "reset" ? 0 : Math.min(3, level + 1);
            const targetRole = teams(interaction.guildId).map(t => t.automations?.avertissement?.roleIds?.[target - 1]).find(Boolean);
            if (target && !targetRole) return decision.editReply({ content: "Rôle cible non configuré. Aucune modification.", components: [] });
            const member = await interaction.guild.members.fetch(player.id);
            const bot = interaction.guild.members.me || await interaction.guild.members.fetchMe();
            const touched = [...new Set([...roleIds, ...(targetRole ? [targetRole] : [])])];
            if (!bot.permissions.has("ManageRoles") || touched.some(id => !require("../core/mvp").safeReward(interaction.guild, interaction.guild.roles.cache.get(id)))) {
              return decision.editReply({ content: "Permissions ou hiérarchie des rôles insuffisantes. Aucune modification.", components: [] });
            }
            const roles = new Set(member.roles.cache.keys());
            for (const id of touched) roles.delete(id);
            if (targetRole) roles.add(targetRole);
            await member.roles.set([...roles], `PRIME : discipline modifiée par ${decision.user.id}`);
            recordWarning(interaction.guildId, player.id, target, { source: "dashboard", actor: decision.user.id });
            log(interaction.guildId, decision.user.id, action === "reset" ? "warning.reset" : "warning.raise", player.id, { from: level, to: target });
            state.roster = await snapshot(interaction.guild);
            await decision.editReply({ content: `Discipline de <@${player.id}> : ${target ? `A${target}` : "aucun avertissement"}.`, components: [], allowedMentions: { parse: [] } });
            return interaction.editReply(viewPayload(state, nonce));
          } catch (error) {
            if (error.code === "InteractionCollectorError") return;
            console.error("[PRIME][DISCIPLINE]", error);
            return button.editReply({ content: "Opération non terminée. Vérifie les permissions et l'historique.", components: [] }).catch(() => {});
          }
        }
        return button.update(viewPayload(state, nonce));
      } catch (error) {
        console.error("[PRIME][DASHBOARD]", error);
        if (!button.replied && !button.deferred) await button.reply({ content: "Impossible d'effectuer cette action.", flags: MessageFlags.Ephemeral }).catch(() => {});
        else await button.followUp({ content: "Impossible d’effectuer cette action.", flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    });
    collector.on("end", () => interaction.editReply({ components: [] }).catch(() => {}));
  },
};
