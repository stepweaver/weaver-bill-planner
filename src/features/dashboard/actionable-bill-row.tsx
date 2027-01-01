"use client";

import { useState } from "react";
import { ExternalLink, Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import {
  BillForm,
  billEditorHeaderClassName,
  billEditorHeaderStyle,
  billEditorSheetClassName,
} from "@/features/bills/bill-form";
import { floatBill, undoFloatBill, updateBillPaymentState } from "@/features/bills/actions";
import { getEffectivePlannedAmount, isActivelyFloated, isoDateOnly } from "@/lib/bill-utils";
import { addLedgerDays } from "@/lib/ledger-date-math";
import type { FloatPayPeriodSuggestion } from "@/lib/float-pay-period";
import { isOverdueActionBill, isPriorityCarryover } from "@/lib/bill-priority";
import { daysUntilLedgerDate } from "@/lib/ledger-date-math";
import { isSettledRecord } from "@/lib/dashboard-bills";
import { pendingObligationCents, selectableObligationCents } from "@/lib/payment-plan";
import { cn } from "@/lib/utils";
import type { PaycheckWindow } from "@/lib/paycheck-windows";
import { formatMoney, formatShortDate } from "./format";
import type { DashboardBill } from "./types";

export function ActionableBillRow({
  bill,
  selected,
  onSelect,
  windows,
  floatSuggestion,
  viewingMonthKey,
  todayIso,
  selectable = true,
}: {
  bill: DashboardBill;
  selected: boolean;
  onSelect: (selected: boolean) => void;
  windows: PaycheckWindow[];
  floatSuggestion: FloatPayPeriodSuggestion | null;
  viewingMonthKey: string;
  todayIso: string;
  selectable?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [chooseFloatDate, setChooseFloatDate] = useState(false);
  const [manualFloatDate, setManualFloatDate] = useState("");
  const [editingRecurring, setEditingRecurring] = useState(bill.isRecurring !== false);
  const pending = bill.status === "pending";
  const overdue = isOverdueActionBill(bill, todayIso) && !isSettledRecord(bill);
  const priority = isPriorityCarryover(bill, todayIso, viewingMonthKey) && !isSettledRecord(bill);
  const daysLate = daysUntilLedgerDate(isoDateOnly(bill.dueDate) ?? "", todayIso);
  const settled = isSettledRecord(bill);
  const floated = isActivelyFloated(bill, todayIso);
  const scheduled = bill.status === "scheduled" && !settled;
  const late = scheduled && (daysLate ?? 0) < 0;
  const floatTarget = isoDateOnly(bill.floatTargetDate);
  const missingAmount = bill.plannedAmount == null && bill.invoiceAmount == null;
  const amount = pending ? pendingObligationCents(bill) / 100 : scheduled && !floated ? selectableObligationCents(bill, todayIso) / 100 : getEffectivePlannedAmount(bill.plannedAmount, bill.invoiceAmount);
  const inOtherMonth = bill.ownerMonthKey !== viewingMonthKey;
  const safePaymentUrl = bill.paymentUrl && /^https?:\/\//i.test(bill.paymentUrl)
    ? bill.paymentUrl
    : null;

  async function changePayment(status: "pending" | "paid") {
    const question = status === "pending"
      ? "Sent payment for " + bill.name + "? We’ll count it until it clears."
      : "Did " + bill.name + " clear the bank?";
    if (!window.confirm(question)) return;
    setBusy(true);
    try {
      const result = await updateBillPaymentState(
        bill.id, bill.ownerMonthId, bill.ownerMonthKey, status
      );
      if ("error" in result) {
        toast.error(result.error);
      } else {
        toast.success(status === "pending" ? "Marked sent. Waiting to clear." : "Marked cleared.");
        router.refresh();
      }
    } catch {
      toast.error("Could not update the payment.");
    } finally {
      setBusy(false);
    }
  }

  async function floatToPayday(targetDate: string, estimated: boolean) {
    if (!targetDate) return;
    if (!window.confirm("Float " + bill.name + " to " + formatShortDate(targetDate) + (estimated ? " (estimated payday)" : "") + "? Due date stays unchanged.")) return;
    setBusy(true);
    try {
      const result = await floatBill(
        bill.id, bill.ownerMonthId, bill.ownerMonthKey, targetDate
      );
      if ("error" in result) {
        toast.error(result.error);
      } else {
        toast.success("Floated to " + formatShortDate(targetDate) +
          (estimated ? " (estimated)" : "") + ". Due date unchanged.");
        setChooseFloatDate(false);
        router.refresh();
      }
    } catch {
      toast.error("Could not float the bill.");
    } finally {
      setBusy(false);
    }
  }

  async function undoFloat() {
    if (!window.confirm("Undo float for " + bill.name + "?")) return;
    setBusy(true);
    try {
      const result = await undoFloatBill(bill.id, bill.ownerMonthId, bill.ownerMonthKey);
      if ("error" in result) toast.error(result.error);
      else router.refresh();
    } catch { toast.error("Could not undo float."); }
    finally { setBusy(false); }
  }

  return (
    <li id={"bill-row-" + bill.id} className={cn(
      "scroll-mt-24 border-b border-border/70 last:border-b-0",
      priority && "border-l-2 border-l-amber-500 bg-amber-500/5",
      overdue && !priority && "border-l-2 border-l-amber-500/60"
    )}>
      <div className="flex items-center gap-2 px-2 py-2.5 sm:gap-3 sm:px-3">
        {scheduled && !floated && selectable ? (
          <input
            type="checkbox"
            checked={selected}
            onChange={(event) => onSelect(event.currentTarget.checked)}
            aria-label={"Include " + bill.name + " in payment plan"}
            className="size-5 shrink-0 accent-primary"
          />
        ) : null}
        <div className="min-w-0 flex-1 sm:flex sm:flex-wrap sm:items-center sm:gap-4">
          <div className="flex min-w-0 flex-1 items-start justify-between gap-2">
            <div className="min-w-0">
              {safePaymentUrl ? (
                <a
                  href={safePaymentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex max-w-full items-center gap-1 text-sm font-medium text-primary hover:underline"
                  title={"Open payment website for " + bill.name}
                >
                  <span className="truncate">{bill.name}</span>
                  <ExternalLink aria-hidden className="size-3 shrink-0" />
                </a>
              ) : (
                <span className="block truncate text-sm font-medium">{bill.name}</span>
              )}
              <p className={cn("text-xs text-muted-foreground", overdue && "text-amber-700 dark:text-amber-200")}>
                Due {formatShortDate(bill.dueDate)}
                {late && daysLate != null ? " · " + Math.abs(daysLate) + (Math.abs(daysLate) === 1 ? " day late" : " days late") : ""}
                {pending ? " · Sent" : settled ? (bill.status === "skipped" ? " · Skipped" : bill.status === "scheduled" ? " · Covered" : " · Cleared") : floated ? " · Floated to " + formatShortDate(floatTarget) : ""}
                {inOtherMonth ? " · Older bill" : ""}{bill.isRecurring === false ? " · Expense" : ""}
              </p>
            </div>
            <span className="shrink-0 text-sm font-semibold tabular-nums">
              {missingAmount ? "Add amount" : formatMoney(amount)}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-end gap-1.5 sm:mt-0 sm:shrink-0">
            {pending ? (
              <Button size="sm" variant="outline" className="h-10 sm:h-8 text-xs" disabled={busy}
                onClick={() => void changePayment("paid")}>
                Mark cleared
              </Button>
            ) : settled ? null : floated ? (
              <>
                {floatSuggestion && (!floatTarget || floatSuggestion.date > floatTarget) ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void floatToPayday(floatSuggestion.date, floatSuggestion.estimated)}>Next period</Button> : null}
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void undoFloat()}>Undo float</Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void changePayment("pending")}>Mark sent</Button>
              </>
            ) : (
              <>
                <Button size="sm" className="h-10 sm:h-8 text-xs" disabled={busy}
                  onClick={() => void changePayment("pending")}>
                  Mark sent
                </Button>
                {floatSuggestion ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-10 sm:h-8 text-xs"
                    disabled={busy}
                    title={"Move to " + formatShortDate(floatSuggestion.date) + (floatSuggestion.estimated ? " (estimated payday)" : "")}
                    onClick={() => void floatToPayday(floatSuggestion.date, floatSuggestion.estimated)}
                  >
                    Float
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" className="h-10 sm:h-8 text-xs" disabled={busy}
                    onClick={() => setChooseFloatDate((value) => !value)}>
                    Float…
                  </Button>
                )}
              </>
            )}
            <Sheet open={editing} onOpenChange={setEditing}>
              <SheetTrigger
                aria-label={"Edit " + bill.name}
                title={"Edit " + bill.name}
                className="flex size-10 sm:size-8 items-center justify-center rounded-md border border-border hover:bg-muted"
              >
                <Pencil aria-hidden className="size-3.5" />
              </SheetTrigger>
              <SheetContent layout="drawer" className={billEditorSheetClassName}>
                <SheetHeader className={billEditorHeaderClassName} style={billEditorHeaderStyle}>
                  <SheetTitle>Edit {editingRecurring ? "bill" : "expense"}</SheetTitle>
                </SheetHeader>
                {editing ? (
                  <BillForm
                    monthId={bill.ownerMonthId}
                    monthKey={bill.ownerMonthKey}
                    windows={inOtherMonth ? [] : windows}
                    onKindChange={setEditingRecurring}
                    initial={{
                      id: bill.id,
                      name: bill.name,
                      dueDate: bill.dueDate,
                      plannedAmount: bill.plannedAmount,
                      invoiceAmount: bill.invoiceAmount,
                      amountPaid: bill.amountPaid,
                      status: bill.status as "scheduled" | "pending" | "paid" | "skipped",
                      notes: bill.notes,
                      paymentUrl: bill.paymentUrl,
                      assignedIncomeEventId: bill.assignedIncomeEventId,
                      assignedGroupKey: bill.assignedGroupKey,
                      manualAssignment: bill.manualAssignment ?? false,
                      templateId: bill.templateId,
                      isRecurring: bill.isRecurring ?? true,
                    }}
                    onSuccess={() => {
                      setEditing(false);
                      router.refresh();
                    }}
                  />
                ) : null}
              </SheetContent>
            </Sheet>
          </div>
          {chooseFloatDate ? (
            <div className="mt-2 flex w-full flex-wrap items-center gap-2 text-xs">
              <label htmlFor={"float-date-" + bill.id}>Plan payment for</label>
              <input
                id={"float-date-" + bill.id}
                type="date"
                min={addLedgerDays(todayIso, 1)}
                value={manualFloatDate}
                onChange={(event) => setManualFloatDate(event.target.value)}
                className="h-9 rounded border border-border bg-background px-2"
              />
              <Button
                size="sm" disabled={busy || !manualFloatDate}
                onClick={() => void floatToPayday(manualFloatDate, false)}
              >
                Save
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </li>
  );
}
