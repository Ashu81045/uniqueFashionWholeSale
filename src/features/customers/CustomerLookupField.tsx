import { useEffect, useRef, useState, useMemo } from 'react'
import {
  CheckCircle2,
  ChevronRight,
  Clock,
  Phone,
  Search,
  User,
  UserCheck,
  UserPlus,
  RefreshCw,
  X,
} from 'lucide-react'
import { useT } from '../../i18n/I18nContext'
import { formatPaiseAsRupees } from '../../lib/billing/formatCurrency'
import { isValidIndianMobile } from '../../lib/utils/validators'
import { getCustomerByMobile } from './customerService'
import {
  getCachedCustomers,
  searchCustomersLocally,
  addCustomerToCache,
} from './customerCache'
import { CustomerCreateModal } from './CustomerCreateModal'
import type { Customer } from '../../types/customer'
import { Spinner } from '../../components/ui/Spinner'

export function CustomerLookupField({
  selectedCustomer,
  onSelect,
}: {
  selectedCustomer?: Customer | null
  onSelect: (customer: Customer | null) => void
}) {
  const t = useT()

  const [allCustomers, setAllCustomers] = useState<Customer[]>([])
  const [loadingCache, setLoadingCache] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [fallbackLoading, setFallbackLoading] = useState(false)

  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // 1. Load customers into local memory once on mount (no repeat DB calls on keystrokes)
  useEffect(() => {
    let active = true
    setLoadingCache(true)
    getCachedCustomers()
      .then((list) => {
        if (active) {
          setAllCustomers(list)
          setLoadingCache(false)
        }
      })
      .catch(() => {
        if (active) setLoadingCache(false)
      })
    return () => {
      active = false
    }
  }, [])

  function handleManualSync() {
    setLoadingCache(true)
    getCachedCustomers(true)
      .then((list) => {
        setAllCustomers(list)
        setLoadingCache(false)
      })
      .catch(() => setLoadingCache(false))
  }

  // Sync with selectedCustomer prop
  useEffect(() => {
    if (!selectedCustomer) {
      setSearchQuery('')
    }
  }, [selectedCustomer])

  // Click outside listener to close suggestions
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // 2. Pure in-memory search filtered instantly on keystroke after 2+ characters
  const suggestions = useMemo(() => {
    if (searchQuery.trim().length < 2) return []
    return searchCustomersLocally(allCustomers, searchQuery, 8)
  }, [allCustomers, searchQuery])

  // Handle selecting a customer from dropdown
  function handleSelect(customer: Customer) {
    onSelect(customer)
    setSearchQuery('')
    setIsOpen(false)
  }

  // Handle clearing selected customer
  function handleClear() {
    onSelect(null)
    setSearchQuery('')
    setIsOpen(false)
    setTimeout(() => inputRef.current?.focus(), 50)
  }

  // If cashier types a full 10-digit number that isn't found in memory cache,
  // do a single direct fallback lookup
  useEffect(() => {
    const digitsOnly = searchQuery.replace(/\D/g, '')
    if (isValidIndianMobile(digitsOnly) && suggestions.length === 0 && !selectedCustomer) {
      let cancelled = false
      setFallbackLoading(true)
      const timer = setTimeout(async () => {
        const found = await getCustomerByMobile(digitsOnly)
        if (cancelled) return
        setFallbackLoading(false)
        if (found) {
          addCustomerToCache(found)
          setAllCustomers((prev) => [found, ...prev])
          handleSelect(found)
        }
      }, 350)
      return () => {
        cancelled = true
        clearTimeout(timer)
      }
    }
  }, [searchQuery, suggestions.length, selectedCustomer])

  // Check if typed query looks like a phone number or name
  const isDigitQuery = /^\d+$/.test(searchQuery.trim())
  const createInitialMobile = isDigitQuery ? searchQuery.trim().slice(0, 10) : ''
  const createInitialName = !isDigitQuery ? searchQuery.trim() : ''

  return (
    <div ref={containerRef} className="relative flex flex-col gap-2">
      {/* CASE A: CUSTOMER IS ALREADY SELECTED */}
      {selectedCustomer ? (
        <div className="flex animate-fade-in items-center justify-between rounded-xl border border-slate-200 bg-slate-100 p-3 shadow-xs">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-950/60 text-sm font-bold text-blue-400 border border-blue-500/30">
              {selectedCustomer.name?.[0]?.toUpperCase() ?? <User size={18} />}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="truncate font-bold text-slate-900 text-sm">
                  {selectedCustomer.name}
                </p>
                <span className="flex items-center gap-1 text-[11px] font-semibold text-green-400 bg-green-950/40 px-2 py-0.5 rounded-md border border-green-700/40 shrink-0">
                  <UserCheck size={12} />
                  Chuna Hua (Selected)
                </span>
              </div>
              <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
                <Phone size={12} />
                {selectedCustomer.mobile}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Outstanding Udhar status */}
            <div className="text-right hidden sm:block">
              <p
                className={`text-xs font-bold ${
                  selectedCustomer.outstandingBalancePaise > 0
                    ? 'text-red-400'
                    : 'text-green-400'
                }`}
              >
                {selectedCustomer.outstandingBalancePaise > 0
                  ? `Baaki Udhar: ${formatPaiseAsRupees(selectedCustomer.outstandingBalancePaise)}`
                  : 'Khata Clear'}
              </p>
              {selectedCustomer.billCount > 0 && (
                <p className="text-[10px] text-slate-400">
                  {selectedCustomer.billCount} Parchi
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={handleClear}
              className="flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-200/50 px-2.5 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-200 hover:text-slate-100 transition-colors"
              title="Grahak Badlein (Change Customer)"
            >
              <span>Badlein</span>
              <X size={14} />
            </button>
          </div>
        </div>
      ) : (
        /* CASE B: SEARCH INPUT WITH LOCAL CONTACTS LOOKUP */
        <div className="relative">
          <div className="mb-1 flex items-center justify-between">
            <label className="text-xs font-semibold text-slate-400">
              {t('customer.lookup')} (Naam ya Mobile Number se Khojein)
            </label>
            <button
              type="button"
              onClick={handleManualSync}
              disabled={loadingCache}
              className="flex items-center gap-1 text-[11px] font-semibold text-blue-400 hover:text-blue-300 disabled:opacity-50 transition-colors"
              title="Contacts DB se taaza karein (Sync with DB)"
            >
              <RefreshCw size={11} className={loadingCache ? 'animate-spin' : ''} />
              <span>Sync Contacts</span>
            </button>
          </div>

          <div className="relative flex items-center">
            <Search
              size={16}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              ref={inputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value)
                setIsOpen(true)
              }}
              onFocus={() => {
                if (searchQuery.trim().length >= 2) setIsOpen(true)
              }}
              placeholder="Grahak ka naam ya phone number likhein (e.g. Rahul, 98765...)"
              className="w-full rounded-xl border border-slate-300 bg-slate-100 py-2.5 pl-9 pr-10 text-xs font-semibold text-slate-900 placeholder:text-slate-500 focus:border-blue-400 focus:outline-none"
            />

            {/* Clear button or loading indicator */}
            {searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('')
                  setIsOpen(false)
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 p-1"
              >
                <X size={15} />
              </button>
            ) : fallbackLoading || loadingCache ? (
              <Spinner className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4" />
            ) : null}
          </div>

          {/* CONTACTS SUGGESTIONS POPUP (IN-MEMORY FILTER) */}
          {isOpen && searchQuery.trim().length >= 2 && (
            <div className="absolute left-0 right-0 top-full z-50 mt-1.5 max-h-72 overflow-y-auto rounded-2xl border border-slate-200 bg-slate-100 p-1.5 shadow-2xl shadow-black/60 divide-y divide-slate-200">
              {suggestions.length > 0 ? (
                <>
                  <div className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                    <span>Mili hui Contacts ({suggestions.length})</span>
                    <span className="text-[10px] text-blue-400 lowercase font-normal">
                      0ms instant search
                    </span>
                  </div>

                  {suggestions.map((c, idx) => (
                    <button
                      key={`sug-${c.mobile || 'm'}-${c.name || 'n'}-${idx}`}
                      type="button"
                      onClick={() => handleSelect(c)}
                      className="w-full flex items-center justify-between p-2.5 text-left rounded-xl transition-colors hover:bg-slate-200/50 group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-950/70 text-xs font-bold text-blue-400 border border-blue-500/30 group-hover:bg-blue-600 group-hover:text-white transition-colors">
                          {c.name?.[0]?.toUpperCase() ?? <User size={14} />}
                        </span>
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 text-xs truncate group-hover:text-blue-300">
                            {c.name}
                          </p>
                          <p className="text-[11px] text-slate-400 flex items-center gap-1 font-mono">
                            <Phone size={10} />
                            {c.mobile}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0 flex items-center gap-2">
                        <div>
                          <p
                            className={`text-xs font-bold ${
                              c.outstandingBalancePaise > 0
                                ? 'text-red-400'
                                : 'text-green-400'
                            }`}
                          >
                            {c.outstandingBalancePaise > 0
                              ? formatPaiseAsRupees(c.outstandingBalancePaise)
                              : 'Clear'}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {c.outstandingBalancePaise > 0 ? 'Udhar' : '₹0 Dues'}
                          </p>
                        </div>
                        <ChevronRight
                          size={15}
                          className="text-slate-400 group-hover:text-blue-400 group-hover:translate-x-0.5 transition-transform"
                        />
                      </div>
                    </button>
                  ))}
                </>
              ) : (
                <div className="p-3 text-center">
                  <p className="text-xs text-slate-400 font-medium">
                    "{searchQuery}" naam ya number se koi grahak nahi mila.
                  </p>
                </div>
              )}

              {/* Add New Customer Action inside the dropdown */}
              <div className="p-1.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false)
                    setShowCreateModal(true)
                  }}
                  className="w-full flex items-center justify-center gap-2 rounded-xl border border-dashed border-blue-500/40 bg-blue-950/20 py-2.5 text-xs font-bold text-blue-300 hover:bg-blue-950/50 hover:text-white transition-colors"
                >
                  <UserPlus size={15} />
                  <span>Naya Grahak Jodein (+ Add "{searchQuery}")</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* CREATE NEW CUSTOMER MODAL */}
      {showCreateModal && (
        <CustomerCreateModal
          mobile={createInitialMobile}
          initialName={createInitialName}
          onClose={() => setShowCreateModal(false)}
          onCreated={(created) => {
            setShowCreateModal(false)
            addCustomerToCache(created)
            setAllCustomers((prev) => [created, ...prev])
            handleSelect(created)
          }}
        />
      )}
    </div>
  )
}
