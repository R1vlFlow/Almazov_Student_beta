import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compareSchedules} from '../dist/services/scheduleHistory.js';
import {validatePersonalBackup,restorePersonalBackup,createPersonalBackup,createPersonalBackupFile,readPersonalBackup,mergeBackupRecords,validBackupFileEncoding,decodeBackupFile} from '../dist/services/personalBackup.js';
import {matchCourseAddresses} from '../dist/core/courseAddresses.js';

test('installed APK refreshes public schedules and KUG, with safe offline fallback',async()=>{
 const {fetchPublishedData}=await import('../dist/services/publishedData.js');
 const {loadSchedule,clearScheduleMemory}=await import('../dist/services/scheduleService.js');
 const {saveCache,readCache}=await import('../dist/services/cache.js');
 const originals=Object.fromEntries(['window','document','fetch','localStorage'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const values=new Map([['almazov.profile','personal profile'],['almazov.tasks','personal task']]);
 const localStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
 const calls=[];let native=true,failRemote=false,invalidRemote=false;
 const fresh={events:[{subject:'Fresh official subject'}],generatedAt:new Date().toISOString()};
 const bundled={events:[{subject:'Old bundled subject'}],generatedAt:new Date(Date.now()-86400000).toISOString()};
 try{
  Object.defineProperty(globalThis,'window',{configurable:true,value:{Capacitor:{isNativePlatform:()=>native}}});
  Object.defineProperty(globalThis,'document',{configurable:true,value:{baseURI:'https://localhost/',documentElement:{dataset:{buildId:'test-build'}}}});
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:localStorage});
  Object.defineProperty(globalThis,'fetch',{configurable:true,value:async(url,options)=>{
   calls.push({url:String(url),options});const remote=String(url).startsWith('https://r1vlflow.github.io/');
   if(remote&&failRemote)throw new TypeError('offline');
   const payload=remote?(invalidRemote?{unexpected:true}:fresh):bundled;
   return Response.json(payload);
  }});
  const valid=value=>Boolean(value&&Array.isArray(value.events));
  const current=await fetchPublishedData('./data/schedules/31.05.01/6.json?v=test-build&group=623&note=private',valid);
  assert.deepEqual(current,{payload:fresh,offline:false});assert.equal(calls.length,1);
  assert.equal(calls[0].url,'https://r1vlflow.github.io/Almazov_Student_beta/data/schedules/31.05.01/6.json?v=test-build');
  assert.equal(calls[0].options.credentials,'omit');assert.equal(calls[0].options.referrerPolicy,'no-referrer');assert.equal(calls[0].options.cache,'no-store');
  invalidRemote=true;
  assert.deepEqual(await fetchPublishedData('./data/schedules/31.05.01/6.json',valid),{payload:bundled,offline:true});
  invalidRemote=false;failRemote=true;
  await saveCache('last-good:31.05.01:6',{status:'live',...fresh});clearScheduleMemory();
  const offline=await loadSchedule('31.05.01',6);
  assert.equal(offline.events[0].subject,'Fresh official subject');assert.equal(offline.status,'cache');assert.ok(offline.issues.includes('SCHEDULE_OFFLINE_CACHE'));
  assert.equal((await readCache('last-good:31.05.01:6')).payload.events[0].subject,'Fresh official subject');
  calls.length=0;native=false;
  assert.deepEqual(await fetchPublishedData('./data/schedules/31.05.01/6.json',valid),{payload:bundled,offline:false});
  assert.equal(calls.length,1);assert.equal(calls[0].url,'https://localhost/data/schedules/31.05.01/6.json');
  native=true;failRemote=false;calls.length=0;
  await fetchPublishedData('./data/kug.json',valid);assert.equal(calls[0].url,'https://r1vlflow.github.io/Almazov_Student_beta/data/kug.json');
  assert.equal(values.get('almazov.profile'),'personal profile');assert.equal(values.get('almazov.tasks'),'personal task');
 }finally{
  clearScheduleMemory();for(const [key,descriptor] of Object.entries(originals)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
 }
});
test('startup opens the shell while schedule requests wait and offers retry if scripts stall',async()=>{
 const {runInNewContext}=await import('node:vm');
 const source=await readFile(new URL('../public/boot.js',import.meta.url),'utf8');
 const startup=source.slice(source.indexOf('function initStartupNotice()'),source.lastIndexOf("if(document.readyState==='loading')"));
 function launch(){
  const handlers={},timers=[],children=[];let removed=false,reloads=0;
  const app={inert:false};const status={},note={parentElement:{append:node=>children.push(node)}};
  const splash={classList:{add(){}},remove(){removed=true;},append:node=>children.push(node)};
  const notice={hidden:true};
  const nodes={appSplash:splash,splashStatus:status,splashNote:note,releaseNotice:notice};
  runInNewContext(startup+';initStartupNotice();',{
   document:{getElementById:id=>nodes[id],querySelector:()=>app,createElement:()=>({addEventListener(name,fn){this[name]=fn;}})},
   window:{addEventListener:(name,fn)=>{(handlers[name]??=[]).push(fn);},location:{reload(){reloads++;}}},
   performance:{now:()=>0},localStorage:{getItem:()=>null},sessionStorage:{getItem:()=>null},BUILD_ID:'test',
   setInterval:()=>1,clearInterval(){},
   setTimeout:(fn,delay)=>{const row={fn,delay,cancelled:false};timers.push(row);return row;},
   clearTimeout:row=>{row.cancelled=true;}
  });
  return {handlers,timers,children,app,status,notice,get removed(){return removed;},get reloads(){return reloads;}};
 }
 const shell=launch();assert.equal(shell.app.inert,true);
 for(const handle of shell.handlers['app:shell-ready'])handle({detail:{existingProfile:false}});
 assert.equal(shell.notice.hidden,true);
 const existing=launch();
 for(const handle of existing.handlers['app:shell-ready'])handle({detail:{existingProfile:true}});
 assert.equal(existing.notice.hidden,false);
 assert.equal(shell.timers.find(t=>t.delay===8000).cancelled,true);
 for(let i=0;i<shell.timers.length;i++){const t=shell.timers[i];if(!t.cancelled)t.fn();}
 assert.equal(shell.app.inert,false);assert.equal(shell.removed,true);
 const stalled=launch();stalled.timers.find(t=>t.delay===8000).fn();
 assert.match(stalled.status.textContent,/задерживается/);
 assert.equal(stalled.children[0].textContent,'Повторить загрузку');
 stalled.children[0].click();assert.equal(stalled.reloads,1);
});
import {loadSchedule,clearScheduleMemory} from '../dist/services/scheduleService.js';
test('senior schedules retry an empty response and retain practice cycles',async()=>{
 const old={document:globalThis.document,fetch:globalThis.fetch};
 globalThis.document={baseURI:'https://example.org/',documentElement:{dataset:{runtimeMode:'static'}}};
 try{
  for(const course of [4,5,6]){
   clearScheduleMemory();
   globalThis.fetch=async()=>new Response(JSON.stringify({events:[],status:'unavailable'}));
   assert.equal((await loadSchedule('31.05.01',course)).status,'unavailable');
   const payload=JSON.parse(await readFile(new URL(`../dist/data/schedules/31.05.01/${course}.json`,import.meta.url),'utf8'));
   globalThis.fetch=async()=>new Response(JSON.stringify(payload));
   const loaded=await loadSchedule('31.05.01',course);
   assert.ok(loaded.events.length>0,`course ${course}: lecture events`);
   assert.ok(loaded.weeklyBlocks.length>0,`course ${course}: practice cycles`);
   assert.equal(loaded.weeklyBlocks.length,payload.weeklyBlocks.length);
  }
 }finally{Object.assign(globalThis,old);clearScheduleMemory();}
});
const event={program:'31.05.01',course:4,group:'423',subject:'Терапия',date:'2026-10-19',start:'09:00',end:'12:30',location:'КПК'};
const snapshot=(events,weeklyBlocks=[])=>({status:'live',events,weeklyBlocks});
test('schedule differences ignore ordering and source IDs but retain duplicate lessons',()=>{
 assert.deepEqual(compareSchedules(snapshot([{...event,id:'a'}]),snapshot([{...event,id:'b'}])),{added:0,removed:0});
 assert.deepEqual(compareSchedules(snapshot([event]),snapshot([event,event])),{added:1,removed:0});
 assert.deepEqual(compareSchedules(snapshot([event]),snapshot([{...event,start:'11:00'}])),{added:1,removed:1});
 assert.deepEqual(compareSchedules(snapshot([], [{...event,weekNumber:3}]),snapshot([], [{...event,weekNumber:4}])),{added:1,removed:1});
});
const blank=()=>({format:'almazov-personal-backup',version:1,createdAt:new Date().toISOString(),personalization:{version:2,tasks:[],materials:[],subjectTeachers:{},subjectColors:{}},local:{},stores:{files:[],'practice-events':[],tickets:[]}});
test('backup validates format, local keys and corrupt file data before writing',()=>{
 assert.equal(validatePersonalBackup(blank()).version,1);
 assert.throws(()=>validatePersonalBackup({...blank(),version:2}));
 assert.throws(()=>validatePersonalBackup({...blank(),local:{'almazov.client.id':'not-importable'}}));
 const b=blank();b.stores.files=[{id:'a'}];assert.throws(()=>validatePersonalBackup(b));
 b.stores.files=[];b.personalization.tasks=[null];assert.throws(()=>validatePersonalBackup(b));
});
class Tx{constructor(rows){this.rows=rows;this.pending=0;queueMicrotask(()=>{if(!this.pending)this.oncomplete?.();});}objectStore(){const tx=this;const request=fn=>{tx.pending++;const r={};queueMicrotask(()=>{try{r.result=fn();r.onsuccess?.();}catch(e){r.error=e;r.onerror?.();tx.onerror?.();}finally{tx.pending--;queueMicrotask(()=>{if(!tx.pending)tx.oncomplete?.();});}});return r;};return {get:id=>request(()=>this.rows.get(id)),getAll:()=>request(()=>[...this.rows.values()]),add:row=>request(()=>{if(this.rows.has(row.id))throw Error('duplicate');this.rows.set(row.id,structuredClone(row));})};}}
class DB{constructor(name){this.name=name;}createObjectStore(){Fake.stores.set(this.name,new Map());return {createIndex(){}};}transaction(){return new Tx(Fake.stores.get(this.name));}close(){}}
class Fake{static stores=new Map();open(name){const r={};queueMicrotask(()=>{r.result=new DB(name);if(!Fake.stores.has(name))r.onupgradeneeded?.();r.onsuccess?.();});return r;}}

test('backup round trip preserves tasks, attachments and preparation items and merges without overwriting',async()=>{
 const old={indexedDB:globalThis.indexedDB,localStorage:globalThis.localStorage};const memory=new Map();globalThis.localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v)};globalThis.indexedDB=new Fake();Fake.stores=new Map();
 try{
  const {readPersonalization,savePersonalization}=await import('../dist/services/personalizationStore.js');
  const current=readPersonalization();
  const task={id:'old-task',program:'31.05.01',course:1,group:'123',subject:'Анатомия',text:'Мой текст',status:'done',done:true,priority:'medium',kind:'report',due:'2026-11-27T09:00',dueTimeZone:'Europe/Moscow',attachmentName:'notes.pdf',attachmentData:'data:application/pdf;base64,JVBERi0=',createdAt:'2026-11-26'};
  const item={id:'old-item',program:'31.05.01',course:1,group:'123',date:'2026-11-27',text:'Халат',done:true,createdAt:'2026-11-26'};
  savePersonalization({...current,tasks:[task],preparationItems:[item],subjectColors:{химия:'#7892bf'},subjectGradients:{химия:'blue-purple'}});
  const copy=await createPersonalBackup();assert.equal(validatePersonalBackup(copy),copy);
  copy.personalization.subjectColors={химия:'#b91c1c',биология:'#047857'};copy.personalization.subjectGradients={химия:'pastel-pink',биология:'teal-blue'};
  copy.personalization.tasks=[{...task,text:'Чужой текст'},{...task,id:'new-task',text:'Новое задание'}];copy.personalization.preparationItems=[{...item,text:'Чужая вещь'},{...item,id:'new-item',text:'Тетрадь'}];
  await restorePersonalBackup(copy);await restorePersonalBackup(copy);
  const result=await createPersonalBackup();assert.equal(result.personalization.tasks.length,2);assert.equal(result.personalization.tasks[0].text,'Мой текст');assert.equal(result.personalization.tasks[0].attachmentData,task.attachmentData);assert.equal(result.personalization.tasks[0].dueTimeZone,'Europe/Moscow');assert.equal(result.personalization.preparationItems.length,2);assert.equal(result.personalization.preparationItems[0].text,'Халат');
  assert.equal(result.personalization.subjectGradients.химия,'blue-purple');assert.equal(result.personalization.subjectGradients.биология,'teal-blue');assert.equal(result.personalization.subjectColors.химия,'#7892bf');
 }finally{Object.assign(globalThis,old);}
});
test('restore is additive and repeated restore does not duplicate notes or overwrite files',async()=>{
 const old={indexedDB:globalThis.indexedDB,localStorage:globalThis.localStorage,FileReader:globalThis.FileReader};const memory=new Map();globalThis.localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v)};globalThis.indexedDB=new Fake();globalThis.FileReader=class{async readAsDataURL(blob){this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload();}};
 try{const b=blank();b.stores.files=[{id:'file-a',title:'Конспект',subject:'Терапия',category:'lecture',description:'',tags:[],fileName:'notes.pdf',mimeType:'application/pdf',size:5,createdAt:b.createdAt,program:'31.05.01',course:4,group:'423',scope:'31.05.01:4:423',fileBase64:'JVBERi0='}];await restorePersonalBackup(b);await restorePersonalBackup(b);const exported=await createPersonalBackup();assert.equal(exported.stores.files.length,1);assert.equal(exported.stores.files[0].fileBase64,'JVBERi0=');const altered=structuredClone(b);altered.stores.files[0].title='Чужая версия';await restorePersonalBackup(altered);assert.equal((await createPersonalBackup()).stores.files[0].title,'Конспект');}finally{Object.assign(globalThis,old);}
});
test('maps only resolve an unambiguous official address',()=>{const one={name:'Клинико-поликлинический комплекс',address:'ул. Аккуратова, д. 2',sourceUrl:'https://example.org',category:'test'};assert.equal(matchCourseAddresses([one],['КПК']).addresses.length,1);assert.equal(matchCourseAddresses([one,{...one,address:'другое'}],['КПК']).addresses.length,0);assert.equal(matchCourseAddresses([one],['ауд. 2']).addresses.length,0);});
test('updates require explicit acceptance and never navigate clients from service worker',async()=>{const boot=await readFile('public/boot.js','utf8'),sw=await readFile('public/sw.js','utf8');assert.ok(boot.includes('window.confirm'));assert.ok(boot.includes('release.buildId===BUILD_ID&&!waitingWorker'));assert.ok(boot.includes("button.addEventListener('click',async()=>"));assert.ok(!sw.includes('client.navigate'));assert.ok(sw.includes("event.data?.type==='SKIP_WAITING'"));});

test('Android release metadata is shipped with the web build',async()=>{const source=JSON.parse(await readFile('public/android-release.json','utf8'));const built=JSON.parse(await readFile('dist/android-release.json','utf8'));assert.deepEqual(built,source);assert.ok(Number.isInteger(source.versionCode)&&source.versionCode>0);assert.match(source.version,/^\d+\.\d+\.\d+$/);assert.equal(source.apkUrl,`https://github.com/R1vlFlow/Almazov_Student_beta/releases/download/v${source.version}/Almazov-Student-${source.version}.apk`);});

test('installation labels, download filename and backup release link match the published APK',async()=>{
 const metadata=JSON.parse(await readFile('public/android-release.json','utf8'));
 for(const path of ['public/index.html','dist/index.html']){
  const html=await readFile(path,'utf8'),v=metadata.version;
  assert.ok(html.includes(`Версия ${v}.`),path+' version label');
  assert.ok(html.includes(`download="Almazov-Student-${v}.apk"`),path+' filename');
  assert.ok(html.includes(`releases/tag/v${v}"`),path+' backup release');
  assert.ok(html.includes(`APK ${v} подписан`),path+' signing label');
 }
});

test('offline initial HTML is cached only when it matches the worker build',async()=>{const sw=await readFile('public/sw.js','utf8');assert.ok(sw.includes('data-build-id="${BUILD_ID}"'));assert.ok(sw.includes('await cache.put(indexUrl,response)'));});

test('versioned schedule JSON still checks network and marks offline fallback',async()=>{
 const {runInNewContext}=await import('node:vm');const handlers={};let calls=0;const cached=new Response('{"events":[]}',{headers:{'content-type':'application/json'}});
 const source=(await readFile('public/sw.js','utf8')).replaceAll('__BUILD_ID__','test-build').replace('__VERSIONED_SHELL__','[]');
 runInNewContext(source,{self:{registration:{scope:'https://example.org/app/'},location:{origin:'https://example.org'},addEventListener:(name,fn)=>handlers[name]=fn},caches:{open:async()=>({match:async()=>cached.clone(),put:async()=>{}})},fetch:async()=>{calls++;throw Error('offline');},URL,Request,Response,Headers,AbortController,setTimeout,clearTimeout});
 let pending;handlers.fetch({request:new Request('https://example.org/app/data/schedules/31.05.01/4.json?v=test-build'),respondWith:p=>pending=p});const response=await pending;assert.equal(calls,1);assert.equal(response.headers.get('X-Almazov-Cache'),'offline');assert.equal(response.status,200);
});

test('backup merge preserves existing data and deduplicates repeated incoming IDs',()=>{
 const current=[{id:'a',title:'Текущее'}];const incoming=[{id:'a',title:'Из копии'},{id:'b',title:'Первое'},{id:'b',title:'Повтор'}];
 assert.deepEqual(mergeBackupRecords(current,incoming),[current[0],incoming[1]]);
 const many=Array.from({length:30000},(_,i)=>({id:String(i)}));assert.equal(mergeBackupRecords(many,many).length,30000);
});
test('backup rejects impossible cycle dates, reversed times and wrong group scope',()=>{
 const row={id:'pz',program:'31.05.01',course:6,group:'601',scope:'31.05.01:6:601',date:'2026-10-19',start:'09:00',end:'12:30',subject:'Терапия',location:'',teacher:'',sourceFile:'test.pdf',createdAt:new Date().toISOString()};
 const make=patch=>{const b=blank();b.stores['practice-events']=[{...row,...patch}];return b;};
 validatePersonalBackup(make({}));
 for(const patch of [{date:'2026-02-30'},{start:'25:00'},{end:'08:00'},{scope:'31.05.01:6:602'}])assert.throws(()=>validatePersonalBackup(make(patch)));
});

test('backup validates a 25 MB file without regexp stack overflow or redundant decoding',()=>{
 const size=25*1024*1024;const encoded='A'.repeat(Math.ceil(size/3)*4-2)+'==';
 assert.equal(validBackupFileEncoding(encoded,size),true);
 for(const [text,length] of [['AA=A',2],['AAAA=',3],['!AAA',3],['AAA',2],['AA==',2]])assert.equal(validBackupFileEncoding(text,length),false);
 assert.equal(validBackupFileEncoding('JVBERi0=',5),true);
});

test('chunked attachment restore preserves every byte and yields to the interface',async()=>{
 const bytes=Buffer.alloc(1024*1024+7);for(let i=0;i<bytes.length;i++)bytes[i]=i%251;
 let yielded=false;setTimeout(()=>yielded=true,0);
 const blob=await decodeBackupFile(bytes.toString('base64'),bytes.length,'application/pdf');
 assert.equal(yielded,true);assert.equal(blob.type,'application/pdf');assert.deepEqual(Buffer.from(await blob.arrayBuffer()),bytes);
 await assert.rejects(decodeBackupFile('!!!!',3,'application/pdf'));
});

test('binary backup carries large task files and materials without base64 inflation and still reads old JSON',async()=>{
 const old={indexedDB:globalThis.indexedDB,localStorage:globalThis.localStorage};const memory=new Map();globalThis.localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v)};globalThis.indexedDB=new Fake();Fake.stores=new Map();
 try{
  const {savePersonalization,readPersonalization}=await import('../dist/services/personalizationStore.js');savePersonalization({...readPersonalization(),tasks:[],materials:[]});
  const b=blank(),taskBlob=new Blob([new Uint8Array(3*1024*1024).fill(17)],{type:'application/pdf'}),material=new Blob([new Uint8Array(30*1024*1024).fill(29)],{type:'application/pdf'});
  b.personalization.tasks=[{id:'blob-task',subject:'Химия',text:'Файл больше старого лимита',program:'31.05.01',course:1,group:'123',done:false,attachmentId:'large-task-file',attachmentName:'task.pdf'}];
  b.stores['task-files']=[{id:'large-task-file',name:'task.pdf',type:'application/pdf',size:taskBlob.size,createdAt:b.createdAt,blob:taskBlob}];
  b.stores.files=[{id:'large-material',title:'Учебник',subject:'Химия',category:'book',description:'',tags:[],fileName:'book.pdf',mimeType:'application/pdf',size:material.size,createdAt:b.createdAt,program:'31.05.01',course:1,group:'123',scope:'31.05.01:1:123',blob:material}];
  await restorePersonalBackup(b);const archive=await createPersonalBackupFile();assert.ok(archive.size<taskBlob.size+material.size+20000);
  const decoded=await readPersonalBackup(new File([archive],'backup.almazov'));assert.equal(decoded.stores['task-files'][0].blob.size,taskBlob.size);assert.equal(decoded.stores.files[0].blob.size,material.size);assert.equal(new Uint8Array(await decoded.stores['task-files'][0].blob.slice(-8).arrayBuffer())[0],17);assert.equal(new Uint8Array(await decoded.stores.files[0].blob.slice(-8).arrayBuffer())[0],29);
  await assert.rejects(readPersonalBackup(new File([archive.slice(0,-1)],'truncated.almazov')));
  assert.equal((await readPersonalBackup(new File([JSON.stringify(blank())],'legacy.json'))).version,1);
  const missing=blank();missing.personalization.tasks=b.personalization.tasks;assert.throws(()=>validatePersonalBackup(missing),/отсутствует вложение/);
 }finally{Object.assign(globalThis,old);}
});
