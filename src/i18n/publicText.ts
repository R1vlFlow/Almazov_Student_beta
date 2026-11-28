import {language,translateText} from './language.js';
import {englishAddress} from './addressText.js';

let messages:Readonly<Record<string,string>>={};
let subjects=new Set<string>();
let loading:Promise<void>|undefined;
let ready=false;
let failed=false;
const resolved=new Map<string,string>();
const normalize=(value:string)=>value.replace(/\s+/gu,' ').trim();

/** Prepared public catalogue only. This module never receives or sends user records. */
export function loadPublicEnglish():Promise<void>{
 if(loading)return loading;
 loading=import('./publicMessages.js').then(module=>{
  messages=module.PUBLIC_ENGLISH;subjects=new Set(module.PUBLIC_SUBJECTS);ready=true;failed=false;resolved.clear();
  if(typeof document!=='undefined')document.documentElement.dataset.publicEnglish='ready';
  if(typeof window!=='undefined')window.dispatchEvent(new Event('app:public-language-ready'));
 }).catch(()=>{loading=undefined;failed=true;if(typeof document!=='undefined')document.documentElement.dataset.publicEnglish='unavailable';if(typeof window!=='undefined')window.dispatchEvent(new Event('app:public-language-ready'));});
 return loading;
}
export function publicEnglishReady(){return ready;}
export function publicEnglishFailed(){return failed;}
function displayText(key:string,kind:string,depth=0,budget={remaining:64}):string{
 if(!/[А-Яа-яЁё]/u.test(key))return key;
 if(messages[key])return messages[key]!;
 if(kind==='address')return englishAddress(key);
 if(depth>=5||key.length>=8000||budget.remaining--<=0)return key;
 const score=(value:string)=>value.match(/[А-Яа-яЁё]/gu)?.length??0;
 let result=translateText(key,part=>part===key?part:displayText(normalize(part),'text',depth+1,budget));
 for(const separator of [' — ',': ',' · ',' ↗',' ↓']){
  if(!key.includes(separator))continue;
  const candidate=key.split(separator).map(part=>displayText(part,'text',depth+1,budget)).join(separator);
  if(score(candidate)<score(result))result=candidate;
  if(!score(result))break;
 }
 return result;
}
export function publicLabel(value:string,kind='text'):string{
 if(language()==='ru'||!/[А-Яа-яЁё]/u.test(value))return value;
 const key=normalize(value);
 if((kind==='subject'||kind==='catalogue-subject')&&!subjects.has(key))return value;
 const cacheKey=kind+'\0'+key;
 const result=resolved.get(cacheKey)??displayText(key,kind);
 if(resolved.size>6000)resolved.clear();resolved.set(cacheKey,result);
 return value.slice(0,value.length-value.trimStart().length)+result+value.slice(value.trimEnd().length);
}
export function publicSubject(value:string):string{return publicLabel(value,'subject');}
export function publicSearchText(value:string,kind='text'):string{
 const key=normalize(value),english=messages[key]??(kind==='address'?englishAddress(value):'');
 return value+' '+english;
}
