#!/usr/bin/env python3
"""Protect group columns, split assessment slots and the publication boundary."""
from pathlib import Path
import json

from official_source_discovery import discover_document_links
from sync_assessments import build_snapshot, cell_items, group_column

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
print('ASSESSMENTS: PASS — group scope, explicit times, split slots and previous verified snapshot')
