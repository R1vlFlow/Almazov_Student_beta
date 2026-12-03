#!/usr/bin/env python3
"""Protect group columns, split assessment slots and the publication boundary."""
from pathlib import Path
import json
from dataclasses import replace
from tempfile import TemporaryDirectory
from unittest.mock import patch

import fitz
import sync_assessments
from build_official_schedule import build_assessment_index
from official_source_discovery import discover_document_links
from sync_assessments import assessment_rows, build_snapshot, cell_items, group_column, parse_pdf

html = '''<div id="stud_rasp"><div class="spoiler-wrap">
<div class="spoiler-head">Промежуточная аттестация</div><div class="spoiler-body">
<a href="/files/download?id=24">ПА 4 курс — Лечебное дело</a>
<a href="/archive/schedule.pdf">ПА 3 курс ИУП</a></div></div></div>'''
assert list(discover_document_links(html)) == []
links = list(discover_document_links(html, assessments=True))
assert len(links) == 1 and links[0].course == 4 and links[0].program == '31.05.01'
assert group_column('417, 418, 419, 420, 421, 422, 423', '31.05.01', 4)[-1] == '423'
assert group_column('507, 508, 509, 510, 511, 512,', '31.05.01', 5) == [str(n) for n in range(507, 513)]
assert group_column('201 КП, 202КП', '37.05.01', 2) == ['201КП', '202КП']
footer = 'Начало зачетов, экзаменов в 9:00 (Город), 9:20 (Солнечное) // 13:30'
parts = list(cell_items('Психология*\nСолнечное, ауд. 3.21\n// Физическая культура и спорт*\nСолнечное, ауд. 25', footer, {'*':'credit'}))
assert [(row['subject'],row['type'],row['start']) for row in parts] == [
    ('Психология','credit','09:20'), ('Физическая культура и спорт','credit','13:30')]
assert list(cell_items('Анатомия\nШКОЛА, ауд. 8', '', {}))[0]['start'] is None
inline = list(cell_items('Биохимия ЦДТИ, ауд. 4.2.10', footer, {}))[0]
assert (inline['subject'], inline['location'], inline['start']) == ('Биохимия', 'ЦДТИ, ауд. 4.2.10', '09:00')
assert list(cell_items('Лучевая диагностика**\nБашня, 20.08', 'Начало зачетов, экзаменов в 9:00', {'*':'credit'}))[0]['type'] == 'assessment'

snapshot = json.loads((Path(__file__).resolve().parents[1] / 'data' / 'assessments.json').read_text(encoding='utf-8'))
def missing(_):
    raise OSError('simulated unavailable replacement')
new = build_snapshot(links, missing, snapshot)
assert new['pending'] and all(doc['cached'] for doc in new['documents'])
assert {(doc['url'],doc.get('sha256')) for doc in snapshot['documents']} == {(doc['url'],doc.get('sha256')) for doc in new['documents']}


def exam_pdf(day='14.12.2026', weekday='Пн', room='2154', last_group='502,', empty=False):
    with fitz.open() as pdf:
        page = pdf.new_page(width=620, height=290)
        x = (30, 144, 264, 424, 590)
        y = (98, 124, 150, 194)
        for index, offset in enumerate(x):
            page.draw_line((offset, y[1] if index == 3 else y[0]), (offset, y[-1]))
        for index, offset in enumerate(y):
            page.draw_line((x[2] if index == 1 else x[0], offset), (x[-1], offset))

        def put(left, top, line):
            page.insert_text((left, top), line, fontname='china-s', fontsize=9)

        put(30, 32, 'Расписание зимней промежуточной аттестации')
        put(30, 51, '5 курс, специальность 31.05.01 Лечебное дело')
        put(30, 70, '2026/2027 учебный год')
        put(35, 115, 'Дата')
        put(x[1]+5, 115, 'День недели')
        put(x[2]+5, 115, 'Учебные группы')
        put(x[2]+5, 140, '501')
        put(x[3]+5, 140, last_group)
        put(35, 167, day)
        put(x[1]+5, 167, weekday)
        put(x[2]+5, 167, 'Педиатрия')
        put(x[2]+5, 182, 'КПК, ауд. 1007')
        if not empty:
            put(x[3]+5, 167, 'Офтальмология*')
            put(x[3]+5, 182, f'КПК, ауд. {room}')
        put(35, 216, '* - зачёт.')
        put(35, 235, 'Начало зачетов, экзаменов в 9:00')
        return pdf.tobytes()


source = replace(links[0], course=5)
groups = {('31.05.01', 5): {'501', '502'}}
original_pdf = exam_pdf()
verified_doc = parse_pdf(original_pdf, source)
assert [(r['group'], r['start'], r['type']) for r in verified_doc['events']] == [
    ('501', '09:00', 'assessment'), ('502', '09:00', 'credit')]
calendar_periods = [
    {'from': '2026-09-01', 'to': '2026-12-23', 'kind': 'study', 'label': 'Обучение'},
    {'from': '2026-12-24', 'to': '2027-01-14', 'kind': 'assessment', 'label': 'Промежуточная аттестация'},
    {'from': '2027-06-01', 'to': '2027-06-10', 'kind': 'assessment', 'label': 'Государственная итоговая аттестация'},
]
with patch('sync_kug_and_calendar.resolve_kug', return_value=(source, original_pdf, calendar_periods, '2026/2027')):
    index, index_sources = build_assessment_index(None, links)
assert len(index) == 12 and len(index_sources) == 6
assert index[-1]['kind'] == 'gia' and all(row['sourceUrl'] == source.url for row in index)
published = {**snapshot, 'documents': [verified_doc]}
first_audit = []
first = build_snapshot([source], lambda _: original_pdf, rosters=groups, audit=first_audit)
assert first['documents'] == [] and first_audit[0]['decision'] == 'held'

replaced_url = replace(source, url='https://education.almazovcentre.ru/renamed.pdf')
same_rows = build_snapshot([replaced_url], lambda _: original_pdf, published, rosters=groups)
assert same_rows['documents'][0]['url'] == replaced_url.url and not same_rows['pending']
quoted = parse_pdf(exam_pdf(room='"2154"'), source)
quoted['events'][1]['location'] = 'КПК, ауд. «2154»'
same_room = build_snapshot([source], lambda _: exam_pdf(room='"2154"'), {**published, 'documents': [quoted]},
                           rosters=groups)
assert not same_room['pending'] and not same_room['documents'][0].get('cached')

for bad_pdf in (exam_pdf(weekday='Вт'), exam_pdf(day='15.06.2027',weekday='Вт'),
                exam_pdf(last_group='501'), exam_pdf(last_group='503'), exam_pdf(empty=True)):
    audit = []
    held = build_snapshot([source], lambda _: bad_pdf, published, rosters=groups, audit=audit)
    assert held['documents'][0]['cached'] and held['pending']
    assert audit[0]['decision'] == 'invalid-or-unavailable'
    assert assessment_rows(held['documents'][0]) == assessment_rows(verified_doc)

replacement = exam_pdf(room='3254')
audit = []
withheld = build_snapshot([source], lambda _: replacement, published, rosters=groups, audit=audit)
assert assessment_rows(withheld['documents'][0]) == assessment_rows(verified_doc) and withheld['pending']
key = (audit[0]['scope'], audit[0]['fingerprint'])
approved = {key: 'Room 3254 verified in the official PDF.'}
released = build_snapshot([source], lambda _: replacement, published, rosters=groups, reviews=approved)
assert not released['pending'] and released['documents'][0]['events'][1]['location'] == 'КПК, ауд. 3254'
blocked = build_snapshot([source], lambda _: replacement + b'\n%another revision', published, rosters=groups, reviews=approved)
assert blocked['pending'] and blocked['documents'][0]['cached']
conflict = build_snapshot([source, replaced_url], lambda url: replacement if url == source.url else original_pdf,
                          published, rosters=groups)
assert len(conflict['pending']) == 2 and conflict['documents'][0]['cached']

with TemporaryDirectory(prefix='assessment-refresh-test-') as directory:
    path = Path(directory) / 'assessments.json'
    path.write_text(json.dumps(published,ensure_ascii=False), encoding='utf-8')
    log = Path(directory) / 'audit.json'
    with patch.object(sync_assessments, 'OUT', path), patch.object(sync_assessments, 'AUDIT', log), \
         patch.object(sync_assessments, 'read_document_links', side_effect=OSError('student hub timed out')):
        sync_assessments.main()
    retained = json.loads(path.read_text(encoding='utf-8'))
    assert retained['checkedAt'] == published['checkedAt']
    assert retained['documents'][0]['cached'] and assessment_rows(retained['documents'][0]) == assessment_rows(verified_doc)
    assert json.loads(log.read_text(encoding='utf-8'))[0]['decision'] == 'refresh-failed'
print('ASSESSMENTS: PASS — group scope, explicit times, split slots and previous verified snapshot')
