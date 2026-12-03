import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PUBLIC_ENGLISH,PUBLIC_SUBJECTS,PUBLIC_ENGLISH_META} from '../dist/i18n/publicMessages.js';
import {englishAddress} from '../dist/i18n/addressText.js';
import {loadPublicEnglish,publicEnglishReady,publicLabel,publicSearchText} from '../dist/i18n/publicText.js';
import {ALMAZOV_ADDRESSES} from '../dist/data/addresses.js';
import {groupAddressPlaces} from '../dist/core/courseAddresses.js';
import {addressDisplayName,addressPlacesMarkup} from '../dist/ui/addressCards.js';

const build=JSON.parse(await readFile('dist/version.json','utf8')).buildId;
const {setLanguage}=await import(`../dist/i18n/language.js?v=${build}`);
const values=new Map();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)}});
await loadPublicEnglish();
const ru=/[А-Яа-яЁё]/u;
const normalized=value=>value.replace(/\s+/gu,' ').trim();
const numbers=value=>[...value.matchAll(/\d+(?:[.,]\d+)*/g)].map(x=>x[0]).sort();
const withEnglish=fn=>{setLanguage('en');try{return fn();}finally{setLanguage('ru');}};
const fields=new Set(['title','subject','description','tags','name','address','shortName','aliases','category','sourceLabel','note','notes','caption','credit','metroLabel','rail','intro','text','heading','items','summary','label','reviewNote','platformNote','sourceNotice','mappingIssue']);
function publicStrings(value,key='',rows=[]){
 if(typeof value==='string'){if(fields.has(key)&&ru.test(value))rows.push({key,text:normalized(value)});}
 else if(Array.isArray(value))for(const item of value)publicStrings(item,key,rows);
 else if(value&&typeof value==='object')for(const [field,item] of Object.entries(value))publicStrings(item,field,rows);
 return rows;
}

test('prepared public translations are complete, nonempty and fingerprinted',()=>{
 assert.equal(publicEnglishReady(),true);assert.ok(Object.keys(PUBLIC_ENGLISH).length>3500);
 assert.equal(PUBLIC_ENGLISH_META.entries,Object.keys(PUBLIC_ENGLISH).length);
 assert.equal(PUBLIC_ENGLISH_META.sourceKeySha256,createHash('sha256').update(Object.keys(PUBLIC_ENGLISH).sort().join('\n')).digest('hex'));
 for(const [source,english] of Object.entries(PUBLIC_ENGLISH)){
  assert.ok(source.trim()&&english.trim(),source);assert.ok(!ru.test(english),source);
 }
 assert.ok(PUBLIC_SUBJECTS.includes('Химия'));assert.ok(PUBLIC_SUBJECTS.includes('История России'));
});

test('public library, campus, guide and topic metadata have English display text',async()=>{
 setLanguage('en');let count=0;
 try{
  for(const name of ['catalog','addresses','addressPhotos','firstCourseLibrary','campusTransit','campusRoutes','firstYearGuide','handbookContent','lessonTopics','topicSources']){
   const module=await import(`../dist/data/${name}.js`);
   for(const row of publicStrings(module)){
    assert.ok(PUBLIC_ENGLISH[row.text],`${name}: ${row.text}`);
    assert.ok(!ru.test(publicLabel(row.text,row.key==='address'?'address':row.key==='subject'?'subject':'text')),`${name}: ${row.text}`);count++;
   }
  }
  for(const row of publicStrings(JSON.parse(await readFile('dist/data/kug.json','utf8'))))assert.ok(PUBLIC_ENGLISH[row.text],`Academic calendar: ${row.text}`);
  assert.ok(count>3500);
 }finally{setLanguage('ru');}
});

test('all published schedule subjects and locations are covered, without changing source events',async()=>{
 setLanguage('en');let checked=0;
 try{
  const programs=(await readdir('dist/data/schedules',{withFileTypes:true})).filter(row=>row.isDirectory()).map(row=>row.name);
  for(const program of programs)for(const course of await readdir(`dist/data/schedules/${program}`)){
   const raw=await readFile(`dist/data/schedules/${program}/${course}`,'utf8'),data=JSON.parse(raw),before=JSON.stringify(data);
   for(const event of [...data.events??[],...data.weeklyBlocks??[]]){
    if(event.subject){
     const display=publicLabel(event.subject,'catalogue-subject');
     if(PUBLIC_SUBJECTS.includes(normalized(event.subject)))assert.ok(!ru.test(display),`${program}/${course}: ${event.subject}`);
     else assert.equal(display,event.subject,'New official subjects retain their original until reviewed; timetable sync must continue.');
     checked++;
    }
    if(event.location){const display=publicLabel(event.location,'address');assert.ok(!ru.test(display));assert.deepEqual(numbers(display),numbers(event.location),event.location);}
   }
   assert.equal(JSON.stringify(data),before);
  }
  assert.ok(checked>4000);
 }finally{setLanguage('ru');}
});

test('address names, numeric locations and Russian map destinations remain consistent',()=>withEnglish(()=>{
 const places=groupAddressPlaces(ALMAZOV_ADDRESSES,[]).places,before=JSON.stringify(places),markup=addressPlacesMarkup(places);
 for(const place of places){
  assert.ok(!ru.test(publicLabel(addressDisplayName(place))));
  const translated=publicLabel(place.address,'address');assert.ok(!ru.test(translated));assert.deepEqual(numbers(translated),numbers(place.address));
  assert.ok(markup.includes('https://yandex.ru/maps/?text='+encodeURIComponent(place.address)));
 }
 assert.equal(JSON.stringify(places),before);
 for(const location of ['ЦДТИ,ауд. 4.2.10','Солнечное, Сред- няя ул., д. 6 лит.ТП, лит. С,ауд. 1.1','ул. Аккуратова, д. 2, лит. Б','ЛРК 09.10–23.10 9:00–12:30']){
  assert.ok(!ru.test(englishAddress(location)));assert.deepEqual(numbers(englishAddress(location)),numbers(location));
 }
 assert.match(englishAddress('Солнечное, Сред- няя ул., д. 6'),/Srednyaya/);
}));

test('screenshot regressions and English search resolve to the same Russian records',()=>withEnglish(()=>{
 const cases={
  'Химия':'Chemistry','История России':'History of Russia',
  'Аминокислоты · Пептиды и белки':'Amino Acids · Peptides and Proteins',
  'Россия в эпоху преобразований Петра I':'Russia during the Reforms of Peter I',
  'Анатомия Гайворонского том 1':'Gaivoronsky — Anatomy, Volume 1',
  '1 курс':'Year 1','1 семестр':'Semester 1','Текст не проверен':'Text not reviewed'
 };
 for(const [source,expected] of Object.entries(cases))assert.equal(publicLabel(source),expected);
 assert.equal(publicLabel('Открыть Химия'),'Open Chemistry');
 assert.equal(publicLabel('Аминокислоты · Пептиды и белки — страница 10 программы'),'Amino Acids · Peptides and Proteins — syllabus page 10');
 assert.equal(publicLabel('Набор 2026 · 38 стр.'),'Intake 2026 · 38 pages');
 assert.match(publicSearchText('Химия'),/Chemistry/);
 assert.match(publicSearchText('Анатомия Гайворонского том 1'),/Gaivoronsky/);
 assert.match(publicSearchText('Школа'),/School/);
 assert.equal(publicLabel('Материалы','subject'),'Материалы');
 assert.equal(publicLabel('Мой собственный предмет','subject'),'Мой собственный предмет');
}));

test('Russian mode and unknown future official entries preserve the original text',()=>{
 setLanguage('ru');for(const text of ['Химия','Школа','Анатомия Гайворонского том 1'])assert.equal(publicLabel(text),text);
 withEnglish(()=>{
  const future='Новая тема, ещё не добавленная в перевод';assert.equal(publicLabel(future,'topic'),future);
  assert.match(publicLabel('ЦДТИ,ауд. 4.2.10','address'),/4\.2\.10/);
 });
});

test('long unknown source text has a bounded translation cost',{timeout:1000},()=>withEnglish(()=>{
 const paragraph='Новая, ещё не переведённая тема: раздел — продолжение · пояснение. '.repeat(500);
 assert.equal(publicLabel(paragraph,'topic'),paragraph);
}));

test('English catalogue is local, lazy, versioned and available in offline shell',async()=>{
 const runtime=await readFile('src/i18n/publicText.ts','utf8'),main=await readFile('dist/main.js','utf8'),sw=await readFile('dist/sw.js','utf8');
 assert.ok(runtime.includes("import('./publicMessages.js')"));assert.ok(!/fetch\(|translate\.google|api[_-]?key|ctranslate/i.test(runtime));
 assert.ok(sw.includes(`./i18n/publicMessages.js?v=${build}`));
 if(JSON.parse(await readFile('dist/version.json','utf8')).minified){
  const initial=new Map([['main.js',main]]);
  for(const source of initial.values()){
   for(const [,module] of source.matchAll(/\b(?:from|import)\s*["']\.\/(.+?\.js)\?v=[^"']+["']/g)){
    if(!initial.has(module))initial.set(module,await readFile('dist/'+module,'utf8'));
   }
  }
  assert.ok([...initial.values()].some(source=>source.includes(`import("./i18n/publicMessages.js?v=${build}")`)));
  assert.ok([...initial].every(([name,source])=>!name.endsWith('/publicMessages.js')&&!source.includes('Gaivoronsky')));
  for(const name of initial.keys())assert.ok(sw.includes(`./${name}?v=${build}`));
 }
});
