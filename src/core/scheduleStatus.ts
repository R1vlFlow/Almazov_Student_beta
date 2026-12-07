import type { LoadStatus, ScheduleDocument, Stream } from './types.js';

export type ScheduleViewStatus = 'choose-group' | 'loading' | 'unpublished' | 'failed' | 'cache' | 'partial' | 'live';

export function scheduleViewStatus(needsGroup: boolean, status: LoadStatus, issues: readonly string[]): ScheduleViewStatus {
  if (needsGroup) return 'choose-group';
  if (status === 'unavailable' || status === 'error') return issues.includes('UNPUBLISHED_DATA') ? 'unpublished' : 'failed';
  return status;
}

export function oldestVerification(documents: readonly ScheduleDocument[], stream: Stream): string | undefined {
  return documents.filter(doc => (!doc.stream || doc.stream === stream) && Number.isFinite(Date.parse(doc.checkedAt)))
    .reduce<string | undefined>((oldest, doc) =>
      !oldest || Date.parse(doc.checkedAt) < Date.parse(oldest) ? doc.checkedAt : oldest, undefined);
}
