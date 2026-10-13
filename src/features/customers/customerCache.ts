import { getDocs, limit, query } from 'firebase/firestore'
import { customersCol } from '../../firebase/firestore'
import type { Customer } from '../../types/customer'

let cachedCustomersMap = new Map<string, Customer>()
let cacheTimestamp = 0
const CACHE_TTL_MS = 10 * 60 * 1000 // 10 minutes cache validity

let fetchPromise: Promise<Customer[]> | null = null

/**
 * Normalizes any Indian mobile number into canonical 10 digits
 * by stripping '+91', '0' prefixes, spaces, and punctuation.
 * e.g. "+91 98765 43210" -> "9876543210"
 * e.g. "09876543210" -> "9876543210"
 */
export function normalizeMobile(raw: string): string {
  if (!raw) return ''
  const digits = raw.replace(/\D/g, '')
  return digits.length > 10 ? digits.slice(-10) : digits
}

/**
 * Loads all customers from DB in one go and caches in-memory.
 * De-duplicates by normalized mobile number so no duplicate entries can ever exist.
 */
export async function getCachedCustomers(forceRefresh = false): Promise<Customer[]> {
  const now = Date.now()
  if (!forceRefresh && cachedCustomersMap.size > 0 && now - cacheTimestamp < CACHE_TTL_MS) {
    return Array.from(cachedCustomersMap.values())
  }

  if (fetchPromise && !forceRefresh) {
    return fetchPromise
  }

  fetchPromise = (async () => {
    try {
      // Fetch customers in one batch (up to 1500)
      const q = query(customersCol(), limit(1500))
      const snap = await getDocs(q)

      const freshMap = new Map<string, Customer>()
      for (const doc of snap.docs) {
        const c = doc.data()
        const norm = normalizeMobile(c.mobile)
        if (norm) {
          // If duplicate exists, preserve the one with higher activity or latest createdAt
          if (!freshMap.has(norm)) {
            freshMap.set(norm, { ...c, mobile: norm })
          } else {
            const existing = freshMap.get(norm)!
            const preferCurrent =
              (c.billCount || 0) > (existing.billCount || 0) ||
              (c.outstandingBalancePaise || 0) > (existing.outstandingBalancePaise || 0)
            if (preferCurrent) {
              freshMap.set(norm, { ...c, mobile: norm })
            }
          }
        }
      }

      cachedCustomersMap = freshMap
      cacheTimestamp = Date.now()
      return Array.from(cachedCustomersMap.values())
    } catch (err) {
      console.warn('Failed to load customers for local cache:', err)
      return Array.from(cachedCustomersMap.values())
    } finally {
      fetchPromise = null
    }
  })()

  return fetchPromise
}

/**
 * Retrieves a customer directly from the local cache by mobile in O(1) time.
 */
export function getCachedCustomerByMobile(mobile: string): Customer | null {
  const norm = normalizeMobile(mobile)
  return cachedCustomersMap.get(norm) ?? null
}

/**
 * Inserts or updates a customer in the in-memory cache directly.
 * Strictly guarantees no duplicate entries by updating the keyed Map.
 */
export function addCustomerToCache(customer: Customer) {
  const norm = normalizeMobile(customer.mobile)
  if (!norm) return
  cachedCustomersMap.set(norm, { ...customer, mobile: norm })
}

/**
 * Updates an existing customer's properties in cache.
 */
export function updateCustomerInCache(mobile: string, updates: Partial<Customer>) {
  const norm = normalizeMobile(mobile)
  const existing = cachedCustomersMap.get(norm)
  if (existing) {
    cachedCustomersMap.set(norm, { ...existing, ...updates })
  }
}

/**
 * Adjusts customer balance and total spent in cache after a bill or payment.
 */
export function adjustCustomerBalanceInCache(
  mobile: string,
  dueDeltaPaise: number,
  spentDeltaPaise: number = 0,
) {
  const norm = normalizeMobile(mobile)
  const existing = cachedCustomersMap.get(norm)
  if (existing) {
    cachedCustomersMap.set(norm, {
      ...existing,
      outstandingBalancePaise: Math.max(0, (existing.outstandingBalancePaise || 0) + dueDeltaPaise),
      totalSpentPaise: Math.max(0, (existing.totalSpentPaise || 0) + spentDeltaPaise),
    })
  }
}

/**
 * Searches the loaded customers purely in-memory:
 * - Matches by name (case-insensitive) or by mobile number
 * - Ranks exact prefix matches and full matches highest
 * - ZERO network calls to Firestore on keystrokes!
 */
export function searchCustomersLocally(
  customers: Customer[],
  rawQuery: string,
  limitCount = 8,
): Customer[] {
  const q = rawQuery.trim().toLowerCase()
  if (!q || q.length < 2) return []

  const digitsQuery = q.replace(/\D/g, '')

  const scored: { customer: Customer; score: number }[] = []

  // Ensure unique list during search
  const seenMobiles = new Set<string>()

  for (const c of customers) {
    const norm = normalizeMobile(c.mobile)
    if (seenMobiles.has(norm)) continue

    let score = 0
    const nameLower = c.name?.toLowerCase() || ''
    const mobileDigits = norm

    // 1. Mobile number matches
    if (digitsQuery.length >= 2) {
      if (mobileDigits === digitsQuery) {
        score += 100
      } else if (mobileDigits.startsWith(digitsQuery)) {
        score += 65
      } else if (digitsQuery.length >= 3 && mobileDigits.includes(digitsQuery)) {
        score += 45
      }
    }

    // 2. Name matches
    if (nameLower === q) {
      score += 95
    } else if (nameLower.startsWith(q)) {
      score += 75
    } else if (nameLower.includes(` ${q}`)) {
      score += 55
    } else if (nameLower.includes(q)) {
      score += 35
    }

    if (score > 0) {
      seenMobiles.add(norm)
      scored.push({ customer: c, score })
    }
  }

  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, limitCount).map((s) => s.customer)
}
