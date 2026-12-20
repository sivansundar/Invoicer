import { describe, expect, it } from "vitest";
import { invoiceMetrics, maskAccount, toMcpInvoice } from "./mcp-view";
import type { Invoice } from "./types";

const today = new Date(2026, 11, 20); // 20 Dec 2026

function inv(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: "1",
    invoiceNumber: "PL-1",
    brandId: "b1",
    currency: "INR",
    status: "paid",
    billDate: "2026-12-01",
    dueDate: "2026-12-15",
    client: { companyName: "Acme", address: "" },
    items: [],
    subtotal: 0,
    totalTax: 0,
    total: 100,
    createdAt: "",
    updatedAt: "",
    brandSnapshot: {
      logo: "data:image/png;base64,AAAA",
      bankDetails: { accountName: "PEAKAF", accountNumber: "1234 5678 9012", bankName: "HDFC", ifscCode: "HDFC0001" },
      achDetails: { accountName: "PEAKAF", accountNumber: "987654321", routingNumber: "021000021", bankName: "Wise" },
    } as Invoice["brandSnapshot"],
    clientId: null,
    reminders: [],
    followupsPaused: false,
    ...overrides,
  };
}

describe("maskAccount", () => {
  it("keeps only the last four digits", () => {
    expect(maskAccount("1234 5678 9012")).toBe("••••9012");
    expect(maskAccount("123")).toBe("••••");
    expect(maskAccount(undefined)).toBeUndefined();
  });
});

describe("toMcpInvoice", () => {
  it("masks account numbers, drops the logo and keeps every other field", () => {
    const out = toMcpInvoice(inv({ notes: "thanks" }), today);
    expect(out.brandSnapshot.bankDetails.accountNumber).toBe("••••9012");
    expect(out.brandSnapshot.achDetails?.accountNumber).toBe("••••4321");
    expect(out.brandSnapshot.achDetails?.routingNumber).toBe("021000021");
    expect(JSON.stringify(out)).not.toContain("base64");
    expect(JSON.stringify(out)).not.toContain("5678");
    expect(out.notes).toBe("thanks");
  });

  it("shows a late sent invoice as overdue, with days late", () => {
    const out = toMcpInvoice(inv({ status: "sent", dueDate: "2026-12-10" }), today);
    expect(out).toMatchObject({ status: "overdue", storedStatus: "sent", daysOverdue: 10 });
  });

  it("survives an invoice with no snapshot", () => {
    expect(() => toMcpInvoice(inv({ brandSnapshot: undefined as never }), today)).not.toThrow();
  });
});

describe("invoiceMetrics", () => {
  const invoices = [
    inv({ id: "a", status: "paid", paidOn: "2026-12-05", total: 1000 }),
    inv({ id: "b", status: "paid", paidOn: "2026-11-28", billDate: "2026-11-01", total: 500 }),
    inv({ id: "c", status: "paid", currency: "USD", paidOn: "2026-12-02", total: 200 }),
    inv({ id: "d", status: "sent", dueDate: "2026-12-30", total: 300 }),
    inv({ id: "e", status: "sent", dueDate: "2026-12-01", total: 400 }),
    inv({ id: "f", status: "draft", total: 9999 }),
  ];
  const m = invoiceMetrics(invoices, "2026-12", today);

  it("collects by payment month, per currency", () => {
    expect(m.collectedInMonth).toEqual([
      { currency: "INR", total: 1000, count: 1 },
      { currency: "USD", total: 200, count: 1 },
    ]);
  });

  it("splits outstanding into not yet due and overdue", () => {
    expect(m.outstanding).toEqual([{ currency: "INR", total: 700, count: 2 }]);
    expect(m.notYetDue).toEqual([{ currency: "INR", total: 300, count: 1 }]);
    expect(m.overdue).toEqual({ totals: [{ currency: "INR", total: 400, count: 1 }], oldestDaysLate: 19 });
  });

  it("leaves drafts out of invoiced and the collection rate", () => {
    expect(m.invoicedInMonth.find((t) => t.currency === "INR")?.total).toBe(1700);
    expect(m.collectionRate).toEqual({ rate: 60, paid: 3, issued: 5 });
    expect(m.drafts).toBe(1);
  });
});

