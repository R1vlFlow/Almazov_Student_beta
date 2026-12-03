import {language,setLanguage,translateText} from './language.js';
import {loadPublicEnglish,publicEnglishFailed,publicEnglishReady,publicLabel} from './publicText.js';
declare global {interface Window {almazovTranslate?:(text:string)=>string;}}

const ATTRIBUTES=['title','placeholder','aria-label','alt'] as const;
const sources=new WeakMap<Node,{source:string;last:string}>();
const attributes=new WeakMap<Element,Map<string,{source:string;last:string}>>();
let installed=false;
function publicContext(node:Element):string|undefined{const root=node.closest<HTMLElement>('[data-public-text]');return root&&root.dataset.publicText!=='false'?root.dataset.publicText:undefined;}
function protectedContent(node:Element):boolean{
 if(node.closest('script,style,code'))return true;
 if(node.closest('[data-private-text="true"]'))return true;
 if(publicContext(node))return false;
 if(node.closest('[translate="no"],[data-source-text],.handbook-prose,.schedule-event-title strong,.home-next-main h2,.resource-main h3,.lesson-topic-panel h3,.lesson-teacher-line b,.address-copy h2,.address-street,.address-aliases,.address-details ul,.address-note'))return true;
 const select=node.closest('.ui-select-control')?.querySelector<HTMLSelectElement>('select')??node.closest<HTMLSelectElement>('select');
 if(select&&['taskSubjectFilter','resourceSubjectFilter','materialSubject','fileMaterialSubject'].includes(select.id)){
  const option=node.closest<HTMLElement>('option,[data-ui-select-option]');
  if(option)return (option.getAttribute('value')??option.dataset.uiSelectOption)!=='all';
  if(node.closest('.ui-select-value')&&select.value!=='all')return true;
 }
 return false;
}
function translateNode(node:Text){
 if(!node.parentElement||node.parentElement.closest('textarea')||protectedContent(node.parentElement))return;
 const current=node.data,previous=sources.get(node);
 const source=previous?.last===current?previous.source:current;
 const kind=publicContext(node.parentElement),next=kind?publicLabel(source,kind):translateText(source);sources.set(node,{source,last:next});if(current!==next)node.data=next;
 if(kind&&/[А-Яа-яЁё]/u.test(source)&&node.parentElement.childElementCount===0){
  const parent=node.parentElement;
  if(language()==='en'&&next!==source){parent.dataset.originalRu=source;const title='Russian original: '+source;if(parent.title!==title)parent.title=title;parent.lang='en';}
  else if(parent.dataset.originalRu){parent.removeAttribute('title');delete parent.dataset.originalRu;parent.removeAttribute('lang');}
  const pending=language()==='en'&&(publicEnglishReady()||publicEnglishFailed())&&kind!=='subject'&&/[А-Яа-яЁё]/u.test(next);
  parent.classList.toggle('translation-pending',pending);if(pending)parent.dataset.translationNote='Russian original';else delete parent.dataset.translationNote;
 }
}
function translateAttributes(node:Element){
 if(protectedContent(node))return;
 let values=attributes.get(node);if(!values){values=new Map();attributes.set(node,values);}
 for(const name of ATTRIBUTES){
  if(name==='title'&&node.hasAttribute('data-original-ru'))continue;
  const current=node.getAttribute(name);if(current===null)continue;
  const previous=values.get(name),source=previous?.last===current?previous.source:current,kind=publicContext(node),next=kind?publicLabel(source,kind):translateText(source);
  values.set(name,{source,last:next});if(current!==next)node.setAttribute(name,next);
 }
}
export function localizeInterface(root:Node=document.body):void{
 if(root.nodeType===Node.TEXT_NODE){translateNode(root as Text);return;}
 if(root instanceof Element){if(protectedContent(root)&&!root.querySelector('[data-public-text]:not([data-public-text="false"])'))return;translateAttributes(root);}
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{acceptNode(node){return node instanceof Element&&protectedContent(node)&&(!node.querySelector('[data-public-text]:not([data-public-text="false"])')||node.closest('[data-private-text="true"]'))?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT;}});
 let node:Node|null;while((node=walker.nextNode())){if(node.nodeType===Node.TEXT_NODE)translateNode(node as Text);else translateAttributes(node as Element);}
}
export function syncLanguageChoices(){
 document.documentElement.lang=language();
 document.querySelectorAll<HTMLElement>('[data-language-choice]').forEach(button=>{const active=button.dataset.languageChoice===language();button.setAttribute('aria-checked',String(active));button.classList.toggle('active',active);button.tabIndex=active?0:-1;});
}
export function initLanguage(){
 if(installed)return;installed=true;window.almazovTranslate=translateText;syncLanguageChoices();if(language()==='en')localizeInterface();
 document.addEventListener('keydown',event=>{
  const target=(event.target as Element|null)?.closest<HTMLElement>('[data-language-choice]');if(!target||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
  event.preventDefault();const next=event.key==='Home'?'ru':event.key==='End'?'en':target.dataset.languageChoice==='ru'?'en':'ru';
  const button=document.querySelector<HTMLButtonElement>(`[data-language-choice="${next}"]`);button?.click();button?.focus();
 });
 document.addEventListener('click',event=>{
  const button=(event.target as Element|null)?.closest<HTMLElement>('[data-language-choice]');const value=button?.dataset.languageChoice;
  if(value==='ru'||value==='en'){const saved=setLanguage(value);const status=document.getElementById('languageStatus');if(status)status.textContent=saved?(value==='ru'?'Язык сохранён':'Language saved'):(value==='ru'?'Выбор действует до закрытия приложения: хранилище недоступно.':'Storage is unavailable. This choice applies to this session.');}
 });
 const refresh=()=>{syncLanguageChoices();localizeInterface();if(language()==='en')void loadPublicEnglish();};
 window.addEventListener('app:language-change',refresh);window.addEventListener('app:public-language-ready',()=>{localizeInterface();if(language()==='en'&&publicEnglishFailed()){const status=document.getElementById('languageStatus');if(status)status.textContent='English titles could not load. Showing Russian originals; try again when online.';}});
 // Only new/changed UI nodes are visited. Existing schedule rows are not rescanned on a timer.
 const observer=new MutationObserver(records=>{
  // The renderer already writes Russian originals. Switching languages still refreshes the whole interface.
  if(language()==='ru')return;
  const pending=new Set<Node>();for(const record of records){if(record.type==='childList')for(const node of record.addedNodes)pending.add(node);else pending.add(record.target);}
  for(const node of pending){if(node.isConnected)localizeInterface(node);}
 });
 observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:[...ATTRIBUTES]});
 if(language()==='en')void loadPublicEnglish();
}
