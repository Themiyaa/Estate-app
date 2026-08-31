// Pure formatting and calculation helpers, extracted from App.jsx so
// they can be unit tested without needing to render any React component
// or talk to Supabase. See utils.test.js.

const lkrGrouping = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

export const fmtMoney = (n) => "LKR " + lkrGrouping.format(Math.round(n || 0));

export const fmtMoneyShort = (n) => {
  const v = n || 0;
  const abs = Math.abs(v);
  if (abs >= 10000000) return "LKR " + (v / 10000000).toFixed(2) + " Cr"; // 1 Crore = 10,000,000
  if (abs >= 100000) return "LKR " + (v / 100000).toFixed(1) + " L";      // 1 Lakh = 100,000
  if (abs >= 1000) return "LKR " + (v / 1000).toFixed(1) + " K";
  return "LKR " + Math.round(v);
};

// Metric-scale quantity formatter: g / kg / t, auto-selecting the cleanest unit
export const fmtQty = (kgValue) => {
  const v = kgValue || 0;
  const abs = Math.abs(v);
  if (abs === 0) return "0 kg";
  if (abs >= 1000) return (v / 1000).toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " t";
  if (abs < 1) return Math.round(v * 1000).toLocaleString("en-IN") + " g";
  return v.toLocaleString("en-IN", { maximumFractionDigits: 1 }) + " kg";
};

export const fmtQtyShort = (kgValue) => {
  const v = kgValue || 0;
  const abs = Math.abs(v);
  if (abs >= 1000) return (v / 1000).toFixed(1) + "t";
  return Math.round(v) + "kg";
};

export const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "-";

export const monthKey = (d) => (d ? d.slice(0, 7) : "unknown");

export const monthLabel = (key) => {
  if (key === "unknown") return "Unknown";
  const [y, m] = key.split("-");
  return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
};

export const csvEscape = (v) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

// `today` is injectable (defaults to now) specifically so tests can pass
// a fixed date and get deterministic results instead of depending on
// whatever day the test happens to run.
export function getDueRecurringRules(rules, today = new Date()) {
  const todayStr = today.toISOString().slice(0, 10);
  const todayDay = today.getDate();
  const currentMonthStart = todayStr.slice(0, 7) + "-01";
  return rules.filter((r) => {
    if (!r.Active) return false;
    if (r.Start_Date > todayStr) return false;
    if (r.End_Date && r.End_Date < todayStr) return false;
    if (r.Last_Generated_Month === currentMonthStart) return false;
    if (todayDay < r.Day_Of_Month) return false;
    return true;
  });
}
