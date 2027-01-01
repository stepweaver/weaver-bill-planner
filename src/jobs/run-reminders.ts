import { and, eq, inArray, lt, or, sql } from "drizzle-orm";
import { db } from "../db";
import { billInstances, billTemplates, incomeEvents, ledgers, months, emailBriefingDeliveries, paydayAcknowledgments } from "../db/schema";
import { ledgerTodayIso } from "../lib/ledger-time";
import { buildEmailBriefing, briefingKey, isBriefingHour, readEmailConfig, sendBriefing } from "../lib/email-briefing";
import { MAX_DELIVERY_ATTEMPTS } from "../lib/reminders";

export async function runReminders(options: {dryRun: boolean}): Promise<number> {
  const now = new Date();
  const today = ledgerTodayIso(now);
  const monthKey = today.slice(0,7);
  if (!options.dryRun && !isBriefingHour(now)) {
    console.log("Email skipped: outside Indianapolis 9 AM hour.");
    return 0;
  }
  const config = readEmailConfig(process.env);
  if (!config) {
    console.error("Email briefing configuration is incomplete; no email sent.");
    return 1;
  }
  try {
    // Explicit slug and one recipient; never broadcast household data across ledgers.
    const [ledger] = await db.select({id:ledgers.id}).from(ledgers).where(and(eq(ledgers.isDefault,true),eq(ledgers.slug,config.ledgerSlug))).limit(1);
    if (!ledger) throw new Error("Configured default ledger not found");
    const [workspace, bills, income, acks] = await Promise.all([
      db.select({monthKey:months.monthKey}).from(months).where(and(eq(months.ledgerId,ledger.id),eq(months.monthKey,monthKey))).limit(1),
      db.select({
        id:billInstances.id,name:billInstances.name,dueDate:billInstances.dueDate,status:billInstances.status,
        plannedAmount:billInstances.plannedAmount,invoiceAmount:billInstances.invoiceAmount,amountPaid:billInstances.amountPaid,
        floatTargetDate:billInstances.floatTargetDate,ownerMonthKey:months.monthKey,
        paymentUrl:sql<string | null>`coalesce(${billInstances.paymentUrl}, ${billTemplates.defaultPaymentUrl})`,
      }).from(billInstances).innerJoin(months,eq(billInstances.monthId,months.id))
        .leftJoin(billTemplates,and(eq(billInstances.templateId,billTemplates.id),eq(billTemplates.ledgerId,ledger.id)))
        .where(and(eq(months.ledgerId,ledger.id),inArray(billInstances.status,["scheduled","pending"]))),
      db.select({id:incomeEvents.id,name:incomeEvents.name,expectedDate:incomeEvents.expectedDate,status:incomeEvents.status})
        .from(incomeEvents).innerJoin(months,eq(incomeEvents.monthId,months.id)).where(eq(months.ledgerId,ledger.id)),
      db.select({id:paydayAcknowledgments.id}).from(paydayAcknowledgments).where(and(eq(paydayAcknowledgments.ledgerId,ledger.id),eq(paydayAcknowledgments.paydayDate,today))).limit(1),
    ]);
    const message = buildEmailBriefing({todayIso:today,workspaceMonthKey:workspace[0]?.monthKey ?? null,bills,income,paydayAcknowledged:acks.length>0,origin:config.origin});
    // Never claim, write, or contact provider during a dry run; no sensitive amounts in logs.
    if (options.dryRun) {
      console.log(JSON.stringify({dryRun:true,today,shouldNotify:!!message,ledgerId:ledger.id}));
      return 0;
    }
    const match = and(eq(emailBriefingDeliveries.ledgerId,ledger.id),eq(emailBriefingDeliveries.briefingDate,today));
    if (message) await db.insert(emailBriefingDeliveries).values({
      ledgerId:ledger.id,briefingDate:today,payload:JSON.stringify({from:config.from,to:[config.to],...message}),
    }).onConflictDoNothing({target:[emailBriefingDeliveries.ledgerId,emailBriefingDeliveries.briefingDate]});
    // Atomically claim the frozen payload. A crashed send can retry the identical
    // body/key inside Resend's 24-hour idempotency window, only on this date.
    const [claim] = await db.update(emailBriefingDeliveries).set({
      status:"sending",attemptCount:sql`${emailBriefingDeliveries.attemptCount}+1`,updatedAt:new Date(),
    }).where(and(match,lt(emailBriefingDeliveries.attemptCount,MAX_DELIVERY_ATTEMPTS),
      or(inArray(emailBriefingDeliveries.status,["pending","failed"]),
        and(eq(emailBriefingDeliveries.status,"sending"),lt(emailBriefingDeliveries.updatedAt,sql`now() - interval '5 minutes'`)))))
      .returning({id:emailBriefingDeliveries.id,payload:emailBriefingDeliveries.payload,attempt:emailBriefingDeliveries.attemptCount});
    if (!claim) { console.log("No new email briefing to deliver."); return 0; }
    // Never redirect a retry to a different recipient or sender after config changes.
    const payload = JSON.parse(claim.payload);
    let sent = false;
    try {
      if (payload.from === config.from && payload.to?.length === 1 && payload.to[0] === config.to) {
        sent = await sendBriefing(config.apiKey,briefingKey(ledger.id,today),claim.payload);
      }
    } catch { /* no private provider response or payload in logs */ }
    await db.update(emailBriefingDeliveries).set({
      status:sent ? "sent" : "failed",sentAt:sent ? new Date() : null,updatedAt:new Date(),
      // Keep the frozen payload only while retrying. Successful records retain deduplication.
      ...(sent ? {payload:""} : {}),
    }).where(and(eq(emailBriefingDeliveries.id,claim.id),eq(emailBriefingDeliveries.attemptCount,claim.attempt)));
    console.log(sent ? "Email briefing sent." : "Email briefing failed.");
    return sent ? 0 : 1;
  } catch { console.error("Email briefing job failed; check configuration and schema."); return 1; }
}
