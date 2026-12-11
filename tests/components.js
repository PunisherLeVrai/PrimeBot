// Test des vrais builders discord.js, sans connexion ni accès aux données du club.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { checkedRows } = require('../src/core/componentRows');
const team = {id:'team', nom:'Équipe test', playerRoleIds:['role']};
const config = require('../src/core/guildConfig');
config.getGuildConfig = () => ({staffRoleIds:['staff'], disponibilites:[team]});
const session = require('../src/core/sessionCenter');
const store = require('../src/core/mvpStore');
const simple = require('../src/core/simplicity');
const date = '2026-12-09';
let time = '08:00', record = null, composition = null, pending = 0, polls = [];
session.local = () => ({date,time});
session.getSession = () => record;
session.sameDayCompo = () => composition;
session.declarations = () => Array.from({length:pending},()=>({status:'pending'}));
session.config = () => ({confirm:'19:45',meeting:'20:45',end:'23:00',voiceChannel:'voice'});
store.get = () => ({config:{},polls:Object.fromEntries(polls.map((p,n)=>[n,{...p,team:'team',started:1}]))});
const i = { guildId:'guild-test', user:{id:'staff-id'}, inGuild:()=>true,
    member:{roles:{cache:new Map([['role',{}],['staff',{}]])}}, memberPermissions:{has:()=>true} };
function inspect(p) {
    checkedRows(p.components);
    p.embeds.forEach(e=>e.toJSON());
    const rows=p.components.map(row=>row.toJSON());
    const ids=rows.flatMap(row=>row.components.map(c=>c.custom_id).filter(Boolean));
    assert.equal(new Set(ids).size,ids.length);
    return ids;
}
function stage(expected, values) {
    ({ time, record, composition, pending, polls }={time:'18:00',record:{openedAt:1,voice:null},composition:null,pending:0,polls:[],...values});
    const p=simple.staffHome(i,team);
    const ids=inspect(p);
    assert.equal(ids[0].split(':')[2],expected);
    inspect(simple.staffDetails(i,team));
    return ids;
}
stage('open',{record:null});
stage('availability',{time:'10:00'});
stage('quickCompo',{});
const c={ids:['p1','p2'],messageId:'123',at:10};
stage('convocations',{composition:c});
stage('voice',{time:'21:00',composition:c});
stage('report',{time:'21:00',composition:c,record:{openedAt:1,voice:{messageId:'123',compoAt:10,present:['p1']}}});
stage('quickMvp',{time:'23:00',composition:c});
stage('mvp',{time:'23:00',composition:c,polls:[{closed:true,published:false}]});
const ids=stage('declarations',{time:'23:00',composition:c,polls:[{closed:true,published:true}],pending:1});
assert.equal(ids.filter(id=>id.includes(':declarations:')).length,1);
stage('close',{time:'23:00',composition:c,polls:[{closed:true,published:true}]});
stage('report',{record:{closedAt:1}});
const details=inspect(simple.staffDetails(i,team));
assert.ok(details.some(id=>id.includes(':details:')));
assert.ok(details.some(id=>id.includes(':home:')));
inspect(simple.playerLanding()); inspect(simple.playerHome(i,team)); inspect(simple.teamPicker(i,'s',0)); inspect(simple.clubPayload(i,team));
inspect(require('../src/core/fluidity').homePayload());
const dashboard=require('../src/core/dashboardUI');
for(const kind of ['session','player','staff','recruitment','automation','admin'])inspect(dashboard.shared(i.guildId,kind,team.id));
inspect(dashboard.installPanel(i));for(let page=0;page<3;page++)inspect(dashboard.automationPanel(i,team,page));inspect(dashboard.configPanel(i,team));inspect(dashboard.taskPanel(i,team,'warning'));
const trials=require('../src/core/clubControlUI'), exporter=require('../src/commands/export_club');
inspect(trials.effectif());
const originalGet=store.get;
const fixtures=Object.fromEntries(Array.from({length:11},(_,n)=>['trial'+n,{id:'trial'+n,team:'team',userId:String(100000000000000000n+BigInt(n)),ownerId:'staff-id',status:'active',startDate:'2026-12-01',endDate:'2026-12-15',createdAt:n,position:'DC',platform:'PS5',evaluations:[],history:[]}]));
store.get=()=>({config:{},polls:{},compos:{},trial36:fixtures});
inspect(trials.settingsPanel(i,team));inspect(trials.home(i,team));inspect(trials.home(i,team,'active',1));inspect(trials.home(i,team,'due',0));inspect(trials.dossier(i,team,fixtures.trial0));inspect(exporter.panel(i));inspect(exporter.teamSelect(i,'full','all'));store.get=originalGet;
const button = id => new ButtonBuilder().setCustomId(id).setLabel('Test').setStyle(ButtonStyle.Primary);
const row = (...buttons) => new ActionRowBuilder().addComponents(...buttons);
assert.throws(()=>checkedRows([row(button('same')),row(button('same').setDisabled(true))]),/dupliqué/);
assert.throws(()=>checkedRows([row(button('same'),button('same'))]),/dupliqué/);
assert.doesNotThrow(()=>checkedRows([row(button('other'),new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Lien').setURL('https://discord.com'))]));
const names = new Set();
for (const file of fs.readdirSync(require('node:path').join(__dirname,'../src/commands')).filter(x=>x.endsWith('.js'))) {
    const cmd=require('../src/commands/'+file);
    assert.equal(typeof cmd.execute,'function',file);
    const data=cmd.data.toJSON();
    assert.ok(!names.has(data.name),'commande dupliquée : '+data.name);
    names.add(data.name);
}
console.log('COMPONENTS : 11 étapes de session, 22 panneaux associés, navigation, garde anti-doublons et '+names.size+' commandes sérialisées avec discord.js réel.');
