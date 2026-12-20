import type { Invoice, InvoiceStatus } from "./types";
import { collectionRate, daysLate, effectiveStatus, oldestDaysLate } from "./dashboard";
import { summarize, type CurrencyTotal } from "./reports";

/** "••••4821": enough to tell accounts apart, not enough to pay into or misuse. */
export function maskAccount(value: string | undefined): string | undefined {
  if (!value) return value;
  const digits = value.replace(/\s/g, "");
  return digits.length <= 4 ? "••••" : `••••${digits.slice(-4)}`;
}

export type McpInvoice = Omit<Invoice, "status"> & {
  /** What the app shows: a sent invoice past its due date reads "overdue". */
  status: InvoiceStatus;
  storedStatus: InvoiceStatus;
  daysOverdue: number;
};

/**
 * Every field of the invoice as the MCP returns it: the derived status the
 * app shows, account numbers masked, and the brand logo (a large base64
 * image) left out.
 */
export function toMcpInvoice(invoice: Invoice, today: Date): McpInvoice {
  const status = effectiveStatus(invoice, today);
  const snapshot = { ...invoice.brandSnapshot };
  delete snapshot.logo;
  return {
    ...invoice,
    status,
    storedStatus: invoice.status,
    daysOverdue: status === "overdue" ? daysLate(invoice, today) : 0,
    brandSnapshot: {
      ...snapshot,
      bankDetails: snapshot.bankDetails && {
        ...snapshot.bankDetails,
        accountNumber: maskAccount(snapshot.bankDetails.accountNumber) ?? "",
      },
      achDetails: snapshot.achDetails && {
        ...snapshot.achDetails,
        accountNumber: maskAccount(snapshot.achDetails.accountNumber) ?? "",
      },
    },
  };
}

export interface InvoiceMetrics {
  month: string;
  asOf: string;
  note: string;
  /** Paid invoices whose payment landed in `month` (paidOn, else billDate, as the dashboard chart counts it). */
  collectedInMonth: CurrencyTotal[];
  /** Non-draft invoices billed in `month`. */
  invoicedInMonth: CurrencyTotal[];
  /** Sent or overdue: money still to reach the bank. */
  outstanding: CurrencyTotal[];
  /** Outstanding and not yet due. */
  notYetDue: CurrencyTotal[];
  overdue: { totals: CurrencyTotal[]; oldestDaysLate: number };
  collectedAllTime: CurrencyTotal[];
  /** Same definition as the dashboard card: paid ÷ non-draft invoices, by count. */
  collectionRate: { rate: number; paid: number; issued: number };
  drafts: number;
}

export function invoiceMetrics(invoices: Invoice[], month: string, today: Date): InvoiceMetrics {
  const rows = invoices.map((invoice) => ({ invoice, status: effectiveStatus(invoice, today) }));
  const pick = (keep: (r: (typeof rows)[number]) => boolean) => rows.filter(keep).map((r) => r.invoice);
  const totals = (list: Invoice[]) => summarize(list).totalsByCurrency;
  const overdue = pick((r) => r.status === "overdue");

  return {
    month,
    asOf: today.toDateString(),
    note: "Totals are per currency and never added across currencies.",
    collectedInMonth: totals(
      pick((r) => r.status === "paid" && (r.invoice.paidOn ?? r.invoice.billDate ?? "").startsWith(month))
    ),
    invoicedInMonth: totals(pick((r) => r.status !== "draft" && (r.invoice.billDate ?? "").startsWith(month))),
    outstanding: totals(pick((r) => r.status === "sent" || r.status === "overdue")),
    notYetDue: totals(pick((r) => r.status === "sent")),
    overdue: { totals: totals(overdue), oldestDaysLate: oldestDaysLate(overdue, today) },
    collectedAllTime: totals(pick((r) => r.status === "paid")),
    collectionRate: collectionRate(invoices),
    drafts: rows.filter((r) => r.status === "draft").length,
  };
}

