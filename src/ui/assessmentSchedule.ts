import type {UserProfile} from '../core/types.js';
import {formatDateRu} from '../core/date.js';
import {escapeHtml as esc} from './studyPlanner.js';

type AssessmentKind='credit'|'graded-credit'|'assessment';
interface Assessment {
  date:string;group:string;subject:string;location:string;start:string|null;type:AssessmentKind;page:number;
}
interface AssessmentSource {
  program:string|null;course:number|null;title:string;url:string;
}
interface AssessmentDocument extends AssessmentSource {
  events:Assessment[];cached?:boolean;
}
export interface AssessmentSnapshot {
  schemaVersion:1;academicYear:string;documents:AssessmentDocument[];pending:AssessmentSource[];
}
type DatedAssessment=Assessment & {url:string;cached:boolean};
export interface GroupAssessments {
  items:DatedAssessment[];pending:AssessmentSource|null;
}

function officialUrl(value:unknown):value is string {
  if(typeof value!=='string')return false;
  try {
    const url=new URL(value);
    return url.origin==='https://education.almazovcentre.ru'&&!url.username&&!url.password;
  } catch {return false;}
}
const isRecord=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const isGroup=(group:unknown)=>typeof group==='string'&&/^[1-6]\d{2}(?:КП|П)?$/.test(group);
function validDay(value:unknown):value is string {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const day=new Date(value+'T00:00:00Z');
  return Number.isFinite(day.valueOf())&&day.toISOString().slice(0,10)===value;
}
function validSource(value:unknown):value is AssessmentSource {
  return isRecord(value)&&typeof value.title==='string'&&officialUrl(value.url)&&
    (value.program===null||['31.05.01','31.05.02','37.05.01'].includes(String(value.program)))&&
    (value.course===null||(Number.isInteger(value.course)&&Number(value.course)>=1&&Number(value.course)<=6));
}
export function validAssessmentSnapshot(value:unknown):value is AssessmentSnapshot {
  if(!isRecord(value)||value.schemaVersion!==1||typeof value.academicYear!=='string'||!/^20\d{2}\/20\d{2}$/.test(value.academicYear))return false;
  return Array.isArray(value.documents)&&Array.isArray(value.pending)&&value.pending.every(validSource)&&value.documents.every(doc=>
    isRecord(doc)&&Array.isArray(doc.events)&&validSource(doc)&&doc.events.every((row:unknown)=>
      isRecord(row)&&validDay(row.date)&&isGroup(row.group)&&typeof row.subject==='string'&&row.subject.length>0&&
      typeof row.location==='string'&&(row.start===null||(typeof row.start==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(row.start)))&&
      ['assessment','credit','graded-credit'].includes(String(row.type))&&Number.isInteger(row.page)&&Number(row.page)>0));
}
export function groupAssessments(snapshot:AssessmentSnapshot|null,profile:UserProfile):GroupAssessments {
  const group=profile.group.trim().toUpperCase().replace(/KP$/,'КП').replace(/P$/,'П');
  const documents=(snapshot?.documents??[]).filter(doc=>doc.program===profile.program&&doc.course===profile.course);
  const items=documents.flatMap(doc=>doc.events.filter(event=>event.group===group)
    .map(event=>({...event,url:doc.url,cached:doc.cached===true})));
  items.sort((a,b)=>a.date.localeCompare(b.date)||(a.start??'').localeCompare(b.start??'')||a.subject.localeCompare(b.subject,'ru'));
  const pending=(snapshot?.pending??[]).find(source=>source.course===profile.course&&
    (source.program===profile.program||(source.program===null&&profile.program==='31.05.01'&&profile.course>=3)))??null;
  return {items,pending};
}

const labels:Record<AssessmentKind,string>={assessment:'Аттестация',credit:'Зачёт','graded-credit':'Зачёт с оценкой'};
export function assessmentBoardMarkup(group:GroupAssessments,from:string,to:string,today:string):string {
  const current=group.items.filter(item=>item.date>=from&&item.date<=to);
  const next=!current.length?group.items.find(item=>item.date>=today):undefined;
  const visible=next?[next]:current;
  if(!visible.length&&!group.pending)return '';
  const pending=group.pending?'<p class="session-source-note">Новый файл найден. Даты из него пока проверяются. <a href="'+esc(group.pending.url)+'" target="_blank" rel="noopener noreferrer">Открыть официальный PDF ↗</a></p>':'';
  return `<section class="session-board" aria-labelledby="session-board-title"><header><h2 id="session-board-title">Сессия</h2>${next?'<span>Ближайшая аттестация</span>':''}</header>
    ${visible.length?`<div class="session-grid">${visible.map(item=>`<article class="session-entry">
      <button type="button" class="session-date" data-session-date="${esc(item.date)}"><time datetime="${esc(item.date)}">${esc(formatDateRu(item.date))}</time></button>
      <div class="session-details"><span class="session-badge">${labels[item.type]}</span>
        <h3><span translate="no" data-public-text="catalogue-subject">${esc(item.subject)}</span></h3>
        <p class="session-meta">${item.start?`<b>${esc(item.start)} · <span>МСК</span></b>`:'<span>Время уточняется</span>'}${item.location?`<span translate="no" data-public-text="address">${esc(item.location)}</span>`:''}</p>
        <a class="session-source" href="${esc(item.url.split('#')[0]+'#page='+item.page)}" target="_blank" rel="noopener noreferrer">Официальный PDF ↗</a>
        ${item.cached?'<small class="session-source-note">Последняя проверенная версия</small>':''}
      </div></article>`).join('')}</div>`:''}${pending}</section>`;
}
