import assert from "node:assert/strict";
import { test } from "node:test";
import { buildWorksheet } from "./worksheet";
import { buildPaycheckWindows } from "./paycheck-windows";
import { buildPaymentPlan } from "./payment-plan";

test("worksheet preserves manual windows, pre-pay bills, floats, carryovers and history once", () => {
  const income = [{id:1,name:"A",expectedDate:"2027-01-08"},{id:2,name:"B",expectedDate:"2027-01-09"},{id:3,name:"C",expectedDate:"2027-01-09"}];
  const windows = buildPaycheckWindows(income,"2027-01");
  const base = {name:"Bill",dueDate:"2027-01-04",plannedAmount:100,invoiceAmount:null,amountPaid:null,status:"scheduled",floatTargetDate:null,displayWindowKey:"pre-1",ownerMonthKey:"2027-01"};
  const bills = [
    {...base,id:1}, {...base,id:2,displayWindowKey:"income-2"},
    {...base,id:3,floatTargetDate:"2027-01-09"}, {...base,id:4,floatTargetDate:"2027-02-01"},
    {...base,id:5,status:"paid"}, {...base,id:6,status:"pending",displayWindowKey:null,ownerMonthKey:"2026-12"},
    {...base,id:7,status:"skipped"}, {...base,id:8,amountPaid:100},
  ];
  const result = buildWorksheet(bills,windows,"2027-01-01",income);
  assert.deepEqual(result.periods.map(p=>p.incomeEventId),[1,2]);
  assert.deepEqual(result.periods[0].before.map(b=>b.id),[1]);
  assert.deepEqual(result.periods[1].covered.map(b=>b.id),[2]);
  assert.deepEqual(result.periods[1].floated.map(b=>b.id),[3]);
  assert.equal(result.periods[1].commitmentCents,10000);
  assert.deepEqual(result.floated.map(b=>b.id),[4]);
  assert.deepEqual(result.unassigned.map(b=>b.id),[6]);
  assert.deepEqual(result.history.map(b=>b.id),[5,7,8]);
  const plan = buildPaymentPlan({bills,paydayEvents:income.map(i=>({...i,status:"expected"})),availableBalance:500,todayIso:"2027-01-01"});
  assert.equal(plan.selectedCents,20000);
  assert.equal(plan.pendingCents,10000);
  assert.equal(plan.leftAfterSelectedCents,20000);
  assert.equal(bills[2].dueDate,"2027-01-04");
});
