import type {ScheduleViewStatus} from '../core/scheduleStatus.js';
import {STUDENT_PAGE} from '../data/catalog.js';

export function scheduleEmptyMarkup(status: ScheduleViewStatus, heading: 'h2' | 'h3' = 'h2'): string {
  if (status === 'choose-group') return `<${heading}>Выберите группу</${heading}><p>Укажите программу, курс и группу, чтобы увидеть свои занятия.</p><button class="btn primary" data-action="choose-group">Выбрать группу</button>`;
  if (status === 'loading') return '<p role="status">Загружаем расписание…</p>';
  if (status === 'unpublished') return `<${heading}>Расписание пока не опубликовано</${heading}><p>ИМО ещё не опубликовал расписание для выбранного курса.</p><a class="btn" href="${STUDENT_PAGE}" target="_blank" rel="noopener noreferrer">Расписание на сайте ИМО ↗</a>`;
  if (status === 'failed') return `<${heading}>Не удалось загрузить расписание</${heading}><p>Проверьте соединение и повторите загрузку.</p><button class="btn primary" data-action="refresh-data">Повторить загрузку</button>`;
  if (status === 'cache' || status === 'partial') return '<p>В доступных данных занятий за этот период нет.</p>';
  return '';
}
