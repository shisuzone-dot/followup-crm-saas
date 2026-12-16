export type ExpenseCategory =
  | "product_cost"
  | "ad_cost"
  | "packaging_cost"
  | "salary"
  | "courier_fee"
  | "other";

export type PeriodType = "weekly" | "biweekly" | "monthly";

export interface ExpenseRecord {
  id?: string;
  business_id: string;
  category: ExpenseCategory | string;
  amount: number | string | null | undefined;
  expense_date: string; // YYYY-MM-DD
  note?: string | null;
}

export interface OrderRecord {
  id?: string;
  business_id?: string;
  status?: string | null;
  order_status?: string | null;
  total_amount?: number | string | null;
  amount?: number | string | null;
  quantity?: number | string | null;
  units?: number | string | null;
  source?: string | null;
  lead_source?: string | null;
  created_at?: string | null;
  confirmed_at?: string | null;
}

export interface LeadLeakInput {
  totalLeads?: number;
  overdueFollowUps?: number;
  abandonedOrdersCount?: number;
  cancelledOrReturnedOrders?: number;
  sourceBreakdown?: Record<string, number>;
}

export interface SalesGoalRecord {
  id?: string;
  business_id: string;
  period_type: PeriodType;
  label?: string | null;
  period_start: string; // YYYY-MM-DD
  period_end: string; // YYYY-MM-DD
  target_revenue: number | string | null | undefined;
  target_units: number | string | null | undefined;
  notes?: string | null;
}

export interface ExpenseBreakdown {
  product_cost: number;
  ad_cost: number;
  packaging_cost: number;
  salary: number;
  courier_fee: number;
  other: number;
}

export interface CashFlowSummary {
  grossRevenue: number;
  confirmedOrdersCount: number;
  totalSoldUnits: number;
  totalExpenses: number;
  netProfitOrLoss: number; // positive = profit, negative = loss
  profitMarginPct: number;
  expensesByCategory: ExpenseBreakdown;
}

export interface GoalVsActualResult {
  goalId?: string;
  label: string;
  periodType: PeriodType;
  periodStart: string;
  periodEnd: string;
  targetRevenue: number;
  actualRevenue: number;
  revenueAchievementPct: number;
  remainingRevenue: number;
  targetUnits: number;
  actualUnits: number;
  unitsAchievementPct: number;
  remainingUnits: number;
  daysRemaining: number;
  requiredDailyRevenue: number;
  requiredDailyUnits: number;
  status: "on_track" | "behind" | "achieved" | "no_goal";
}

export interface LeakInsight {
  id: string;
  severity: "high" | "medium" | "info";
  area: "lead_generation" | "followup_leak" | "abandoned_checkout" | "order_cancellation" | "cost_pressure";
  title: string;
  detail: string;
  metricValue: number;
}

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  product_cost: "Product / Stock Cost",
  ad_cost: "Ad Cost",
  packaging_cost: "Packaging Cost",
  salary: "Employee Salary",
  courier_fee: "Courier Fee",
  other: "Other Expense",
};

const COUNTABLE_STATUSES = new Set(["confirmed", "completed", "delivered"]);
const CANCELLED_STATUSES = new Set(["cancelled", "canceled", "returned", "failed"]);

export function parseMoney(value: number | string | null | undefined): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.max(0, value) : 0;
  }
  if (typeof value === "string") {
    const cleaned = value.replace(/[^0-9.-]/g, "");
    const parsed = Number.parseFloat(cleaned);
    return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
  }
  return 0;
}

export function parseUnits(value: number | string | null | undefined): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  }
  if (typeof value === "string") {
    const cleaned = value.replace(/[^0-9-]/g, "");
    const parsed = Number.parseInt(cleaned, 10);
    return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
  }
  return 0;
}

function normalizeDateOnly(input: string | Date): string {
  if (input instanceof Date) {
    return input.toISOString().slice(0, 10);
  }
  return String(input).slice(0, 10);
}

export function isWithinDateRange(
  dateInput: string | null | undefined,
  startDate: string,
  endDate: string
): boolean {
  if (!dateInput) return false;
  const d = normalizeDateOnly(dateInput);
  return d >= normalizeDateOnly(startDate) && d <= normalizeDateOnly(endDate);
}

export function normalizeCategory(cat: string | null | undefined): ExpenseCategory {
  const key = (cat ?? "").trim().toLowerCase() as ExpenseCategory;
  if (key in EXPENSE_CATEGORY_LABELS) return key;
  return "other";
}

export function calculateCashFlow(params: {
  businessId: string;
  orders: readonly OrderRecord[];
  expenses: readonly ExpenseRecord[];
  startDate?: string;
  endDate?: string;
}): CashFlowSummary {
  const { businessId, orders, expenses, startDate, endDate } = params;

  let revenueMinor = 0;
  let confirmedOrdersCount = 0;
  let totalSoldUnits = 0;

  for (const order of orders) {
    if (order.business_id && order.business_id !== businessId) continue;

    const rawStatus = (order.order_status ?? order.status ?? "").trim().toLowerCase();
    if (!COUNTABLE_STATUSES.has(rawStatus)) continue;

    const eventDate = order.confirmed_at ?? order.created_at;
    if (startDate && endDate && !isWithinDateRange(eventDate, startDate, endDate)) {
      continue;
    }

    const amount = parseMoney(order.total_amount ?? order.amount ?? 0);
    const units = Math.max(1, parseUnits(order.quantity ?? order.units ?? 1));

    revenueMinor += Math.round(amount * 100);
    confirmedOrdersCount += 1;
    totalSoldUnits += units;
  }

  const breakdownMinor: Record<ExpenseCategory, number> = {
    product_cost: 0,
    ad_cost: 0,
    packaging_cost: 0,
    salary: 0,
    courier_fee: 0,
    other: 0,
  };

  for (const exp of expenses) {
    if (exp.business_id !== businessId) continue;
    if (startDate && endDate && !isWithinDateRange(exp.expense_date, startDate, endDate)) {
      continue;
    }

    const cat = normalizeCategory(exp.category);
    const amt = parseMoney(exp.amount);
    breakdownMinor[cat] += Math.round(amt * 100);
  }

  const grossRevenue = revenueMinor / 100;
  const expensesByCategory: ExpenseBreakdown = {
    product_cost: breakdownMinor.product_cost / 100,
    ad_cost: breakdownMinor.ad_cost / 100,
    packaging_cost: breakdownMinor.packaging_cost / 100,
    salary: breakdownMinor.salary / 100,
    courier_fee: breakdownMinor.courier_fee / 100,
    other: breakdownMinor.other / 100,
  };

  const totalExpensesMinor = Object.values(breakdownMinor).reduce((acc, v) => acc + v, 0);
  const totalExpenses = totalExpensesMinor / 100;
  const netProfitOrLoss = (revenueMinor - totalExpensesMinor) / 100;
  const profitMarginPct =
    grossRevenue > 0 ? Number(((netProfitOrLoss / grossRevenue) * 100).toFixed(1)) : 0;

  return {
    grossRevenue,
    confirmedOrdersCount,
    totalSoldUnits,
    totalExpenses,
    netProfitOrLoss,
    profitMarginPct,
    expensesByCategory,
  };
}

function getDaysRemainingInclusive(endDateStr: string, todayStr?: string): number {
  const today = new Date(`${normalizeDateOnly(todayStr ?? new Date())}T00:00:00Z`).getTime();
  const end = new Date(`${normalizeDateOnly(endDateStr)}T00:00:00Z`).getTime();
  if (!Number.isFinite(today) || !Number.isFinite(end)) return 1;
  const diffDays = Math.floor((end - today) / 86_400_000) + 1;
  return Math.max(1, diffDays);
}

export function evaluateGoalVsActual(params: {
  goal: SalesGoalRecord | null;
  cashFlow: CashFlowSummary;
  todayDate?: string;
}): GoalVsActualResult {
  const { goal, cashFlow, todayDate } = params;

  if (!goal) {
    return {
      label: "No Goal Set",
      periodType: "monthly",
      periodStart: "",
      periodEnd: "",
      targetRevenue: 0,
      actualRevenue: cashFlow.grossRevenue,
      revenueAchievementPct: 0,
      remainingRevenue: 0,
      targetUnits: 0,
      actualUnits: cashFlow.totalSoldUnits,
      unitsAchievementPct: 0,
      remainingUnits: 0,
      daysRemaining: 1,
      requiredDailyRevenue: 0,
      requiredDailyUnits: 0,
      status: "no_goal",
    };
  }

  const targetRevenue = parseMoney(goal.target_revenue);
  const actualRevenue = cashFlow.grossRevenue;
  const remainingRevenue = Math.max(0, Number((targetRevenue - actualRevenue).toFixed(2)));
  const revenueAchievementPct =
    targetRevenue > 0 ? Number(Math.min(999, (actualRevenue / targetRevenue) * 100).toFixed(1)) : 0;

  const targetUnits = parseUnits(goal.target_units);
  const actualUnits = cashFlow.totalSoldUnits;
  const remainingUnits = Math.max(0, targetUnits - actualUnits);
  const unitsAchievementPct =
    targetUnits > 0 ? Number(Math.min(999, (actualUnits / targetUnits) * 100).toFixed(1)) : 0;

  const daysRemaining = getDaysRemainingInclusive(goal.period_end, todayDate);
  const requiredDailyRevenue = Number((remainingRevenue / daysRemaining).toFixed(2));
  const requiredDailyUnits = Math.ceil(remainingUnits / daysRemaining);

  let status: GoalVsActualResult["status"] = "on_track";
  if (
    (targetRevenue > 0 && actualRevenue >= targetRevenue) &&
    (targetUnits === 0 || actualUnits >= targetUnits)
  ) {
    status = "achieved";
  } else if (targetRevenue > 0 && revenueAchievementPct < 50 && daysRemaining <= 7) {
    status = "behind";
  }

  return {
    goalId: goal.id,
    label: goal.label || `${goal.period_start} → ${goal.period_end}`,
    periodType: goal.period_type,
    periodStart: goal.period_start,
    periodEnd: goal.period_end,
    targetRevenue,
    actualRevenue,
    revenueAchievementPct,
    remainingRevenue,
    targetUnits,
    actualUnits,
    unitsAchievementPct,
    remainingUnits,
    daysRemaining,
    requiredDailyRevenue,
    requiredDailyUnits,
    status,
  };
}

export function detectBusinessLeaks(params: {
  cashFlow: CashFlowSummary;
  goalResult: GoalVsActualResult;
  orders: readonly OrderRecord[];
  leadsInfo?: LeadLeakInput;
}): LeakInsight[] {
  const { cashFlow, goalResult, orders, leadsInfo } = params;
  const insights: LeakInsight[] = [];

  const overdue = leadsInfo?.overdueFollowUps ?? 0;
  if (overdue > 0) {
    insights.push({
      id: "overdue-followups",
      severity: overdue >= 10 ? "high" : "medium",
      area: "followup_leak",
      title: `${overdue}টি ফলোআপ ওভারডিউ হয়ে পড়ে আছে`,
      detail: "সময়মতো কল বা মেসেজ না দিলে আগ্রহী লিড অন্য প্রতিযোগীর কাছে চলে যেতে পারে।",
      metricValue: overdue,
    });
  }

  const abandoned = leadsInfo?.abandonedOrdersCount ?? 0;
  if (abandoned > 0) {
    insights.push({
      id: "abandoned-checkouts",
      severity: abandoned >= 5 ? "high" : "medium",
      area: "abandoned_checkout",
      title: `${abandoned}টি অসম্পূর্ণ/অ্যাবান্ডনড অর্ডার রিকভার বাকি আছে`,
      detail: "যারা চেকআউটে নম্বর দিয়ে অর্ডার শেষ করেনি, তাদের দ্রুত কল বা WhatsApp ফলোআপ দিলে সেল বাড়বে।",
      metricValue: abandoned,
    });
  }

  const cancelledFromOrders = orders.filter((o) =>
    CANCELLED_STATUSES.has((o.order_status ?? o.status ?? "").trim().toLowerCase())
  ).length;
  const cancelledTotal = Math.max(cancelledFromOrders, leadsInfo?.cancelledOrReturnedOrders ?? 0);
  if (cancelledTotal > 0) {
    insights.push({
      id: "cancelled-returns",
      severity: cancelledTotal >= 5 ? "high" : "medium",
      area: "order_cancellation",
      title: `${cancelledTotal}টি অর্ডার ক্যান্সেল বা রিটার্ন হয়েছে`,
      detail: "ক্যান্সেল/রিটার্ন বাড়লে ডেলিভারি ও প্যাকেজিং খরচ নষ্ট হয়; কনফার্মেশনের আগে যাচাই জোরদার করুন।",
      metricValue: cancelledTotal,
    });
  }

  if (goalResult.status !== "no_goal" && goalResult.remainingRevenue > 0) {
    insights.push({
      id: "goal-gap",
      severity: goalResult.status === "behind" ? "high" : "info",
      area: "lead_generation",
      title: `টার্গেট পূরণে আরও ${goalResult.remainingRevenue.toLocaleString()} টাকা (বা ${goalResult.remainingUnits} পিস) বাকি`,
      detail: `বাকি ${goalResult.daysRemaining} দিনে প্রতিদিন গড়ে ${goalResult.requiredDailyRevenue.toLocaleString()} টাকা ও ${goalResult.requiredDailyUnits} পিস সেল প্রয়োজন।`,
      metricValue: goalResult.remainingRevenue,
    });
  }

  if (cashFlow.grossRevenue > 0 && cashFlow.netProfitOrLoss < 0) {
    const adShare = Math.round((cashFlow.expensesByCategory.ad_cost / cashFlow.grossRevenue) * 100);
    const pkgShare = Math.round(
      (cashFlow.expensesByCategory.packaging_cost / cashFlow.grossRevenue) * 100
    );
    insights.push({
      id: "negative-net-cashflow",
      severity: "high",
      area: "cost_pressure",
      title: `এই সময়সীমায় নেট লস ${Math.abs(cashFlow.netProfitOrLoss).toLocaleString()} টাকা`,
      detail: `আয়ের তুলনায় খরচ বেশি—Ad Cost (${adShare}%), Packaging (${pkgShare}%) ও প্রোডাক্ট/বেতন খাত যাচাই করুন।`,
      metricValue: Math.abs(cashFlow.netProfitOrLoss),
    });
  }

  return insights;
}
