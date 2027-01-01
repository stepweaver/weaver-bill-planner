import { evaluateReminders, type ReminderBill, type ReminderIncome } from "./reminders";
import { isSettledRecord } from "./dashboard-bills";
import { isActivelyFloated, isoDateOnly } from "./bill-utils";
import { buildPaymentPlan, pendingObligationCents, selectableObligationCents, type PlanBill } from "./payment-plan";
import { LEDGER_TIME_ZONE } from "./ledger-time";

export type BriefingBill = ReminderBill & PlanBill & { paymentUrl?: string | null };
export interface BriefingMessage { subject: string; html: string; text: string }
const currency = (cents: number) => new Intl.NumberFormat("en-US", {style:"currency", currency:"USD"}).format(cents / 100);
export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, char => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[char]!));
}
export function isBriefingHour(now: Date): boolean {
  return new Intl.DateTimeFormat("en-US", {timeZone: LEDGER_TIME_ZONE, hour:"2-digit", hourCycle:"h23"}).format(now) === "09";
}
export function briefingKey(ledgerId: number, today: string) {
  return `ledger-email/${ledgerId}/${today}`;
}
export function safeHttpsUrl(raw: string | null | undefined): string | null {
  try {
    const url = new URL(raw ?? "");
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
export function billReviewUrl(origin: string, month: string, id: number): string {
  if (!/^\d{4}-\d{2}$/.test(month) || !Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid bill reference");
  return new URL(`/months/${month}?bill=${id}#bill-row-${id}`, origin).href;
}
export function buildEmailBriefing(input: {
  todayIso: string; workspaceMonthKey: string | null; bills: BriefingBill[];
  income: ReminderIncome[]; paydayAcknowledged: boolean; origin: string;
}): BriefingMessage | null {
  const reminders = evaluateReminders({...input, slot:"morning"});
  const bills = [...new Map(input.bills.map(b => [b.id,b])).values()].filter(b => !isSettledRecord(b));
  const plan = buildPaymentPlan({bills, paydayEvents:input.income.filter(event => isoDateOnly(event.expectedDate) !== input.todayIso), todayIso:input.todayIso, availableBalance:null});
  if (!reminders.shouldNotify) return null;
  const attention = new Set([...reminders.upcomingBillIds,...reminders.dueBillIds,...reminders.overdueBillIds,...reminders.resurfacedBillIds]);
  const defaultIds = new Set(plan.defaultSelectedIds);
  // Include upcoming items in the funding window as well as explicit reminders.
  // Pending is reconciled, never represented as a second payment to make.
  const relevant = bills.filter(b => b.status === "pending" ||
    (b.status === "scheduled" && !isActivelyFloated(b,input.todayIso) && (attention.has(b.id) || defaultIds.has(b.id))))
    .sort((a,b) => (isoDateOnly(a.dueDate) ?? "9999").localeCompare(isoDateOnly(b.dueDate) ?? "9999") || a.id-b.id);
  const month = input.workspaceMonthKey;
  const workspace = new URL(month ? `/months/${month}` : "/months", input.origin).href;
  const next = plan.nextPayday;
  const summary = "Selected before next pay: " + currency(plan.selectedCents) + " · Sent, not cleared: " + currency(plan.pendingCents);
  const payday = reminders.paydayNames.length ? "Payday: " + reminders.paydayNames.join(", ") + ". Verify the deposit." : "";
  const nextLine = next ? "Next payday: " + next.date + " · " + next.name : "No future payday recorded.";
  const lines = relevant.map(b => {
    const due = isoDateOnly(b.dueDate);
    const target = isoDateOnly(b.floatTargetDate);
    const label = b.status === "pending" ? "Sent · reconcile" : due && due < input.todayIso ? "Overdue" : due === input.todayIso ? "Due today" : target === input.todayIso ? "Float returned" : "Upcoming";
    const amount = b.plannedAmount == null && b.invoiceAmount == null && b.amountPaid == null ? "Amount needed" :
      currency(b.status === "pending" ? pendingObligationCents(b) : selectableObligationCents(b,input.todayIso));
    const review = billReviewUrl(input.origin, b.ownerMonthKey, b.id);
    const pay = b.status === "scheduled" ? safeHttpsUrl(b.paymentUrl) : null;
    return {name:b.name, label, amount, due:due ?? "Not set", review, pay};
  });
  const subject = "λledger | " + (reminders.paydayNames.length ? "Payday briefing" : "Bills need attention");
  const text = [subject,input.todayIso,payday,summary,nextLine,...lines.map(l => `${l.name} — ${l.amount} · ${l.label} · Due ${l.due}\nReview: ${l.review}${l.pay ? "\nPayment site: "+l.pay : ""}`), "Open worksheet: "+workspace].filter(Boolean).join("\n\n");
  const e = escapeHtml;
  const html = `<!doctype html><html><body style="margin:0;background:#eef2ee;font:16px Arial,sans-serif;color:#17251e"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:10px"><tr><td style="padding:22px;background:#15271e;color:#fff"><strong style="color:#9af1ae;font-size:22px">λledger</strong><h1 style="font-size:22px;margin:12px 0 0">Financial briefing</h1><p style="margin:8px 0 0">${e(input.todayIso)}</p></td></tr><tr><td style="padding:22px">${payday ? `<p><strong>${e(payday)}</strong></p>` : ""}<p style="font-weight:bold">${e(summary)}</p><p>${e(nextLine)}</p>${lines.map(l => `<div style="border-top:1px solid #d6dfd8;padding:14px 0"><strong>${e(l.name)} · ${e(l.amount)}</strong><p style="margin:6px 0;color:#43574b">${e(l.label)} · Due ${e(l.due)}</p><a href="${e(l.review)}" style="color:#166534">Review / update bill</a>${l.pay ? ` &nbsp; <a href="${e(l.pay)}" style="color:#166534">Payment site</a>` : ""}</div>`).join("")}<p><a href="${e(workspace)}" style="display:inline-block;background:#166534;color:white;text-decoration:none;padding:12px 20px;border-radius:5px">Open worksheet</a></p><p style="font-size:13px;color:#43574b">Review current amounts and confirm changes in λledger. Links never change a payment state.</p></td></tr></table></td></tr></table></body></html>`;
  return {subject, html, text};
}

export interface EmailConfig { apiKey: string; from: string; to: string; origin: string; ledgerSlug: string }
export function readEmailConfig(env: Record<string, string | undefined>): EmailConfig | null {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.LEDGER_EMAIL_FROM?.trim();
  const to = env.LEDGER_EMAIL_TO?.trim();
  const origin = safeHttpsUrl(env.LEDGER_EMAIL_ORIGIN);
  const ledgerSlug = env.LEDGER_EMAIL_LEDGER_SLUG?.trim();
  if (!apiKey || !from || !to || !/^[^\s,@]+@[^\s,@]+\.[^\s,@]+$/.test(to) || !origin || !ledgerSlug) return null;
  return { apiKey, from, to, origin: new URL(origin).origin, ledgerSlug };
}

/** Explicit injection allows transport tests without contacting Resend. */
export async function sendBriefing(apiKey: string, key: string, payload: string, transport: typeof fetch = fetch): Promise<boolean> {
  const result = await transport("https://api.resend.com/emails", {
    method:"POST", headers:{"Authorization":`Bearer ${apiKey}`,"Content-Type":"application/json","Idempotency-Key":key},
    body:payload, signal:AbortSignal.timeout(20_000),
  });
  return result.ok;
}
