"""Find official documents by section and label, independently of upload paths."""
from __future__ import annotations

import re
from dataclasses import dataclass
from urllib.parse import unquote, urljoin, urlsplit, urlunsplit

from bs4 import BeautifulSoup
from source_integrity import academic_year_from_text

PAGE = 'https://education.almazovcentre.ru/about_institute/programm/specialist_programme/student/'
OFFICIAL_HOST = urlsplit(PAGE).hostname
COURSE = re.compile(r'(?<!\d)([1-6])\s*[-_ ]?\s*(?:курс|k(?:urs)?)(?=$|[\W_])', re.I)
FILE = re.compile(r'\.(?:pdf|xlsx?|ods|csv|tsv|docx?|pptx?|rtf|txt|png|jpe?g|webp|html?)$', re.I)
EXCLUDED = re.compile(r'задолженн|ликвидац|zadolzhenn|likvidacziya|индивидуальн|зач\.кн|академический отпуск', re.I)
NOTICE = re.compile(r'расписание (?:изменени|перенос)|дополнительные \(обязательные\) занятия', re.I)
ELECTIVE = re.compile(r'^(?:расписание\s+)?факультативн\w+\s+дисциплин\w*\b', re.I)


def clean(value):
    return ' '.join(str(value or '').split())


def document_heading(text):
    # A subject in the body (for example pediatrics in a general medicine
    # schedule) is not the specialty or the type of the document.
    return re.split(r'\bдень\s+недели\b|\bнеделя\s+1\s+2\b|\bдаты\s+1\s+2\b',
                    clean(text)[:1400], maxsplit=1, flags=re.I)[0]


def program_hint(text):
    text = text.casefold()
    if re.search(r'37\.05\.01|клиническ\w*\s+психолог|klin\w*[-_ ]psih', text):
        return '37.05.01'
    if re.search(r'31\.05\.02|педиатр|pediatr', text):
        return '31.05.02'
    if re.search(r'31\.05\.01|лечебн\w*\s+дело|lechebnoe|(?:^|[/_-])ld(?=[/_.-]|$)', text):
        return '31.05.01'
    return None


def course_hint(text):
    match = COURSE.search(text)
    return int(match[1]) if match else None


def stream_hint(text):
    text = text.upper().replace('А', 'A').replace('Б', 'B')
    match = re.search(r'ПОТОК\s*([AB])(?!\w)|(?:^|[/_-])([AB])(?=[_.-]|$)', text)
    return (match[1] or match[2]) if match else None


def kind_hint(text):
    text = text.casefold()
    if re.search(r'график учебных недель|grafik[-_]uchebnyh[-_]nedel', text):
        return 'week-calendar'
    if re.search(r'(?<!\w)куг(?![а-яa-z])|календарн\w* учебн\w* график|[/_-]kug(?=[/_.-]|$)', text):
        return 'kug'
    if re.search(r'лекц|лекционн|lekc|lecture', text):
        return 'lecture'
    if re.search(r'семинар|практи[кч]|praktik|seminar|\bпз\b|(?:^|[/_-])ld(?=[/_.-]|$)', text):
        return 'practice'
    return None


def lecture_period(label, path=''):
    def period(text):
        if re.search(r'(?<!\d)1(?:[-_\s]+я)?[-_\s]+(?:недел|nedel)|перв\w+ недел', text, re.I):
            return 'first-week'
        if re.search(r'семестр|semester|семестров', text, re.I):
            return 'semester'
        return None
    return period(label) or period(path) or 'semester'


def semester_hint(text):
    if re.search(r'весенн\w*\s+семестр|vesen\w*|spring[-_ ]semester', text, re.I):
        return 'spring'
    if re.search(r'осенн\w*\s+семестр|(?:^|[_/-])osen(?:[_./-]|$)|autumn[-_ ]semester', text, re.I):
        return 'autumn'
    return None


def official_url(value, base=PAGE):
    link = urlsplit(urljoin(base, value))
    if (link.scheme != 'https' or link.hostname != OFFICIAL_HOST or link.username
            or link.password or link.port not in (None, 443)):
        return None
    return urlunsplit(('https', OFFICIAL_HOST, link.path, link.query, ''))


@dataclass(frozen=True)
class DocumentLink:
    url: str
    title: str
    context: str
    program: str | None
    course: int | None
    kind: str | None
    stream: str | None
    year_hint: str | None
    semester: str | None


def discover_document_links(html, base=PAGE, *, assessments=False):
    soup = BeautifulSoup(html, 'html.parser')
    schedule = soup.select_one('#stud_rasp')
    root = schedule or soup
    headings = {}
    for tag in root.find_all(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'a']):
        if tag.name != 'a':
            level = int(tag.name[1])
            headings = {key: text for key, text in headings.items() if key < level}
            headings[level] = clean(tag.get_text(' ', strip=True))
            continue
        raw = str(tag.get('href', '')).strip()
        if not raw or raw.startswith('#'):
            continue
        try:
            url = official_url(raw, base)
        except ValueError:
            continue
        if not url:
            continue
        title = clean(tag.get_text(' ', strip=True) or tag.get('aria-label') or tag.get('title'))
        path = unquote(urlsplit(url).path)
        if EXCLUDED.search(f'{title} {path}') or NOTICE.search(title):
            continue
        section_titles = []
        for wrapper in tag.find_parents(class_='spoiler-wrap'):
            spoiler = wrapper.find(class_='spoiler-head', recursive=False)
            if spoiler:
                section_titles.append(clean(spoiler.get_text(' ', strip=True)))
        section = ' '.join(section_titles)
        is_assessment = any(re.search(r'промежуточн\w+ аттестаци', name, re.I)
                            for name in [*section_titles, *headings.values(), title])
        if is_assessment != assessments or (assessments and re.search(r'\bИУП\b', title, re.I)):
            continue
        if (any(re.fullmatch(r'элективные дисциплины|практическая подготовка', name, re.I) for name in section_titles)
                or any(ELECTIVE.search(name) for name in [title, *section_titles, *headings.values()])):
            continue
        context = ' '.join([*headings.values(), section]).strip()
        program = program_hint(title) or program_hint(context) or program_hint(path)
        course = course_hint(title) or course_hint(section) or course_hint(context) or course_hint(path)
        kind = 'assessment' if is_assessment else kind_hint(title) or kind_hint(path) or kind_hint(context)
        if not kind and program == '31.05.01' and program_hint(title) == program:
            kind = 'practice'
        # Generic labels in a schedule section still go through document validation.
        if not (FILE.search(path) or '/uploads/' in path or (kind and (schedule or course or kind == 'week-calendar'))
                or (course and (schedule or tag.has_attr('download') or re.search(r'файл|скачать|открыть', title, re.I)))):
            continue
        if not (kind or course or program or schedule):
            continue
        yield DocumentLink(url, title or path.rsplit('/', 1)[-1], context, program, course, kind,
                           stream_hint(title) or stream_hint(context) or stream_hint(path),
                           academic_year_from_text(title) or academic_year_from_text(context),
                           semester_hint(title) or semester_hint(context) or semester_hint(path))


def read_document_links(session, *, assessments=False, timeout=(15, 45)):
    response = session.get(PAGE, timeout=timeout)
    response.raise_for_status()
    base = getattr(response, 'url', None) or PAGE
    if not official_url(base):
        raise ValueError('Official student hub redirected outside the official site')
    return list(discover_document_links(response.text, base, assessments=assessments))
