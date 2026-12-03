#!/usr/bin/env python3
"""Read public exam and credit dates without inferring them from KUG periods."""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re

import fitz
from build_official_schedule import DAY_ALIASES, SUPPORTED_ACADEMIC_YEAR, fetch_pdf, session
from official_source_discovery import course_hint, document_heading, read_document_links
from schedule_publication_guard import load_reviews, normalized, publication_rosters, review_result, semantic_rows, TEXT_NOISE
from source_integrity import academic_year_from_text

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'data' / 'assessments.json'
AUDIT = ROOT / 'reports' / 'assessment-publication-audit.json'
DATE = re.compile(r'\d{1,2}\.\d{1,2}\.\d{4}')
CLOCK = r'(?<!\d)([01]?\d|2[0-3])[:.]([0-5]\d)(?!\d)'
GROUP = re.compile(r'([1-6]\d{2})\s*(КП|П|KP|P)?', re.I)
PLACE = re.compile(r'^(?:Солнечное|КПК|ГКК|ЦДТИ|ДЛРК|Башня|Школа|ИМО|ЛРК|АСЦ|РНХИ|'
                   r'ул\.|просп\.|ауд\.|каб\.|корпус|зал|онлайн)\b|^(?:ул|пр-т|ауд|каб)\.', re.I)
INLINE_PLACE = re.compile(r'\s+(?=(?:Солнечное|КПК|ГКК|ЦДТИ|ДЛРК|Башня|Школа|ИМО|ЛРК|АСЦ|РНХИ)\s*,)', re.I)
PROGRAM_SUFFIX = {'31.05.01': '', '31.05.02': 'П', '37.05.01': 'КП'}
REQUEST_TIMEOUT = (8, 15)
QUOTE_STYLE = str.maketrans({'«': '"', '»': '"', '“': '"', '”': '"'})


def text(value):
    return ' '.join(str(value or '').split())


def clock(match):
    return f'{int(match[1]):02d}:{match[2]}'


def group_column(cell, program, course):
    groups = []
    for item in text(cell).removesuffix(',').split(','):
        match = GROUP.fullmatch(item.strip())
        if not match or int(match[1][0]) != course:
            raise ValueError(f'Unrecognized group column: {cell!r}')
        suffix = (match[2] or '').upper().replace('KP', 'КП').replace('P', 'П')
        if suffix != PROGRAM_SUFFIX[program]:
            raise ValueError(f'Group {item!r} does not match specialty {program}')
        groups.append(match[1] + suffix)
    return groups


def start_time(footer, location, afternoon):
    if afternoon:
        tail = footer.partition('//')[2]
        match = re.search(CLOCK, tail)
        return clock(match) if match else None
    first = footer.partition('//')[0]
    options = list(re.finditer(CLOCK, first))
    if len(options) == 1:
        return clock(options[0])
    for pattern, where in ((r'солнечное', r'^солнечное\b'),
                           (r'город', r'^(?:школа|башня|кпк|цдти|длрк|рнхи|имо|ул\.)')):
        if re.search(where, location, re.I):
            match = re.search(CLOCK + rf'\s*\({pattern}\)', first, re.I)
            if match:
                return clock(match)
    return None


def cell_items(cell, footer, legends, unknown_markers=None):
    for slot, part in enumerate(cell.split('//')):
        lines = [text(line) for line in part.splitlines() if text(line)]
        if not lines:
            continue
        boundary = next((index for index, line in enumerate(lines) if PLACE.search(line)), len(lines))
        subject = ' '.join(lines[:boundary])
        location = ' '.join(lines[boundary:])
        if not location:
            inline = INLINE_PLACE.split(subject, maxsplit=1)
            if len(inline) == 2:
                subject, location = inline
        if not subject or not re.search(r'[А-Яа-яЁёA-Za-z]{2}', subject) or len(subject) > 220:
            raise ValueError(f'Unrecognized assessment subject: {part!r}')
        marker = re.search(r'\*+$', subject)
        kind = legends.get(marker[0], 'assessment') if marker else 'assessment'
        if marker and marker[0] not in legends and unknown_markers is not None:
            unknown_markers.add(marker[0])
        if marker:
            subject = subject[:marker.start()].strip()
        if not subject or TEXT_NOISE.search(subject + location):
            raise ValueError(f'Unreadable assessment text: {part!r}')
        yield {'subject': subject, 'location': location, 'type': kind,
               'start': start_time(footer, location, slot > 0)}


def parse_pdf(data, link):
    with fitz.open(stream=data, filetype='pdf') as document:
        raw = '\n'.join(page.get_text() for page in document)
        year = academic_year_from_text(raw[:2000])
        heading = document_heading(raw)
        code = re.search(r'\b(31\.05\.01|31\.05\.02|37\.05\.01)\b', heading)
        course = course_hint(heading)
        if not code or not course or not re.search(r'промежуточн\w+ аттестаци', heading, re.I):
            raise ValueError('Assessment identity missing from heading')
        program = code[1]
        if year != SUPPORTED_ACADEMIC_YEAR or link.program not in (None, program) or link.course not in (None, course):
            raise ValueError(f'Assessment identity mismatch: {program}/{course}/{year}')
        if re.search(r'\bИУП\b|индивидуальн\w+ учебн\w+ план', heading, re.I):
            raise ValueError('Individual plan is not a group schedule')
        season = 'winter' if re.search(r'зимн', heading, re.I) else 'summer' if re.search(r'летн', heading, re.I) else None
        if not season:
            raise ValueError('Assessment season missing from heading')
        footer_match = re.search(r'начало\s+(?:зач[её]тов|экзаменов)[^\n]*', text(raw), re.I)
        footer = footer_match[0] if footer_match else ''
        legends = {}
        for marker, label in re.findall(r'(?<!\*)(\*{1,2})(?!\*)\s*[-–—]\s*(зач[её]т(?:\s+с\s+оценкой)?)', text(raw), re.I):
            legends[marker] = 'graded-credit' if 'оценкой' in label.casefold() else 'credit'
        unknown_markers = set()
        records = {}
        first_year, last_year = map(int, year.split('/'))
        first_month = (first_year, 9) if season == 'winter' else (last_year, 3)
        last_month = (last_year, 2 if season == 'winter' else 8)
        declared_groups = set()
        occupied_slots = {}
        for page in document:
            tables = [table.extract() for table in page.find_tables(strategy='lines').tables]
            tables = [rows for rows in tables if len(rows) >= 3 and
                      text(rows[0][0]).casefold() == 'дата' and
                      any('учебные группы' in text(cell).casefold() for cell in rows[0])]
            if len(tables) != 1:
                raise ValueError(f'Assessment group grid missing or ambiguous on page {page.number + 1}')
            rows = tables[0]
            columns = [group_column(cell, program, course) for cell in rows[1][2:]]
            all_groups = [group for column in columns for group in column]
            if not all_groups or len(set(all_groups)) != len(all_groups):
                raise ValueError('Overlapping group columns')
            declared_groups.update(all_groups)
            for row in rows[2:]:
                date_cell = text(row[0])
                if not DATE.fullmatch(date_cell) or len(row) != len(columns) + 2:
                    raise ValueError(f'Unrecognized assessment date row: {date_cell!r}')
                day = datetime.strptime(date_cell, '%d.%m.%Y').date()
                if not first_month <= (day.year, day.month) <= last_month:
                    raise ValueError(f'Assessment date outside stated semester: {day}')
                if DAY_ALIASES.get(text(row[1]).rstrip('.').casefold()) != day.weekday():
                    raise ValueError(f'Assessment date and stated weekday disagree: {date_cell} {row[1]!r}')
                for column, cell in zip(columns, row[2:]):
                    if cell is None:
                        raise ValueError('Merged assessment cell needs review')
                    for item in cell_items(cell, footer, legends, unknown_markers):
                        for group in column:
                            key = (group, day.isoformat(), item['subject'])
                            row_item = {**item, 'date': day.isoformat(), 'group': group, 'page': page.number + 1}
                            if key in records and records[key] != row_item:
                                raise ValueError(f'Conflicting assessment for {key}')
                            if item['start']:
                                slot = (group, row_item['date'], item['start'])
                                if slot in occupied_slots and occupied_slots[slot] != item['subject']:
                                    raise ValueError(f'Simultaneous assessment assignments for {slot}')
                                occupied_slots[slot] = item['subject']
                            records[key] = row_item
    if not records:
        raise ValueError('No dated assessments found')
    if declared_groups != {row['group'] for row in records.values()}:
        raise ValueError('At least one group column has no recognized assessments')
    return {'program': program, 'course': course, 'season': season,
            'title': link.title, 'url': link.url, 'sha256': hashlib.sha256(data).hexdigest(),
            **({'unclassifiedMarkers': sorted(unknown_markers)} if unknown_markers else {}),
            'events': sorted(records.values(), key=lambda row: (row['date'], row['start'] or '', row['group'], row['subject']))}


def assessment_rows(doc):
    return semantic_rows({
        **{field: row[field] for field in ('group', 'date', 'start', 'type')},
        **{field: normalized(row[field]).translate(QUOTE_STYLE) for field in ('subject', 'location')},
    } for row in doc.get('events', []))


def build_snapshot(links, fetch, previous=None, *, rosters=None, reviews=None, audit=None):
    identity = lambda doc: (doc['program'], doc['course'], doc['season'])
    old = {identity(doc): {**doc, 'cached': True} for doc in (previous or {}).get('documents', [])
           if (previous or {}).get('academicYear') == SUPPORTED_ACADEMIC_YEAR}
    parsed = defaultdict(dict)
    pending = []
    audit = audit if audit is not None else []
    reviews = reviews or {}
    for link in {link.url: link for link in links}.values():
        try:
            doc = parse_pdf(fetch(link.url), link)
            if rosters is not None:
                expected = rosters.get((doc['program'], doc['course']), set())
                actual = {row['group'] for row in doc['events']}
                if not expected or expected != actual:
                    raise ValueError(f'Assessment group coverage mismatch: missing {sorted(expected-actual)}, extra {sorted(actual-expected)}')
            parsed[identity(doc)][doc['sha256']] = doc
        except Exception as error:
            pending.append({'program': link.program, 'course': link.course, 'title': link.title, 'url': link.url})
            audit.append({'url': link.url, 'decision': 'invalid-or-unavailable', 'reason': str(error)})
            print(f'ASSESSMENT_SKIPPED {link.url}: {error}')
    for key, versions in parsed.items():
        if len(versions) == 1:
            doc = next(iter(versions.values()))
            before, after = assessment_rows(old.get(key, {})), assessment_rows(doc)
            if doc.get('unclassifiedMarkers'):
                audit.append({'url': doc['url'], 'decision': 'unclassified-assessment-type',
                              'markers': doc['unclassifiedMarkers']})
            if before != after:
                scope = 'session/' + '/'.join(map(str, key))
                finding = {'code': 'ASSESSMENT_ROWS_CHANGED' if before else 'NEW_ASSESSMENT_DOCUMENT',
                           'before': len(before), 'after': len(after),
                           'removed': [json.loads(row) for row in sorted(set(before) - set(after))],
                           'added': [json.loads(row) for row in sorted(set(after) - set(before))]}
                result = review_result(scope, before, after, [finding], reviews, sourceSha256=doc['sha256'])
                audit.append({**result, 'url': doc['url']})
                if result['decision'] == 'held':
                    pending.append({field: doc[field] for field in ('program', 'course', 'title', 'url')})
                    print(f'ASSESSMENT_REVIEW_REQUIRED {scope} {result["fingerprint"]}')
                    continue
            old[key] = doc
        else:
            print(f'ASSESSMENT_CONFLICT {key}: kept previous data')
            audit.append({'scope': 'session/' + '/'.join(map(str, key)), 'decision': 'conflicting-sources',
                          'sources': [{'url': doc['url'], 'sha256': doc['sha256']} for doc in versions.values()]})
            pending.extend({field: doc[field] for field in ('program','course','title','url')} for doc in versions.values())
    return {'schemaVersion': 1, 'academicYear': SUPPORTED_ACADEMIC_YEAR,
            'checkedAt': datetime.now(timezone.utc).isoformat(),
            'documents': sorted(old.values(), key=identity), 'pending': pending}


def write_snapshot(payload):
    tmp = OUT.with_suffix('.json.tmp')
    tmp.write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    tmp.replace(OUT)


def main():
    audit = []
    previous = None
    try:
        previous = json.loads(OUT.read_text(encoding='utf-8')) if OUT.exists() else None
        with session(retries=0) as sess:
            links = read_document_links(sess, assessments=True, timeout=REQUEST_TIMEOUT)
            payload = build_snapshot(links, lambda url: fetch_pdf(sess, url, timeout=REQUEST_TIMEOUT), previous,
                                     rosters=publication_rosters(ROOT), reviews=load_reviews(ROOT), audit=audit)
        write_snapshot(payload)
        retained = sum(doc.get('cached', False) for doc in payload['documents'])
        print(f'ASSESSMENTS: {len(payload["documents"])-retained} refreshed, {retained} retained, {len(payload["pending"])} pending')
    except Exception as error:
        # Optional data. A missing attestation source cannot replace lecture or practice data.
        print(f'ASSESSMENTS_REFRESH_FAILED: kept previous snapshot: {error}')
        audit.append({'decision': 'refresh-failed', 'reason': str(error)})
        if isinstance(previous, dict) and previous.get('academicYear') == SUPPORTED_ACADEMIC_YEAR:
            retained = {**previous, 'documents': [{**doc, 'cached': True} for doc in previous.get('documents', [])]}
            if retained != previous:
                try:
                    write_snapshot(retained)
                except OSError as write_error:
                    audit.append({'decision': 'retain-marker-failed', 'reason': str(write_error)})
    AUDIT.parent.mkdir(exist_ok=True)
    AUDIT.write_text(json.dumps(audit, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
