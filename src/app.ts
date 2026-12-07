import {assessmentEvents,assessmentCardMarkup,assessmentMonthMarkup,assessmentDetailsMarkup,nextAssessmentMarkup,validAssessmentSnapshot,type AssessmentSnapshot} from './ui/assessmentSchedule.js';
import {notificationSettingsMarkup,initNotificationSettings,refreshNotificationSettings} from './ui/notificationSettings.js';
import {publicSearchText} from './i18n/publicText.js';
import {locale,translateText} from './i18n/language.js';
import {initFirstYearGuide,guideIntroMarkup} from './ui/firstYearGuide.js';
import {fetchPublishedData} from './services/publishedData.js';
import {addressPlacesMarkup} from './ui/addressCards.js';
import {initCampusRoutes} from './ui/campusRoutes.js';
import {initAddressPhotos} from './ui/addressPhoto.js';
import {MAX_TASK_FILE_SIZE,MAX_AVATAR_FILE_SIZE} from './core/uploadLimits.js';
import {saveTaskFile,getTaskFile,deleteTaskFile} from './services/taskFileStore.js';
import {initSubjectCombobox,setTaskSubjects,subjectDisplayName} from './ui/subjectCombobox.js';
import {AVATAR_PRESETS,normalizeAvatarPreset} from './core/avatar.js';
import {icon,avatarIcon} from './ui/icons.js';
import {describeLessons} from './core/lessonTopics.js';
import {bindPersonalBackup} from './services/personalBackup.js';
import {recordGroupScheduleCheck,readGroupHistory,unreadGroupChanges,markLessonChangeSeen,historyProfileKey} from './services/groupScheduleHistory.js';
import {taskIsDone,taskMatchesProfile,taskDueAt,taskDueFilter,taskDeadlineLabel,taskKindLabel} from './core/studyPlanner.js';
import {preparationMarkup,preparationChecklistMarkup,lessonTypeMarkup,lessonPlaceMarkup} from './ui/studyPlanner.js';
import {taskEmptyStateMarkup} from './ui/taskEmptyState.js';
import {lessonChangeBadge,lessonChangesDetail,departureMarkup} from './ui/scheduleChanges.js';
import {lessonChangeRefs,changesForLesson,departuresOnDate,type LessonChangeRef} from './core/lessonChanges.js';
import {APPEARANCE_PALETTES,GRADIENT_PALETTES,appearanceBackground,gradientBackground,gradientForeground,validGradientId,type AccentStyle} from './core/appearance.js';
import {appearancePickerMarkup} from './ui/profileAppearance.js';
import {lessonDetailMarkup,lessonDetailActions,lessonKind,topicDetailMarkup} from './ui/lessonDetail.js';
import {matchCourseAddresses,groupAddressPlaces} from './core/courseAddresses.js';
import {expandPracticeCycles,hasImportedPracticeOverlap} from './core/practiceCycles.js';
import type {Course,EventStatus,LoadStatus,ProgramCode,ScheduleDocument,ScheduleEvent,ScheduleLoadResult,ScheduleWeeklyBlock,Task,UserProfile} from './core/types.js';
import {PROGRAMS,STUDENT_PAGE,sourceFor,sourcesFor} from './data/catalog.js';
import {ALMAZOV_ADDRESSES} from './data/addresses.js';
import {groupsFor,profileFromScheduleLink,streamForGroup} from './data/roster.js';
import {oldestVerification,scheduleViewStatus} from './core/scheduleStatus.js';
import {scheduleEmptyMarkup} from './ui/scheduleStatus.js';
import {mondayOf,weekDates,formatDateRu,longDateRu,sameDay,addDays,todayISO,shiftCalendarPeriod} from './core/date.js';
import {eventAppliesToGroup,filterEvents} from './core/filter.js';
import {loadSchedule,clearScheduleMemory} from './services/scheduleService.js';
import {addTask,readTasks,removeTask,updateTask} from './services/taskService.js';
import {readPersonalization,updatePersonalization,setAcademicProfile,subjectColorKey,type HomeworkTask,type HomeworkStatus,type PersonalMaterial} from './services/personalizationStore.js';
import {applyTheme,cycleTheme,initTheme,themeMode} from './ui/theme.js';
import {FAQ} from './ui/faq.js';
import {createPersonalEvent,deletePersonalEvent,listPersonalEvents,updatePersonalEvent,type EventInput,type PersonalEvent} from './services/eventService.js';
import {fileToAttachment} from './services/supportService.js';
import {createTicket,listTickets,getTicket,addTicketMessage,type SupportTicket} from './services/supportService.js';
import {formatInstant,localDateTimeToUtc,userTimeZone,localDateTimeInput} from './core/time.js';
import {STUDY_TIME_ZONE,calendarEventDate,calendarEventTime,displayScheduleParts,indexCalendarPeriod,scheduleToCalendarEvent,type CalendarEvent} from './core/calendar.js';
import {enhanceControls,refreshControls} from './ui/customControls.js';
import {deleteFileMaterial,getFileMaterial,listFileMaterials,materialScope,saveFileMaterial,type FileMaterial,MAX_MATERIAL_FILE_SIZE} from './services/materialStore.js';
import {ensureScheduleCacheVersion,readCache,saveCache} from './services/cache.js';
import {countImportedPractices,listImportedPractices,parsePracticeScheduleFile,saveImportedPractices,type ImportedPractice} from './services/practiceScheduleImport.js';

const DAYS=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
const STATUS_LABEL:Record<EventStatus,string>={planned:'Запланировано',confirmed:'Подтверждено',in_progress:'В процессе',completed:'Завершено',cancelled:'Отменено'};
const VIEW_LABEL={day:'День',workweek:'Рабочая неделя',week:'Неделя',month:'Месяц',agenda:'Agenda',list:'Список'} as const;
type ViewMode=keyof typeof VIEW_LABEL;
type ScheduleMode='regular'|'kug'|'combined';
interface KugSource {program?:string;course:string|number;title:string;url:string;periods:number;status:string}
interface KugPeriod {program?:string;course:string|number;kind:string;label:string;start:string;end:string;semester?:number;sourceUrl?:string}
interface KugPayload {generatedAt?:string;sources:KugSource[];periods:KugPeriod[]}
const personalization=readPersonalization();
const linkedProfile=profileFromScheduleLink(personalization.academicProfile,new URLSearchParams(location.search));
const initial=personalization.academicProfileConfirmed?linkedProfile:{...personalization.academicProfile};
let reloadSequence=0;
let loadedScheduleGroup='';
let currentScheduleDocuments:ScheduleDocument[]=[];
let currentScheduleIssues:string[]=[];
let scheduleLoadedAt:string|undefined;
let lastScheduleLead='';
const observedSnapshotGroups=new WeakMap<object,Set<string>>();
let profileGradientDraft='',scheduleGradientDraft='',scheduleColorDraft='#4059c7',schedulePaletteMode:AccentStyle='solid';
let profileAccentStyleDraft:AccentStyle='solid',paletteTarget:{slot:'double1'|'double2'}|{subject:string}|null=null,currentLessonChanges:LessonChangeRef[]=[],detailEvent:CalendarEvent|null=null,departureRef:LessonChangeRef|null=null;
let editingTaskId='',taskScope='current',taskDueScope='all',historyNotice='',homePersonalSequence=0,preparationDate='';
function historyProfile(){return {...state.profile,stream:streamForGroup(state.profile.program,state.profile.group)};}
function renderChangeIndicators(){
 currentLessonChanges=lessonChangeRefs(readGroupHistory(historyProfile()));
 const taskBadge=document.getElementById('taskCount');if(taskBadge)taskBadge.textContent=String(readTasks().filter(t=>taskMatchesProfile(t,state.profile)&&!taskIsDone(t)).length);
}
function openDepartureChange(batchId:string,index:number){
 renderChangeIndicators();departureRef=currentLessonChanges.find(ref=>ref.batchId===batchId&&ref.index===index)??null;if(!departureRef)return;
 $('lessonChangeTitle').textContent=(departureRef.change.after??departureRef.change.before)!.subject;$('lessonChangeBody').innerHTML=lessonChangesDetail([departureRef]);openModal('lessonChangeModal');
}
function openSchedulePalette(target:{slot:'double1'|'double2'}|{subject:string}){
 paletteTarget=target;scheduleColorDraft='slot' in target?state.personalization[target.slot]:state.personalization.subjectColors[target.subject]||'#7892bf';
 scheduleGradientDraft=('slot' in target?state.personalization[target.slot==='double1'?'double1Gradient':'double2Gradient']:state.personalization.subjectGradients?.[target.subject])||'';schedulePaletteMode=scheduleGradientDraft?'gradient':'solid';
 $('colorPaletteTitle').textContent='slot' in target?(target.slot==='double1'?'Первая часть пары':'Вторая часть пары'):'Цвет предмета';renderSchedulePalette();openModal('colorPaletteModal');
}
function renderPaletteOptions(id:string,color:string,style:AccentStyle,gradientId:string){
 const palette=$(id);
 const restoreFocus=palette.contains(document.activeElement);
 palette.innerHTML=appearancePickerMarkup(color,style,gradientId);
 palette.dataset.mode=style;
 if(restoreFocus)palette.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({preventScroll:true});
}
function renderSchedulePalette(){
 renderPaletteOptions('schedulePalette',scheduleColorDraft,schedulePaletteMode,scheduleGradientDraft);
 $('schedulePaintPreview').style.background=scheduleGradientDraft?gradientBackground(scheduleGradientDraft):scheduleColorDraft;
 $('schedulePaintName').textContent=GRADIENT_PALETTES.find(p=>p.id===scheduleGradientDraft)?.name||APPEARANCE_PALETTES.find(p=>p.color===scheduleColorDraft)?.name||'Ваш цвет';
 document.querySelectorAll<HTMLElement>('[data-schedule-palette-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.schedulePaletteMode===schedulePaletteMode)));
}
function applySchedulePalette(){
 if(!paletteTarget)return;
 try{const current=readPersonalization();
  if('slot' in paletteTarget){const slot=paletteTarget.slot;state[slot]=scheduleColorDraft;state.personalization=updatePersonalization({[slot]:scheduleColorDraft,[slot==='double1'?'double1Gradient':'double2Gradient']:scheduleGradientDraft||undefined});applyAppearance();}
  else{const gradients={...current.subjectGradients};if(scheduleGradientDraft)gradients[paletteTarget.subject]=scheduleGradientDraft;else delete gradients[paletteTarget.subject];state.personalization=updatePersonalization({subjectColors:{...current.subjectColors,[paletteTarget.subject]:scheduleColorDraft},subjectGradients:gradients});}
  closeModal('colorPaletteModal');paletteTarget=null;render();renderSettings();toast('Оформление сохранено');
 }catch(error){toast(error instanceof Error?error.message:'Не удалось сохранить оформление','error');}
}
function renderProfilePalette(){
 const color=($('profileAccent') as HTMLInputElement).value;
 renderPaletteOptions('profilePalette',color,profileAccentStyleDraft,profileGradientDraft);
 $('profilePaletteName').textContent=GRADIENT_PALETTES.find(p=>p.id===profileGradientDraft)?.name||APPEARANCE_PALETTES.find(p=>p.color===color)?.name||'Ваш цвет';
 document.querySelectorAll<HTMLElement>('[data-accent-style]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.accentStyle===profileAccentStyleDraft)));
 const preview=$('avatarPreview');preview.style.setProperty('--avatar-draft-background',appearanceBackground(color,profileAccentStyleDraft,profileGradientDraft));preview.style.color=profileAccentStyleDraft==='gradient'?gradientForeground(profileGradientDraft):luminance(color)>.42?'#172033':'#ffffff';
}
function currentPreparationItems(){return (readPersonalization().preparationItems??[]).filter(item=>item.date===addDays(todayISO(STUDY_TIME_ZONE),1)&&taskMatchesProfile(item,state.profile));}
function renderPreparationChecklist(){
 const items=currentPreparationItems();
 $('preparationList').innerHTML=preparationChecklistMarkup(items);
 $('preparationProgress').textContent=items.length?`Собрано ${items.filter(x=>x.done).length} из ${items.length}`:'';
}
function renderTomorrow(){
 renderChangeIndicators();preparationDate=addDays(todayISO(STUDY_TIME_ZONE),1);
 $('preparationContext').textContent=[longDateRu(preparationDate),state.profile.group?`группа ${state.profile.group}`:'','МСК'].filter(Boolean).join(' · ');
 const result=preparationMarkup({profile:state.profile,date:preparationDate,timeZone:state.timezone,events:state.status==='loading'?[]:getPreparedEvents(state.homePersonal),tasks:readTasks(),materials:getResourceItems(),status:state.status,availability:scheduleView(),changeBadge:event=>lessonChangeBadge(event,currentLessonChanges)});
 $('preparationContent').innerHTML=result.html;
 $('preparationTasks').innerHTML=result.tasksHtml;
 renderPreparationChecklist();renderChangeIndicators();

}
function refreshTaskViews(){state.tasks=readTasks();renderChangeIndicators();if(state.page==='homework')renderTasks();if(state.page==='tomorrow')renderTomorrow();if(state.page==='home')renderHome();if(state.page==='schedule')renderSchedule();}
function editTask(id:string){const task=readTasks().find(t=>t.id===id);if(!task){toast('Задание не найдено','error');return;}openTask(task.subject,task.due??'',task);}

const state={profile:initial,week:mondayOf(todayISO(STUDY_TIME_ZONE)),focusDate:todayISO(STUDY_TIME_ZONE),events:[] as CalendarEvent[],official:[] as ScheduleEvent[],weeklyBlocks:[] as ScheduleWeeklyBlock[],importedPractices:[] as ImportedPractice[],importedPracticeCount:0,practiceImportDraft:[] as ImportedPractice[],practiceImportGroup:'',coverage:null as NonNullable<import('./core/types.js').ScheduleLoadResult['coverage']>|null,personal:[] as PersonalEvent[],status:'loading' as LoadStatus,message:'Подготавливаем расписание…',search:'',type:'all',statusFilter:'all',categoryFilter:'all',page:'tomorrow',tasks:readTasks(),theme:themeMode(),faqQuery:'',faqCategory:'Все',view:'week' as ViewMode,scheduleMode:'regular' as ScheduleMode,timezone:userTimeZone(),double1:personalization.double1,double2:personalization.double2,taskSearch:'',taskFilterStatus:'all',taskFilterSubject:'all',resourceSearch:'',resourceSubject:'all',resourceCategory:'all',resourceType:'all',personalization,avatarPresetDraft:personalization.avatarPreset,avatarDataDraft:personalization.avatarDataUrl,fileMaterials:[] as FileMaterial[],homePersonal:[] as PersonalEvent[],editingId:'',draft:false,undo:null as null|{id:string;before:EventInput;scope:'single'|'series'|'following';kind:'update'|'delete'},ticketList:[] as SupportTicket[],ticketSelected:'',supportStatus:'idle' as 'loading'|'ready'|'error',kugData:null as KugPayload|null,kugStatus:'loading' as 'loading'|'ready'|'error'};

function $(id:string){const el=document.getElementById(id);if(!el)throw new Error(`Missing #${id}`);return el;}
function esc(v:string){return String(v).replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#039;','"':'&quot;'}[c]!));}
function canImportPracticeSchedule(){return state.profile.course>=4;}
function practiceImportPreferenceKey(){return `almazov.practice-import-enabled:${state.profile.program}:${state.profile.course}:${state.profile.group}`;}
function importsPracticeSchedule(){return canImportPracticeSchedule()&&state.importedPracticeCount>0&&localStorage.getItem(practiceImportPreferenceKey())!=='false';}
function groupOptions(program:ProgramCode,course:Course){const groups=groupsFor(program,course);return groups.length?groups:[''];}
function chooseGroupValue():UserProfile{
 const program=($('setupProgram') as HTMLSelectElement).value as ProgramCode;
 const course=Number(($('setupCourse') as HTMLSelectElement).value) as Course;
 const group=($('setupGroup') as HTMLSelectElement).value;
 return {program,course,group};
}
function renderGroupSetup(profile:UserProfile){
 const program=$('setupProgram') as HTMLSelectElement;
 const course=$('setupCourse') as HTMLSelectElement;
 program.replaceChildren(...PROGRAMS.map(item=>new Option(item.title,item.code)));
 program.value=profile.program;
 course.replaceChildren(...PROGRAMS.find(item=>item.code===profile.program)!.scheduleCourses.map(value=>new Option(`${value} курс`,String(value))));
 course.value=String(profile.course);
 $('setupError').textContent='';
 renderSetupGroups(profile.group);
}
function renderSetupGroups(selected=''){
 const {program,course}=chooseGroupValue();
 const offered=groupsFor(program,course);
 if(selected&&program===state.profile.program&&course===state.profile.course&&selected===state.profile.group&&!offered.includes(selected))offered.push(selected);
 const select=$('setupGroup') as HTMLSelectElement;
 select.replaceChildren(new Option(offered.length?'Выберите группу':'Группы пока не опубликованы',''),...offered.map(group=>new Option(group,group)));
 select.value=offered.includes(selected)?selected:'';
 select.disabled=offered.length===0;
 $('setupGroupNote').textContent=offered.length?'':'Группы для этого курса пока не опубликованы. Можно открыть страницу курса без группы.';
 const confirm=$('confirmGroup') as HTMLButtonElement;
 confirm.disabled=offered.length>0&&!select.value;
 confirm.textContent=offered.length?'Показать моё расписание':'Открыть страницу курса';
 refreshControls($('groupSetupForm'));
}
function ensureCurrentGroupOption(id:string){const select=document.getElementById(id) as HTMLSelectElement|null;if(!select||!state.profile.group)return;if(!Array.from(select.options).some(option=>option.value===state.profile.group))select.add(new Option(state.profile.group,state.profile.group));select.value=state.profile.group;}
function needsGroup(){return !state.profile.group&&(!state.personalization.academicProfileConfirmed||groupsFor(state.profile.program,state.profile.course).length>0);}
function selectedGroupCoverage(){
 const {group,program}=state.profile;
 const stream=streamForGroup(program,group);
 return state.coverage?.streams?.[stream??'']?.groups?.[group]??state.coverage?.groups?.[group];
}
function scheduleView(){
 const status=state.status==='live'&&selectedGroupCoverage()?.status==='partial'?'partial':state.status;
 return scheduleViewStatus(needsGroup(),status,currentScheduleIssues);
}
function startOfWeek(d:string){return mondayOf(d);}
function weekdayIndex(d:string){const day=new Date(`${d}T12:00:00Z`).getUTCDay();return (day+6)%7;}
function weekdayLabel(d:string){return DAYS[weekdayIndex(d)]??'—';}
function monthStart(d:string){return `${d.slice(0,7)}-01`;}
function monthEnd(d:string){const x=new Date(`${monthStart(d)}T00:00:00Z`);x.setUTCMonth(x.getUTCMonth()+1);x.setUTCDate(0);return x.toISOString().slice(0,10);}
function rangeDates():{from:string;to:string;dates:string[]}{
  if(state.view==='day'){return{from:state.focusDate,to:state.focusDate,dates:[state.focusDate]};}
  if(state.view==='workweek'){const m=startOfWeek(state.focusDate);const dates=weekDates(m).slice(0,6);return{from:dates[0]!,to:dates[5]!,dates};}
  if(state.view==='month'){const from=monthStart(state.focusDate);const to=monthEnd(state.focusDate);const first=startOfWeek(from);const last=addDays(startOfWeek(to),6);const dates:string[]=[];for(let d=first;d<=last;d=addDays(d,1))dates.push(d);return{from:first,to:last,dates};}
  const dates=weekDates(startOfWeek(state.focusDate));return{from:dates[0]!,to:dates[6]!,dates:state.view==='agenda'||state.view==='list'?dates:dates};
}
function localMidnightUtc(date:string){return localDateTimeToUtc(`${date}T00:00`,state.timezone);}
let preparedSemester:{scope:string;official:ScheduleEvent[];cycles:ScheduleWeeklyBlock[];imports:ImportedPractice[]|null;events:CalendarEvent[]}|undefined;
function getPreparedEvents(personalEvents:PersonalEvent[]=state.personal):CalendarEvent[]{
  const {profile,official,weeklyBlocks:cycles,timezone}=state;
  if(needsGroup())return personalEvents.map(calendarPersonal);
  const teachers=state.personalization.subjectTeachers;
  const imports=importsPracticeSchedule()?state.importedPractices:null;
  const scope=JSON.stringify([profile.program,profile.course,profile.group,timezone,teachers]);
  if(preparedSemester?.scope!==scope||preparedSemester.official!==official||preparedSemester.cycles!==cycles||preparedSemester.imports!==imports){
    const group={...profile,stream:streamForGroup(profile.program,profile.group)};
    const selected=[...official,...expandPracticeCycles(cycles.filter(e=>e.group===profile.group))]
      .filter(e=>eventAppliesToGroup(e,group)&&(!imports||!hasImportedPracticeOverlap(e,imports)))
      .flatMap(displayScheduleParts)
      .map(e=>scheduleToCalendarEvent({...e,teacher:teachers[subjectColorKey(e.subject)]||e.teacher},timezone));
    const imported=imports?.flatMap(importedPracticeCalendar)??[];
    preparedSemester={scope,official,cycles,imports,events:describeLessons([...selected,...imported],profile.group)};
  }
  return [...preparedSemester.events,...personalEvents.map(calendarPersonal)];
}
const subjectOrder=new Intl.Collator('ru');
let preparedAssessments:{snapshot:AssessmentSnapshot|null;group:string;events:CalendarEvent[]}|undefined;
function getDisplayEvents():CalendarEvent[]{
  if(state.scheduleMode==='kug')return [];
  const group=historyProfileKey(historyProfile());
  if(preparedAssessments?.snapshot!==assessmentSnapshot||preparedAssessments.group!==group){
    preparedAssessments={snapshot:assessmentSnapshot,group,events:assessmentEvents(assessmentSnapshot,state.profile)};
  }
  const query=state.search.toLowerCase();
  return [...getPreparedEvents(),...preparedAssessments.events].filter(e=>{
    if(query&&!`${e.title??(('subject' in e)?e.subject:'')} ${e.kind==='schedule'?publicSearchText(e.title??e.subject??''):''} ${publicSearchText(e.location??'','address')} ${e.teacher??''} ${e.category??''} ${e.topic?.titles.map(t=>publicSearchText(t)).join(' ')??''} ${e.assessment?'сессия session аттестация':''}`.toLowerCase().includes(query))return false;
    if(state.type!=='all'&&e.type!==state.type)return false;
    if(state.statusFilter!=='all'&&(e.status??'planned')!==state.statusFilter)return false;
    if(state.categoryFilter!=='all'&&(e.category??'personal')!==state.categoryFilter)return false;
    return true;
  }).sort((a,b)=>a.startAt.localeCompare(b.startAt)||subjectOrder.compare(eventSubject(a),eventSubject(b)));
}
async function reloadEvents(periodOnly=false){
  const sequence=++reloadSequence;
  const requested={...state.profile};
  const group=historyProfileKey(historyProfile());
  const reuseSchedule=periodOnly&&group===loadedScheduleGroup&&state.status!=='loading';
  if(!reuseSchedule){
    loadedScheduleGroup='';
    currentScheduleDocuments=[];
    currentScheduleIssues=[];
    scheduleLoadedAt=undefined;
    state.status='loading';state.message='Загружаем расписание и личные события…';
    renderShell();
    if(state.page==='schedule')renderSchedule();
    if(state.page==='home')renderHome();
    if(state.page==='tomorrow')renderTomorrow();
    try{
      const result:ScheduleLoadResult=needsGroup()
        ?{status:'unavailable',events:[],issues:[],message:''}
        :await loadSchedule(requested.program,requested.course);
      if(sequence!==reloadSequence)return;
      state.official=Array.isArray(result.events)?result.events:[];
      state.weeklyBlocks=Array.isArray(result.weeklyBlocks)?result.weeklyBlocks:[];
      currentScheduleDocuments=result.sourceDocuments??[];
      currentScheduleIssues=result.issues;
      state.coverage=result.coverage??null;
      state.status=result.status;
      if(['live','cache','partial'].includes(result.status))scheduleLoadedAt=new Date().toISOString();
      state.message=result.message||'Расписание загружено.';
      const scope=historyProfileKey(historyProfile()),observed=observedSnapshotGroups.get(result)??new Set<string>();
      if(!observed.has(scope)){
        const historyResult=recordGroupScheduleCheck(historyProfile(),result);
        historyNotice=historyResult==='storage-error'?'Расписание загружено, но история не сохранилась. Проверьте свободное место в хранилище устройства.':historyResult==='ignored'?'Свежий полный снимок группы не подтверждён. История сохранена без изменений.':'';
        if(historyResult!=='storage-error')observed.add(scope);observedSnapshotGroups.set(result,observed);
      }
    }catch(error){
      if(sequence!==reloadSequence)return;
      state.official=[];state.weeklyBlocks=[];state.status='error';
      state.message=`Не удалось загрузить расписание: ${error instanceof Error?error.message:'неизвестная ошибка'}`;
    }
  }
  try{
    const range=rangeDates();const from=localMidnightUtc(range.from);const to=localMidnightUtc(addDays(range.to,1));
    const personal=await listPersonalEvents(from,to);
    if(sequence!==reloadSequence)return;
    state.personal=personal;
  }catch(error){
    if(sequence!==reloadSequence)return;
    state.personal=[];
    state.message+=` Личные события не загружены: ${error instanceof Error?error.message:'ошибка'}`;
  }
  if(!reuseSchedule){
    try{
      const rows=requested.course>=4&&requested.group
        ?await listImportedPractices(requested.program,requested.course,requested.group,'0001-01-01','9999-12-31')
        :[];
      if(sequence!==reloadSequence)return;
      state.importedPractices=rows;state.importedPracticeCount=rows.length;
    }catch(error){
      if(sequence!==reloadSequence)return;
      state.importedPractices=[];state.importedPracticeCount=0;
      state.message+=` Импортированные ПЗ не загружены: ${error instanceof Error?error.message:'ошибка'}`;
    }
    loadedScheduleGroup=group;
    renderShell();
  }
  if(sequence!==reloadSequence)return;
  if(!reuseSchedule)window.dispatchEvent(new Event('app:notification-source-change'));
  if(state.page==='schedule')renderSchedule();
  if(state.page==='addresses')renderAddresses();
  if(state.page==='tomorrow'){renderTomorrow();if(!reuseSchedule)void refreshHomePersonal();}
  if(state.page==='home')renderHome();
}
export async function boot(){$('notificationSettingsMount').innerHTML=notificationSettingsMarkup();initNotificationSettings({source:()=>({profile:state.profile,timeZone:state.timezone,events:getPreparedEvents([]),tasks:readTasks(),changes:readGroupHistory(historyProfile())?.batches??[],scheduleReady:!['loading','error','unavailable'].includes(state.status)}),open:target=>{if(target.page==='schedule'&&target.date){state.focusDate=target.date;state.week=mondayOf(target.date);state.view='day';}nav(target.page);if(target.page==='homework'&&target.taskId){const task=readTasks().find(t=>t.id===target.taskId&&taskMatchesProfile(t,state.profile));if(task)openTask('','',task);}},inApp:message=>toast(message.title+' · '+message.body,'success',true)});bindPersonalBackup();initSubjectCombobox();initFirstYearGuide({open:openModal,refresh:refreshControls});initCampusRoutes({open:openModal,refresh:refreshControls});initAddressPhotos(openModal);
 try{const saved=JSON.parse(sessionStorage.getItem('almazov.calendar-position')||'null');if(saved&&saved.profile===JSON.stringify(state.profile)&&Object.hasOwn(VIEW_LABEL,saved.view)&&/^\d{4}-\d{2}-\d{2}$/.test(saved.date)&&Number.isFinite(Date.parse(saved.date))){state.view=saved.view;state.focusDate=saved.date;state.week=mondayOf(saved.date);}}catch{}
await ensureScheduleCacheVersion(document.documentElement.dataset.buildId??'dev');initTheme();loadAppearance();applyAppearance();enhanceControls();renderShell();bind();render();const params=new URLSearchParams(location.search);
const requestedPage=params.get('page')??(params.has('program')||params.has('course')||params.has('group')?'schedule':'tomorrow');
if(!state.personalization.academicProfileConfirmed)nav('setup',linkedProfile);
else if(requestedPage==='kug'||document.getElementById(`page-${requestedPage}`)?.classList.contains('page'))nav(requestedPage);
else void refreshUploadedMaterials();
window.dispatchEvent(new CustomEvent('app:shell-ready',{detail:{existingProfile:state.personalization.academicProfileConfirmed}}));
void loadKugData();void loadAssessments();await reloadEvents();window.dispatchEvent(new Event('app:ready'));window.setInterval(()=>{if(state.page==='home')renderHome();if(state.page==='schedule'){renderScheduleLead();renderScheduleFreshness();}if(state.page==='tomorrow'&&preparationDate!==addDays(todayISO(STUDY_TIME_ZONE),1)){renderTomorrow();void refreshHomePersonal();}},30000);startScheduleRefresh();}
function startScheduleRefresh(){
  const interval=40*60*1000;let lastRefresh=Date.now(),refreshing=false;
  const refresh=async()=>{
    if(refreshing||document.hidden||navigator.onLine===false||Date.now()-lastRefresh<interval)return;
    refreshing=true;lastRefresh=Date.now();
    try{clearScheduleMemory();await reloadEvents();await Promise.all([loadKugData(),loadAssessments()]);if(state.page==='home')renderHome();}
    finally{refreshing=false;}
  };
  window.setInterval(()=>{void refresh();},60000);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)return;
    const zone=userTimeZone();
    if(zone===state.timezone){void refresh();return;}
    state.timezone=zone;
    void reloadEvents(true).then(()=>{render();window.dispatchEvent(new Event('app:notification-source-change'));void refresh();});
  });
  window.addEventListener('online',()=>{void refresh();});
}

function render(){renderShell();renderProfileOptions();if(state.page==='schedule')renderSchedule();if(state.page==='homework')renderTasks();if(state.page==='faculties')renderFaculties();if(state.page==='resources')renderResources();if(state.page==='faq')renderFaq(state.faqQuery);if(state.page==='home')renderHome();if(state.page==='settings')renderSettings();if(state.page==='profilePage')renderProfilePage();if(state.page==='tomorrow')renderTomorrow();renderChangeIndicators();refreshControls();}
function nav(page:string,setupProfile=state.profile){
  if(page==='changes')page='schedule';
  const openKug=page==='kug';if(openKug)page='resources';
  const destination=document.getElementById(`page-${page}`);
  if(!destination?.classList.contains('page')){toast('Этот раздел недоступен. Обновите приложение и повторите попытку.','error');return;}
  const previous=state.page;
  closeAllModals();state.page=page;
  document.body.classList.toggle('choosing-group',page==='setup');
  document.querySelectorAll<HTMLElement>('.page').forEach(p=>p.classList.toggle('active',p===destination));
  document.querySelectorAll<HTMLElement>('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
  $('pageTitle').textContent={home:'Главная',tomorrow:'Подготовиться к завтра',schedule:'Расписание',homework:'Задачи',resources:'Материалы',addresses:'Адреса',faculties:'Факультеты',faq:'FAQ',support:'Поддержка',settings:'Настройки',profilePage:'Профиль'}[page]??'Almazov';
  document.body.classList.remove('menu-open');
  if(page==='setup'){
    const back=$('setupBack');
    back.dataset.page=state.personalization.academicProfileConfirmed&&previous!=='setup'?previous:'home';
    back.textContent=state.personalization.academicProfileConfirmed?'Отмена':'Позже';
    renderGroupSetup(setupProfile);
    $('groupSetupTitle').focus({preventScroll:true});
  }
  if(document.documentElement.dataset.viewportLayout&&document.documentElement.dataset.viewportLayout!=='single')$('main').scrollTo({top:0,behavior:'instant'});else window.scrollTo({top:0,behavior:'instant'});
  if(page==='faculties')renderFaculties();if(page==='schedule'){renderProfileOptions();renderSchedule();}if(page==='homework')renderTasks();if(page==='faq')renderFaq(state.faqQuery);if(page==='home'){renderHome();void refreshHomePersonal();}if(page==='tomorrow'){renderTomorrow();void refreshHomePersonal();void refreshUploadedMaterials();}if(page==='resources'){renderResources();void refreshUploadedMaterials();}if(page==='addresses')renderAddresses();if(page==='settings')renderSettings();if(page==='profilePage')renderProfilePage();if(openKug){($('resourcesKug') as HTMLDetailsElement).open=true;renderKug();$('resourcesKug').scrollIntoView({block:'start'});}refreshControls();
}
function renderShell(){document.querySelectorAll<HTMLElement>('[data-ui-icon]').forEach(node=>{if(!node.querySelector('svg'))node.innerHTML=icon(node.dataset.uiIcon??'profile');});state.personalization=readPersonalization();$('profileName').setAttribute('translate',state.personalization.displayName?'no':'yes');$('profileName').textContent=state.personalization.displayName||'Мой профиль';$('profileMeta').textContent='Имя, фото и оформление';applyAppearance();document.querySelectorAll<HTMLElement>('.avatar:not(#avatarPreview)').forEach(a=>{a.innerHTML=state.personalization.avatarDataUrl?'':avatarIcon(normalizeAvatarPreset(state.personalization.avatarPreset));a.style.backgroundImage=state.personalization.avatarDataUrl?`url("${state.personalization.avatarDataUrl}")`:'';a.style.backgroundSize='cover';a.style.backgroundPosition='center';});if(state.page==='settings')renderScheduleUpdateSettings();}
function calendarPersonal(e:PersonalEvent):CalendarEvent{return{id:e.id,kind:'personal',title:e.title,description:e.description??'',category:e.category,status:e.status,startAt:e.startAt,endAt:e.endAt,timeZone:e.timeZone,allDay:e.allDay,location:e.location??'',meetingUrl:e.meetingUrl,attendees:e.attendees,recurrence:e.recurrence,seriesId:e.seriesId,readOnly:false};}
function importedPracticeCalendar(e:ImportedPractice):CalendarEvent[]{const start=e.start.split(':').map(Number);const end=e.end.split(':').map(Number);const duration=(end[0]??0)*60+(end[1]??0)-(start[0]??0)*60-(start[1]??0);const isDouble=[185,205].includes(duration);const schedule:ScheduleEvent={id:e.id,program:e.program,course:e.course,group:e.group,stream:streamForGroup(e.program,e.group),date:e.date,start:e.start,end:e.end,subject:e.subject,location:e.location,teacher:state.personalization.subjectTeachers[subjectColorKey(e.subject)]||e.teacher,type:'practice',double:isDouble,mergedConsecutive:isDouble,sourceKind:'manual',sourceTitle:e.sourceFile};return displayScheduleParts(schedule).map(part=>scheduleToCalendarEvent(part,state.timezone));}
async function refreshHomePersonal(){
 const sequence=++homePersonalSequence,profile=JSON.stringify(state.profile),zone=state.timezone;
 try{const today=todayISO(STUDY_TIME_ZONE);const rows=await listPersonalEvents(localDateTimeToUtc(today+'T00:00',zone),localDateTimeToUtc(addDays(today,2)+'T00:00',zone));if(sequence!==homePersonalSequence||profile!==JSON.stringify(state.profile)||zone!==state.timezone)return;state.homePersonal=rows;}
 catch{if(sequence!==homePersonalSequence)return;state.homePersonal=[];}
 if(state.page==='home')renderHome();if(state.page==='tomorrow')renderTomorrow();
}
function countdownLabel(milliseconds:number){const minutes=Math.max(0,Math.floor(Math.abs(milliseconds)/60000));const days=Math.floor(minutes/1440),hours=Math.floor((minutes%1440)/60),mins=minutes%60;if(days)return `${days} д ${hours} ч`;if(hours)return `${hours} ч ${mins} мин`;return `${mins} мин`;}
function renderScheduleLead(){
 const mount=$('scheduleNextLesson');
 if(state.status==='loading'||state.scheduleMode==='kug'){mount.hidden=true;return;}
 const now=new Date().toISOString();
 let next:CalendarEvent|undefined;
 for(const event of getPreparedEvents([])){
   if(event.status==='cancelled'||event.endAt<=now)continue;
   if(!next||event.startAt<next.startAt)next=event;
 }
 mount.hidden=!next;
 if(!next){mount.replaceChildren();return;}
 const day=calendarEventDate(next,state.timezone);
 const active=next.startAt<=now;
 const markup=`<button type="button" class="schedule-lead-card" data-open-event="${esc(next.id)}">
   <span class="schedule-lead-when"><span>${active?'Сейчас идёт':'Ближайшее занятие'}</span>
     <strong>${esc(calendarEventTime(next,state.timezone))}</strong><span>МСК</span></span>
   <span class="schedule-lead-main"><span class="schedule-lead-date">${esc(longDateRu(day))}</span>
     <strong><span translate="no" data-public-text="catalogue-subject">${esc(subjectDisplayName(eventSubject(next)))}</span></strong>
     ${next.location?`<span class="schedule-lead-place">${icon('pin')}<span translate="no" data-public-text="address">${esc(next.location)}</span></span>`:''}</span>
   <span class="schedule-lead-arrow" aria-hidden="true">→</span>
 </button>`;
 if(lastScheduleLead!==markup||!mount.firstChild){
   mount.innerHTML=markup;lastScheduleLead=markup;
 }
}
function renderHome(){
 const today=todayISO(STUDY_TIME_ZONE),now=Date.now();
 const availability=scheduleView();
 renderScheduleFreshness();
 state.tasks=readTasks().filter(t=>taskMatchesProfile(t,state.profile));
 const events=(availability==='loading'?state.homePersonal.map(calendarPersonal):getPreparedEvents(state.homePersonal)).sort((a,b)=>a.startAt.localeCompare(b.startAt));
 const todayEvents=events.filter(e=>calendarEventDate(e,state.timezone)<=today&&calendarEventDate(e,state.timezone,'end')>=today);
 const active=todayEvents.find(e=>e.kind==='schedule'&&Date.parse(e.startAt)<=now&&Date.parse(e.endAt)>now);
 const next=events.find(e=>e.kind==='schedule'&&Date.parse(e.startAt)>now),focus=active??next;
 $('homeContext').textContent=[longDateRu(today),!needsGroup()?`${state.profile.course} курс`:'',state.profile.group?`группа ${state.profile.group}`:''].filter(Boolean).join(' · ');
 const emptyMessage=scheduleEmptyMarkup(availability);
 $('homeHero').innerHTML=focus?`<div class="home-next-heading"><span>${active?'Сейчас идёт':'Следующее занятие'}</span>${lessonTypeMarkup(focus)}</div><div class="home-next-content"><div class="home-next-main"><p class="home-next-time">${esc(calendarEventDate(focus,state.timezone)===today?'Сегодня':longDateRu(calendarEventDate(focus,state.timezone)))}<b>${esc(calendarEventTime(focus,state.timezone))}–${esc(calendarEventTime(focus,state.timezone,'end'))}</b></p><h2 data-public-text="catalogue-subject">${lessonNumberMarkup(focus)} ${esc(subjectDisplayName(eventSubject(focus)))}</h2>${lessonTopicMarkup(focus)}${focus.location?`<p class="home-next-place">${icon('pin')}<span><span translate="no" data-public-text="address">${esc(focus.location)}</span></span></p>`:''}</div><div class="home-next-action"><p class="home-next-countdown"><span>${active?'До конца':'До начала'}</span> <strong id="homeCountdownValue">${countdownLabel((active?Date.parse(focus.endAt):Date.parse(focus.startAt))-now)}</strong></p><button class="btn primary" data-open-event="${esc(focus.id)}">Открыть занятие</button></div></div>`:`<div class="home-next-empty schedule-empty-copy">${emptyMessage||`<span>Расписание</span><h2>Ближайших занятий нет</h2><button class="btn" data-page="schedule">Посмотреть расписание</button>`}</div>`;
 $('homeTodayPanel').hidden=!todayEvents.length&&availability!=='live';
 $('homeTodayCount').hidden=todayEvents.length===0;
 $('homeTodayCount').textContent=String(todayEvents.length);
 $('homeTodayTimeline').innerHTML=todayEvents.length?todayEvents.map(e=>`<button type="button" class="home-agenda-row ${Date.parse(e.endAt)<now?'is-past':''}" data-open-event="${esc(e.id)}"><span class="home-agenda-time">${e.allDay?'Весь день':esc(calendarEventTime(e,state.timezone))}<small>${e.allDay?'':esc(calendarEventTime(e,state.timezone,'end'))}</small></span><span class="home-agenda-subject"><b translate="no" data-public-text="${e.kind==='schedule'?'catalogue-subject':'false'}" data-private-text="${e.kind==='personal'}">${esc(subjectDisplayName(eventSubject(e)))}</b>${e.location?`<small><span translate="no" data-public-text="${e.kind==='schedule'?'address':'false'}" data-private-text="${e.kind==='personal'}">${esc(e.location)}</span></small>`:''}</span>${lessonTypeMarkup(e)}</button>`).join(''):`<p class="home-quiet">На сегодня занятий нет.</p>${next?`<button type="button" class="text-link" data-jump-date="${esc(calendarEventDate(next,state.timezone))}">Ближайший учебный день ↗</button>`:''}`;
 if(!importsPracticeSchedule())$('homeTodayTimeline').insertAdjacentHTML('beforeend',renderWeeklyBlocks(visibleWeeklyBlocks(today,today)));
 const dueTasks=state.tasks.filter(t=>!taskIsDone(t)&&taskDueAt(t,state.timezone)!==null&&taskDueAt(t,state.timezone)!<=now+7*86400000).sort((a,b)=>taskDueAt(a,state.timezone)!-taskDueAt(b,state.timezone)!).slice(0,3);
 $('homeTasksPanel').hidden=!dueTasks.length;$('homeContent').dataset.hasTasks=String(!!dueTasks.length);
 $('homeDeadlines').innerHTML=dueTasks.map(t=>`<button type="button" class="home-task-row" data-task-edit="${esc(t.id)}"><span><b><span translate="no" data-public-text="subject">${esc(subjectDisplayName(t.subject))}</span></b><span><span translate="no">${esc(t.text)}</span></span></span><small class="${taskDueAt(t,state.timezone)!<now?'is-overdue':''}">${esc(taskDeadlineLabel(t,state.timezone))}</small></button>`).join('');
}

let assessmentSnapshot:AssessmentSnapshot|null=null;
const assessmentCacheKey='last-good:assessments';
async function loadAssessments(){
  const saved=await readCache(assessmentCacheKey);
  const previous=saved&&typeof saved==='object'&&'payload' in saved?saved.payload:saved;
  const lastGood=validAssessmentSnapshot(previous)?previous:assessmentSnapshot;
  let next=lastGood;
  let retained=true;
  try{
    const {payload,offline}=await fetchPublishedData('./data/assessments.json',validAssessmentSnapshot);
    const missing = lastGood?.academicYear===payload.academicYear && lastGood.documents.length>0 && !payload.documents.length;
    const older = lastGood && (Date.parse(lastGood.checkedAt??'')||0)>(Date.parse(payload.checkedAt??'')||0);
    if(!missing&&!older){
      next=payload;retained=offline;
      if(!offline)void saveCache(assessmentCacheKey,payload);
    }
  }catch{/* Keep only the last response that passed timetable validation. */}
  if(!next)return;
  assessmentSnapshot=retained?{...next,documents:next.documents.map(doc=>({...doc,cached:true}))}:next;
  if(state.page==='schedule')renderSchedule();
}

let lastScheduleDayLinks='';
let calendarPrinting=false;
let scheduleTaskCounts=new Map<string,number>();
function renderSchedule(){
 renderChangeIndicators();
 try{sessionStorage.setItem('almazov.calendar-position',JSON.stringify({profile:JSON.stringify(state.profile),view:state.view,date:state.focusDate}));}catch{}
 const availability=scheduleView();
 const groupRequired=availability==='choose-group';
 $('page-schedule').dataset.groupRequired=String(groupRequired);
 $('page-schedule').dataset.scheduleUnavailable='false';
 $('scheduleGroupLabel').textContent=state.profile.group?`Группа ${state.profile.group}`:`${state.profile.course} курс`;
 $('scheduleGroupLabel').hidden=groupRequired;
 renderScheduleFreshness();
 const unavailable=$('scheduleUnavailable');
 unavailable.hidden=!groupRequired&&(state.scheduleMode==='kug'||(availability!=='failed'&&availability!=='unpublished'));
 unavailable.innerHTML=unavailable.hidden?'':scheduleEmptyMarkup(availability);
 if(groupRequired){state.events=[];return;}

  state.tasks=readTasks();
  scheduleTaskCounts=new Map();
  for(const task of state.tasks){
    if(taskIsDone(task)||!taskMatchesProfile(task,state.profile))continue;
    const key=subjectColorKey(task.subject);
    scheduleTaskCounts.set(key,(scheduleTaskCounts.get(key)??0)+1);
  }
  document.querySelectorAll<HTMLElement>('[data-action="import-practices"]').forEach(button=>{button.hidden=!canImportPracticeSchedule();});
  // Empty state is rendered dynamically, so its absence on first render is normal.
  document.getElementById('emptyState')?.remove();
  const allEvents=state.status==='loading'?[]:getDisplayEvents();const range=state.scheduleMode==='kug'&&state.view==='month'?monthRangeDates():rangeDates();
  const {visible:events,byDay}=indexCalendarPeriod(allEvents,range.dates,state.timezone);state.events=events;
  const sessionDates=new Set(events.flatMap(e=>e.assessment?[e.assessment.date]:[]));
  const nextAssessment=$('nextAssessment');
  const sessionHtml=nextAssessmentMarkup(allEvents,range.from,range.to,todayISO(STUDY_TIME_ZONE));
  nextAssessment.hidden=!sessionHtml;
  if(nextAssessment.innerHTML!==sessionHtml)nextAssessment.innerHTML=sessionHtml;
  const weeklyBlocks=state.scheduleMode==='kug'?[]:visibleWeeklyBlocks(range.from,range.to);
  $('page-schedule').dataset.scheduleUnavailable=String(!unavailable.hidden&&!events.length&&!weeklyBlocks.length);
  renderScheduleLead();
  $('scheduleFiltersActive').hidden=!state.search&&state.type==='all'&&state.statusFilter==='all'&&state.categoryFilter==='all';
  const notices=state.official.filter(e=>e.sourceNotice&&e.group===state.profile.group&&e.date>=range.from&&e.date<=range.to);
  document.getElementById('officialSourceNotice')?.remove();
  if(notices.length){const notice=document.createElement('aside');notice.id='officialSourceNotice';notice.className='practice-source-note';notice.setAttribute('role','note');notice.innerHTML=`<div><b>В источнике есть пересечение занятий</b><p>${esc(notices[0]!.sourceNotice??'')}</p><a href="${esc(notices[0]!.sourceUrl??sourceFor(state.profile.program,state.profile.course))}" target="_blank" rel="noopener noreferrer">Проверить официальный PDF ↗</a></div>`;$('page-schedule').prepend(notice);}

  const month=state.view==='month'||state.scheduleMode==='kug';
  const rangeLabel=month?`${formatDateRu(monthStart(state.focusDate))} — ${formatDateRu(monthEnd(state.focusDate))}`:
    range.from===range.to?longDateRu(range.from):`${formatDateRu(range.from)} — ${formatDateRu(range.to)}`;
  $('weekLabel').textContent=rangeLabel;
  $('mobilePeriodLabel').textContent=$('weekLabel').textContent;
  $('weekSubLabel').textContent=`${PROGRAMS.find(p=>p.code===state.profile.program)?.shortTitle??''} · ${state.profile.course} курс · МСК`;
  const strip=$('weekStrip');
  strip.hidden=state.scheduleMode==='kug'||state.view==='month'||state.view==='day';
  const modeNote=$('calendarModeNote');
  modeNote.textContent=state.scheduleMode==='regular'?'Показываются обычные занятия и личные события.':
    state.scheduleMode==='kug'?'Сетка дней отмечена периодами учебного года: обучение, практика, аттестация и каникулы.':
    'Обычные занятия совмещены с цветными отметками периодов КУГ.';
  document.querySelectorAll<HTMLElement>('[data-view],[data-schedule-mode]').forEach(button=>{
    const selected=button.dataset.view?button.dataset.view===state.view:button.dataset.scheduleMode===state.scheduleMode;
    button.classList.toggle('active',selected);
    button.setAttribute('aria-pressed',String(selected));
  });
  const dates=range.dates.length?range.dates:weekDates(startOfWeek(state.focusDate));
  const today=todayISO(STUDY_TIME_ZONE);
  $('scheduleToday').setAttribute('aria-pressed',String(state.scheduleMode==='regular'&&state.view==='day'&&state.focusDate===today));
  $('scheduleWeek').setAttribute('aria-pressed',String(state.scheduleMode==='regular'&&state.view==='week'&&range.from===mondayOf(today)));
  strip.style.setProperty('--visible-days',String(dates.length));
  const dayLinks=strip.hidden?'':dates.map(date=>{
    const session=sessionDates.has(date);
    return `<button class="day-pill ${date===today?'is-today':''} ${session?'has-session':''}" data-jump-date="${date}"
      ${date===today?'aria-current="date"':''} aria-label="${esc(longDateRu(date))}${session?' · '+translateText('Сессия'):''}">
      <span>${weekdayLabel(date)}</span><b>${date.slice(8,10)}</b>${session?'<em aria-hidden="true">Сессия</em>':''}
    </button>`;
  }).join('');
  if(dayLinks!==lastScheduleDayLinks){
    strip.innerHTML=dayLinks;
    lastScheduleDayLinks=dayLinks;
  }
  const mobile=!calendarPrinting&&document.documentElement.dataset.compactLayout==='true';
  const calendar=$(mobile?'mobileSchedule':'desktopSchedule');
  const inactive=$(mobile?'desktopSchedule':'mobileSchedule');
  if(inactive.firstChild)inactive.replaceChildren();
  if(state.scheduleMode==='kug'?state.kugStatus==='loading':state.status==='loading'){
    calendar.innerHTML=mobile?renderMobileSkeleton():renderSkeleton();
  }else if(state.scheduleMode==='kug'&&state.kugStatus==='error'){
    calendar.innerHTML='<div class="empty-state card"><h3>КУГ временно недоступен</h3><p>Не удалось загрузить периоды. Повторите запрос.</p><button class="btn primary" data-action="kug-retry">Повторить</button></div>';
  }else{
    const html=state.scheduleMode==='kug'?(state.view==='agenda'||state.view==='list'?renderKugAgenda(range.from,range.to):renderKugGrid(range.dates))
      :state.view==='month'?renderMonth(byDay,dates,sessionDates)
      :mobile?renderMobile(byDay,dates,sessionDates)
      :state.view==='agenda'?renderAgenda(byDay,dates)
      :state.view==='list'?renderList(events):renderCardSchedule(byDay,dates,sessionDates);
    const weekBlocksHtml=renderWeeklyBlocks(weeklyBlocks);
     const importNote=state.scheduleMode==='kug'||!canImportPracticeSchedule()||!state.importedPracticeCount?'':`<aside class="practice-source-note ${state.importedPracticeCount?'has-import':'needs-import'}"><div><b>${state.importedPracticeCount?`${importsPracticeSchedule()?'Импортировано ПЗ':'Импорт сохранён, показано официальное расписание'}: ${state.importedPracticeCount}`:'ПЗ для этой группы ещё не импортированы'}</b><small>Лекции берутся с официального сайта. Ваши ПЗ заменяют официальные только в совпадающее время. Файл группы ${esc(state.profile.group||'не выбрана')} хранится на этом устройстве.</small></div><button class="btn small" data-action="toggle-practice-import">${importsPracticeSchedule()?'Использовать официальное':'Включить свой импорт'}</button><button class="btn small" data-action="import-practices">${state.importedPracticeCount?'Обновить ПЗ':'Загрузить файл ПЗ'}</button></aside>`;
    calendar.innerHTML=importNote+weekBlocksHtml+html;
  }
  const stream=streamForGroup(state.profile.program,state.profile.group);
  const selectedCoverage=selectedGroupCoverage();
  const groupCoverage=selectedCoverage?.status==='partial'?`Для группы ${state.profile.group} данные частичные.`:'';
  const sourceStatus=state.status==='cache'?'Показано сохранённое расписание.':
    state.status==='loading'?'Загрузка…':state.status==='live'?groupCoverage:[state.message,groupCoverage].filter(Boolean).join(' ');
  $('dataHealthText').textContent=sourceStatus;
  const viewedSources=new Set([...events,...weeklyBlocks].map(event=>event.sourceUrl));
  const groupDocuments=currentScheduleDocuments.filter(document=>!document.stream||document.stream===stream||viewedSources.has(document.url));
  const viewedDocuments=groupDocuments.filter(document=>viewedSources.has(document.url));
  const documents=viewedDocuments.length?viewedDocuments:groupDocuments;
  const checkedMarkup=(checkedAt:string)=>`<span>Сверено с ИМО</span> · <time datetime="${esc(checkedAt)}">${esc(formatInstant(checkedAt,STUDY_TIME_ZONE))}</time> <span>МСК</span>`;
  const groupCheck=oldestVerification(currentScheduleDocuments,stream);
  const sharedCheck=groupCheck&&documents.every(document=>Math.floor(Date.parse(document.checkedAt)/60000)===Math.floor(Date.parse(groupCheck)/60000));
  $('scheduleVerifiedDocuments').innerHTML=documents.map(document=>
    `<li><a href="${esc(document.url)}" target="_blank" rel="noopener noreferrer">${esc(document.title)} ↗</a>
    ${sharedCheck?'':`<small>${checkedMarkup(document.checkedAt)}</small>`}</li>`
  ).join('');
  ($('sourceLink') as HTMLAnchorElement).href=STUDENT_PAGE;
  if(state.scheduleMode==='kug'){const el=document.getElementById('emptyState');el?.remove();return;}
  if(unavailable.hidden&&availability!=='loading'&&events.length===0&&weeklyBlocks.length===0){
    const el=document.createElement('div');el.id='emptyState';el.className='empty-state card';el.setAttribute('role','status');
    el.innerHTML=scheduleEmptyMarkup(availability)||'<h3>В этом периоде нет событий</h3><p>Проверьте фильтры или создайте личное событие.</p><div class="empty-actions"><button class="btn primary" data-action="new-event">Создать событие</button></div>';
    $('scheduleRoot').appendChild(el);
  }
}
function visibleWeeklyBlocks(from:string,to:string):ScheduleWeeklyBlock[]{
  const stream=streamForGroup(state.profile.program,state.profile.group);
  const query=state.search.trim().toLocaleLowerCase('ru-RU');
  return state.weeklyBlocks.filter(block=>{
    if(block.cycleDateStatus==='matrix-subcolumns')return false;
    if(block.program!==state.profile.program||block.course!==state.profile.course)return false;
    const common=['ALL','*','ОБЩИЕ','ОБЩАЯ','ВСЕ'].includes(block.group.toUpperCase());
    if(common){if(block.stream&&stream&&block.stream!==stream)return false;}
    else if(block.group!==state.profile.group)return false;
    if(!block.weekRangeStart||!block.weekRangeEnd||block.weekRangeStart>to||block.weekRangeEnd<from)return false;
    if(state.type!=='all'&&block.type!==state.type)return false;
    return !query||`${block.subject} ${block.location} ${block.teacher} ${block.stream??''} ${block.group} ${block.weekNumber}`.toLocaleLowerCase('ru-RU').includes(query);
  }).sort((a,b)=>a.weekNumber-b.weekNumber||a.start.localeCompare(b.start)||a.subject.localeCompare(b.subject,'ru'));
}
function renderWeeklyBlocks(blocks:ScheduleWeeklyBlock[]):string{
  if(!blocks.length)return '';
  return `<section class="weekly-rotation card" aria-label="Практические занятия по неделям"><header><div><span class="eyebrow">Расписание по номеру недели</span><h3>Практические занятия</h3></div><small>Даты этих циклов требуют уточнения. Они не включены в ежедневные занятия; проверьте таблицу по ссылке.</small></header><div class="weekly-rotation-list">${blocks.map(block=>`<article class="weekly-rotation-item"><div><b>${block.weekNumber}-я неделя</b><small>${block.weekRangeStart&&block.weekRangeEnd?`${formatDateRu(block.weekRangeStart)} — ${formatDateRu(block.weekRangeEnd)}`:'Период недели не указан'}</small></div><strong>${esc(block.start)}–${esc(block.end)}</strong><div class="weekly-rotation-subject"><b><span translate="no" data-public-text="subject">${esc(block.subject)}</span></b><small><span translate="${(block.location)?'no':'yes'}" data-public-text="address">${esc(block.location||'Аудитория не указана')}</span> · ${block.group==='ALL'?`поток ${esc(block.stream??'общий')}`:`группа ${esc(block.group)}`}</small></div>${block.sourceUrl?`<a href="${esc(block.sourceUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Открыть PDF-источник">PDF ↗</a>`:''}</article>`).join('')}</div></section>`;
}
function renderMobileSkeleton(){return `<div class="mobile-skeleton" aria-label="Загрузка расписания">${Array.from({length:4},()=>'<div class="skeleton-card"></div>').join('')}</div>`;}
function renderSkeleton(){const count=state.scheduleMode==='kug'?7:rangeDates().dates.length;return `<div class="calendar-skeleton" style="grid-template-columns:repeat(${count},minmax(0,1fr))">${Array.from({length:count},(_,i)=>`<div><span></span><i></i><i></i><i></i></div>`).join('')}</div>`;}
function monthRangeDates(){const from=startOfWeek(monthStart(state.focusDate));const to=addDays(startOfWeek(monthEnd(state.focusDate)),6);const dates:string[]=[];for(let d=from;d<=to;d=addDays(d,1))dates.push(d);return{from,to,dates};}
function activeKugPeriods(){return (state.kugData?.periods??[]).filter(p=>(!p.program||p.program===state.profile.program)&&String(p.course)===String(state.profile.course));}
function kugPeriodsFor(date:string){return activeKugPeriods().filter(p=>p.start<=date&&p.end>=date);}
function kugKindLabel(kind:string){return ({study:'Обучение',assessment:'Аттестация',practice:'Практика',vacation:'Каникулы',session:'Сессия'} as Record<string,string>)[kind]??'Учебный период';}
function kugTags(date:string){if(state.scheduleMode!=='combined')return '';return kugPeriodsFor(date).map(p=>`<span class="kug-day-tag kug-${esc(p.kind)}" title="${esc(p.label)}: ${esc(kugDay(p.start))} — ${esc(kugDay(p.end))}">${esc(p.label)}</span>`).join('');}
function renderKugGrid(dates:string[]){const month=state.view==='month';const columns=month?7:Math.max(1,dates.length);const heads=month?DAYS:dates.map(weekdayLabel);return `<div class="kug-calendar-grid" style="--kug-columns:${columns}">${heads.map(d=>`<div class="month-head">${d}</div>`).join('')}${dates.map(d=>{const periods=kugPeriodsFor(d);return `<article class="kug-calendar-cell ${d.slice(0,7)!==state.focusDate.slice(0,7)?'muted-month':''} ${d===todayISO(STUDY_TIME_ZONE)?'today':''}"><span class="kug-day-number">${d.slice(8,10)}</span><div class="kug-calendar-tags">${periods.map(p=>`<span class="kug-day-tag kug-${esc(p.kind)}" title="${esc(p.label)} · ${esc(kugDay(p.start))} — ${esc(kugDay(p.end))}">${esc(p.label)}</span>`).join('')||'<span class="kug-no-period">—</span>'}</div></article>`;}).join('')}</div>`;}
function renderKugAgenda(from:string,to:string){const periods=activeKugPeriods().filter(p=>p.start<=to&&p.end>=from).sort((a,b)=>a.start.localeCompare(b.start));return `<div class="agenda-list kug-agenda-list">${periods.map(p=>`<article class="agenda-item card kug-agenda-period kug-${esc(p.kind)}"><time>${esc(kugDay(p.start))}<br><b>${esc(kugDay(p.end))}</b></time><div><span class="eyebrow">${esc(kugKindLabel(p.kind))}</span><h3>${esc(p.label)}</h3><p>${esc(p.program??state.profile.program)} · ${esc(String(p.course))} курс</p></div>${p.sourceUrl?`<a class="btn small" href="${esc(p.sourceUrl)}" target="_blank" rel="noopener noreferrer">Источник ↗</a>`:''}</article>`).join('')||'<div class="empty-state card"><h3>Периодов КУГ нет</h3><p>В выбранном диапазоне не найдено периодов.</p></div>'}</div>`;}
function renderCardSchedule(byDay:Map<string,CalendarEvent[]>,dates:string[],sessionDates:Set<string>){
  const today=todayISO(STUDY_TIME_ZONE);
  const columns=Math.max(1,dates.length);
  return `<div class="schedule-card-grid ${columns===1?'single-day':''}" style="--schedule-days:${columns}">${dates.map(date=>{
    const departures=departuresOnDate(currentLessonChanges,date);
    const dayEvents=byDay.get(date)??[];
    const label=sessionDates.has(date)?'Сессия':date===today?'Сегодня':'';
    return `<section class="schedule-day-card ${sessionDates.has(date)?'has-session':''} ${date===today?'today':''}" data-drop-date="${date}">
      <header class="schedule-day-head"><div><h3>${esc(longDateRu(date))}</h3>${label?`<small>${label}</small>`:''}</div><button class="schedule-day-add" type="button" data-action="new-event" data-jump-date="${date}" aria-label="Создать событие ${esc(longDateRu(date))}">＋</button></header>
      ${kugTags(date)?`<div class="schedule-day-kug">${kugTags(date)}</div>`:''}
      <div class="schedule-event-stack">${dayEvents.map(e=>{
        if(e.assessment)return assessmentCardMarkup(e);
        const title=eventSubject(e),startDate=calendarEventDate(e,state.timezone),endDate=calendarEventDate(e,state.timezone,'end');
        const time=e.allDay?'Весь день':startDate<date?(endDate===date?`Продолжается · до ${calendarEventTime(e,state.timezone,'end')}`:'Продолжается'):endDate>date?`${calendarEventTime(e,state.timezone)} · продолжается`:`${calendarEventTime(e,state.timezone)}–${calendarEventTime(e,state.timezone,'end')}`;
        const status=e.status??'planned',personal=e.kind==='personal';
        return `<article class="calendar-event schedule-event-card ${personal?'personal':'official'} status-${status}" data-event-id="${esc(e.id)}" data-event-kind="${e.kind}" ${personal?'draggable="true"':''} style="${subjectAppearance(e)}">
          <div class="schedule-event-head"><span class="event-time">${esc(time)}</span>${status==='planned'?'':`<span class="status-badge">${esc(STATUS_LABEL[status])}</span>`}</div>
          ${lessonChangeBadge(e,currentLessonChanges)}<button type="button" class="schedule-event-open" data-public-text="${e.kind==='schedule'?'text':'false'}" data-open-event="${esc(e.id)}" aria-label="Открыть ${esc(title)}"><span class="schedule-event-title">${eventHalfMarkup(e,true)}<strong><span translate="no" data-public-text="${e.kind==='schedule'?'catalogue-subject':'false'}" data-private-text="${e.kind==='personal'}">${esc(title)}</span></strong>${taskBadge(title)}</span>${lessonTopicMarkup(e)}<span class="lesson-card-facts">${lessonTypeMarkup(e)}${lessonPlaceMarkup(e.location,e.kind==='schedule')}</span>${e.kind==='schedule'&&e.teacher?`<span class="schedule-event-meta"><span translate="no">${esc(e.teacher)}</span></span>`:''}</button>
          <div class="schedule-event-actions">${e.kind==='schedule'?`<button type="button" class="event-homework-link" data-homework-from-event="${esc(e.id)}">＋ Записать ДЗ</button>`:''}${personal?`<button class="duration-adjust" type="button" data-duration-adjust="-15" aria-label="Сократить длительность на 15 минут">−15 мин</button><button class="duration-adjust" type="button" data-duration-adjust="15" aria-label="Увеличить длительность на 15 минут">＋15 мин</button>`:''}</div>
        </article>`;
      }).join('')||(departures.length||sessionDates.has(date)?'':`<div class="schedule-day-empty">Свободный день</div>`)}${departures.map(departureMarkup).join('')}</div>
    </section>`;
  }).join('')}</div>`;
}
function eventHalfLabel(e:CalendarEvent):'1/2'|'2/2'|''{
  if(e.half==='1/2'||e.half==='2/2')return e.half;
  if(e.doublePart===1)return '1/2';
  if(e.doublePart===2)return '2/2';
  return '';
}
function lessonNumberMarkup(e:CalendarEvent){return e.type==='practice'&&e.lessonNumber?`<span class="lesson-number" title="Номер ПЗ по доступному расписанию за семестр">№${e.lessonNumber}</span>`:'';}
function lessonTopicMarkup(e:CalendarEvent){return e.topic?`<span class="lesson-topic"><span class="lesson-topic-label">Тема по программе</span><span translate="no" data-public-text="topic">${esc(e.topic.titles.join(' · '))}</span></span>`:'';}
function lessonTopicDetail(e:CalendarEvent){return topicDetailMarkup(e);}
function eventHalfMarkup(e:CalendarEvent,compact=false){const number=lessonNumberMarkup(e);const warning=e.sourceNotice?'<span class="event-source-warning" title="Пересечение в официальном источнике">⚠</span>':'';const half=eventHalfLabel(e);if(!half)return number+warning;const part=half==='1/2'?'part-1':'part-2';return `${number}${warning}<span class="event-half ${part}${compact?' compact':''}" aria-label="Часть пары ${half}">${half}</span>`;}
function eventSubject(e:CalendarEvent){return String(e.title??(('subject' in e)?e.subject:''));}
function subjectColor(e:CalendarEvent){return state.personalization.subjectColors[subjectColorKey(eventSubject(e))]||'';}
function subjectAppearance(e:CalendarEvent){const key=subjectColorKey(eventSubject(e)),color=subjectColor(e),gradient=state.personalization.subjectGradients?.[key];return `${color?`--subject-color:${color};`:''}${gradient?`--subject-paint:${gradientBackground(gradient)};--subject-top-size:12px;--subject-side-size:1px;`:''}`;}
function taskBadge(subject:string){const n=scheduleTaskCounts.get(subjectColorKey(subject));return n?`<span class="homework-badge" title="Активных заданий: ${n}">ДЗ ${n}</span>`:'';}
function renderMobile(byDay:Map<string,CalendarEvent[]>,dates:string[],sessionDates:Set<string>){
  const today=todayISO(STUDY_TIME_ZONE);
  return `<div class="mobile-days">${dates.map(d=>{
    const dayEvents=byDay.get(d)??[];
    const departures=departuresOnDate(currentLessonChanges,d);
    const tags=kugTags(d);
    return `<section class="mobile-day ${sessionDates.has(d)?'has-session':''} ${d===today?'today':''}" data-drop-date="${d}"><header><h3>${longDateRu(d)}</h3>${sessionDates.has(d)||d===today?`<b>${sessionDates.has(d)?'Сессия':'Сегодня'}</b>`:''}</header>${tags?`<div class="kug-mobile-day-tags">${tags}</div>`:''}<div class="mobile-event-list">${dayEvents.map(e=>{if(e.assessment)return assessmentCardMarkup(e);const st=e.allDay?'Весь день':calendarEventDate(e,state.timezone)===d?calendarEventTime(e,state.timezone):'00:00';const en=e.allDay?'':calendarEventDate(e,state.timezone,'end')===d?calendarEventTime(e,state.timezone,'end'):'24:00';const title=e.title??(('subject' in e)?e.subject:'');return `<div class="mobile-event-wrap"><button class="mobile-event ${e.kind==='personal'?'personal':'official'}" data-open-event="${esc(e.id)}" style="${subjectAppearance(e)}"><span class="mobile-lesson-header"><span class="mobile-event-time">${e.allDay?'Весь день':`${st}–${en}`}</span><span class="mobile-lesson-kind lesson-kind-pill lesson-kind-${e.kind==='personal'?'personal':e.type||'other'}">${icon(e.type==='lecture'?'books':e.type==='practice'?'medicine':e.type==='lab'?'flask':'calendar')}${e.kind==='personal'?'Личное':e.type==='practice'?'ПЗ':e.type==='lecture'?'Лекция':e.type==='lab'?'Лабораторная':e.type==='assessment'?'Контроль':'Занятие'}</span></span><span class="mobile-event-title">${eventHalfMarkup(e,true)}<strong><span translate="no" data-public-text="${e.kind==='schedule'?'catalogue-subject':'false'}" data-private-text="${e.kind==='personal'}">${esc(String(title))}</span></strong>${taskBadge(String(title))}</span>${lessonTopicMarkup(e)}${lessonPlaceMarkup(e.location,e.kind==='schedule')}</button>${lessonChangeBadge(e,currentLessonChanges)}${e.kind==='schedule'?`<button type="button" class="mobile-homework-link" data-homework-from-event="${esc(e.id)}">＋ Записать ДЗ</button>`:''}</div>`;}).join('')||(departures.length||sessionDates.has(d)?'':'<div class="day-empty">Свободный день</div>')}${departures.map(departureMarkup).join('')}</div></section>`;
  }).join('')}</div>`;
}
function renderMonth(byDay:Map<string,CalendarEvent[]>,dates:string[],sessionDates:Set<string>){
  const today=todayISO(STUDY_TIME_ZONE);
  return `<div class="month-grid">${DAYS.map(d=>`<div class="month-head">${d}</div>`).join('')}${dates.map(d=>{
    const dayEvents=byDay.get(d)??[];
    const classes=dayEvents.filter(e=>!e.assessment);
    const assessments=dayEvents.filter(e=>e.assessment).map(assessmentMonthMarkup).join('');
    return `<button class="month-cell ${sessionDates.has(d)?'has-session':''} ${d.slice(0,7)!==state.focusDate.slice(0,7)?'muted-month':''} ${d===today?'today':''}" data-jump-date="${d}">
      <span>${d.slice(8,10)}${departuresOnDate(currentLessonChanges,d).length?'<i class="lesson-change-dot" title="Есть изменения расписания"></i>':''}</span>
      ${assessments}<div class="month-kug-tags">${kugTags(d)}</div>
      <div>${classes.slice(0,4).map(e=>`<em class="month-event ${e.kind==='personal'?'personal':''}" style="${subjectAppearance(e)}">${lessonChangeBadge(e,currentLessonChanges,false)}${eventHalfMarkup(e,true)}${e.allDay?'Весь день':calendarEventTime(e,state.timezone)} <span translate="no" data-public-text="${e.kind==='schedule'?'catalogue-subject':'false'}" data-private-text="${e.kind==='personal'}">${esc(eventSubject(e))}</span> ${taskBadge(eventSubject(e))}</em>`).join('')}</div>
      ${classes.length>4?`<small>+${classes.length-4}</small>`:''}
    </button>`;
  }).join('')}</div>`;
}
function renderAgenda(byDay:Map<string,CalendarEvent[]>,dates:string[]){return `<div class="agenda-list">${state.scheduleMode==='combined'?dates.map(d=>kugTags(d)?`<div class="kug-agenda-day"><b>${esc(longDateRu(d))}</b>${kugTags(d)}</div>`:'').join(''):''}${dates.flatMap(d=>(byDay.get(d)??[]).map(e=>({d,e}))).map(({d,e})=>e.assessment?assessmentCardMarkup(e,true):`<article class="agenda-item card" data-open-event="${esc(e.id)}" role="button" tabindex="0" style="${subjectAppearance(e)}"><time>${esc(longDateRu(d))}<br><b>${e.allDay?'Весь день':calendarEventTime(e,state.timezone)}</b></time><div><span class="eyebrow">${e.kind==='personal'?'Личное':'Официальное'}</span><h3>${eventHalfMarkup(e,true)}<span translate="no" data-public-text="${e.kind==='schedule'?'catalogue-subject':'false'}" data-private-text="${e.kind==='personal'}">${esc(String(e.title??(('subject' in e)?e.subject:'')))}</span> ${taskBadge(eventSubject(e))}</h3>${lessonTopicMarkup(e)}<span class="lesson-card-facts">${lessonTypeMarkup(e)}${lessonPlaceMarkup(e.location,e.kind==='schedule')}</span>${e.kind==='schedule'?`<button class="btn small event-homework-link" data-homework-from-event="${esc(e.id)}">＋ Записать ДЗ</button>`:''}</div><div><span class="status-badge">${STATUS_LABEL[e.status??'planned']}</span></div></article>`).join('')||'<div class="empty-state card"><h3>Пустая повестка</h3><p>В выбранном периоде нет событий.</p></div>'}</div>`;}
function renderList(events:CalendarEvent[]){return `<div class="event-table card"><div class="table-head"><span>Дата</span><span>Время</span><span>Событие</span><span>Тип</span><span>Статус</span></div>${events.map(e=>e.assessment?assessmentCardMarkup(e,true):`<div class="table-row" data-open-event="${esc(e.id)}" role="button" tabindex="0" style="${subjectAppearance(e)}"><span>${esc(calendarEventDate(e,state.timezone))}${state.scheduleMode==='combined'&&kugTags(calendarEventDate(e,state.timezone))?`<small class="list-kug-tags">${kugTags(calendarEventDate(e,state.timezone))}</small>`:''}</span><span>${e.allDay?'Весь день':`${esc(calendarEventTime(e,state.timezone))}–${esc(calendarEventTime(e,state.timezone,'end'))}`}</span><strong class="list-event-title">${eventHalfMarkup(e,true)}<span translate="no" data-public-text="${e.kind==='schedule'?'catalogue-subject':'false'}" data-private-text="${e.kind==='personal'}">${esc(String(e.title??(('subject' in e)?e.subject:'')))}</span>${lessonTopicMarkup(e)}${e.kind==='schedule'?`<button type="button" class="event-homework-link" data-homework-from-event="${esc(e.id)}">＋ ДЗ</button>`:''}</strong><span>${lessonTypeMarkup(e)}</span><span>${STATUS_LABEL[e.status??'planned']}</span></div>`).join('')||'<div class="empty-table">Нет событий</div>'}</div>`;}
function taskStatusLabel(status:HomeworkStatus){return status==='todo'?'К выполнению':status==='in_progress'?'В процессе':'Завершено';}
function priorityLabel(priority:string){return priority==='high'?'Высокий':priority==='low'?'Низкий':'Средний';}
function formatTaskDue(value?:string){if(!value)return 'Без дедлайна';const d=new Date(value);return Number.isNaN(d.getTime())?value:new Intl.DateTimeFormat(locale(),{dateStyle:'medium',timeStyle:value.includes('T')?'short':undefined}).format(d);}
function renderTasks(){
 state.tasks=readTasks();
 const all=state.tasks.filter(t=>taskScope==='all'||taskMatchesProfile(t,state.profile));
 $('page-homework').dataset.taskState=all.length?'ready':state.tasks.length?'empty-scope':'empty';
 if(!all.length){state.taskSearch='';state.taskFilterStatus='all';state.taskFilterSubject='all';taskDueScope='all';($('taskSearch') as HTMLInputElement).value='';($('taskStatusFilter') as HTMLSelectElement).value='all';($('taskDueFilter') as HTMLSelectElement).value='all';}
 ($('taskScopeFilter') as HTMLSelectElement).value=taskScope;
 const subjects=Array.from(new Set(all.map(t=>t.subject))).sort((a,b)=>a.localeCompare(b,'ru'));
 if(!subjects.includes(state.taskFilterSubject))state.taskFilterSubject='all';
 const subjectFilter=$('taskSubjectFilter') as HTMLSelectElement;
 subjectFilter.innerHTML='<option value="all">Все предметы</option>'+subjects.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');subjectFilter.value=state.taskFilterSubject;
 const query=state.taskSearch.trim().toLocaleLowerCase('ru-RU'),now=Date.now(),today=todayISO(state.timezone);
 const filtered=all.filter(t=>(state.taskFilterStatus==='all'||(t.status??(t.done?'done':'todo'))===state.taskFilterStatus)&&(state.taskFilterSubject==='all'||t.subject===state.taskFilterSubject)&&taskDueFilter(t,taskDueScope,today,state.timezone,now)&&(!query||`${publicSearchText(t.subject)} ${t.text} ${t.link??''} ${taskKindLabel(t)} ${translateText(taskKindLabel(t))}`.toLocaleLowerCase('ru-RU').includes(query))).sort((a,b)=>Number(taskIsDone(a))-Number(taskIsDone(b))||(taskDueAt(a,state.timezone)??Infinity)-(taskDueAt(b,state.timezone)??Infinity)||b.createdAt.localeCompare(a.createdAt));
 const active=all.filter(t=>!taskIsDone(t)),overdue=active.filter(t=>(taskDueAt(t,state.timezone)??Infinity)<now);
 $('taskSummary').textContent=`${taskScope==='current'?`Группа ${state.profile.group}`:'Все группы'} · активных: ${active.length} · просрочено: ${overdue.length} · показано: ${filtered.length}. Время сроков: ${state.timezone}.`;
 renderChangeIndicators();
 $('taskList').innerHTML=filtered.length?filtered.map(t=>{const status=(t.status??(t.done?'done':'todo')) as HomeworkStatus,late=!taskIsDone(t)&&(taskDueAt(t,state.timezone)??Infinity)<now;return `<article class="task-row ${status==='done'?'done':''} ${late?'task-overdue':''}" data-task-id="${esc(t.id)}" style="--task-subject-color:${state.personalization.subjectColors[subjectColorKey(t.subject)]||'var(--accent)'}"><button class="task-check" data-task-toggle="${esc(t.id)}" aria-label="${status==='done'?'Вернуть в работу':'Отметить выполненным'}: ${esc(t.text)}" aria-pressed="${status==='done'}">${status==='done'?'✓':status==='in_progress'?'…':''}</button><div class="task-body"><div class="task-title-line"><b><span translate="no" data-public-text="subject">${esc(t.subject)}</span></b><span class="planner-kind">${esc(taskKindLabel(t))}</span><span class="priority-badge priority-${t.priority??'medium'}">${priorityLabel(t.priority??'medium')}</span></div><p><span translate="no">${esc(t.text)}</span></p><div class="task-meta"><span class="${late?'planner-overdue':''}">${late?'Просрочено · ':''}${esc(taskDeadlineLabel(t,state.timezone))}</span>${t.link?`<a href="${esc(t.link)}" target="_blank" rel="noopener noreferrer">Открыть ссылку ↗</a>`:''}${t.attachmentName?`<button class="text-link" data-task-attachment="${esc(t.id)}">Файл: <span translate="no">${esc(t.attachmentName)}</span> ↓</button>`:''}</div><small class="task-created">${esc(PROGRAMS.find(p=>p.code===t.program)?.shortTitle||t.program)} · ${t.course} курс · группа ${esc(t.group||'не указана')}</small></div><div class="task-actions"><label class="task-status-control"><span>Статус</span><select data-task-status="${esc(t.id)}" aria-label="Статус задания ${esc(t.subject)}"><option value="todo" ${status==='todo'?'selected':''}>К выполнению</option><option value="in_progress" ${status==='in_progress'?'selected':''}>В процессе</option><option value="done" ${status==='done'?'selected':''}>Завершено</option></select></label><button class="btn small" data-task-edit="${esc(t.id)}">Изменить</button><button class="btn small danger" data-task-delete="${esc(t.id)}">Удалить</button></div></article>`;}).join(''):taskEmptyStateMarkup(all.length?'filtered':state.tasks.length?'empty-scope':'empty');
 refreshControls($('page-homework'));
}

function renderFaculties(){$('facultyGrid').innerHTML=PROGRAMS.map(p=>{const published=p.publishedCourses.length;return `<article class="faculty-card card"><span class="eyebrow">${p.code}</span><h3>${esc(p.title)}</h3><p>${esc(p.faculty)}</p><div class="faculty-tags"><span>1–6 курсы</span><span>${published}/6 опубликовано</span></div><button class="btn small primary" data-pick-program="${p.code}">Открыть расписание</button></article>`;}).join('');}
function resourceCategoryFor(title:string):PersonalMaterial['category']{const s=title.toLocaleLowerCase('ru-RU');if(/лекц|lecture/.test(s))return 'lecture';if(/практик|семинар|\bpз\b|practice/.test(s))return 'practice';if(/лаборатор|lab/.test(s))return 'lab';if(/учебник|книг|book/.test(s))return 'book';return 'link';}
let topicLibraryModule:typeof import('./ui/topicLibrary.js')|undefined;
let topicLibraryLoading:Promise<typeof import('./ui/topicLibrary.js')>|undefined;
let topicLibraryRender=0,topicLibraryLimit=12;
async function renderTopicLibrary(){
 const panel=$('topicLibrary') as HTMLDetailsElement;if(!panel.open)return;
 const sequence=++topicLibraryRender,profile={...state.profile};
 const body=$('topicLibraryBody');
 if(!topicLibraryModule)body.innerHTML='<p class="muted">Открываем программы предметов…</p>';
 try{
  topicLibraryModule=await (topicLibraryLoading??=import('./ui/topicLibrary.js'));
  if(sequence!==topicLibraryRender||profile.program!==state.profile.program||profile.course!==state.profile.course)return;
  const result=topicLibraryModule.renderTopicLibrary(profile,getPreparedEvents(),($('topicSearch') as HTMLInputElement).value,($('topicType') as HTMLSelectElement).value,($('topicSemester') as HTMLSelectElement).value,topicLibraryLimit);
  $('topicLibrarySummary').textContent=result.summary;body.innerHTML=result.html;
 }catch{topicLibraryLoading=undefined;body.innerHTML='<p class="muted">Не удалось открыть каталог программ. Расписание и личные материалы доступны.</p><button type="button" class="btn" data-topic-retry>Повторить</button>';}
}
function openTopicLibrary(subject:string){
 nav('resources');($('topicLibrary') as HTMLDetailsElement).open=true;
 ($('topicSearch') as HTMLInputElement).value=subject;
 ($('topicType') as HTMLSelectElement).value='all';($('topicSemester') as HTMLSelectElement).value='all';
 topicLibraryLimit=12;refreshControls();void renderTopicLibrary();$('topicLibrary').scrollIntoView({block:'start'});
}
function resourceCategoryLabel(category:PersonalMaterial['category']){return ({lecture:'Лекции',practice:'Практика',lab:'Лабораторные',book:'Учебники / книги',link:'Полезные ссылки'} as Record<string,string>)[category]??'Полезные ссылки';}
interface ResourceView {id:string;title:string;subject:string;category:PersonalMaterial['category'];description:string;url:string;tags:string[];helpfulness?:number;type:string;official:boolean;fileMaterial:boolean;fileName?:string;size?:number;createdAt?:string;library?:boolean}
function resourceTypeFromName(name:string,url=''){const n=(name||url).toLowerCase().split(/[?#]/)[0]??'';if(/\.pdf$/.test(n))return 'pdf';if(/\.docx?$/.test(n))return 'docx';if(/\.xlsx?$/.test(n))return 'xlsx';if(/\.pptx?$/.test(n))return 'pptx';if(/\.zip$/.test(n))return 'zip';if(/\.(?:jpg|jpeg|png)$/.test(n))return 'image';return 'link';}
function resourceTypeLabel(type:string){return ({pdf:'PDF',docx:'DOCX',xlsx:'XLSX',pptx:'PPTX',zip:'ZIP',image:'JPG / PNG',link:'Веб-ссылка'} as Record<string,string>)[type]??type.toUpperCase();}
async function refreshUploadedMaterials(){try{state.fileMaterials=await listFileMaterials(materialScope(state.profile.program,state.profile.course,state.profile.group));if(navigator.storage?.persist)void navigator.storage.persist().catch(()=>false);}catch(error){state.fileMaterials=[];console.warn('IndexedDB materials unavailable',error);}if(state.page==='resources')renderResources();if(state.page==='tomorrow')renderTomorrow();}
function subjectChoices(){return Array.from(new Set([...state.official.map(e=>e.subject),...readTasks().map(t=>t.subject),...state.personalization.materials.map(m=>m.subject),...state.fileMaterials.map(m=>m.subject),...PROGRAMS.flatMap(p=>p.scheduleCourses.map(c=>`${p.shortTitle} · ${c} курс`))].filter(Boolean))).sort((a,b)=>a.localeCompare(b,'ru'));}
function getResourceItems():ResourceView[]{
 const library=String(state.profile.course)==='1'?firstCourseLibrary:[];
 const personal:ResourceView[]=state.personalization.materials.map(m=>({...m,tags:m.tags??[],type:resourceTypeFromName('',m.url),official:false,fileMaterial:false}));
 const uploaded:ResourceView[]=state.fileMaterials.map(m=>({id:m.id,title:m.title,subject:m.subject,category:m.category,description:m.description,url:'',tags:m.tags,type:resourceTypeFromName(m.fileName),official:false,fileMaterial:true,fileName:m.fileName,size:m.size,createdAt:m.createdAt}));
 return [...library,...personal,...uploaded];
}
let firstCourseLibrary:ResourceView[]=[];
let libraryStatus:'idle'|'loading'|'ready'|'error'='idle';
let resourceLimit=24,resourceFingerprint='',resourceCollection='all';
const materialFavoriteKey='almazov:library-favorites:v1';
const materialFavorites=new Set<string>((()=>{try{const v:unknown=JSON.parse(localStorage.getItem(materialFavoriteKey)||'[]');return Array.isArray(v)?v.filter((x):x is string=>typeof x==='string'):[];}catch{return [];}})());
async function loadFirstCourseLibrary(){
 if(libraryStatus==='loading'||libraryStatus==='ready')return;
 libraryStatus='loading';
 try{const {FIRST_COURSE_LIBRARY}=await import('./data/firstCourseLibrary.js');firstCourseLibrary=FIRST_COURSE_LIBRARY.map(x=>({...x,tags:[...x.tags]}));libraryStatus='ready';}
 catch{libraryStatus='error';}
 if(state.page==='resources')renderResources();if(state.page==='tomorrow')renderTomorrow();
}
const resourceDisclosureKey='almazov.resource-disclosures.v1';
const resourceDisclosure=new Map<string,boolean>((()=>{try{const value=JSON.parse(sessionStorage.getItem(resourceDisclosureKey)||'[]');return Array.isArray(value)?value.filter((row):row is [string,boolean]=>Array.isArray(row)&&typeof row[0]==='string'&&typeof row[1]==='boolean').slice(-300):[];}catch{return [];}})());
function resourceSubjectKey(subject:string){return JSON.stringify([state.profile.program,state.profile.course,state.profile.group,subjectColorKey(subject)]);}
function saveResourceDisclosures(){try{sessionStorage.setItem(resourceDisclosureKey,JSON.stringify([...resourceDisclosure].slice(-300)));}catch{}}
function setResourceSubjectsOpen(open:boolean){for(const item of getResourceItems())resourceDisclosure.set(resourceSubjectKey(item.subject),open);document.querySelectorAll<HTMLDetailsElement>('#resourceList details[data-resource-subject-key]').forEach(node=>{node.open=open;});saveResourceDisclosures();}
function renderResources(){
 const guide=document.getElementById('resourceFirstYearGuide');if(guide){guide.innerHTML=guideIntroMarkup(state.profile.course);guide.hidden=state.profile.course!==1;}

 renderKug();
 void renderTopicLibrary();
 const firstCourse=String(state.profile.course)==='1';
 if(firstCourse&&libraryStatus==='idle')void loadFirstCourseLibrary();
 $('resourceLibraryNotice').textContent=firstCourse?'Библиотека 1 курса: учебники, атласы и методички из студенческой подборки. Подбирайте издание по требованиям своего преподавателя. Файлы открываются в Google Drive; скачать их можно в просмотрщике, если владелец разрешил скачивание.':'Здесь ваши материалы. Общая библиотека пока собрана только для 1 курса.';
 const items=getResourceItems();const subjects=Array.from(new Set(items.map(x=>x.subject))).sort((a,b)=>a.localeCompare(b,'ru'));
 const subjectSel=$('resourceSubjectFilter') as HTMLSelectElement;
 // Preserve a subject selected from a lesson, including while the library is loading.
 if(state.resourceSubject!=='all'&&!subjects.includes(state.resourceSubject))subjects.unshift(state.resourceSubject);
 subjectSel.innerHTML='<option value="all">Все предметы</option>'+subjects.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');subjectSel.value=state.resourceSubject;
 const fingerprint=[state.profile.course,state.profile.program,state.profile.group,state.resourceSearch,state.resourceSubject,state.resourceCategory,state.resourceType,resourceCollection].join('|');
 if(resourceFingerprint!==fingerprint){resourceFingerprint=fingerprint;resourceLimit=24;}
 const normalized=(v:string)=>v.normalize('NFKC').toLocaleLowerCase('ru-RU').replace(/ё/g,'е');
 const q=normalized(state.resourceSearch.trim());
 const filtered=items.filter(x=>(resourceCollection==='all'||resourceCollection==='library'&&x.library||resourceCollection==='personal'&&!x.library||resourceCollection==='favorites'&&materialFavorites.has(x.id))&&(state.resourceSubject==='all'||normalized(x.subject)===normalized(state.resourceSubject))&&(state.resourceCategory==='all'||x.category===state.resourceCategory)&&(state.resourceType==='all'||x.type===state.resourceType)&&(!q||normalized(`${x.library?publicSearchText(x.title):x.title} ${x.library?publicSearchText(x.description):x.description} ${publicSearchText(x.subject)} ${(x.tags??[]).map(t=>x.library?publicSearchText(t):t).join(' ')} ${x.fileName??''}`).includes(q)));
 const visible=filtered.slice(0,resourceLimit);
 const groups=new Map<string,typeof filtered>();for(const item of visible){const group=groups.get(item.subject)??[];group.push(item);groups.set(item.subject,group);}
 $('resourceResultCount').textContent=`Показано ${visible.length} из ${filtered.length}`;$('resourceDisclosureTools').hidden=groups.size===0;
 const loading=firstCourse&&libraryStatus==='loading';const failed=firstCourse&&libraryStatus==='error';
 const message=loading?'<p class="form-note" role="status">Загружаем библиотеку…</p>':failed?'<div class="card library-notice" role="status">Библиотека не загрузилась. Ваши материалы доступны. <button class="btn small" data-library-retry>Повторить</button></div>':'';
 $('resourceList').innerHTML=message+(visible.length?Array.from(groups.entries()).map(([subject,rows])=>`<details class="resource-subject-group" data-resource-subject-key="${esc(resourceSubjectKey(subject))}" ${(resourceDisclosure.get(resourceSubjectKey(subject))??true)?'open':''}><summary><span class="resource-folder-heading"><span class="eyebrow">Предмет</span><h2><span translate="no" data-public-text="subject">${esc(subject)}</span></h2></span><span class="resource-folder-count" aria-label="Материалов: ${rows.length}">${rows.length}</span><span class="resource-folder-chevron" aria-hidden="true">⌄</span></summary><div class="resource-card-grid">${rows.map(item=>`<article class="resource-card card ${item.fileMaterial?'uploaded-resource':''}" data-public-text="${item.library?'text':'false'}" style="--resource-subject-color:${state.personalization.subjectColors[subjectColorKey(item.subject)]||'var(--accent)'}"><div class="resource-icon ${item.type==='pdf'?'pdf':item.fileMaterial?'file':'link'}" aria-hidden="true">${icon(item.library?'books':item.type==='link'?'arrow':'paperclip')}</div><div class="resource-main"><div class="resource-card-tags"><span class="resource-category">${resourceCategoryLabel(item.category)}</span><span class="resource-type">${esc(resourceTypeLabel(item.type))}</span><span class="resource-origin">${item.library?'Библиотека 1 курса':item.fileMaterial?'Файл на устройстве':'Моя ссылка'}</span>${item.tags.map(tag=>`<span class="resource-tag"><span translate="no" data-public-text="${item.library?'text':'false'}" data-private-text="${!item.library}">${esc(tag)}</span></span>`).join('')}${item.helpfulness?`<span class="resource-rating">★ ${item.helpfulness}/5</span>`:''}</div><h3><span translate="no" data-public-text="${item.library?'text':'false'}" data-private-text="${!item.library}">${esc(item.title)}</span></h3><p><span translate="${(item.description)?'no':'yes'}" data-public-text="${item.library?'text':'false'}" data-private-text="${!item.library&&!!item.description}">${esc(item.description||'Описание не добавлено.')}</span></p>${item.fileName?`<small>${esc(item.fileName)} · ${formatBytes(item.size??0)}</small>`:''}</div><div class="resource-card-actions">${item.fileMaterial?`<button class="btn small primary" data-material-download="${esc(item.id)}">Скачать ↓</button><button class="btn small" data-material-open="${esc(item.id)}">Открыть ↗</button>`:`<a class="btn small primary" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${item.library?'Открыть в Drive ↗':'Открыть ↗'}</a>${!item.library&&item.type==='pdf'?`<a class="btn small" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" download>Скачать</a>`:''}`}<button class="btn small" data-material-favorite="${esc(item.id)}" aria-pressed="${materialFavorites.has(item.id)}" aria-label="${esc((materialFavorites.has(item.id)?'Убрать из избранного: ':'В избранное: ')+item.title)}">${materialFavorites.has(item.id)?'★ В избранном':'☆ В избранное'}</button>${!item.library?`<button class="btn small danger" data-material-delete="${esc(item.id)}">Удалить</button>`:''}</div></article>`).join('')}</div></details>`).join(''):loading||failed?'':`<div class="empty-state card"><div class="empty-icon" aria-hidden="true">${icon('books')}</div><h3>Материалы не найдены</h3><p>Измените фильтры или добавьте свой материал.</p><button class="btn" data-action="new-material">＋ Добавить ссылку</button></div>`)+(filtered.length>visible.length?'<div class="library-more"><button class="btn" data-library-more>Показать ещё 24</button></div>':'');
 refreshControls();
}
function formatBytes(bytes:number){if(bytes<1024)return `${bytes} Б`;if(bytes<1024*1024)return `${(bytes/1024).toFixed(0)} КБ`;return `${(bytes/(1024*1024)).toFixed(1)} МБ`;}

function kugDay(value:string){const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value);return match?`${match[3]}.${match[2]}.${match[1]}`:value;}
function kugSourceStatus(status:string){return status==='live-verified'?'PDF проверен · SHA-256 подтверждён':status==='verified-bootstrap'?'Базовый график · проверьте актуальный документ':status==='source-linked-pending-sync'?'Документ найден · данные ожидают синхронизации':status==='published'?'Опубликовано · источник доступен':'Статус источника не подтверждён';}
function renderKug(){
  $('resourceKugSummary').textContent=`${PROGRAMS.find(p=>p.code===state.profile.program)?.shortTitle||state.profile.program} · ${state.profile.course} курс · обучение, сессия и каникулы`;
  $('kugContext').textContent=`${state.profile.course} курс · ${state.profile.group||'группа не выбрана'}`;
  const statusEl=$('kugDataStatus');const periodsEl=$('kugPeriods');const sourcesEl=$('kugSources');
  if(state.kugStatus==='loading'){
    statusEl.innerHTML='<span class="status-dot loading"></span> Загружаем официальный календарный учебный график…';
    periodsEl.innerHTML=renderSkeletonCards(2);sourcesEl.innerHTML='<div class="skeleton-card"></div>';
    return;
  }
  if(state.kugStatus==='error'||!state.kugData){
    statusEl.innerHTML='<span class="status-dot bad"></span> Не удалось загрузить данные КУГ. Пары и даты аттестации не будут придуманы.';
    periodsEl.innerHTML='<div class="empty-state compact"><h3>Данные временно недоступны</h3><p>Проверь соединение с сетью и повтори запрос.</p><button class="btn primary" data-action="kug-retry">Повторить</button></div>';
    sourcesEl.innerHTML='<p class="muted">Официальные документы доступны на сайте института.</p>';
    return;
  }
  const course=String(state.profile.course);const periods=state.kugData.periods.filter(x=>(!x.program||x.program===state.profile.program)&&String(x.course)===course).slice().sort((a,b)=>a.start.localeCompare(b.start));
  const sources=state.kugData.sources.filter(x=>(!x.program||x.program===state.profile.program)&&String(x.course)===course);
  const updated=state.kugData.generatedAt?new Intl.DateTimeFormat(locale(),{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'}).format(new Date(state.kugData.generatedAt)):'дата обновления неизвестна';
  statusEl.innerHTML=`<span class="status-dot ok"></span> Данные источника · обновление ${esc(updated)} · ${periods.length} периодов`;
  periodsEl.innerHTML=periods.length?periods.map(x=>`<article class="kug-period kug-${esc(x.kind)}"><div class="kug-period-mark">${x.kind==='assessment'?'А':x.kind==='vacation'?'К':x.kind==='practice'?'П':'У'}</div><div class="kug-period-main"><b>${esc(x.label||'Учебный период')}</b><span>${esc(kugDay(x.start))} — ${esc(kugDay(x.end))}${x.semester?` · семестр ${x.semester}`:''}</span></div>${x.sourceUrl?`<a class="btn small" href="${esc(x.sourceUrl)}" target="_blank" rel="noopener noreferrer">Источник ↗</a>`:''}</article>`).join(''):'<div class="empty-state compact"><h3>Периоды не опубликованы</h3><p>В доступном официальном источнике пока нет подтверждённых периодов для выбранного курса. Проверьте PDF по ссылке справа.</p></div>';
  sourcesEl.innerHTML=sources.length?sources.map(x=>`<article class="kug-source"><div><b><span translate="no" data-public-text="text">${esc(x.title)}</span></b><small>${esc(kugSourceStatus(x.status))} · периодов в данных: ${x.periods}</small></div><a class="btn small" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${x.status==='verified-bootstrap'?'Все документы ↗':'Открыть источник ↗'}</a></article>`).join(''):'<div class="empty-state compact"><h3>Источник не найден</h3><p>Для выбранного курса не найден отдельный PDF в текущем snapshot.</p><a class="btn" href="https://education.almazovcentre.ru/about_institute/programm/specialist_programme/student/" target="_blank" rel="noopener noreferrer">Все официальные документы ↗</a></div>';
}
let addressScope:'group'|'course'|'all'='group';
function renderAddresses(){
  const container=$('addressList');if(!container)return;
  const profile=state.profile;
  const label=$('addressScopeStatus');
  const rows=[...state.official,...state.weeklyBlocks].filter(e=>e.program===profile.program&&e.course===profile.course&&(addressScope!=='group'||('date' in e?eventAppliesToGroup(e,{...profile,stream:streamForGroup(profile.program,profile.group)}):e.group===profile.group)));
  const result=groupAddressPlaces(ALMAZOV_ADDRESSES,rows);
  const loading=state.status==='loading';
  const available=addressScope==='all'?result.places:loading?[]:result.places.filter(x=>x.locations.length);
  if(label)label.textContent=addressScope==='all'?`Все учебные площадки · ${available.length}`:`${PROGRAMS.find(x=>x.code===profile.program)?.shortTitle??profile.program} · ${profile.course} курс · ${addressScope==='group'?'группа '+profile.group:'все группы'} · ${loading?'загружаем…':'мест занятий: '+available.length}`;
  document.querySelectorAll<HTMLButtonElement>('[data-address-scope]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.addressScope===addressScope)));
  const q=($('addressSearch') as HTMLInputElement)?.value.trim().toLocaleLowerCase('ru')??'';
  const selected=available.filter(item=>!q||[item.name,item.address,...item.members.flatMap(x=>[x.name,x.address,...x.aliases??[]]),...item.locations,...item.subjects].map(value=>publicSearchText(value)).join(' ').toLocaleLowerCase('ru').includes(q));
  container.innerHTML=addressPlacesMarkup(selected);
  if(!selected.length)container.innerHTML='<p class="card address-empty">'+(loading&&addressScope!=='all'?'Загружаем места занятий…':q?'Ничего не найдено. Попробуйте название площадки или улицы.':'В расписании пока нет подтверждённых адресов. Откройте все площадки.')+'</p>';
}
async function loadKugData(){
  state.kugStatus='loading';renderKug();
  try{
    const {payload}=await fetchPublishedData('./data/kug.json',(value):value is KugPayload=>Boolean(value&&typeof value==='object'&&Array.isArray((value as KugPayload).sources)&&Array.isArray((value as KugPayload).periods)));
    state.kugData=payload;state.kugStatus='ready';
  }catch{state.kugStatus='error';}
  renderKug();
}
function renderFaq(filter=''){const q=filter.trim().toLowerCase();const items=FAQ.filter(x=>(state.faqCategory==='Все'||x.category===state.faqCategory)&&(`${x.question} ${x.answer} ${translateText(x.question)} ${translateText(x.answer)}`).toLowerCase().includes(q));$('faqCategories').innerHTML=['Все',...Array.from(new Set(FAQ.map(x=>x.category)))].map(c=>`<button class="chip-button ${c===state.faqCategory?'active':''}" data-faq-category="${esc(c)}">${esc(c)}</button>`).join('');$('faqPopular').innerHTML=FAQ.filter(x=>x.popular).slice(0,4).map(x=>`<button class="faq-popular" data-faq-open="${esc(x.id)}"><b>${esc(x.question)}</b><small>${esc(x.category)}</small></button>`).join('');$('faqList').innerHTML=items.length?items.map(x=>`<details id="faq-${esc(x.id)}"><summary>${esc(x.question)}<span>+</span></summary><p>${esc(x.answer)}</p></details>`).join(''):`<div class="empty-state compact card"><h3>Ничего не найдено</h3><p>Попробуйте изменить запрос или категорию.</p><a class="btn" href="https://t.me/R1vlFlow_GY" target="_blank" rel="noopener noreferrer">Написать в Telegram ↗</a></div>`;}
function renderTeacherSettings(){const box=$('subjectTeacherSettings');if(!box)return;const subjects=Array.from(new Set(state.official.filter(e=>eventAppliesToGroup(e,{...state.profile,stream:streamForGroup(state.profile.program,state.profile.group)})).map(e=>e.subject))).sort((a,b)=>a.localeCompare(b,'ru'));box.innerHTML=subjects.length?subjects.map(subject=>{const key=subjectColorKey(subject),value=state.personalization.subjectTeachers[key]||'';return '<label class="teacher-setting-row" data-public-text="text"><span><b data-public-text="subject">'+esc(subject)+'</b><small>Имя преподавателя появится в расписании</small></span><input type="text" data-subject-teacher="'+esc(key)+'" value="'+esc(value)+'" maxlength="120" autocomplete="off" placeholder="ФИО преподавателя" aria-label="Преподаватель: '+esc(subject)+'"></label>';}).join(''):'<p class="muted">Загрузите расписание выбранной группы, чтобы добавить преподавателей.</p>'; }
function renderScheduleFreshness(){
 const status=scheduleView();
 const checked=oldestVerification(currentScheduleDocuments,streamForGroup(state.profile.program,state.profile.group));
 const delayed=checked!==undefined&&Date.now()-Date.parse(checked)>2*60*60*1000;
 const parts:string[]=[];
 if(status==='live'||status==='cache'||status==='partial'){
   parts.push(checked?`Сверено с ИМО · ${formatInstant(checked,STUDY_TIME_ZONE)} МСК`:'Дата сверки с ИМО недоступна.');
   if(status==='cache'||(delayed&&status==='live'))parts.push(checked?'Показана последняя подтверждённая версия.':'Показано сохранённое расписание.');
   if(delayed&&status==='partial')parts.push('Сверка расписания задерживается.');
   if(status==='partial')parts.push('Расписание может быть неполным.');
 }
 for(const id of ['homeFreshness','scheduleFreshness']){
   const element=$(id);
   element.hidden=parts.length===0;
   element.dataset.delayed=String(delayed||status==='cache'||status==='partial');
   const caption=parts.join(' · ');
   if(element.dataset.caption!==caption){
     element.dataset.caption=caption;
     element.innerHTML=parts.map(part=>`<span>${esc(part)}</span>`).join(' · ');
   }
 }
}
function renderScheduleUpdateSettings(){
 const status=scheduleView();
 $('syncLabel').textContent=status==='choose-group'?'Выберите группу':status==='loading'?'Загрузка расписания…':status==='live'?'Расписание загружено':
   status==='cache'?'Показано сохранённое расписание.':status==='partial'?'Расписание может быть неполным.':
   status==='unpublished'?'Расписание пока не опубликовано':'Расписание пока недоступно.';
 $('statusDot').className=status==='live'?'ok':status==='cache'||status==='partial'?'cache':status==='loading'?'loading':'bad';
 const profile=historyProfile();
 const latestChange=state.profile.group?readGroupHistory(profile)?.batches[0]?.at:undefined;
 const unread=unreadGroupChanges(profile);
 const parts=scheduleLoadedAt?[`Загружено на этом устройстве · ${formatInstant(scheduleLoadedAt,STUDY_TIME_ZONE)} МСК`]:[];
 if(latestChange)parts.push(`Последнее обнаруженное изменение · ${formatInstant(latestChange,STUDY_TIME_ZONE)} МСК`);
 if(unread)parts.push(`Новых изменений: ${unread}`);
 $('scheduleHistory').textContent=parts.join(' · ');
}
function renderSettings(){
 refreshNotificationSettings();
 renderScheduleUpdateSettings();
 ($('textScale') as HTMLSelectElement).value=String(state.personalization.textScale);
 if(($('settingsTeachers') as HTMLDetailsElement).open)renderTeacherSettings();
 if(($('settingsSubjectColors') as HTMLDetailsElement).open)renderSubjectColorSettings();
  const theme=themeMode();document.querySelectorAll<HTMLButtonElement>('[data-theme-choice]').forEach(button=>{const selected=button.dataset.themeChoice===theme;button.classList.toggle('active',selected);button.setAttribute('aria-checked',String(selected));});
  for(const slot of ['double1','double2'] as const){
    const sample=document.querySelector<HTMLElement>(`[data-slot="${slot}"] .schedule-color-sample`);
    const gradient=state.personalization[slot==='double1'?'double1Gradient':'double2Gradient'];
    if(sample)sample.style.background=gradientBackground(gradient??'')||state.personalization[slot];
  }
}
function renderSubjectColorSettings(){
 const colors=$('subjectColorSettings');
 const subjects=Array.from(new Set(state.official.filter(e=>eventAppliesToGroup(e,historyProfile())).map(e=>e.subject))).sort((a,b)=>a.localeCompare(b,'ru'));
 colors.innerHTML=subjects.length?subjects.map(subject=>{
   const key=subjectColorKey(subject);
   const paint=gradientBackground(state.personalization.subjectGradients?.[key]??'')||state.personalization.subjectColors[key]||'#7892bf';
   return `<button type="button" class="schedule-color-choice" data-subject-color-trigger="${esc(key)}" aria-label="Выбрать цвет предмета ${esc(subject)}" aria-haspopup="dialog"><span class="schedule-color-sample" aria-hidden="true" style="background:${paint}"></span><b data-public-text="subject">${esc(subject)}</b></button>`;
 }).join(''):'<p class="muted">Загрузите расписание выбранной группы, чтобы настроить цвета предметов.</p>';
}
function renderProfilePage(){
 const avatar=state.personalization.avatarDataUrl?`<div class="avatar large" style="background-image:url('${state.personalization.avatarDataUrl}')"></div>`:`<div class="avatar large">${avatarIcon(normalizeAvatarPreset(state.personalization.avatarPreset))}</div>`;
 $('profileSummary').innerHTML=`<div class="profile-large">${avatar}<div><p class="eyebrow">Личное пространство</p><h2>${esc(state.personalization.displayName||'Мой профиль')}</h2><p>Ваше имя и оформление остаются с вами при смене расписания.</p></div><button class="btn primary" data-action="profile">Настроить профиль</button></div><div class="profile-grid"><div class="card profile-stat"><span>Активные задачи</span><b>${readTasks().filter(t=>(t.status??'todo')!=='done').length}</b></div><div class="card profile-stat"><span>Личные данные</span><b>На этом устройстве</b></div></div>`;
}
function renderAvatarEditor(){
 const preview=$('avatarPreview');preview.innerHTML=state.avatarDataDraft?'':avatarIcon(normalizeAvatarPreset(state.avatarPresetDraft));preview.style.backgroundImage=state.avatarDataDraft?`url("${state.avatarDataDraft}")`:'';
 const presets=$('avatarPresets');if(!presets.children.length)presets.innerHTML=AVATAR_PRESETS.map(p=>`<button type="button" class="avatar-option" data-avatar-preset="${p.id}" aria-label="${p.label}" title="${p.label}"><span class="avatar-option-icon">${avatarIcon(p.id)}</span><span>${p.label}</span><i class="avatar-option-check" aria-hidden="true">✓</i></button>`).join('');
 presets.querySelectorAll<HTMLButtonElement>('[data-avatar-preset]').forEach(button=>button.setAttribute('aria-pressed',String(!state.avatarDataDraft&&button.dataset.avatarPreset===normalizeAvatarPreset(state.avatarPresetDraft))));
 $('profilePreviewName').setAttribute('translate',($('profileNickname') as HTMLInputElement).value.trim()?'no':'yes');$('profilePreviewName').textContent=($('profileNickname') as HTMLInputElement).value.trim()||'Мой профиль';renderProfilePalette();
}
async function loadSupport(){if(state.supportStatus==='loading')return;state.supportStatus='loading';renderSupport();try{state.ticketList=await listTickets();state.supportStatus='ready';if(state.ticketSelected)await loadTicketDetail(state.ticketSelected);}catch{state.supportStatus='error';}renderSupport();}
async function loadTicketDetail(id:string){try{const t=await getTicket(id);state.ticketList=[...state.ticketList.filter(x=>x.id!==id),t];state.ticketSelected=id;}catch{state.ticketSelected='';}}
function renderSupport(){
 const list=$('ticketList');const selected=state.ticketList.find(x=>x.id===state.ticketSelected);
 if(state.supportStatus==='loading'){list.innerHTML=renderSkeletonCards(3);$('ticketDetail').innerHTML='<div class="empty-state card"><p>Загружаем обращения…</p></div>';return;}
 if(state.supportStatus==='error'){list.innerHTML='<div class="empty-state card"><h3>Не удалось открыть локальные обращения</h3><button class="btn" data-action="support-retry">Повторить</button></div>';$('ticketDetail').innerHTML='';return;}
 list.innerHTML=state.ticketList.length?state.ticketList.map(t=>`<button class="ticket-row ${t.id===state.ticketSelected?'active':''}" data-ticket="${esc(t.id)}"><span>${esc(t.number)}</span><b><span translate="no">${esc(t.subject)}</span></b><small>${t.localOnly?'Только на устройстве':'Отправлено'} · ${ticketStatusLabel(t.status)} · ${new Intl.DateTimeFormat(locale(),{dateStyle:'medium'}).format(new Date(t.updatedAt))}</small></button>`).join(''):'<div class="empty-state compact"><h3>Обращений пока нет</h3><p>Создайте локальную запись, если FAQ не помог.</p></div>';
 if(!selected){$('ticketDetail').innerHTML='<div class="empty-state card"><h3>Выберите обращение</h3><p>Или создайте новое.</p></div>';return;}
 const localNotice=selected.localOnly?'<p class="form-note" role="status">Сохранено только на этом устройстве. Запись не отправлена в поддержку и не синхронизируется.</p>':'';
 const attachments=selected.attachments.length?`<div class="form-note"><b>Вложения хранятся локально</b><ul>${selected.attachments.map(a=>`<li><span translate="no">${esc(a.name)}</span> · ${Math.ceil(a.size/1024)} КБ</li>`).join('')}</ul></div>`:'';
 $('ticketDetail').innerHTML=`<article class="ticket-detail card"><div class="ticket-head"><div><span class="eyebrow">${esc(selected.number)}</span><h2><span translate="no">${esc(selected.subject)}</span></h2><p>${ticketStatusLabel(selected.status)} · ${esc(selected.priority)}</p></div><button class="btn small" data-action="support-close">Закрыть</button></div>${localNotice}${attachments}<div class="message-list">${(selected.messages??[]).map(m=>`<div class="message ${m.authorType==='support'?'support':''}"><b>${m.authorType==='support'?'Поддержка':selected.localOnly?'Личная заметка':'Вы'}</b><p>${esc(m.body)}</p><small>${new Date(m.createdAt).toLocaleString(locale())}</small></div>`).join('')}</div><form id="ticketReplyForm" class="reply-form"><textarea id="ticketReply" rows="4" placeholder="${selected.localOnly?'Добавить личную заметку…':'Добавить сообщение…'}" aria-label="${selected.localOnly?'Личная заметка':'Ответ по тикету'}"></textarea><button class="btn primary" type="submit">${selected.localOnly?'Добавить заметку':'Отправить'}</button></form></article>`;
}
function ticketStatusLabel(s:SupportTicket['status']){return({new:'Новое',in_progress:'В работе',waiting_user:'Ожидает ответа',resolved:'Решено',closed:'Закрыто'} as Record<string,string>)[s]??s;}
function renderSkeletonCards(n:number){return `<div class="skeleton-stack">${Array.from({length:n},()=>'<div class="skeleton-card"></div>').join('')}</div>`;}
function openModal(id:string){const modal=$(id);closeAllModals();refreshControls();const modalBody=modal.querySelector<HTMLElement>('.modal-body');if(modalBody)modalBody.scrollTop=0;modal.classList.add('open');modal.setAttribute('aria-hidden','false');document.body.classList.add('modal-open');const focus=modal.querySelector<HTMLElement>('.ui-select-trigger,.ui-date-trigger,button:not([disabled]),input:not([type=hidden]),textarea');focus?.focus();}
function closeModal(id:string){const modal=document.getElementById(id);if(!modal)return;modal.classList.remove('open');modal.setAttribute('aria-hidden','true');if(!document.querySelector('.modal-backdrop.open'))document.body.classList.remove('modal-open');}
function closeAllModals(){document.querySelectorAll<HTMLElement>('.modal-backdrop.open').forEach(modal=>{modal.classList.remove('open');modal.setAttribute('aria-hidden','true');});document.body.classList.remove('modal-open');}
function loadAppearance(){state.personalization=readPersonalization();state.double1=state.personalization.double1;state.double2=state.personalization.double2;}
function luminance(hex:string){const values=hex.replace('#','').match(/.{2}/g)?.map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4))??[0,0,0];return .2126*values[0]!+.7152*values[1]!+.0722*values[2]!;}
function applyAppearance(){state.personalization=readPersonalization();document.documentElement.style.setProperty('--text-scale',String(state.personalization.textScale/100));document.documentElement.dataset.largeText=String(state.personalization.textScale>=120);const accent=state.personalization.accentColor;document.documentElement.style.setProperty('--profile-foreground',state.personalization.accentStyle==='gradient'?gradientForeground(state.personalization.accentGradient):luminance(accent)>.42?'#172033':'#ffffff');for(const slot of ['double1','double2'] as const){const id=state.personalization[slot==='double1'?'double1Gradient':'double2Gradient'];document.documentElement.style.setProperty('--'+slot+'-paint',id?gradientBackground(id):'');document.documentElement.style.setProperty('--'+slot+'-ink',id?gradientForeground(id):'');}document.documentElement.style.setProperty('--profile-background',appearanceBackground(accent,state.personalization.accentStyle,state.personalization.accentGradient));document.documentElement.style.setProperty('--accent',accent);document.documentElement.style.setProperty('--accent-hover',accent);document.documentElement.style.setProperty('--focus',accent);document.documentElement.style.setProperty('--accent-foreground',luminance(accent)>.42?'#111827':'#ffffff');document.documentElement.style.setProperty('--double1',state.personalization.double1||state.double1);document.documentElement.style.setProperty('--double2',state.personalization.double2||state.double2);}
function saveAppearance(){state.personalization=updatePersonalization({double1:state.double1,double2:state.double2});applyAppearance();}

function renderProfileOptions(){const ps=$('programSelect') as HTMLSelectElement,cs=$('courseSelect') as HTMLSelectElement,gs=$('groupSelect') as HTMLSelectElement;ps.innerHTML=PROGRAMS.map(p=>`<option value="${p.code}">${esc(p.title)} · ${p.code}</option>`).join('');cs.innerHTML=([1,2,3,4,5,6] as Course[]).map(c=>`<option value="${c}">${c} курс</option>`).join('');gs.innerHTML=groupOptions(state.profile.program,state.profile.course).map(g=>{if(!g)return '<option value="">— группы не опубликованы —</option>';const stream=streamForGroup(state.profile.program,g)??'';const coverage=state.coverage?.streams?.[stream]?.groups?.[g]??state.coverage?.groups?.[g];return `<option value="${esc(g)}">${esc(g)}${coverage?.status==='partial'?' · данные частичные':''}</option>`;}).join('');ps.value=state.profile.program;cs.value=String(state.profile.course);gs.value=state.profile.group;ensureCurrentGroupOption('groupSelect');}
function openProfileModal(){
 state.personalization=readPersonalization();state.avatarPresetDraft=state.personalization.avatarPreset;state.avatarDataDraft=state.personalization.avatarDataUrl;
 ($('profileNickname') as HTMLInputElement).value=state.personalization.displayName;($('profileAccent') as HTMLInputElement).value=state.personalization.accentColor;profileAccentStyleDraft=state.personalization.accentStyle||'solid';profileGradientDraft=state.personalization.accentGradient||'';renderAvatarEditor();
 openModal('profileModal');
}
function saveProfile(){
 const nickname=($('profileNickname') as HTMLInputElement).value.trim();
 if(nickname && !/^[\p{L}\p{N}_. -]{2,36}$/u.test(nickname)){toast('Имя должно содержать 2–36 букв, цифр, пробелов, точек, дефисов или подчёркиваний.','error');return;}
 state.personalization=updatePersonalization({displayName:nickname,accentColor:($('profileAccent') as HTMLInputElement).value,accentStyle:profileAccentStyleDraft,accentGradient:profileAccentStyleDraft==='gradient'?profileGradientDraft||undefined:undefined,avatarPreset:state.avatarPresetDraft||state.personalization.avatarPreset,avatarDataUrl:state.avatarDataDraft||''});
 saveAppearance();closeModal('profileModal');render();toast('Профиль сохранён');
}
async function cropAvatar(file:File):Promise<string>{if(file.size>MAX_AVATAR_FILE_SIZE)throw new Error('Изображение должно быть не больше 20 МБ.');if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Поддерживаются JPG, PNG и WebP.');const url=URL.createObjectURL(file);try{const img=new Image();img.src=url;await new Promise<void>((resolve,reject)=>{img.onload=()=>resolve();img.onerror=()=>reject(new Error('Не удалось открыть изображение.'));});const size=Math.min(img.naturalWidth,img.naturalHeight);if(!size)throw new Error('Изображение пустое.');const canvas=document.createElement('canvas');canvas.width=256;canvas.height=256;const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Кадрирование недоступно в этом браузере.');ctx.drawImage(img,(img.naturalWidth-size)/2,(img.naturalHeight-size)/2,size,size,0,0,256,256);return canvas.toDataURL('image/webp',0.82);}finally{URL.revokeObjectURL(url);}}
function prepareTaskSubjectOptions(){setTaskSubjects([...state.official.filter(e=>eventAppliesToGroup(e,historyProfile())).map(e=>e.subject),...readTasks().filter(t=>taskMatchesProfile(t,state.profile)).map(t=>t.subject)]);}
function openTask(subjectPrefill='',duePrefill='',task?:HomeworkTask){
 editingTaskId=task?.id??'';
 ($('taskSubject') as HTMLInputElement).value=subjectDisplayName(subjectPrefill);($('taskText') as HTMLTextAreaElement).value=task?.text??'';
 const at=task?taskDueAt(task,state.timezone):null;
 ($('taskDate') as HTMLInputElement).value=task?.due?(task.due.includes('T')&&at!==null?localDateTimeInput(new Date(at).toISOString(),task.dueTimeZone||state.timezone):task.due+'T23:59'):duePrefill;
 ($('taskKind') as HTMLSelectElement).value=task?.kind??'homework';($('taskPriority') as HTMLSelectElement).value=task?.priority??'medium';
 ($('taskLink') as HTMLInputElement).value=task?.link??'';($('taskAttachment') as HTMLInputElement).value='';($('taskRemoveAttachment') as HTMLInputElement).checked=false;
 $('taskExistingAttachment').textContent=task?.attachmentName?`Сохранённый файл: ${task.attachmentName}`:'';$('taskRemoveAttachmentLabel').hidden=!task?.attachmentName;
 $('taskScopeNotice').textContent=`${task?.course??state.profile.course} курс · группа ${task?.group||state.profile.group}. ${(task?.dueTimeZone||state.timezone)==='Europe/Moscow'?'Московское время':task?.dueTimeZone||state.timezone}.`;
 $('taskNotice').textContent=task?'Изменения сохранятся в существующем задании.':subjectPrefill?(duePrefill?'Срок предложен по следующему занятию. При необходимости измените его.':'Предмет выбран. При необходимости укажите срок.'):'Срок можно оставить пустым.';
 $('taskModalTitle').textContent=task?'Изменить задание':'Новое задание';($('taskExtras') as HTMLDetailsElement).open=!!(task?.link||task?.attachmentName);$('taskAttachmentLabel').textContent='Прикрепить файл';prepareTaskSubjectOptions();refreshControls();openModal('taskModal');
}
function openTaskFromEvent(id:string){const clicked=state.events.find(e=>e.id===id)||getPreparedEvents(state.homePersonal).find(e=>e.id===id);if(!clicked||clicked.kind!=='schedule')return;const subject=eventSubject(clicked),now=Date.now(),threshold=Math.max(now,Date.parse(clicked.startAt)+1000);const next=getPreparedEvents().filter(e=>e.kind==='schedule'&&subjectColorKey(eventSubject(e))===subjectColorKey(subject)&&!(clicked.doubleOf&&e.doubleOf===clicked.doubleOf)&&Date.parse(e.startAt)>=threshold).sort((a,b)=>a.startAt.localeCompare(b.startAt))[0];openTask(subject,next?localDateTimeInput(next.startAt,state.timezone):'');}
function fileAsDataUrl(file:File):Promise<string>{return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(new Error('Не удалось прочитать файл.'));reader.onload=()=>typeof reader.result==='string'?resolve(reader.result):reject(new Error('Неверный формат файла.'));reader.readAsDataURL(file);});}
let practicePreviewRequest=0;
function openPracticeImporter(){
 if(!canImportPracticeSchedule()){toast('Для 1–3 курсов ПЗ загружаются из официального расписания. Импорт доступен с 4 курса.','error');return;}
 practicePreviewRequest++;
 state.practiceImportDraft=[];
 const input=$('practiceImportFile') as HTMLInputElement;input.value='';
 state.practiceImportGroup=state.profile.group;
 ($('practiceImportGroup') as HTMLInputElement).value=state.practiceImportGroup;
 $('practiceImportScope').textContent=`${PROGRAMS.find(p=>p.code===state.profile.program)?.title??state.profile.program} · ${state.profile.course} курс`;
 $('practiceImportFileName').textContent='Файл не выбран.';
 $('practiceImportPreview').textContent='Импортируйте файл, чтобы проверить найденные занятия перед сохранением.';
 $('practiceImportNotice').textContent='';
 ($('practiceImportReplace') as HTMLInputElement).checked=false;
 const save=document.querySelector<HTMLButtonElement>('[data-action="save-practice-import"]');if(save)save.disabled=true;
 openModal('practiceImportModal');
 if(!state.practiceImportGroup)$('practiceImportNotice').textContent='Укажите группу ниже, затем выберите файл.';
}
async function previewPracticeImport(file?:File){
 const request=++practicePreviewRequest;
 state.practiceImportDraft=[];const save=document.querySelector<HTMLButtonElement>('[data-action="save-practice-import"]');if(save)save.disabled=true;
 if(!file){$('practiceImportFileName').textContent='Файл не выбран.';$('practiceImportPreview').textContent='Импортируйте файл, чтобы проверить найденные занятия перед сохранением.';return;}
 $('practiceImportFileName').textContent=`Выбран файл: ${file.name}`;$('practiceImportNotice').textContent='';
 try{
  state.practiceImportGroup=($('practiceImportGroup') as HTMLInputElement).value.trim();
  if(!state.practiceImportGroup)throw new Error('Укажите группу, для которой загружаете ПЗ.');
  const target={...state.profile,group:state.practiceImportGroup};
  const rows=await parsePracticeScheduleFile(file,target);
  if(request!==practicePreviewRequest)return;
  state.practiceImportDraft=rows;
  if(!rows.length)throw new Error('Для указанной группы не нашёл занятий. Проверьте курс, группу и таблицу в файле.');
  const sample=rows.slice(0,8).map(row=>`<li><b>${esc(longDateRu(row.date))} · ${esc(row.start)}–${esc(row.end)}</b><span><span translate="no" data-public-text="subject">${esc(row.subject)}</span>${row.location?` · <span translate="no" data-public-text="address">${esc(row.location)}</span>`:''}</span></li>`).join('');
  $('practiceImportPreview').innerHTML=`<b>Найдено занятий: ${rows.length}</b><ol>${sample}</ol>${rows.length>8?`<small>Показаны первые 8 из ${rows.length}.</small>`:''}`;
  if(save)save.disabled=false;
 }catch(error){if(request!==practicePreviewRequest)return;state.practiceImportDraft=[];$('practiceImportPreview').textContent='Не удалось подготовить импорт.';$('practiceImportNotice').textContent=error instanceof Error?error.message:'Неизвестная ошибка файла.';}
}
async function commitPracticeImport(){
 const save=document.querySelector<HTMLButtonElement>('[data-action="save-practice-import"]');
 if(save?.disabled)return;
 const draft=state.practiceImportDraft, first=draft[0];
 if(!first){$('practiceImportNotice').textContent='Сначала выберите файл и проверьте занятия.';return;}
 const request=practicePreviewRequest;
 const replace=($('practiceImportReplace') as HTMLInputElement).checked;
 if(save)save.disabled=true;
 try{
  const group=($('practiceImportGroup') as HTMLInputElement).value.trim();
  if(first.program!==state.profile.program||first.course!==state.profile.course||group!==state.practiceImportGroup)return;
  const existing=replace?await countImportedPractices(first.program,first.course,group):0;
  if(request!==practicePreviewRequest||!$('practiceImportModal').classList.contains('open'))return;
  if(replace&&existing&&!confirm(translateText(`Заменить ${existing} ранее импортированных занятий ПЗ только для группы ${group}? Имя, заметки и материалы останутся без изменений.`)))return;
  const result=await saveImportedPractices(draft,replace);
  if(request!==practicePreviewRequest)return;
  if(state.profile.group!==group){state.profile={...state.profile,group};localStorage.setItem('almazov.profile',JSON.stringify(state.profile));setAcademicProfile(state.profile);}
  state.practiceImportDraft=[];closeModal('practiceImportModal');await reloadEvents();await refreshHomePersonal();render();
  toast(`${replace?'ПЗ заменены':'Импорт добавлен'} · новых занятий: ${result.added}`);
 }catch(error){if(request===practicePreviewRequest)$('practiceImportNotice').textContent=error instanceof Error?error.message:'Не удалось сохранить практические занятия.';}
 finally{if(save&&request===practicePreviewRequest)save.disabled=!state.practiceImportDraft.length;}
}
async function saveTask(){
 const button=document.querySelector<HTMLButtonElement>('[data-action="save-task"]');if(button?.disabled)return;
 const subject=subjectDisplayName(($('taskSubject') as HTMLInputElement).value),text=($('taskText') as HTMLTextAreaElement).value.trim(),link=($('taskLink') as HTMLInputElement).value.trim(),due=($('taskDate') as HTMLInputElement).value,file=(($('taskAttachment') as HTMLInputElement).files??[])[0];
 const existing=editingTaskId?readTasks().find(t=>t.id===editingTaskId):undefined;
 if(editingTaskId&&!existing){$('taskNotice').textContent='Задание уже удалено. Откройте список заново.';return;}
 if(!subject||!text){$('taskNotice').textContent='Выберите предмет и заполните текст задания.';return;}
 if(subject.length>180){$('taskNotice').textContent='Название предмета должно быть не длиннее 180 символов.';return;}
 if(link&&!/^https?:\/\//i.test(link)){$('taskNotice').textContent='Ссылка должна начинаться с http:// или https://.';return;}
 if(file&&(!file.size||file.size>MAX_TASK_FILE_SIZE)){$('taskNotice').textContent='Выберите непустой файл размером до 100 МБ.';return;}
 const dueTimeZone=existing?.dueTimeZone||state.timezone;
 if(due&&taskDueAt({due,dueTimeZone},state.timezone)===null){$('taskNotice').textContent='Проверьте дату и время срока.';return;}
 if(button)button.disabled=true;let newFileId='',committed=false;
 try{
  const remove=($('taskRemoveAttachment') as HTMLInputElement).checked;
  if(file)$('taskNotice').textContent='Сохраняем файл…';
  const stored=file?await saveTaskFile(file):null;newFileId=stored?.id??'';
  const task:HomeworkTask={...(existing??state.profile),id:existing?.id??crypto.randomUUID(),subject,text,due:due||undefined,dueTimeZone:due?dueTimeZone:undefined,kind:($('taskKind') as HTMLSelectElement).value as HomeworkTask['kind'],done:existing?.done??false,status:existing?.status??'todo',priority:($('taskPriority') as HTMLSelectElement).value as HomeworkTask['priority'],link:link||undefined,attachmentName:stored?.name??(remove?undefined:existing?.attachmentName),attachmentData:file||remove?undefined:existing?.attachmentData,attachmentId:stored?.id??(remove?undefined:existing?.attachmentId),attachmentSize:stored?.size??(remove?undefined:existing?.attachmentSize),attachmentType:stored?.type??(remove?undefined:existing?.attachmentType),createdAt:existing?.createdAt??new Date().toISOString()};
  if(existing)updateTask(existing.id,task);else addTask(task);committed=true;
  if(existing?.attachmentId&&(file||remove)&&!readTasks().some(t=>t.attachmentId===existing.attachmentId))void deleteTaskFile(existing.attachmentId).catch(()=>{});
  closeModal('taskModal');refreshTaskViews();toast(existing?'Задание обновлено':'Задание сохранено');
 }catch(error){if(newFileId&&!committed)void deleteTaskFile(newFileId).catch(()=>{});$('taskNotice').textContent=error instanceof Error?error.message:'Не удалось сохранить задание.';}finally{if(button)button.disabled=false;}
}
async function downloadTaskAttachment(id:string){
 const task=readTasks().find(t=>t.id===id);if(!task)return;
 try{const file=task.attachmentId?await getTaskFile(task.attachmentId):null;const url=file?URL.createObjectURL(file.blob):task.attachmentData;if(!url)throw new Error('Файл не найден на этом устройстве.');const a=document.createElement('a');a.href=url;a.download=task.attachmentName||file?.name||'attachment';a.click();if(file)setTimeout(()=>URL.revokeObjectURL(url),60000);}catch(error){toast(error instanceof Error?error.message:'Не удалось открыть файл','error');}
}

function openMaterial(){
 const sel=$('materialSubject') as HTMLSelectElement;const subjects=Array.from(new Set([...state.official.map(e=>e.subject),...PROGRAMS.flatMap(p=>p.scheduleCourses.map(c=>`${p.shortTitle} · ${c} курс`)),...state.personalization.materials.map(m=>m.subject)].filter(Boolean))).sort((a,b)=>a.localeCompare(b,'ru'));
 sel.innerHTML=subjects.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');sel.value=`${PROGRAMS.find(p=>p.code===state.profile.program)?.shortTitle??'ЛД'} · ${state.profile.course} курс`;
 for(const id of ['materialTitle','materialUrl','materialDescription','materialTags'])($(id) as HTMLInputElement|HTMLTextAreaElement).value='';($('materialCategory') as HTMLSelectElement).value='link';($('materialHelpfulness') as HTMLSelectElement).value='';$('materialNotice').textContent='';openModal('materialModal');
}
function saveMaterial(){const title=($('materialTitle') as HTMLInputElement).value.trim(),subject=($('materialSubject') as HTMLSelectElement).value,category=($('materialCategory') as HTMLSelectElement).value as PersonalMaterial['category'],url=($('materialUrl') as HTMLInputElement).value.trim(),description=($('materialDescription') as HTMLTextAreaElement).value.trim(),tags=($('materialTags') as HTMLInputElement).value.split(',').map(x=>x.trim()).filter(Boolean).slice(0,8).map(x=>x.slice(0,32)),rating=Number(($('materialHelpfulness') as HTMLSelectElement).value);if(title.length<2){$('materialNotice').textContent='Введите название материала.';return;}if(!/^https?:\/\//i.test(url)){ $('materialNotice').textContent='Укажите корректный URL, начинающийся с http:// или https://.';return;}const material:PersonalMaterial={id:crypto.randomUUID(),title,subject,category,description,url,tags,helpfulness:rating>=1&&rating<=5?rating as 1|2|3|4|5:undefined,createdAt:new Date().toISOString()};state.personalization=updatePersonalization({materials:[...state.personalization.materials,material]});closeModal('materialModal');renderResources();toast('Материал добавлен в базу знаний');}
function openMaterialUpload(){
 const sel=$('fileMaterialSubject') as HTMLSelectElement;sel.innerHTML=subjectChoices().map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');const current=`${PROGRAMS.find(p=>p.code===state.profile.program)?.shortTitle??'ЛД'} · ${state.profile.course} курс`;sel.value=subjectChoices().includes(current)?current:subjectChoices()[0]??'';
 for(const id of ['fileMaterialTitle','fileMaterialDescription','fileMaterialTags'])($(id) as HTMLInputElement|HTMLTextAreaElement).value='';($('fileMaterialCategory') as HTMLSelectElement).value='lecture';($('fileMaterialInput') as HTMLInputElement).value='';$('fileMaterialSelected').textContent='Файл не выбран.';$('fileMaterialNotice').textContent='';openModal('materialUploadModal');
}
function updateSelectedFile(file?:File){const input=$('fileMaterialInput') as HTMLInputElement;if(file&&(!file.name.includes('.')||!/^.{1,240}$/.test(file.name))){$('fileMaterialNotice').textContent='Проверьте имя файла.';return;}if(file&&file.size>MAX_MATERIAL_FILE_SIZE){$('fileMaterialNotice').textContent='Файл больше 250 МБ. Выберите файл меньшего размера.';input.value='';return;}if(file){$('fileMaterialSelected').textContent=`${file.name} · ${formatBytes(file.size)}`;const title=$('fileMaterialTitle') as HTMLInputElement;if(!title.value.trim())title.value=file.name.replace(/\.[^.]+$/,'');$('fileMaterialNotice').textContent='';}}
async function saveUploadedMaterial(){const file=(($('fileMaterialInput') as HTMLInputElement).files??[])[0];const title=($('fileMaterialTitle') as HTMLInputElement).value.trim();const subject=($('fileMaterialSubject') as HTMLSelectElement).value;const category=($('fileMaterialCategory') as HTMLSelectElement).value as PersonalMaterial['category'];const description=($('fileMaterialDescription') as HTMLTextAreaElement).value.trim();const tags=($('fileMaterialTags') as HTMLInputElement).value.split(',').map(x=>x.trim()).filter(Boolean).slice(0,12);if(!file){$('fileMaterialNotice').textContent='Выберите файл или перетащите его в область загрузки.';return;}if(title.length<2||!subject){$('fileMaterialNotice').textContent='Укажите название и предмет.';return;}try{await saveFileMaterial({file,title,subject,category,description,tags,program:state.profile.program,course:state.profile.course,group:state.profile.group,scope:materialScope(state.profile.program,state.profile.course,state.profile.group)});closeModal('materialUploadModal');await refreshUploadedMaterials();renderResources();toast('Материал сохранён в IndexedDB этого устройства.');}catch(error){$('fileMaterialNotice').textContent=error instanceof Error?error.message:'Не удалось сохранить файл.';}}
async function downloadUploadedMaterial(id:string,open=false){try{const item=await getFileMaterial(id);if(!item)throw new Error('Файл не найден в локальном хранилище.');const url=URL.createObjectURL(item.blob);const anchor=document.createElement('a');anchor.href=url;if(!open)anchor.download=item.fileName;else anchor.removeAttribute('download');anchor.target=open?'_blank':'_self';anchor.rel='noopener noreferrer';document.body.appendChild(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),60000);}catch(error){toast(error instanceof Error?error.message:'Не удалось открыть файл.','error');}}


function readEventForm():EventInput|null{const title=($('eventTitle') as HTMLInputElement).value.trim(),start=($('eventStart') as HTMLInputElement).value,end=($('eventEnd') as HTMLInputElement).value,tz=($('eventTimezone') as HTMLInputElement).value||state.timezone;if(!title){setEventNotice('Введите название события.');return null;}if(!start||!end){setEventNotice('Укажите начало и окончание.');return null;}try{const startAt=localDateTimeToUtc(start,tz),endAt=localDateTimeToUtc(end,tz);if(Date.parse(endAt)<=Date.parse(startAt)){setEventNotice('Окончание должно быть позже начала.');return null;}const freq=($('eventRepeat') as HTMLSelectElement).value;const recurrence=freq==='none'?null:{frequency:freq as NonNullable<EventInput['recurrence']>['frequency'],interval:Number(($('eventInterval') as HTMLInputElement).value||1),until:(($('eventUntil') as HTMLInputElement).value)||null,weekdays:Array.from(document.querySelectorAll<HTMLInputElement>('[data-weekday]:checked')).map(x=>Number(x.dataset.weekday))};return{title,description:($('eventDescription') as HTMLTextAreaElement).value.trim(),category:($('eventCategory') as HTMLSelectElement).value,status:($('eventStatus') as HTMLSelectElement).value as EventStatus,startAt,endAt,timeZone:tz,allDay:($('eventAllDay') as HTMLInputElement).checked,location:($('eventLocation') as HTMLInputElement).value.trim(),meetingUrl:($('eventMeeting') as HTMLInputElement).value.trim(),attendees:($('eventAttendees') as HTMLInputElement).value.split(',').map(x=>x.trim()).filter(Boolean),privacy:($('eventPrivacy') as HTMLSelectElement).value as 'private'|'public',recurrence};}catch(error){setEventNotice(error instanceof Error?error.message:'Некорректные данные');return null;}}
function setEventNotice(msg:string){$('eventNotice').textContent=msg;}
function saveDraft(){const ids=['eventTitle','eventStart','eventEnd','eventTimezone','eventRepeat','eventInterval','eventUntil','eventCategory','eventStatus','eventLocation','eventMeeting','eventAttendees','eventPrivacy','eventDescription','eventAllDay'];const obj:Record<string,string|boolean>={};for(const id of ids){const el=document.getElementById(id) as HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement|null;if(el)obj[id]=el instanceof HTMLInputElement&&el.type==='checkbox'?el.checked:el.value;}localStorage.setItem('almazov.event.draft',JSON.stringify(obj));}
function restoreDraft(){try{const raw=JSON.parse(localStorage.getItem('almazov.event.draft')??'{}') as Record<string,unknown>;for(const [id,v] of Object.entries(raw)){const el=document.getElementById(id) as HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement|null;if(!el)continue;if(el instanceof HTMLInputElement&&el.type==='checkbox')el.checked=v===true;else el.value=String(v??'');}}catch{}}
function clearDraft(){localStorage.removeItem('almazov.event.draft');}
function fillEventModal(e?:CalendarEvent|PersonalEvent,date?:string){const tz=$('eventTimezone') as HTMLInputElement;const scopeWrap=$('eventEditScopeWrap');const scope=$('eventEditScope') as HTMLSelectElement;state.editingId=e?.kind==='personal'?e.id:'';state.draft=!e;scopeWrap.hidden=!(e?.kind==='personal'&&!!e.recurrence);scope.value='series';if(e){($('eventTitle') as HTMLInputElement).value=e.title??(('subject' in e)?e.subject:'');($('eventStart') as HTMLInputElement).value=localDateTimeInput(e.startAt,e.timeZone||state.timezone);($('eventEnd') as HTMLInputElement).value=localDateTimeInput(e.endAt,e.timeZone||state.timezone);tz.value=e.timeZone||state.timezone;($('eventDescription') as HTMLTextAreaElement).value=e.description??'';($('eventCategory') as HTMLSelectElement).value=e.category??'personal';($('eventStatus') as HTMLSelectElement).value=e.status??'planned';($('eventLocation') as HTMLInputElement).value=e.location??'';($('eventMeeting') as HTMLInputElement).value=e.meetingUrl??'';($('eventAttendees') as HTMLInputElement).value=(e.attendees??[]).join(', ');($('eventPrivacy') as HTMLSelectElement).value=e.privacy??'private';($('eventAllDay') as HTMLInputElement).checked=!!e.allDay;($('eventRepeat') as HTMLSelectElement).value=e.recurrence?.frequency??'none';($('eventInterval') as HTMLInputElement).value=String(e.recurrence?.interval??1);($('eventUntil') as HTMLInputElement).value=e.recurrence?.until??'';scopeWrap.hidden=!e.recurrence;}else{const start=date?`${date}T09:00`:state.focusDate+'T09:00';const end=date?`${date}T10:00`:state.focusDate+'T10:00';($('eventTitle') as HTMLInputElement).value='';($('eventStart') as HTMLInputElement).value=start;($('eventEnd') as HTMLInputElement).value=end;tz.value=state.timezone;($('eventDescription') as HTMLTextAreaElement).value='';($('eventCategory') as HTMLSelectElement).value='personal';($('eventStatus') as HTMLSelectElement).value='planned';($('eventLocation') as HTMLInputElement).value='';($('eventMeeting') as HTMLInputElement).value='';($('eventAttendees') as HTMLInputElement).value='';($('eventPrivacy') as HTMLSelectElement).value='private';($('eventAllDay') as HTMLInputElement).checked=false;($('eventRepeat') as HTMLSelectElement).value='none';($('eventInterval') as HTMLInputElement).value='1';($('eventUntil') as HTMLInputElement).value='';restoreDraft();}setEventNotice('');$('eventModalTitle').textContent=e?'Редактировать событие':'Новое событие';openModal('eventModal');}
function detectConflict(input:EventInput,ignoreId=''){return getDisplayEvents().filter(e=>e.kind==='schedule'||e.id!==ignoreId).some(e=>e.assessment?.start!==null&&Date.parse(input.endAt)>Date.parse(e.startAt)&&Date.parse(input.startAt)<Date.parse(e.endAt));}
async function saveEvent(){const input=readEventForm();if(!input)return;if(detectConflict(input,state.editingId)){const ok=confirm(translateText('Событие пересекается с другим событием. Всё равно сохранить?'));if(!ok)return;}try{const wasEditing=!!state.editingId;if(state.editingId){const current=state.personal.find(x=>x.id===state.editingId);const before=current?toInput(current):input;const scope=((document.getElementById('eventEditScope') as HTMLSelectElement|null)?.value??'series') as 'single'|'following'|'series';const updated=await updatePersonalEvent(state.editingId,input,scope);state.undo={id:updated.id,before,scope,kind:'update'};}else{await createPersonalEvent(input);}clearDraft();closeModal('eventModal');state.editingId='';await reloadEvents();render();showUndo(wasEditing?'Изменение сохранено':'Событие создано');}catch(error){setEventNotice(error instanceof Error?error.message:'Не удалось сохранить событие.');}}
function toInput(e:PersonalEvent):EventInput{return{title:e.title,description:e.description,category:e.category,status:e.status,startAt:e.startAt,endAt:e.endAt,timeZone:e.timeZone,allDay:e.allDay,location:e.location,meetingUrl:e.meetingUrl,attendees:e.attendees,privacy:e.privacy,recurrence:e.recurrence??null};}
async function deleteSelected(id:string){const e=state.personal.find(x=>x.id===id);if(!e)return;if(!confirm(translateText('Удалить личное событие?')))return;const before=toInput(e);try{await deletePersonalEvent(id,e.seriesId?'series':'single');state.undo={id,before,scope:e.seriesId?'series':'single',kind:'delete'};await reloadEvents();render();showUndo('Событие удалено');}catch(error){toast(error instanceof Error?error.message:'Не удалось удалить событие','error');}}
let undoTimer:number|undefined;function showUndo(text:string){const root=document.getElementById('toastRoot');if(!root)return;root.innerHTML=`<div class="toast"><span>${esc(text)}</span><button class="btn small" data-action="undo">Отменить</button></div>`;if(undoTimer)window.clearTimeout(undoTimer);undoTimer=window.setTimeout(()=>{root.innerHTML='';state.undo=null;},7000);}
async function undo(){const u=state.undo;if(!u)return;try{if(u.kind==='delete'){const created=await createPersonalEvent(u.before);state.undo={...u,id:created.id};}else await updatePersonalEvent(u.id,u.before,'series');state.undo=null;if(undoTimer)window.clearTimeout(undoTimer);$('toastRoot').innerHTML='';await reloadEvents();render();}catch(error){toast(error instanceof Error?error.message:'Не удалось отменить действие','error');}}
let toastTimer:number|undefined;
function toast(text:string,kind:'success'|'error'='success',preserveText=false){if(toastTimer)clearTimeout(toastTimer);$('toastRoot').innerHTML=`<div class="toast ${kind}" data-private-text="${preserveText}">${esc(text)}</div>`;toastTimer=window.setTimeout(()=>{$('toastRoot').innerHTML='';},5000);}
function openEventById(id:string){const e=state.events.find(x=>x.id===id)??getPreparedEvents(state.homePersonal).find(x=>x.id===id)??getPreparedEvents().find(x=>x.id===id);if(!e)return;if(e.kind==='personal'){fillEventModal(e);}else{openEventDetail(e);}}
function lessonMap(location:string|undefined){const match=matchCourseAddresses(ALMAZOV_ADDRESSES,[location||'']).addresses;if(match.length!==1)return '';return `<a class="btn" href="https://yandex.ru/maps/?text=${encodeURIComponent(match[0]!.address)}" target="_blank" rel="noopener noreferrer">Адрес на карте ↗</a>`;}
function openEventDetail(e:CalendarEvent){
 renderChangeIndicators();detailEvent=e;$('detailTitle').dataset.publicText=e.kind==='schedule'?'catalogue-subject':'false';$('detailTitle').dataset.privateText=String(e.kind==='personal');$('detailTitle').removeAttribute('title');delete $('detailTitle').dataset.originalRu;$('detailTitle').textContent=eventSubject(e);$('detailKicker').textContent=lessonKind(e);
 if(e.assessment){
   $('detailKicker').textContent='Сессия';
   $('detailBody').innerHTML=assessmentDetailsMarkup(e);
   $('detailActions').innerHTML='';
   state.editingId='';openModal('eventDetailModal');return;
 }
 const errorDraft=[e.title,`Группа ${state.profile.group}`,longDateRu(calendarEventDate(e,state.timezone)),`${calendarEventTime(e,state.timezone)}–${calendarEventTime(e,state.timezone,'end')}`,e.location||'',e.sourceUrl||sourceFor(state.profile.program,state.profile.course),`Сборка ${document.documentElement.dataset.buildId||'неизвестна'}`,'Ошибка: '].join('\n');
 $('detailBody').innerHTML=lessonDetailMarkup(e,{timeZone:state.timezone,mapHtml:lessonMap(e.location),updatesHtml:lessonChangesDetail(changesForLesson(e,currentLessonChanges)),errorDraft});
 $('detailActions').innerHTML=lessonDetailActions(e);state.editingId=e.kind==='personal'?e.id:'';openModal('eventDetailModal');
}
async function handleSupportSubmit(form:HTMLFormElement){const subject=($('ticketSubject') as HTMLInputElement).value.trim(),description=($('ticketDescription') as HTMLTextAreaElement).value.trim();if(subject.length<3||description.length<5){$('ticketNotice').textContent='Заполните тему и подробное описание.';return;}const files=Array.from(($('ticketFiles') as HTMLInputElement).files??[]);try{const attachments=await Promise.all(files.slice(0,5).map(fileToAttachment));const t=await createTicket({subject,description,category:($('ticketCategory') as HTMLSelectElement).value,priority:($('ticketPriority') as HTMLSelectElement).value,attachments});state.ticketList=[t,...state.ticketList.filter(x=>x.id!==t.id)];state.ticketSelected=t.id;form.reset();$('ticketNotice').textContent='';renderSupport();toast(`Сохранено локально: ${t.number}`);}catch(error){$('ticketNotice').textContent=error instanceof Error?error.message:'Не удалось сохранить запись.';}}
function bind(){
 window.addEventListener('app:calendar-layout-change',()=>{if(state.page==='schedule')renderSchedule();});
 window.addEventListener('beforeprint',()=>{calendarPrinting=true;renderSchedule();});
 window.addEventListener('afterprint',()=>{calendarPrinting=false;renderSchedule();});
 let scheduleSearchFrame=0;
 window.addEventListener('app:language-change',()=>{render();});
 window.addEventListener('app:public-language-ready',()=>{render();if(state.page==='addresses')renderAddresses();});
 $('setupProgram').addEventListener('change',()=>renderGroupSetup({...chooseGroupValue(),course:1,group:''}));
 $('setupCourse').addEventListener('change',()=>renderSetupGroups());
 $('setupGroup').addEventListener('change',()=>{($('confirmGroup') as HTMLButtonElement).disabled=!chooseGroupValue().group;});
 $('groupSetupForm').addEventListener('submit',event=>{
   event.preventDefault();
   const profile=chooseGroupValue();
   if(groupsFor(profile.program,profile.course).length&&!profile.group)return;
   void applyAcademicProfile(profile,true);
 });
 $('preparationForm').addEventListener('submit',event=>{event.preventDefault();const input=$('preparationText') as HTMLInputElement,text=input.value.trim();if(!text)return;try{const current=readPersonalization();state.personalization=updatePersonalization({preparationItems:[...(current.preparationItems??[]),{id:crypto.randomUUID(),...state.profile,date:addDays(todayISO(STUDY_TIME_ZONE),1),text,done:false,createdAt:new Date().toISOString()}]});input.value='';$('preparationNotice').textContent='Добавлено в список на завтра';renderPreparationChecklist();input.focus();}catch(error){$('preparationNotice').textContent=error instanceof Error?error.message:'Не удалось сохранить список.';}});
 document.addEventListener('change',event=>{const input=event.target;if(!(input instanceof HTMLInputElement)||!input.dataset.preparationCheck)return;try{const current=readPersonalization();state.personalization=updatePersonalization({preparationItems:(current.preparationItems??[]).map(x=>x.id===input.dataset.preparationCheck?{...x,done:input.checked}:x)});renderPreparationChecklist();}catch(error){input.checked=!input.checked;$('preparationNotice').textContent=error instanceof Error?error.message:'Не удалось сохранить список.';}});
 $('taskScopeFilter').addEventListener('change',event=>{taskScope=(event.target as HTMLSelectElement).value;renderTasks();});
 $('taskDueFilter').addEventListener('change',event=>{taskDueScope=(event.target as HTMLSelectElement).value;renderTasks();});
 document.addEventListener('toggle',e=>{const target=e.target;if(!(target instanceof HTMLDetailsElement)||!target.isConnected)return;if(target.dataset.resourceSubjectKey){resourceDisclosure.set(target.dataset.resourceSubjectKey,target.open);saveResourceDisclosures();return;}if(target.id==='resourcesKug'){if(target.open)renderKug();return;}if(target.id==='settingsSubjectColors'&&target.open){renderSubjectColorSettings();return;}if(target.id==='settingsTeachers'&&target.open){renderTeacherSettings();return;}if(!target.open)return;if(target.id==='topicLibrary')void renderTopicLibrary();else if(target.hasAttribute('data-topic-plan'))topicLibraryModule?.populateTopicPlan(target);},true);
 for(const id of ['topicSearch','topicType','topicSemester'])$(id).addEventListener(id==='topicSearch'?'input':'change',()=>{topicLibraryLimit=12;if(id!=='topicSearch')refreshControls($('topicLibrary'));void renderTopicLibrary();});

 document.addEventListener('click',async e=>{const origin=e.target instanceof Element?e.target:null;if(origin?.classList.contains('modal-backdrop')){const backdrop=origin as HTMLElement;if(backdrop.classList.contains('open'))closeModal(backdrop.id);return;}const target=origin?.closest<HTMLElement>('[data-action],[data-accent-color],[data-gradient-id],[data-schedule-palette-mode],[data-accent-style],[data-page],[data-view],[data-schedule-mode],[data-theme-choice],[data-pick-program],[data-task-edit],[data-task-delete],[data-task-toggle],[data-task-status],[data-task-attachment],[data-jump-date],[data-session-date],[data-open-event],[data-homework-from-event],[data-ticket],[data-faq-category],[data-faq-open],[data-subject-color-trigger],[data-duration-adjust],[data-avatar-preset],[data-material-delete],[data-material-open],[data-material-download],[data-library-more],[data-library-retry],[data-material-favorite],[data-topic-subject],[data-topic-more],[data-topic-retry]');if(!target)return;const action=target.dataset.action;
 if(target.dataset.sessionDate){
   state.focusDate=target.dataset.sessionDate;state.week=mondayOf(state.focusDate);state.view='day';
   await reloadEvents(true);
   const card=Array.from($('scheduleRoot').querySelectorAll<HTMLButtonElement>('.session-card')).find(button=>button.getClientRects().length);
   card?.scrollIntoView({block:'nearest'});card?.focus({preventScroll:true});return;
 }
  if(action==='collapse-resource-subjects'){setResourceSubjectsOpen(false);return;}if(action==='expand-resource-subjects'){setResourceSubjectsOpen(true);return;}if(action==='show-kug-calendar'){state.scheduleMode='kug';state.view='month';nav('schedule');await reloadEvents(true);return;}
  if(target.dataset.taskEdit){editTask(target.dataset.taskEdit);return;}
  if(action==='planner-materials'){state.resourceSubject=target.dataset.subject||'all';nav('resources');return;}
  if(action==='planner-day'||action==='schedule-today'){state.focusDate=addDays(todayISO(STUDY_TIME_ZONE),action==='planner-day'?1:0);state.week=mondayOf(state.focusDate);state.view='day';state.scheduleMode='regular';state.search='';state.type='all';state.statusFilter='all';state.categoryFilter='all';nav('schedule');await reloadEvents();render();return;}
  if(action==='lesson-changes'){openEventById(target.dataset.event||'');return;}
  if(action==='departure-detail'){openDepartureChange(target.dataset.batch||'',Number(target.dataset.index));return;}
  if(action==='ack-lesson-change'){
   const inDetail=$('eventDetailModal').classList.contains('open');if(!markLessonChangeSeen(historyProfile(),target.dataset.batch||'',Number(target.dataset.index))){toast('Не удалось сохранить отметку просмотра','error');return;}
   renderChangeIndicators();renderSchedule();if(state.page==='tomorrow')renderTomorrow();if(inDetail&&detailEvent)openEventDetail(detailEvent);else openDepartureChange(target.dataset.batch||'',Number(target.dataset.index));toast('Изменение отмечено');return;
  }
  if(action==='pick-lesson-color'){openSchedulePalette({slot:target.dataset.slot==='double2'?'double2':'double1'});return;}
  if(action==='choose-group'){nav('setup',state.personalization.academicProfileConfirmed?state.profile:linkedProfile);return;}
  if(action==='apply-schedule-palette'){applySchedulePalette();return;}
  if(target.dataset.schedulePaletteMode){schedulePaletteMode=target.dataset.schedulePaletteMode==='gradient'?'gradient':'solid';renderSchedulePalette();return;}
  if(target.dataset.accentStyle){profileAccentStyleDraft=target.dataset.accentStyle==='gradient'?'gradient':'solid';if(profileAccentStyleDraft==='solid')profileGradientDraft='';renderProfilePalette();target.focus();return;}
  if(target.dataset.gradientId){const gradient=GRADIENT_PALETTES.find(p=>p.id===target.dataset.gradientId);if(!gradient)return;
   if(target.closest('#colorPaletteModal')){scheduleColorDraft=gradient.color;scheduleGradientDraft=gradient.id;renderSchedulePalette();}
   else{profileGradientDraft=gradient.id;profileAccentStyleDraft='gradient';($('profileAccent') as HTMLInputElement).value=gradient.color;renderProfilePalette();}return;
  }
  if(target.dataset.accentColor){const color=target.dataset.accentColor;if(!/^#[\da-f]{6}$/i.test(color))return;
   if(target.closest('#colorPaletteModal')){scheduleColorDraft=color;scheduleGradientDraft='';renderSchedulePalette();}
   else{($('profileAccent') as HTMLInputElement).value=color;profileGradientDraft='';profileAccentStyleDraft='solid';renderProfilePalette();}return;
  }
  if(action==='delete-preparation-item'){try{const current=readPersonalization();state.personalization=updatePersonalization({preparationItems:(current.preparationItems??[]).filter(x=>x.id!==target.dataset.id)});renderPreparationChecklist();}catch(error){$('preparationNotice').textContent=error instanceof Error?error.message:'Не удалось сохранить список.';}return;}

  if(target.hasAttribute('data-library-more')){resourceLimit+=24;renderResources();return;}
  if(target.hasAttribute('data-library-retry')){void loadFirstCourseLibrary();renderResources();return;}
  if(target.dataset.materialFavorite){const id=target.dataset.materialFavorite;if(materialFavorites.has(id))materialFavorites.delete(id);else materialFavorites.add(id);try{localStorage.setItem(materialFavoriteKey,JSON.stringify([...materialFavorites]));}catch{toast('Избранное доступно до закрытия приложения: хранилище недоступно','error');}renderResources();return;}
  if(target.dataset.topicSubject){closeAllModals();openTopicLibrary(target.dataset.topicSubject);return;}if(target.hasAttribute('data-topic-more')){topicLibraryLimit+=12;void renderTopicLibrary();return;}if(target.hasAttribute('data-topic-retry')){void renderTopicLibrary();return;}if(target.dataset.page){nav(target.dataset.page);return;}if(target.dataset.homeworkFromEvent){openTaskFromEvent(target.dataset.homeworkFromEvent);return;}if(target.dataset.materialDownload){void downloadUploadedMaterial(target.dataset.materialDownload,false);return;}if(target.dataset.materialOpen){void downloadUploadedMaterial(target.dataset.materialOpen,true);return;}if(target.dataset.scheduleMode){state.scheduleMode=target.dataset.scheduleMode as ScheduleMode;if(state.scheduleMode==='kug')state.view='month';renderSchedule();renderSettings();return;}if(target.dataset.durationAdjust){const card=target.closest<HTMLElement>('.calendar-event');const id=card?.dataset.eventId;const ev=id?state.personal.find(x=>x.id===id):undefined;if(!id||!ev)return;const before=toInput(ev);const delta=Number(target.dataset.durationAdjust);const nextEnd=new Date(Date.parse(ev.endAt)+delta*60000);if(!Number.isFinite(nextEnd.getTime())||nextEnd.getTime()<=Date.parse(ev.startAt)){toast('Длительность не может быть меньше 15 минут','error');return;}try{await updatePersonalEvent(id,{...before,endAt:nextEnd.toISOString()},'single');state.undo={id,before,scope:'single',kind:'update'};await reloadEvents();render();showUndo('Длительность изменена');}catch(error){toast(error instanceof Error?error.message:'Не удалось изменить длительность','error');}return;}if(target.dataset.subjectColorTrigger){openSchedulePalette({subject:target.dataset.subjectColorTrigger});return;}if(target.dataset.avatarPreset){state.avatarPresetDraft=target.dataset.avatarPreset;state.avatarDataDraft='';($('avatarUpload') as HTMLInputElement).value='';renderAvatarEditor();return;}if(target.dataset.materialDelete){const id=target.dataset.materialDelete;if(id.startsWith('file-')){try{await deleteFileMaterial(id);state.fileMaterials=state.fileMaterials.filter(m=>m.id!==id);renderResources();toast('Файл удалён из локальной базы');}catch(error){toast(error instanceof Error?error.message:'Не удалось удалить файл','error');}}else{state.personalization=updatePersonalization({materials:state.personalization.materials.filter(m=>m.id!==id)});renderResources();toast('Ссылка удалена');}return;}if(target.dataset.view){state.view=target.dataset.view as ViewMode;await reloadEvents(true);return;}if(target.dataset.faqCategory){state.faqCategory=target.dataset.faqCategory;renderFaq(state.faqQuery);return;}if(target.dataset.faqOpen){document.getElementById(`faq-${target.dataset.faqOpen}`)?.scrollIntoView({behavior:'smooth',block:'center'});document.getElementById(`faq-${target.dataset.faqOpen}`)?.setAttribute('open','');return;}if(target.dataset.ticket){state.ticketSelected=target.dataset.ticket;await loadTicketDetail(state.ticketSelected);renderSupport();return;}if(target.dataset.openEvent){openEventById(target.dataset.openEvent);return;}
  if(target.dataset.themeChoice){const mode=target.dataset.themeChoice as 'system'|'light'|'dark';applyTheme(mode);state.theme=mode;renderSettings();return;}if(action==='kug-retry'){void loadKugData();return;}if(action==='toggle-practice-import'){localStorage.setItem(practiceImportPreferenceKey(),String(!importsPracticeSchedule()));render();return;}if(action==='import-practices'){openPracticeImporter();return;}if(action==='save-practice-import'){await commitPracticeImport();return;}if(action==='upload-material'){openMaterialUpload();return;}if(action==='save-uploaded-material'){void saveUploadedMaterial();return;}if(action==='toggle-menu'){document.body.classList.toggle('menu-open');return;}if(action==='check-updates'){window.dispatchEvent(new Event('app:check-update'));toast('Проверяем опубликованную версию…');return;}if(action==='theme'){cycleTheme();state.theme=themeMode();renderSettings();return;}if(action==='schedule-week'){state.view='week';state.focusDate=todayISO(STUDY_TIME_ZONE);state.week=mondayOf(state.focusDate);state.scheduleMode='regular';await reloadEvents(true);return;}if(action==='today'){state.focusDate=todayISO(STUDY_TIME_ZONE);state.week=mondayOf(state.focusDate);await reloadEvents(true);if(target.hasAttribute('data-mobile-period'))$('scheduleRoot').scrollIntoView({block:'start',behavior:'instant'});return;}if(action==='prev-period'||action==='next-period'){state.focusDate=shiftCalendarPeriod(state.focusDate,state.view,action==='next-period'?1:-1);state.week=mondayOf(state.focusDate);await reloadEvents(true);if(target.hasAttribute('data-mobile-period'))$('scheduleRoot').scrollIntoView({block:'start',behavior:'instant'});return;}if(action==='refresh-data'){clearScheduleMemory();await reloadEvents();render();return;}if(action==='new-event'){fillEventModal(undefined,target.dataset.jumpDate);return;}if(action==='save-event'){await saveEvent();return;}if(action==='close-modal'){closeAllModals();return;}if(action==='profile'){document.body.classList.remove('menu-open');openProfileModal();return;}if(action==='save-profile'){await saveProfile();return;}if(action==='add-task'){openTask();return;}if(action==='close-task'){closeModal('taskModal');return;}if(action==='save-task'){await saveTask();return;}if(action==='new-material'){openMaterial();return;}if(action==='save-material'){saveMaterial();return;}if(action==='show-all-tasks'){taskScope='all';renderTasks();return;}if(action==='reset-task-filters'){state.taskSearch='';state.taskFilterStatus='all';state.taskFilterSubject='all';taskDueScope='all';($('taskDueFilter') as HTMLSelectElement).value='all';($('taskSearch') as HTMLInputElement).value='';($('taskStatusFilter') as HTMLSelectElement).value='all';renderTasks();return;}if(action==='share-week'){await shareLink();return;}if(action==='export-ics'){exportICS();return;}if(action==='print-schedule'){window.print();return;}if(action==='undo'){await undo();return;}if(action==='edit-opened'){const e=state.personal.find(x=>x.id===state.editingId);closeModal('eventDetailModal');if(e)fillEventModal(e);return;}if(action==='delete-opened'){const id=state.editingId;closeModal('eventDetailModal');await deleteSelected(id);return;}
  if(target.dataset.pickProgram){nav('setup',{program:target.dataset.pickProgram as ProgramCode,course:1,group:''});return;}
  if(target.dataset.taskDelete){if(!confirm(translateText('Удалить задание? Его текст и вложение будут удалены с этого устройства.')))return;try{const old=readTasks().find(t=>t.id===target.dataset.taskDelete);removeTask(target.dataset.taskDelete);if(old?.attachmentId&&!readTasks().some(t=>t.attachmentId===old.attachmentId))void deleteTaskFile(old.attachmentId).catch(()=>{});refreshTaskViews();}catch(error){toast(error instanceof Error?error.message:'Не удалось удалить задание','error');}return;}if(target.dataset.taskToggle){try{const tt=readTasks().find(x=>x.id===target.dataset.taskToggle);if(tt)updateTask(tt.id,{status:taskIsDone(tt)?'todo':'done'});refreshTaskViews();}catch(error){toast(error instanceof Error?error.message:'Не удалось сохранить статус','error');}return;}if(target.dataset.taskAttachment){await downloadTaskAttachment(target.dataset.taskAttachment);return;}if(target.dataset.jumpDate){state.focusDate=target.dataset.jumpDate;state.week=mondayOf(state.focusDate);state.view='day';if(state.page!=='schedule')nav('schedule');await reloadEvents(true);$('scheduleRoot').scrollIntoView({block:'start',behavior:'instant'});return;}
 });
 const uploadInput=$('fileMaterialInput') as HTMLInputElement;uploadInput.addEventListener('change',()=>updateSelectedFile(uploadInput.files?.[0]));
 const practiceInput=$('practiceImportFile') as HTMLInputElement;practiceInput.addEventListener('change',()=>void previewPracticeImport(practiceInput.files?.[0]));
 const practiceGroupInput=$('practiceImportGroup') as HTMLInputElement;practiceGroupInput.addEventListener('change',()=>{state.practiceImportGroup=practiceGroupInput.value.trim();if(practiceInput.files?.[0])void previewPracticeImport(practiceInput.files[0]);});
 const dropZone=$('materialDropZone');dropZone.addEventListener('dragover',e=>{e.preventDefault();dropZone.classList.add('drag-over');});dropZone.addEventListener('dragleave',()=>dropZone.classList.remove('drag-over'));dropZone.addEventListener('drop',e=>{e.preventDefault();dropZone.classList.remove('drag-over');const file=(e as DragEvent).dataTransfer?.files?.[0];if(!file)return;const transfer=new DataTransfer();transfer.items.add(file);uploadInput.files=transfer.files;updateSelectedFile(file);});
 document.addEventListener('submit',async e=>{if(e.target instanceof HTMLFormElement){}});
 document.addEventListener('input',e=>{const t=e.target as HTMLInputElement|HTMLTextAreaElement;if(t.id==='profileNickname'){$('profilePreviewName').setAttribute('translate',t.value.trim()?'no':'yes');$('profilePreviewName').textContent=t.value.trim()||'Мой профиль';}if(t.closest('#eventModal')){saveDraft();}if(t.id==='scheduleSearch'){state.search=t.value;if(!scheduleSearchFrame)scheduleSearchFrame=requestAnimationFrame(()=>{scheduleSearchFrame=0;if(state.page==='schedule')renderSchedule();});}if(t.id==='faqSearch'){state.faqQuery=t.value;renderFaq(t.value);}if(t.id==='taskSearch'){state.taskSearch=t.value;renderTasks();}if(t.id==='resourceSearch'){state.resourceSearch=t.value;renderResources();}});
 ['programSelect','courseSelect','groupSelect'].forEach(id=>$(id).addEventListener('change',async()=>{await applySelectProfile(id!=='groupSelect');}));
 document.querySelectorAll<HTMLElement>('#typeFilter [data-type]').forEach(b=>b.addEventListener('click',()=>{state.type=b.dataset.type??'all';document.querySelectorAll<HTMLElement>('#typeFilter [data-type]').forEach(x=>x.classList.remove('active'));b.classList.add('active');renderSchedule();}));
 $('statusFilter').addEventListener('change',e=>{state.statusFilter=(e.target as HTMLSelectElement).value;renderSchedule();});$('categoryFilter').addEventListener('change',e=>{state.categoryFilter=(e.target as HTMLSelectElement).value;renderSchedule();});
 $('resourceCollectionFilter').addEventListener('change',e=>{resourceCollection=(e.target as HTMLSelectElement).value;renderResources();});
 $('taskStatusFilter').addEventListener('change',e=>{state.taskFilterStatus=(e.target as HTMLSelectElement).value;renderTasks();});$('taskSubjectFilter').addEventListener('change',e=>{state.taskFilterSubject=(e.target as HTMLSelectElement).value;renderTasks();});$('resourceSubjectFilter').addEventListener('change',e=>{state.resourceSubject=(e.target as HTMLSelectElement).value;renderResources();});$('resourceCategoryFilter').addEventListener('change',e=>{state.resourceCategory=(e.target as HTMLSelectElement).value;renderResources();});$('resourceTypeFilter').addEventListener('change',e=>{state.resourceType=(e.target as HTMLSelectElement).value;renderResources();});
 document.addEventListener('change',e=>{const target=e.target;if(!(target instanceof HTMLInputElement||target instanceof HTMLSelectElement)||!target.dataset.taskStatus)return;try{updateTask(target.dataset.taskStatus,{status:target.value as HomeworkStatus});refreshTaskViews();}catch(error){toast(error instanceof Error?error.message:'Не удалось сохранить статус','error');renderTasks();}});
 $('textScale').addEventListener('change',()=>{state.personalization=updatePersonalization({textScale:Number(($('textScale') as HTMLSelectElement).value)});applyAppearance();refreshControls();});
 $('taskAttachment').addEventListener('change',()=>{const file=($('taskAttachment') as HTMLInputElement).files?.[0];$('taskAttachmentLabel').textContent=file?.name||'Прикрепить файл';});
 $('avatarUpload').addEventListener('change',async()=>{const input=$('avatarUpload') as HTMLInputElement;const file=input.files?.[0];if(!file)return;try{state.avatarDataDraft=await cropAvatar(file);state.avatarPresetDraft='';renderAvatarEditor();}catch(error){toast(error instanceof Error?error.message:'Не удалось обработать аватар','error');}});
 ['eventStart','eventEnd'].forEach(id=>$(id).addEventListener('change',()=>setEventNotice('')));
 document.addEventListener('change',e=>{const input=e.target;if(!(input instanceof HTMLInputElement)||!input.dataset.subjectTeacher)return;const teachers={...readPersonalization().subjectTeachers};const value=input.value.trim().slice(0,120);if(value)teachers[input.dataset.subjectTeacher]=value;else delete teachers[input.dataset.subjectTeacher];state.personalization=updatePersonalization({subjectTeachers:teachers});renderSchedule();});
 document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();if(state.page!=='schedule')nav('schedule');($('scheduleOptions') as HTMLDetailsElement).open=true;$('scheduleSearch').focus();}if(e.key==='Escape'){closeAllModals();return;}if(e.key!=='Enter'&&e.key!==' ')return;const target=e.target;if(!(target instanceof HTMLElement)||!target.matches('[data-open-event][role=button]'))return;e.preventDefault();openEventById(target.dataset.openEvent!);});
 document.addEventListener('dragstart',e=>{const t=(e.target as HTMLElement).closest<HTMLElement>('.calendar-event');if(t?.dataset.eventKind==='personal'&&e.dataTransfer){e.dataTransfer.setData('text/event-id',t.dataset.eventId??'');e.dataTransfer.effectAllowed='move';}});
 document.addEventListener('dragover',e=>{const t=(e.target as HTMLElement).closest<HTMLElement>('[data-drop-date]');if(t)e.preventDefault();});
 document.addEventListener('drop',async e=>{const t=(e.target as HTMLElement).closest<HTMLElement>('[data-drop-date]');if(!t)return;e.preventDefault();const id=e.dataTransfer?.getData('text/event-id');if(!id)return;const ev=state.personal.find(x=>x.id===id);if(!ev)return;const old=toInput(ev);const date=t.dataset.dropDate!;const startInput=localDateTimeInput(ev.startAt,ev.timeZone);const endInput=localDateTimeInput(ev.endAt,ev.timeZone);const ns=localDateTimeToUtc(`${date}T${startInput.slice(11)}`,ev.timeZone),ne=localDateTimeToUtc(`${date}T${endInput.slice(11)}`,ev.timeZone);const next={...old,startAt:ns,endAt:ne};try{await updatePersonalEvent(id,next,'single');state.undo={id,before:old,scope:'single',kind:'update'};await reloadEvents();render();showUndo('Событие перенесено');}catch(error){toast(error instanceof Error?error.message:'Не удалось перенести событие','error');}});
}
async function applySelectProfile(resetGroup=false){
 const program=($('programSelect') as HTMLSelectElement).value as ProgramCode;
 const course=Number(($('courseSelect') as HTMLSelectElement).value) as Course;
 const group=resetGroup?'':($('groupSelect') as HTMLSelectElement).value;
 const profile={program,course,group};
 if(!group&&groupsFor(program,course).length){nav('setup',profile);return;}
 await applyAcademicProfile(profile);
}
async function applyAcademicProfile(profile:UserProfile,openSchedule=false){
 try{setAcademicProfile(profile);}catch{
   const message='Не удалось сохранить выбор группы. Проверьте настройки хранилища браузера.';
   if(state.page==='setup')$('setupError').textContent=message;else toast(message,'error');
   renderProfileOptions();
   return;
 }
 try{localStorage.setItem('almazov.profile',JSON.stringify(profile));}catch{/* the centralized profile is saved */}
 state.profile=profile;
 state.personalization=readPersonalization();
 const url=new URL(location.href);
 for(const key of ['program','course','group'])url.searchParams.delete(key);
 if(openSchedule)url.searchParams.set('page','schedule');
 if(url.href!==location.href)history.replaceState(history.state,'',url);
 state.focusDate=todayISO(STUDY_TIME_ZONE);
 state.week=mondayOf(state.focusDate);
 state.events=[];state.official=[];state.weeklyBlocks=[];state.importedPractices=[];state.importedPracticeCount=0;state.coverage=null;
 currentScheduleDocuments=[];currentScheduleIssues=[];scheduleLoadedAt=undefined;
 state.status='loading';
 clearScheduleMemory();
 if(openSchedule)nav('schedule');else render();
 await reloadEvents();
 await Promise.all([refreshUploadedMaterials(),refreshHomePersonal()]);
 render();
}
async function shareLink(){const url=new URL(location.href);url.search='';url.searchParams.set('page','schedule');url.searchParams.set('program',state.profile.program);url.searchParams.set('course',String(state.profile.course));if(state.profile.group)url.searchParams.set('group',state.profile.group);try{await navigator.clipboard.writeText(url.toString());toast('Ссылка скопирована');}catch{toast(url.toString());}}
function exportICS(){const events=getDisplayEvents();const tz=state.timezone;const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Almazov Schedule Hub//RU','CALSCALE:GREGORIAN'];for(const e of events){const start=new Date(e.startAt).toISOString().replaceAll('-','').replaceAll(':','').replace(/\.\d{3}Z$/,'Z');const end=new Date(e.endAt).toISOString().replaceAll('-','').replaceAll(':','').replace(/\.\d{3}Z$/,'Z');lines.push('BEGIN:VEVENT',`UID:${escapeICS(e.id)}@almazov-hub`,e.assessment?.start===null?`DTSTART;VALUE=DATE:${e.assessment.date.replaceAll('-','')}`:`DTSTART:${start}`);if(!e.assessment)lines.push(`DTEND:${end}`);lines.push(`SUMMARY:${escapeICS(String(e.title??(('subject' in e)?e.subject:'')))}`,`DESCRIPTION:${escapeICS(e.description??'')}`,`LOCATION:${escapeICS(e.location??'')}`,'END:VEVENT');}lines.push('END:VCALENDAR');const blob=new Blob([lines.join('\r\n')],{type:'text/calendar;charset=utf-8'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`almazov-${state.profile.group||'group'}-${state.focusDate}-${tz.replaceAll('/','_')}.ics`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
function escapeICS(v:string){return v.replace(/([,;\\])/g,'\\$1').replace(/\n/g,'\\n');}

$('addressSearch')?.addEventListener('input',renderAddresses);

document.querySelectorAll<HTMLButtonElement>('[data-address-scope]').forEach(button=>button.addEventListener('click',()=>{addressScope=button.dataset.addressScope==='all'?'all':button.dataset.addressScope==='group'?'group':'course';renderAddresses();}));

document.addEventListener('click',async event=>{
 const target=event.target as HTMLElement;
 const material=target.closest<HTMLElement>('[data-materials-subject]');if(material){state.resourceSubject=material.dataset.materialsSubject||'all';closeModal('eventDetailModal');nav('resources');}
 if(target.closest('[data-copy-schedule-error]')){const field=$('scheduleErrorDraft') as HTMLTextAreaElement|null;if(!field)return;try{await navigator.clipboard.writeText(field.value);toast('Сведения скопированы. Добавьте описание ошибки перед отправкой.');}catch{field.focus();field.select();toast('Выделены сведения — скопируйте их вручную.');}}
});
