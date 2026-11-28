import {EN_MESSAGES} from './messages.js';

export type Language='ru'|'en';
export const LANGUAGE_KEY='almazov.language';
let selected:Language|undefined;
export function language():Language{
 if(selected)return selected;
 try{return localStorage.getItem(LANGUAGE_KEY)==='en'?'en':'ru';}catch{return 'ru';}
}
export function locale():string{return language()==='en'?'en-GB':'ru-RU';}
export function setLanguage(value:Language):boolean{
 if(value!=='ru'&&value!=='en')return false;
 selected=value;let saved=true;
 try{localStorage.setItem(LANGUAGE_KEY,value);}catch{saved=false;}
 if(typeof document!=='undefined')document.documentElement.lang=value;
 if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('app:language-change',{detail:{language:value,saved}}));
 return saved;
}
const normalize=(text:string)=>text.replace(/\s+/gu,' ').trim();
const patterns=Object.entries(EN_MESSAGES).filter(([key])=>/\{\d+\}/.test(key)).map(([key,value])=>{
 const slots=[...key.matchAll(/\{(\d+)\}/g)].map(match=>Number(match[1]));
 const literals=key.split(/\{\d+\}/);
 return {prefix:literals[0]!,specificity:literals.join('').length,literals,value,slots};
}).sort((a,b)=>b.specificity-a.specificity);
const translations=new Map<string,string>();
function matchTemplate(text:string,pattern:typeof patterns[number]):Map<number,string>|null{
 if(!text.startsWith(pattern.prefix))return null;
 let cursor=pattern.prefix.length;const values=new Map<number,string>();
 for(let i=0;i<pattern.slots.length;i++){
  const literal=pattern.literals[i+1]!,last=i===pattern.slots.length-1;
  const end=literal?(last?(text.endsWith(literal)?text.length-literal.length:-1):text.indexOf(literal,cursor)):last?text.length:cursor;
  if(end<cursor)return null;
  values.set(pattern.slots[i]!,text.slice(cursor,end));cursor=end+literal.length;
 }
 return cursor===text.length?values:null;
}
function lookup(key:string,parameter?:(value:string)=>string):string|undefined{
 const exact=EN_MESSAGES[key];if(exact!==undefined)return exact;
 for(const pattern of patterns){
  const values=matchTemplate(key,pattern);if(values)return pattern.value.replace(/\{(\d+)\}/g,(_,slot:string)=>{const value=values.get(Number(slot))??'';return parameter?parameter(value):value;});
 }
 return undefined;
}
/** Translate interface copy only. Names, subjects and personal text are excluded by the view layer. */
export function translateText(text:string,parameter?:(value:string)=>string):string{
 if(language()==='ru'||!/[А-Яа-яЁё]/u.test(text))return text;
 const key=normalize(text);let translated=(parameter?undefined:translations.get(key))??EN_MESSAGES[key];
 if(translated===undefined&&key.length<8000)translated=lookup(key,parameter);
 if(key.length<8000){
  const candidate=translated??key;
  if(candidate.includes(' · ')){
   const parts=candidate.split(' · ').map(part=>lookup(part,parameter)??part).join(' · ');
   if(parts!==candidate)translated=parts;
  }
 }
 if(translated===undefined)return text;
 translated=translated.replace(/\b1 (events|classes|assignments|periods|slides|topics|subjects|hours)\b/g,(_,word:string)=>'1 '+(word==='classes'?'class':word.slice(0,-1)));
 if(!parameter){if(translations.size>4096)translations.clear();translations.set(key,translated);}
 return text.slice(0,text.length-text.trimStart().length)+translated+text.slice(text.trimEnd().length);
}
