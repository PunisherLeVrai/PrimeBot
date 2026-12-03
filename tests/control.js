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
    // Le véritable handler d'export n'envoie que le serveur courant.
    let payload;
    const i = { guildId: A, user: { id: USER }, inGuild: () => true,
        member: { permissions: { has: () => false }, roles: { cache: new Map([[STAFF, {}]]) } }, reply: async value => { payload = value; } };
    await require('../src/commands/export_config').execute(i);
    assert.equal(payload.flags, 64);
    assert.deepEqual(Object.keys(JSON.parse(payload.files[0].buffer).guilds), [A]);
    await require('../src/commands/export_config').execute({ ...i, member: { ...i.member, roles: { cache: new Map() } } });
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
    const store = require('../src/core/mvpStore');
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
