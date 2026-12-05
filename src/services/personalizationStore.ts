import {normalizeAvatarPreset} from '../core/avatar.js';
import {validGradientId} from '../core/appearance.js';
import {subjectDisplayName} from '../core/normalize.js';
import type { Course, ProgramCode, Task, ThemeMode } from '../core/types.js';

export type HomeworkStatus = 'todo' | 'in_progress' | 'done';
export type HomeworkPriority = 'low' | 'medium' | 'high';
export interface HomeworkTask extends Task {
  status: HomeworkStatus;
  priority: HomeworkPriority;
  link?: string;
  attachmentName?: string;
  attachmentData?: string;
  attachmentId?:string;
  attachmentSize?:number;
  attachmentType?:string;
}
export interface PersonalMaterial {
  id: string;
  title: string;
  subject: string;
  category: 'lecture' | 'practice' | 'lab' | 'book' | 'link';
  description: string;
  url: string;
  tags?: string[];
  helpfulness?: 1 | 2 | 3 | 4 | 5;
  createdAt: string;
}
export interface AcademicProfile { program: ProgramCode; course: Course; group: string; }
export interface PreparationItem extends AcademicProfile {id:string;date:string;text:string;done:boolean;createdAt:string;}
export interface PersonalizationState {
  version: 2;
  academicProfile: AcademicProfile;
  academicProfileConfirmed: boolean;
  displayName: string;
  avatarPreset: string;
  avatarDataUrl: string;
  accentColor: string;
  accentStyle?: 'solid'|'gradient';
  accentGradient?: string;
  theme: ThemeMode;
  textScale: number;
  timezone: string;
  double1: string;
  double2: string;
  double1Gradient?: string;
  double2Gradient?: string;
  subjectColors: Record<string, string>;
  subjectGradients?: Record<string,string>;
  subjectTeachers: Record<string, string>;
  tasks: HomeworkTask[];
  preparationItems?: PreparationItem[];
  materials: PersonalMaterial[];
}

const KEY = 'almazov.personalization.v1';
const MIGRATION_KEY = 'almazov.data.schemaVersion';
const MIGRATION_BACKUP_KEY = 'almazov.backup.personalization.pre-v2';
let migrationWriteSafe = true;
const INITIAL: PersonalizationState = {
  version: 2,
  academicProfile: { program: '31.05.01', course: 1, group: '' },
  academicProfileConfirmed: false,
  displayName: '', avatarPreset: 'profile', avatarDataUrl: '', accentColor: '#315fce',
  theme: 'system', textScale: 100, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Moscow',
  double1: '#315fce', double2: '#1f9073', subjectColors: {}, subjectTeachers: {}, tasks: [], materials: []
};
let cache: PersonalizationState | null = null;
const color = (v: unknown, fallback: string) => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v) ? v : fallback;
const plain = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));
// Read legacy Latin aliases first so an explicit canonical preference wins.
const subjectEntries=(value:Record<string,unknown>)=>Object.entries(value).sort(([a],[b])=>Number(/^(?:л?атынь)$/iu.test(b.trim()))-Number(/^(?:л?атынь)$/iu.test(a.trim())));

function normalizeTask(value: unknown): HomeworkTask | null {
  if (!plain(value) || typeof value.id !== 'string' || typeof value.subject !== 'string' || typeof value.text !== 'string') return null;
  const status: HomeworkStatus = value.status === 'todo' || value.status === 'in_progress' || value.status === 'done' ? value.status : value.done === true ? 'done' : 'todo';
  const priority: HomeworkPriority = value.priority === 'low' || value.priority === 'high' || value.priority === 'medium' ? value.priority : 'medium';
  const validUrl = typeof value.link === 'string' && /^https?:\/\//i.test(value.link) ? value.link : undefined;
  return {
    ...value,
    id: value.id, subject: value.subject.slice(0, 180), text: value.text.slice(0, 4000), due: typeof value.due === 'string' ? value.due : undefined,
    done: status === 'done', status, priority, link: validUrl,
    kind: ['homework','report','test','credit','makeup','other'].includes(String(value.kind)) ? value.kind as HomeworkTask['kind'] : 'homework',
    dueTimeZone: validTimeZone(value.dueTimeZone),
    attachmentName: typeof value.attachmentName === 'string' ? value.attachmentName.slice(0, 180) : undefined,
    attachmentId:typeof value.attachmentId==='string'&&/^[\w.-]{1,120}$/.test(value.attachmentId)?value.attachmentId:undefined,
    attachmentSize:typeof value.attachmentSize==='number'&&Number.isInteger(value.attachmentSize)&&value.attachmentSize>=0?value.attachmentSize:undefined,
    attachmentType:typeof value.attachmentType==='string'?value.attachmentType.slice(0,100):undefined,
    attachmentData: typeof value.attachmentData === 'string' && value.attachmentData.length < 1_200_000 && /^data:[a-z0-9.+/-]+;base64,[a-z\d+/=]+$/i.test(value.attachmentData) ? value.attachmentData : undefined,
    program: (['31.05.01', '31.05.02', '37.05.01'].includes(String(value.program)) ? value.program : '31.05.01') as ProgramCode,
    course: (Number.isInteger(value.course) && Number(value.course) >= 1 && Number(value.course) <= 6 ? Number(value.course) : 1) as Course,
    group: typeof value.group === 'string' ? value.group.slice(0, 40) : '',
    createdAt: typeof value.createdAt === 'string' ? value.createdAt : new Date(0).toISOString()
  };
}
function validTimeZone(value:unknown):string|undefined {
  if(typeof value!=='string'||value.length>80)return undefined;
  try{new Intl.DateTimeFormat('ru',{timeZone:value}).format();return value;}catch{return undefined;}
}
function normalizePreparation(value:unknown):PreparationItem[] {
  if(!Array.isArray(value))return [];
  const seen=new Set<string>();
  return value.filter((x):x is Record<string,unknown>=>plain(x)&&typeof x.id==='string'&&typeof x.text==='string'&&typeof x.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x.date)&&['31.05.01','31.05.02','37.05.01'].includes(String(x.program))&&Number.isInteger(x.course)&&Number(x.course)>=1&&Number(x.course)<=6&&typeof x.group==='string').filter(x=>{if(seen.has(String(x.id)))return false;seen.add(String(x.id));return true;}).map(x=>({id:String(x.id),text:String(x.text).slice(0,240),date:String(x.date),program:x.program as ProgramCode,course:x.course as Course,group:String(x.group).slice(0,40),done:x.done===true,createdAt:typeof x.createdAt==='string'?x.createdAt:new Date(0).toISOString()}));
}
function normalizeMaterial(value: unknown): PersonalMaterial | null {
  if (!plain(value) || typeof value.id !== 'string' || typeof value.title !== 'string' || typeof value.url !== 'string' || !/^https?:\/\//i.test(value.url)) return null;
  const category = ['lecture', 'practice', 'lab', 'book', 'link'].includes(String(value.category)) ? value.category as PersonalMaterial['category'] : 'link';
  const tags = Array.isArray(value.tags) ? value.tags.filter((tag): tag is string => typeof tag === 'string').map(tag => tag.trim().slice(0, 32)).filter(Boolean).slice(0, 8) : [];
  const helpfulness = Number.isInteger(value.helpfulness) && Number(value.helpfulness) >= 1 && Number(value.helpfulness) <= 5 ? Number(value.helpfulness) as 1 | 2 | 3 | 4 | 5 : undefined;
  return { ...value, id: value.id, title: value.title.slice(0, 180), subject: typeof value.subject === 'string' ? value.subject.slice(0, 180) : 'Без предмета', category, description: typeof value.description === 'string' ? value.description.slice(0, 500) : '', url: value.url, tags, helpfulness, createdAt: typeof value.createdAt === 'string' ? value.createdAt : new Date().toISOString() };
}
function normalize(raw: unknown): PersonalizationState {
  if (!plain(raw)) return { ...INITIAL, academicProfile: { ...INITIAL.academicProfile }, subjectColors: {}, tasks: [], materials: [] };
  const ap = plain(raw.academicProfile) ? raw.academicProfile : {};
  const theme = raw.theme === 'light' || raw.theme === 'dark' || raw.theme === 'system' ? raw.theme : INITIAL.theme;
  const taskRaw = Array.isArray(raw.tasks) ? raw.tasks : [];
  const materialRaw = Array.isArray(raw.materials) ? raw.materials : [];
  const colors: Record<string, string> = {};
  if (plain(raw.subjectColors)) for (const [key, value] of subjectEntries(raw.subjectColors)) { const c = color(value, ''); const normalizedKey = subjectColorKey(key); if (c && normalizedKey) colors[normalizedKey] = c; }
  const teachers: Record<string, string> = {};
  const gradients:Record<string,string>={};
  if(plain(raw.subjectGradients))for(const [key,id] of subjectEntries(raw.subjectGradients)){const normalizedKey=subjectColorKey(key);if(normalizedKey&&validGradientId(id))gradients[normalizedKey]=id;}
  if (plain(raw.subjectTeachers)) for (const [key, value] of subjectEntries(raw.subjectTeachers)) { const normalizedKey = subjectColorKey(key); if (normalizedKey && typeof value === 'string' && value.trim()) teachers[normalizedKey] = value.trim().slice(0, 120); }
  // Keep the original meaning of deadlines entered before per-task time zones.
  const timezone = validTimeZone(raw.timezone) ?? INITIAL.timezone;
  const normalizedTasks = taskRaw.map(normalizeTask).filter((x): x is HomeworkTask => x !== null);
  for(const task of normalizedTasks)if(task.due&&!task.dueTimeZone)task.dueTimeZone=timezone;
  const normalizedMaterials = materialRaw.map(normalizeMaterial).filter((x): x is PersonalMaterial => x !== null);
  const swatches = ['#5478d4', '#138a72', '#bc674d', '#8567be', '#b18120', '#247eae', '#b14d7d', '#657c4e'];
  for (const subject of [...normalizedTasks.map(t => t.subject), ...normalizedMaterials.map(m => m.subject)]) {
    const key = subjectColorKey(subject);
    if (key && !colors[key]) { let seed = 0; for (const ch of key) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0; colors[key] = swatches[seed % swatches.length]!; }
  }
  return {
    ...raw,
    version: 2,
    academicProfile: {
      program: (['31.05.01', '31.05.02', '37.05.01'].includes(String(ap.program)) ? ap.program : INITIAL.academicProfile.program) as ProgramCode,
      course: (Number.isInteger(ap.course) && Number(ap.course) >= 1 && Number(ap.course) <= 6 ? Number(ap.course) : INITIAL.academicProfile.course) as Course,
      group: typeof ap.group === 'string' ? ap.group.slice(0, 40) : INITIAL.academicProfile.group
    },
    academicProfileConfirmed: typeof raw.academicProfileConfirmed === 'boolean'
      ? raw.academicProfileConfirmed
      : typeof ap.group === 'string' && Boolean(ap.group.trim()),
    displayName: typeof raw.displayName === 'string' ? raw.displayName.slice(0, 36) : '',
    avatarPreset: normalizeAvatarPreset(raw.avatarPreset),
    avatarDataUrl: typeof raw.avatarDataUrl === 'string' && /^data:image\/(?:webp|png|jpeg);base64,[a-z\d+/=]+$/i.test(raw.avatarDataUrl) && raw.avatarDataUrl.length < 160_000 ? raw.avatarDataUrl : '',
    accentColor: color(raw.accentColor, INITIAL.accentColor), accentStyle:raw.accentStyle==='gradient'?'gradient':'solid', accentGradient:validGradientId(raw.accentGradient)?raw.accentGradient:undefined, theme,
    textScale: [85,90,95,100,110,120,135,150].includes(Number(raw.textScale)) ? Number(raw.textScale) : 100,
    timezone,
    double1: color(raw.double1, INITIAL.double1), double2: color(raw.double2, INITIAL.double2),double1Gradient:validGradientId(raw.double1Gradient)?raw.double1Gradient:undefined,double2Gradient:validGradientId(raw.double2Gradient)?raw.double2Gradient:undefined,subjectGradients:gradients,
    subjectColors: colors, subjectTeachers: teachers, tasks: normalizedTasks, materials: normalizedMaterials, preparationItems:normalizePreparation(raw.preparationItems)
  };
}
function migrateLegacy(): PersonalizationState {
  const base: PersonalizationState = { ...INITIAL, academicProfile: { ...INITIAL.academicProfile }, subjectColors: {}, tasks: [], materials: [] };
  try {
    const profile = JSON.parse(localStorage.getItem('almazov.profile') ?? 'null') as Record<string, unknown> | null;
    if (plain(profile)) {
      base.academicProfile = { program: (profile.program as ProgramCode) || base.academicProfile.program, course: (Number(profile.course) || 1) as Course, group: String(profile.group ?? base.academicProfile.group) };
      base.academicProfileConfirmed = Boolean(base.academicProfile.group.trim());
      base.displayName = typeof profile.displayName === 'string' ? profile.displayName.slice(0, 36) : typeof profile.nickname === 'string' ? profile.nickname.slice(0, 36) : typeof profile.name === 'string' ? profile.name.slice(0, 36) : base.displayName;
      base.avatarPreset = normalizeAvatarPreset(profile.avatarPreset);
      base.avatarDataUrl = typeof profile.avatarDataUrl === 'string' && /^data:image\/(?:webp|png|jpeg);base64,[a-z\d+/=]+$/i.test(profile.avatarDataUrl) && profile.avatarDataUrl.length < 160_000 ? profile.avatarDataUrl : base.avatarDataUrl;
      base.accentColor = color(profile.accentColor, base.accentColor);
    }
  } catch { /* ignore corrupt previous data */ }
  try {
    const appearance = JSON.parse(localStorage.getItem('almazov.appearance') ?? 'null') as Record<string, unknown> | null;
    if (plain(appearance)) {
      base.double1 = color(appearance.double1, base.double1); base.double2 = color(appearance.double2, base.double2); base.accentColor = color(appearance.accentColor, base.accentColor);
      if (plain(appearance.subjectColors)) base.subjectColors = Object.fromEntries(Object.entries(appearance.subjectColors).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && /^#[\da-f]{6}$/i.test(entry[1])).slice(0, 500));
    }
  } catch { /* ignore */ }
  const theme = localStorage.getItem('almazov.theme'); if (theme === 'light' || theme === 'dark' || theme === 'system') base.theme = theme;
  base.timezone = localStorage.getItem('almazov.timezone') || base.timezone;
  try { const tasks = JSON.parse(localStorage.getItem('almazov.tasks.v2') ?? '[]') as unknown; if (Array.isArray(tasks)) base.tasks = tasks.map(normalizeTask).filter((x): x is HomeworkTask => x !== null); } catch { /* ignore */ }
  try {
    const legacyMaterials = JSON.parse(localStorage.getItem('almazov.materials.v1') ?? localStorage.getItem('almazov.materials') ?? '[]') as unknown;
    if (Array.isArray(legacyMaterials)) base.materials = legacyMaterials.map(normalizeMaterial).filter((x): x is PersonalMaterial => x !== null);
  } catch { /* ignore malformed legacy materials; preserve the original key */ }
  return normalize(base);
}
export function readPersonalization(): PersonalizationState {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      // Back up the complete pre-v2 payload before normalization can discard malformed fields.
      // If quota prevents backup, keep the original key untouched rather than risking data loss.
      if (localStorage.getItem(MIGRATION_KEY) !== '2' && !localStorage.getItem(MIGRATION_BACKUP_KEY)) {
        try { localStorage.setItem(MIGRATION_BACKUP_KEY, raw); }
        catch { migrationWriteSafe = false; }
      }
      const parsed = JSON.parse(raw) as unknown;
      cache = plain(parsed) ? normalize(parsed) : migrateLegacy();
    } else {
      cache = migrateLegacy();
    }
  } catch { cache = migrateLegacy(); }
  if (migrationWriteSafe) {
    try {
      // Upgrade in place only after the old payload is backed up. Other legacy keys are never removed.
      localStorage.setItem(KEY, JSON.stringify(cache));
      localStorage.setItem(MIGRATION_KEY, '2');
    } catch (error) { console.warn('Personalization settings could not be persisted', error); }
  } else {
    console.warn('Personalization migration paused: the original data could not be backed up, so the source key was preserved.');
  }
  return cache;
}
export function savePersonalization(next: PersonalizationState): PersonalizationState {
  if (!migrationWriteSafe) throw new Error('Данные старого профиля сохранены без изменений: не удалось создать резервную копию. Освободите место в хранилище браузера и перезагрузите страницу.');
  const normalized = normalize(next);
  try { localStorage.setItem(KEY, JSON.stringify(normalized)); localStorage.setItem(MIGRATION_KEY, '2'); } catch (error) { throw new Error('Не удалось сохранить персонализацию. Уменьшите размер вложения или аватара.'); }
  cache = normalized;
  if(typeof window!=='undefined')window.dispatchEvent(new Event('app:personalization-change'));
  return cache;
}
export function updatePersonalization(patch: Partial<PersonalizationState>): PersonalizationState {
  return savePersonalization({ ...readPersonalization(), ...patch });
}
export function setAcademicProfile(profile: AcademicProfile): void { updatePersonalization({ academicProfile: profile, academicProfileConfirmed: true }); }
export function subjectColorKey(subject: string): string { return subjectDisplayName(subject).normalize('NFKC').toLocaleLowerCase('ru-RU').replace(/\s+/g, ' ').slice(0, 180); }
