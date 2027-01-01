"use server";

import { getDefaultLedgerId } from "@/features/months/actions";
import { readEmailConfig } from "@/lib/email-briefing";

export async function getEmailNotificationSetup() {
  const ledgerId = await getDefaultLedgerId();
  return { configured: !!ledgerId && !!readEmailConfig(process.env) };
}
