// deploy-commands.js
// Déploie les slash commands (GLOBAL ou GUILD si GUILD_ID est défini)
// CommonJS — discord.js v14

require("dotenv").config();
const { REST, Routes } = require("discord.js");
const fs = require("fs");
const path = require("path");

const TOKEN = process.env.TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID || null; // optionnel

if (!TOKEN || !CLIENT_ID) {
  console.error("TOKEN ou CLIENT_ID manquant");
  process.exit(1);
}

// Important: ton bot charge les commandes depuis src/commands (voir src/index.js)
const cmdDir = path.join(__dirname, "src", "commands");
if (!fs.existsSync(cmdDir)) {
  console.error("Dossier src/commands introuvable");
  process.exit(1);
}

// Les moteurs restent chargés pour les boutons et anciens raccourcis.
const hidden = new Set(['control','health','diagnostic','export_config','export_club']);
const commands = [], failures=[];
const cmdFiles = fs.readdirSync(cmdDir).filter((f) => f.endsWith(".js"));

for (const file of cmdFiles) {
  const modPath = path.join(cmdDir, file);

  let cmd;
  try {
    cmd = require(modPath);
  } catch (e) {
    console.warn(`[DEPLOY] require failed: ${file}`, e?.message || e);
    failures.push(file); continue;
  }

  // On ne force pas "execute" ici: seul data.toJSON() est nécessaire pour déployer
  if (!cmd?.data?.toJSON || typeof cmd.data.toJSON !== "function") {
    console.warn(`[DEPLOY] skipped (missing data.toJSON): ${file}`);
    failures.push(file); continue;
  }

  try {
    const data=cmd.data.toJSON();if(!hidden.has(data.name))commands.push(data);
  } catch (e) {
    console.warn(`[DEPLOY] toJSON failed: ${file}`, e?.message || e); failures.push(file);
  }
}

if(failures.length||!['prime','moi','setup','compo','mvp'].every(n=>commands.some(c=>c.name===n))){console.error('[DEPLOY] Déploiement annulé : commandes non chargées.',failures);process.exit(1);}

(async () => {
  const rest = new REST({ version: "10" }).setToken(TOKEN);

  const route = GUILD_ID
    ? Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID)
    : Routes.applicationCommands(CLIENT_ID);

  const scopeLabel = GUILD_ID ? `GUILD ${GUILD_ID}` : "GLOBAL";

  console.log(`[DEPLOY] Déploiement ${scopeLabel} des commandes...`);
  const res = await rest.put(route, { body: commands });

  // res est un tableau de commandes retournées par l’API
  const count = Array.isArray(res) ? res.length : commands.length;
  console.log(`[DEPLOY] Terminé. (${count} commandes)`);
})().catch((e) => {
  console.error("[DEPLOY_ERROR]", e);
  process.exit(1);
});
