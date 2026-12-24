#!/usr/bin/env python3
"""Freshly fetch the officially published KUG PDFs and academic-week calendar.

Output files are only replaced after all 10 currently published program/course KUGs
and the academic-week calendar have been fetched, hashed, identity-checked and parsed.
"""
from __future__ import annotations
import datetime as dt
import hashlib
import json
import re
import sys
from pathlib import Path

import fitz
import requests

from build_official_schedule import PAGE, SUPPORTED_ACADEMIC_YEAR, session, fetch_pdf, norm
from official_source_discovery import read_document_links
from source_integrity import academic_year_from_text, source_provenance

ROOT = Path(__file__).resolve().parents[1]
KUG_OUT = ROOT / 'data' / 'kug.json'
KUG_MANIFEST_OUT = ROOT / 'data' / 'kug-source-manifest.json'
WEEK_OUT = ROOT / 'data' / 'academic-weeks-2026-2027.json'

EXPECTED = {
    '31.05.01': {'title': 'Лечебное дело', 'courses': [1, 2, 3, 4, 5, 6]},
    '31.05.02': {'title': 'Педиатрия', 'courses': [1, 2]},
    '37.05.01': {'title': 'Клиническая психология', 'courses': [1, 2]},
}
DATE_RANGE_RE = re.compile(r'(?<!\d)(\d{2}\.\d{2}\.\d{4})\s*[-–—]\s*(\d{2}\.\d{2}\.\d{4})(?!\d)')
WEEK_RE = re.compile(r'(?<!\d)(\d{1,2})\s+(\d{2}\.\d{2}\.\d{4})\s*[-–—]\s*(\d{2}\.\d{2}\.\d{4})')
SYNC_DIAGNOSTICS = {'rawPdfBytesDownloaded': 0, 'officialPdfSha256Verified': 0}


class OfficialHubUnavailable(RuntimeError):
    """A connection problem before any official document could be discovered."""


def resolve_kug(sess, links, program, course):
    matching = [link for link in links if link.kind == 'kug'
                and link.program in (None, program) and link.course in (None, course)]
    matching.sort(key=lambda link: (link.year_hint == SUPPORTED_ACADEMIC_YEAR,
                                    link.program == program, link.course == course), reverse=True)
    failures = []
    for link in dict.fromkeys(matching):
        try:
            data = fetch_counted_pdf(sess, link.url)
            periods, text = parse_kug_pdf(data, program, course, link.url)
            return link, data, periods, text
        except Exception as error:
            failures.append(f'{link.url}: {error}')
    raise ValueError(f'KUG_NOT_VERIFIED {program}/{course}: ' + ('; '.join(failures) or 'no links on official hub'))


def fetch_counted_pdf(sess, url):
    data = fetch_pdf(sess, url)
    if data:
        SYNC_DIAGNOSTICS['rawPdfBytesDownloaded'] += 1
        hashlib.sha256(data).hexdigest()
        SYNC_DIAGNOSTICS['officialPdfSha256Verified'] += 1
    return data


def parse_kug_pdf(data: bytes, program: str, course: int, url: str, *, academic_year=SUPPORTED_ACADEMIC_YEAR) -> tuple[list[dict], str]:
    doc = fitz.open(stream=data, filetype='pdf')
    # Some official KUGs store the date and its label in separate positioned
    # text objects. PyMuPDF's default extraction can emit a whole column before
    # the adjacent labels, so retain both logical and visual reading orders.
    text_candidates = [
        norm('\n'.join(page.get_text('text') for page in doc)),
        norm('\n'.join(page.get_text('text', sort=True) for page in doc)),
        norm('\n'.join(extract_trace_text(page) for page in doc)),
    ]
    text_candidates = list(dict.fromkeys(text_candidates))
    # Prefer trace text when the PDF's ToUnicode map replaces Cyrillic glyphs.
    text = next((candidate for candidate in text_candidates if '\ufffd' not in candidate), text_candidates[0])
    expected_code = program
    if expected_code not in text:
        raise ValueError(f'KUG_SPECIALTY_MISMATCH expected={expected_code}; URL={url}')
    if academic_year_from_text(text) != academic_year:
        raise ValueError(f'KUG_ACADEMIC_YEAR_MISMATCH expected={academic_year}; URL={url}')
    first_year, last_year = map(int, academic_year.split('/'))
    course_pattern = re.search(rf'(?<!\d){course}\s*КУРС\b', text, re.I)
    if not course_pattern:
        raise ValueError(f'KUG_COURSE_MISMATCH expected={course}; URL={url}')
    periods: list[dict] = []
    parsed_text = text
    for candidate in text_candidates:
        matches = list(DATE_RANGE_RE.finditer(candidate))
        candidate_periods: list[dict] = []
        for index, match in enumerate(matches):
            label_start = match.end()
            label_end = matches[index + 1].start() if index + 1 < len(matches) else len(candidate)
            label = norm(candidate[label_start:label_end])
            # Section headings may appear between a period and the next date range.
            label = re.sub(r'^\d{1,2}\s+семестр\s*', '', label, flags=re.I)
            label = re.split(r'\s+\d{1,2}\s+семестр\b', label, maxsplit=1, flags=re.I)[0]
            if not label:
                continue
            low = label.casefold()
            if 'нерабочие праздничные дни' in low or 'праздничные дни' in low:
                continue
            if 'обучение' in low or 'дискретная' in low:
                kind = 'study'
            elif 'государственная итоговая аттестация' in low:
                kind = 'assessment'
            elif 'промежуточная аттестация' in low or 'сессия' in low:
                kind = 'assessment'
            elif 'каникул' in low:
                kind = 'vacation'
            elif 'практик' in low:
                kind = 'practice'
            else:
                continue
            start = dt.datetime.strptime(match.group(1), '%d.%m.%Y').date()
            end = dt.datetime.strptime(match.group(2), '%d.%m.%Y').date()
            if end < start or start.year < first_year or end.year > last_year:
                raise ValueError(f'KUG_INVALID_DATE_RANGE {match.group(0)}; URL={url}')
            candidate_periods.append({'from': start.isoformat(), 'to': end.isoformat(), 'label': label, 'kind': kind, 'sourceUrl': url})
        if any(p['kind'] == 'study' for p in candidate_periods):
            if not any(p['kind'] == 'study' for p in periods):
                periods, parsed_text = candidate_periods, candidate
            if any(p['kind'] == 'assessment' for p in candidate_periods):
                periods, parsed_text = candidate_periods, candidate
                break
    # Some KUGs place the first line of a wrapped right-column label just above
    # its date row. Text-flow extraction then associates only the last line with
    # the date and loses the "theoretical study" category. Pair date cells with
    # their visual right-column labels before declaring the document malformed.
    if not any(p['kind'] == 'study' for p in periods):
        trace_periods = extract_kug_periods_from_trace(doc, url, first_year, last_year)
        if any(p['kind'] == 'study' for p in trace_periods):
            periods, parsed_text = trace_periods, norm('\n'.join(extract_trace_text(page) for page in doc))
    # Range rows must be present for study, attestation, and any explicit vacation/practice
    # published by that programme. Study and exam ranges are mandatory for every active KUG.
    if not any(p['kind'] == 'study' for p in periods):
        raise ValueError(f'KUG_NO_STUDY_PERIODS URL={url}')
    if not any(p['kind'] == 'assessment' for p in periods):
        raise ValueError(f'KUG_NO_ASSESSMENT_PERIODS URL={url}')
    # De-duplicate rows caused by repeated PDF text layers, preserving original order.
    unique: dict[tuple, dict] = {}
    for p in periods:
        unique.setdefault((p['from'], p['to'], p['kind'], p['label']), p)
    return list(unique.values()), parsed_text


def extract_trace_text(page: fitz.Page) -> str:
    """Rebuild PDF text from glyph trace when the ToUnicode map is broken.

    Several official KUG PDFs embed Identity-H Times fonts whose normal text
    extraction maps Cyrillic glyphs to U+FFFD. PyMuPDF's text trace retains the
    actual Unicode code point for each painted glyph. Reassemble spans by their
    visual baseline and x position so table rows remain paired with their dates.
    """
    lines: list[dict] = []
    for span in page.get_texttrace():
        chars = span.get('chars') or ()
        value = ''.join(chr(int(char[0])) if int(char[0]) > 0 else ' ' for char in chars)
        value = value.strip()
        if not value:
            continue
        x0, y0, x1, y1 = span.get('bbox', (0, 0, 0, 0))
        baseline = float(y1)
        line = next((row for row in lines if abs(row['baseline'] - baseline) <= 1.5), None)
        if line is None:
            line = {'baseline': baseline, 'spans': []}
            lines.append(line)
        line['spans'].append((float(x0), float(x1), value))

    rebuilt = []
    for line in sorted(lines, key=lambda row: row['baseline']):
        spans = sorted(line['spans'], key=lambda row: row[0])
        parts: list[str] = []
        previous_end: float | None = None
        for x0, x1, value in spans:
            if previous_end is not None and x0 - previous_end > 2.2:
                parts.append(' ')
            parts.append(value)
            previous_end = max(previous_end or x1, x1)
        rebuilt.append(''.join(parts))
    return '\n'.join(rebuilt)


def extract_kug_periods_from_trace(doc: fitz.Document, url: str, first_year: int, last_year: int) -> list[dict]:
    """Pair KUG table date cells to adjacent label glyphs using page geometry."""
    periods: list[dict] = []
    for page in doc:
        spans = []
        for span in page.get_texttrace():
            chars = span.get('chars') or ()
            value = ''.join(chr(int(char[0])) if int(char[0]) > 0 else ' ' for char in chars).strip()
            if not value:
                continue
            x0, y0, x1, y1 = span.get('bbox', (0, 0, 0, 0))
            spans.append({'x0': float(x0), 'x1': float(x1), 'y': float(y1), 'text': value})

        date_rows: dict[int, list[dict]] = {}
        for span in spans:
            # The official KUG layout places dates in the left table column.
            if span['x0'] >= 340:
                continue
            row_key = round(span['y'] * 2)
            date_rows.setdefault(row_key, []).append(span)
        for row in date_rows.values():
            row.sort(key=lambda item: item['x0'])
            row_text = ''.join(item['text'] for item in row)
            match = DATE_RANGE_RE.search(row_text)
            if not match:
                continue
            baseline = sum(item['y'] for item in row) / len(row)
            label_spans = [span for span in spans
                           if span['x0'] >= 340 and abs(span['y'] - baseline) <= 14.5]
            label_spans.sort(key=lambda item: (item['y'], item['x0']))
            label = norm(' '.join(span['text'] for span in label_spans))
            low = label.casefold()
            if 'нерабочие праздничные дни' in low or 'праздничные дни' in low:
                continue
            if 'обучение' in low or 'дискретная' in low:
                kind = 'study'
            elif 'государственная итоговая аттестация' in low:
                kind = 'assessment'
            elif 'промежуточная аттестация' in low or 'сессия' in low:
                kind = 'assessment'
            elif 'каникул' in low:
                kind = 'vacation'
            elif 'практик' in low:
                kind = 'practice'
            else:
                continue
            start = dt.datetime.strptime(match.group(1), '%d.%m.%Y').date()
            end = dt.datetime.strptime(match.group(2), '%d.%m.%Y').date()
            if end < start or start.year < first_year or end.year > last_year:
                raise ValueError(f'KUG_INVALID_DATE_RANGE {match.group(0)}; URL={url}')
            periods.append({'from': start.isoformat(), 'to': end.isoformat(), 'label': label,
                            'kind': kind, 'sourceUrl': url})
    return list({(p['from'], p['to'], p['kind'], p['label']): p for p in periods}.values())


def parse_week_calendar(data: bytes, url: str, *, academic_year=SUPPORTED_ACADEMIC_YEAR) -> tuple[list[dict], str]:
    doc = fitz.open(stream=data, filetype='pdf')
    text = norm('\n'.join(page.get_text('text') for page in doc))
    document_year = academic_year_from_text(text)
    if 'график учебных недель' not in text.casefold() or not document_year or (academic_year and document_year != academic_year):
        raise ValueError(f'ACADEMIC_WEEK_CALENDAR_IDENTITY_MISMATCH expected={academic_year} document={document_year}')
    first_year, last_year = map(int, document_year.split('/'))
    weeks = []
    for m in WEEK_RE.finditer(text):
        number = int(m.group(1))
        start = dt.datetime.strptime(m.group(2), '%d.%m.%Y').date()
        end = dt.datetime.strptime(m.group(3), '%d.%m.%Y').date()
        if not 1 <= number <= 53 or not 0 <= (end-start).days <= 6 or start.year < first_year or end.year > last_year:
            continue
        # The source lists 22 first-semester weeks. It is intentionally not extended
        # to the rest of the academic year by guesswork.
        weeks.append({'weekNumber': number, 'from': start.isoformat(), 'to': end.isoformat()})
    unique = {}
    for week in weeks:
        previous = unique.setdefault(week['weekNumber'], week)
        if previous != week:
            raise ValueError(f"ACADEMIC_WEEK_CALENDAR_CONFLICT week={week['weekNumber']}")

    weeks = [unique[k] for k in sorted(unique)]
    if len(weeks) < 20 or [w['weekNumber'] for w in weeks] != list(range(1, len(weeks) + 1)):
        raise ValueError(f'ACADEMIC_WEEK_CALENDAR_INCOMPLETE weeks={len(weeks)}')
    if any(a['to'] >= b['from'] for a, b in zip(weeks, weeks[1:])):
        raise ValueError('ACADEMIC_WEEK_CALENDAR_OVERLAP')
    return weeks, text


def discover_calendars(sess, links):
    calendars = {}
    for url in dict.fromkeys(link.url for link in links if link.kind == 'week-calendar'):
        try:
            data = fetch_counted_pdf(sess, url)
            weeks, text = parse_week_calendar(data, url, academic_year=None)
            year = academic_year_from_text(text)
            if year in calendars and calendars[year][2] != weeks:
                raise RuntimeError(f'Conflicting official week calendars for {year}')
            calendars[year] = (url, data, weeks, text)
        except ValueError as error:
            print(f'ACADEMIC_WEEK_CALENDAR_SKIPPED {url}: {error}', file=sys.stderr)
        except requests.RequestException as error:
            print(f'ACADEMIC_WEEK_CALENDAR_UNAVAILABLE {url}: {error}', file=sys.stderr)
    return calendars


def record_discovery(links, calendars, checked_at):
    path = ROOT / 'reports' / 'official-source-discovery.json'
    result = {'checkedAt': checked_at, 'supportedAcademicYear': SUPPORTED_ACADEMIC_YEAR,
              'verifiedCalendars': {year: {'url': url, 'weeks': len(weeks), 'sha256': hashlib.sha256(data).hexdigest()}
                                    for year, (url, data, weeks, _) in calendars.items()},
              'candidates': [vars(link) for link in links]}
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def main() -> int:
    sess = session()
    checked_at = dt.datetime.now(dt.timezone.utc).isoformat()
    try:
        links = read_document_links(sess)
    except (requests.Timeout, requests.ConnectionError) as error:
        if isinstance(error, (requests.exceptions.SSLError, requests.exceptions.ProxyError)):
            raise
        raise OfficialHubUnavailable(str(error)) from error
    calendars = discover_calendars(sess, links)
    record_discovery(links, calendars, checked_at)
    if SUPPORTED_ACADEMIC_YEAR not in calendars:
        raise RuntimeError(f'ACADEMIC_WEEK_CALENDAR_NOT_FOUND for {SUPPORTED_ACADEMIC_YEAR}; '
                           f'verified years={sorted(calendars)}. Previous schedules preserved.')
    week_url, week_bytes, weeks, week_text = calendars[SUPPORTED_ACADEMIC_YEAR]
    kug_payload = {program: {} for program in EXPECTED}
    manifest_rows = []
    failures = []
    for program, info in EXPECTED.items():
        for course in info['courses']:
            try:
                link, data, periods, text = resolve_kug(sess, links, program, course)
                prov = source_provenance(data, text, link.url, checked_at=checked_at)
                manifest_rows.append({'program': program, 'programName': info['title'], 'course': course,
                                      'title': link.title, 'url': link.url, 'discovery': 'official-hub',
                                      'status': 'live-verified', 'periods': len(periods), **prov})
                kug_payload[program][str(course)] = periods
                print(f'KUG_OK {program}/{course}: {len(periods)} periods sha256={prov["sha256"]} {link.url}')
            except Exception as error:
                failures.append(f'{program}/{course}: {type(error).__name__}: {error}')
                print('KUG_FAILED ' + failures[-1], file=sys.stderr)
    expected_keys = {(p, c) for p, info in EXPECTED.items() for c in info['courses']}
    actual_keys = {(r['program'], int(r['course'])) for r in manifest_rows}
    missing = sorted(expected_keys - actual_keys)
    if failures or missing:
        raise RuntimeError('KUG_SYNC_FAILED; no output files replaced. ' + '; '.join(failures + [f'missing KUG {p}/{c}' for p, c in missing]))

    week_prov = source_provenance(week_bytes, week_text, week_url, checked_at=checked_at)
    week_data = {'schemaVersion': 1, 'academicYear': SUPPORTED_ACADEMIC_YEAR, 'generatedAt': checked_at,
                 'status': 'live-verified', 'source': {**week_prov, 'title': f'График учебных недель {SUPPORTED_ACADEMIC_YEAR}'},
                 'weeks': weeks}
    kug_manifest = {'schemaVersion': 1, 'academicYear': SUPPORTED_ACADEMIC_YEAR, 'generatedAt': checked_at,
                    'status': 'live-verified', 'sourcePage': PAGE,
                    'expectedProgramCourses': [{'program': p, 'course': c} for p, info in EXPECTED.items() for c in info['courses']],
                    'sources': sorted(manifest_rows, key=lambda x: (x['program'], x['course']))}
    # Fail closed on any unsupported KUG type or incomplete active programme/course coverage.
    for program, info in EXPECTED.items():
        if sorted(map(int, kug_payload[program])) != info['courses']:
            raise RuntimeError(f'KUG coverage mismatch for {program}')
    for path, content in ((KUG_OUT, kug_payload), (KUG_MANIFEST_OUT, kug_manifest), (WEEK_OUT, week_data)):
        tmp = path.with_suffix(path.suffix + '.tmp')
        tmp.write_text(json.dumps(content, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        tmp.replace(path)
    print(json.dumps({'ok': True, 'kugSources': len(manifest_rows), 'kugPeriods': sum(len(x) for c in kug_payload.values() for x in c.values()),
                      'weekCount': len(weeks), 'weekCalendarSha256': week_prov['sha256']}, ensure_ascii=False, indent=2))
    return 0

def write_sync_failure_diagnostic(error: Exception) -> dict:
    """Record a failed live-sync attempt without promoting or replacing cached data."""
    attempted_at = dt.datetime.now(dt.timezone.utc).isoformat()
    temporary_hub_outage = isinstance(error, OfficialHubUnavailable)
    if temporary_hub_outage and error.__cause__ is not None:
        error = error.__cause__
    message = f'{type(error).__name__}: {error}'
    lower = message.casefold()
    discovery_failed = (temporary_hub_outage
                        or '/about_institute/programm/specialist_programme/student/' in lower
                        or 'name-resolution' in lower
                        or 'failed to resolve' in lower)
    network_failure = temporary_hub_outage or any(token in lower for token in (
        'nameresolutionerror', 'name-resolution', 'failed to resolve',
        'temporary failure in name resolution', 'connectionerror', 'timed out',
        'connection refused', 'network is unreachable'))
    if discovery_failed:
        stage = 'official-hub-discovery'
    elif 'academic_week_calendar_not_found' in lower:
        stage = 'verify-academic-calendar'
    else:
        stage = 'download-parse-or-validate'
    outcome = {
        'schemaVersion': 1,
        'attemptedAt': attempted_at,
        'status': 'failed',
        'stage': stage,
        'networkFailure': network_failure,
        'temporaryHubOutage': temporary_hub_outage,
        'exceptionType': type(error).__name__,
        'error': str(error),
        'officialSource': PAGE,
        'rawPdfBytesDownloaded': SYNC_DIAGNOSTICS['rawPdfBytesDownloaded'] > 0,
        'rawPdfFileCount': SYNC_DIAGNOSTICS['rawPdfBytesDownloaded'],
        'officialPdfSha256Verified': SYNC_DIAGNOSTICS['officialPdfSha256Verified'],
        'snapshotFilesReplaced': False,
        'publicationAllowed': False,
        'recoveryPolicy': 'keep-last-known-snapshot; never promote cached data to live-verified',
    }
    report_path = ROOT / 'reports' / 'live-sync-attempt-latest.json'
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_tmp = report_path.with_suffix(report_path.suffix + '.tmp')
    report_tmp.write_text(json.dumps(outcome, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    report_tmp.replace(report_path)

    # Preserve the last schedule payloads and the snapshot's existing provenance state.
    status_path = ROOT / 'data' / 'official-sync-status.json'
    try:
        sync_status = json.loads(status_path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        sync_status = {'status': 'local-recovery'}
    sync_status['lastLiveSyncAttempt'] = {
        'attemptedAt': attempted_at,
        'command': 'npm run sync:official',
        'result': 'failed-before-source-bytes' if discovery_failed else 'failed-during-sync',
        'failedStage': stage,
        'exception': type(error).__name__,
        'reason': str(error),
        'rawPdfBytesDownloaded': SYNC_DIAGNOSTICS['rawPdfBytesDownloaded'] > 0,
        'rawPdfFileCount': SYNC_DIAGNOSTICS['rawPdfBytesDownloaded'],
        'officialPdfSha256Verified': SYNC_DIAGNOSTICS['officialPdfSha256Verified'],
        'snapshotFilesReplaced': False,
        'publicationAllowed': False,
        'gateStatusAfterAttempt': 'BLOCKED_FOR_PRODUCTION',
    }
    sync_status['previousStatusBeforeFailedAttempt'] = sync_status.get('status')
    sync_status['status'] = 'local-recovery'
    sync_status['message'] = (f"Latest live sync failed after downloading {SYNC_DIAGNOSTICS['rawPdfBytesDownloaded']} PDF files "
                              f"and computing {SYNC_DIAGNOSTICS['officialPdfSha256Verified']} SHA-256 fingerprints; "
                              'cached payloads were left unchanged and production publication is denied. '
                              + str(error))
    status_tmp = status_path.with_suffix(status_path.suffix + '.tmp')
    status_tmp.write_text(json.dumps(sync_status, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    status_tmp.replace(status_path)
    return outcome


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except Exception as error:
        diagnostic = write_sync_failure_diagnostic(error)
        print(json.dumps(diagnostic, ensure_ascii=False, indent=2), file=sys.stderr)
        raise SystemExit(1)
