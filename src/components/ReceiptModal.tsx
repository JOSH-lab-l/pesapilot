import React, { useState } from 'react';
import { Check, Copy, Printer, X } from 'lucide-react';
import type { BusinessProfile, Sale, SaleItem } from '../types/models';
import { formatCurrency, formatDateTime, formatPaymentMethod } from '../utils/formatters';

interface ReceiptModalProps {
  sale: Sale;
  items: SaleItem[];
  business: BusinessProfile;
  receiptFooter: string;
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  sale,
  items,
  business,
  receiptFooter,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const lines = [
      business.name.toUpperCase(),
      business.address ? business.address : '',
      business.phone ? `Tel: ${business.phone}` : '',
      '--------------------------------',
      `Receipt: ${sale.receiptNumber}`,
      `Date: ${formatDateTime(sale.createdAt)}`,
      `Customer: ${sale.customerName}`,
      `Payment: ${formatPaymentMethod(sale.paymentMethod)} (${sale.paymentStatus.toUpperCase()})`,
      '--------------------------------',
      ...items.map(
        (it) =>
          `${it.productName} x${it.quantity} @ ${formatCurrency(it.unitPrice, business.currency)} = ${formatCurrency(
            it.lineTotal,
            business.currency
          )}`
      ),
      '--------------------------------',
      `Subtotal: ${formatCurrency(sale.subtotal, business.currency)}`,
      ...(sale.discountAmount > 0
        ? [`Discount: -${formatCurrency(sale.discountAmount, business.currency)}`]
        : []),
      `TOTAL: ${formatCurrency(sale.totalAmount, business.currency)}`,
      `Paid: ${formatCurrency(sale.amountPaid, business.currency)}`,
      ...(sale.changeGiven > 0
        ? [`Change: ${formatCurrency(sale.changeGiven, business.currency)}`]
        : []),
      '',
      receiptFooter,
    ].filter(Boolean);

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]">
      <div className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-[#111B2E]">
        <div className="no-print flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Sale Receipt</h3>
            <p className="font-mono text-xs text-slate-500 dark:text-slate-400">{sale.receiptNumber}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-6">
          <div className="mx-auto max-w-xs border border-dashed border-slate-300 bg-white p-5 text-slate-800">
            <div className="text-center">
              <p className="font-display text-lg font-bold text-[#0F2544]">{business.name}</p>
              {business.tagline && <p className="text-xs text-slate-500">{business.tagline}</p>}
              {business.address && <p className="mt-1 text-xs text-slate-600">{business.address}</p>}
              {business.phone && <p className="text-xs text-slate-600">Tel: {business.phone}</p>}
              {business.taxId && <p className="text-xs text-slate-500">TIN: {business.taxId}</p>}
            </div>

            <div className="my-4 border-t border-dashed border-slate-300 pt-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Receipt #</span>
                <span className="font-mono font-medium text-slate-900">{sale.receiptNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Date</span>
                <span className="tabular-nums text-slate-800">{formatDateTime(sale.createdAt)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Customer</span>
                <span className="text-slate-800">{sale.customerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Cashier</span>
                <span className="text-slate-800">{sale.cashierName || 'Staff'}</span>
              </div>
            </div>

            <div className="border-t border-b border-dashed border-slate-300 py-3">
              <div className="mb-2 flex justify-between text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <span>Item</span>
                <span>Total</span>
              </div>
              <div className="space-y-2 text-xs">
                {items.map((item) => (
                  <div key={item.id} className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900">{item.productName}</p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {item.quantity} {item.unit} × {formatCurrency(item.unitPrice, business.currency)}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono font-medium text-slate-900 tabular-nums">
                      {formatCurrency(item.lineTotal, business.currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-3 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">
                  {formatCurrency(sale.subtotal, business.currency)}
                </span>
              </div>
              {sale.discountAmount > 0 && (
                <div className="flex justify-between text-teal-700">
                  <span>
                    Discount{' '}
                    {sale.discountType === 'percent' ? `(${sale.discountValue}%)` : ''}
                  </span>
                  <span className="font-mono tabular-nums">
                    -{formatCurrency(sale.discountAmount, business.currency)}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-[#0F2544]">
                <span>Total</span>
                <span className="font-mono tabular-nums">
                  {formatCurrency(sale.totalAmount, business.currency)}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Method</span>
                <span>{formatPaymentMethod(sale.paymentMethod)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Amount Paid</span>
                <span className="font-mono tabular-nums">
                  {formatCurrency(sale.amountPaid, business.currency)}
                </span>
              </div>
              {sale.changeGiven > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Change</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(sale.changeGiven, business.currency)}
                  </span>
                </div>
              )}
            </div>

            {receiptFooter && (
              <p className="mt-5 border-t border-dashed border-slate-300 pt-3 text-center text-[11px] leading-relaxed text-slate-500">
                {receiptFooter}
              </p>
            )}
          </div>
        </div>

        <div className="no-print flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-[#0E1729]">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy Text'}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] px-4 py-2 text-xs font-medium text-white hover:bg-[#16335c] dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Receipt
          </button>
        </div>
      </div>
    </div>
  );
};
