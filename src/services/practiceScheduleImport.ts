import {MAX_SCHEDULE_FILE_SIZE} from '../core/uploadLimits.js';
import * as XLSX from 'xlsx';
import { parseHtmlTable } from '../core/htmlTableParser.js';
import { localDateTimeInput, localDateTimeToUtc } from '../core/time.js';
import type { Course, ProgramCode } from '../core/types.js';

export interface ImportedPractice {
  id: string;
  program: ProgramCode;
  course: Course;
  group: string;
  date: string;
  start: string;
  end: string;
  subject: string;
  location: string;
  teacher: string;
  sourceFile: string;
  createdAt: string;
}

interface ImportTarget { program: ProgramCode; course: Course; group: string; }

const DB_NAME = 'almazov-imported-practices';
const STORE = 'practice-events';
const DB_VERSION = 1;
const MAX_FILE_SIZE = MAX_SCHEDULE_FILE_SIZE;
const aliases: Record<string, string[]> = {
  date: ['дата', 'число', 'дата занятия', 'дата проведения', 'день', 'date'],
  start: ['начало', 'начало занятия', 'время начала', 'время', 'время проведения', 'интервал времени', 'временной интервал', 'период', 'start', 'time'],
  end: ['окончание', 'окончание занятия', 'конец', 'время окончания', 'до', 'end'],
  subject: ['предмет', 'дисциплина', 'занятие', 'название занятия', 'наименование дисциплины', 'тема', 'subject', 'summary', 'название'],
  location: ['аудитория', 'ауд', 'место', 'место проведения', 'корпус', 'кабинет', 'адрес', 'location', 'room'],
  teacher: ['преподаватель', 'преподаватель фио', 'фио преподавателя', 'преподаватель (фио)', 'фио', 'учитель', 'teacher'],
  group: ['группа', 'учебная группа', 'академическая группа', 'group'],
  program: ['программа', 'специальность', 'код специальности', 'направление подготовки', 'program'],
  course: ['курс', 'курс обучения', 'course'],
  type: ['тип', 'вид занятия', 'тип занятия', 'форма занятия', 'type']
};

const norm = (value: unknown) => String(value ?? '').replace(/^\uFEFF/, '').trim().toLocaleLowerCase('ru-RU').replace(/ё/g, 'е').replace(/[._-]+/g, ' ').replace(/\s+/g, ' ');
const clean = (value: unknown) => String(value ?? '').trim().replace(/\s+/g, ' ');

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('scope', 'scope', { unique: false });
        store.createIndex('date', 'date', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Не удалось открыть отдельное хранилище практических занятий.'));
    request.onblocked = () => reject(new Error('Хранилище расписания занято другой вкладкой. Закройте старые вкладки и повторите.'));
  });
}

export function practiceScope(program: ProgramCode, course: Course, group: string): string {
  return `${program}:${course}:${clean(group).toLocaleLowerCase('ru-RU')}`;
}

export async function listImportedPractices(program: ProgramCode, course: Course, group: string, from: string, to: string): Promise<ImportedPractice[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).index('scope').getAll(practiceScope(program, course, group));
    req.onsuccess = () => resolve((req.result as Array<ImportedPractice & { scope: string }>).filter(e => e.date >= from && e.date <= to).sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start)));
    req.onerror = () => reject(req.error ?? new Error('Не удалось прочитать импортированные ПЗ.'));
    tx.oncomplete = () => db.close();
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function countImportedPractices(program: ProgramCode, course: Course, group: string): Promise<number> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).index('scope').count(practiceScope(program, course, group));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Не удалось проверить ранее загруженные ПЗ.'));
    tx.oncomplete = () => db.close();
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function saveImportedPractices(rows: ImportedPractice[], replaceScope: boolean): Promise<{ added: number; total: number }> {
  if (!rows.length) throw new Error('В файле нет строк практических занятий для выбранной группы.');
  const scope = practiceScope(rows[0]!.program, rows[0]!.course, rows[0]!.group);
  if (rows.some(row => practiceScope(row.program, row.course, row.group) !== scope)) throw new Error('Одна загрузка должна относиться к одной программе, курсу и группе.');
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const index = store.index('scope');
    const existingRequest = index.getAll(scope);
    let result = { added: 0, total: 0 };
    existingRequest.onsuccess = () => {
      const existing = existingRequest.result as Array<ImportedPractice & { scope: string }>;
      const duplicateKey = (row: ImportedPractice) => [row.date, row.start, row.end, norm(row.subject), norm(row.location)].join('|');
      const seen = new Set(replaceScope ? [] : existing.map(duplicateKey));
      const additions = rows.filter(row => { const key = duplicateKey(row); if (seen.has(key)) return false; seen.add(key); return true; });
      // Queue all deletions before puts in this same transaction. A live cursor
      // can otherwise visit and remove the rows that were just added.
      if (replaceScope) for (const row of existing) store.delete(row.id);
      for (const row of additions) store.put({ ...row, scope });
      result = { added: additions.length, total: replaceScope ? additions.length : existing.length + additions.length };
    };
    existingRequest.onerror = () => { try { tx.abort(); } catch {} reject(existingRequest.error ?? new Error('Не удалось сохранить ПЗ.')); };
    tx.oncomplete = () => { db.close(); resolve(result); };
    tx.onerror = () => { db.close(); reject(tx.error ?? new Error('Не удалось сохранить ПЗ.')); };
    tx.onabort = () => { db.close(); reject(tx.error ?? new Error('Импорт отменён: файл не изменил расписание.')); };
  });
}

function calendarDate(year: string, month: string, day: string): string {
  const text = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const date = new Date(text + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === text ? text : '';
}

function dateValue(value: unknown): string {
  if (value instanceof Date && Number.isFinite(value.getTime())) return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  const text = clean(value);
  let m = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?=$|[T\s])/);
  if (m) return calendarDate(m[1]!, m[2]!, m[3]!);
  m = text.match(/^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})$/);
  if (m) return calendarDate(m[3]!, m[2]!, m[1]!);
  const serial = typeof value === 'number' ? value : /^\d{5}$/.test(text) ? Number(text) : 0;
  if (serial > 20000 && serial < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  return '';
}

function timeValue(value: unknown): string {
  if (value instanceof Date && Number.isFinite(value.getTime())) return `${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`;
  if (typeof value === 'number' && value >= 0 && value < 1) {
    const minutes = Math.round(value * 1440);
    return minutes < 1440 ? `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}` : '';
  }
  const match = clean(value).match(/^([01]?\d|2[0-3])[:.]([0-5]\d)(?::[0-5]\d)?$/);
  return match ? `${String(Number(match[1])).padStart(2, '0')}:${match[2]}` : '';
}

function headerField(value: unknown): string {
  const name = norm(value);
  for (const [key, names] of Object.entries(aliases)) if (names.includes(name)) return key;
  if (/дата|числ/.test(name)) return 'date';
  if (/групп/.test(name)) return 'group';
  if (/препод|учител|доцент|профессор|фио/.test(name)) return 'teacher';
  if (/тип|вид занятия|форма занятия/.test(name)) return 'type';
  if (/оконч|конец|время до/.test(name)) return 'end';
  if (/начал|время|интервал|период|временн/.test(name)) return 'start';
  if (/дисциплин|предмет|назван.*занят|занятие|тема/.test(name)) return 'subject';
  if (/аудит|кабинет|место|корпус|адрес/.test(name)) return 'location';
  if (/специальност|направлени|программ/.test(name)) return 'program';
  if (/курс/.test(name)) return 'course';
  return '';
}

function timeRange(value: unknown): [string, string] | null {
  const match = clean(value).match(/^(?:с\s+)?(\d{1,2}[:.]\d{2}(?::\d{2})?)\s*(?:[-–—]|до)\s*(\d{1,2}[:.]\d{2}(?::\d{2})?)$/i);
  if (!match) return null;
  const start = timeValue(match[1]), end = timeValue(match[2]);
  return start && end && start < end ? [start, end] : null;
}

function headerColumns(row: unknown[]): Record<string, number> {
  const columns: Record<string, number> = {};
  row.forEach((cell, index) => {
    const field = headerField(cell);
    if (field && columns[field] === undefined) columns[field] = index;
  });
  return columns;
}

function hasScheduleHeaders(columns: Record<string, number>): boolean {
  return columns.date !== undefined && columns.start !== undefined && columns.subject !== undefined;
}

function parseRows(matrix: unknown[][], fileName: string, target: ImportTarget): ImportedPractice[] {
  const rows = (matrix ?? []).filter(row => Array.isArray(row));
  if (!rows.length) throw new Error('В файле не нашёл строк таблицы. Проверьте, что лист не пустой и данные сохранены как таблица.');
  const candidates: Array<{ header: number; columns: Record<string, number>; score: number; dataStart: number }> = [];
  const maxHeader = Math.min(rows.length, 40);
  const explicitHeader = rows.slice(0, maxHeader).findIndex(row => hasScheduleHeaders(headerColumns(row)));
  for (let i = 0; i < maxHeader; i++) {
    if (explicitHeader !== -1 && i !== explicitHeader) continue;
    const columns = headerColumns(rows[i] ?? []);
    const sample = rows.slice(i + 1, i + 13);
    const width = Math.max(0, ...sample.map(row => row.length));
    const hasDate = columns.date !== undefined || Array.from({ length: width }, (_, col) => col).some(col => sample.filter(row => !!dateValue(row[col])).length >= 2);
    const hasSubject = columns.subject !== undefined || Array.from({ length: width }, (_, col) => col).some(col =>
      sample.filter(row => { const v = clean(row[col]); return v.length >= 3 && !dateValue(row[col]) && !timeValue(row[col]) && !timeRange(row[col]) && !/^\d{3}(?:КП|П)?$/i.test(v); }).length >= 2);
    const timeColumns = Array.from({ length: width }, (_, col) => col);
    const hasRange = timeColumns.some(col => sample.filter(row => !!timeRange(row[col])).length >= 1);
    const splitTimeColumns = timeColumns.filter(col => sample.filter(row => !!timeValue(row[col])).length >= 2);
    const hasSplitTime = splitTimeColumns.length >= 2;
    const hasTime = columns.start !== undefined || hasRange || hasSplitTime;
    const signalCount = Object.keys(columns).length;
    const score = (hasDate ? 5 : 0) + (hasSubject ? 4 : 0) + (hasTime ? 5 : 0) + Math.min(signalCount, 6) + Math.min(sample.filter(row => row.some(v => clean(v))).length, 8) / 10;
    if (hasDate && hasSubject && hasTime) candidates.push({ header: i, columns, score, dataStart: i + 1 });
  }
  candidates.sort((a, b) => b.score - a.score || a.header - b.header);
  const best = candidates[0];
  const second = candidates[1];
  if (!best) {
    throw new Error('Не удалось уверенно распознать таблицу. Нужны столбцы с датой, предметом и временем; заголовки могут называться по-разному. В Excel проверьте, что дата и время находятся в ячейках, а не только в изображении.');
  }
  if (second && Math.abs(best.score - second.score) < 0.15 && best.header !== second.header) {
    throw new Error('В файле найдено несколько похожих таблиц. Оставьте нужное расписание на одном листе или удалите повторную шапку.');
  }
  let columns = { ...best.columns };
  const sample = rows.slice(best.dataStart, best.dataStart + 20);
  const width = Math.max(0, ...sample.map(row => row.length));
  const findDataColumn = (predicate: (value: unknown) => boolean, minimum = 1) => {
    let winner = -1, count = 0;
    for (let col = 0; col < width; col++) {
      const hits = sample.filter(row => predicate(row[col])).length;
      if (hits > count) { winner = col; count = hits; }
    }
    return count >= minimum ? winner : -1;
  };
  if (columns.date === undefined) { const col = findDataColumn(v => !!dateValue(v), 2); if (col >= 0) columns.date = col; }
  if (columns.subject === undefined) {
    const col = findDataColumn(v => { const x = clean(v); return x.length >= 3 && !dateValue(v) && !timeValue(v) && !timeRange(v) && !/^\d{3}(?:КП|П)?$/i.test(x); }, 2);
    if (col >= 0) columns.subject = col;
  }
  if (columns.start === undefined) {
    const rangeCol = findDataColumn(v => !!timeRange(v), 1);
    if (rangeCol >= 0) columns.start = rangeCol;
    else {
      const timeCols = Array.from({ length: width }, (_, col) => col).filter(col => sample.filter(row => !!timeValue(row[col])).length >= 2);
      if (timeCols.length >= 2) { columns.start = timeCols[0]!; if (columns.end === undefined) columns.end = timeCols[1]!; }
      else if (timeCols.length === 1) columns.start = timeCols[0]!;
    }
  }
  const value = (row: unknown[], key: string) => columns[key] === undefined ? '' : row[columns[key]!] ?? '';
  const rowsOut: ImportedPractice[] = [];
  const selectedGroup = clean(target.group);
  const seen = new Set<string>();
  const diagnostics = { rows: 0, dates: 0, subjects: 0, starts: 0, ends: 0, valid: 0 };
  for (const cells of rows.slice(best.dataStart)) {
    if (!cells?.some(cell => clean(cell))) continue;
    if (!cells.some(cell => dateValue(cell))) {
      const nextHeader = headerColumns(cells);
      if (hasScheduleHeaders(nextHeader)) { columns = nextHeader; continue; }
    }
    diagnostics.rows++;
    const providedProgram = norm(value(cells, 'program'));
    const providedCourse = clean(value(cells, 'course')).match(/\d+/)?.[0];
    const providedGroup = clean(value(cells, 'group'));
    const programHint = providedProgram.includes('31 05 01') || providedProgram.includes('лечебное дело') ? '31.05.01' : providedProgram.includes('31 05 02') || providedProgram.includes('педиатр') ? '31.05.02' : providedProgram.includes('37 05 01') || providedProgram.includes('клиническая психология') ? '37.05.01' : '';
    if (programHint && programHint !== target.program) continue;
    if (providedCourse && Number(providedCourse) !== target.course) continue;
    if (providedGroup && selectedGroup && norm(providedGroup) !== norm(selectedGroup)) continue;
    const type = norm(value(cells, 'type'));
    if (type && /(лекц|lecture)/.test(type)) continue;
    const date = dateValue(value(cells, 'date'));
    const subjectCell = clean(value(cells, 'subject'));
    const subject = subjectCell;
    let start = timeValue(value(cells, 'start'));
    let end = timeValue(value(cells, 'end'));
    const range = timeRange(value(cells, 'start'));
    if (range) { start = range[0]; if (columns.end === undefined) end = range[1]; }
    if (date) diagnostics.dates++;
    if (subject) diagnostics.subjects++;
    if (start) diagnostics.starts++;
    if (end) diagnostics.ends++;
    if (date && subject && start && end && end > start) diagnostics.valid++;
    if (!date || !subject || !start || !end || end <= start) continue;
    const group = providedGroup || selectedGroup;
    if (!group) continue;
    const location = clean(value(cells, 'location'));
    const teacher = clean(value(cells, 'teacher'));
    const source = [target.program, target.course, group, date, start, end, subject, location, teacher].join('|');
    const id = `practice-${simpleHash(source)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    rowsOut.push({ id, program: target.program, course: target.course, group, date, start, end, subject: subject.slice(0, 180), location: location.slice(0, 180), teacher: teacher.slice(0, 120), sourceFile: fileName.slice(0, 180), createdAt: new Date().toISOString() });
  }
  if (!rowsOut.length) throw new Error(`Таблица распознана, но подходящих ПЗ для выбранных курса и группы не нашлось. Проверено строк: ${diagnostics.rows}; с датой: ${diagnostics.dates}; предметом: ${diagnostics.subjects}; началом: ${diagnostics.starts}; окончанием: ${diagnostics.ends}. Проверьте даты, группу и тип занятий.`);
  return rowsOut;
}
function simpleHash(text: string): string { let hash = 2166136261; for (const char of text) { hash ^= char.charCodeAt(0); hash = Math.imul(hash, 16777619); } return (hash >>> 0).toString(16); }

function delimitedRows(text: string, delimiter: string, limit = Infinity): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) { if (char === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (char === '"') quoted = false; else cell += char; }
    else if (char === '"' && !cell.trim()) { cell = ''; quoted = true; }
    else if (char === delimiter) { row.push(cell); cell = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some(x => x.trim())) rows.push(row);
      if (rows.length >= limit) return rows;
      row = []; cell = '';
    }
    else cell += char;
  }
  if (quoted) throw new Error('В таблице есть незакрытые кавычки. Сохраните файл заново.');
  row.push(cell); if (row.some(x => x.trim())) rows.push(row);
  return rows;
}

function csvMatrix(text: string): string[][] {
  const candidates = [';', '\t', ','].map(delimiter => {
    try {
      const rows = delimitedRows(text, delimiter, 48);
      const headers = rows.filter(row => hasScheduleHeaders(headerColumns(row)));
      const counts = new Map<number, number>();
      for (const row of rows) if (row.length >= 3) counts.set(row.length, (counts.get(row.length) ?? 0) + 1);
      return {delimiter, score: headers.length * 100 + Math.max(0, ...counts.values())};
    } catch {
      return {delimiter, score: -1};
    }
  });
  candidates.sort((a, b) => b.score - a.score);
  return delimitedRows(text, candidates[0]!.delimiter);
}

function decodeScheduleText(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data);
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  if (!utf8.includes('\uFFFD')) return utf8;
  try {
    const windows = new TextDecoder('windows-1251').decode(bytes);
    return (windows.match(/\uFFFD/g)?.length ?? 0) < (utf8.match(/\uFFFD/g)?.length ?? 0) ? windows : utf8;
  } catch { return utf8; }
}

function htmlScheduleTables(text: string): string[][][] {
  if (typeof DOMParser === 'undefined') return [];
  const document = new DOMParser().parseFromString(text, 'text/html');
  return Array.from(document.querySelectorAll('table'))
    .map(table => parseHtmlTable(table.outerHTML))
    .filter(rows => rows.some(row => row.some(cell => cell)));
}

function icsMatrix(text: string): string[][] {
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const rows: string[][] = [['Дата', 'Начало', 'Окончание', 'Предмет', 'Аудитория', 'Преподаватель', 'Группа', 'Тип']];
  let event: Record<string, string> | null = null;
  for (const line of lines) {
    if (line.toUpperCase() === 'BEGIN:VEVENT') { event = {}; continue; }
    if (line.toUpperCase() === 'END:VEVENT' && event) {
      if (event.STATUS?.toUpperCase() === 'CANCELLED') { event = null; continue; }
      if ('RRULE' in event || 'RDATE' in event || 'EXDATE' in event || 'RECURRENCE-ID' in event) {
        throw new Error('Календарь содержит повторяющиеся занятия. Для импорта укажите даты каждого занятия в таблице Excel или CSV.');
      }
      const start = icsDate(event.DTSTART ?? '', event.startZone);
      const end = icsDate(event.DTEND ?? '', event.endZone);
      // An all-day or overnight calendar event is not a timed practice slot.
      if (start && end && start.date === end.date) rows.push([start.date, start.time, end.time, event.SUMMARY ?? '', event.LOCATION ?? '', event.ATTENDEE ?? '', event.GROUP ?? '', event.CATEGORIES ?? '']);
      event = null; continue;
    }
    if (!event) continue;
    const separator = line.indexOf(':'); if (separator < 0) continue;
    const keyRaw = line.slice(0, separator); const key = keyRaw.split(';')[0]!.toUpperCase();
    const zone = keyRaw.match(/(?:^|;)TZID="?([^;:"]+)/i)?.[1] ?? '';
    const raw = line.slice(separator + 1).replace(/\\n/gi, ' ').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\').trim();
    if (key === 'DTSTART') event.startZone = zone;
    if (key === 'DTEND') event.endZone = zone;
    if (['DTSTART', 'DTEND', 'SUMMARY', 'LOCATION', 'ATTENDEE', 'GROUP', 'STATUS', 'CATEGORIES', 'RRULE', 'RDATE', 'EXDATE', 'RECURRENCE-ID'].includes(key)) event[key] = raw;
    if (key === 'DESCRIPTION' && !event.SUMMARY) event.SUMMARY = raw;
  }
  return rows;
}

function icsDate(value: string, zone?: string): { date: string; time: string } | null {
  const match = value.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})([0-5]\d)?(Z)?$/i);
  if (!match) return null;
  const date = calendarDate(match[1]!, match[2]!, match[3]!);
  const time = timeValue(`${match[4]}:${match[5]}`);
  if (!date || !time) return null;
  if (match[7] || zone) {
    try {
      const local = `${date}T${time}`;
      const instant = match[7] ? local + ':00Z' : localDateTimeToUtc(local, zone!);
      if (!match[7] && localDateTimeInput(instant, zone!) !== local) throw new Error('Invalid local time');
      const [day, clock] = localDateTimeInput(instant, 'Europe/Moscow').split('T');
      return {date: day!, time: clock!};
    } catch {
      throw new Error('Не удалось перевести часовой пояс календаря. Экспортируйте расписание в UTC или по московскому времени.');
    }
  }
  return { date, time };
}

export async function parsePracticeScheduleFile(file: File, target: ImportTarget): Promise<ImportedPractice[]> {
  if (!file.size || file.size > MAX_FILE_SIZE) throw new Error('Файл должен быть не пустым и не больше 50 МБ.');
  const extension = file.name.split('.').pop()?.toLocaleLowerCase('en-US') ?? '';
  let matrix: unknown[][];
  if (extension === 'csv' || extension === 'tsv' || extension === 'txt') matrix = csvMatrix(decodeScheduleText(await file.arrayBuffer()));
  else if (extension === 'ics') matrix = icsMatrix(decodeScheduleText(await file.arrayBuffer()));
  else if (extension === 'html' || extension === 'htm') {
    const tables = htmlScheduleTables(decodeScheduleText(await file.arrayBuffer()));
    const parsed = tables.flatMap(table => { try { return parseRows(table, file.name, target); } catch { return []; } });
    const unique = new Map(parsed.map(row => [row.id, row]));
    if (!unique.size) throw new Error('В HTML не нашёл таблицу расписания с датами, предметами и временем.');
    return [...unique.values()];
  }
  else if (['xlsx', 'xls', 'ods'].includes(extension)) {
    const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
    const sheets = workbook.SheetNames.map(name => {
      const sheet = workbook.Sheets[name];
      if (!sheet?.['!ref']) return [];
      const range = XLSX.utils.decode_range(sheet['!ref']);
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: '', blankrows: true });
      for (const {s, e} of sheet['!merges'] ?? []) {
        const value = rows[s.r - range.s.r]?.[s.c - range.s.c];
        if (value === undefined || value === '') continue;
        for (let r = Math.max(s.r, range.s.r); r <= Math.min(e.r, range.e.r); r++) {
          const row = rows[r - range.s.r];
          if (!row) continue;
          for (let c = Math.max(s.c, range.s.c); c <= Math.min(e.c, range.e.c); c++) {
            const index = c - range.s.c;
            if (!clean(row[index])) row[index] = value;
          }
        }
      }
      return rows;
    }).filter(sheet => sheet.length);
    if (!sheets.length) throw new Error('В книге Excel нет заполненных листов.');
    const parsed: ImportedPractice[] = [];
    const ignored: string[] = [];
    for (const sheetRows of sheets) {
      try { parsed.push(...parseRows(sheetRows, file.name, target)); }
      catch (error) { ignored.push(error instanceof Error ? error.message : String(error)); }
    }
    const unique = new Map(parsed.map(row => [row.id, row]));
    if (!unique.size) throw new Error(ignored[0] ?? 'В книге не найдено подходящее расписание.');
    return [...unique.values()];
  } else throw new Error('Поддерживаются Excel (.xlsx, .xls), CSV/TSV и календарь ICS. PDF сохраните как Excel или CSV перед импортом.');
  return parseRows(matrix, file.name, target);
}
