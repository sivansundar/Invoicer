# Read-only MCP server

`https://invoicejunkie.com/mcp` lets Claude read your invoices and revenue metrics. It cannot create, change or delete anything.

## Tools

| Tool | Returns |
|---|---|
| `list_invoices` | Invoices with every field, newest first. Filters: status, brand, client, currency, bill-date range; `limit` up to 200 with `offset`. |
| `get_invoice` | One invoice by id or invoice number. |
| `get_metrics` | For a month (default this month, India time): collected, invoiced, outstanding (yet to reach the bank), not yet due, overdue and oldest days late, all-time collected, collection rate, drafts. Per currency, never converted. Optional brand filter. |

`status` is what the app shows: a sent invoice past its due date reads `overdue` (`storedStatus` keeps the saved value). Collection rate uses the dashboard's definition: paid ÷ non-draft invoices, by count.

## Security

- **Read-only three ways:** only read tools exist; they never call a write; and they use a separate Cloudflare token with only **D1 Read**, so Cloudflare refuses writes even if code tried.
- **Sign-in:** Clerk OAuth. Every request, even listing tools, needs a valid token issued by your Clerk instance for this exact URL (signature, expiry, audience and `profile` scope are checked). The instance is invitation-only.
- **Who can use it:** anyone with an InvoiceJunkie account. Sign-up is invitation-only, so that is everyone you have invited.
- **Each user sees only their own data:** queries are filtered to the signed-in user (plus brands shared with them, as in the app). No free-form SQL; every input is validated with bounds.
- **Less data out:** bank and ACH account numbers show only the last 4 digits; logos are left out.
- **Audit:** each call logs `mcp_tool` / `mcp_denied` / `mcp_error` with the user id to Vercel logs (no invoice data), and Clerk records MCP calls in its dashboard. Errors never return internals.

## Setup

1. **Read-only Cloudflare token.** dash.cloudflare.com → My Profile → API Tokens → Create Token → Custom. Permission: *Account → D1 → Read*, account resources: the InvoiceJunkie account only. Set an expiry if you want rotation.
2. **Check it can't write.** Expect error 10000 (not allowed); this touches no rows even if it were allowed:
   ```bash
   curl -s -X POST "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/d1/database/$CLOUDFLARE_DATABASE_ID/query" -H "Authorization: Bearer $READ_TOKEN" --json '{"sql":"UPDATE invoices SET status = status WHERE 0"}'
   ```
3. **Clerk (production instance).** Dashboard → OAuth applications → Settings → Client onboarding → turn on **Publish DCR support** (Claude registers itself this way).
4. **Vercel env (Production, mark sensitive):**
   - `CLOUDFLARE_D1_READ_TOKEN` = the token from step 1
   - `MCP_RESOURCE_URL` = `https://invoicejunkie.com/mcp` (must be the exact URL you give Claude)
5. **Deploy**, then in Claude: Settings → Connectors → Add custom connector → `https://invoicejunkie.com/mcp` → sign in with your InvoiceJunkie email.

## Revoking access

Revoke the user's OAuth grant in Clerk, or remove the user from Clerk to block them from the app and the MCP. Rotate `CLOUDFLARE_D1_READ_TOKEN` in Cloudflare if it may have leaked.
