// Archives journalières des disponibilités par serveur et par équipe.
const fs = require("fs");
const path = require("path");
const FILE = require("./dataPaths").files["dispoHistory.json"];
const { readObject, hasGuilds, atomicWrite } = require("./jsonStorage");
function read() {
  return readObject(FILE, { guilds: {} }, hasGuilds);
}
function archive(guildId, availabilityId, day, snapshot) {
  const data = read();
  const guild = data.guilds[guildId] ||= {};
  const team = guild[availabilityId] ||= {};
  team[day] = { ...snapshot, archivedAt: new Date().toISOString() };
  atomicWrite(FILE, JSON.stringify(data, null, 2));
  return team[day];
}
function getGuild(guildId) { return read().guilds[guildId] || {}; }
module.exports = { archive, getGuild };
