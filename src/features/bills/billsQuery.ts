import {
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type QueryDocumentSnapshot,
} from 'firebase/firestore'
import { billDocRef, billsCol } from '../../firebase/firestore'
import { cacheBills, getCachedBills } from './billsLocalCache'
import type { Bill } from '../../types/bill'
import type { UserRole } from '../../types/user'

export async function fetchBillById(billId: string): Promise<Bill | null> {
  const snap = await getDoc(billDocRef(billId))
  return snap.exists() ? snap.data() : null
}

export const BILLS_PAGE_SIZE = 20

export interface BillsPage {
  bills: Bill[]
  lastDoc: QueryDocumentSnapshot<Bill> | null
  hasMore: boolean
}

export async function fetchBillsPage(
  role: UserRole,
  uid: string,
  cursor: QueryDocumentSnapshot<Bill> | null,
): Promise<BillsPage> {
  // Strategy 1: Active bills ordered by createdAt (standard path with composite index)
  try {
    const constraints = [where('status', '==', 'active'), orderBy('createdAt', 'desc')]
    const q = cursor
      ? query(billsCol(), ...constraints, startAfter(cursor), limit(BILLS_PAGE_SIZE))
      : query(billsCol(), ...constraints, limit(BILLS_PAGE_SIZE))

    const snap = await getDocs(q)
    const bills = snap.docs.map((d) => d.data())
    cacheBills(bills)
    const lastDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null
    return { bills, lastDoc, hasMore: snap.docs.length === BILLS_PAGE_SIZE }
  } catch (err: any) {
    console.warn('[billsQuery] Primary active bills query failed:', err?.message || err)

    // Strategy 2: If primary failed (e.g. composite index missing or status mismatch), query by createdAt alone
    try {
      const q = cursor
        ? query(billsCol(), orderBy('createdAt', 'desc'), startAfter(cursor), limit(BILLS_PAGE_SIZE))
        : query(billsCol(), orderBy('createdAt', 'desc'), limit(BILLS_PAGE_SIZE))

      const snap = await getDocs(q)
      const bills = snap.docs
        .map((d) => d.data())
        .filter((b) => b.status !== 'cancelled')
      cacheBills(bills)
      const lastDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null
      return { bills, lastDoc, hasMore: snap.docs.length === BILLS_PAGE_SIZE }
    } catch (err2: any) {
      console.warn('[billsQuery] Secondary createdAt query failed:', err2?.message || err2)

      // Strategy 3: If permission-denied occurred for accountant because live Firestore rules require createdByUid
      if (role === 'accountant' && (err?.code === 'permission-denied' || err2?.code === 'permission-denied')) {
        try {
          const constraints = [where('createdByUid', '==', uid), orderBy('createdAt', 'desc')]
          const q = cursor
            ? query(billsCol(), ...constraints, startAfter(cursor), limit(BILLS_PAGE_SIZE))
            : query(billsCol(), ...constraints, limit(BILLS_PAGE_SIZE))
          const snap = await getDocs(q)
          const bills = snap.docs
            .map((d) => d.data())
            .filter((b) => b.status !== 'cancelled')
          cacheBills(bills)
          const lastDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null
          return { bills, lastDoc, hasMore: snap.docs.length === BILLS_PAGE_SIZE }
        } catch (err3: any) {
          console.warn('[billsQuery] Accountant createdByUid query failed:', err3?.message || err3)
        }
      }

      // Strategy 4: Fallback to collection query with limit (no order/where that requires complex index)
      try {
        const snap = await getDocs(query(billsCol(), limit(BILLS_PAGE_SIZE * 2)))
        const bills = snap.docs
          .map((d) => d.data())
          .filter((b) => b.status !== 'cancelled')
          .sort((a, b) => {
            const timeA = (a.createdAt as any)?.toDate?.()?.getTime?.() ?? (a.date ? new Date(a.date as any).getTime() : 0)
            const timeB = (b.createdAt as any)?.toDate?.()?.getTime?.() ?? (b.date ? new Date(b.date as any).getTime() : 0)
            return (timeB || b.billNo || 0) - (timeA || a.billNo || 0)
          })
          .slice(0, BILLS_PAGE_SIZE)
        cacheBills(bills)
        return { bills, lastDoc: null, hasMore: false }
      } catch (err4: any) {
        console.error('[billsQuery] All fetchBillsPage query strategies failed:', err4)
        const local = getCachedBills()
        if (local.length > 0) {
          console.info(`[billsQuery] Returning ${local.length} locally cached bills while Firestore rules propagate.`)
          return { bills: local.slice(0, BILLS_PAGE_SIZE), lastDoc: null, hasMore: false }
        }
        throw err4
      }
    }
  }
}

/** Fetches a batch of recent active bills for auditing, Day Close, and multi-date analytics. */
export async function fetchRecentBills(
  role: UserRole,
  uid: string,
  maxCount = 200,
): Promise<Bill[]> {
  try {
    const constraints = [where('status', '==', 'active'), orderBy('createdAt', 'desc'), limit(maxCount)]
    const q = query(billsCol(), ...constraints)
    const snap = await getDocs(q)
    return snap.docs.map((d) => d.data())
  } catch (err: any) {
    console.warn('[billsQuery] Primary fetchRecentBills failed:', err?.message || err)
    try {
      const q = query(billsCol(), orderBy('createdAt', 'desc'), limit(maxCount))
      const snap = await getDocs(q)
      return snap.docs.map((d) => d.data()).filter((b) => b.status !== 'cancelled')
    } catch {
      try {
        if (role === 'accountant') {
          const q = query(billsCol(), where('createdByUid', '==', uid), limit(maxCount))
          const snap = await getDocs(q)
          return snap.docs.map((d) => d.data()).filter((b) => b.status !== 'cancelled')
        }
        const snap = await getDocs(query(billsCol(), limit(maxCount)))
        return snap.docs.map((d) => d.data()).filter((b) => b.status !== 'cancelled')
      } catch {
        const local = getCachedBills()
        if (local.length > 0) return local.slice(0, maxCount)
        return []
      }
    }
  }
}

