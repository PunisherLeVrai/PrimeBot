// Commande joueur : le panneau public est facultatif et ne contient aucune donnée personnelle.
const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const simplicity = require('../core/simplicity');
module.exports = {
    data:new SlashCommandBuilder().setName('moi').setDescription('Ton espace joueur privé PRIMEBOT')
        .addBooleanOption(o=>o.setName('publier').setDescription('Administrateur : publier le panneau permanent')),
    async execute(i) {
        if(!i.inGuild())return i.reply({content:'Commande réservée aux serveurs.',flags:MessageFlags.Ephemeral});
        if(!i.options.getBoolean('publier'))return simplicity.open(i,'p');
        if(!i.memberPermissions?.has(PermissionFlagsBits.Administrator))
            return i.reply({content:'Publication réservée aux administrateurs.',flags:MessageFlags.Ephemeral});
        return i.reply(simplicity.playerLanding());
    }
};
