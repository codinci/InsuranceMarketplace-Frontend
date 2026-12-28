/** When a policy can be claimed on. Kept apart from claims.ts, so the policy page need not load the claim forms. */
import { shiftDay, type ClaimPolicy } from './dashboard-data'

export type Cover = Pick<ClaimPolicy, 'status' | 'coverStart' | 'coverEnd' | 'cancelEffectiveDate'> & {
  filingDeadlineDays?: number | null
}

/** The last covered day. A cancelled policy still covers what happened before the cancellation took effect. */
export function lastDay(cover: Cover): string | null {
  if (cover.status === 'ACTIVE' || cover.status === 'EXPIRED') return cover.coverEnd
  if (cover.status === 'CANCELLED' && cover.cancelEffectiveDate) return shiftDay(cover.cancelEffectiveDate, -1)
  return null
}

/** The incident dates that can still be claimed today, or null when there are none. */
export function claimWindow(cover: Cover, day: string): { min: string; max: string } | null {
  const last = lastDay(cover)
  if (!cover.coverStart || !last) return null
  const oldest = cover.filingDeadlineDays == null ? cover.coverStart : shiftDay(day, -cover.filingDeadlineDays)
  const min = oldest > cover.coverStart ? oldest : cover.coverStart
  const max = last < day ? last : day
  return min <= max ? { min, max } : null
}
