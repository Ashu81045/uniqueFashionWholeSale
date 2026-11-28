import { useEffect, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
} from 'lucide-react'
import { useT } from '../../../i18n/I18nContext'
import { Modal } from '../../../components/ui/Modal'
import { Button } from '../../../components/ui/Button'
import { Spinner } from '../../../components/ui/Spinner'
import { LineItemsTable } from '../../billing/components/LineItemsTable'
import { PaymentModeForm } from '../../billing/components/PaymentModeForm'
import { DiscountSummary } from '../../billing/components/DiscountSummary'
import { calculateBill, type BillLineItemInput } from '../../../lib/billing/calculateBill'
import { updateBillTransaction } from '../../../lib/numbering/updateBillTransaction'
import { formatPaiseAsRupees } from '../../../lib/billing/formatCurrency'
import { useAuthStore } from '../../../stores/authStore'
import { cacheSingleBill } from '../billsLocalCache'
import { adjustCustomerBalanceInCache } from '../../customers/customerCache'
import type { Bill, BillPaymentModeSplit, PaymentStatus } from '../../../types/bill'

export function BillEditModal({
  bill,
  onClose,
  onUpdated,
}: {
  bill: Bill
  onClose: () => void
  onUpdated: (updated: Bill) => void
}) {
  const t = useT()
  const session = useAuthStore((s) => s.session)

  // Prepopulate with existing bill values
  const [items, setItems] = useState<BillLineItemInput[]>(() =>
    bill.items.map((item) => ({
      name: item.name,
      qty: item.qty,
      ratePaise: item.ratePaise,
      itemDiscountPct: item.itemDiscountPct,
    })),
  )
  const [overallDiscountPct, setOverallDiscountPct] = useState<number>(
    bill.overallDiscountPct || 0,
  )
  const [roundOffPaise, setRoundOffPaise] = useState<number>(
    bill.roundOffPaise || 0,
  )
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(
    bill.paymentStatus,
  )
  const [paymentModes, setPaymentModes] = useState<BillPaymentModeSplit[]>(() =>
    bill.paymentModes.map((m) => ({ mode: m.mode, amountPaise: m.amountPaise })),
  )

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Real-time calculation
  const calculation = calculateBill(items, overallDiscountPct, roundOffPaise)

  // Keep single-mode "paid in full" split synced when items/discounts change
  useEffect(() => {
    if (paymentStatus === 'paid') {
      setPaymentModes((modes) => {
        if (modes.length === 1 && modes[0].amountPaise !== calculation.netPayableAmountPaise) {
          return [{ ...modes[0], amountPaise: calculation.netPayableAmountPaise }]
        }
        if (modes.length === 0) {
          return [{ mode: 'cash', amountPaise: calculation.netPayableAmountPaise }]
        }
        return modes
      })
    }
  }, [calculation.netPayableAmountPaise, paymentStatus])

  const effectivePaymentModes = paymentStatus === 'credit' ? [] : paymentModes
  const amountPaidPaise =
    paymentStatus === 'credit'
      ? 0
      : effectivePaymentModes.reduce((sum, m) => sum + m.amountPaise, 0)
  const dueAmountPaise = Math.max(0, calculation.netPayableAmountPaise - amountPaidPaise)

  const netDiffPaise = calculation.netPayableAmountPaise - bill.netPayableAmountPaise

  async function handleSave() {
    if (!session || session.role !== 'admin') {
      setError('Sirf Admin hi bill edit kar sakte hain (Admin privileges required).')
      return
    }

    // Validation
    const validItems = items
      .filter((i) => i.name.trim() && i.ratePaise > 0)
      .map((i) => ({ ...i, qty: !i.qty || i.qty <= 0 ? 1 : i.qty }))
    if (validItems.length === 0) {
      setError('Kam se kam ek valid item rate ke sath hona chahiye (At least 1 item with rate required).')
      return
    }

    const finalCalculation = calculateBill(validItems, overallDiscountPct, roundOffPaise)
    const finalPaymentModes = paymentStatus === 'credit' ? [] : paymentModes
    const finalPaidPaise =
      paymentStatus === 'credit'
        ? 0
        : finalPaymentModes.reduce((sum, m) => sum + m.amountPaise, 0)

    setSaving(true)
    setError(null)
    try {
      const updated = await updateBillTransaction({
        billId: bill.id,
        calculation: finalCalculation,
        paymentStatus,
        amountPaidPaise: finalPaidPaise,
        paymentModes: finalPaymentModes,
        updatedByUid: session.uid,
        updatedByRole: session.role,
      })
      cacheSingleBill(updated)
      adjustCustomerBalanceInCache(
        bill.customerMobile,
        updated.dueAmountPaise - bill.dueAmountPaise,
        updated.netPayableAmountPaise - bill.netPayableAmountPaise,
      )
      onUpdated(updated)
    } catch (err: any) {
      console.error('Failed to update bill:', err)
      setError(err?.message || 'Bill update karne me samasya aayi.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={`Bill #${bill.billNo} Sudharein (Admin Edit Mode)`}
      onClose={onClose}
      size="2xl"
    >
      <div className="flex flex-col gap-5 text-xs sm:text-sm">
        {/* Admin notice header */}
        <div className="flex items-center justify-between rounded-xl border border-blue-500/40 bg-blue-950/30 p-3.5 text-xs text-blue-200">
          <div className="flex items-center gap-2">
            <Edit3 size={16} className="text-blue-400 shrink-0" />
            <span>
              Grahak: <strong className="text-white">{bill.customerName}</strong> ({bill.customerMobile})
            </span>
          </div>
          <span className="rounded-md bg-blue-900/60 px-2 py-0.5 text-[11px] font-bold text-blue-300 border border-blue-600/40">
            Admin Only
          </span>
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-xl bg-red-950/60 border border-red-500/40 p-3 text-xs font-semibold text-red-300">
            <AlertCircle size={16} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* 1. Items Table */}
        <div className="flex flex-col gap-1.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Maal / Line Items
          </h3>
          <LineItemsTable items={items} onChange={setItems} />
        </div>

        {/* 2. Discounts & Net Payable */}
        <div className="grid gap-4 sm:grid-cols-2">
          <DiscountSummary
            calculation={calculation}
            overallDiscountPct={overallDiscountPct}
            onOverallDiscountChange={setOverallDiscountPct}
            roundOffPaise={roundOffPaise}
            onRoundOffChange={setRoundOffPaise}
          />

          {/* Deltas & Changes Comparison */}
          <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-2">
                Hisaab me Badlav (Changes Difference)
              </h4>
              <div className="flex flex-col gap-1.5 text-xs">
                <div className="flex justify-between py-1 border-b border-slate-200">
                  <span className="text-slate-400">Purana Net Payable:</span>
                  <span className="font-bold text-slate-200">
                    {formatPaiseAsRupees(bill.netPayableAmountPaise)}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-200">
                  <span className="text-slate-400">Naya Net Payable:</span>
                  <span className="font-bold text-blue-400">
                    {formatPaiseAsRupees(calculation.netPayableAmountPaise)}
                  </span>
                </div>
                <div className="flex justify-between py-1 font-bold">
                  <span className="text-slate-300">Net Farak (Delta):</span>
                  <span className={netDiffPaise >= 0 ? 'text-green-400' : 'text-red-400'}>
                    {netDiffPaise >= 0 ? '+' : ''}
                    {formatPaiseAsRupees(netDiffPaise)}
                  </span>
                </div>
              </div>
            </div>

            <p className="text-[11px] text-slate-400 mt-3 pt-2 border-t border-slate-200">
              * Grahak ke ledger balance aur daily report me yeh farak apne aap adjust ho jayega.
            </p>
          </div>
        </div>

        {/* 3. Payment Mode & Status */}
        <div className="flex flex-col gap-1.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Payment Mode & Status
          </h3>
          <PaymentModeForm
            netPayableAmountPaise={calculation.netPayableAmountPaise}
            paymentStatus={paymentStatus}
            onPaymentStatusChange={setPaymentStatus}
            paymentModes={paymentModes}
            onPaymentModesChange={setPaymentModes}
          />
        </div>

        {/* Action Buttons */}
        <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-1.5 font-bold"
          >
            {saving ? <Spinner tone="dark" className="h-4 w-4" /> : <CheckCircle2 size={16} />}
            <span>Bill Update Karein (Save Changes)</span>
          </Button>
        </div>
      </div>
    </Modal>
  )
}
