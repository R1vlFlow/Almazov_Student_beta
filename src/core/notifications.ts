import {calendarEventDate,type CalendarEvent} from './calendar.js';
import type {Task,UserProfile} from './types.js';
import {addDays} from './date.js';
import {localDate,localTime,localDateTimeToUtc} from './time.js';
import {taskDueAt,taskIsDone,taskMatchesProfile,preparationLessons} from './studyPlanner.js';

export const NOTIFICATION_SETTINGS_KEY='almazov.notifications.v1';
export const NOTIFICATION_OWNER='almazov-reminders-v1';
export const REMINDER_HORIZON_DAYS=7;
export const MAX_PENDING_REMINDERS=60;
export interface NotificationSettings {
 version:1;enabled:boolean;enabledAt:number;lessons:boolean;tasks:boolean;changes:boolean;
 lessonMinutes:number;taskMinutes:number;quiet:boolean;quietStart:string;quietEnd:string;taskDetails:boolean;
}
export const DEFAULT_NOTIFICATIONS:NotificationSettings={version:1,enabled:false,enabledAt:0,lessons:true,tasks:true,changes:true,lessonMinutes:15,taskMinutes:1440,quiet:true,quietStart:'22:00',quietEnd:'08:00',taskDetails:false};
export function normalizeNotificationSettings(value:unknown):NotificationSettings {
 const x=value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
 const boolean=(key:keyof NotificationSettings)=>typeof x[key]==='boolean'?x[key] as boolean:DEFAULT_NOTIFICATIONS[key] as boolean;
 const clock=(key:'quietStart'|'quietEnd')=>typeof x[key]==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(x[key])?x[key]:DEFAULT_NOTIFICATIONS[key];
 return {version:1,enabled:boolean('enabled'),enabledAt:typeof x.enabledAt==='number'&&Number.isFinite(x.enabledAt)&&x.enabledAt>=0?x.enabledAt:0,lessons:boolean('lessons'),tasks:boolean('tasks'),changes:boolean('changes'),lessonMinutes:[5,10,15,30,60].includes(Number(x.lessonMinutes))?Number(x.lessonMinutes):15,taskMinutes:[60,180,1440].includes(Number(x.taskMinutes))?Number(x.taskMinutes):1440,quiet:boolean('quiet'),quietStart:clock('quietStart'),quietEnd:clock('quietEnd'),taskDetails:boolean('taskDetails')};
}
export interface ReminderTarget {page:'schedule'|'homework';date?:string;taskId?:string;}
export interface Reminder {
 key:string;kind:'lesson'|'task'|'change';at:number;targetAt:number;subject:string;location?:string;text?:string;target:ReminderTarget;count?:number;
}
export interface ReminderChange {id:string;at:string;total:number;}
export interface ReminderContext {profile:UserProfile;timeZone:string;events:CalendarEvent[];tasks:Task[];changes:ReminderChange[];scheduleReady?:boolean;}
export const notificationScope=(profile:UserProfile)=>`${profile.program}:${profile.course}:${profile.group.trim().toLowerCase()}`;
export function inQuietHours(at:number,settings:NotificationSettings,timeZone:string):boolean {
 if(!settings.quiet||settings.quietStart===settings.quietEnd)return false;
 const time=localTime(new Date(at).toISOString(),timeZone);
 return settings.quietStart<settings.quietEnd?time>=settings.quietStart&&time<settings.quietEnd:time>=settings.quietStart||time<settings.quietEnd;
}
/** Reminders move earlier; newly discovered changes wait until quiet hours end. */
export function quietAdjusted(at:number,settings:NotificationSettings,timeZone:string,direction:'earlier'|'later'='earlier'):number {
 if(!inQuietHours(at,settings,timeZone))return at;
 const iso=new Date(at).toISOString(),day=localDate(iso,timeZone),time=localTime(iso,timeZone),overnight=settings.quietStart>settings.quietEnd;
 if(direction==='later')return Date.parse(localDateTimeToUtc(addDays(day,overnight&&time>=settings.quietStart?1:0)+'T'+settings.quietEnd,timeZone));
 return Date.parse(localDateTimeToUtc(addDays(day,overnight&&time<settings.quietEnd?-1:0)+'T'+settings.quietStart,timeZone))-60000;
}
export function buildReminderPlan(context:ReminderContext,settings:NotificationSettings,now=Date.now()):Reminder[] {
 if(!settings.enabled)return [];
 const result:Reminder[]=[],scope=notificationScope(context.profile),end=now+REMINDER_HORIZON_DAYS*86400000;
 const add=(item:Reminder)=>{if(Number.isFinite(item.at)&&item.at>=now-120000&&item.at<=end&&item.targetAt>now&&(item.kind==='change'||item.at<item.targetAt))result.push(item);};
 if(settings.lessons){
  const days=new Set(context.events.filter(e=>e.kind==='schedule'&&e.status!=='cancelled'&&Date.parse(e.startAt)>now&&Date.parse(e.startAt)<=end+3600000).map(e=>calendarEventDate(e,context.timeZone)));
  for(const day of days)for(const event of preparationLessons(context.events,day,context.timeZone).filter(e=>e.kind==='schedule')){
   const targetAt=Date.parse(event.startAt);if(targetAt<=now)continue;
   const at=quietAdjusted(Math.max(targetAt-settings.lessonMinutes*60000,settings.enabledAt+5000),settings,context.timeZone);
   add({key:`lesson:${scope}:${event.doubleOf||event.id}:${targetAt}`,kind:'lesson',at,targetAt,subject:event.subject||event.title,location:event.location,target:{page:'schedule',date:day}});
  }
 }
 if(settings.tasks)for(const task of context.tasks.filter(t=>taskMatchesProfile(t,context.profile)&&!taskIsDone(t))){
  const targetAt=taskDueAt(task,context.timeZone);if(targetAt===null||targetAt<=now)continue;
  const created=Date.parse(task.createdAt)||0;
  const at=quietAdjusted(Math.max(targetAt-settings.taskMinutes*60000,created+5000,settings.enabledAt+5000),settings,context.timeZone);
  add({key:`task:${scope}:${task.id}:${targetAt}`,kind:'task',at,targetAt,subject:task.subject,text:settings.taskDetails?task.text:undefined,target:{page:'homework',taskId:task.id}});
 }
 if(settings.changes)for(const batch of context.changes){
  const changedAt=Date.parse(batch.at);if(!Number.isFinite(changedAt)||changedAt<settings.enabledAt||batch.total<=0)continue;
  const at=quietAdjusted(changedAt+3000,settings,context.timeZone,'later');
  add({key:`change:${scope}:${batch.id}`,kind:'change',at,targetAt:end,subject:'',count:batch.total,target:{page:'schedule'}});
 }
 const unique=new Map(result.map(item=>[item.key,item]));
 return [...unique.values()].sort((a,b)=>a.at-b.at||a.key.localeCompare(b.key)).slice(0,MAX_PENDING_REMINDERS);
}
export function reminderHash(value:string):number {let h=2166136261;for(let i=0;i<value.length;i++){h^=value.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;}
export function reminderIds(items:Reminder[]):Map<string,number>{
 const used=new Set<number>(),result=new Map<string,number>();
 for(const item of [...items].sort((a,b)=>a.key.localeCompare(b.key))){let id=400000000+reminderHash(item.key)%500000000;while(used.has(id))id=id===899999999?400000000:id+1;used.add(id);result.set(item.key,id);}
 return result;
}
export function validReminderTarget(value:unknown):ReminderTarget|null {
 if(!value||typeof value!=='object')return null;const x=value as Record<string,unknown>;
 if(x.page!=='schedule'&&x.page!=='homework')return null;
 if(x.date!==undefined&&(typeof x.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x.date)||!Number.isFinite(Date.parse(x.date))||new Date(x.date).toISOString().slice(0,10)!==x.date))return null;
 if(x.taskId!==undefined&&(typeof x.taskId!=='string'||x.taskId.length>200))return null;
 return {page:x.page,...(typeof x.date==='string'?{date:x.date}:{}),...(typeof x.taskId==='string'?{taskId:x.taskId}:{})};
}
