import assert from "node:assert/strict";
import { test } from "node:test";
import { buildEmailBriefing, briefingKey, isBriefingHour, sendBriefing, readEmailConfig } from "./email-briefing";
import { unauthenticatedRedirect } from "./callback-path";

const origin = "https://ledger.example";
const bill = {id:1,name:"<Bill>",dueDate:"2027-01-01",status:"scheduled",plannedAmount:100,invoiceAmount:null,amountPaid:null,ownerMonthKey:"2027-01",paymentUrl:"https://payment.example",floatTargetDate:null};
const input = {todayIso:"2027-01-01",workspaceMonthKey:"2027-01",origin,bills:[bill],income:[],paydayAcknowledged:false};

test("briefing escapes HTML, links to authenticated review and excludes quiet days", () => {
  const message = buildEmailBriefing(input)!;
  assert.match(message.html,/&lt;Bill&gt;/);
  assert.match(message.html,/https:\/\/ledger.example\/months\/2027-01\?bill=1#bill-row-1/);
  assert.match(message.html,/Payment site/);
  assert.match(unauthenticatedRedirect("/months/2027-01","?bill=1"),/callbackUrl=%2Fmonths%2F2027-01%3Fbill%3D1/);
  assert.equal(buildEmailBriefing({...input,bills:[{...bill,status:"paid"}]}),null);
  assert.equal(buildEmailBriefing({...input,bills:[{...bill,floatTargetDate:"2027-01-08"}]}),null);
  const invalid = buildEmailBriefing({...input,bills:[{...bill,paymentUrl:"javascript:alert(1)"}]})!;
  assert.doesNotMatch(invalid.html,/javascript:/);
});
test("payday includes period obligations, pending reconciliation, and returned floats", () => {
  const message = buildEmailBriefing({...input,income:[
    {id:1,name:"Pay A",expectedDate:"2027-01-01",status:"expected"},
    {id:2,name:"Pay B",expectedDate:"2027-01-08",status:"expected"},
  ],bills:[{...bill,dueDate:"2027-01-06"},{...bill,id:2,name:"Pending",status:"pending",amountPaid:25},
    {...bill,id:3,name:"Returned",dueDate:"2026-12-20",ownerMonthKey:"2026-12",floatTargetDate:"2027-01-01"}]})!;
  assert.match(message.text,/Payday: Pay A/);
  assert.match(message.text,/\$200\.00/);
  assert.match(message.text,/Pending — \$25\.00 · Sent · reconcile/);
  assert.match(message.text,/2026-12\?bill=3/);
});
test("9 AM local time follows DST, config requires recipient and ledger, provider uses stable key", async () => {
  assert.equal(isBriefingHour(new Date("2027-01-01T14:00:00Z")),true);
  assert.equal(isBriefingHour(new Date("2027-07-01T13:00:00Z")),true);
  assert.equal(isBriefingHour(new Date("2027-07-01T14:00:00Z")),false);
  assert.equal(readEmailConfig({}),null);
  const key = briefingKey(42,"2027-01-01");
  const payload = JSON.stringify({to:["test@example.com"],subject:"Synthetic"});
  const calls: RequestInit[] = [];
  const mock: typeof fetch = async (_url, options) => {calls.push(options!);return new Response("{}",{status:200});};
  assert.equal(await sendBriefing("fake",key,payload,mock),true);
  assert.equal(await sendBriefing("fake",key,payload,mock),true);
  assert.equal(new Headers(calls[0].headers).get("Idempotency-Key"),new Headers(calls[1].headers).get("Idempotency-Key"));
  assert.equal(calls[0].body,calls[1].body);
});
