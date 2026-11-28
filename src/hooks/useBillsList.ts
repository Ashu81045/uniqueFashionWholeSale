import { useCallback, useEffect, useState } from 'react'
import type { QueryDocumentSnapshot } from 'firebase/firestore'
import { fetchBillsPage } from '../features/bills/billsQuery'
import { useAuthStore } from '../stores/authStore'
import type { Bill } from '../types/bill'

export function useBillsList() {
  const session = useAuthStore((s) => s.session)
  const [bills, setBills] = useState<Bill[]>([])
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot<Bill> | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadFirstPage = useCallback(async () => {
    if (!session) return
    setLoading(true)
    setError(null)
    try {
      const page = await fetchBillsPage(session.role, session.uid, null)
      setBills(page.bills)
      setLastDoc(page.lastDoc)
      setHasMore(page.hasMore)
    } catch (err: any) {
      console.error('[useBillsList] loadFirstPage error:', err)
      setError(err?.message || 'Bills fetch karne me dikkat aayi.')
    } finally {
      setLoading(false)
    }
  }, [session])

  const loadMore = useCallback(async () => {
    if (!session || !lastDoc) return
    setLoading(true)
    try {
      const page = await fetchBillsPage(session.role, session.uid, lastDoc)
      setBills((prev) => [...prev, ...page.bills])
      setLastDoc(page.lastDoc)
      setHasMore(page.hasMore)
    } catch (err: any) {
      console.error('[useBillsList] loadMore error:', err)
    } finally {
      setLoading(false)
    }
  }, [session, lastDoc])

  useEffect(() => {
    loadFirstPage()
  }, [session?.uid, session?.role, loadFirstPage])

  return { bills, loading, hasMore, loadMore, refresh: loadFirstPage, error }
}
