import { doc, increment, runTransaction, serverTimestamp } from 'firebase/firestore'
import { db } from '../../firebase/config'
import {
  billDocRef,
  customerDocRef,
  dailyStatsDocRef,
  globalStatsDocRef,
  monthlyStatsDocRef,
} from '../../firebase/firestore'
import { GLOBAL_STATS_DOC_ID } from '../../types/globalStats'
import { toDateKey, toMonthKey } from '../utils/date'
import { aggregateCollectedByMode } from '../billing/paymentAggregation'
import type { BillCalculationResult } from '../billing/calculateBill'
import type { Bill, BillPaymentModeSplit, PaymentStatus } from '../../types/bill'
import type { UserRole } from '../../types/user'

export interface UpdateBillInput {
  billId: string
  calculation: BillCalculationResult
  paymentStatus: PaymentStatus
  amountPaidPaise: number
  paymentModes: BillPaymentModeSplit[]
  updatedByUid: string
  updatedByRole: UserRole
}

/**
 * Atomically updates an active bill:
 * - Strictly ADMIN ONLY (accountants cannot edit or update bills)
 * - Recalculates deltas for net payable, payment modes, and outstanding due
 * - Adjusts customer outstanding balance & total spent
 * - Adjusts dailyStats, monthlyStats, and globalStats
 */
export async function updateBillTransaction(input: UpdateBillInput): Promise<Bill> {
  if (input.updatedByRole !== 'admin') {
    throw new Error('Anumati nahi hai (Unauthorized): Sirf Admin hi bill edit ya update kar sakte hain.')
  }

  const billRef = billDocRef(input.billId)

  return await runTransaction(db, async (tx) => {
    const billSnap = await tx.get(billRef)
    if (!billSnap.exists()) {
      throw new Error('Bill not found.')
    }
    const oldBill = billSnap.data()
    if (oldBill.status === 'cancelled') {
      throw new Error('Radd kiya gaya bill edit nahi kiya ja sakta (Cancelled bills cannot be edited).')
    }

    const customerRef = customerDocRef(oldBill.customerId)
    const billDate = oldBill.createdAt?.toDate?.() ?? new Date()
    const dateKey = toDateKey(billDate)
    const monthKey = toMonthKey(billDate)
    const statsRef = dailyStatsDocRef(dateKey)
    const monthlyStatsRef = monthlyStatsDocRef(monthKey)
    const globalStatsRef = globalStatsDocRef(GLOBAL_STATS_DOC_ID)

    const [customerSnap, statsSnap, monthlyStatsSnap, globalStatsSnap] = await Promise.all([
      tx.get(customerRef),
      tx.get(statsRef),
      tx.get(monthlyStatsRef),
      tx.get(globalStatsRef),
    ])

    const newNetPayable = input.calculation.netPayableAmountPaise
    const newDueAmount = newNetPayable - input.amountPaidPaise
    const oldCollected = aggregateCollectedByMode(oldBill.paymentModes)
    const newCollected = aggregateCollectedByMode(input.paymentModes)

    // Deltas: new - old
    const netPayableDelta = newNetPayable - oldBill.netPayableAmountPaise
    const dueAmountDelta = newDueAmount - oldBill.dueAmountPaise
    const cashDelta = newCollected.cashCollectedPaise - oldCollected.cashCollectedPaise
    const upiDelta = newCollected.upiCollectedPaise - oldCollected.upiCollectedPaise
    const bankDelta = newCollected.bankTransferCollectedPaise - oldCollected.bankTransferCollectedPaise
    const otherDelta = newCollected.otherCollectedPaise - oldCollected.otherCollectedPaise

    // 1. Update the Bill Document
    tx.update(billRef, {
      items: input.calculation.items,
      totalProductAmountPaise: input.calculation.totalProductAmountPaise,
      totalItemDiscountPaise: input.calculation.totalItemDiscountPaise,
      subtotalAfterItemDiscountPaise: input.calculation.subtotalAfterItemDiscountPaise,
      overallDiscountPct: input.calculation.overallDiscountPct,
      overallDiscountPaise: input.calculation.overallDiscountPaise,
      totalDiscountPaise: input.calculation.totalDiscountPaise,
      roundOffPaise: input.calculation.roundOffPaise,
      netPayableAmountPaise: newNetPayable,
      paymentStatus: input.paymentStatus,
      amountPaidPaise: input.amountPaidPaise,
      dueAmountPaise: newDueAmount,
      paymentModes: input.paymentModes,
      updatedAt: serverTimestamp(),
      updatedByUid: input.updatedByUid,
    })

    // 2. Adjust Customer's running balance
    if (customerSnap.exists()) {
      tx.update(customerRef, {
        outstandingBalancePaise: increment(dueAmountDelta),
        totalSpentPaise: increment(netPayableDelta),
      })
    }

    // 3. Adjust Daily Stats for that day
    if (statsSnap.exists()) {
      tx.update(statsRef, {
        totalSalesPaise: increment(netPayableDelta),
        cashCollectedPaise: increment(cashDelta),
        upiCollectedPaise: increment(upiDelta),
        bankTransferCollectedPaise: increment(bankDelta),
        otherCollectedPaise: increment(otherDelta),
        creditAmountPaise: increment(dueAmountDelta),
        lastUpdatedAt: serverTimestamp(),
      })
    }

    // 4. Adjust Monthly Stats
    if (monthlyStatsSnap.exists()) {
      tx.update(monthlyStatsRef, {
        totalSalesPaise: increment(netPayableDelta),
        cashCollectedPaise: increment(cashDelta),
        upiCollectedPaise: increment(upiDelta),
        bankTransferCollectedPaise: increment(bankDelta),
        otherCollectedPaise: increment(otherDelta),
        creditAmountPaise: increment(dueAmountDelta),
        lastUpdatedAt: serverTimestamp(),
      })
    }

    // 5. Adjust Global Stats
    if (globalStatsSnap.exists()) {
      tx.update(globalStatsRef, {
        totalOutstandingPaise: increment(dueAmountDelta),
        totalRevenuePaise: increment(netPayableDelta),
        lastUpdatedAt: serverTimestamp(),
      })
    } else {
      tx.set(globalStatsRef, {
        totalOutstandingPaise: dueAmountDelta,
        totalRevenuePaise: netPayableDelta,
        lastUpdatedAt: serverTimestamp(),
      })
    }

    return {
      ...oldBill,
      items: input.calculation.items,
      totalProductAmountPaise: input.calculation.totalProductAmountPaise,
      totalItemDiscountPaise: input.calculation.totalItemDiscountPaise,
      subtotalAfterItemDiscountPaise: input.calculation.subtotalAfterItemDiscountPaise,
      overallDiscountPct: input.calculation.overallDiscountPct,
      overallDiscountPaise: input.calculation.overallDiscountPaise,
      totalDiscountPaise: input.calculation.totalDiscountPaise,
      roundOffPaise: input.calculation.roundOffPaise,
      netPayableAmountPaise: newNetPayable,
      paymentStatus: input.paymentStatus,
      amountPaidPaise: input.amountPaidPaise,
      dueAmountPaise: newDueAmount,
      paymentModes: input.paymentModes,
    } as Bill
  })
}
