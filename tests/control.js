// Tests autonomes, données temporaires et interactions Discord simulées.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'prime-control-'));
process.env.PRIME_DATA_DIR = temp;
process.env.PRIME_BACKUP_DIR = path.join(temp, 'backups');
delete process.env.PRIME_MVP_FILE;
const { files } = require('../src/core/dataPaths');
const { readObject } = require('../src/core/jsonStorage');
const config = require('../src/core/guildConfig');
const backup = require('../src/core/backupService');
const audit = require('../src/core/primeAudit');
const access = require('../src/core/controlAccess');
const A = '111111111111111111', B = '222222222222222222', STAFF = '333333333333333333', USER = '444444444444444444';
class Builder {
    setName() { return this; } setDescription() { return this; } setDefaultMemberPermissions() { return this; }
}
class Attachment { constructor(buffer, options) { this.buffer = buffer; this.options = options; } }
const originalLoad = Module._load;
Module._load = function(request, ...args) {
    if (request === 'discord.js') return { SlashCommandBuilder: Builder, AttachmentBuilder: Attachment, PermissionFlagsBits: { ViewChannel: 'view', Administrator: 'admin' }, MessageFlags: { Ephemeral: 64 } };
    return originalLoad.call(this, request, ...args);
};
async function main() {
    config.upsertGuildConfig(A, { staffRoleIds: [STAFF] });
    config.upsertGuildConfig(B, { staffRoleIds: ['555555555555555555'] });
    assert.throws(() => config.upsertGuildConfig(A, { staffRoleIds: [A] }), /everyone/);
    // Export étendu : données de configuration isolées et sans votes individuels.
    const store = require('../src/core/mvpStore');
    const CHANNEL = '666666666666666666', PRIVATE = '777777777777777777';
    const ABSENT = '888888888888888888', POST = '999999999999999999';
    config.upsertGuildConfig(A, {
        postRoleIds: [POST],
        disponibilites: [
            { id: 'suisse', nom: 'Suisse', disposChannelId: CHANNEL, reportChannelId: PRIVATE,
                playerRoleIds: [USER], dispoMessageIds: [ABSENT],
                automations: { checkDispo: { enabled: true, times: ['17:00'] } } },
            { id: 'belgique', nom: 'Belgique', disposChannelId: ABSENT,
                automations: { rappel: { enabled: true, times: ['16:00'] } } },
        ],
    });
    store.change(A, g => {
        g.config = { duration: 45, enabled: true, voteChannel: CHANNEL, resultChannel: PRIVATE, voterRole: USER, rewardRole: POST };
        g.compos.suisse = { formation: '4-2-1-3', roleId: POST, channelId: CHANNEL, ids: ['SECRET_PLAYER_A'], messageId: 'SECRET_MESSAGE_A' };
        g.polls.test = { votes: { SECRET_VOTER: 'SECRET_CANDIDATE' } };
    });
    store.change(B, g => { g.config = { duration: 999 }; g.compos.secret = { formation: 'SECRET_OTHER_GUILD' }; });
    const permissions = { bitfield: 1024n, toArray: () => ['ViewChannel'] };
    const testRole = (id, name) => ({ id, name, permissions, position: 1 });
    const testChannel = (id, name, visible) => ({ id, guildId: A, name, type: 0,
        permissionsFor: () => ({ has: () => visible }),
        permissionOverwrites: { cache: new Map([[STAFF, { id: STAFF, type: 0, allow: permissions, deny: { bitfield: 0n } }],
            [USER, { id: USER, type: 1, allow: permissions }]]) } });
    const testGuild = { id: A, name: 'PRIME TEST',
        roles: { cache: new Map([[STAFF, testRole(STAFF, 'Staff')], [USER, testRole(USER, 'Joueur')], [POST, testRole(POST, 'DC')]]) },
        channels: { cache: new Map([[CHANNEL, testChannel(CHANNEL, 'disponibilites', true)], [PRIVATE, testChannel(PRIVATE, 'SECRET_CHANNEL', false)]]) } };
    let payload;
    const i = { guildId: A, guild: testGuild, user: { id: USER }, inGuild: () => true,
        member: { permissions: { has: () => false }, roles: { cache: new Map([[STAFF, {}]]) } }, reply: async value => { payload = value; } };
    const command = require('../src/commands/export_config');
    await command.execute(i);
    assert.equal(payload.flags, 64);
    assert.equal(payload.files.length, 2);
    const json = payload.files[0].buffer.toString();
    const report = payload.files[1].buffer.toString();
    const exported = JSON.parse(json);
    assert.deepEqual(Object.keys(exported.guilds), [A]);
    assert.equal(exported.mvp.duration, 45);
    assert.equal(exported.guilds[A].disponibilites.length, 2);
    assert.equal(exported.compositions.lastKnownSettingsByTeam[0].formation, '4-2-1-3');
    assert.equal(exported.discord.references.channels.find(c => c.id === PRIVATE).status, 'restricted');
    assert.equal(exported.discord.references.channels.find(c => c.id === ABSENT).status, 'not_in_cache');
    assert.equal(exported.discord.channels.length, 1);
    assert.ok(!('permissions' in exported.discord.roles[0]));
    for (const secret of ['SECRET_PLAYER_A', 'SECRET_MESSAGE_A', 'SECRET_VOTER', 'SECRET_CANDIDATE', 'SECRET_OTHER_GUILD', 'SECRET_CHANNEL', B]) {
        assert.ok(!json.includes(secret) && !report.includes(secret), `Fuite : ${secret}`);
    }
    assert.ok(report.includes('Belgique') && report.includes('17:00') && report.includes('45 min'));
    await command.execute({ ...i, memberPermissions: { has: () => true } });
    const adminExport = JSON.parse(payload.files[0].buffer);
    assert.equal(adminExport.discord.channels.length, 2);
    assert.equal(adminExport.discord.roles[0].permissions, '1024');
    assert.equal(adminExport.discord.channels[0].roleOverwrites.length, 1);
    assert.equal(adminExport.discord.channels[0].memberOverwriteCount, 1);
    assert.equal(adminExport.discord.channels[0].roleOverwrites[0].roleId, STAFF);
    await command.execute({ ...i, member: { ...i.member, roles: { cache: new Map() } } });
    assert.equal(payload.files, undefined);
    await command.execute({ ...i, member: { ...i.member, roles: [STAFF] } });
    assert.equal(payload.files.length, 2);
    await command.execute({ ...i, inGuild: () => false });
    assert.equal(payload.files, undefined);
    // Vérification des accès indirects par rôles et dérogations individuelles.
    const { isStaffChannel } = require('../src/core/staffVisibility');
    const role = id => ({ id, permissions: { has: () => false } });
    const everyone = role(A), staff = role(STAFF), player = role(USER);
    const guild = { id: A, roles: { everyone, cache: new Map([[A, everyone], [STAFF, staff], [USER, player]]) } };
    const visible = new Set([STAFF]);
    const overrides = new Map();
    const channel = { permissionsFor: r => ({ has: () => visible.has(r.id) }), permissionOverwrites: { cache: overrides } };
    assert.equal(isStaffChannel(channel, guild), true);
    visible.add(USER); assert.equal(isStaffChannel(channel, guild), false); visible.delete(USER);
    visible.add(A); assert.equal(isStaffChannel(channel, guild), false); visible.delete(A);
    overrides.set(USER, { id: USER, type: 1, allow: { has: () => true } });
    assert.equal(isStaffChannel(channel, guild), false); overrides.clear();
    assert.equal(isStaffChannel({ ...channel, isThread: () => true }, guild), false);
    // Le journal est filtré par serveur et l'opérateur n'est jamais implicite.
    audit.log(A, USER, 'config.save', A); audit.log(B, USER, 'private.other', B);
    assert.ok(audit.recent(A).every(e => e.guildId === A));
    assert.ok(audit.recent(A).some(e => e.action === 'config.save'));
    delete process.env.PRIME_OPERATOR_IDS; assert.equal(access.isOperator(USER), false);
    process.env.PRIME_OPERATOR_IDS = USER; assert.equal(access.isOperator(USER), true); assert.equal(access.isOperator(A), false);
    // Restaurer un fichier corrompu et une base absente sans supprimer le secours.
    store.change(A, g => { g.config.duration = 30; });
    const original = fs.readFileSync(files['servers.json']);
    const saved = backup.createBackup();
    assert.ok(backup.verifyBackup(saved.name).contents['mvp.json']);
    fs.writeFileSync(files['servers.json'], '{invalide');
    assert.throws(() => config.upsertGuildConfig(A, { playerRoleIds: [USER] }));
    assert.equal(fs.readFileSync(files['servers.json'], 'utf8'), '{invalide');
    fs.rmSync(files['mvp.json']);
    const rescue = backup.restoreBackup(saved.name);
    assert.deepEqual(fs.readFileSync(files['servers.json']), original);
    assert.equal(store.get(A).config.duration, 30);
    assert.equal(fs.readFileSync(path.join(backup.directory, rescue, 'servers.json'), 'utf8'), '{invalide');
    const daily = backup.dailyBackup(); assert.equal(backup.dailyBackup(), daily);
    fs.appendFileSync(path.join(backup.directory, saved.name, 'servers.json'), ' ');
    assert.throws(() => backup.verifyBackup(saved.name), /Intégrité/);
    assert.throws(() => backup.restoreBackup('../escape'), /Nom/);
    console.log('CONTROL : export isolé, accès refusé, rôles et dérogations, journal isolé, opérateur, sauvegarde quotidienne, restauration après corruption, contrôle SHA-256 validés.');
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => { Module._load = originalLoad; fs.rmSync(temp, { recursive: true, force: true }); });
