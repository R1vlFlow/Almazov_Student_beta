import {language,setLanguage,translateText} from './language.js';
declare global {interface Window {almazovTranslate?:(text:string)=>string;}}

const ATTRIBUTES=['title','placeholder','aria-label','alt'] as const;
const sources=new WeakMap<Node,{source:string;last:string}>();
const attributes=new WeakMap<Element,Map<string,{source:string;last:string}>>();
let installed=false;
function protectedContent(node:Element):boolean{
 if(node.closest('script,style,textarea,code,[translate="no"],[data-source-text],.handbook-prose,.schedule-event-title strong,.home-next-main h2,.resource-main h3,.lesson-topic-panel h3,.lesson-teacher-line b,.address-copy h2,.address-street,.address-aliases,.address-details ul,.address-note'))return true;
 const select=node.closest('.ui-select-control')?.querySelector<HTMLSelectElement>('select')??node.closest<HTMLSelectElement>('select');
 if(select&&['taskSubjectFilter','resourceSubjectFilter','materialSubject','fileMaterialSubject'].includes(select.id)){
  const option=node.closest<HTMLElement>('option,[data-ui-select-option]');
  if(option)return (option.getAttribute('value')??option.dataset.uiSelectOption)!=='all';
  if(node.closest('.ui-select-value')&&select.value!=='all')return true;
 }
 return false;
}
function translateNode(node:Text){
 if(!node.parentElement||protectedContent(node.parentElement))return;
 const current=node.data,previous=sources.get(node);
 const source=previous?.last===current?previous.source:current;
 const next=translateText(source);sources.set(node,{source,last:next});if(current!==next)node.data=next;
}
function translateAttributes(node:Element){
 if(protectedContent(node))return;
 let values=attributes.get(node);if(!values){values=new Map();attributes.set(node,values);}
 for(const name of ATTRIBUTES){
  const current=node.getAttribute(name);if(current===null)continue;
  const previous=values.get(name),source=previous?.last===current?previous.source:current,next=translateText(source);
  values.set(name,{source,last:next});if(current!==next)node.setAttribute(name,next);
 }
}
export function localizeInterface(root:Node=document.body):void{
 if(root.nodeType===Node.TEXT_NODE){translateNode(root as Text);return;}
 if(root instanceof Element){if(protectedContent(root))return;translateAttributes(root);}
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{acceptNode(node){return node instanceof Element&&protectedContent(node)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT;}});
 let node:Node|null;while((node=walker.nextNode())){if(node.nodeType===Node.TEXT_NODE)translateNode(node as Text);else translateAttributes(node as Element);}
}
export function syncLanguageChoices(){
 document.documentElement.lang=language();
 document.querySelectorAll<HTMLElement>('[data-language-choice]').forEach(button=>{const active=button.dataset.languageChoice===language();button.setAttribute('aria-checked',String(active));button.classList.toggle('active',active);button.tabIndex=active?0:-1;});
}
export function initLanguage(){
 if(installed)return;installed=true;window.almazovTranslate=translateText;syncLanguageChoices();localizeInterface();
 document.addEventListener('keydown',event=>{
  const target=(event.target as Element|null)?.closest<HTMLElement>('[data-language-choice]');if(!target||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
  event.preventDefault();const next=event.key==='Home'?'ru':event.key==='End'?'en':target.dataset.languageChoice==='ru'?'en':'ru';
  const button=document.querySelector<HTMLButtonElement>(`[data-language-choice="${next}"]`);button?.click();button?.focus();
 });
 document.addEventListener('click',event=>{
  const button=(event.target as Element|null)?.closest<HTMLElement>('[data-language-choice]');const value=button?.dataset.languageChoice;
  if(value==='ru'||value==='en'){const saved=setLanguage(value);const status=document.getElementById('languageStatus');if(status)status.textContent=saved?(value==='ru'?'Язык сохранён':'Language saved'):(value==='ru'?'Выбор действует до закрытия приложения: хранилище недоступно.':'Storage is unavailable. This choice applies to this session.');}
 });
 window.addEventListener('app:language-change',()=>{syncLanguageChoices();localizeInterface();});
 // Only new/changed UI nodes are visited. Existing schedule rows are not rescanned on a timer.
 const observer=new MutationObserver(records=>{
  const pending=new Set<Node>();for(const record of records){if(record.type==='childList')for(const node of record.addedNodes)pending.add(node);else pending.add(record.target);}
  for(const node of pending){if(node.isConnected)localizeInterface(node);}
 });
 observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:[...ATTRIBUTES]});
}
