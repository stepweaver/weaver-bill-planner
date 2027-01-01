"use client";

import { Suspense } from "react";
import { PaydayAcknowledgment } from "@/features/notifications/payday-acknowledgment";
import { UnifiedWorksheet } from "@/features/dashboard/unified-worksheet";
import type { DashboardBill, DashboardIncome } from "@/features/dashboard/types";
import type { CarryoverBill, PaydayEventRow, PlanningSnapshotPayload } from "./actions";
import { mergeBillRecords, orderBillsForPlan } from "@/lib/bill-utils";
import type { PaycheckWindow } from "@/lib/paycheck-windows";

type BillInstance = Omit<DashboardBill, "ownerMonthId" | "ownerMonthKey" | "floatTargetDate" | "floatedAt"> & {
  floatTargetDate?: string | Date | null;
  floatedAt?: string | Date | null;
};

type Props = {
  monthKey: string;
  monthId: number;
  incomeEvents: DashboardIncome[];
  billInstances: BillInstance[];
  carryoverBills: CarryoverBill[];
  windows: PaycheckWindow[];
  planningSnapshot: PlanningSnapshotPayload;
  paydayEvents: PaydayEventRow[];
  todayIso: string;
  paydayAcknowledged: boolean;
};

function withOwner(
  bill: BillInstance,
  ownerMonthId: number,
  ownerMonthKey: string
): DashboardBill {
  return {
    ...bill,
    floatTargetDate: bill.floatTargetDate ?? null,
    floatedAt: bill.floatedAt ?? null,
    ownerMonthId,
    ownerMonthKey,
  };
}

export function MonthWorkspace(props: Props) {
  return (
    <Suspense fallback={<p className="mt-3 text-sm text-muted-foreground">Opening λledger…</p>}>
      <MonthWorkspaceContent {...props} />
    </Suspense>
  );
}

function MonthWorkspaceContent({
  monthKey,
  monthId,
  incomeEvents,
  billInstances,
  carryoverBills,
  windows,
  planningSnapshot,
  paydayEvents,
  todayIso,
  paydayAcknowledged,
}: Props) {
  const unified = orderBillsForPlan(
    mergeBillRecords(
      billInstances.map((bill) => withOwner(bill, monthId, monthKey)),
      carryoverBills.map((bill) => withOwner(
        { ...bill, displayWindowKey: null, displayIncomeEventId: null },
        bill.ownerMonthId,
        bill.ownerMonthKey
      ))
    ),
    todayIso
  );
  return (
    <div className="mt-3 space-y-3">
      {planningSnapshot.operational && paydayEvents.some(event => event.expectedDate === todayIso) && !paydayAcknowledged ? (
        <div id="payday-check" className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
          <span>Payday · verify deposit</span><PaydayAcknowledgment acknowledged={paydayAcknowledged}/>
        </div>
      ) : null}
      <UnifiedWorksheet monthKey={monthKey} monthId={monthId} bills={unified} income={incomeEvents}
        windows={windows} todayIso={todayIso} paydayEvents={paydayEvents} snapshot={planningSnapshot}/>
    </div>
  );
}
