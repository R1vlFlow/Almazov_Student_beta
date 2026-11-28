/** Transliteration is for display only. Map queries always use the Russian source address. */
const names:Readonly<Record<string,string>>={
 'Санкт-Петербург':'Saint Petersburg','Петергоф':'Peterhof','Солнечное':'Solnechnoye','Сред-няя':'Srednyaya',
 'Средняя':'Srednyaya','Аккуратова':'Akkuratova','Коломяжский':'Kolomyazhsky','Долгоозерная':'Dolgoozyornaya',
 'Пархоменко':'Parkhomenko','Удельная':'Udelnaya','Пионерская':'Pionerskaya','Большой Ланг':'Bolshoy Lang Hall','Малый Ланг':'Maly Lang Hall',
 'Центр имени Алмазова':'Almazov Centre','Башня':'Tower','Школа':'School','ЦДТИ':'CDTI','ДЛРК':'DLRK','ЛРК':'LRK','ИМО':'IMO','НОК':'NOK','КПК':'KPK','ГКК':'GKK','НИО ИБС':'NIO IBS',
 'Пропедевтика внутренних болезней':'Propaedeutics of Internal Medicine','База практической подготовки':'Clinical Placement Site','База практической поготовки':'Clinical Placement Site',
 'Бюро судебной медицины':'Bureau of Forensic Medicine','Больница':'Hospital','Городская больница':'City Hospital','Городская поликлиника':'City Polyclinic',
 'проспект':'Prospekt','пр-т':'Prospekt','пр.':'Prospekt','улица':'Street','ул.':'St.','набережная':'Embankment','наб.':'Embankment',
 'шоссе':'Shosse','ш.':'Shosse','пос.':'settlement','муниципальный округ':'municipal district','строение':'structure',
 'аудитория':'room','ауд.':'room','кабинет':'room','каб.':'room','корп.':'building','лит.':'block','этаж':'floor','зал':'hall',
 'пер.':'Lane','д.':'No.','по требованию':'request stop','г. Санкт-Петербург':'Saint Petersburg'
};
const latin:Readonly<Record<string,string>>={а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'yo',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'kh',ц:'ts',ч:'ch',ш:'sh',щ:'shch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya'};
const pairs=Object.entries(names).sort((a,b)=>b[0].length-a[0].length);
export function englishAddress(source:string):string{
 let text=source.replace(/^г\.\s*/iu,'').replace(/([А-Яа-яЁё])-\s+([А-Яа-яЁё])/gu,'$1$2');
 // Shield replacements from later short abbreviations; room and date numbers are never parsed or changed.
 const labels:string[]=[];
 for(const [ru,en] of pairs){
  const escaped=ru.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const boundary=ru.length<=5?'(?<![А-Яа-яЁё])':'';
  text=text.replace(new RegExp(boundary+escaped,'giu'),()=>{const index=labels.push(en)-1;return `\uE000${index.toString(36)}\uE001`;});
 }
 text=text.replace(/[А-Яа-яЁё]/gu,char=>{const value=latin[char.toLowerCase()]??char;return char===char.toUpperCase()?value.charAt(0).toUpperCase()+value.slice(1):value;});
 return text.replace(/\uE000([0-9a-z]+)\uE001/g,(_,index:string)=>labels[parseInt(index,36)]??'').replace(/,\s*/g,', ').replace(/\b(room|floor|block|No\.)(?=[0-9])/g,'$1 ').trim();
}
