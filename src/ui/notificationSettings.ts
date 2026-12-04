import {translateText} from '../i18n/language.js';
import {refreshControls} from './customControls.js';
import {NOTIFICATION_SETTINGS_KEY,normalizeNotificationSettings,validReminderTarget,type ReminderContext,type ReminderTarget} from '../core/notifications.js';
import {createNotificationController,readNotificationSettings,saveNotificationSettings,type NotificationState,type ReminderMessage} from '../services/notifications.js';

export function notificationSettingsMarkup():string{return `<article class="card settings-card notification-settings"><div class="notification-heading"><span id="notificationPermission" class="notification-status" role="status">Проверяем доступность…</span></div><p id="notificationPlatformNote" class="muted"></p><div class="notification-options">
<div class="notification-setting-row"><label class="notification-choice"><input id="notifyLessons" type="checkbox"><span><b>Начало занятий</b><small>Одно напоминание на сдвоенное занятие</small></span></label><label>До занятия<select id="notifyLessonLead"><option value="5">За 5 минут</option><option value="10">За 10 минут</option><option value="15">За 15 минут</option><option value="30">За 30 минут</option><option value="60">За 1 час</option></select></label></div>
<div class="notification-setting-row"><label class="notification-choice"><input id="notifyTasks" type="checkbox"><span><b>Сроки заданий</b><small>Только невыполненные задания со сроком</small></span></label><label>До срока задания<select id="notifyTaskLead"><option value="60">За 1 час</option><option value="180">За 3 часа</option><option value="1440">За сутки</option></select></label></div>
<div class="notification-setting-row"><label class="notification-choice"><input id="notifyChanges" type="checkbox"><span><b>Изменения расписания</b><small>После проверки новых данных вашей группы</small></span></label></div>
</div>
<div class="notification-quiet">
  <label class="notification-choice"><input id="notifyQuiet" type="checkbox"><span><b>Тихие часы</b><small>Напоминания о занятиях и заданиях приходят заранее, изменения — после тихих часов</small></span></label>
  <div class="notification-clock">
    <label><span>С</span><input id="notifyQuietStart" type="time" aria-label="Начало тихих часов"></label>
    <label><span>До</span><input id="notifyQuietEnd" type="time" aria-label="Конец тихих часов"></label>
  </div>
</div>
<label class="notification-choice notification-details"><input id="notifyTaskDetails" type="checkbox"><span><b>Текст задания в уведомлении</b><small>Без этого показываем только предмет и срок</small></span></label><div class="notification-actions"><button type="button" class="btn primary" data-notification-enable>Включить уведомления</button><button type="button" class="btn" data-notification-test>Проверить уведомление</button><button type="button" class="btn" data-notification-exact hidden>Разрешить точное время</button><button type="button" class="text-link" data-notification-disable hidden>Выключить</button></div><p id="notificationSummary" class="form-note" role="status" aria-live="polite"></p></article>`;}

let controller:ReturnType<typeof createNotificationController>|undefined;
const input=(id:string)=>document.getElementById(id) as HTMLInputElement;
export function refreshNotificationSettings(state=controller?.getState()){
 if(!document.getElementById('notificationPermission')||!state)return;
 const settings=readNotificationSettings(),cap=state.capability;
 for(const [id,key] of [['notifyLessons','lessons'],['notifyTasks','tasks'],['notifyChanges','changes'],['notifyQuiet','quiet'],['notifyTaskDetails','taskDetails']] as const)input(id).checked=settings[key];
 for(const [id,value] of [['notifyLessonLead',settings.lessonMinutes],['notifyTaskLead',settings.taskMinutes],['notifyQuietStart',settings.quietStart],['notifyQuietEnd',settings.quietEnd]] as const){const node=input(id);if(document.activeElement!==node)node.value=String(value);}
 input('notifyQuietStart').disabled=input('notifyQuietEnd').disabled=!settings.quiet;
 document.getElementById('notificationPermission')!.textContent=!settings.enabled?'Выключены':cap.permission==='granted'?'Разрешены':cap.permission==='denied'?'Запрещены системой':'Только в приложении';
 document.getElementById('notificationPlatformNote')!.textContent=cap.requiresApkUpdate?'Для фоновых напоминаний обновите APK. Сейчас напоминания доступны только в открытом приложении.':cap.native?'В APK напоминания работают и при закрытом приложении по загруженному расписанию. Ближайшие дни перепланируются при открытии и обновлении данных.':'В браузере напоминания работают, пока сайт открыт. В фоновых вкладках браузер может задерживать их.';
 const enable=document.querySelector<HTMLButtonElement>('[data-notification-enable]')!;enable.hidden=settings.enabled&&(cap.permission==='granted'||cap.permission==='unsupported');enable.textContent=settings.enabled?'Разрешить системные уведомления':'Включить уведомления';
 document.querySelector<HTMLButtonElement>('[data-notification-disable]')!.hidden=!settings.enabled;
 document.querySelector<HTMLButtonElement>('[data-notification-test]')!.disabled=!settings.enabled;
 document.querySelector<HTMLButtonElement>('[data-notification-exact]')!.hidden=!settings.enabled||!cap.native||cap.exact!==false;
 document.getElementById('notificationSummary')!.textContent=state.error||(!settings.enabled?'Разрешение запрашиваем только по вашей кнопке.':cap.native&&cap.exact===false?'Android может задерживать напоминания. Разрешите точное время в настройках устройства.':cap.permission==='denied'?'Системные уведомления запрещены. Напоминания видны только внутри открытого приложения.':`Ближайших напоминаний: ${state.pending}. План обновляется при изменениях.`);
 refreshControls(document.getElementById('notificationSettingsMount')!);
}
export function initNotificationSettings(callbacks:{source:()=>ReminderContext;open:(target:ReminderTarget)=>void;inApp:(message:ReminderMessage)=>void}){
 if(controller)return controller;
 let ready=false,pending:ReminderTarget|null=null;
 const open=(target:ReminderTarget)=>{if(!ready){pending=target;return;}const editing=document.querySelector('#taskModal.open,#eventModal.open,#materialModal.open,#materialUploadModal.open,#profileModal.open');if(editing&&!confirm(translateText('Открыть напоминание? Сначала сохраните изменения в открытой форме.')))return;callbacks.open(target);};
 controller=createNotificationController({...callbacks,open,state:refreshNotificationSettings});
 const handle=async(action:()=>Promise<unknown>)=>{let error='';document.querySelector<HTMLButtonElement>('[data-notification-enable]')!.disabled=true;try{await action();}catch{error='Не удалось включить уведомления. Проверьте разрешения устройства.';}finally{document.querySelector<HTMLButtonElement>('[data-notification-enable]')!.disabled=false;refreshNotificationSettings();if(error)document.getElementById('notificationSummary')!.textContent=error;}};
 document.querySelector('[data-notification-enable]')!.addEventListener('click',()=>void handle(()=>controller!.enable()));
 document.querySelector('[data-notification-test]')!.addEventListener('click',()=>void handle(()=>controller!.test()));
 document.querySelector('[data-notification-exact]')!.addEventListener('click',()=>void handle(()=>controller!.exactSettings()));
 document.querySelector('[data-notification-disable]')!.addEventListener('click',()=>{try{saveNotificationSettings({...readNotificationSettings(),enabled:false});controller!.requestRefresh();refreshNotificationSettings();}catch{document.getElementById('notificationSummary')!.textContent='Не удалось сохранить настройки уведомлений.';}});
 const fields=['notifyLessons','notifyTasks','notifyChanges','notifyQuiet','notifyTaskDetails','notifyLessonLead','notifyTaskLead','notifyQuietStart','notifyQuietEnd'];
 for(const id of fields)input(id).addEventListener('change',()=>{try{const previous=readNotificationSettings();saveNotificationSettings(normalizeNotificationSettings({...previous,lessons:input('notifyLessons').checked,tasks:input('notifyTasks').checked,changes:input('notifyChanges').checked,quiet:input('notifyQuiet').checked,taskDetails:input('notifyTaskDetails').checked,lessonMinutes:input('notifyLessonLead').value,taskMinutes:input('notifyTaskLead').value,quietStart:input('notifyQuietStart').value,quietEnd:input('notifyQuietEnd').value}));controller!.requestRefresh();refreshNotificationSettings();}catch{document.getElementById('notificationSummary')!.textContent='Не удалось сохранить настройки уведомлений.';}});
 for(const event of ['app:personalization-change','app:language-change','app:public-language-ready','app:notification-source-change'])window.addEventListener(event,()=>{if(ready)controller!.requestRefresh();});
 window.addEventListener('storage',event=>{if(event.key==='almazov.personalization.v1'||event.key===NOTIFICATION_SETTINGS_KEY)controller!.requestRefresh();});
 window.addEventListener('app:ready',()=>{ready=true;controller!.start();const params=new URLSearchParams(location.search);if(params.has('n-page')){pending=validReminderTarget({page:params.get('n-page'),date:params.get('n-date')??undefined,taskId:params.get('n-task')??undefined});for(const key of ['n-page','n-date','n-task'])params.delete(key);history.replaceState(null,'',location.pathname+(params.size?'?'+params:''));}if(pending){callbacks.open(pending);pending=null;}});
 return controller;
}
