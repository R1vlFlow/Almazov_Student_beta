import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {assessmentEvents,assessmentCardMarkup,assessmentMonthMarkup,assessmentDetailsMarkup,nextAssessmentMarkup,validAssessmentSnapshot} from '../dist/ui/assessmentSchedule.js';

const snapshot=JSON.parse(await readFile(new URL('../dist/data/assessments.json',import.meta.url),'utf8'));
assert.ok(validAssessmentSnapshot(snapshot));
const ld=(course,group)=>({program:'31.05.01',course,group});

test('assessment is displayed for its official group and dates, including January',()=>{
  const senior=assessmentEvents(snapshot,ld(4,'423'));
  assert.ok(senior.some(e=>e.assessment.date==='2026-12-24'&&e.title==='Урология'&&e.assessment.start==='09:00'));
  assert.ok(!assessmentEvents(snapshot,ld(4,'416')).some(e=>e.assessment.date==='2026-12-24'&&e.title==='Урология'));
  assert.ok(assessmentEvents(snapshot,ld(2,'201')).some(e=>e.assessment.date==='2027-01-16'&&e.title==='Анатомия человека'));
  assert.ok(assessmentEvents(snapshot,{program:'37.05.01',course:2,group:'201KP'}).some(e=>/психология/i.test(e.title)));
});

test('fifth-year group columns match the winter assessment table',()=>{
  const expectedDates=[[14,18,21,23,29],[14,18,21,24,28],[14,18,23,25,29],[14,16,21,25,29]];
  for(let n=501;n<=522;n++){
    const entries=assessmentEvents(snapshot,ld(5,String(n)));
    const column=n<=506?0:n<=512?1:n<=517?2:3;
    assert.deepEqual(entries.map(e=>Number(e.assessment.date.slice(-2))),expectedDates[column],`group ${n}`);
    assert.ok(entries.every(e=>e.assessment.start==='09:00'&&e.endAt===e.startAt&&e.readOnly));
    assert.equal(entries.filter(e=>e.assessment.type==='graded-credit').length,1);
    assert.equal(entries.filter(e=>e.title==='Офтальмология'&&e.assessment.type==='credit').length,1);
  }
  const entry=assessmentEvents(snapshot,ld(5,'512')).find(e=>e.assessment.date==='2026-12-24');
  assert.equal(entry.title,'Клиническая эпидемиология');
  assert.equal(entry.location,'КПК, ауд. 2154');
  assert.equal(entry.startAt,'2026-12-24T06:00:00.000Z');
  assert.equal(assessmentEvents(snapshot,ld(5,'523')).length,0);
});

test('calendar cards show official data in place and the shortcut appears only outside the period',()=>{
  const group=assessmentEvents(snapshot,ld(5,'507'));
  const entry=group.find(e=>e.assessment.date==='2026-12-24');
  const card=assessmentCardMarkup(entry);
  const month=assessmentMonthMarkup(entry);
  const detail=assessmentDetailsMarkup(entry);
  assert.match(card,/data-open-event=/);
  assert.match(card,/Зачёт с оценкой/);
  assert.match(card,/КПК, ауд\. 2154/);
  assert.match(card,/09:00/);
  assert.match(month,/Сессия/);
  assert.match(month,/Клиническая эпидемиология/);
  assert.match(detail,/datetime="2026-12-24"/);
  assert.doesNotMatch(card+month+detail,/\.pdf|href=|посмотреть файл|09:00–/i);
  assert.match(nextAssessmentMarkup(group,'2026-11-30','2026-12-06','2026-12-02'),/data-session-date="2026-12-14"/);
  assert.equal(nextAssessmentMarkup(group,'2026-12-21','2026-12-27','2026-12-02'),'');
  assert.equal(nextAssessmentMarkup(assessmentEvents(snapshot,ld(1,'123')),'2026-12-21','2026-12-27','2026-12-02'),'');
  const unknown=assessmentEvents(snapshot,{program:'37.05.01',course:2,group:'201КП'}).find(e=>e.assessment.start===null);
  assert.match(assessmentCardMarkup(unknown),/Время уточняется/);
  assert.doesNotMatch(assessmentCardMarkup(unknown),/23:59/);
});

test('retained assessment shows its last verified status without asking students to open files',()=>{
  const previous=structuredClone(snapshot);
  previous.documents.find(doc=>doc.program==='31.05.01'&&doc.course===5).cached=true;
  const [entry]=assessmentEvents(previous,ld(5,'507'));
  const rendered=assessmentCardMarkup(entry)+assessmentDetailsMarkup(entry);
  assert.match(rendered,/Последняя проверенная версия/);
  assert.doesNotMatch(rendered,/href=|\.pdf/i);
  previous.documents.find(doc=>doc.program==='31.05.01'&&doc.course===5).cached=false;
  assert.doesNotMatch(assessmentCardMarkup(assessmentEvents(previous,ld(5,'507'))[0]),/Последняя проверенная версия/);
});

test('client rejects wrong-course, wrong-specialty and duplicate session rows',()=>{
  for(const group of ['407','507П']){
    const candidate=structuredClone(snapshot);
    const doc=candidate.documents.find(doc=>doc.program==='31.05.01'&&doc.course===5);
    doc.events[0].group=group;
    assert.equal(validAssessmentSnapshot(candidate),false);
  }
  const candidate=structuredClone(snapshot);
  const doc=candidate.documents.find(doc=>doc.program==='31.05.01'&&doc.course===5);
  doc.events.push({...doc.events[0],subject:'Подмена предмета'});
  assert.equal(validAssessmentSnapshot(candidate),false);
});
