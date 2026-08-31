import { describe, it, expect } from "vitest";
import {
  fmtMoney, fmtMoneyShort, fmtQty, fmtQtyShort, fmtDate, monthKey, monthLabel,
  csvEscape, getDueRecurringRules,
} from "./utils";

describe("fmtMoney", () => {
  it("formats with South Asian (lakh/crore) digit grouping, not Western thousands", () => {
    expect(fmtMoney(1234567)).toBe("LKR 12,34,567");
  });
  it("rounds to the nearest whole rupee", () => {
    expect(fmtMoney(1000.6)).toBe("LKR 1,001");
  });
  it("treats null/undefined as zero rather than throwing", () => {
    expect(fmtMoney(null)).toBe("LKR 0");
    expect(fmtMoney(undefined)).toBe("LKR 0");
  });
  it("handles negative amounts", () => {
    expect(fmtMoney(-5000)).toBe("LKR -5,000");
  });
});

describe("fmtMoneyShort", () => {
  it("uses K for thousands", () => {
    expect(fmtMoneyShort(2500)).toBe("LKR 2.5 K");
  });
  it("uses L for lakhs (100,000+)", () => {
    expect(fmtMoneyShort(250000)).toBe("LKR 2.5 L");
  });
  it("uses Cr for crores (10,000,000+)", () => {
    expect(fmtMoneyShort(15000000)).toBe("LKR 1.50 Cr");
  });
  it("shows small amounts plainly, no suffix", () => {
    expect(fmtMoneyShort(500)).toBe("LKR 500");
  });
});

describe("fmtQty — metric scale auto-selection", () => {
  it("uses grams for sub-1kg quantities", () => {
    expect(fmtQty(0.5)).toBe("500 g");
  });
  it("uses kg for normal quantities", () => {
    expect(fmtQty(45)).toBe("45 kg");
  });
  it("uses tonnes for 1000kg and above", () => {
    expect(fmtQty(2500)).toBe("2.5 t");
  });
  it("treats zero/null as 0 kg rather than blank or NaN", () => {
    expect(fmtQty(0)).toBe("0 kg");
    expect(fmtQty(null)).toBe("0 kg");
  });
});

describe("fmtDate", () => {
  it("formats an ISO date as DD Mon YYYY", () => {
    expect(fmtDate("2026-03-15")).toBe("15 Mar 2026");
  });
  it("returns a dash for missing dates instead of 'Invalid Date'", () => {
    expect(fmtDate(null)).toBe("-");
    expect(fmtDate("")).toBe("-");
  });
});

describe("monthKey / monthLabel", () => {
  it("extracts YYYY-MM from an ISO date", () => {
    expect(monthKey("2026-07-22")).toBe("2026-07");
  });
  it("falls back to 'unknown' for missing dates", () => {
    expect(monthKey(null)).toBe("unknown");
  });
  it("formats a month key as a short label", () => {
    expect(monthLabel("2026-07")).toBe("Jul 26");
  });
  it("labels the unknown bucket clearly instead of crashing", () => {
    expect(monthLabel("unknown")).toBe("Unknown");
  });
});

describe("csvEscape", () => {
  it("leaves plain values untouched", () => {
    expect(csvEscape("Kurunda")).toBe("Kurunda");
  });
  it("quotes and escapes values containing commas", () => {
    expect(csvEscape("Wild Waters, Cottage")).toBe('"Wild Waters, Cottage"');
  });
  it("doubles up internal quote characters", () => {
    expect(csvEscape('Say "hello"')).toBe('"Say ""hello"""');
  });
  it("treats null/undefined as an empty string, not the literal text 'null'", () => {
    expect(csvEscape(null)).toBe("");
    expect(csvEscape(undefined)).toBe("");
  });
});

describe("getDueRecurringRules", () => {
  const fixedToday = new Date("2026-06-15T10:00:00Z");

  const baseRule = {
    Recurring_ID: "REC-1",
    Active: true,
    Start_Date: "2026-01-01",
    End_Date: null,
    Day_Of_Month: 10,
    Last_Generated_Month: null,
  };

  it("includes an active rule whose day has already passed this month and hasn't been generated yet", () => {
    const result = getDueRecurringRules([baseRule], fixedToday);
    expect(result).toHaveLength(1);
  });

  it("excludes a rule already generated for the current month", () => {
    const rule = { ...baseRule, Last_Generated_Month: "2026-06-01" };
    expect(getDueRecurringRules([rule], fixedToday)).toHaveLength(0);
  });

  it("excludes a paused (inactive) rule", () => {
    const rule = { ...baseRule, Active: false };
    expect(getDueRecurringRules([rule], fixedToday)).toHaveLength(0);
  });

  it("excludes a rule whose day-of-month hasn't arrived yet this month", () => {
    const rule = { ...baseRule, Day_Of_Month: 20 }; // today is the 15th
    expect(getDueRecurringRules([rule], fixedToday)).toHaveLength(0);
  });

  it("excludes a rule that hasn't started yet", () => {
    const rule = { ...baseRule, Start_Date: "2026-12-01" };
    expect(getDueRecurringRules([rule], fixedToday)).toHaveLength(0);
  });

  it("excludes a rule that has already ended", () => {
    const rule = { ...baseRule, End_Date: "2026-05-31" };
    expect(getDueRecurringRules([rule], fixedToday)).toHaveLength(0);
  });

  it("includes a rule generated last month but not yet this month (the normal monthly-repeat case)", () => {
    const rule = { ...baseRule, Last_Generated_Month: "2026-05-01" };
    expect(getDueRecurringRules([rule], fixedToday)).toHaveLength(1);
  });
});
