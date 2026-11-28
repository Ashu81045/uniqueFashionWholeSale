import type { Bill } from '../../types/bill'

const CACHE_KEY = 'uf_bills_cache_v1'

function getTimestampMs(bill: Bill): number {
  if (bill.createdAt) {
    if (typeof (bill.createdAt as any).toDate === 'function') {
      return (bill.createdAt as any).toDate().getTime()
    }
    if ((bill.createdAt as any).seconds) {
      return (bill.createdAt as any).seconds * 1000
    }
    const t = new Date(bill.createdAt as any).getTime()
    if (!isNaN(t)) return t
  }
  if (bill.date) {
    const t = new Date(bill.date as any).getTime()
    if (!isNaN(t)) return t
  }
  return bill.billNo || 0
}

export function getCachedBills(): Bill[] {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function cacheBills(newBills: Bill[]): void {
  if (!newBills || newBills.length === 0) return
  try {
    const existing = getCachedBills()
    const map = new Map<string, Bill>()
    for (const b of existing) {
      if (b?.id) map.set(b.id, b)
    }
    for (const b of newBills) {
      if (b?.id) map.set(b.id, b)
    }
    const sorted = Array.from(map.values()).sort(
      (a, b) => getTimestampMs(b) - getTimestampMs(a),
    )
    // Keep up to 200 recent bills
    localStorage.setItem(CACHE_KEY, JSON.stringify(sorted.slice(0, 200)))
  } catch (err) {
    console.warn('[billsLocalCache] Failed to save bills to cache:', err)
  }
}

export function cacheSingleBill(bill: Bill): void {
  if (!bill?.id) return
  cacheBills([bill])
}
