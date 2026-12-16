"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  calculateCashFlow,
  detectBusinessLeaks,
  evaluateGoalVsActual,
  EXPENSE_CATEGORY_LABELS,
  parseMoney,
  parseUnits,
  type ExpenseCategory,
  type ExpenseRecord,
  type OrderRecord,
  type PeriodType,
  type SalesGoalRecord,
} from "@/lib/cashflow-helper";
import { supabase } from "@/lib/supabase";

type BusinessOption = {
  id: string;
  name?: string | null;
};

type ExpenseRow = ExpenseRecord & {
  id: string;
  created_at?: string;
};

type GoalRow = SalesGoalRecord & {
  id: string;
};

const CATEGORIES: ExpenseCategory[] = [
  "product_cost",
  "ad_cost",
  "packaging_cost",
  "salary",
  "courier_fee",
  "other",
];

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function getDefaultPeriodRange(periodType: PeriodType): { start: string; end: string; label: string } {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();

  if (periodType === "weekly") {
    const day = now.getUTCDay();
    const diffToMon = day === 0 ? -6 : 1 - day;
    const startDate = new Date(Date.UTC(year, month, now.getUTCDate() + diffToMon));
    const endDate = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate() + 6));
    return {
      start: startDate.toISOString().slice(0, 10),
      end: endDate.toISOString().slice(0, 10),
      label: `Weekly (${startDate.toISOString().slice(5, 10)})`,
    };
  }

  if (periodType === "biweekly") {
    const startDay = now.getUTCDate() <= 15 ? 1 : 16;
    const endDay =
      startDay === 1
        ? 15
        : new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const startDate = new Date(Date.UTC(year, month, startDay));
    const endDate = new Date(Date.UTC(year, month, endDay));
    return {
      start: startDate.toISOString().slice(0, 10),
      end: endDate.toISOString().slice(0, 10),
      label: `15 Days (${startDate.toISOString().slice(5, 10)} → ${endDate.toISOString().slice(5, 10)})`,
    };
  }

  const startDate = new Date(Date.UTC(year, month, 1));
  const endDate = new Date(Date.UTC(year, month + 1, 0));
  const monthName = startDate.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  return {
    start: startDate.toISOString().slice(0, 10),
    end: endDate.toISOString().slice(0, 10),
    label: monthName,
  };
}

export default function CashFlowPage() {
  const [businesses, setBusinesses] = useState<BusinessOption[]>([]);
  const [businessId, setBusinessId] = useState<string>("");
  const [periodType, setPeriodType] = useState<PeriodType>("monthly");

  const defaultRange = useMemo(() => getDefaultPeriodRange(periodType), [periodType]);
  const [rangeStart, setRangeStart] = useState<string>(defaultRange.start);
  const [rangeEnd, setRangeEnd] = useState<string>(defaultRange.end);

  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [goals, setGoals] = useState<GoalRow[]>([]);
  const [selectedGoalId, setSelectedGoalId] = useState<string>("");

  const [overdueCount, setOverdueCount] = useState<number>(0);
  const [abandonedCount, setAbandonedCount] = useState<number>(0);

  // Expense form state
  const [expCategory, setExpCategory] = useState<ExpenseCategory>("ad_cost");
  const [expAmount, setExpAmount] = useState<string>("");
  const [expDate, setExpDate] = useState<string>(todayISO());
  const [expNote, setExpNote] = useState<string>("");
  const [savingExpense, setSavingExpense] = useState<boolean>(false);

  // Goal form state (Jan / Feb / Weekly / Monthly)
  const [goalPeriodType, setGoalPeriodType] = useState<PeriodType>("monthly");
  const [goalLabel, setGoalLabel] = useState<string>("January Target");
  const [goalStart, setGoalStart] = useState<string>("2027-01-01");
  const [goalEnd, setGoalEnd] = useState<string>("2027-01-31");
  const [goalRevenue, setGoalRevenue] = useState<string>("");
  const [goalUnits, setGoalUnits] = useState<string>("");
  const [savingGoal, setSavingGoal] = useState<boolean>(false);

  const [loading, setLoading] = useState<boolean>(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setRangeStart(defaultRange.start);
    setRangeEnd(defaultRange.end);
  }, [defaultRange]);

  const loadBusinesses = useCallback(async () => {
    const { data, error } = await supabase.from("businesses").select("id,name");
    if (!error && Array.isArray(data) && data.length > 0) {
      const list = data as BusinessOption[];
      setBusinesses(list);
      setBusinessId((prev) => prev || list[0].id);
    }
  }, []);

  const loadCashFlowData = useCallback(async (bizId: string) => {
    if (!bizId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);

    try {
      const [ordersRes, expensesRes, goalsRes, leadsRes, abandonedRes] = await Promise.all([
        supabase.from("orders").select("*").eq("business_id", bizId),
        supabase
          .from("expenses")
          .select("*")
          .eq("business_id", bizId)
          .order("expense_date", { ascending: false }),
        supabase
          .from("sales_goals")
          .select("*")
          .eq("business_id", bizId)
          .order("period_start", { ascending: false }),
        supabase.from("leads").select("id,status,next_followup_at,followup_at").eq("business_id", bizId),
        supabase.from("abandoned_orders").select("id").eq("business_id", bizId),
      ]);

      setOrders(Array.isArray(ordersRes.data) ? (ordersRes.data as OrderRecord[]) : []);
      setExpenses(Array.isArray(expensesRes.data) ? (expensesRes.data as ExpenseRow[]) : []);

      const goalList = Array.isArray(goalsRes.data) ? (goalsRes.data as GoalRow[]) : [];
      setGoals(goalList);
      if (goalList.length > 0) {
        setSelectedGoalId((prev) =>
          goalList.some((g) => g.id === prev) ? prev : goalList[0].id
        );
      } else {
        setSelectedGoalId("");
      }

      const nowMs = Date.now();
      let overdue = 0;
      if (Array.isArray(leadsRes.data)) {
        for (const l of leadsRes.data as Array<Record<string, unknown>>) {
          const st = String(l.status ?? "").toLowerCase();
          if (st === "closed" || st === "won" || st === "lost") continue;
          const rawDate = (l.next_followup_at ?? l.followup_at) as string | undefined;
          if (rawDate) {
            const ms = Date.parse(rawDate);
            if (Number.isFinite(ms) && ms < nowMs) overdue += 1;
          }
        }
      }
      setOverdueCount(overdue);

      if (!abandonedRes.error && Array.isArray(abandonedRes.data)) {
        setAbandonedCount(abandonedRes.data.length);
      } else {
        setAbandonedCount(0);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load cashflow data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBusinesses();
  }, [loadBusinesses]);

  useEffect(() => {
    if (businessId) {
      void loadCashFlowData(businessId);
    }
  }, [businessId, loadCashFlowData]);

  const activeGoal = useMemo(() => {
    if (!selectedGoalId) return null;
    return goals.find((g) => g.id === selectedGoalId) ?? null;
  }, [goals, selectedGoalId]);

  const cashFlow = useMemo(
    () =>
      calculateCashFlow({
        businessId,
        orders,
        expenses,
        startDate: rangeStart,
        endDate: rangeEnd,
      }),
    [businessId, orders, expenses, rangeStart, rangeEnd]
  );

  const goalCashFlow = useMemo(() => {
    if (!activeGoal) return cashFlow;
    return calculateCashFlow({
      businessId,
      orders,
      expenses,
      startDate: activeGoal.period_start,
      endDate: activeGoal.period_end,
    });
  }, [activeGoal, businessId, orders, expenses, cashFlow]);

  const goalResult = useMemo(
    () =>
      evaluateGoalVsActual({
        goal: activeGoal,
        cashFlow: goalCashFlow,
      }),
    [activeGoal, goalCashFlow]
  );

  const leaks = useMemo(
    () =>
      detectBusinessLeaks({
        cashFlow,
        goalResult,
        orders,
        leadsInfo: {
          overdueFollowUps: overdueCount,
          abandonedOrdersCount: abandonedCount,
        },
      }),
    [cashFlow, goalResult, orders, overdueCount, abandonedCount]
  );

  // Chart buckets across selected date range (up to 6 clean buckets)
  const chartBuckets = useMemo(() => {
    const startMs = Date.parse(`${rangeStart}T00:00:00Z`);
    const endMs = Date.parse(`${rangeEnd}T23:59:59Z`);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
      return [];
    }

    const totalDays = Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1);
    const bucketCount = totalDays <= 7 ? totalDays : totalDays <= 16 ? 4 : 4;
    const spanMs = (endMs - startMs + 1) / bucketCount;

    const buckets = Array.from({ length: bucketCount }, (_, idx) => {
      const bStart = new Date(startMs + idx * spanMs);
      const bEnd = new Date(startMs + (idx + 1) * spanMs - 1);
      const label =
        bucketCount === totalDays
          ? bStart.toISOString().slice(5, 10)
          : `P${idx + 1} (${bStart.toISOString().slice(5, 10)})`;
      return {
        label,
        startStr: bStart.toISOString().slice(0, 10),
        endStr: bEnd.toISOString().slice(0, 10),
        revenue: 0,
        expense: 0,
      };
    });

    for (const o of orders) {
      const st = String(o.order_status ?? o.status ?? "").trim().toLowerCase();
      if (!["confirmed", "completed", "delivered"].includes(st)) continue;
      const dStr = String(o.confirmed_at ?? o.created_at ?? "").slice(0, 10);
      if (!dStr || dStr < rangeStart || dStr > rangeEnd) continue;
      const idx = buckets.findIndex((b) => dStr >= b.startStr && dStr <= b.endStr);
      if (idx >= 0) {
        buckets[idx].revenue += parseMoney(o.total_amount ?? o.amount ?? 0);
      }
    }

    for (const e of expenses) {
      const dStr = String(e.expense_date ?? "").slice(0, 10);
      if (!dStr || dStr < rangeStart || dStr > rangeEnd) continue;
      const idx = buckets.findIndex((b) => dStr >= b.startStr && dStr <= b.endStr);
      if (idx >= 0) {
        buckets[idx].expense += parseMoney(e.amount);
      }
    }

    return buckets;
  }, [orders, expenses, rangeStart, rangeEnd]);

  const maxChartValue = useMemo(() => {
    let maxVal = 100;
    for (const b of chartBuckets) {
      maxVal = Math.max(maxVal, b.revenue, b.expense);
    }
    if (activeGoal) {
      maxVal = Math.max(maxVal, parseMoney(activeGoal.target_revenue));
    }
    return maxVal;
  }, [chartBuckets, activeGoal]);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);

    const amt = parseMoney(expAmount);
    if (!businessId) {
      setErrorMsg("আগে একটি বিজনেস সিলেক্ট করুন।");
      return;
    }
    if (amt <= 0) {
      setErrorMsg("সঠিক খরচের পরিমাণ (০-এর বেশি) লিখুন।");
      return;
    }

    setSavingExpense(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const { error } = await supabase.from("expenses").insert({
        business_id: businessId,
        category: expCategory,
        amount: amt,
        expense_date: expDate || todayISO(),
        note: expNote.trim() || null,
        created_by: userData?.user?.id ?? null,
      });

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      setExpAmount("");
      setExpNote("");
      setFeedback("খরচের হিসাব সফলভাবে সেভ হয়েছে।");
      await loadCashFlowData(businessId);
    } finally {
      setSavingExpense(false);
    }
  };

  const handleDeleteExpense = async (id: string) => {
    setFeedback(null);
    setErrorMsg(null);
    const { error } = await supabase.from("expenses").delete().eq("id", id).eq("business_id", businessId);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setFeedback("খরচের এন্ট্রি মুছে ফেলা হয়েছে।");
    await loadCashFlowData(businessId);
  };

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);

    if (!businessId) {
      setErrorMsg("আগে একটি বিজনেস সিলেক্ট করুন।");
      return;
    }
    if (!goalStart || !goalEnd || goalEnd < goalStart) {
      setErrorMsg("সঠিক শুরুর ও শেষের তারিখ দিন।");
      return;
    }

    const revTarget = parseMoney(goalRevenue);
    const unitsTarget = parseUnits(goalUnits);

    setSavingGoal(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const { data, error } = await supabase
        .from("sales_goals")
        .upsert(
          {
            business_id: businessId,
            period_type: goalPeriodType,
            label: goalLabel.trim() || `${goalStart} → ${goalEnd}`,
            period_start: goalStart,
            period_end: goalEnd,
            target_revenue: revTarget,
            target_units: unitsTarget,
            created_by: userData?.user?.id ?? null,
          },
          { onConflict: "business_id,period_type,period_start,period_end" }
        )
        .select()
        .single();

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      setFeedback("সেলস গোল সেভ/আপডেট হয়েছে।");
      await loadCashFlowData(businessId);
      if (data && typeof (data as { id?: unknown }).id === "string") {
        setSelectedGoalId((data as { id: string }).id);
      }
    } finally {
      setSavingGoal(false);
    }
  };

  const applyPresetMonth = (preset: "jan" | "feb") => {
    if (preset === "jan") {
      setGoalPeriodType("monthly");
      setGoalLabel("January Target");
      setGoalStart("2027-01-01");
      setGoalEnd("2027-01-31");
    } else {
      setGoalPeriodType("monthly");
      setGoalLabel("February Target");
      setGoalStart("2027-02-01");
      setGoalEnd("2027-02-28");
    }
  };

  return (
    <div className="space-y-6 p-4 sm:p-6">
      {/* Header & Business + Period Controls */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Cash Flow, Goals & Leak Tracker</h1>
          <p className="text-sm text-slate-500">
            আয়, খরচ (প্রোডাক্ট, অ্যাড, প্যাকেজিং, বেতন), লাভ-লস, টার্গেট বনাম অর্জন ও ঘাটতি বিশ্লেষণ
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {businesses.length > 0 && (
            <select
              value={businessId}
              onChange={(e) => setBusinessId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800"
            >
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name || b.id}
                </option>
              ))}
            </select>
          )}

          {(["weekly", "biweekly", "monthly"] as PeriodType[]).map((pt) => (
            <button
              key={pt}
              type="button"
              onClick={() => setPeriodType(pt)}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                periodType === pt
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              {pt === "weekly" ? "Weekly" : pt === "biweekly" ? "15 Days" : "Monthly"}
            </button>
          ))}
        </div>
      </div>

      {/* Custom Date Range Filter */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
        <span className="font-medium text-slate-600">Date Range:</span>
        <input
          type="date"
          value={rangeStart}
          onChange={(e) => setRangeStart(e.target.value)}
          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-800"
        />
        <span className="text-slate-400">to</span>
        <input
          type="date"
          value={rangeEnd}
          onChange={(e) => setRangeEnd(e.target.value)}
          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-800"
        />
        <span className="ml-auto text-xs text-slate-500">
          Confirmed Orders: <strong>{cashFlow.confirmedOrdersCount}</strong> | Sold Units:{" "}
          <strong>{cashFlow.totalSoldUnits}</strong>
        </span>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading cash flow & goals...
        </div>
      ) : (
        <>
          {/* Top KPI Summary Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Total Sales (Revenue)</div>
              <div className="mt-1 text-2xl font-bold text-emerald-700">
                ৳{cashFlow.grossRevenue.toLocaleString()}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Units sold: {cashFlow.totalSoldUnits}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Total Expenses</div>
              <div className="mt-1 text-2xl font-bold text-rose-600">
                ৳{cashFlow.totalExpenses.toLocaleString()}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Ads: ৳{cashFlow.expensesByCategory.ad_cost.toLocaleString()} | Pkg: ৳
                {cashFlow.expensesByCategory.packaging_cost.toLocaleString()}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Net Profit / Loss</div>
              <div
                className={`mt-1 text-2xl font-bold ${
                  cashFlow.netProfitOrLoss >= 0 ? "text-slate-900" : "text-rose-700"
                }`}
              >
                {cashFlow.netProfitOrLoss >= 0 ? "+" : "-"}৳
                {Math.abs(cashFlow.netProfitOrLoss).toLocaleString()}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Margin: {cashFlow.profitMarginPct}%
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Active Goal Achievement</div>
              <div className="mt-1 text-2xl font-bold text-indigo-700">
                {goalResult.status === "no_goal" ? "—" : `${goalResult.revenueAchievementPct}%`}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Units: {goalResult.actualUnits} / {goalResult.targetUnits || 0}
              </div>
            </div>
          </div>

          {/* Expense Breakdown by Category */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {CATEGORIES.map((cat) => (
              <div key={cat} className="rounded-xl border border-slate-200 bg-white p-3.5">
                <div className="text-[11px] font-medium text-slate-500">
                  {EXPENSE_CATEGORY_LABELS[cat]}
                </div>
                <div className="mt-1 text-base font-bold text-slate-900">
                  ৳{cashFlow.expensesByCategory[cat].toLocaleString()}
                </div>
              </div>
            ))}
          </div>

          {/* Graph + Target vs Actual */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            {/* Sales vs Expense Chart */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-2">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Sales vs Expense Graph ({defaultRange.label})
                  </h2>
                  <p className="text-xs text-slate-500">
                    সবুজ = Sales, লাল = Expenses
                  </p>
                </div>
              </div>

              {chartBuckets.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-400">
                  এই তারিখের পরিসরে কোনো গ্রাফ ডেটা নেই।
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid h-56 grid-cols-2 items-end gap-4 border-b border-slate-200 pb-3 sm:grid-cols-4">
                    {chartBuckets.map((b) => {
                      const revHeight = Math.max(4, Math.round((b.revenue / maxChartValue) * 100));
                      const expHeight = Math.max(4, Math.round((b.expense / maxChartValue) * 100));
                      return (
                        <div key={b.label} className="flex h-full flex-col justify-end items-center gap-1">
                          <div className="flex h-44 w-full items-end justify-center gap-2">
                            <div
                              title={`Sales: ৳${b.revenue.toLocaleString()}`}
                              style={{ height: `${revHeight}%` }}
                              className="w-6 rounded-t-md bg-emerald-500 transition-all"
                            />
                            <div
                              title={`Expense: ৳${b.expense.toLocaleString()}`}
                              style={{ height: `${expHeight}%` }}
                              className="w-6 rounded-t-md bg-rose-500 transition-all"
                            />
                          </div>
                          <div className="text-[11px] font-medium text-slate-600 text-center">
                            {b.label}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Target vs Actual Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900">Target vs Actual</h2>
                {goals.length > 0 && (
                  <select
                    value={selectedGoalId}
                    onChange={(e) => setSelectedGoalId(e.target.value)}
                    className="rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-800"
                  >
                    {goals.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label || `${g.period_start} (${g.period_type})`}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {goalResult.status === "no_goal" ? (
                <p className="text-sm text-slate-500">
                  এখনো কোনো সেলস গোল সেট করা হয়নি। নিচের ফর্ম থেকে জানুয়ারি বা ফেব্রুয়ারির টার্গেট সেট করুন।
                </p>
              ) : (
                <div className="space-y-4 text-sm">
                  <div>
                    <div className="flex justify-between text-xs font-medium text-slate-700">
                      <span>Revenue Target: ৳{goalResult.targetRevenue.toLocaleString()}</span>
                      <span>{goalResult.revenueAchievementPct}%</span>
                    </div>
                    <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        style={{ width: `${Math.min(100, goalResult.revenueAchievementPct)}%` }}
                        className="h-full rounded-full bg-indigo-600"
                      />
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      Actual: ৳{goalResult.actualRevenue.toLocaleString()} | Remaining: ৳
                      {goalResult.remainingRevenue.toLocaleString()}
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs font-medium text-slate-700">
                      <span>Units Target: {goalResult.targetUnits} pcs</span>
                      <span>{goalResult.unitsAchievementPct}%</span>
                    </div>
                    <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        style={{ width: `${Math.min(100, goalResult.unitsAchievementPct)}%` }}
                        className="h-full rounded-full bg-emerald-600"
                      />
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      Actual: {goalResult.actualUnits} pcs | Remaining: {goalResult.remainingUnits} pcs
                    </div>
                  </div>

                  <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
                    <div>
                      বাকি <strong>{goalResult.daysRemaining}</strong> দিনে প্রতিদিন প্রয়োজন:
                    </div>
                    <div>
                      • সেল: <strong>৳{goalResult.requiredDailyRevenue.toLocaleString()}</strong> / দিন
                    </div>
                    <div>
                      • পিস: <strong>{goalResult.requiredDailyUnits}</strong> pcs / দিন
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Leak & Bottleneck Detection */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              Leak & Bottleneck Detection (কোথায় ঘাটতি বা লিক হচ্ছে)
            </h2>
            {leaks.length === 0 ? (
              <p className="text-sm text-emerald-700">
                এই মুহূর্তে বড় কোনো ফলোআপ, অ্যাবান্ডনড অর্ডার বা নেট লসের সতর্কতা নেই।
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {leaks.map((item) => (
                  <div
                    key={item.id}
                    className={`rounded-xl border p-4 ${
                      item.severity === "high"
                        ? "border-rose-200 bg-rose-50/70"
                        : item.severity === "medium"
                        ? "border-amber-200 bg-amber-50/70"
                        : "border-sky-200 bg-sky-50/70"
                    }`}
                  >
                    <div className="text-sm font-bold text-slate-900">{item.title}</div>
                    <p className="mt-1 text-xs text-slate-700">{item.detail}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Forms: Add Expense & Set Sales Goal */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Add Expense Form */}
            <form
              onSubmit={handleAddExpense}
              className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
            >
              <h2 className="text-base font-bold text-slate-900">খরচ যোগ করুন (Expense Entry)</h2>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600">খাতের ধরন</label>
                  <select
                    value={expCategory}
                    onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {EXPENSE_CATEGORY_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600">টাকার পরিমাণ (BDT)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    placeholder="যেমন: 2500"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600">তারিখ</label>
                  <input
                    type="date"
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600">নোট (ঐচ্ছিক)</label>
                  <input
                    type="text"
                    value={expNote}
                    onChange={(e) => setExpNote(e.target.value)}
                    placeholder="যেমন: Jan Week 1 Ads / Box"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingExpense}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {savingExpense ? "Saving..." : "Save Expense"}
              </button>
            </form>

            {/* Set Sales Goal Form */}
            <form
              onSubmit={handleSaveGoal}
              className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900">সেলস গোল সেট করুন (Weekly / Monthly)</h2>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyPresetMonth("jan")}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Jan Preset
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPresetMonth("feb")}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Feb Preset
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600">পিরিয়ড টাইপ</label>
                  <select
                    value={goalPeriodType}
                    onChange={(e) => setGoalPeriodType(e.target.value as PeriodType)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
                  >
                    <option value="weekly">Weekly (সাপ্তাহিক)</option>
                    <option value="biweekly">15 Days (পাক্ষিক)</option>
                    <option value="monthly">Monthly (মাসিক)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600">লেবেল / নাম</label>
                  <input
                    type="text"
                    value={goalLabel}
                    onChange={(e) => setGoalLabel(e.target.value)}
                    placeholder="January Week 1 / February Target"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600">শুরুর তারিখ</label>
                  <input
                    type="date"
                    value={goalStart}
                    onChange={(e) => setGoalStart(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600">শেষের তারিখ</label>
                  <input
                    type="date"
                    value={goalEnd}
                    onChange={(e) => setGoalEnd(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600">সেল টার্গেট (টাকা)</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={goalRevenue}
                    onChange={(e) => setGoalRevenue(e.target.value)}
                    placeholder="যেমন: 200000"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600">টার্গেট পিস / অর্ডার</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={goalUnits}
                    onChange={(e) => setGoalUnits(e.target.value)}
                    placeholder="যেমন: 150"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingGoal}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {savingGoal ? "Saving Goal..." : "Save Sales Goal"}
              </button>
            </form>
          </div>

          {/* Recent Expenses List */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900">সাম্প্রতিক খরচের তালিকা</h2>
            {expenses.length === 0 ? (
              <p className="text-sm text-slate-500">এখনো কোনো খরচের এন্ট্রি যোগ করা হয়নি।</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {expenses.slice(0, 20).map((exp) => (
                  <div
                    key={exp.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">
                        ৳{parseMoney(exp.amount).toLocaleString()}
                      </span>{" "}
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                        {EXPENSE_CATEGORY_LABELS[exp.category as ExpenseCategory] || exp.category}
                      </span>{" "}
                      <span className="text-xs text-slate-500">• {exp.expense_date}</span>
                      {exp.note && <span className="ml-2 text-xs text-slate-600">— {exp.note}</span>}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteExpense(exp.id)}
                      className="text-xs font-medium text-rose-600 hover:underline"
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
