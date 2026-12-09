// Tests autonomes du stockage et de la navigation. Les builders Discord sont simulés :
// ce fichier ne constitue pas un test de l'API Discord ou de la sérialisation réelle.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prime-fluidity-'));
process.env.PRIME_MVP_FILE = path.join(dir, 'mvp.json');
class Builder {
    constructor() { this.data = {}; this.components = []; }
    addComponents(...values) { this.components.push(...values.flat()); return this; }
    addOptions(...values) { this.data.options = values.flat(); return this; }
    addFields(...values) { this.data.fields = values.flat(); return this; }
    setCustomId(value) { this.data.custom_id = value; return this; }
    setName(value) { this.data.name = value; return this; }
    setLabel(value) { this.data.label = value; return this; }
    setTitle(value) { this.data.title = value; return this; }
    setDescription(value) { this.data.description = value; return this; }
    setDisabled(value) { this.data.disabled = value; return this; }
    setStyle() { return this; } setColor() { return this; } setFooter() { return this; }
    setTimestamp() { return this; } setURL() { return this; } setPlaceholder() { return this; }
    setChannelTypes() { return this; } setMinValues() { return this; } setMaxValues() { return this; }
    setRequired() { return this; } setAutocomplete() { return this; } setMinValue() { return this; } setMaxValue() { return this; }
    addStringOption(fn) { fn(new Builder()); return this; } addAttachmentOption(fn) { fn(new Builder()); return this; }
    addRoleOption(fn) { fn(new Builder()); return this; } addBooleanOption(fn) { fn(new Builder()); return this; }
    addIntegerOption(fn) { fn(new Builder()); return this; }
}
const mockDiscord = {
    ActionRowBuilder: Builder, ButtonBuilder: Builder, StringSelectMenuBuilder: Builder, ChannelSelectMenuBuilder: Builder,
    UserSelectMenuBuilder: Builder, RoleSelectMenuBuilder: Builder, SlashCommandBuilder: Builder, EmbedBuilder: Builder,
    ChannelType: { GuildText: 0 }, ButtonStyle: { Primary: 1, Secondary: 2, Success: 3, Danger: 4, Link: 5 },
    MessageFlags: { Ephemeral: 64 }, PermissionFlagsBits: { Administrator: 'admin', ViewChannel: 'view', SendMessages: 'send' }
};
const originalLoad = Module._load;
Module._load = function(request, ...args) { return request === 'discord.js' ? mockDiscord : originalLoad.call(this, request, ...args); };
const config = require('../src/core/guildConfig');
const guildId = '123';
const teams = Array.from({length: 27}, (_, n) => ({ id: 'team' + n, nom: 'Équipe ' + n, dispoMessageIds: [] }));
config.getGuildConfig = () => ({ staffRoleIds: ['staff'], disponibilites: teams });
const store = require('../src/core/mvpStore');
const mvp = require('../src/core/mvp');
const fluidity = require('../src/core/fluidity');
const member = { roles: { cache: new Map([['staff', {}]]) } };
const nonStaff = { roles: { cache: new Map() } };
const denied = { has: () => false };
let last, follow, events = {}, stopped = false;
const collector = { on: (name, fn) => { events[name] = fn; }, stop: () => { stopped = true; }, get ended() { return stopped; } };
const msg = { createMessageComponentCollector: () => collector };
const interaction = {
    id: '999', guildId, guild: { id: guildId, roles: { everyone: { id: guildId }, cache: new Map([[guildId, { id: guildId }]]) } }, user: { id: 'u' }, member, memberPermissions: denied,
    channel: { permissionsFor: () => denied, permissionOverwrites: { cache: new Map() } }, inGuild: () => true, isButton: () => true,
    reply: async payload => { last = payload; }, fetchReply: async () => msg, editReply: async payload => { last = payload; },
    customId: 'fluid:session'
};
function validateLayout() {
    assert.ok(last.components.length <= 5, 'maximum 5 action rows');
    const ids = new Set();
    for (const row of last.components) {
        assert.ok(row.components.length <= 5);
        for (const component of row.components) {
            if (component.data.options) assert.ok(component.data.options.length <= 25);
            if (component.data.custom_id) { assert.ok(component.data.custom_id.length <= 100); assert.ok(!ids.has(component.data.custom_id)); ids.add(component.data.custom_id); }
        }
    }
}
async function click(action, values = []) {
    await events.collect({ ...interaction, customId: 'fluidSession:999:' + action, values,
        deferUpdate: async () => {}, followUp: async payload => { follow = payload; } });
    validateLayout();
}
(async () => {
    const base = Date.now();
    store.change(guildId, g => {
        g.config.duration = 30; g.config.voteChannel = 'channel';
        g.compos.team0 = { formation: '4213', ids: ['a','b',null,null,null,null,null,null,null,null,null], at: base, channelId: 'channel', messageId: 'message' };
        g.polls.poll = { id: 'poll', team: 'team0', candidates: ['a','b','c'], votes: {}, started: base, ends: base + 60000, message: 'pollmsg' };
    });
    assert.equal(store.vote(guildId, 'poll', 'a', 'b', base), 'new');
    assert.equal(store.vote(guildId, 'poll', 'a', 'c', base), 'changed');
    assert.equal(store.results(store.get(guildId).polls.poll).counts.c, 1);
    assert.equal(store.withdraw(guildId, 'poll', 'a', base), true);
    assert.equal(store.withdraw(guildId, 'poll', 'a', base), false);
    assert.throws(() => store.withdraw(guildId, 'poll', 'a', base + 60000), /terminé/);
    assert.throws(() => store.vote(guildId, 'poll', 'a', 'a', base), /non autorisé/);
    assert.equal(store.ranking(guildId).length, 0);
    assert.equal(store.get('another').polls.poll, undefined);
    assert.equal(Object.keys(mvp.formations).length, 30);
    for (const formation of Object.values(mvp.formations)) assert.equal(new Set(formation.split(' ')).size, 11);
    const compo = require('../src/commands/compo');
    const first = compo.lineupFor('4213', store.get(guildId).compos.team0);
    assert.equal(first[0], 'a'); assert.equal(first[1], 'b');
    compo.assignPlayer(first, 0, 'b'); assert.equal(first[0], 'b'); assert.equal(first[1], 'a');
    compo.assignPlayer(first, 2, 'b'); assert.equal(first[2], 'b'); assert.equal(first[0], null);
    assert.equal(first.filter(Boolean).length, 2);
    const copied = compo.lineupFor('433', store.get(guildId).compos.team0);
    assert.equal(copied[0], 'a'); assert.equal(copied[1], 'b');
    assert.equal(copied.length, 11);
    // Rapport de convocation : les répondants hors compo sont inclus, sans
    // ajouter les autres membres du serveur à la liste des sans-réponse.
    const roster = { ids: ['11', '12', '13', null, '11'], channelId: 'channel', messageId: 'message' };
    const choices = [new Set(['11', '21', '24']), new Set(['22', '24']), new Set(['23'])];
    const report = compo.reportGroups(roster, choices);
    assert.deepEqual(report.groups.map(g => g.map(x => x.id)), [['11','21'], ['22'], ['23'], ['12','13'], ['24']]);
    assert.equal(report.convocations, 3);
    assert.equal(report.respondents, 5);
    assert.equal(report.outside, 4);
    assert.equal(report.groups[0][0].outside, false);
    assert.equal(report.groups[0][1].outside, true);
    assert.match(compo.reportPages(report)[0], /<@24> · Hors compo · ✅ ❌/);
    assert.match(compo.reportPages(report)[0], /Sans réponse \(convoqués uniquement\)/);
    const many = Array.from({ length: 360 }, (_, n) => String(100000000000000000n + BigInt(n)));
    const pages = compo.reportPages(compo.reportGroups(roster, [new Set(many), new Set(), new Set()]));
    assert.ok(pages.length > 1);
    assert.ok(pages.every(page => page.length <= 3800));
    for (const id of many) assert.equal(pages.join('\n').split(`<@${id}>`).length, 2);
    const reactions = ['✅','❌','🎽'].map((name, n) => ({
        emoji: { name }, users: { fetch: async () => new Map([...choices[n]].map(id => [id, { id, bot: false }]).concat([['999', { id: '999', bot: true }]])) }
    }));
    const reportChannel = { permissionsFor: () => ({ has: () => true }), messages: { fetch: async () => ({ reactions: { cache: reactions } }) } };
    const reportInteraction = { ...interaction, guild: { ...interaction.guild, channels: { fetch: async () => reportChannel } }, followUp: async payload => { follow = payload; } };
    await compo.report(reportInteraction, roster);
    assert.match(last.embeds[0].data.description, /<@21> · Hors compo/);
    assert.doesNotMatch(last.embeds[0].data.description, /<@999>/);
    assert.deepEqual(last.allowedMentions, { parse: [] });
    const original = last;
    await compo.report(reportInteraction, roster, { followUp: true });
    assert.equal(last, original);
    assert.equal(follow.flags, 64);
    await assert.rejects(compo.report({ ...reportInteraction, member: nonStaff }, roster), /staff/);
    reactions[0].users.fetch = async () => { throw Error('API indisponible'); };
    await assert.rejects(compo.report(reportInteraction, roster), /API indisponible/);
    assert.equal(last, original);
    console.log('COMPO : répondants hors compo, sans-réponse ciblés, bots exclus, pagination complète, confidentialité et échec API validés.');
    await fluidity.open({ ...interaction, member: nonStaff }); assert.equal(last.flags, 64); assert.match(last.content, /staff/);
    await fluidity.open({ ...interaction, channel: { permissionsFor: () => denied } }); assert.equal(last.flags, 64);
    await fluidity.open(interaction); assert.equal(last.flags, undefined); validateLayout();
    assert.equal(last.components[0].components[0].data.custom_id, 'simp:staff');
    await fluidity.handle(interaction); assert.equal(last.flags, 64); validateLayout();
    await click('teamNext'); assert.equal(last.components[0].components[0].data.options.length, 2);
    await click('teamPrev'); await click('team', ['team0']);
    await click('compositions'); assert.match(last.embeds[0].data.description, /2\/11/);
    await click('copyCompo'); assert.match(last.embeds[0].data.description, /4-2-1-3/);
    assert.equal(last.components[0].components[0].data.options.length + last.components[1].components[0].data.options.length, 30);
    await click('compositions'); await click('mvp'); await click('poll', ['poll']);
    assert.equal(follow.flags, 64); assert.match(follow.embeds[0].data.title, /RAPPORT STAFF/);
    await click('newMvp'); assert.match(last.embeds[0].data.description, /2 candidat/);
    await click('source', ['manuel']); assert.match(last.embeds[0].data.description, /0 candidat/);
    await click('duration', ['45']); assert.match(last.embeds[0].data.description, /45 min/);
    await click('mvp'); await click('ranking'); await click('mvp'); await click('history');
    console.log('FLUIDITY : votes, expiration, isolation, 30 formations, accès staff et parcours de navigation simulés validés.');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => { Module._load = originalLoad; fs.rmSync(dir, {recursive:true, force:true}); });
