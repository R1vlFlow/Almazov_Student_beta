import {calendarEventTime,type CalendarEvent} from '../core/calendar.js';
import type {LoadStatus,Task,UserProfile} from '../core/types.js';
import {scheduleViewStatus,type ScheduleViewStatus} from '../core/scheduleStatus.js';
import {scheduleEmptyMarkup} from './scheduleStatus.js';
import type {PreparationItem} from '../services/personalizationStore.js';
import {subjectColorKey} from '../services/personalizationStore.js';
import {preparationLessons,preparationTasks,taskDeadlineLabel,taskDueAt,taskKindLabel} from '../core/studyPlanner.js';
import {groupAddressPlaces} from '../core/courseAddresses.js';
import {ALMAZOV_ADDRESSES} from '../data/addresses.js';
import {icon} from './icons.js';

export const escapeHtml=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]!));
const esc=escapeHtml;
interface PreparationMaterial {id:string;title:string;subject:string;url:string;fileMaterial:boolean;}
interface PreparationContext {profile:UserProfile;date:string;timeZone:string;events:CalendarEvent[];tasks:Task[];materials:PreparationMaterial[];status:LoadStatus;availability?:ScheduleViewStatus;changeBadge?:(event:CalendarEvent)=>string;}
const types:Record<string,string>={lecture:'Лекция',practice:'Практика',lab:'Лабораторная',assessment:'Контроль',other:'Занятие'};
export function lessonTypeMarkup(event:CalendarEvent):string {
  const kind=event.kind==='personal'?'personal':Object.hasOwn(types,event.type||'')?event.type!:'other';
  const label=kind==='personal'?(event.category||'Личное событие'):types[kind];
  return `<span class="lesson-kind-pill lesson-kind-${kind}">${icon(kind==='lecture'?'books':kind==='practice'?'medicine':kind==='lab'?'flask':kind==='assessment'?'tasks':'calendar')}<span>${esc(label)}</span></span>`;
}
export function lessonPlaceMarkup(location?:string,isPublic=true):string {
  return `<span class="lesson-place-line">${icon('pin')}<span class="lesson-place-copy"><span class="lesson-place-caption">Место</span><strong><span translate="${(location)?'no':'yes'}" data-public-text="${isPublic||!location?'address':'false'}" data-private-text="${!isPublic&&!!location}">${esc(location||'Место пока не указано')}</span></strong></span></span>`;
}
export function preparationMarkup(context:PreparationContext):{html:string;tasksHtml:string} {
  const {profile,date,timeZone,events,tasks,materials,status}=context;
  const lessons=preparationLessons(events,date,timeZone),classes=lessons.filter(e=>e.kind==='schedule');
  const relevant=preparationTasks(tasks,lessons,profile,date,timeZone);
  const first=classes[0],addresses=first?.location?groupAddressPlaces(ALMAZOV_ADDRESSES,[{location:first.location,subject:first.title}]).places.filter(p=>p.locations.includes(first.location!)):[];
  const address=addresses.length===1?addresses[0]:undefined;
  const route=first?`<section class="planner-arrival">
    <div><p class="planner-arrival-time"><span>Первое занятие</span><b>${esc(calendarEventTime(first,timeZone))}</b><span>МСК</span></p>
    <h3><span translate="no" data-public-text="catalogue-subject">${esc(first.title)}</span></h3>
    ${first.location?lessonPlaceMarkup(first.location):''}</div>
    ${address?`<a class="btn" href="https://yandex.ru/maps/?text=${encodeURIComponent(address.address)}" target="_blank" rel="noopener noreferrer">Маршрут в Яндекс Картах</a>`:'<button class="btn" data-page="addresses">Посмотреть адреса</button>'}
  </section>`:'';
  const lessonsHtml=lessons.map(e=>{
    const subject=e.subject||e.title;
    return `<article class="planner-lesson"><div class="planner-time">${e.allDay?'Весь день':`${esc(calendarEventTime(e,timeZone))}<span>${esc(calendarEventTime(e,timeZone,'end'))}</span>`}</div><div class="planner-lesson-body">${e.type==='practice'&&e.lessonNumber?`<span class="planner-kind">ПЗ №${e.lessonNumber}${e.doubleOf?' · сдвоенное':''}</span>`:''}<h3><span translate="no" data-public-text="${e.kind==='schedule'?'catalogue-subject':'false'}" data-private-text="${e.kind==='personal'}">${esc(e.title)}</span></h3>${e.topic?`<p class="planner-topic" data-public-text="topic">${esc(e.topic.titles.join('; '))}</p>`:''}<span class="lesson-card-facts">${lessonTypeMarkup(e)}${lessonPlaceMarkup(e.location,e.kind==='schedule')}</span>${e.teacher?`<p class="muted"><span translate="no" data-private-text="true">${esc(e.teacher)}</span></p>`:''}${context.changeBadge?.(e)??''}<div class="planner-row-actions"><button class="btn small" data-open-event="${esc(e.id)}">Подробнее</button>${e.kind==='schedule'?`<button class="btn small" data-action="planner-materials" data-subject="${esc(subject)}">Материалы предмета</button><button class="btn small" data-homework-from-event="${esc(e.id)}">Записать задание</button>`:''}</div></div></article>`;
  }).join('');
  const taskHtml=relevant.map(task=>{const overdue=(taskDueAt(task,timeZone)??Infinity)<Date.now();return `<article class="planner-task"><button type="button" class="task-check" data-task-toggle="${esc(task.id)}" aria-label="Выполнить: ${esc(task.text)}"></button><div><span class="planner-kind">${esc(taskKindLabel(task))}</span><b><span translate="no" data-public-text="subject">${esc(task.subject)}</span></b><p><span translate="no">${esc(task.text)}</span></p><small class="${overdue?'planner-overdue':''}">${overdue?'Просрочено · ':''}${esc(taskDeadlineLabel(task,timeZone))}</small></div><button type="button" class="btn small" data-task-edit="${esc(task.id)}">Изменить</button></article>`;}).join('');
  const availability=context.availability??scheduleViewStatus(false,status,[]);
  const empty=scheduleEmptyMarkup(availability,'h3');
  const showEmpty=!lessons.length||['choose-group','failed','unpublished'].includes(availability);
  const dayOff=classes.length===0&&availability==='live'?`<div class="planner-day-off">
    <div><h3>Алмазик <em>отдыхает</em></h3><p>Завтра без пар</p></div>
    <div class="planner-day-off-art"><img src="./assets/tomorrow-hamster.webp" width="1266" height="1243" decoding="async" alt="Довольный хомяк с розовыми щёчками"></div>
  </div>`:'';
  const snapshotNotice=status==='cache'||status==='partial'?'<p class="planner-notice" role="status">Показан сохранённый или неполный снимок расписания. Проверьте актуальность перед поездкой.</p>':'';
  return {
    html:`<section class="planner-day" aria-labelledby="preparationDayTitle">
      <header class="preparation-section-head"><h2 id="preparationDayTitle">Занятия завтра</h2><button class="btn small" data-action="planner-day">В расписании</button></header>
      ${snapshotNotice}${route}${dayOff}${showEmpty&&empty?`<div class="schedule-empty-copy">${empty}</div>`:''}${lessonsHtml}
    </section>`,
    tasksHtml:`<section class="planner-assignments" aria-labelledby="preparationTasksTitle">
      <header class="preparation-section-head"><h2 id="preparationTasksTitle">Что подготовить</h2><button class="btn small" data-action="add-task">Добавить задание</button></header>
      ${taskHtml||'<p class="planner-empty">Заданий для подготовки пока нет.</p>'}
      <button class="text-link" data-page="homework">Все задания</button>
    </section>`
  };
}
export function preparationChecklistMarkup(items:PreparationItem[]):string {
  return items.map(item=>`<li class="preparation-item ${item.done?'done':''}"><label><input type="checkbox" data-preparation-check="${esc(item.id)}" ${item.done?'checked':''}><span><span translate="no">${esc(item.text)}</span></span></label><button class="btn small" data-action="delete-preparation-item" data-id="${esc(item.id)}" aria-label="Удалить: ${esc(item.text)}">Удалить</button></li>`).join('');
}
