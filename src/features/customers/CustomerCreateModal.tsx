import { useState, useEffect } from 'react'
import { AlertCircle, CheckCircle2, UserCheck, UserPlus } from 'lucide-react'
import { Modal } from '../../components/ui/Modal'
import { Input } from '../../components/ui/Input'
import { Button } from '../../components/ui/Button'
import { Spinner } from '../../components/ui/Spinner'
import { useT } from '../../i18n/I18nContext'
import { createCustomer, getCustomerByMobile } from './customerService'
import {
  addCustomerToCache,
  getCachedCustomerByMobile,
  normalizeMobile,
} from './customerCache'
import { useAuthStore } from '../../stores/authStore'
import { isValidIndianMobile } from '../../lib/utils/validators'
import { formatPaiseAsRupees } from '../../lib/billing/formatCurrency'
import type { Customer } from '../../types/customer'

export function CustomerCreateModal({
  mobile: propMobile = '',
  initialName = '',
  onClose,
  onCreated,
}: {
  mobile?: string
  initialName?: string
  onClose: () => void
  onCreated: (customer: Customer) => void
}) {
  const t = useT()
  const uid = useAuthStore((s) => s.session?.uid)
  const [mobile, setMobile] = useState(propMobile)
  const [name, setName] = useState(initialName)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [existingCustomer, setExistingCustomer] = useState<Customer | null>(null)
  const [checkingExisting, setCheckingExisting] = useState(false)

  const isFixedMobile = isValidIndianMobile(propMobile)

  // Real-time duplicate check as the mobile number is typed
  useEffect(() => {
    const clean = normalizeMobile(mobile)
    if (isValidIndianMobile(clean)) {
      // 1. Check local cache first (0ms)
      const cached = getCachedCustomerByMobile(clean)
      if (cached) {
        setExistingCustomer(cached)
        return
      }

      // 2. Check Firestore
      let active = true
      setCheckingExisting(true)
      getCustomerByMobile(clean)
        .then((found) => {
          if (active) {
            setExistingCustomer(found)
            if (found) addCustomerToCache(found)
            setCheckingExisting(false)
          }
        })
        .catch(() => {
          if (active) setCheckingExisting(false)
        })
      return () => {
        active = false
      }
    } else {
      setExistingCustomer(null)
    }
  }, [mobile])

  async function handleCreate() {
    setError(null)
    const cleanMobile = normalizeMobile(mobile)

    if (!isValidIndianMobile(cleanMobile)) {
      setError('Kripya 10 anko ka sahi mobile number daliye (Valid 10-digit mobile required).')
      return
    }

    // If duplicate already exists, prompt user to select them directly
    if (existingCustomer) {
      onCreated(existingCustomer)
      return
    }

    if (!name.trim() || !uid) {
      setError('Grahak ka naam likhna anivarya hai (Customer name is required).')
      return
    }

    setSaving(true)
    try {
      // Double check in Firestore before creation to prevent any race condition
      const checkDoc = await getCustomerByMobile(cleanMobile)
      if (checkDoc) {
        addCustomerToCache(checkDoc)
        onCreated(checkDoc)
        return
      }

      const customer = await createCustomer(cleanMobile, name.trim(), uid)
      addCustomerToCache(customer)
      onCreated(customer)
    } catch (err: any) {
      console.error('Failed to create customer:', err)
      setError(err?.message || 'Grahak jodne me samasya aayi. Kripya dobara koshish karein.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title={t('customer.createNew')} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          handleCreate()
        }}
        className="flex flex-col gap-4 text-xs sm:text-sm"
      >
        <div className="relative">
          <Input
            label={t('common.mobile')}
            value={mobile}
            onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
            inputMode="numeric"
            maxLength={10}
            placeholder="9876543210"
            disabled={isFixedMobile}
            autoFocus={!isFixedMobile}
            required
          />
          {checkingExisting && (
            <Spinner className="absolute right-3 top-8 h-4 w-4" />
          )}
        </div>

        {/* DUPLICATE WARNING & AUTO-RESOLVE BANNER */}
        {existingCustomer && (
          <div className="flex flex-col gap-2.5 rounded-xl border-2 border-amber-500/60 bg-amber-950/40 p-3.5 text-amber-200 animate-fade-in shadow-sm">
            <div className="flex items-start gap-2">
              <AlertCircle size={18} className="text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-amber-100">
                  Yeh mobile number pehle se darj hai (Customer Already Exists)!
                </p>
                <p className="text-xs text-amber-300/90 mt-0.5">
                  Grahak: <strong className="text-white">{existingCustomer.name}</strong> •{' '}
                  {existingCustomer.outstandingBalancePaise > 0 ? (
                    <span className="text-red-300 font-bold">
                      Baaki Udhar: {formatPaiseAsRupees(existingCustomer.outstandingBalancePaise)}
                    </span>
                  ) : (
                    <span className="text-green-300 font-bold">Khata Clear</span>
                  )}
                </p>
              </div>
            </div>

            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => onCreated(existingCustomer)}
              className="w-full flex items-center justify-center gap-1.5 font-bold text-xs py-2"
            >
              <UserCheck size={14} />
              <span>Inhi ko Select Karein (Select "{existingCustomer.name}")</span>
            </Button>
          </div>
        )}

        {!existingCustomer && (
          <Input
            label={t('customer.name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Jaise: Rahul Sharma / Rajesh Boutique"
            autoFocus={isFixedMobile}
            required
          />
        )}

        {error && (
          <p className="rounded-lg bg-red-950/60 border border-red-500/40 p-2.5 text-xs font-semibold text-red-300">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
          <Button variant="secondary" type="button" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          {!existingCustomer && (
            <Button
              type="submit"
              disabled={saving || !name.trim() || !mobile.trim()}
              className="font-bold text-xs"
            >
              {saving ? <Spinner tone="dark" /> : t('common.save')}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  )
}
