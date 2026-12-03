import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';

const {parsePracticeScheduleFile}=await import('../dist/services/practiceScheduleImport.js');

function file(name, content, type='text/plain') {
  return new File([content], name, {type});
}

const baseHeaders='Дата;Начало;Окончание;Предмет;Аудитория;Преподаватель;Группа;Программа;Курс;Тип';
const csvRow=(course,group,subject='ОРГ',type='Практика',program='31.05.01')=>`17.10.2026;09:00;12:25;${subject};ауд. 3.6;Петров П.П.;${group};${program};${course};${type}`;

for (const course of [4,5,6]) {
  test(`CSV import reads course ${course} practice and scopes it to the selected group`,async()=>{
    const csv=[baseHeaders,csvRow(course,`${course}24`),csvRow(course,`${course}25`,'Лекция','Лекция'),csvRow(course===6?5:6,`${course}24`,'Чужой курс')].join('\n');
    const rows=await parsePracticeScheduleFile(file('practice.csv',csv),{program:'31.05.01',course,group:`${course}24`});
    assert.equal(rows.length,1);
    assert.deepEqual([rows[0].course,rows[0].group,rows[0].date,rows[0].start,rows[0].end,rows[0].subject,rows[0].teacher],[course,`${course}24`,'2026-10-17','09:00','12:25','ОРГ','Петров П.П.']);
  });
}

test('TSV import accepts one time-range column and keeps the selected group',async()=>{
  const text=['Дата\tВремя\tПредмет\tГруппа\tТип','17.10.2026\t09:00–12:25\tАнатомия\t424\tПЗ'].join('\n');
  const rows=await parsePracticeScheduleFile(file('practice.tsv',text),{program:'31.05.01',course:4,group:'424'});
  assert.equal(rows.length,1);
  assert.deepEqual([rows[0].start,rows[0].end,rows[0].group],['09:00','12:25','424']);
});

test('Excel import converts numeric time cells and preserves teacher',async()=>{
  const workbook=XLSX.utils.book_new();
  const sheet=XLSX.utils.aoa_to_sheet([
    ['Дата','Начало','Окончание','Предмет','Аудитория','Преподаватель','Группа','Курс','Тип'],
    ['17.10.2026',0.375,0.5,'Фармакология','ауд. 1','Сидорова А.А.','524',5,'Практика']
  ]);
  XLSX.utils.book_append_sheet(workbook,sheet,'ПЗ');
  const bytes=XLSX.write(workbook,{type:'array',bookType:'xlsx'});
  const rows=await parsePracticeScheduleFile(file('practice.xlsx',bytes,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),{program:'31.05.01',course:5,group:'524'});
  assert.equal(rows.length,1);
  assert.deepEqual([rows[0].date,rows[0].start,rows[0].end,rows[0].teacher],['2026-10-17','09:00','12:00','Сидорова А.А.']);
});

test('ICS import reads Moscow local time, group and teacher',async()=>{
  const ics=['BEGIN:VCALENDAR','BEGIN:VEVENT','DTSTART;TZID=Europe/Moscow:20261017T090000','DTEND;TZID=Europe/Moscow:20261017T102500','SUMMARY:Клиническая практика','LOCATION:ауд. 3.6','ATTENDEE:Иванов И.И.','GROUP:624','END:VEVENT','END:VCALENDAR'].join('\r\n');
  const rows=await parsePracticeScheduleFile(file('practice.ics',ics,'text/calendar'),{program:'31.05.01',course:6,group:'624'});
  assert.equal(rows.length,1);
  assert.deepEqual([rows[0].date,rows[0].start,rows[0].end,rows[0].group,rows[0].teacher],['2026-10-17','09:00','10:25','624','Иванов И.И.']);
});

test('import tolerates title rows, reordered columns and renamed semantic headers',async()=>{
  const csv=[
    'Расписание практических занятий · осенний семестр',
    'Учебная группа;Дисциплина занятия;Дата проведения;Временной интервал;Место проведения;ФИО преподавателя;Форма занятия',
    '424;Оперативная хирургия;17.10.2026;09:00–12:25;ауд. 3.6;Петров П.П.;ПЗ'
  ].join('\n');
  const rows=await parsePracticeScheduleFile(file('changed-layout.csv',csv),{program:'31.05.01',course:4,group:'424'});
  assert.equal(rows.length,1);
  assert.deepEqual([rows[0].date,rows[0].start,rows[0].end,rows[0].subject,rows[0].teacher],['2026-10-17','09:00','12:25','Оперативная хирургия','Петров П.П.']);
});

test('Excel import searches later worksheets when the first sheet is a cover page',async()=>{
  const workbook=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([['Расписание ПЗ'],['Осенний семестр']]),'Титульный лист');
  XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([
    ['Дата занятия','Группа','Предмет','Время проведения'],
    ['17.10.2026','524','Фармакология','09:00–10:35']
  ]),'Расписание');
  const bytes=XLSX.write(workbook,{type:'array',bookType:'xlsx'});
  const rows=await parsePracticeScheduleFile(file('multi-sheet.xlsx',bytes),{program:'31.05.01',course:5,group:'524'});
  assert.equal(rows.length,1);
  assert.deepEqual([rows[0].date,rows[0].start,rows[0].end],['2026-10-17','09:00','10:35']);
});

const target={program:'31.05.01',course:4,group:'423'};

test('CSV uses the table delimiter after a title and accepts repeated, reordered headings',async()=>{
  const csv=[
    'Практические занятия; осень; 4 курс',
    'Дата,Предмет,Время,Группа',
    '2026-12-02,"Хирургия, практика",09:00–10:35,423',
    'Группа,Время,Предмет,Дата',
    '423,11:00–12:35,Терапия,2026-12-03',
  ].join('\r\n');
  const rows=await parsePracticeScheduleFile(file('blocks.csv',csv),target);
  assert.deepEqual(rows.map(row=>[row.subject,row.date,row.start]),[
    ['Хирургия, практика','2026-12-02','09:00'],['Терапия','2026-12-03','11:00']
  ]);
});

test('empty subjects and invalid dates are never replaced with group metadata or date fragments',async()=>{
  const csv=[
    'Дата;Начало;Окончание;Предмет;Аудитория;Группа',
    '31.11.2026;09:00;10:35;Неверная дата;Школа;423',
    '02.12.2026;09:00;10:35;;Школа;423',
    '02.12.2026;;10:35;Без начала;09:00;423',
    '02.12.2026;09:00;10:35;Хирургия;Школа;423',
  ].join('\n');
  const rows=await parsePracticeScheduleFile(file('dates.csv',csv),target);
  assert.deepEqual(rows.map(row=>[row.date,row.subject]),[['2026-12-02','Хирургия']]);
});

test('Excel expands actual merged date/group cells and keeps consecutive classes',async()=>{
  const book=XLSX.utils.book_new();
  const sheet=XLSX.utils.aoa_to_sheet([
    ['Дата','Время','Предмет','Группа'],
    ['02.12.2026','09:00–10:35','Хирургия','423'],
    [null,'11:00–12:35','Хирургия',null],
    ['03.12.2026','13:30–14:55','Терапия','422'],
    [null,'15:05–16:30','Терапия',null],
  ]);
  sheet['!merges']=['A2:A3','D2:D3','A4:A5','D4:D5'].map(XLSX.utils.decode_range);
  XLSX.utils.book_append_sheet(book,sheet,'ПЗ');
  const rows=await parsePracticeScheduleFile(file('merges.xlsx',XLSX.write(book,{type:'array',bookType:'xlsx'})),target);
  assert.deepEqual(rows.map(row=>[row.date,row.start,row.subject,row.group]),[
    ['2026-12-02','09:00','Хирургия','423'],['2026-12-02','11:00','Хирургия','423']
  ]);
});

test('ICS translates named zones and UTC into Moscow time and skips cancelled and all-day events',async()=>{
  const events=[
    ['DTSTART;TZID=Asia/Yekaterinburg:20261202T110000','DTEND;TZID=Asia/Yekaterinburg:20261202T123500','SUMMARY:Хирургия'],
    ['DTSTART:20261202T080000Z','DTEND:20261202T093500Z','SUMMARY:Терапия'],
    ['DTSTART;VALUE=DATE:20261202','DTEND;VALUE=DATE:20261203','SUMMARY:Весь день'],
    ['DTSTART:20261202T090000','DTEND:20261202T103500','SUMMARY:Отмена','STATUS:CANCELLED'],
  ];
  const ics=['BEGIN:VCALENDAR',...events.flatMap(event=>['BEGIN:VEVENT',...event,'END:VEVENT']),'END:VCALENDAR'].join('\r\n');
  const rows=await parsePracticeScheduleFile(file('zones.ics',ics),target);
  assert.deepEqual(rows.map(row=>[row.subject,row.start,row.end]),[
    ['Хирургия','09:00','10:35'],['Терапия','11:00','12:35']
  ]);
});

test('ICS does not silently import only the first occurrence of a recurring class',async()=>{
  const ics=['BEGIN:VCALENDAR','BEGIN:VEVENT','DTSTART:20261202T090000','DTEND:20261202T103500','RRULE:FREQ=WEEKLY;COUNT=4','SUMMARY:Хирургия','END:VEVENT','END:VCALENDAR'].join('\r\n');
  await assert.rejects(parsePracticeScheduleFile(file('recurring.ics',ics),target),/повторяющиеся занятия/);
});
