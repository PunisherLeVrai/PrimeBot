const { fetchMembers } = require("../core/memberService");
const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { authorized, reject } = require('../core/staffTools');
const m = require('../core/mvp');
const store = require('../core/mvpStore');
module.exports = { data: new SlashCommandBuilder().setName('mvp').setDescription('Lancer une élection MVP')
        .addStringOption(o => o.setName('source').setDescription('Source des candidats').setRequired(true).addChoices(...['compo', 'message', 'role', 'manuel'].map(value => ({ name: value, value }))))
        .addStringOption(o => o.setName('equipe').setDescription('Équipe').setAutocomplete(true))
        .addRoleOption(o => o.setName('role').setDescription('Rôle des candidats'))
        .addStringOption(o => o.setName('message').setDescription('Lien du message de composition'))
        .addStringOption(o => o.setName('joueurs').setDescription('Mentions des candidats'))
        .addIntegerOption(o => o.setName('duree').setDescription('Minutes').setMinValue(1).setMaxValue(1440)),
    async autocomplete(i) {
        await i.respond(require('../core/teamChoices').choices(i.guildId, i.options.getFocused()));
    },
    async execute(i) {
        if (!authorized(i))
            return reject(i);
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        try {
            const team = m.teamId(i.guildId, i.options.getString('equipe'));
            const source = i.options.getString('source');
            let candidates = [];
            if (source === 'compo')
                candidates = store.get(i.guildId).compos[team]?.ids || [];
            if (source === 'manuel')
                candidates = m.ids(i.options.getString('joueurs') || '');
            if (source === 'role') {
                const role = i.options.getRole('role');
                if (!role || role.id === i.guildId)
                    throw Error('Sélectionne un rôle joueur.');
                await fetchMembers(i.guild);
                candidates = [...role.members.keys()];
            }
            if (source === 'message') {
                const match = (i.options.getString('message') || '').match(/^https:\/\/(?:canary\.|ptb\.)?discord\.com\/channels\/(\d+)\/(\d+)\/(\d+)$/);
                if (!match || match[1] !== i.guildId)
                    throw Error('Lien de message du serveur requis.');
                const channel = await i.guild.channels.fetch(match[2]);
                if (!channel.permissionsFor(i.member)?.has('ViewChannel'))
                    throw Error('Salon inaccessible.');
                const msg = await channel.messages.fetch(match[3]);
                candidates = m.ids(msg.content + '\n' + msg.embeds.map(e => [e.description, ...e.fields.map(f => f.value)].join('\n')).join('\n'));
            }
            const url = await m.launch(i, candidates, team, i.options.getInteger('duree') || store.get(i.guildId).config.duration || 30);
            await i.editReply('Vote publié : ' + url);
        }
        catch (e) {
            await i.editReply(e.message);
        }
    } };
