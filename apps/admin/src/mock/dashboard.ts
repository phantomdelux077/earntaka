export const dashboardPreview = {
  kpis: [
    { label: "Revenue", value: "$12,840.50", change: "+12.8%", trend: "up", note: "Sample only" },
    { label: "Active users", value: "8,492", change: "+8.2%", trend: "up", note: "Sample only" },
    { label: "Offerwall payouts", value: "$4,286.20", change: "+5.4%", trend: "up", note: "Sample only" },
    { label: "Pending withdrawals", value: "36", change: "Needs review", trend: "warning", note: "Sample only" },
    { label: "Chargeback rate", value: "0.42%", change: "-0.08%", trend: "down", note: "Sample only" },
  ],
  revenue: [
    { day: "Mon", revenue: 42, payouts: 25 },
    { day: "Tue", revenue: 58, payouts: 32 },
    { day: "Wed", revenue: 48, payouts: 28 },
    { day: "Thu", revenue: 72, payouts: 39 },
    { day: "Fri", revenue: 64, payouts: 35 },
    { day: "Sat", revenue: 86, payouts: 47 },
    { day: "Sun", revenue: 76, payouts: 41 },
  ],
  alerts: [
    { title: "Unusual conversion activity", detail: "A sample provider volume spike is shown here for layout preview.", severity: "high", time: "12 min ago" },
    { title: "Repeated withdrawal destination", detail: "Sample risk signal — no real account is being flagged.", severity: "medium", time: "38 min ago" },
    { title: "New device cluster detected", detail: "Illustrative alert only. Connect the risk API to populate this panel.", severity: "low", time: "1 hr ago" },
  ],
  withdrawals: [
    { id: "WD-20841", user: "sample_user_01", method: "LTC", amount: "0.042 LTC", usd: "$3.50", risk: "Low", status: "Pending" },
    { id: "WD-20840", user: "sample_user_02", method: "LTC", amount: "0.120 LTC", usd: "$10.00", risk: "Medium", status: "Pending" },
    { id: "WD-20839", user: "sample_user_03", method: "LTC", amount: "0.060 LTC", usd: "$5.00", risk: "High", status: "On hold" },
    { id: "WD-20838", user: "sample_user_04", method: "LTC", amount: "0.018 LTC", usd: "$1.50", risk: "Low", status: "Pending" },
  ],
} as const;
