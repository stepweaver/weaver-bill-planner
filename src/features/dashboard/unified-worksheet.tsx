"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AddBillButton } from "@/features/bills/add-bill-button";
import { AddIncomeButton } from "@/features/income/add-income-button";
import { IncomeRow } from "@/features/income/income-row";
import { buildPaymentPlan } from "@/lib/payment-plan";
import { buildWorksheet } from "@/lib/worksheet";
import { paycheckGroupMoney, projectGroupRemainder, sumObligationCents } from "@/lib/dashboard-bills";
import { suggestNextFloatPayPeriod } from "@/lib/float-pay-period";
import { orderNowBills } from "@/lib/bill-priority";
import { paycheckRowBorderClass } from "@/lib/paycheck-window-styles";
import type { PaycheckWindow } from "@/lib/paycheck-windows";
import type { PaydayEventRow, PlanningSnapshotPayload } from "@/features/months/actions";
import { ActionableBillRow } from "./actionable-bill-row";
import { AvailableBalanceEditor, formatBankBalance } from "./available-balance";
import { formatCents, formatShortDate } from "./format";
import type { DashboardBill, DashboardIncome } from "./types";

export function UnifiedWorksheet({ monthKey, monthId, bills, income, windows, todayIso, paydayEvents, snapshot }: {
  monthKey: string; monthId: number; bills: DashboardBill[]; income: DashboardIncome[];
  windows: PaycheckWindow[]; todayIso: string; paydayEvents: PaydayEventRow[];
  snapshot: PlanningSnapshotPayload;
}) {
  const [editingBalance, setEditingBalance] = useState(false);
  const signature = JSON.stringify([monthKey, todayIso, bills.map(b => [b.id, b.status, b.plannedAmount, b.invoiceAmount, b.amountPaid, b.dueDate, b.floatTargetDate]), paydayEvents]);
  const [selection, setSelection] = useState<{signature: string; ids: number[]}>({signature: "", ids: []});
  const plan = buildPaymentPlan({ bills, paydayEvents, availableBalance: snapshot.availableBalance, todayIso,
    ...(selection.signature === signature ? {selectedIds: selection.ids} : {}) });
  const grouped = buildWorksheet(bills, windows, todayIso, income);
  const params = useSearchParams();
  const target = Number(params.get("bill"));
  const historyTarget = grouped.history.some(b => b.id === target);
  useEffect(() => {
    if (!target) return;
    const element = document.getElementById("bill-row-" + target);
    if (element) element.scrollIntoView({block: "center"});
  }, [target, historyTarget]);
  const selected = new Set(plan.selectedIds);
  const row = (bill: DashboardBill) => <ActionableBillRow key={bill.id} bill={bill}
    viewingMonthKey={monthKey} todayIso={todayIso} windows={bill.ownerMonthKey === monthKey ? windows : []}
    selected={selected.has(bill.id)} selectable={snapshot.operational}
    onSelect={checked => setSelection({signature, ids: checked ? [...plan.selectedIds, bill.id] : plan.selectedIds.filter(id => id !== bill.id)})}
    floatSuggestion={suggestNextFloatPayPeriod({todayIso, dueDate: bill.dueDate, paydayEvents})}/>;
  const rows = (items: DashboardBill[]) => <ul className="divide-y divide-border/60">{orderNowBills(items, todayIso, monthKey).map(row)}</ul>;
  return <div className="space-y-3">
    {snapshot.operational ? <section aria-label="Bank balance and selected payments" className="rounded-md border p-3">
      <div className="grid grid-cols-2 gap-3">
        <div><div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">Bank balance
          <button type="button" className="text-primary underline" onClick={() => setEditingBalance(v => !v)}>{editingBalance ? "Cancel" : "Update"}</button></div>
          <p className="text-xl font-semibold tabular-nums">{formatBankBalance(snapshot.availableBalance)}</p></div>
        <div><p className="text-xs text-muted-foreground">Left after selected</p><p className={`text-xl font-semibold tabular-nums ${(plan.leftAfterSelectedCents ?? 0) < 0 ? "text-rose-500" : "text-primary"}`}>{plan.leftAfterSelectedCents == null ? "—" : formatCents(plan.leftAfterSelectedCents)}</p></div>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>Selected: <strong className="text-foreground">{formatCents(plan.selectedCents)}</strong></span>
        <span>Sent, not cleared: <strong className="text-foreground">{formatCents(plan.pendingCents)}</strong></span>
        <span>Next pay: {plan.nextPayday ? formatShortDate(plan.nextPayday.date) + " · " + plan.nextPayday.name : "Not recorded"}</span>
        <button className="text-primary underline" onClick={() => setSelection({signature, ids: []})}>Clear selection</button>
        <button className="text-primary underline" onClick={() => setSelection({signature, ids: plan.defaultSelectedIds})}>Select due before pay</button>
      </div>
      {editingBalance || snapshot.availableBalance == null ? <div className="mt-2"><AvailableBalanceEditor monthKey={monthKey} balance={snapshot.availableBalance} updatedAt={snapshot.availableBalanceUpdatedAt} onClose={() => setEditingBalance(false)}/></div> : null}
    </section> : snapshot.liveMonth ? <Link className="text-sm text-primary underline" href={snapshot.liveMonth.href}>Open {snapshot.liveMonth.label} for current balance</Link> : null}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-base font-semibold">Worksheet</h2>
      <div className="flex gap-2"><AddBillButton monthId={monthId} monthKey={monthKey} windows={windows}/><AddIncomeButton monthId={monthId} monthKey={monthKey}/></div>
    </div>
    {grouped.unassigned.length ? <section className="rounded-md border" aria-label="Unassigned and carryover">
      <header className="flex justify-between gap-2 bg-muted/40 px-3 py-2 text-sm font-semibold"><span>Unassigned / older bills</span><span>{formatCents(sumObligationCents(grouped.unassigned))}</span></header>{rows(grouped.unassigned)}
    </section> : null}
    {grouped.periods.map(period => {
      const money = paycheckGroupMoney(income, period.incomeEventId);
      const projected = projectGroupRemainder(money, period.commitmentCents);
      const members = income.filter(e => money.memberIds.includes(e.id));
      const date = members[0]?.expectedDate;
      const color = windows.find(w => w.key === "income-" + period.incomeEventId)?.colorKey;
      return <section key={period.incomeEventId} className="rounded-md border" id={"paycheck-" + period.incomeEventId}>
        <header className={`rounded-t-md bg-muted/40 px-3 py-2 ${paycheckRowBorderClass(color)}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="text-sm font-semibold">{date ? formatShortDate(date) + " · " : ""}{period.label}</h3><span className="text-xs tabular-nums">Bills {formatCents(period.commitmentCents)} · <strong>{projected.basis === "scheduled" ? "Est. left" : "Plan left"} {projected.remainderCents == null ? "—" : formatCents(projected.remainderCents)}</strong></span></div>
          <ul className="mt-1">{members.map(event => <IncomeRow key={event.id} event={event} monthKey={monthKey} as="compact"/>)}</ul>
        </header>
        {period.before.length ? <><p className="bg-muted/20 px-3 py-1 text-xs font-medium">Before this paycheck</p>{rows(period.before)}</> : null}
        {rows([...period.covered, ...period.floated])}
        {!period.before.length && !period.covered.length && !period.floated.length ? <p className="px-3 py-2 text-xs text-muted-foreground">No open bills</p> : null}
        {period.floated.length ? <p className="px-3 py-1 text-xs text-muted-foreground">Floated amounts are not included in plan totals.</p> : null}
      </section>;
    })}
    {grouped.floated.length ? <section className="rounded-md border"><h3 className="bg-muted/40 px-3 py-2 text-sm font-semibold">Floated · outside recorded pay periods</h3>{rows(grouped.floated)}</section> : null}
    <details open={historyTarget || params.get("view") === "history" ? true : undefined} className="rounded-md border">
      <summary className="cursor-pointer px-3 py-2 text-sm font-semibold">Payment history · {grouped.history.length} completed</summary>
      {rows(grouped.history)}
    </details>
  </div>;
}
