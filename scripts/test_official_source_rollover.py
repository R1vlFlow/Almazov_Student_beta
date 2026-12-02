#!/usr/bin/env python3
"""Exercise discovery with public-page layouts and renamed schedule documents."""
import datetime as dt
import json
from pathlib import Path
import tempfile
from unittest.mock import patch

import fitz
import build_official_schedule as official
import build_specialist_program_schedules as specialist
import sync_kug_and_calendar as sync
from official_source_discovery import PAGE, discover_document_links, lecture_period

ROOT = Path(__file__).resolve().parents[1]
HOST = 'https://education.almazovcentre.ru'


def pdf(text):
    fonts = (Path('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'), Path('C:/Windows/Fonts/arial.ttf'),
             Path('/System/Library/Fonts/Supplemental/Arial.ttf'))
    font = next(str(path) for path in fonts if path.is_file())
    with fitz.open() as doc:
        page = doc.new_page()
        page.insert_textbox(fitz.Rect(40, 40, 550, 800), text, fontsize=10, fontname='Unicode', fontfile=font)
        return doc.tobytes()


def calendar_pdf(year):
    rows = [f'График учебных недель {year}—{year + 1} уч. год']
    first = dt.date(year, 9, 1)
    for week in range(1, 23):
        start = first + dt.timedelta(weeks=week - 1)
        end = start + dt.timedelta(days=4)
        rows.append(f'{week} {start:%d.%m.%Y} — {end:%d.%m.%Y}')
    return pdf('\n'.join(rows))


def kug_pdf(year):
    return pdf(f'''Календарный учебный график на {year}—{year + 1} учебный год
СПЕЦИАЛЬНОСТЬ 31.05.01 Лечебное дело
6 курс
01.09.{year} — 20.12.{year} Теоретическое обучение
21.12.{year} — 14.01.{year + 1} Промежуточная аттестация''')


html = '''<div id="stud_rasp">
  <a href="/files/archives/weeks.pdf">График учебных недель 2025–2026</a>
  <a href="/docs/download?id=12#top">График учебных недель</a>
  <a href="/docs/next?id=13">График учебных недель 2027–2028</a>
  <div class="spoiler-wrap"><div class="spoiler-head">6 курс</div><div class="spoiler-body">
    <a href="/files/renamed/7ab3">Лекции — осенний семестр</a>
    <a href="/docs/archive-lectures.pdf">Лекции — осенний семестр</a>
    <a href="/file/068">Практические занятия</a>
    <a href="/file/archived-kug.pdf">КУГ Лечебное дело 6 курс</a>
    <a href="/file/k-982">КУГ Лечебное дело</a>
    <a href="/file/spring">Лекции — весенний семестр</a>
    <a href="/file/debt.pdf">Ликвидация задолженности</a>
    <a href="https://example.invalid/file.pdf">Лекции — осенний семестр</a>
  </div></div>
  <div class="spoiler-wrap"><div class="spoiler-head">Факультативные дисциплины</div>
    <div class="spoiler-body"><a href="/file/renamed-elective.pdf">Основы анализа электрокардиограммы — 6 курс</a></div>
  </div>
  <section><h2>Педиатрия</h2><h3>2 курс</h3><h4>Семинарские занятия</h4>
    <a href="/new-area/file?id=999">Скачать файл</a></section>
</div>'''
links = list(discover_document_links(html, PAGE))
by_path = {link.url.removeprefix(HOST): link for link in links}
assert '/docs/download?id=12' in by_path
assert by_path['/files/renamed/7ab3'].course == 6
assert by_path['/file/068'].kind == 'practice'
assert '/file/debt.pdf' not in by_path and all(link.url.startswith(HOST) for link in links)
assert '/file/renamed-elective.pdf' not in by_path, 'A separate elective must not become a lecture for all sixth-year groups'
assert lecture_period('Лекции — первая неделя', '/renamed') == 'first-week'
assert lecture_period('Лекции — осенний семестр', '/old-1-nedelya.pdf') == 'semester'
assert [row['courseHint'] for row in specialist.specialist_candidates(links)] == [2]
fifth_course = (ROOT / 'tests/fixtures/5k_ld_b_2026_2027.pdf').read_bytes()
assert official.classify_pdf(official.source_preview_text(fifth_course, 'pdf'), HOST + '/file/988') == ('5', 'B', 'practice')

current = int(official.SUPPORTED_ACADEMIC_YEAR.split('/')[0])
data = {
    '/files/archives/weeks.pdf': calendar_pdf(current - 1),
    '/docs/download?id=12': calendar_pdf(current),
    '/docs/next?id=13': calendar_pdf(current + 1),
    '/file/archived-kug.pdf': kug_pdf(current - 1),
    '/file/k-982': kug_pdf(current),
    '/files/renamed/7ab3': pdf(f'Расписание лекций, 6 курс, Лечебное дело, {current}/{current+1}'),
    '/docs/archive-lectures.pdf': pdf(f'Расписание лекций, 6 курс, Лечебное дело, {current-1}/{current}'),
    '/file/068': (ROOT / 'tests/fixtures/6k_ld_live_2026_2027.pdf').read_bytes(),
    '/file/spring': pdf(f'Расписание лекций, весенний семестр, 6 курс, {current}/{current+1}'),
}


def fetch_bytes(_session, url):
    return data[url.removeprefix(HOST)]


with patch.object(sync, 'fetch_pdf', fetch_bytes):
    calendars = sync.discover_calendars(None, links)
    assert set(calendars) == {f'{year}/{year+1}' for year in range(current - 1, current + 2)}
    assert calendars[official.SUPPORTED_ACADEMIC_YEAR][0] == HOST + '/docs/download?id=12'
    link, _, periods, _ = sync.resolve_kug(None, links, '31.05.01', 6)
    assert link.url == HOST + '/file/k-982' and {row['kind'] for row in periods} == {'study', 'assessment'}
    with tempfile.TemporaryDirectory() as work:
        tmp = Path(work)
        snapshot = tmp / 'weeks.json'
        snapshot.write_text('last good', encoding='utf-8')
        only_next_year = [by_path['/docs/next?id=13']]
        with patch.object(sync, 'ROOT', tmp), patch.object(sync, 'WEEK_OUT', snapshot), patch.object(sync, 'read_document_links', return_value=only_next_year):
            try:
                sync.main()
                raise AssertionError('Next-year calendar must not replace the current calendar')
            except RuntimeError as error:
                assert 'ACADEMIC_WEEK_CALENDAR_NOT_FOUND' in str(error)
        report = json.loads((tmp / 'reports/official-source-discovery.json').read_text(encoding='utf-8'))
        assert f'{current+1}/{current+2}' in report['verifiedCalendars']
        assert snapshot.read_text(encoding='utf-8') == 'last good'

ld_links = [by_path[path] for path in ('/files/renamed/7ab3', '/docs/archive-lectures.pdf', '/file/068', '/file/spring')]
with patch.object(official, 'mandatory_schedule_roles', return_value={('6', '', 'lecture-semester'), ('6', '', 'practice')}), \
     patch.object(official, 'fetch_source', side_effect=lambda session, url: (fetch_bytes(session, url), 'pdf', 'application/pdf')):
    manifest = official.source_manifest(None, ld_links)
    assert {row[3] for row in manifest} == {HOST + '/files/renamed/7ab3', HOST + '/file/068'}
    parsed = official.parse_source(next(row for row in manifest if row[2] == 'practice'), None)
    assert len(parsed[5]) == 372, 'A real cycle PDF must still parse under an arbitrary filename'
    try:
        official.source_manifest(None, ld_links[1:])
        raise AssertionError('The archive and spring sheets must not fill a missing autumn lecture source')
    except RuntimeError as error:
        assert 'SOURCE MANIFEST INCOMPLETE' in str(error)

print('OFFICIAL SOURCE ROLLOVER: PASS — relocated files, contextual links, archive and semester isolation, published snapshot preserved')
