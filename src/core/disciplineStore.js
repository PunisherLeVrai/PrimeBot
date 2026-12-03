// Historique disciplinaire commun au serveur ; traitement distinct par équipe.
const fs = require("fs");
const path = require("path");
const FILE = require("./dataPaths").files["discipline.json"];
const { readObject, hasGuilds, atomicWrite } = require("./jsonStorage");

function read() {
  return readObject(FILE, { guilds: {} }, hasGuilds);
}

function write(data) {
  atomicWrite(FILE, JSON.stringify(data, null, 2));
}

function ensureGuild(data, guildId) {
  data.guilds ||= {};
  const guild = data.guilds[String(guildId)] ||= { players: {} };
  guild.players ||= {};
  guild.processedTeams ||= {};
  return guild;
}

function getProcessedDate(guildId, availabilityId = "principal") {
  const guild = read().guilds?.[String(guildId)];
  return guild?.processedTeams?.[String(availabilityId)] || null;
}

function setProcessedDate(guildId, date, availabilityId = "principal") {
  const data = read();
  ensureGuild(data, guildId).processedTeams[String(availabilityId)] = date;
  write(data);
}

function getPlayer(guildId, userId) {
  return read().guilds?.[String(guildId)]?.players?.[String(userId)] ||
    { level: 0, updatedAt: null, events: [] };
}

function listPlayers(guildId) {
  return read().guilds?.[String(guildId)]?.players || {};
}

function wasPlayerProcessed(guildId, userId, date) {
  return getPlayer(guildId, userId).lastProcessedDate === date;
}

function markPlayerProcessed(guildId, userId, date, availabilityId) {
  const data = read();
  const guild = ensureGuild(data, guildId);
  const player = guild.players[String(userId)] ||= { level: 0, events: [] };
  player.lastProcessedDate = date;
  player.lastProcessedAvailabilityId = availabilityId;
  write(data);
}

function recordWarning(guildId, userId, level, meta = {}) {
  const data = read();
  const guild = ensureGuild(data, guildId);
  const player = guild.players[String(userId)] ||= { level: 0, events: [] };
  const previous = player.level || 0;
  player.level = Math.max(0, Math.min(3, Number(level) || 0));
  player.updatedAt = new Date().toISOString();
  player.events ||= [];
  player.events.push({ at: player.updatedAt, from: previous, to: player.level, ...meta });
  write(data);
  return player;
}

module.exports = {
  getProcessedDate, setProcessedDate, getPlayer, listPlayers,
  wasPlayerProcessed, markPlayerProcessed, recordWarning,
};
