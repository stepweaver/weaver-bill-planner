import { isActivelyFloated, isoDateOnly } from "./bill-utils";
import { groupPlanBills, paycheckPeriodDefs, splitBillsForViews, type DashboardBillState } from "./dashboard-bills";
import type { PaycheckWindow } from "./paycheck-windows";

/** Keep original assignment/commitment math; only relocate floated rows for display. */
export function buildWorksheet<T extends DashboardBillState & {displayWindowKey: string | null}>(
  bills: readonly T[], windows: readonly PaycheckWindow[], today: string, income: readonly {id: number; expectedDate: string}[]
) {
  const plan = groupPlanBills(bills, paycheckPeriodDefs(windows), today);
  const history = splitBillsForViews(bills, today).history;
  const periods = plan.periods.map((period, index) => {
    const start = income.find(e => e.id === period.incomeEventId)?.expectedDate;
    const end = income.find(e => e.id === plan.periods[index + 1]?.incomeEventId)?.expectedDate ?? null;
    const month = start?.slice(0, 7);
    return { ...period, floated: plan.floated.filter(b => {
      const target = isoDateOnly(b.floatTargetDate);
      return target != null && start != null && target >= start &&
        (end != null ? target < end : target.slice(0, 7) === month);
    }) };
  });
  const placed = new Set(periods.flatMap(p => p.floated.map(b => b.id)));
  return { periods, unassigned: plan.unassigned, history,
    floated: plan.floated.filter(b => !placed.has(b.id) && isActivelyFloated(b, today)) };
}
