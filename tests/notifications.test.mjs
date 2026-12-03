import test,{beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {DEFAULT_NOTIFICATIONS,NOTIFICATION_OWNER,NOTIFICATION_SETTINGS_KEY,buildReminderPlan,inQuietHours,quietAdjusted,normalizeNotificationSettings,reminderIds,validReminderTarget} from '../dist/core/notifications.js';
import {createNotificationController,nativeReminderRequests,nativeReminderDiff,saveNotificationSettings,readNotificationSettings} from '../dist/services/notifications.js';
import {validatePersonalBackup} from '../dist/services/personalBackup.js';
import {configureAndroidNotifications} from '../scripts/configure-android-notifications.mjs';

const memory=new Map();globalThis.localStorage={getItem:key=>memory.get(key)??null,setItem:(key,value)=>memory.set(key,String(value))};
beforeEach(()=>memory.clear());
const now=Date.parse('2026-11-28T09:00:00Z'),profile={program:'31.05.01',course:1,group:'123'},zone='Europe/Moscow';
const settings={...DEFAULT_NOTIFICATIONS,enabled:true,enabledAt:now-86400000,quiet:false};
const event=(id='e',patch={})=>({id,kind:'schedule',title:'Химия',subject:'Химия',startAt:'2026-11-29T06:00:00Z',endAt:'2026-11-29T07:35:00Z',timeZone:zone,type:'practice',readOnly:true,...patch});
const task=(id='t',patch={})=>({id,...profile,subject:'Химия',text:'Личная запись',due:'2026-11-30T15:00',dueTimeZone:zone,done:false,createdAt:'2026-11-27T09:00:00Z',...patch});
const context=(patch={})=>({profile:{...profile},timeZone:zone,events:[],tasks:[],changes:[],scheduleReady:true,...patch});

test('reminders are opt-in, invalid settings are bounded, unrelated student data is untouched',()=>{
 assert.equal(readNotificationSettings().enabled,false);assert.equal(buildReminderPlan(context({events:[event()]}),DEFAULT_NOTIFICATIONS,now).length,0);
 memory.set('almazov.personalization.v1','student data');memory.set('almazov.profile','profile');
 saveNotificationSettings(normalizeNotificationSettings({...settings,lessonMinutes:999,taskMinutes:-1,quietStart:'25:99',enabled:'yes',taskDetails:'true'}));
 const value=readNotificationSettings();assert.equal(value.enabled,false);assert.equal(value.lessonMinutes,15);assert.equal(value.taskMinutes,1440);assert.equal(value.quietStart,'22:00');assert.equal(value.taskDetails,false);
 assert.equal(memory.get('almazov.personalization.v1'),'student data');assert.equal(memory.get('almazov.profile'),'profile');
});

test('two parts of one class produce one reminder while separate consecutive classes remain separate',()=>{
 const events=[event('part-1',{doubleOf:'double'}),event('part-2',{doubleOf:'double',startAt:'2026-11-29T07:50:00Z',endAt:'2026-11-29T09:25:00Z'}),event('separate',{startAt:'2026-11-29T09:40:00Z',endAt:'2026-11-29T11:15:00Z'}),event('cancelled',{status:'cancelled'}),event('private',{kind:'personal'})];
 const before=JSON.stringify(events),plan=buildReminderPlan(context({events}),settings,now);
 assert.equal(plan.length,2);assert.equal(plan[0].at,Date.parse('2026-11-29T05:45:00Z'));assert.equal(JSON.stringify(events),before);
});

test('completed, undated, overdue and other-group assignments do not produce reminders',()=>{
 const tasks=[task(),task('done',{done:true}),task('status',{status:'done'}),task('other',{group:'124'}),task('none',{due:undefined}),task('past',{due:'2026-11-27'}),task('bad',{due:'2026-02-30'})];
 const plan=buildReminderPlan(context({tasks}),settings,now);assert.equal(plan.length,1);assert.equal(plan[0].kind,'task');assert.equal(plan[0].text,undefined);
 const detailed=buildReminderPlan(context({tasks}),{...settings,taskDetails:true},now);assert.equal(detailed[0].text,'Личная запись');
});

test('assignment time zones and end-of-day deadlines are preserved',()=>{
 const plan=buildReminderPlan(context({tasks:[task('date',{due:'2026-11-30'}),task('tokyo',{due:'2026-11-30T15:00',dueTimeZone:'Asia/Tokyo'})]}),settings,now);
 assert.equal(plan.find(x=>x.target.taskId==='date').targetAt,Date.parse('2026-11-30T20:59:59.999Z'));
 assert.equal(plan.find(x=>x.target.taskId==='tokyo').targetAt,Date.parse('2026-11-30T06:00:00Z'));
});

test('quiet hours move classes and tasks earlier and hold schedule changes until morning',()=>{
 const quiet={...settings,quiet:true},night=Date.parse('2026-11-28T23:00:00Z');
 assert.equal(inQuietHours(night,quiet,zone),true);assert.equal(quietAdjusted(night,quiet,zone),Date.parse('2026-11-28T18:59:00Z'));
 assert.equal(quietAdjusted(night,quiet,zone,'later'),Date.parse('2026-11-29T05:00:00Z'));
 assert.equal(inQuietHours(Date.parse('2026-11-29T05:00:00Z'),quiet,zone),false);
 const daytime={...quiet,quietStart:'12:00',quietEnd:'14:00'};assert.equal(quietAdjusted(Date.parse('2026-11-29T10:00:00Z'),daytime,zone,'later'),Date.parse('2026-11-29T11:00:00Z'));
 assert.equal(inQuietHours(night,{...quiet,quietEnd:'22:00'},zone),false);
});

test('a newly added assignment inside the lead time gets one immediate future reminder',()=>{
 const plan=buildReminderPlan(context({tasks:[task('new',{createdAt:new Date(now).toISOString(),due:new Date(now+30*60000).toISOString()})]}),settings,now);
 assert.equal(plan.length,1);assert.equal(plan[0].at,now+5000);
 assert.equal(buildReminderPlan(context({tasks:[task('invalid-created',{createdAt:new Date(now+3600000).toISOString(),due:new Date(now+30*60000).toISOString()})]}),settings,now).length,0);
});

test('old history and the first snapshot never become a burst of change notifications',()=>{
 const plan=buildReminderPlan(context({changes:[{id:'old',at:new Date(now-7200000).toISOString(),total:50},{id:'new',at:new Date(now).toISOString(),total:3}]}),{...settings,enabledAt:now-3600000},now);
 assert.equal(plan.length,1);assert.equal(plan[0].kind,'change');assert.equal(plan[0].count,3);assert.equal(plan[0].at,now+3000);
 assert.equal(buildReminderPlan(context(),settings,now).length,0);
});

test('the queue is bounded and notification identifiers are stable signed Android integers',()=>{
 const tasks=Array.from({length:150},(_,i)=>task(String(i),{due:new Date(now+(48+i)*3600000).toISOString()}));
 const plan=buildReminderPlan(context({tasks}),settings,now);assert.equal(plan.length,60);assert.ok(plan.every((x,i)=>!i||x.at>=plan[i-1].at));
 const ids=reminderIds(plan),reversed=reminderIds([...plan].reverse());assert.equal(new Set(ids.values()).size,plan.length);
 for(const [key,id] of ids){assert.ok(Number.isInteger(id)&&id>0&&id<2147483647);assert.equal(reversed.get(key),id);}
});

test('notification clicks allow only existing app destinations and real dates',()=>{
 assert.deepEqual(validReminderTarget({page:'schedule',date:'2026-11-29'}),{page:'schedule',date:'2026-11-29'});
 for(const value of [{page:'https://evil.test'},{page:'javascript:alert(1)'},{page:'schedule',date:'2026-02-30'},{page:'homework',taskId:'x'.repeat(201)}])assert.equal(validReminderTarget(value),null);
});

test('native reconciliation cancels stale alarms, updates moved locations and leaves unrelated notifications alone',()=>{
 const plan=buildReminderPlan(context({events:[event()]}),settings,now),requests=nativeReminderRequests(plan,zone);
 assert.equal(nativeReminderDiff(requests,requests).schedule.length,0);assert.equal(nativeReminderDiff(requests,requests).cancel.length,0);
 const changed=nativeReminderRequests([{...plan[0],location:'ЦДТИ,ауд. 4.2.10'}],zone),diff=nativeReminderDiff(changed,requests);assert.equal(diff.cancel.length,1);assert.equal(diff.schedule.length,1);
 const others=[{id:123,extra:{owner:'other-feature'}},{id:950000001,extra:{owner:NOTIFICATION_OWNER}}];assert.equal(nativeReminderDiff([],requests.concat(others)).cancel.length,1);
 assert.match(requests[0].smallIcon,/^ic_stat_/);assert.equal(requests[0].extra.owner,NOTIFICATION_OWNER);assert.equal(requests[0].schedule.allowWhileIdle,true);
});

function nativeHarness(input){
 let source=input,permission='granted';const pending=new Map(),calls={schedule:[],cancel:[],request:0,source:0};
 const api={checkPermissions:async()=>({display:permission}),requestPermissions:async()=>{calls.request++;return {display:permission};},createChannel:async()=>{},getPending:async()=>({notifications:[...pending.values()]}),cancel:async({notifications})=>{calls.cancel.push(notifications);for(const row of notifications)pending.delete(row.id);},schedule:async({notifications})=>{calls.schedule.push(notifications);for(const row of notifications)pending.set(row.id,row);}};
 const controller=createNotificationController({source:()=>{calls.source++;return source;},state:()=>{},open:()=>{},inApp:()=>{}},{native:api,android:true,capability:async()=>({native:true,permission,exact:true})});
 return {controller,calls,pending,setSource:value=>source=value,setPermission:value=>permission=value};
}
test('native updates are idempotent, completed tasks are cancelled and denied permission is never requested automatically',async()=>{
 const at=Date.now();saveNotificationSettings({...settings,enabledAt:at-86400000});
 const lesson=event('future',{startAt:new Date(at+3600000).toISOString(),endAt:new Date(at+7200000).toISOString()});
 const assignment=task('future-task',{createdAt:new Date(at-86400000).toISOString(),due:new Date(at+2*86400000).toISOString()});
 const h=nativeHarness(context({events:[lesson],tasks:[assignment]}));await h.controller.refresh();assert.equal(h.pending.size,2);assert.equal(h.calls.schedule.length,1);
 await h.controller.refresh();assert.equal(h.calls.schedule.length,1);
 h.setSource(context({events:[lesson],tasks:[{...assignment,done:true}]}));await h.controller.refresh();assert.equal(h.pending.size,1);
 h.setPermission('denied');await h.controller.refresh();assert.equal(h.pending.size,0);assert.equal(h.calls.request,0);assert.equal(h.calls.schedule.length,1);
});
test('a source failure retains known class alarms and changing group cancels them',async()=>{
 const at=Date.now();saveNotificationSettings({...settings,enabledAt:at-86400000});
 const input=context({events:[event('future',{startAt:new Date(at+3600000).toISOString(),endAt:new Date(at+7200000).toISOString()})]}),h=nativeHarness(input);
 await h.controller.refresh();assert.equal(h.pending.size,1);
 const unavailable=context({events:[],scheduleReady:false}),before=JSON.stringify(unavailable);h.setSource(unavailable);await h.controller.refresh();assert.equal(h.pending.size,1);assert.equal(JSON.stringify(unavailable),before);
 h.setSource(context({profile:{...profile,group:'124'},events:[],scheduleReady:false}));await h.controller.refresh();assert.equal(h.pending.size,0);
});
test('disabled notifications do not build a schedule or ask for permission',async()=>{
 saveNotificationSettings({...DEFAULT_NOTIFICATIONS});const h=nativeHarness(context());await h.controller.refresh();assert.equal(h.calls.source,0);assert.equal(h.calls.request,0);assert.equal(h.calls.schedule.length,0);
});
test('the manual native test is immediate and does not depend on exact-alarm permission',async()=>{
 const h=nativeHarness(context());await h.controller.test();assert.equal(h.calls.request,0);assert.equal(h.calls.schedule.length,1);assert.equal(h.calls.schedule[0][0].schedule,undefined);assert.equal(h.calls.schedule[0][0].extra.owner,NOTIFICATION_OWNER);
});

test('backups validate notification preferences without storing platform permissions',()=>{
 const prefs=JSON.stringify({...settings}),backup={format:'almazov-personal-backup',version:1,createdAt:new Date().toISOString(),personalization:{tasks:[],materials:[]},local:{[NOTIFICATION_SETTINGS_KEY]:prefs},stores:{files:[],'practice-events':[],tickets:[],'task-files':[]}};
 assert.equal(validatePersonalBackup(backup).local[NOTIFICATION_SETTINGS_KEY],prefs);
 assert.throws(()=>validatePersonalBackup({...backup,local:{[NOTIFICATION_SETTINGS_KEY]:JSON.stringify({...settings,lessonMinutes:999})}}));
 assert.ok(!prefs.includes('permission'));
});

test('Android notification resources are prepared idempotently for all APK build paths',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'almazov-notification-'));
 try{
  const manifest=join(directory,'android/app/src/main/AndroidManifest.xml');await mkdir(join(directory,'android/app/src/main'),{recursive:true});const original='<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:label="Student"/></manifest>';await writeFile(manifest,original);
  await configureAndroidNotifications(directory);await configureAndroidNotifications(directory);assert.equal(await readFile(manifest,'utf8'),original);assert.match(await readFile(join(directory,'android/app/src/main/res/drawable/ic_stat_almazov.xml'),'utf8'),/<vector/);
  for(const workflow of ['.github/workflows/build-apk.yml','.github/workflows/release-android.yml','workflows/android-apk.yml'])assert.ok((await readFile(workflow,'utf8')).includes('node scripts/configure-android-notifications.mjs'));
  const plugin=await readFile('node_modules/@capacitor/local-notifications/android/src/main/AndroidManifest.xml','utf8');for(const permission of ['POST_NOTIFICATIONS','SCHEDULE_EXACT_ALARM','RECEIVE_BOOT_COMPLETED'])assert.ok(plugin.includes(permission));
 }finally{assert.ok(resolve(directory).startsWith(resolve(tmpdir())+sep+'almazov-notification-'));await rm(directory,{recursive:true,force:true});}
});

test('the splash handwriting font is local, versioned and precached for both languages',async()=>{
 const css=await readFile('dist/splash.css','utf8'),styles=await readFile('dist/styles.css','utf8'),html=await readFile('dist/index.html','utf8'),sw=await readFile('dist/sw.js','utf8'),build=JSON.parse(await readFile('dist/version.json','utf8')).buildId;
 assert.match(css,/:is\(#penguin-splash,\.penguin-splash-preview\) h2\{[^}]*font-family:Neucha/);assert.match(css,/font-weight:400/);
 for(const font of ['neucha-cyrillic','neucha-latin']){assert.ok(styles.includes(`./assets/fonts/${font}.woff2?v=${build}`));assert.ok(html.includes(`./assets/fonts/${font}.woff2?v=${build}`));assert.ok(sw.includes(`./assets/fonts/${font}.woff2?v=${build}`));}
});
