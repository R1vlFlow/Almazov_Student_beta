import {APPEARANCE_PALETTES,GRADIENT_PALETTES,gradientBackground,type AccentStyle} from '../core/appearance.js';
import {escapeHtml as esc} from './studyPlanner.js';

const solidGroups=[
 {label:'Синие и фиолетовые',ids:['iris','ocean','sky','royal','indigo','lavender','violet','purple','plum','magenta']},
 {label:'Зелёные и бирюзовые',ids:['forest','olive','lime','green','jade','teal','cyan']},
 {label:'Тёплые',ids:['rose','clay','ruby','coral','amber']},
 {label:'Нейтральные',ids:['slate','graphite']}
];

function paletteOption(name:string,value:string,selected:boolean,style:AccentStyle,paint:string):string{
 const data=style==='gradient'?'data-gradient-id':'data-accent-color';
 return `<button type="button" class="palette-option" ${data}="${value}" aria-pressed="${selected}" aria-label="${esc(name)}">
   <span class="palette-sample" style="background:${paint}"><i aria-hidden="true">✓</i></span>
   <span class="palette-label">${esc(name)}</span>
 </button>`;
}

function paletteGroup(name:string,options:string):string{
 return `<section class="palette-group" aria-label="${esc(name)}">
   <p class="palette-group-label">${esc(name)}</p><div class="palette-items">${options}</div>
 </section>`;
}

export function appearancePickerMarkup(color:string,style:AccentStyle,gradientId?:string):string {
 if(style==='gradient'){
  return [
   paletteGroup('Мягкие градиенты',GRADIENT_PALETTES.filter(p=>p.id.startsWith('pastel-')).map(p=>paletteOption(p.name,p.id,p.id===gradientId,style,gradientBackground(p.id))).join('')),
   paletteGroup('Насыщенные градиенты',GRADIENT_PALETTES.filter(p=>!p.id.startsWith('pastel-')).map(p=>paletteOption(p.name,p.id,p.id===gradientId,style,gradientBackground(p.id))).join(''))
  ].join('');
 }
 const current=color.toLowerCase();
 const custom=/^#[\da-f]{6}$/i.test(color)&&!APPEARANCE_PALETTES.some(p=>p.color===current)
  ?paletteOption('Ваш цвет',color,true,style,color):'';
 return solidGroups.map(group=>paletteGroup(group.label,(group.label==='Нейтральные'?custom:'')+
  APPEARANCE_PALETTES.filter(p=>group.ids.includes(p.id)).map(p=>paletteOption(p.name,p.color,p.color===current,style,p.color)).join(''))).join('');
}
