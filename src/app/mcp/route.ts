import { clerkInstrumentHandler, isClerkAuthInfo } from "@clerk/mcp-tools/next";
import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { mcpAuthOptions } from "@/lib/mcp";
import { invoiceMetrics, toMcpInvoice } from "@/lib/mcp-view";
import { loadData } from "@/lib/server/data";
import { readDb } from "@/lib/server/db";
import type { Invoice } from "@/lib/types";

// Read-only by construction: only the tools below exist, none of them writes,
// and readDb() uses a "D1 Read" token, so Cloudflare refuses writes anyway.
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const STATUSES = ["draft", "sent", "paid", "overdue"] as const;
const id = z.string().trim().min(1).max(64);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use yyyy-MM-dd");

/** Today's date in India, where the business runs, not the server's UTC. */
function today(): Date {
  return new Date(`${new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })}T00:00`);
}

type Ctx = { http?: { authInfo?: Parameters<typeof isClerkAuthInfo>[0] } };
type Text = { content: { type: "text"; text: string }[]; isError?: boolean };

const text = (value: unknown, isError = false): Text => ({
  content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }],
  ...(isError && { isError }),
});

/** Checks who is calling, loads only what they may see, and keeps errors and data out of the reply. */
async function withInvoices(tool: string, ctx: Ctx, read: (invoices: Invoice[]) => Text): Promise<Text> {
  const authInfo = ctx.http?.authInfo;
  const userId = isClerkAuthInfo(authInfo) ? authInfo.extra.userId : undefined;
  if (!userId) {
    console.warn(JSON.stringify({ event: "mcp_denied", tool, userId: userId ?? null }));
    return text("Not allowed.", true);
  }
  console.info(JSON.stringify({ event: "mcp_tool", tool, userId }));
  try {
    // No verified emails: loadData then skips claimShares, its only write.
    const { invoices } = await loadData(readDb(), userId);
    return read(invoices);
  } catch (error) {
    console.error(JSON.stringify({ event: "mcp_error", tool, userId, error: String(error) }));
    return text("Couldn't read invoices right now. Try again shortly.", true);
  }
}

const handler = createMcpHandler(
  (server) => {
    server.registerTool(
      "list_invoices",
      {
        title: "List invoices",
        description:
          "Lists invoices, newest bill date first, with every field: number, brand, client, line items, taxes, totals, dates, payment method, reminders and status. `status` is what the app shows (a sent invoice past its due date is \"overdue\"). Bank account numbers are masked and logos left out.",
        inputSchema: z.object({
          status: z.array(z.enum(STATUSES)).max(4).optional().describe("Only these statuses"),
          brandId: id.optional(),
          client: z.string().trim().min(1).max(100).optional().describe("Part of the client's company or contact name"),
          currency: z.enum(["INR", "USD", "SGD"]).optional(),
          billedFrom: isoDate.optional(),
          billedTo: isoDate.optional(),
          limit: z.number().int().min(1).max(200).default(50),
          offset: z.number().int().min(0).max(100_000).default(0),
        }),
        annotations: READ_ONLY,
      },
      async (args, ctx) =>
        withInvoices("list_invoices", ctx, (invoices) => {
          const now = today();
          const needle = args.client?.toLowerCase();
          const rows = invoices
            .map((invoice) => toMcpInvoice(invoice, now))
            .filter(
              (i) =>
                (!args.status || args.status.includes(i.status)) &&
                (!args.brandId || i.brandId === args.brandId) &&
                (!args.currency || (i.currency ?? "INR") === args.currency) &&
                (!args.billedFrom || i.billDate >= args.billedFrom) &&
                (!args.billedTo || i.billDate <= args.billedTo) &&
                (!needle || `${i.client?.companyName} ${i.client?.name ?? ""}`.toLowerCase().includes(needle))
            )
            .sort((a, b) => (b.billDate ?? "").localeCompare(a.billDate ?? ""));
          return text({
            total: rows.length,
            offset: args.offset,
            invoices: rows.slice(args.offset, args.offset + args.limit),
          });
        })
    );

    server.registerTool(
      "get_invoice",
      {
        title: "Get one invoice",
        description: "One invoice with every field, by its id or its invoice number (e.g. PL-2026001).",
        inputSchema: z
          .object({ id: id.optional(), invoiceNumber: id.optional() })
          .refine((a) => a.id || a.invoiceNumber, "Give id or invoiceNumber"),
        annotations: READ_ONLY,
      },
      async (args, ctx) =>
        withInvoices("get_invoice", ctx, (invoices) => {
          const found = invoices.filter(
            (i) => (args.id && i.id === args.id) || (args.invoiceNumber && i.invoiceNumber === args.invoiceNumber)
          );
          if (found.length === 0) return text("No invoice with that id or number.", true);
          const now = today();
          // The same number can exist under two brands.
          return text(found.length === 1 ? toMcpInvoice(found[0], now) : found.map((i) => toMcpInvoice(i, now)));
        })
    );

    server.registerTool(
      "get_metrics",
      {
        title: "Revenue metrics",
        description:
          "For a month (default: this month, India time): money collected, invoiced, still outstanding (yet to reach the bank), not yet due, overdue with the oldest days late, all-time collected, collection rate and draft count. Totals are per currency, never converted.",
        inputSchema: z.object({
          month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use yyyy-MM").optional(),
          brandId: id.optional(),
        }),
        annotations: READ_ONLY,
      },
      async (args, ctx) =>
        withInvoices("get_metrics", ctx, (invoices) => {
          const now = today();
          const month = args.month ?? now.toLocaleDateString("en-CA").slice(0, 7);
          const scoped = args.brandId ? invoices.filter((i) => i.brandId === args.brandId) : invoices;
          return text(invoiceMetrics(scoped, month, now));
        })
    );
  },
  { serverInfo: { name: "invoicejunkie", version: "1.0.0" } }
);

const authedHandler = clerkInstrumentHandler(handler, mcpAuthOptions);

export { authedHandler as GET, authedHandler as POST, authedHandler as DELETE };
