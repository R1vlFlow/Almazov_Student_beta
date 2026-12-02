import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {assessmentBoardMarkup,groupAssessments,validAssessmentSnapshot} from '../dist/ui/assessmentSchedule.js';

const snapshot=JSON.parse(await readFile(new URL('../dist/data/assessments.json',import.meta.url),'utf8'));
assert.ok(validAssessmentSnapshot(snapshot));
const ld=(course,group)=>({program:'31.05.01',course,group});

test('assessment is displayed for its official group and dates, including January',()=>{
  const senior=groupAssessments(snapshot,ld(4,'423'));
  assert.ok(senior.items.some(e=>e.date==='2026-12-24'&&e.subject==='Урология'&&e.start==='09:00'));
  assert.ok(!groupAssessments(snapshot,ld(4,'416')).items.some(e=>e.date==='2026-12-24'&&e.subject==='Урология'));
  assert.ok(groupAssessments(snapshot,ld(2,'201')).items.some(e=>e.date==='2027-01-16'&&e.subject==='Анатомия человека'));
  assert.ok(groupAssessments(snapshot,{program:'37.05.01',course:2,group:'201KP'}).items.some(e=>e.subject.includes('Психология')||e.subject.includes('психология')));
});

test('session card shows the date and source and does not manufacture exams for an unpublished group',()=>{
  const group=groupAssessments(snapshot,ld(4,'423'));
  const upcoming=assessmentBoardMarkup(group,'2026-11-30','2026-12-06','2026-12-02');
  assert.match(upcoming,/>Сессия</);
  assert.match(upcoming,/data-session-date="2026-12-24"/);
  assert.match(upcoming,/Урология/);
  assert.doesNotMatch(upcoming,/Офтальмология/);
  const week=assessmentBoardMarkup(group,'2026-12-21','2026-12-27','2026-12-02');
  assert.match(week,/Офтальмология/);
  assert.match(week,/расписание|raspisanie_pa_4_kurs_lechebnoe-delo\.pdf#page=1/);
  assert.equal(assessmentBoardMarkup(groupAssessments(snapshot,ld(1,'123')),'2026-12-21','2026-12-27','2026-12-02'),'');
});
