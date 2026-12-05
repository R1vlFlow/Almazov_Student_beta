import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {profileFromScheduleLink} from '../dist/data/roster.js';

const app = await readFile(new URL('../src/app.ts', import.meta.url), 'utf8');
const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../public/styles.css', import.meta.url), 'utf8');
const storeSource = await readFile(new URL('../src/services/personalizationStore.ts', import.meta.url), 'utf8');
const kug = JSON.parse(await readFile(new URL('../dist/data/kug.json', import.meta.url), 'utf8'));

class MemoryStorage {
  constructor() { this.values = new Map(); }
  getItem(key) { return this.values.has(key) ? this.values.get(key) : null; }
  setItem(key, value) { this.values.set(key, String(value)); }
  removeItem(key) { this.values.delete(key); }
  clear() { this.values.clear(); }
}

test('fresh profiles have no group, and a confirmed course without published groups survives reload', async () => {
  globalThis.localStorage = new MemoryStorage();
  const store = await import('../dist/services/personalizationStore.js?new-profile');
  assert.equal(store.readPersonalization().academicProfile.group, '');
  assert.equal(store.readPersonalization().academicProfileConfirmed, false);
  store.setAcademicProfile({program:'31.05.02',course:3,group:''});
  const restored = await import('../dist/services/personalizationStore.js?confirmed-profile');
  assert.equal(restored.readPersonalization().academicProfileConfirmed, true);
  assert.equal(restored.readPersonalization().academicProfile.course, 3);
});

test('shared links prefill recognised groups without carrying a saved group across programmes', () => {
  const saved = {program:'31.05.01',course:1,group:'123'};
  assert.deepEqual(profileFromScheduleLink(saved,new URLSearchParams('course=4&group=423')),
    {program:'31.05.01',course:4,group:'423'});
  assert.deepEqual(profileFromScheduleLink(saved,new URLSearchParams('program=31.05.02&course=2')),
    {program:'31.05.02',course:2,group:''});
  assert.equal(profileFromScheduleLink(saved,new URLSearchParams('course=4&group=424')).group,'');
  assert.deepEqual(profileFromScheduleLink(saved,new URLSearchParams('group=000')),saved);
});

test('central personalization store persists profile, theme, subject colors, homework and materials', async () => {
  globalThis.localStorage = new MemoryStorage();
  const store = await import('../dist/services/personalizationStore.js?feature-test');
  const initial = store.readPersonalization();
  const next = store.updatePersonalization({
    displayName: 'Анна Н.', avatarPreset: '🩺', accentColor: '#7c4dff', theme: 'dark', textScale: 135,
    academicProfile: { program: '31.05.02', course: 2, group: '221' },
    subjectColors: { [store.subjectColorKey('Фармакология')]: '#167d6a' },
    tasks: [{ id: 't1', subject: 'Фармакология', text: 'Подготовить конспект', due: '2026-10-11T18:00', done: false, status: 'in_progress', priority: 'high', link: 'https://example.org/task', attachmentName: 'task.pdf', attachmentData: 'data:application/pdf;base64,JVBERi0xLjQ=', program: '31.05.02', course: 2, group: '221', createdAt: '2026-10-09T10:00:00.000Z' }],
    materials: [{ id: 'm1', title: 'Лекция', subject: 'Фармакология', category: 'lecture', description: 'Основной материал', url: 'https://example.org/lecture.pdf', tags: ['экзамен', 'конспект'], helpfulness: 5, createdAt: '2026-10-09T10:00:00.000Z' }]
  });
  assert.equal(next.displayName, 'Анна Н.');
  assert.equal(next.academicProfile.group, '221');
  assert.equal(next.theme, 'dark');
  assert.equal(initial.textScale, 100);
  assert.equal(next.textScale, 135);
  assert.equal(JSON.parse(globalThis.localStorage.getItem('almazov.personalization.v1')).textScale, 135);
  assert.equal(next.subjectColors[store.subjectColorKey('Фармакология')], '#167d6a');
  assert.equal(next.tasks[0].status, 'in_progress');
  assert.equal(next.tasks[0].priority, 'high');
  assert.equal(next.tasks[0].attachmentData, 'data:application/pdf;base64,JVBERi0xLjQ=');
  assert.equal(next.materials[0].category, 'lecture');
  assert.deepEqual(next.materials[0].tags, ['экзамен', 'конспект']);
  assert.equal(next.materials[0].helpfulness, 5);
  assert.ok(globalThis.localStorage.getItem('almazov.personalization.v1'));
  assert.equal(initial.version, 2);
  const options = [...html.match(/<select id="textScale">([\s\S]*?)<\/select>/)[1].matchAll(/<option value="(\d+)"/g)];
  for (const [, value] of options) {
    const percent = Number(value);
    assert.equal(store.updatePersonalization({textScale: percent}).textScale, percent);
    assert.equal(JSON.parse(globalThis.localStorage.getItem('almazov.personalization.v1')).textScale, percent);
  }
  assert.ok(options.some(([, value]) => Number(value) < 100));
  assert.equal(store.updatePersonalization({textScale:999}).textScale,100);
});

test('weekly workweek explicitly includes Monday through Saturday', () => {
  assert.match(app, /if\(state\.view==='workweek'\)\{const m=startOfWeek\(state\.focusDate\);const dates=weekDates\(m\)\.slice\(0,6\)/);
  assert.match(app, /const DAYS=\['Пн','Вт','Ср','Чт','Пт','Сб','Вс'\]/);
  assert.match(app, /from:dates\[0\]!,to:dates\[5\]!,dates/);
  assert.match(app, /function weekdayLabel\(d:string\)/);
  assert.match(app, /<header class="schedule-day-head"><div><h3>\$\{esc\(longDateRu\(date\)\)\}/);
  assert.match(app, /<header><h3>\$\{longDateRu\(d\)\}<\/h3>/);
});

test('schedule mode selector and KUG overlays are wired to calendar rendering', () => {
  for (const mode of ['regular', 'kug', 'combined']) assert.match(html, new RegExp(`data-schedule-mode="${mode}"`));
  assert.match(app, /if\(state\.scheduleMode==='kug'\)return \[\]/);
  assert.match(app, /function kugPeriodsFor\(date:string\)/);
  assert.match(app, /function kugTags\(date:string\)/);
  assert.match(app, /function renderKugGrid\(dates:string\[\]\)/);
  assert.match(app, /function renderKugAgenda\(from:string,to:string\)/);
  assert.match(app, /state\.scheduleMode==='kug'&&state\.view==='month'\?monthRangeDates\(\):rangeDates\(\)/);
  assert.match(app, /state\.view==='agenda'\|\|state\.view==='list'\?renderKugAgenda/);
  assert.match(app, /state\.scheduleMode==='combined'\?dates\.map/);
  assert.ok(kug.periods.some(x => x.kind === 'assessment'));
  assert.ok(kug.periods.some(x => x.kind === 'practice'));
});

test('homework form and list support due dates, priorities, statuses, links and files', () => {
  for (const id of ['taskSubject', 'taskDate', 'taskPriority', 'taskText', 'taskLink', 'taskAttachment', 'taskStatusFilter', 'taskSubjectFilter']) assert.match(html, new RegExp(`id="${id}"`));
  for (const status of ['todo', 'in_progress', 'done']) assert.ok(app.includes(`value="${status}"`));
  for (const priority of ['low', 'medium', 'high']) assert.ok(html.includes(`value="${priority}"`));
  assert.match(app, /taskDueAt\(a,state\.timezone\)/);
  assert.match(app, /function taskBadge\(subject:string\)/);
  assert.match(app, /data-task-status=/);
  assert.match(storeSource, /attachmentData: typeof value\.attachmentData === 'string'.*data:/);
});

test('personal profile exposes appearance without duplicating academic filters', () => {
  for (const id of ['profileNickname', 'avatarUpload', 'avatarPresets', 'profileAccent']) assert.match(html, new RegExp(`id="${id}"`));
  assert.doesNotMatch(html, /id="(?:modalTimezone|settingsTimezone)"/);
  assert.match(html, /<input type="hidden" id="eventTimezone">/);
  for (const id of ['modalProgram','modalCourse','modalGroup']) assert.ok(!html.includes(`id="${id}"`));
  for (const id of ['programSelect','courseSelect','groupSelect']) assert.ok(html.includes(`id="${id}"`));
  const save=app.slice(app.indexOf('function saveProfile()'),app.indexOf('async function cropAvatar'));
  assert.ok(!save.includes('setAcademicProfile')&&!save.includes('state.profile='));
  assert.match(app, /function saveProfile\(\)/);
  assert.match(app, /cropAvatar\(file:File\)/);
  assert.match(app, /updatePersonalization\(\{displayName:nickname,accentColor:/);
  assert.match(app, /setAcademicProfile\(profile\)/);
  assert.match(app, /function applyAppearance\(\)/);
});

test('legacy avatars migrate to vectors without losing photos, notes or academic selection', async()=>{
 globalThis.localStorage=new MemoryStorage();
 const photo='data:image/png;base64,aGVsbG8=';
 globalThis.localStorage.setItem('almazov.personalization.v1',JSON.stringify({version:2,displayName:'Анна',avatarPreset:'🩺',avatarDataUrl:photo,academicProfile:{program:'31.05.01',course:4,group:'423'},tasks:[],materials:[]}));
 const store=await import('../dist/services/personalizationStore.js?vector-migration');
 const migrated=store.readPersonalization();
 assert.equal(migrated.avatarPreset,'medicine');assert.equal(migrated.avatarDataUrl,photo);
 const next=store.updatePersonalization({displayName:'Анна Н.',avatarPreset:'leaf'});
 assert.deepEqual(next.academicProfile,migrated.academicProfile);assert.equal(next.avatarDataUrl,photo);
 const {normalizeAvatarPreset}=await import('../dist/core/avatar.js');
 const {icon}=await import('../dist/ui/icons.js');
 assert.equal(normalizeAvatarPreset('<img onerror=alert(1)>'),'profile');
 assert.ok(!icon('<script>').includes('<script>'));
 for(const [old,id] of Object.entries({'🎓':'graduate','🩺':'medicine','📚':'books','🧬':'science','🌿':'leaf','⭐':'star'})){
  assert.equal(normalizeAvatarPreset(old),id);assert.ok(icon(id).includes('<svg'));
 }
});

test('subject color uses the same normalized key in calendar, homework, resources and settings', () => {
  assert.match(app, /function subjectColor\(e:CalendarEvent\)/);
  assert.match(app, /subjectColorKey\(t\.subject\)/);
  assert.match(app, /subjectColorKey\(item\.subject\)/);
  assert.match(app, /data-subject-color-trigger=/);
  assert.match(css, /--task-subject-color/);
  assert.match(css, /--resource-subject-color/);
});

test('materials provide knowledge-base search, grouping and category/type filters', () => {
  for (const id of ['resourceSearch', 'resourceSubjectFilter', 'resourceCategoryFilter', 'resourceTypeFilter', 'resourceList', 'materialTags', 'materialHelpfulness']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(app, /function getResourceItems\(\)/);
  assert.match(app, /function resourceCategoryFor\(title:string\)/);
  assert.match(app, /const groups=new Map<string,typeof filtered>/);
  assert.match(app, /function saveMaterial\(\)/);
  assert.match(storeSource, /materials: PersonalMaterial\[\]/);
  assert.match(app, /resource-rating/);
  assert.match(app, /resource-tag/);
});

test('responsive styles cover compact phones and keep content from causing page-wide overflow', () => {
  assert.match(css, /@media\(max-width:430px\)/);
  assert.match(css, /@media\(max-width:360px\)/);
  assert.match(css, /body\{overflow-x:clip\}/);
  assert.match(css, /\.task-row\{grid-template-columns:32px minmax\(0,1fr\)/);
  assert.match(css, /\.resource-card\{grid-template-columns:36px minmax\(0,1fr\)/);
  assert.match(css, /overflow-wrap:anywhere/);
});
