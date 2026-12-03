import {locale} from '../i18n/language.js';
export function parseISODate(date:string):Date{const [y,m,d]=date.split('-').map(Number);return new Date(Date.UTC(y!,m!-1,d));}
const calendarFormats=new Map<string,{short:Intl.DateTimeFormat;long:Intl.DateTimeFormat}>();
function calendarFormat(){
 const language=locale();let formats=calendarFormats.get(language);
 if(!formats){
  formats={short:new Intl.DateTimeFormat(language,{day:'2-digit',month:'short',timeZone:'UTC'}),
    long:new Intl.DateTimeFormat(language,{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'})};
  calendarFormats.set(language,formats);
 }
 return formats;
}
export function formatDateRu(date:string):string{return calendarFormat().short.format(parseISODate(date)).replace(' г.','');}
export function longDateRu(date:string):string{return calendarFormat().long.format(parseISODate(date));}
export function weekdayIndex(date:string):number{const d=parseISODate(date).getUTCDay();return d===0?6:d-1;}
export function mondayOf(date:string):string{const d=parseISODate(date),idx=weekdayIndex(date);d.setUTCDate(d.getUTCDate()-idx);return d.toISOString().slice(0,10);}
export function addDays(date:string,days:number):string{const d=parseISODate(date);d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);}
export function weekDates(monday:string):string[]{return Array.from({length:7},(_,i)=>addDays(monday,i));}
export function weekNumberFromAnchor(date:string,anchorMonday:string):number{const a=parseISODate(anchorMonday).getTime(),d=parseISODate(mondayOf(date)).getTime();return Math.floor((d-a)/86400000/7)+1;}
export function mondayFromWeek(anchorMonday:string,week:number):string{return addDays(anchorMonday,(week-1)*7);}
export function academicWeekMap(anchorMonday='2026-08-31',count=52):Record<string,string>{const map:Record<string,string>={};for(let n=1;n<=count;n++)map[String(n)]=mondayFromWeek(anchorMonday,n);return map;}
export function sameDay(a:string,b:string):boolean{return a===b;}
const todayFormats=new Map<string,Intl.DateTimeFormat>();
export function todayISO(timeZone='Europe/Moscow'):string{
 let format=todayFormats.get(timeZone);
 if(!format){
  format=new Intl.DateTimeFormat('en-CA',{timeZone});
  if(todayFormats.size>=32)todayFormats.clear();
  todayFormats.set(timeZone,format);
 }
 return format.format(new Date());
}

/** Move by a calendar period, clamping month-end dates to the target month. */
export function shiftCalendarPeriod(date:string,view:'day'|'workweek'|'week'|'month'|'agenda'|'list',direction:1|-1):string{
 if(view!=='month')return addDays(date,direction*(view==='day'?1:7));
 const next=parseISODate(date),day=next.getUTCDate();
 next.setUTCDate(1);
 next.setUTCMonth(next.getUTCMonth()+direction);
 const lastDay=new Date(Date.UTC(next.getUTCFullYear(),next.getUTCMonth()+1,0)).getUTCDate();
 next.setUTCDate(Math.min(day,lastDay));
 return next.toISOString().slice(0,10);
}
