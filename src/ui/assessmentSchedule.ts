import type {UserProfile} from '../core/types.js';
import type {AssessmentKind,CalendarEvent,CalendarAssessment} from '../core/calendar.js';
import {formatDateRu,longDateRu} from '../core/date.js';
import {localDateTimeToUtc} from '../core/time.js';
import {escapeHtml as esc} from './studyPlanner.js';
import {icon} from './icons.js';

interface Assessment extends CalendarAssessment {
  group:string;subject:string;location:string;page:number;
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
export function assessmentEvents(snapshot:AssessmentSnapshot|null,profile:UserProfile):CalendarEvent[] {
  const group=profile.group.trim().toUpperCase().replace(/KP$/,'КП').replace(/P$/,'П');
  const documents=(snapshot?.documents??[]).filter(doc=>doc.program===profile.program&&doc.course===profile.course);
  return documents.flatMap(doc=>doc.events.filter(event=>event.group===group).map(event=>{
    const {date,start,type,subject,location}=event;
    const startAt=localDateTimeToUtc(`${date}T${start??'23:59'}`,'Europe/Moscow');
    return {
      id:`assessment:${profile.program}:${group}:${date}:${start??''}:${subject}`,
      kind:'schedule',title:subject,category:'study',location,type:'assessment',status:'planned',group,
      startAt,endAt:startAt,timeZone:'Europe/Moscow',readOnly:true,
      assessment:{date,start,type}
    };
  }));
}

const labels:Record<AssessmentKind,string>={assessment:'Аттестация',credit:'Зачёт','graded-credit':'Зачёт с оценкой'};
const subjectMarkup=(event:CalendarEvent)=>`<span translate="no" data-public-text="catalogue-subject">${esc(event.title)}</span>`;
const locationMarkup=(event:CalendarEvent)=>`<span translate="no" data-public-text="address">${esc(event.location??'')}</span>`;
const timeMarkup=(item:CalendarAssessment)=>item.start?`<time datetime="${esc(item.start)}">${esc(item.start)}</time> <span>МСК</span>`:'<span>Время уточняется</span>';

export function nextAssessmentMarkup(events:CalendarEvent[],from:string,to:string,today:string):string {
  if(events.some(e=>e.assessment&&e.assessment.date>=from&&e.assessment.date<=to))return '';
  const next=events.find(e=>e.assessment&&e.assessment.date>=today);
  if(!next?.assessment)return '';
  const {date}=next.assessment;
  return `<button type="button" class="session-next" data-session-date="${esc(date)}">
    <span class="session-badge">${icon('calendar')}<span>Ближайшая сессия</span></span>
    <span class="session-next-name"><time datetime="${esc(date)}">${esc(formatDateRu(date))}</time> · ${subjectMarkup(next)}</span>
    <span class="session-next-arrow" aria-hidden="true">→</span>
  </button>`;
}

export function assessmentCardMarkup(event:CalendarEvent,showDate=false):string {
  const item=event.assessment;
  if(!item)return '';
  return `<button type="button" class="session-card" data-open-event="${esc(event.id)}">
    <span class="session-card-header"><span class="session-badge">${icon('calendar')}<span>Сессия</span></span>
      <span class="session-time">${showDate?`<time datetime="${esc(item.date)}">${esc(formatDateRu(item.date))}</time> · `:''}${timeMarkup(item)}</span></span>
    <strong class="session-title">${subjectMarkup(event)}</strong>
    <span class="session-kind">${labels[item.type]}</span>
    ${event.location?`<span class="session-location">${icon('pin')}${locationMarkup(event)}</span>`:''}
  </button>`;
}

export function assessmentMonthMarkup(event:CalendarEvent):string {
  const item=event.assessment;
  if(!item)return '';
  return `<em class="month-event month-session-event"><span class="month-session-label">Сессия</span>${item.start?` <time datetime="${esc(item.start)}">${esc(item.start)}</time>`:''}
    <strong>${subjectMarkup(event)}</strong></em>`;
}

export function assessmentDetailsMarkup(event:CalendarEvent):string {
  const item=event.assessment;
  if(!item)return '';
  return `<dl class="session-detail">
    <div><dt>Тип</dt><dd>${labels[item.type]}</dd></div>
    <div><dt>Дата</dt><dd><time datetime="${esc(item.date)}">${esc(longDateRu(item.date))}</time></dd></div>
    <div><dt>Начало</dt><dd>${timeMarkup(item)}</dd></div>
    ${event.location?`<div><dt>Место</dt><dd>${locationMarkup(event)}</dd></div>`:''}
  </dl>`;
}
