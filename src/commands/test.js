const {SlashCommandBuilder}=require('discord.js');
module.exports={data:new SlashCommandBuilder().setName('test').setDescription('Suivre les joueurs en période de test'),execute:i=>require('../core/clubControlUI').open(i)};
