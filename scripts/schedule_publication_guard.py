"""Compare student-visible candidate data with the last approved snapshot."""
from collections import Counter, defaultdict
from datetime import date, time
import hashlib
import json
from pathlib import Path
import re
import unicodedata


REVIEW_FILE = 'data/schedule-publication-reviews.json'
HASH = re.compile(r'[0-9a-f]{64}')
TEXT_NOISE = re.compile(r'[\ufffd\x00-\x08\x0b\x0c\x0e-\x1f]')


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def publication_rosters(root):
    ld = read_json(root / 'data' / 'official-roster-contract.json')
    specialists = read_json(root / 'data' / 'manual-specialist-schedules.json')
    groups = {('31.05.01', int(course)): {str(group) for stream in streams.values() for group in stream}
              for course, streams in ld.items()}
    for program, payload in specialists['programs'].items():
        for course, row in payload['courses'].items():
            if row.get('groups'):
                groups[program, int(course)] = set(row['groups'])
    return groups


def normalized(value):
    return ' '.join(unicodedata.normalize('NFC', str(value or '')).split())


def fingerprint(value):
    serialized = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    return hashlib.sha256(serialized.encode('utf-8')).hexdigest()


def load_reviews(root):
    path = root / REVIEW_FILE
    if not path.exists():
        return {}
    reviews = {}
    for row in read_json(path):
        scope, digest, note = (row.get(k) for k in ('scope', 'fingerprint', 'evidence'))
        if (not isinstance(scope, str) or not isinstance(digest, str) or not HASH.fullmatch(digest)
                or not isinstance(note, str) or not note.strip() or (scope, digest) in reviews):
            raise ValueError(f'Invalid or duplicate reviewed schedule entry: {scope!r}')
        reviews[scope, digest] = note.strip()
    return reviews


def review_result(scope, before, after, findings, reviews, **identity):
    digest = fingerprint({'scope': scope, 'previous': before, 'candidate': after, **identity})
    evidence = reviews.get((scope, digest))
    return {'scope': scope, 'fingerprint': digest, 'decision': 'reviewed' if evidence else 'held',
            'findings': findings, **identity, **({'evidence': evidence} if evidence else {})}


def clock_ok(value):
    if not isinstance(value, str) or not re.fullmatch(r'\d{2}:\d{2}', value):
        return False
    try:
        time.fromisoformat(value)
        return True
    except ValueError:
        return False


def event_key(event):
    return {
        **{field: normalized(event.get(field)) for field in
           ('group', 'stream', 'type', 'date', 'weekStart', 'weekRangeStart', 'weekRangeEnd', 'start', 'end',
            'subject', 'location', 'teacher')},
        'week': event.get('calendarWeekNumber') or event.get('weekNumber'),
        'weekday': event.get('weekday'),
        'parts': [[part.get('start'), part.get('end')] for part in event.get('lessonParts', [])],
        'half': event.get('half') or event.get('doublePart') or '',
        'weekly': event.get('scheduleMode') == 'weekly-block',
        'merged': bool(event.get('mergedConsecutive') or event.get('orgMerged')),
    }


def semantic_rows(rows):
    return sorted(json.dumps(row, ensure_ascii=False, sort_keys=True) for row in rows)


def source_rows(course):
    hashes = {row.get('url'): row['sha256'] for row in course.get('sources', [])
              if HASH.fullmatch(str(row.get('sha256', '')))}
    rows = defaultdict(list)
    for event in course.get('events', []):
        digest = hashes.get(event.get('sourceUrl'))
        if digest:
            rows[digest].append(event_key(event))
    return {digest: semantic_rows(rows.get(digest, [])) for digest in set(hashes.values())}


def rows_by_group(rows):
    buckets = defaultdict(list)
    for row in rows:
        buckets[row['stream'], row['group'], row['type']].append(row)
    return buckets


def conflicts(rows):
    """Record simultaneous assignments within a shared stream or a specific group."""
    by_day = defaultdict(list)
    for row in rows:
        if row['date'] and row['start'] and row['end']:
            by_day[row['stream'], row['group'], row['date']].append(row)
    result = set()
    for (stream, group, day), events in by_day.items():
        ordered = sorted(events, key=lambda row: (row['start'], row['end'], row['subject'], row['location']))
        for index, left in enumerate(ordered):
            for right in ordered[index + 1:]:
                if right['start'] >= left['end']:
                    break
                if (left['subject'], left['location']) == (right['subject'], right['location']):
                    continue
                result.add((stream, group, day, *(left[k] for k in ('start', 'end', 'subject', 'location')),
                            *(right[k] for k in ('start', 'end', 'subject', 'location'))))
    return result


def row_errors(rows, expected_groups):
    errors = []
    for row in rows:
        try:
            day = date.fromisoformat(row['date']) if row['date'] else None
            allowed_group = (row['group'] == 'ALL' and row['type'] == 'lecture'
                             or row['group'] in expected_groups)
            if (not clock_ok(row['start']) or not clock_ok(row['end']) or row['start'] >= row['end']
                    or not allowed_group or not row['type'] or not row['subject']
                    or TEXT_NOISE.search(row['subject'] + row['location'])
                    or (day is None and not row['weekly'])
                    or (day is not None and row['weekday'] is not None and day.weekday() != row['weekday'])):
                raise ValueError
        except (ValueError, TypeError):
            errors.append({key: row[key] for key in ('group', 'date', 'week', 'start', 'end', 'subject')})
    return errors


def course_review(scope, previous, candidate, reviews, same_calendar, expected_groups):
    before = [event_key(row) for row in previous.get('events', [])]
    after = [event_key(row) for row in candidate.get('events', [])]
    before_keys, after_keys = semantic_rows(before), semantic_rows(after)
    errors = row_errors(after, expected_groups)
    if errors:
        return {'scope': scope, 'decision': 'invalid', 'findings': [
            {'code': 'INVALID_EVENT', 'count': len(errors), 'examples': errors[:8]}]}
    if before_keys == after_keys:
        return None
    findings = []
    old_counts, new_counts = Counter(before_keys), Counter(after_keys)
    excess = {key: count for key, count in new_counts.items() if count > 1 and count > old_counts[key]}
    if excess:
        findings.append({'code': 'NEW_DUPLICATE_ROWS', 'count': len(excess),
                         'examples': [json.loads(key) for key in sorted(excess)[:8]]})
    old_buckets, new_buckets = rows_by_group(before), rows_by_group(after)
    for bucket, old in sorted(old_buckets.items()):
        new = new_buckets[bucket]
        removed = sum((Counter(semantic_rows(old)) - Counter(semantic_rows(new))).values())
        loss = len(old) - len(new)
        if (not new or loss >= max(3, len(old) * .20)
                or removed >= max(5, len(old) * .35)
                or -loss >= max(5, len(old) * .40)):
            findings.append({'code': 'GROUP_OR_KIND_CHANGED', 'streamGroupKind': bucket,
                             'before': len(old), 'after': len(new), 'removedOrChanged': removed})
    if before and same_calendar:
        old_sources, new_sources = source_rows(previous), source_rows(candidate)
        for digest in sorted(old_sources.keys() & new_sources.keys()):
            if old_sources[digest] != new_sources[digest]:
                findings.append({'code': 'SAME_SOURCE_DIFFERENT_RESULT', 'sourceSha256': digest})
    overlaps = sorted(conflicts(after) - conflicts(before))
    if overlaps:
        findings.append({'code': 'NEW_TIME_CONFLICT', 'count': len(overlaps), 'examples': overlaps[:8]})
    if not findings:
        return None
    removed = list((old_counts - new_counts).elements())
    added = list((new_counts - old_counts).elements())
    findings.append({'code': 'CHANGED_ROWS', 'removed': len(removed), 'added': len(added),
                     'oldExamples': [json.loads(row) for row in removed[:5]],
                     'newExamples': [json.loads(row) for row in added[:5]]})
    return review_result(scope, before_keys, after_keys, findings, reviews)


def core_reviews(baseline, candidate):
    reviews = load_reviews(baseline)
    rosters = publication_rosters(baseline)
    data = Path('data')
    week_path = data / 'academic-weeks-2026-2027.json'
    old_weeks, new_weeks = (read_json(root / week_path).get('weeks', []) for root in (baseline, candidate))
    # Provenance timestamps do not change the teaching calendar.
    fields = ('weekNumber', 'start', 'end', 'from', 'to', 'weekStart', 'weekEnd')
    old_dates, new_dates = ([{key: row[key] for key in fields if key in row} for row in weeks]
                            for weeks in (old_weeks, new_weeks))
    results = []
    if old_dates != new_dates:
        results.append(review_result('academic-weeks', old_dates, new_dates,
                                     [{'code': 'ACADEMIC_WEEK_DATES_CHANGED',
                                       'oldWeeks': old_dates, 'newWeeks': new_dates}], reviews))
    old_kug, new_kug = (read_json(root / data / 'kug.json') for root in (baseline, candidate))
    for program in sorted(old_kug.keys() | new_kug.keys()):
        left, right = old_kug.get(program, {}), new_kug.get(program, {})
        def period_keys(rows):
            return semantic_rows({field: row.get(field) for field in ('from', 'to', 'kind', 'label', 'semester')}
                                 for row in rows)
        for course in sorted(left.keys() | right.keys()):
            old_periods, new_periods = period_keys(left.get(course, [])), period_keys(right.get(course, []))
            if old_periods != new_periods:
                results.append(review_result(f'kug/{program}/{course}', old_periods, new_periods,
                                             [{'code': 'ACADEMIC_PERIODS_CHANGED',
                                               'removed': [json.loads(row) for row in sorted(set(old_periods) - set(new_periods))],
                                               'added': [json.loads(row) for row in sorted(set(new_periods) - set(old_periods))]}],
                                             reviews))
    ld = (read_json(root / data / 'official-schedules.json').get('courses', {}) for root in (baseline, candidate))
    specialists = [read_json(root / data / 'program-schedules.json').get('programs', {}) for root in (baseline, candidate)]
    comparisons = [('31.05.01', *ld)]
    for program in sorted(specialists[0].keys() | specialists[1].keys()):
        comparisons.append((program, *(snapshot.get(program, {}).get('courses', {}) for snapshot in specialists)))
    for program, before, after in comparisons:
        for course in sorted(before.keys() | after.keys()):
            issue = course_review(f'class/{program}/{course}', before.get(course, {}), after.get(course, {}),
                                  reviews, same_calendar=old_dates == new_dates,
                                  expected_groups=rosters.get((program, int(course)), set()))
            if issue:
                results.append(issue)
    return results
