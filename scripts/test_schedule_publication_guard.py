"""Exercise real publication decisions and verify that failures leave all public files intact."""
from copy import deepcopy
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from run_official_sync import OUTPUTS, ROOT, STEPS, synchronize
from schedule_publication_guard import core_reviews, course_review, read_json


SOURCE = 'https://education.almazovcentre.ru/old.pdf'
NEW_SOURCE = 'https://education.almazovcentre.ru/replaced.pdf'


def sample_course():
    rows = []
    for i in range(1, 11):
        rows.append({'group': '501', 'stream': 'A', 'type': 'practice', 'date': f'2026-12-{i:02d}',
                     'start': '09:00', 'end': '10:30', 'subject': 'Педиатрия',
                     'location': 'КПК, ауд. 2154', 'sourceUrl': SOURCE})
    return {'events': rows, 'sources': [{'url': SOURCE, 'sha256': 'a' * 64}]}


def findings(candidate, original=None):
    review = course_review('class/31.05.01/5', original or sample_course(), candidate, {}, True, {'501'})
    return {item['code'] for item in review['findings']} if review else set()


assert core_reviews(ROOT, ROOT) == [], 'The current verified snapshots must remain usable'
original = sample_course()
candidate = deepcopy(original)
candidate['events'].reverse()
candidate['sources'][0]['url'] = NEW_SOURCE
for row in candidate['events']:
    row.update(sourceUrl=NEW_SOURCE, id='producer-metadata', parseConfidence=0.95)
assert findings(candidate) == set(), 'New URL, repeated parse and row order are immaterial'

candidate['events'][0]['location'] = 'ИМО, ауд. 112'
assert findings(candidate) == {'SAME_SOURCE_DIFFERENT_RESULT', 'CHANGED_ROWS'}
candidate['sources'][0]['sha256'] = 'b' * 64
assert findings(candidate) == set(), 'A single room correction from updated source may pass'

candidate = deepcopy(original)
candidate['sources'][0]['sha256'] = 'b' * 64
for event in candidate['events'][:5]:
    event['subject'] = 'Внутренние болезни'
assert 'GROUP_OR_KIND_CHANGED' in findings(candidate), 'The row count is identical after this corruption'
review = course_review('class/31.05.01/5', original, candidate, {}, True, {'501'})
assert review['decision'] == 'held'
confirmation = {(review['scope'], review['fingerprint']): 'Verified against the official table column.'}
assert course_review(review['scope'], original, candidate, confirmation, True, {'501'})['decision'] == 'reviewed'
candidate['events'][0]['location'] = 'Башня'
assert course_review(review['scope'], original, candidate, confirmation, True, {'501'})['decision'] == 'held'

candidate = deepcopy(original)
candidate['events'][0]['start'] = '28:00'
assert findings(candidate) == {'INVALID_EVENT'}
candidate = deepcopy(original)
candidate['events'][0]['weekday'] = 6  # 1 December 2026 is Tuesday.
assert findings(candidate) == {'INVALID_EVENT'}
candidate = deepcopy(original)
candidate['events'][0]['group'] = '502'
assert findings(candidate) == {'INVALID_EVENT'}
candidate = deepcopy(original)
candidate['events'][0]['subject'] = '\ufffd\ufffd'
assert findings(candidate) == {'INVALID_EVENT'}
candidate = deepcopy(original)
candidate['sources'][0]['sha256'] = 'b' * 64
candidate['events'].append({**candidate['events'][0], 'subject': 'Урология', 'start': '09:30', 'end': '10:45'})
assert 'NEW_TIME_CONFLICT' in findings(candidate)
assert 'NEW_TIME_CONFLICT' not in findings(candidate, candidate), 'Do not silently erase a previously reviewed collision'
candidate = deepcopy(original)
candidate['events'].append(deepcopy(candidate['events'][0]))
assert 'NEW_DUPLICATE_ROWS' in findings(candidate)
assert 'GROUP_OR_KIND_CHANGED' in findings({'events': []})


def write(root, rel, value):
    (root / rel).write_text(json.dumps(value, ensure_ascii=False), encoding='utf-8')


with TemporaryDirectory(prefix='publication-test-') as directory:
    root = Path(directory)
    for name in ('data', 'scripts'):
        (root / name).mkdir()
    (root / 'SCHEDULE_ENGINE_VERSION.txt').write_text('Engine: test', encoding='utf-8')
    for rel in OUTPUTS:
        write(root, rel, {})
    write(root, 'data/official-roster-contract.json', {'5': {'A': [501], 'B': []}})
    write(root, 'data/manual-specialist-schedules.json', {'programs': {}})
    ld = Path('data/official-schedules.json')
    weeks = Path('data/academic-weeks-2026-2027.json')
    kug = Path('data/kug.json')
    status = Path('data/official-sync-status.json')
    write(root, ld, {'courses': {'5': original}})
    baseline = {rel: (root / rel).read_bytes() for rel in OUTPUTS}
    report = root / 'reports' / 'schedule-publication-audit.json'
    github_output = root / 'github-output'

    def hub_unavailable(script, stage, _):
        assert script == STEPS[0], 'Do not run downstream jobs during an outage'
        write(stage, status, {'status': 'local-recovery'})
        write(stage, 'reports/live-sync-attempt-latest.json', {
            'stage': 'official-hub-discovery', 'temporaryHubOutage': True,
            'rawPdfBytesDownloaded': False, 'publicationAllowed': False,
        })
        raise subprocess.CalledProcessError(1, script)

    assert synchronize(root, hub_unavailable, scheduled=True, github_output=github_output) == 0
    assert read_json(report)['status'] == 'deferred'
    assert github_output.read_text().splitlines() == ['publication_allowed=false']
    assert all((root / rel).read_bytes() == data for rel, data in baseline.items())
    assert synchronize(root, hub_unavailable, github_output=github_output) == 1
    assert read_json(report)['status'] == 'held'
    assert github_output.read_text().splitlines()[-1] == 'publication_allowed=false'

    def partial_failure(script, stage, _):
        if script == STEPS[0]:
            write(stage, weeks, {'weeks': [{'weekNumber': 1, 'from': '2026-09-01', 'to': '2026-09-05'}]})
        if script == STEPS[1]:
            raise subprocess.CalledProcessError(1, script)

    assert synchronize(root, partial_failure, scheduled=True, github_output=github_output) == 1
    assert all((root / rel).read_bytes() == data for rel, data in baseline.items())
    assert read_json(report)['stage'] == STEPS[1]
    assert github_output.read_text().splitlines()[-1] == 'publication_allowed=false'

    def suspicious(script, stage, _):
        if script == STEPS[0]:
            write(stage, kug, {'31.05.01': {'5': [{'from': '2026-12-12', 'to': '2026-12-16',
                                                 'kind': 'assessment', 'label': 'Аттестация'}]}})
        if script == STEPS[1]:
            write(stage, ld, {'courses': {'5': {'events': []}}})

    assert synchronize(root, suspicious, scheduled=True, github_output=github_output) == 1
    assert all((root / rel).read_bytes() == data for rel, data in baseline.items())
    assert {item['scope'] for item in read_json(report)['checks']} == {'class/31.05.01/5', 'kug/31.05.01/5'}

    def safe_change(script, stage, _):
        if script == STEPS[1]:
            fresh = sample_course()
            fresh['sources'][0]['sha256'] = 'b' * 64
            fresh['events'][0]['location'] = 'ИМО, ауд. 112'
            write(stage, ld, {'courses': {'5': fresh}})
            write(stage, status, {'changed': True})

    assert synchronize(root, safe_change, scheduled=True, github_output=github_output) == 0
    assert read_json(report)['status'] == 'accepted'
    assert github_output.read_text().splitlines()[-1] == 'publication_allowed=true'
    assert read_json(root / status)['changed']
    assert read_json(root / ld)['courses']['5']['events'][0]['location'] == 'ИМО, ауд. 112'
    assert not list(root.glob('.official-sync-*'))

print('SCHEDULE PUBLICATION GUARD: PASS — isolation, cross-version review, conflicts and exact approval')
