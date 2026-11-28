import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {language,locale,setLanguage,translateText,LANGUAGE_KEY} from '../dist/i18n/language.js';
import {EN_MESSAGES} from '../dist/i18n/messages.js';
import {longDateRu,mondayOf,todayISO} from '../dist/core/date.js';
import {localDate,localTime,localDateTimeToUtc} from '../dist/core/time.js';
import {validatePersonalBackup} from '../dist/services/personalBackup.js';
import {lessonPlaceMarkup} from '../dist/ui/studyPlanner.js';
import {APPEARANCE_PALETTES,GRADIENT_PALETTES} from '../dist/core/appearance.js';
import {AVATAR_PRESETS} from '../dist/core/avatar.js';
import {appearancePickerMarkup} from '../dist/ui/profileAppearance.js';

test('every solid, gradient and avatar label has an English interface translation',()=>{
 setLanguage('en');try{
  for(const label of [...APPEARANCE_PALETTES,...GRADIENT_PALETTES].map(p=>p.name).concat(AVATAR_PRESETS.map(p=>p.label))){
   const english=translateText(label);assert.notEqual(english,label,label);assert.ok(!/[А-Яа-яЁё]/u.test(english),label);
  }
  assert.equal(translateText('Терракота'),'Terracotta');assert.equal(translateText('Сирень / пудра'),'Lilac / blush');
 }finally{setLanguage('ru');}
});

test('appearance pickers allow reversible localization without changing selection identifiers',()=>{
 for(const [style,id] of [['solid',undefined],['gradient','blue-purple']]){
  const html=appearancePickerMarkup('#4059c7',style,id);
  assert.ok(!html.includes('translate="no"'));assert.equal((html.match(/class="palette-option/g)||[]).length,24);
  if(id)assert.ok(html.includes('data-gradient-id="blue-purple" aria-pressed="true"'));
  else assert.ok(html.includes('data-accent-color="#4059c7" aria-pressed="true"'));
 }
 assert.ok(appearancePickerMarkup('#112233','solid').includes('Ваш цвет'));
});

test('language choice changes only its own preference and handles unavailable storage',()=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),values=new Map([['almazov.profile','profile'],['almazov.personalization.v1','personal data']]);
 try{
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)}});
  assert.equal(language(),'ru');assert.equal(setLanguage('en'),true);assert.equal(locale(),'en-GB');assert.equal(values.get(LANGUAGE_KEY),'en');
  assert.equal(values.get('almazov.profile'),'profile');assert.equal(values.get('almazov.personalization.v1'),'personal data');
  assert.equal(setLanguage('unsupported'),false);assert.equal(language(),'en');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{setItem(){throw Error('quota');}}});
  assert.equal(setLanguage('ru'),false);assert.equal(language(),'ru');
 }finally{setLanguage('ru');if(original)Object.defineProperty(globalThis,'localStorage',original);else delete globalThis.localStorage;}
});

test('English messages preserve parameters, whitespace and unknown content',()=>{
 setLanguage('en');try{
  assert.equal(translateText('  Новое задание\n'),'  New assignment\n');
  assert.equal(translateText('Практика №12'),'Practical class No. 12');
  assert.equal(translateText('ПЗ №12 · сдвоенное'),'Practical No. 12 · double class');
  assert.equal(translateText('Официальное расписание · 4365 событий, 0 назначений по неделям'),'Official timetable · 4365 events, 0 weekly assignments');
  assert.equal(translateText('ЛД · 1 курс · группа 123'),'Medicine · year 1 · group 123');
  assert.equal(translateText('1 событий'),'1 event');assert.equal(translateText('11 событий'),'11 events');
  assert.equal(translateText('Неизвестное название кафедры'),'Неизвестное название кафедры');
  assert.equal(translateText('Открыть <img src=x onerror=alert(1)>'),'Open <img src=x onerror=alert(1)>');
 }finally{setLanguage('ru');}
 assert.equal(translateText('Настройки'),'Настройки');
});

test('message parameters are complete and translations never refer to missing fields',()=>{
 assert.ok(Object.keys(EN_MESSAGES).length>1000);
 for(const [source,target] of Object.entries(EN_MESSAGES)){
  assert.ok(source.trim()&&target.trim());const fields=new Set([...source.matchAll(/\{(\d+)\}/g)].map(m=>m[1]));
  for(const field of target.matchAll(/\{(\d+)\}/g))assert.ok(fields.has(field[1]),source);
 }
});

test('changing the display language does not change dates, UTC instants or the Monday week boundary',()=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),values=new Map();
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)}});
 const instant='2026-11-28T21:15:00.000Z';setLanguage('ru');const before=[localDate(instant,'Europe/Moscow'),localTime(instant,'Europe/Moscow'),mondayOf('2026-11-28'),localDateTimeToUtc('2026-11-28T09:00','Europe/Moscow'),todayISO('Europe/Moscow')];
 setLanguage('en');try{
  assert.match(longDateRu('2026-11-28'),/Saturday/);
  assert.deepEqual([localDate(instant,'Europe/Moscow'),localTime(instant,'Europe/Moscow'),mondayOf('2026-11-28'),localDateTimeToUtc('2026-11-28T09:00','Europe/Moscow'),todayISO('Europe/Moscow')],before);
 }finally{setLanguage('ru');if(original)Object.defineProperty(globalThis,'localStorage',original);else delete globalThis.localStorage;}
 assert.match(longDateRu('2026-11-28'),/суббота/);
});

test('backups support a validated language preference without accepting arbitrary values',()=>{
 const base={format:'almazov-personal-backup',version:1,createdAt:new Date().toISOString(),personalization:{tasks:[],materials:[]},local:{[LANGUAGE_KEY]:'en'},stores:{files:[],'practice-events':[],tickets:[],'task-files':[]}};
 assert.equal(validatePersonalBackup(base).local[LANGUAGE_KEY],'en');assert.throws(()=>validatePersonalBackup({...base,local:{[LANGUAGE_KEY]:'<script>'}}));
});

test('long unrecognised text does not enter unbounded template matching',{timeout:1000},()=>{
 setLanguage('en');try{const text='Личное сообщение · '.repeat(900);assert.equal(translateText(text),text);}finally{setLanguage('ru');}
});

test('language choices and source protection ship in the same local offline build',async()=>{
 const html=await readFile('dist/index.html','utf8'),source=await readFile('src/i18n/interface.ts','utf8');
 assert.ok(html.includes('data-language-choice="ru"'));assert.ok(html.includes('data-language-choice="en"'));assert.ok(html.includes('role="radiogroup"'));
 assert.ok(source.includes('[translate="no"]'));assert.ok(source.includes('record.addedNodes'));assert.ok(!source.includes('setInterval'));
 assert.ok(!source.includes('fetch('));assert.ok((await readFile('dist/i18n/messages.js','utf8')).length>1000);
});

test('a missing address remains translatable while a real location is protected',()=>{
 assert.ok(lessonPlaceMarkup(undefined).includes('translate="yes"'));
 assert.ok(lessonPlaceMarkup('Настройки',false).includes('data-private-text="true">Настройки'));
 assert.ok(lessonPlaceMarkup('ЦДТИ,ауд. 4.2.10').includes('data-public-text="address"'));
});
