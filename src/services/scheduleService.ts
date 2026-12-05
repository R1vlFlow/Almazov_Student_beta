import {locale} from '../i18n/language.js';
import {recordScheduleCheck} from './scheduleHistory.js';
import { LIVE_LD_JSON, PROGRAMS, sourceFor, sourcesFor } from '../data/catalog.js';
import type { Course, ProgramCode, ScheduleEvent, ScheduleIndex, ScheduleLoadResult, ScheduleWeeklyBlock } from '../core/types.js';
import { validateScheduleIndex, normalizeLiveEvents, normalizeWeeklyBlocks, scheduleDocuments } from '../core/validate.js';
import { saveCache, readCache } from './cache.js';
import {fetchPublishedData} from './publishedData.js';

const API_BASE='./api/schedule';
const memory=new Map<string,ScheduleLoadResult>();
function isStaticRuntime(){return typeof document!=='undefined'&&document.documentElement.dataset.runtimeMode==='static';}
if(typeof window!=='undefined')window.addEventListener('schedule-cache-invalidated',()=>memory.clear());

export async function loadSchedule(program:ProgramCode,course:Course):Promise<ScheduleLoadResult>{
  const key=`${program}:${course}`;
  const cachedResult=memory.get(key);
  if(cachedResult&&cachedResult.status!=='error'&&(cachedResult.events.length>0||(cachedResult.weeklyBlocks?.length??0)>0))return cachedResult;

  // The application is shipped as a static release. Use the schedule snapshot
  // bundled with that release before trying the optional API, so GitHub Pages
  // and local static hosting never wait for a backend timeout.
  let staticResult=await loadStaticSnapshot(program,course);
  if(staticResult&&(staticResult.events.length>0||(staticResult.weeklyBlocks?.length??0)>0||staticResult.status==='unavailable')){
    if(staticResult.events.length||(staticResult.weeklyBlocks?.length??0)){
      const saved=await readCache<ScheduleLoadResult>('last-good:'+key);
      const previous=saved&&'payload' in saved?saved.payload as ScheduleLoadResult:saved as ScheduleLoadResult|null;
      if(staticResult.issues?.includes('SCHEDULE_OFFLINE_CACHE')&&previous&&(previous.events?.length||previous.weeklyBlocks?.length)&&Date.parse(previous.generatedAt??'')>=Date.parse(staticResult.generatedAt??'')){
        staticResult={...previous,status:'cache',issues:[...new Set([...(previous.issues??[]),'SCHEDULE_OFFLINE_CACHE'])],message:'Нет соединения: показано последнее сохранённое расписание. Изменения источника пока не проверены.'};
      }
      if(!staticResult.issues?.includes('SCHEDULE_OFFLINE_CACHE'))recordScheduleCheck(key,previous,staticResult);
      await saveCache('last-good:'+key,staticResult);
    }
    memory.set(key,staticResult);
    return staticResult;
  }
  const saved=await readCache<ScheduleLoadResult>('last-good:'+key);
  const lastGood=saved&&'payload' in saved?saved.payload as ScheduleLoadResult:saved as ScheduleLoadResult|null;
  if(lastGood&&(lastGood.events?.length||lastGood.weeklyBlocks?.length)){
    const result:ScheduleLoadResult={...lastGood,status:'cache',message:'Не удалось получить свежий снимок. Показано последнее сохранённое расписание; изменения могли ещё не загрузиться.'};
    memory.set(key,result);return result;
  }
  if(isStaticRuntime()&&program==='31.05.01'){
    // A failed CDN snapshot must not hide published senior-course cycles.
    const remote=await loadLdRemote(program,course,key);
    if(remote.events.length||(remote.weeklyBlocks?.length??0))return remote;
  }
  if(isStaticRuntime()){ 
    const result:ScheduleLoadResult={status:'unavailable',events:[],weeklyBlocks:[],sourceUrl:sourceFor(program,course),issues:['STATIC_SNAPSHOT_MISSING'],message:'Не удалось загрузить расписание. Проверьте соединение и нажмите «Обновить»: временная ошибка сети не означает отсутствие занятий.'};
    memory.set(key,result);return result;
  }

  try{
    const api=await fetch(`${API_BASE}?program=${encodeURIComponent(program)}&course=${course}`,{cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(api.ok){
      const payload=await api.json() as {events?:ScheduleEvent[];weeklyBlocks?:ScheduleWeeklyBlock[];generatedAt?:string;sourceUrl?:string;sourceName?:string;status?:string;issues?:string[];message?:string};
      const status=['partial','cache','unavailable','error','live'].includes(payload.status??'') ? payload.status as ScheduleLoadResult['status'] : 'live';
      const result:ScheduleLoadResult={status,events:Array.isArray(payload.events)?payload.events:[],weeklyBlocks:Array.isArray(payload.weeklyBlocks)?payload.weeklyBlocks:[],generatedAt:payload.generatedAt,sourceUrl:payload.sourceUrl,sourceName:payload.sourceName,issues:Array.isArray(payload.issues)?payload.issues:[],message:payload.message??'Расписание получено от сервера.'};
      if(result.events.length>0||(result.weeklyBlocks?.length??0)>0){memory.set(key,result);return result;}
      // An old API may still return an empty/unavailable payload after a data
      // deployment. Prefer a non-empty build-stamped static snapshot if present.
      memory.set(key,result);return result;
    }
  }catch{/* static/offline fallback below */}

  const staticFallback=await loadStaticSnapshot(program,course);
  if(staticFallback){memory.set(key,staticFallback);return staticFallback;}

  if(program==='31.05.01')return loadLdRemote(program,course,key);

  const source=sourcesFor(program,course).find(s=>s.status==='published')??sourcesFor(program,course)[0];
  const cached=await readSnapshot(key);
  if(cached){
    const result:ScheduleLoadResult={status:'cache',events:cached.events??[],generatedAt:cached.generatedAt,message:`Показан последний проверенный snapshot. ${source?.title??''}`,issues:[],sourceUrl:source?.url};
    memory.set(key,result);return result;
  }
  const pub=PROGRAMS.find(p=>p.code===program)?.publishedCourses.includes(course);
  const result:ScheduleLoadResult={status:'unavailable',events:[],sourceUrl:sourceFor(program,course),issues:pub?[]:['UNPUBLISHED_DATA'],message:pub?`Официальный источник опубликован, но серверный snapshot сейчас недоступен. Нажмите «Обновить» или откройте официальный источник.`:`Официальное расписание ${PROGRAMS.find(p=>p.code===program)?.title??program}, ${course} курса, сейчас не опубликовано на странице кабинета студента.`};
  memory.set(key,result);return result;
}

async function loadStaticSnapshot(program:ProgramCode,course:Course):Promise<ScheduleLoadResult|null>{
  try{
    const baseUrl=typeof document!=='undefined'?document.baseURI:'https://example.invalid/';
    const url=new URL(`./data/schedules/${encodeURIComponent(program)}/${course}.json`,baseUrl);
    const buildId=typeof document!=='undefined'?document.documentElement.dataset.buildId:undefined;
    if(buildId)url.searchParams.set('v',buildId);
    type Snapshot={events:ScheduleEvent[];weeklyBlocks?:ScheduleWeeklyBlock[];generatedAt?:string;sourceUrl?:string;sourceName?:string;status?:string;issues?:string[];message?:string;coverage?:ScheduleLoadResult['coverage'];sourceDocuments?:unknown};
    const {payload,offline}=await fetchPublishedData(url.toString(),(value):value is Snapshot=>Boolean(value&&typeof value==='object'&&Array.isArray((value as Snapshot).events)),20000);
    const weeklyBlocks=Array.isArray(payload.weeklyBlocks)?payload.weeklyBlocks:[];
    if(payload.events.length===0&&weeklyBlocks.length===0){
      if(payload.status==='unpublished')return {status:'unavailable',events:[],generatedAt:payload.generatedAt,sourceUrl:payload.sourceUrl,sourceName:payload.sourceName,issues:[...new Set([...(Array.isArray(payload.issues)?payload.issues:[]),'UNPUBLISHED_DATA'])],coverage:payload.coverage,message:payload.message??'Нет опубликованных данных для выбранного курса.'};
      if(payload.status==='unavailable')return {status:'unavailable',events:[],generatedAt:payload.generatedAt,sourceUrl:payload.sourceUrl,sourceName:payload.sourceName,issues:Array.isArray(payload.issues)?payload.issues:[],coverage:payload.coverage,message:payload.message??'Расписание для выбранного курса недоступно.'};
      return null;
    }
    const status=(payload.status==='partial'||payload.status==='cache'?'cache'===payload.status?'cache':'partial':'live') as ScheduleLoadResult['status'];
    const stale=payload.generatedAt&&Date.now()-Date.parse(payload.generatedAt)>7*24*60*60*1000;
    const finalStatus=stale||offline?'cache':status;
    const issues=Array.isArray(payload.issues)?[...payload.issues]:[];
    if(stale)issues.push('SCHEDULE_SNAPSHOT_STALE');
    if(offline)issues.push('SCHEDULE_OFFLINE_CACHE');
    return {status:finalStatus,events:payload.events,weeklyBlocks,generatedAt:payload.generatedAt,sourceUrl:payload.sourceUrl,sourceName:payload.sourceName,sourceDocuments:scheduleDocuments(payload.sourceDocuments),issues,coverage:payload.coverage,message:offline?'Нет соединения: показано сохранённое расписание. Изменения источника пока не проверены.':payload.message??`${stale?'Последний сохранённый snapshot':'Static snapshot'} · ${payload.events.length} событий, ${weeklyBlocks.length} назначений по неделям`};
  }catch{return null;}
}

async function loadLdRemote(program:ProgramCode,course:Course,key:string):Promise<ScheduleLoadResult>{
  try{const res=await fetch(LIVE_LD_JSON,{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!res.ok)throw new Error(`HTTP ${res.status}`);const payload=await res.json() as ScheduleIndex;const validation=validateScheduleIndex(payload);if(!validation.ok)throw new Error(validation.issues.filter(i=>i.level==='error').map(i=>i.message).join('; '));const events=normalizeLiveEvents(payload).filter(e=>e.program===program&&e.course===course);const weeklyBlocks=normalizeWeeklyBlocks(payload,program,course);const result:ScheduleLoadResult={status:'live',events,weeklyBlocks,generatedAt:payload.generatedAt,sourceUrl:LIVE_LD_JSON,sourceName:'official-schedules.json',issues:validation.issues.map(i=>i.message),message:`Live snapshot ${formatInstant(payload.generatedAt)} · ${events.length} событий, ${weeklyBlocks.length} назначений по неделям`};await saveCache(`raw:${program}`,payload);memory.set(key,result);return result;}
  catch(error){const raw=await readCache<ScheduleIndex>(`raw:${program}`);const payload=(raw as any)?.payload??raw;if(payload){const events=normalizeLiveEvents(payload).filter(e=>e.program===program&&e.course===course);const weeklyBlocks=normalizeWeeklyBlocks(payload,program,course);const result:ScheduleLoadResult={status:'cache',events,weeklyBlocks,generatedAt:payload.generatedAt,sourceUrl:LIVE_LD_JSON,sourceName:'last verified snapshot',issues:[],message:`Сеть недоступна. Показан последний проверенный snapshot · ${events.length} событий, ${weeklyBlocks.length} назначений по неделям`};memory.set(key,result);return result;}const result:ScheduleLoadResult={status:'error',events:[],sourceUrl:LIVE_LD_JSON,issues:[error instanceof Error?error.message:'Неизвестная ошибка'],message:'Не удалось загрузить источник расписания. Проверьте интернет и официальный источник.'};memory.set(key,result);return result;}
}

async function readSnapshot(key:string):Promise<{events:ScheduleEvent[];generatedAt?:string}|null>{const raw=await readCache<any>(`snapshot:${key}`);const payload=raw&&'payload'in raw?raw.payload:raw;if(payload&&Array.isArray(payload.events))return payload;return null;}
function formatInstant(value?:string){if(!value)return 'время источника неизвестно';const d=new Date(value);return Number.isNaN(d.getTime())?'время источника неизвестно':new Intl.DateTimeFormat(locale(),{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Moscow'}).format(d);}
export { sourceFor };
export function clearScheduleMemory(){memory.clear();}
