import {
  pgTable,
  serial,
  text,
  timestamp,
  integer,
  boolean,
  real,
  numeric,
  date,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

export const ledgers = pgTable("ledgers", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  isDefault: boolean("is_default").default(false),
  /**
   * Current available bank balance: the amount the bank says can be spent right now.
   * A ledger-level snapshot, not a month balance and not historical accounting.
   * Null until the user enters one. Zero is a real entered balance.
   * numeric(12,2) stores exact cents. Other money columns in this schema are `real`
   * (float); this snapshot does not copy that.
   */
  availableBalance: numeric("available_balance", { precision: 12, scale: 2 }),
  /** When `availableBalance` was last saved. */
  availableBalanceUpdatedAt: timestamp("available_balance_updated_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const months = pgTable(
  "months",
  {
    id: serial("id").primaryKey(),
    ledgerId: integer("ledger_id")
      .notNull()
      .references(() => ledgers.id),
    monthKey: text("month_key").notNull(),
    label: text("label").notNull(),
    status: text("status").notNull().default("open"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [uniqueIndex("months_ledger_month_key").on(t.ledgerId, t.monthKey)]
);

export const billTemplates = pgTable("bill_templates", {
  id: serial("id").primaryKey(),
  ledgerId: integer("ledger_id")
    .notNull()
    .references(() => ledgers.id),
  name: text("name").notNull(),
  defaultDueDay: integer("default_due_day"),
  defaultDueDate: date("default_due_date"),
  /** Comma-separated weekday numbers 0–6 (Sun–Sat). When set, month generation creates one bill per occurrence. */
  dueWeekdays: text("due_weekdays"),
  defaultPlannedAmount: real("default_planned_amount"),
  defaultPaymentUrl: text("default_payment_url"),
  active: boolean("active").default(true),
  sortOrder: integer("sort_order").default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const incomeEvents = pgTable("income_events", {
  id: serial("id").primaryKey(),
  monthId: integer("month_id")
    .notNull()
    .references(() => months.id),
  name: text("name").notNull(),
  expectedDate: date("expected_date").notNull(),
  expectedAmount: real("expected_amount"),
  actualAmount: real("actual_amount"),
  status: text("status").notNull().default("expected"),
  notes: text("notes"),
  sortOrder: integer("sort_order").default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const billInstances = pgTable("bill_instances", {
  id: serial("id").primaryKey(),
  monthId: integer("month_id")
    .notNull()
    .references(() => months.id),
  templateId: integer("template_id").references(() => billTemplates.id),
  name: text("name").notNull(),
  dueDate: date("due_date"),
  plannedAmount: real("planned_amount"),
  invoiceAmount: real("invoice_amount"),
  amountPaid: real("amount_paid"),
  status: text("status").notNull().default("scheduled"),
  notes: text("notes"),
  paymentUrl: text("payment_url"),
  assignedIncomeEventId: integer("assigned_income_event_id").references(
    () => incomeEvents.id
  ),
  assignedGroupKey: text("assigned_group_key"),
  manualAssignment: boolean("manual_assignment").default(false),
  isRecurring: boolean("is_recurring").default(true),
  /**
   * Planning hold. The bill stays scheduled and unpaid.
   * Null means it is not floated. The original due_date is never replaced by this.
   */
  floatTargetDate: date("float_target_date"),
  floatedAt: timestamp("floated_at"),
  sortOrder: integer("sort_order").default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const ledgersRelations = relations(ledgers, ({ many }) => ({
  months: many(months),
  billTemplates: many(billTemplates),
}));

export const monthsRelations = relations(months, ({ one, many }) => ({
  ledger: one(ledgers),
  billInstances: many(billInstances),
  incomeEvents: many(incomeEvents),
}));

export const billTemplatesRelations = relations(billTemplates, ({ one }) => ({
  ledger: one(ledgers),
}));

export const incomeEventsRelations = relations(incomeEvents, ({ one, many }) => ({
  month: one(months),
  assignedBills: many(billInstances),
}));

export const billInstancesRelations = relations(billInstances, ({ one }) => ({
  month: one(months),
  template: one(billTemplates),
  assignedIncomeEvent: one(incomeEvents),
}));

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: serial("id").primaryKey(),
    ledgerId: integer("ledger_id")
      .notNull()
      .references(() => ledgers.id),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    expirationTime: timestamp("expiration_time"),
    userAgent: text("user_agent"),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [uniqueIndex("push_subscriptions_endpoint").on(t.endpoint)]
);

export const notificationDeliveries = pgTable(
  "notification_deliveries",
  {
    id: serial("id").primaryKey(),
    ledgerId: integer("ledger_id")
      .notNull()
      .references(() => ledgers.id),
    subscriptionId: integer("subscription_id").references(() => pushSubscriptions.id, {
      onDelete: "set null",
    }),
    dedupeKey: text("dedupe_key").notNull(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    targetPath: text("target_path").notNull(),
    status: text("status").notNull().default("pending"),
    attemptCount: integer("attempt_count").notNull().default(0),
    lastError: text("last_error"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
    sentAt: timestamp("sent_at"),
  },
  (t) => [uniqueIndex("notification_deliveries_dedupe_subscription").on(t.dedupeKey, t.subscriptionId)]
);


/** Acknowledging payday planning does not imply income was received or bills were paid. */
export const paydayAcknowledgments = pgTable(
  "payday_acknowledgments",
  {
    id: serial("id").primaryKey(),
    ledgerId: integer("ledger_id").notNull().references(() => ledgers.id),
    paydayDate: date("payday_date").notNull(),
    acknowledgedAt: timestamp("acknowledged_at").defaultNow(),
  },
  (t) => [uniqueIndex("payday_acknowledgments_ledger_date").on(t.ledgerId, t.paydayDate)]
);

/** One durable, immutable email payload per ledger and calendar day. */
export const emailBriefingDeliveries = pgTable("email_briefing_deliveries", {
  id: serial("id").primaryKey(),
  ledgerId: integer("ledger_id").notNull().references(() => ledgers.id),
  briefingDate: date("briefing_date").notNull(),
  payload: text("payload").notNull(),
  status: text("status").notNull().default("pending"),
  attemptCount: integer("attempt_count").notNull().default(0),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  sentAt: timestamp("sent_at"),
}, t => [uniqueIndex("email_briefing_ledger_date").on(t.ledgerId,t.briefingDate)]);
