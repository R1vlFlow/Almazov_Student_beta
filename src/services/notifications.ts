import {Capacitor} from '@capacitor/core';
import {App} from '@capacitor/app';
import {LocalNotifications,type LocalNotificationSchema,type PendingLocalNotificationSchema} from '@capacitor/local-notifications';
import {buildReminderPlan,DEFAULT_NOTIFICATIONS,MAX_PENDING_REMINDERS,NOTIFICATION_OWNER,NOTIFICATION_SETTINGS_KEY,normalizeNotificationSettings,notificationScope,reminderHash,reminderIds,validReminderTarget,type NotificationSettings,type Reminder,type ReminderContext,type ReminderTarget} from '../core/notifications.js';
import {locale,translateText} from '../i18n/language.js';
import {publicLabel,publicSubject} from '../i18n/publicText.js';

export interface NotificationCapability {native:boolean;permission:'granted'|'denied'|'prompt'|'unsupported';exact?:boolean;requiresApkUpdate?:boolean;}
export interface NotificationState {capability:NotificationCapability;pending:number;error:string;}
export interface ReminderMessage {title:string;body:string;target:ReminderTarget;}
export function readNotificationSettings():NotificationSettings {try{return normalizeNotificationSettings(JSON.parse(localStorage.getItem(NOTIFICATION_SETTINGS_KEY)||'null'));}catch{return {...DEFAULT_NOTIFICATIONS};}}
export function saveNotificationSettings(settings:NotificationSettings):void {localStorage.setItem(NOTIFICATION_SETTINGS_KEY,JSON.stringify(normalizeNotificationSettings(settings)));}
export function reminderMessage(item:Reminder,timeZone:string):ReminderMessage {
 const date=new Intl.DateTimeFormat(locale(),{dateStyle:'medium',timeStyle:'short',timeZone,hourCycle:'h23'}).format(item.targetAt);
 if(item.kind==='change')return {title:translateText('Изменения в расписании'),body:translateText('Проверьте обновлённые занятия своей группы.'),target:item.target};
 const subject=publicSubject(item.subject);
 return {title:translateText(item.kind==='lesson'?'Скоро занятие':'Срок задания')+' · '+subject,body:[date,item.kind==='lesson'&&item.location?publicLabel(item.location,'address'):item.text?.slice(0,180)].filter(Boolean).join(' · '),target:item.target};
}
export function nativeReminderRequests(items:Reminder[],timeZone:string):LocalNotificationSchema[]{
 const ids=reminderIds(items);
 return items.map(item=>{const message=reminderMessage(item,timeZone),fingerprint=String(reminderHash(JSON.stringify([item.at,message])));
  return {id:ids.get(item.key)!,title:message.title,body:message.body,schedule:{at:new Date(item.at),allowWhileIdle:true},channelId:'almazov-'+item.kind,smallIcon:'ic_stat_almazov',iconColor:'#315fce',autoCancel:true,extra:{owner:NOTIFICATION_OWNER,key:item.key,fingerprint,target:item.target}};
 });
}
export function nativeReminderDiff(desired:LocalNotificationSchema[],pending:PendingLocalNotificationSchema[],preserve:(row:PendingLocalNotificationSchema)=>boolean=()=>false){
 const ours=pending.filter(row=>row.extra?.owner===NOTIFICATION_OWNER&&typeof row.extra.key==='string'),byId=new Map(ours.map(row=>[row.id,row]));
 const wanted=new Map(desired.map(row=>[row.id,row]));
 const same=(a:LocalNotificationSchema|PendingLocalNotificationSchema,b:LocalNotificationSchema|PendingLocalNotificationSchema)=>a.extra?.key===b.extra?.key&&a.extra?.fingerprint===b.extra?.fingerprint;
 return {cancel:ours.filter(row=>wanted.has(row.id)?!same(row,wanted.get(row.id)!):!preserve(row)).map(row=>({id:row.id})),schedule:desired.filter(row=>!byId.has(row.id)||!same(row,byId.get(row.id)!))};
}
async function capability():Promise<NotificationCapability>{
 const native=Capacitor.isNativePlatform()&&Capacitor.isPluginAvailable('LocalNotifications');
 if(native){const permission=(await LocalNotifications.checkPermissions()).display;let exact:boolean|undefined;
  if(Capacitor.getPlatform()==='android')try{exact=(await LocalNotifications.checkExactNotificationSetting()).exact_alarm==='granted';}catch{}
  return {native:true,permission:permission==='granted'?'granted':permission==='denied'?'denied':'prompt',exact};
 }
 return {native:false,requiresApkUpdate:Capacitor.isNativePlatform(),permission:typeof Notification==='undefined'||!window.isSecureContext?'unsupported':Notification.permission==='default'?'prompt':Notification.permission};
}
let ledger:Promise<IDBDatabase>|undefined;
function deliveryDb():Promise<IDBDatabase>{
 return ledger??=new Promise((resolve,reject)=>{const request=indexedDB.open('almazov-notifications',1);request.onupgradeneeded=()=>{const store=request.result.createObjectStore('sent',{keyPath:'key'});store.createIndex('at','at');};request.onsuccess=()=>resolve(request.result);request.onerror=()=>{ledger=undefined;reject(request.error);};});
}
/** An atomic insert prevents two open tabs from sending the same reminder. */
export async function claimReminder(key:string,now=Date.now()):Promise<boolean>{
 const db=await deliveryDb();return new Promise((resolve,reject)=>{const tx=db.transaction('sent','readwrite'),store=tx.objectStore('sent');let inserted=true;
  const add=store.add({key,at:now});add.onerror=event=>{if(add.error?.name==='ConstraintError'){event.preventDefault();event.stopPropagation();inserted=false;}};
  const cursor=store.index('at').openCursor(IDBKeyRange.upperBound(now-30*86400000));cursor.onsuccess=()=>{const row=cursor.result;if(row){row.delete();row.continue();}};
  tx.oncomplete=()=>resolve(inserted);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
 });
}
async function releaseClaim(key:string){const db=await deliveryDb();await new Promise<void>((resolve,reject)=>{const tx=db.transaction('sent','readwrite');tx.objectStore('sent').delete(key);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});}
async function browserMessage(message:ReminderMessage,key:string,onOpen:(target:ReminderTarget)=>void){
 const registration=await navigator.serviceWorker?.getRegistration();
 if(registration?.active)await registration.showNotification(message.title,{body:message.body,tag:key,icon:new URL('./assets/pwa-192.png',document.baseURI).href,data:{owner:NOTIFICATION_OWNER,target:message.target}});
 else {const notification=new Notification(message.title,{body:message.body,tag:key});notification.onclick=()=>{window.focus();onOpen(message.target);notification.close();};}
}
interface NotificationCallbacks {source:()=>ReminderContext;state:(value:NotificationState)=>void;open:(target:ReminderTarget)=>void;inApp:(message:ReminderMessage)=>void;}
export function createNotificationController(callbacks:NotificationCallbacks,dependencies:{native?:typeof LocalNotifications;capability?:()=>Promise<NotificationCapability>;android?:boolean}={}){
 const nativeApi=dependencies.native??LocalNotifications,readCapability=dependencies.capability??capability,android=dependencies.android??(Capacitor.getPlatform()==='android');
 let state:NotificationState={capability:{native:false,permission:'prompt'},pending:0,error:''},plan:Reminder[]=[],context:ReminderContext|undefined,busy=false,rerun=false,revision=0,timer:ReturnType<typeof setTimeout>|undefined;
 const publish=()=>callbacks.state({...state});
 const requestRefresh=()=>{revision++;if(timer)clearTimeout(timer);timer=setTimeout(()=>void refresh(),250);};
 async function refresh(){
  if(busy){rerun=true;return;}busy=true;rerun=false;const version=revision;
  try{
   const settings=readNotificationSettings();state.capability=await readCapability();if(version!==revision)return;
   if(settings.enabled){const source=callbacks.source(),next={...source,profile:{...source.profile}};if(next.scheduleReady===false&&context&&notificationScope(next.profile)===notificationScope(context.profile))next.events=context.events;context=next;}
   plan=context&&settings.enabled?buildReminderPlan(context,settings):[];state.error='';
   if(state.capability.native){
    if(android&&settings.enabled&&state.capability.permission==='granted')for(const [id,name] of [['lesson','Занятия'],['task','Задания'],['change','Изменения в расписании']])await nativeApi.createChannel({id:'almazov-'+id,name:translateText(name!),importance:4,visibility:0,vibration:true});
    const pending=(await nativeApi.getPending()).notifications;
    const preserve=(row:PendingLocalNotificationSchema)=>Boolean(settings.enabled&&state.capability.permission==='granted'&&context?.scheduleReady===false&&row.extra?.owner===NOTIFICATION_OWNER&&String(row.extra.key).startsWith('lesson:'+notificationScope(context.profile)+':'));
    const retained=pending.filter(preserve),desired=settings.enabled&&state.capability.permission==='granted'?nativeReminderRequests(plan.filter(item=>item.at>Date.now()+1000),context!.timeZone).slice(0,MAX_PENDING_REMINDERS-retained.length):[];
    const diff=nativeReminderDiff(desired,pending,preserve);if(diff.cancel.length)await nativeApi.cancel({notifications:diff.cancel});
    if(version!==revision)return;
    // Never use schedule() as an implicit permission prompt.
    if(diff.schedule.length&&(await nativeApi.checkPermissions()).display==='granted')await nativeApi.schedule({notifications:diff.schedule});
    state.pending=new Set([...desired,...retained].map(row=>row.id)).size;
   }else state.pending=plan.length;
  }catch{state.error='Не удалось обновить напоминания. Проверьте разрешения и свободное место.';}
  finally{busy=false;publish();if(rerun||version!==revision)requestRefresh();}
 }
 async function tick(){
  if(!context||!readNotificationSettings().enabled||state.capability.native&&state.capability.permission==='granted')return;
  const now=Date.now();let sent=0;
  for(const item of plan){
   if(item.at>now||item.at<now-120000||item.targetAt<=now||sent>=3)continue;
   if(state.capability.permission!=='granted'&&document.hidden)continue;
   try{if(!await claimReminder(item.key,now))continue;if(!readNotificationSettings().enabled){await releaseClaim(item.key);break;}const message=reminderMessage(item,context.timeZone);
    try{if(state.capability.permission==='granted'&&!state.capability.native)await browserMessage(message,item.key,callbacks.open);else callbacks.inApp(message);sent++;}
    catch{await releaseClaim(item.key);throw Error('delivery');}
   }catch{state.error='Не удалось показать напоминание. Проверьте разрешения и хранилище.';publish();break;}
  }
 }
 async function enable(){
  let current=await readCapability();
  if(current.permission!=='granted'&&current.permission!=='unsupported'){
   if(current.native)await nativeApi.requestPermissions();
   else await Notification.requestPermission();
   current=await readCapability();
  }
  const settings=readNotificationSettings();saveNotificationSettings({...settings,enabled:true,enabledAt:settings.enabled?settings.enabledAt:Date.now()});state.capability=current;requestRefresh();return current;
 }
 async function test(){
  const current=await readCapability(),message={title:translateText('Проверка уведомлений'),body:translateText('Всё готово. Здесь будут напоминания о занятиях и заданиях.'),target:{page:'schedule' as const}};
  if(current.native&&current.permission==='granted'){
   if(android)await nativeApi.createChannel({id:'almazov-lesson',name:translateText('Занятия'),importance:4,visibility:0,vibration:true});
   await nativeApi.schedule({notifications:[{id:950000001,title:message.title,body:message.body,smallIcon:'ic_stat_almazov',channelId:'almazov-lesson',extra:{owner:NOTIFICATION_OWNER,target:message.target}}]});
  }
  else if(!current.native&&current.permission==='granted')await browserMessage(message,'almazov-notification-test',callbacks.open);
  else callbacks.inApp(message);
 }
 function start(){
  requestRefresh();const interval=setInterval(()=>void tick(),15000),maintenance=setInterval(requestRefresh,30*60000);
  const resume=()=>{requestRefresh();void tick();};document.addEventListener('visibilitychange',()=>{if(!document.hidden)resume();});window.addEventListener('focus',resume);
  window.addEventListener('storage',event=>{if(event.key===NOTIFICATION_SETTINGS_KEY)requestRefresh();});
  if(Capacitor.isNativePlatform()){
   void App.addListener('appStateChange',event=>{if(event.isActive)resume();}).catch(()=>{});
   void nativeApi.addListener('localNotificationActionPerformed',event=>{const target=event.notification.extra?.owner===NOTIFICATION_OWNER?validReminderTarget(event.notification.extra.target):null;if(target)callbacks.open(target);}).catch(()=>{});
  }
  navigator.serviceWorker?.addEventListener('message',event=>{if(event.data?.type==='ALMAZOV_NOTIFICATION_OPEN'){const target=validReminderTarget(event.data.target);if(target)callbacks.open(target);}});
  return ()=>{clearInterval(interval);clearInterval(maintenance);if(timer)clearTimeout(timer);};
 }
 return {start,requestRefresh,enable,test,refresh,tick,getState:()=>state,exactSettings:async()=>{if(state.capability.native)await nativeApi.changeExactNotificationSetting();}};
}
