"""Build candidates in isolation and promote them only after both release gates pass."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

from schedule_publication_guard import core_reviews


ROOT = Path(__file__).resolve().parents[1]
OUTPUTS = tuple(Path('data') / name for name in (
    'kug.json', 'kug-source-manifest.json', 'academic-weeks-2026-2027.json',
    'official-schedules.json', 'program-schedules.json', 'assessments.json', 'official-sync-status.json',
))
DIAGNOSTICS = ('live-sync-attempt-latest.json', 'official-source-discovery.json',
               'production-release-audit.json', 'assessment-publication-audit.json')
STEPS = (
    'scripts/sync_kug_and_calendar.py',
    'scripts/build_official_schedule.py',
    'scripts/build_specialist_program_schedules.py',
    'scripts/validate_production_release.py',
    'scripts/sync_assessments.py',
)


def run_step(script, stage, root):
    env = os.environ.copy()
    if env.get('OFFICIAL_SOURCE_ARCHIVE'):
        env['OFFICIAL_SOURCE_ARCHIVE'] = str((root / env['OFFICIAL_SOURCE_ARCHIVE']).resolve())
    subprocess.run([sys.executable, script], check=True, cwd=stage, env=env)


def promote(root, stage, baseline):
    for rel, old in baseline.items():
        path = root / rel
        if (path.read_bytes() if path.is_file() else None) != old:
            raise ValueError(f'Published snapshot changed during sync: {rel}')
        if not (stage / rel).is_file():
            raise ValueError(f'Candidate is missing {rel}')
    restored = stage / 'rollback'
    restored.mkdir()
    replaced = []
    try:
        for rel in OUTPUTS:
            old = baseline[rel]
            target = root / rel
            source = stage / rel
            if source.read_bytes() == old:
                continue
            if old is not None:
                (restored / rel.name).write_bytes(old)
            source.replace(target)
            replaced.append(rel)
    except OSError:
        for rel in reversed(replaced):
            if baseline[rel] is None:
                (root / rel).unlink()
            else:
                (restored / rel.name).replace(root / rel)
        raise


def is_temporary_hub_outage(stage):
    try:
        diagnostic = json.loads((stage / 'reports' / DIAGNOSTICS[0]).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return False
    return (isinstance(diagnostic, dict)
            and diagnostic.get('stage') == 'official-hub-discovery'
            and diagnostic.get('temporaryHubOutage') is True
            and diagnostic.get('rawPdfBytesDownloaded') is False
            and diagnostic.get('publicationAllowed') is False)


def synchronize(root=ROOT, execute=run_step, *, scheduled=False, github_output=None):
    reports = root / 'reports'
    reports.mkdir(exist_ok=True)
    report = {'checkedAt': datetime.now(timezone.utc).isoformat(), 'status': 'held', 'checks': []}
    with TemporaryDirectory(prefix='.official-sync-', dir=root) as directory:
        stage = Path(directory)
        phase = 'copy-baseline'
        try:
            baseline = {rel: (root / rel).read_bytes() if (root / rel).is_file() else None for rel in OUTPUTS}
            shutil.copytree(root / 'data', stage / 'data')
            for rel, original in baseline.items():
                if original is not None and (stage / rel).read_bytes() != original:
                    raise ValueError(f'Published snapshot changed while staging: {rel}')
            shutil.copytree(root / 'scripts', stage / 'scripts', ignore=shutil.ignore_patterns('__pycache__', '*.tmp'))
            shutil.copyfile(root / 'SCHEDULE_ENGINE_VERSION.txt', stage / 'SCHEDULE_ENGINE_VERSION.txt')
            (stage / 'reports').mkdir()
            for script in STEPS:
                phase = script
                execute(script, stage, root)
            phase = 'compare-last-approved-schedule'
            report['checks'] = core_reviews(root, stage)
            if any(check['decision'] != 'reviewed' for check in report['checks']):
                raise ValueError('Candidate has timetable changes that require review')
            phase = 'promote-verified-snapshots'
            promote(root, stage, baseline)
            report['status'] = 'accepted'
        except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as error:
            report['stage'] = phase
            report['error'] = str(error)
            if (scheduled and phase == STEPS[0] and isinstance(error, subprocess.CalledProcessError)
                    and is_temporary_hub_outage(stage)):
                report['status'] = 'deferred'
        finally:
            for name in DIAGNOSTICS:
                candidate_report = stage / 'reports' / name
                if candidate_report.is_file():
                    candidate_report.replace(reports / name)
            report_path = stage / 'schedule-publication-audit.json'
            report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
            report_path.replace(reports / report_path.name)
    accepted = report['status'] == 'accepted'
    if github_output:
        with Path(github_output).open('a', encoding='utf-8') as output:
            output.write(f'publication_allowed={str(accepted).lower()}\n')
    if report['status'] == 'deferred':
        print('::warning title=Official schedule sync deferred::Official student hub is temporarily unavailable. '
              'The last verified timetable stays online. The next scheduled run will retry.')
        return 0
    if not accepted:
        print(f'SCHEDULE_PUBLICATION_HELD [{report["stage"]}]: {report["error"]}', file=sys.stderr)
        return 1
    print('SCHEDULE_PUBLICATION_ACCEPTED: verified candidate promoted')
    return 0


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--scheduled', action='store_true',
                        help='Defer temporary official hub connection failures without publishing.')
    args = parser.parse_args()
    raise SystemExit(synchronize(scheduled=args.scheduled, github_output=os.environ.get('GITHUB_OUTPUT')))
