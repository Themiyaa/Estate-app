import React, { useState, useMemo, useEffect, useRef } from "react";
import {
  LayoutGrid, Map, Receipt, Leaf, PieChart as PieIcon, ChevronRight,
  Search, TrendingUp, TrendingDown, Wallet, Users, Sprout, ChevronLeft, ChevronDown,
  Plus, X, Download, Printer, FileText, Check, Pencil, Trash2, Undo2, Menu,
  Package, PiggyBank, BarChart3, Contact, AlertTriangle, ArrowUp, ArrowDown, Inbox,
  Lock, ShieldCheck, LogOut, Paperclip, Factory, Scale, Repeat, CalendarClock
} from "lucide-react";
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  BarChart, Bar, PieChart, Pie, Cell, Legend
} from "recharts";
import Papa from "papaparse";
import {
  loadAllData, insertTransaction, updateTransaction, deleteTransaction,
  insertBuyer, insertTeaSalesBatch, postSalesAllocation, insertHarvestPluckerDetails,
  insertRecurringRule, updateRecurringRule, postRecurringOccurrence, skipRecurringOccurrence,
  insertBudgetLine, insertHarvest, insertInventoryMovement, insertInventoryItem, updateInventoryItem,
  uploadReceipt, getReceiptSignedUrl, subscribeToTable,
} from "./dataLoader";

export let DATA = {
  Item_Units: [], Crop_Metrics: [], Expense_Categories: [], Expense_Sub_Categories: [],
  Income_Categories: [], Labor_Task_Types: [], Material_Types: [], Owners: [], Lands: [],
  Land_Owners: [], Sub_Properties: [], Laborers: [], Suppliers: [], Buyers: [],
  Crop_Harvest_Log: [], Transactions: [], Inventory_Items: [], Inventory_Movements: [],
  Budget_Planning: [],
};

/* ---------------------------------------------------------------------
   Lookups — these are rebuilt every time live data arrives from Supabase
   (see setLiveData below), rather than computed once at module load.
--------------------------------------------------------------------- */
const byId = (arr, key) => Object.fromEntries(arr.map((r) => [r[key], r]));

export let ownersById = {};
export let landsById = {};
export let subPropsById = {};
export let cropById = {};
export let expCatById = {};
export let expSubCatById = {};
export let incCatById = {};
export let laborersById = {};
export let taskById = {};
export let inventoryItemsById = {};
export let materialTypeById = {};
export let supplierById = {};
export let buyerById = {};
export let landOwnersByLand = {};
export let subPropsByLand = {};

function rebuildLookups() {
  ownersById = byId(DATA.Owners, "Owner_ID");
  landsById = byId(DATA.Lands, "Land_ID");
  subPropsById = byId(DATA.Sub_Properties, "Sub_Property_ID");
  cropById = byId(DATA.Crop_Metrics, "Crop_Type_ID");
  expCatById = byId(DATA.Expense_Categories, "Expense_Category_ID");
  expSubCatById = byId(DATA.Expense_Sub_Categories, "Expense_Sub_Category_ID");
  incCatById = byId(DATA.Income_Categories, "Income_Category_ID");
  laborersById = byId(DATA.Laborers, "Laborer_ID");
  taskById = byId(DATA.Labor_Task_Types, "Labor_Task_ID");
  inventoryItemsById = byId(DATA.Inventory_Items, "Item_ID");
  materialTypeById = byId(DATA.Material_Types, "Material_Type_ID");
  supplierById = byId(DATA.Suppliers, "Supplier_ID");
  buyerById = byId(DATA.Buyers, "Buyer_ID");

  landOwnersByLand = {};
  DATA.Land_Owners.forEach((lo) => {
    (landOwnersByLand[lo.Land_ID] ||= []).push(lo);
  });
  subPropsByLand = {};
  DATA.Sub_Properties.forEach((sp) => {
    (subPropsByLand[sp.Land_ID] ||= []).push(sp);
  });
}

// Called by Root.jsx once data has been fetched from Supabase (and again
// whenever a realtime update or a write completes). This is the one and
// only place DATA gets replaced.
export function setLiveData(newData) {
  DATA = newData;
  rebuildLookups();
}

// Heuristic flag for rows carried over from the source workbook with
// misaligned columns (see the Inventory_Items column-shift issue).
// We surface these rather than silently "fixing" them with guesses.
function isSuspiciousInventoryItem(item) {
  if (item.Land_ID && !landsById[item.Land_ID]) return true;
  if (item.Is_Inventory_Controlled !== null && item.Is_Inventory_Controlled !== undefined &&
      typeof item.Is_Inventory_Controlled !== "boolean") return true;
  if (item.Purchase_Date) {
    const y = new Date(item.Purchase_Date).getFullYear();
    if (y < 2000 || y > 2035) return true;
  }
  return false;
}

import {
  fmtMoney, fmtMoneyShort, fmtQty, fmtQtyShort, fmtDate, monthKey, monthLabel,
  csvEscape, getDueRecurringRules,
} from "./utils";

function downloadCSV(filename, rows) {
  const csv = rows.map((r) => r.map(csvEscape).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ---------------------------------------------------------------------
   Derived data
--------------------------------------------------------------------- */
function useDerived(txs) {
  return useMemo(() => {
    const totalIncome = txs.filter((t) => t.Tx_Flow === "Income").reduce((s, t) => s + (t.Total_Amount || 0), 0);
    const totalExpense = txs.filter((t) => t.Tx_Flow === "Expense").reduce((s, t) => s + (t.Total_Amount || 0), 0);

    const monthlyMap = {};
    txs.forEach((t) => {
      const k = monthKey(t.Date);
      monthlyMap[k] ||= { month: k, income: 0, expense: 0 };
      if (t.Tx_Flow === "Income") monthlyMap[k].income += t.Total_Amount || 0;
      else monthlyMap[k].expense += t.Total_Amount || 0;
    });
    const monthly = Object.values(monthlyMap)
      .filter((m) => m.month !== "unknown")
      .sort((a, b) => (a.month > b.month ? 1 : -1))
      .map((m) => ({ ...m, label: monthLabel(m.month), net: m.income - m.expense }));

    const expByCatMap = {};
    txs.filter((t) => t.Tx_Flow === "Expense").forEach((t) => {
      const name = expCatById[t.Expense_Category_ID]?.Category_Name || "Uncategorized";
      expByCatMap[name] = (expByCatMap[name] || 0) + (t.Total_Amount || 0);
    });
    const expByCat = Object.entries(expByCatMap)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);

    const landStats = {};
    DATA.Lands.forEach((l) => {
      landStats[l.Land_ID] = {
        land: l, income: 0, expense: 0, txCount: 0,
        owners: (landOwnersByLand[l.Land_ID] || []).map((lo) => ({
          name: ownersById[lo.Owner_ID]?.Owner_Name || lo.Owner_ID,
          share: lo.Share_Percentage,
        })),
        subProps: subPropsByLand[l.Land_ID] || [],
      };
    });
    txs.forEach((t) => {
      const s = landStats[t.Land_ID];
      if (!s) return;
      s.txCount += 1;
      if (t.Tx_Flow === "Income") s.income += t.Total_Amount || 0;
      else s.expense += t.Total_Amount || 0;
    });

    const ownerPnL = {};
    DATA.Owners.forEach((o) => (ownerPnL[o.Owner_ID] = { owner: o, income: 0, expense: 0 }));
    txs.forEach((t) => {
      const shares = landOwnersByLand[t.Land_ID] || [];
      shares.forEach((lo) => {
        const pct = (lo.Share_Percentage || 0) / 100;
        const bucket = ownerPnL[lo.Owner_ID];
        if (!bucket) return;
        if (t.Tx_Flow === "Income") bucket.income += (t.Total_Amount || 0) * pct;
        else bucket.expense += (t.Total_Amount || 0) * pct;
      });
    });

    const harvestByLandMonth = {};
    DATA.Crop_Harvest_Log.forEach((h) => {
      const k = monthKey(h.Date);
      harvestByLandMonth[k] ||= { month: k, qty: 0 };
      harvestByLandMonth[k].qty += h.Quantity || 0;
    });
    const harvestTrend = Object.values(harvestByLandMonth)
      .filter((m) => m.month !== "unknown")
      .sort((a, b) => (a.month > b.month ? 1 : -1))
      .map((m) => ({ ...m, label: monthLabel(m.month) }));

    const harvestByLand = {};
    DATA.Crop_Harvest_Log.forEach((h) => {
      harvestByLand[h.Land_ID] = (harvestByLand[h.Land_ID] || 0) + (h.Quantity || 0);
    });

    const onHandByItem = {};
    DATA.Inventory_Items.forEach((it) => {
      onHandByItem[it.Item_ID] = it.Quantity_Initial || 0;
    });
    DATA.Inventory_Movements.forEach((m) => {
      if (!(m.Item_ID in onHandByItem)) return;
      if (m.To_Land_ID) onHandByItem[m.Item_ID] += m.Quantity || 0;
      if (m.From_Land_ID) onHandByItem[m.Item_ID] -= m.Quantity || 0;
    });
    const lowStockItems = DATA.Inventory_Items.filter((it) =>
      it.Reorder_Level != null && onHandByItem[it.Item_ID] <= it.Reorder_Level
    );

    return { totalIncome, totalExpense, monthly, expByCat, landStats, ownerPnL, harvestTrend, harvestByLand, onHandByItem, lowStockItems };
  }, [txs]);
}

/* ---------------------------------------------------------------------
   NOTE: the old usePersistedList (window.storage-based "shared" hack)
   has been removed entirely. Real writes now go straight to Supabase via
   insertTransaction/updateTransaction/deleteTransaction/insertBudgetLine
   in dataLoader.js, and DATA.Transactions / DATA.Budget_Planning already
   contain everything — no local merging needed anymore.
--------------------------------------------------------------------- */

function EmptyState({ icon: Icon = Inbox, title, message, action }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-4">
      <div className="rounded-full bg-stone-100 p-3 mb-3">
        <Icon size={20} className="text-stone-400" />
      </div>
      <div className="text-sm font-medium text-stone-700">{title}</div>
      {message && <div className="text-xs text-stone-400 mt-1 max-w-xs">{message}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* ---------------------------------------------------------------------
   Shared UI atoms
--------------------------------------------------------------------- */
const PIE_COLORS = ["#065f46", "#b45309", "#7c2d12", "#374151", "#0e7490", "#854d0e", "#4d7c0f"];

function KPICard({ label, value, icon: Icon, tone = "emerald", sub }) {
  const toneMap = {
    emerald: "bg-emerald-50 text-emerald-800 border-emerald-200",
    amber: "bg-amber-50 text-amber-800 border-amber-200",
    stone: "bg-stone-50 text-stone-800 border-stone-200",
    rose: "bg-rose-50 text-rose-800 border-rose-200",
  };
  return (
    <div className="flex-1 min-w-[180px] rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-medium uppercase tracking-wide text-stone-500">{label}</span>
        <span className={`rounded-lg border p-1.5 ${toneMap[tone]}`}>
          <Icon size={16} />
        </span>
      </div>
      <div className="font-serif text-2xl text-stone-900" style={{ fontVariantNumeric: "tabular-nums" }}>{value}</div>
      {sub && <div className="text-xs text-stone-400 mt-1">{sub}</div>}
    </div>
  );
}

function SectionCard({ title, action, children, className = "" }) {
  return (
    <div className={`rounded-xl border border-stone-200 bg-white p-5 shadow-sm ${className}`}>
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-serif text-lg text-stone-900">{title}</h3>
        {action}
      </div>
      {children}
    </div>
  );
}

function Badge({ children, tone = "stone" }) {
  const toneMap = {
    stone: "bg-stone-100 text-stone-700",
    emerald: "bg-emerald-100 text-emerald-800",
    amber: "bg-amber-100 text-amber-800",
    rose: "bg-rose-100 text-rose-800",
  };
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${toneMap[tone]}`}>{children}</span>;
}

/* ---------------------------------------------------------------------
   Add Transaction Modal
--------------------------------------------------------------------- */
function AddTransactionModal({ onClose, onSave, initial = null }) {
  const isEdit = !!initial;
  const [flow, setFlow] = useState(initial?.Tx_Flow || "Income");
  const [date, setDate] = useState(initial?.Date || new Date().toISOString().slice(0, 10));
  const [landId, setLandId] = useState(initial?.Land_ID || DATA.Lands[0]?.Land_ID || "");
  const [subPropId, setSubPropId] = useState(initial?.Sub_Property_ID || "");
  const [incCat, setIncCat] = useState(initial?.Income_Category_ID || DATA.Income_Categories[0]?.Income_Category_ID || "");
  const [expCat, setExpCat] = useState(initial?.Expense_Category_ID || DATA.Expense_Categories[0]?.Expense_Category_ID || "");
  const [expSubCat, setExpSubCat] = useState(initial?.Expense_Sub_Category_ID || "");
  const [amount, setAmount] = useState(initial ? String(initial.Total_Amount) : "");
  const [notes, setNotes] = useState(initial?.Notes || "");
  const [receiptFile, setReceiptFile] = useState(null);
  const [existingReceiptPath, setExistingReceiptPath] = useState(initial?.Receipt_Path || null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const subProps = subPropsByLand[landId] || [];
  const expSubOptions = DATA.Expense_Sub_Categories.filter((sc) => sc.Expense_Category_ID === expCat);

  const handleSubmit = async () => {
    setError("");
    const amt = parseFloat(amount);
    if (!landId) return setError("Select a land.");
    if (!amt || amt <= 0) return setError("Enter a valid amount greater than 0.");
    if (flow === "Income" && !incCat) return setError("Select an income category.");
    if (flow === "Expense" && !expCat) return setError("Select an expense category.");

    const transactionId = isEdit ? initial.Transaction_ID : "TXN-C" + Date.now().toString(36).toUpperCase();

    const tx = {
      Transaction_ID: transactionId,
      Date: date,
      Tx_Flow: flow,
      Land_ID: landId,
      Sub_Property_ID: subPropId || null,
      Income_Category_ID: flow === "Income" ? incCat : null,
      Expense_Category_ID: flow === "Expense" ? expCat : null,
      Expense_Sub_Category_ID: flow === "Expense" ? (expSubCat || null) : null,
      Total_Amount: amt,
      Notes: notes || "",
      Created_By: isEdit ? (initial.Created_By || "manual-entry") : "manual-entry",
      Created_Datetime: isEdit ? initial.Created_Datetime : new Date().toISOString(),
      Edited_Datetime: isEdit ? new Date().toISOString() : undefined,
      Receipt_Path: existingReceiptPath,
      _receiptFile: receiptFile, // handled by the caller, not sent to the DB directly
    };
    setSaving(true);
    await onSave(tx);
    setSaving(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-stone-900/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div
        className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200">
          <h3 className="font-serif text-lg text-stone-900">{isEdit ? "Edit Transaction" : "New Transaction"}</h3>
          <button onClick={onClose} className="text-stone-400 hover:text-stone-700">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex rounded-lg border border-stone-200 p-1 bg-stone-50">
            {["Income", "Expense"].map((f) => (
              <button
                key={f}
                onClick={() => setFlow(f)}
                className={`flex-1 rounded-md py-1.5 text-sm font-medium transition-colors ${
                  flow === f
                    ? f === "Income" ? "bg-emerald-700 text-white" : "bg-amber-700 text-white"
                    : "text-stone-500"
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Date</label>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Amount (Rs.)</label>
              <input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600" />
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Land</label>
            <select value={landId} onChange={(e) => { setLandId(e.target.value); setSubPropId(""); }}
              className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
              {DATA.Lands.map((l) => <option key={l.Land_ID} value={l.Land_ID}>{l.Land_Name}</option>)}
            </select>
          </div>

          {subProps.length > 0 && (
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Sub-Property (optional)</label>
              <select value={subPropId} onChange={(e) => setSubPropId(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                <option value="">None</option>
                {subProps.map((sp) => <option key={sp.Sub_Property_ID} value={sp.Sub_Property_ID}>{sp.Sub_Property_Name}</option>)}
              </select>
            </div>
          )}

          {flow === "Income" ? (
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Income Category</label>
              <select value={incCat} onChange={(e) => setIncCat(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                {DATA.Income_Categories.map((c) => <option key={c.Income_Category_ID} value={c.Income_Category_ID}>{c.Income_Name}</option>)}
              </select>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-stone-500 mb-1 block">Expense Category</label>
                <select value={expCat} onChange={(e) => { setExpCat(e.target.value); setExpSubCat(""); }}
                  className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                  {DATA.Expense_Categories.map((c) => <option key={c.Expense_Category_ID} value={c.Expense_Category_ID}>{c.Category_Name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-stone-500 mb-1 block">Sub-Category</label>
                <select value={expSubCat} onChange={(e) => setExpSubCat(e.target.value)}
                  className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                  <option value="">None</option>
                  {expSubOptions.map((c) => <option key={c.Expense_Sub_Category_ID} value={c.Expense_Sub_Category_ID}>{c.Sub_Category_Name}</option>)}
                </select>
              </div>
            </div>
          )}

          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Notes (optional)</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2}
              className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
          </div>

          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Receipt (optional)</label>
            {existingReceiptPath && !receiptFile && (
              <div className="flex items-center justify-between rounded-lg border border-stone-200 px-3 py-2 text-sm text-stone-600 mb-2">
                <span className="flex items-center gap-1.5"><Paperclip size={13} /> Receipt attached</span>
                <button type="button" onClick={() => setExistingReceiptPath(null)} className="text-xs text-rose-600 hover:underline">Remove</button>
              </div>
            )}
            <input type="file" accept="image/*,application/pdf"
              onChange={(e) => setReceiptFile(e.target.files[0] || null)}
              className="w-full text-sm text-stone-600 file:mr-3 file:rounded-lg file:border-0 file:bg-stone-100 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-stone-700 hover:file:bg-stone-200" />
          </div>

          {error && <div className="text-xs text-rose-600 bg-rose-50 rounded-lg px-3 py-2">{error}</div>}
        </div>

        <div className="flex gap-2 px-5 py-4 border-t border-stone-200">
          <button onClick={onClose} className="flex-1 rounded-lg border border-stone-200 py-2 text-sm font-medium text-stone-600 hover:bg-stone-50">
            Cancel
          </button>
          <button onClick={handleSubmit} disabled={saving}
            className="flex-1 rounded-lg bg-emerald-700 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60 flex items-center justify-center gap-1.5">
            {saving ? "Saving..." : (isEdit ? "Save Changes" : "Save Transaction")}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------
   Add Harvest Modal
--------------------------------------------------------------------- */
function AddHarvestModal({ onClose, onSave }) {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [landId, setLandId] = useState(DATA.Lands[0]?.Land_ID || "");
  const [subPropId, setSubPropId] = useState("");
  const [laborerId, setLaborerId] = useState("");
  const [buyerId, setBuyerId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [splitByPlucker, setSplitByPlucker] = useState(false);
  const [pluckerRows, setPluckerRows] = useState([{ Laborer_ID: "", Allocated_Qty: "" }]);

  const subProps = subPropsByLand[landId] || [];
  const totalQty = parseFloat(quantity) || 0;
  const pluckerTotal = pluckerRows.reduce((s, p) => s + (parseFloat(p.Allocated_Qty) || 0), 0);
  const pluckerRemaining = totalQty - pluckerTotal;

  const addPluckerRow = () => setPluckerRows((rs) => [...rs, { Laborer_ID: "", Allocated_Qty: "" }]);
  const removePluckerRow = (i) => setPluckerRows((rs) => rs.filter((_, idx) => idx !== i));
  const updatePluckerRow = (i, field, value) =>
    setPluckerRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, [field]: value } : r)));

  const handleSubmit = async () => {
    setError("");
    const qty = parseFloat(quantity);
    if (!landId) return setError("Select a land.");
    if (!qty || qty <= 0) return setError("Enter a valid quantity greater than 0.");

    let validPluckers = [];
    if (splitByPlucker) {
      validPluckers = pluckerRows.filter((p) => p.Laborer_ID && parseFloat(p.Allocated_Qty) > 0);
      if (validPluckers.length === 0) return setError("Add at least one plucker with a name and quantity, or turn off the split.");
    }

    const h = {
      Harvest_ID: "HRV-C" + Date.now().toString(36).toUpperCase(),
      Date: date,
      Land_ID: landId,
      Sub_Property_ID: subPropId || null,
      Laborer_ID: splitByPlucker ? null : (laborerId || null),
      Quantity: qty,
      Buyer_ID: buyerId || null,
      Plucker_Count: splitByPlucker ? validPluckers.length : null,
      Notes: notes || "",
      Created_By: "manual-entry",
      Created_Datetime: new Date().toISOString(),
      _pluckers: splitByPlucker ? validPluckers.map((p) => ({ ...p, Allocated_Qty: parseFloat(p.Allocated_Qty) })) : null,
    };
    setSaving(true);
    try {
      await onSave(h);
      onClose();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-stone-900/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200">
          <h3 className="font-serif text-lg text-stone-900">Log Harvest</h3>
          <button onClick={onClose} className="text-stone-400 hover:text-stone-700"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Date</label>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Total Quantity (kg)</label>
              <input type="number" min="0" step="0.01" value={quantity} onChange={(e) => setQuantity(e.target.value)}
                placeholder="0.0"
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600" />
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Land</label>
            <select value={landId} onChange={(e) => { setLandId(e.target.value); setSubPropId(""); }}
              className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
              {DATA.Lands.map((l) => <option key={l.Land_ID} value={l.Land_ID}>{l.Land_Name}</option>)}
            </select>
          </div>

          {subProps.length > 0 && (
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Sub-Property (optional)</label>
              <select value={subPropId} onChange={(e) => setSubPropId(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                <option value="">None</option>
                {subProps.map((sp) => <option key={sp.Sub_Property_ID} value={sp.Sub_Property_ID}>{sp.Sub_Property_Name}</option>)}
              </select>
            </div>
          )}

          <label className="flex items-center gap-2 text-sm text-stone-600 cursor-pointer">
            <input type="checkbox" checked={splitByPlucker} onChange={(e) => setSplitByPlucker(e.target.checked)}
              className="rounded border-stone-300 text-emerald-600 focus:ring-emerald-600" />
            Record who plucked how much (multiple pluckers)
          </label>

          {splitByPlucker ? (
            <div className="space-y-2">
              {pluckerRows.map((p, i) => (
                <div key={i} className="flex gap-2 items-center">
                  <select value={p.Laborer_ID} onChange={(e) => updatePluckerRow(i, "Laborer_ID", e.target.value)}
                    className="flex-1 rounded-lg border border-stone-200 px-2 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                    <option value="">Select laborer...</option>
                    {DATA.Laborers.map((l) => <option key={l.Laborer_ID} value={l.Laborer_ID}>{l.Labor_Name}</option>)}
                  </select>
                  <input type="number" min="0" step="0.01" value={p.Allocated_Qty}
                    onChange={(e) => updatePluckerRow(i, "Allocated_Qty", e.target.value)}
                    placeholder="kg"
                    className="w-24 rounded-lg border border-stone-200 px-2 py-1.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600" />
                  {pluckerRows.length > 1 && (
                    <button type="button" onClick={() => removePluckerRow(i)} className="text-stone-400 hover:text-rose-600">
                      <X size={15} />
                    </button>
                  )}
                </div>
              ))}
              <button type="button" onClick={addPluckerRow} className="text-xs text-emerald-700 font-medium hover:underline">
                + Add another plucker
              </button>
              {totalQty > 0 && (
                <div className={`text-xs rounded-lg px-3 py-2 ${
                  Math.abs(pluckerRemaining) < 0.01 ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"
                }`}>
                  {Math.abs(pluckerRemaining) < 0.01
                    ? "Pluckers' quantities match the total."
                    : `${pluckerRemaining > 0 ? pluckerRemaining.toFixed(1) + " kg unassigned" : Math.abs(pluckerRemaining).toFixed(1) + " kg over the total"}`}
                </div>
              )}
            </div>
          ) : (
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Laborer (optional)</label>
              <select value={laborerId} onChange={(e) => setLaborerId(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                <option value="">None</option>
                {DATA.Laborers.map((l) => <option key={l.Laborer_ID} value={l.Laborer_ID}>{l.Labor_Name}</option>)}
              </select>
            </div>
          )}

          {DATA.Buyers.length > 0 && (
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Buyer (optional)</label>
              <select value={buyerId} onChange={(e) => setBuyerId(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                <option value="">None</option>
                {DATA.Buyers.map((b) => <option key={b.Buyer_ID} value={b.Buyer_ID}>{b.Buyer_Name}</option>)}
              </select>
            </div>
          )}

          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Notes (optional)</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2}
              className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
          </div>

          {error && <div className="text-xs text-rose-600 bg-rose-50 rounded-lg px-3 py-2">{error}</div>}
        </div>

        <div className="flex gap-2 px-5 py-4 border-t border-stone-200">
          <button onClick={onClose} className="flex-1 rounded-lg border border-stone-200 py-2 text-sm font-medium text-stone-600 hover:bg-stone-50">Cancel</button>
          <button onClick={handleSubmit} disabled={saving}
            className="flex-1 rounded-lg bg-emerald-700 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60">
            {saving ? "Saving..." : "Save Harvest Entry"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------
   Add Inventory Movement Modal
--------------------------------------------------------------------- */
const MOVEMENT_TYPES = ["Purchase", "Transfer", "Consumption", "Disposal", "Adjustment"];

/* ---------------------------------------------------------------------
   Add Inventory Item Modal — creates a brand new item in the catalog.
   Once saved, it's a normal row in inventory_items, so it shows up
   automatically everywhere items are listed (Inventory page, this
   dropdown, future movements) — nothing else needs to change.
--------------------------------------------------------------------- */
function AddInventoryItemModal({ onClose, onSave, initial = null }) {
  const isEdit = !!initial;
  const [name, setName] = useState(initial?.Item_Name || "");
  const [category, setCategory] = useState(initial?.Item_Category || "");
  const [materialTypeId, setMaterialTypeId] = useState(initial?.Material_Type_ID || "");
  const [unitId, setUnitId] = useState(initial?.Unit_ID || "");
  const [unitValue, setUnitValue] = useState(initial?.Unit_Value != null ? String(initial.Unit_Value) : "");
  const [landId, setLandId] = useState(initial?.Land_ID || "");
  const [supplierId, setSupplierId] = useState(initial?.Supplier_ID || "");
  const [purchaseDate, setPurchaseDate] = useState(initial?.Purchase_Date?.slice(0, 10) || new Date().toISOString().slice(0, 10));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const existingCategories = [...new Set(DATA.Inventory_Items.map((i) => i.Item_Category).filter(Boolean))];

  const handleSubmit = async () => {
    setError("");
    if (!name.trim()) return setError("Give the item a name.");

    const item = {
      Item_ID: isEdit ? initial.Item_ID : "ITM-C" + Date.now().toString(36).toUpperCase(),
      Item_Name: name.trim(),
      Item_Category: category || null,
      Material_Type_ID: materialTypeId || null,
      Unit_ID: unitId || null,
      Unit_Value: unitValue ? parseFloat(unitValue) : null,
      Land_ID: landId || null,
      Supplier_ID: supplierId || null,
      Purchase_Date: purchaseDate || null,
    };
    setSaving(true);
    try {
      await onSave(item);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-stone-900/50 flex items-center justify-center z-[60] p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200">
          <h3 className="font-serif text-lg text-stone-900">{isEdit ? "Edit Inventory Item" : "New Inventory Item"}</h3>
          <button onClick={onClose} className="text-stone-400 hover:text-stone-700"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Item Name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} autoFocus
              placeholder="e.g. Fertilizer - NPK 20:20:20"
              className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
          </div>

          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Category (optional)</label>
            <input value={category} onChange={(e) => setCategory(e.target.value)} list="item-category-options"
              placeholder="e.g. Consumable, Equipment, Fertilizer"
              className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
            <datalist id="item-category-options">
              {existingCategories.map((c) => <option key={c} value={c} />)}
            </datalist>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Material Type (optional)</label>
              <select value={materialTypeId} onChange={(e) => setMaterialTypeId(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                <option value="">None</option>
                {DATA.Material_Types.map((m) => <option key={m.Material_Type_ID} value={m.Material_Type_ID}>{m.Material_Name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Unit (optional)</label>
              <select value={unitId} onChange={(e) => setUnitId(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                <option value="">None</option>
                {DATA.Item_Units.map((u) => <option key={u.Unit_ID} value={u.Unit_ID}>{u.Unit_Name}</option>)}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Unit Value (optional)</label>
              <input type="number" min="0" step="0.01" value={unitValue} onChange={(e) => setUnitValue(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600" />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Purchase Date</label>
              <input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Assigned Land (optional)</label>
              <select value={landId} onChange={(e) => setLandId(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                <option value="">Unassigned</option>
                {DATA.Lands.map((l) => <option key={l.Land_ID} value={l.Land_ID}>{l.Land_Name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Supplier (optional)</label>
              <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                <option value="">None</option>
                {DATA.Suppliers.map((s) => <option key={s.Supplier_ID} value={s.Supplier_ID}>{s.Supplier_Name}</option>)}
              </select>
            </div>
          </div>

          {error && <div className="text-xs text-rose-600 bg-rose-50 rounded-lg px-3 py-2">{error}</div>}
        </div>

        <div className="flex gap-2 px-5 py-4 border-t border-stone-200">
          <button onClick={onClose} className="flex-1 rounded-lg border border-stone-200 py-2 text-sm font-medium text-stone-600 hover:bg-stone-50">Cancel</button>
          <button onClick={handleSubmit} disabled={saving}
            className="flex-1 rounded-lg bg-emerald-700 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60">
            {saving ? "Saving..." : (isEdit ? "Save Changes" : "Add Item")}
          </button>
        </div>
      </div>
    </div>
  );
}

function AddMovementModal({ onClose, onSave, onAddItem }) {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [itemId, setItemId] = useState(DATA.Inventory_Items[0]?.Item_ID || "");
  const [movementType, setMovementType] = useState("Transfer");
  const [fromLandId, setFromLandId] = useState("");
  const [toLandId, setToLandId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [showAddItem, setShowAddItem] = useState(false);

  const needsFrom = movementType === "Transfer" || movementType === "Consumption" || movementType === "Disposal";
  const needsTo = movementType === "Transfer" || movementType === "Purchase";

  const handleNewItem = async (item) => {
    await onAddItem(item); // inserts + refreshes DATA.Inventory_Items
    setItemId(item.Item_ID); // auto-select the item just created
  };

  const handleSubmit = async () => {
    setError("");
    const qty = parseFloat(quantity);
    if (!itemId) return setError("Select an item.");
    if (!qty || qty <= 0) return setError("Enter a valid quantity greater than 0.");
    if (needsFrom && !fromLandId) return setError(`${movementType} needs a "from" land.`);
    if (needsTo && !toLandId) return setError(`${movementType} needs a "to" land.`);

    const m = {
      Movement_ID: "IMV-C" + Date.now().toString(36).toUpperCase(),
      Date: date,
      Item_ID: itemId,
      Movement_Type: movementType,
      From_Land_ID: needsFrom ? fromLandId : null,
      From_Sub_Property_ID: null,
      To_Land_ID: needsTo ? toLandId : null,
      To_Sub_Property_ID: null,
      Quantity: qty,
      Notes: notes || "",
      Created_By: "manual-entry",
      Created_Datetime: new Date().toISOString(),
    };
    setSaving(true);
    await onSave(m);
    setSaving(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-stone-900/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200">
          <h3 className="font-serif text-lg text-stone-900">Log Inventory Movement</h3>
          <button onClick={onClose} className="text-stone-400 hover:text-stone-700"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-4">
          {DATA.Inventory_Items.length === 0 ? (
            <div className="text-sm text-stone-500 bg-stone-50 rounded-lg px-3 py-2 space-y-2">
              <p>No inventory items exist yet to log a movement against.</p>
              <button onClick={() => setShowAddItem(true)}
                className="text-emerald-700 font-medium text-sm hover:underline">+ Add your first item</button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-stone-500 mb-1 block">Date</label>
                  <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
                    className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
                </div>
                <div>
                  <label className="text-xs font-medium text-stone-500 mb-1 block">Quantity</label>
                  <input type="number" min="0" step="0.01" value={quantity} onChange={(e) => setQuantity(e.target.value)}
                    placeholder="0.0"
                    className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600" />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-stone-500">Item</label>
                  <button type="button" onClick={() => setShowAddItem(true)}
                    className="text-xs text-emerald-700 font-medium hover:underline">+ New item</button>
                </div>
                <select value={itemId} onChange={(e) => setItemId(e.target.value)}
                  className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                  {DATA.Inventory_Items.map((it) => <option key={it.Item_ID} value={it.Item_ID}>{it.Item_Name}</option>)}
                </select>
              </div>

              <div>
                <label className="text-xs font-medium text-stone-500 mb-1 block">Movement Type</label>
                <select value={movementType} onChange={(e) => setMovementType(e.target.value)}
                  className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                  {MOVEMENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>

              {(needsFrom || needsTo) && (
                <div className="grid grid-cols-2 gap-3">
                  {needsFrom && (
                    <div>
                      <label className="text-xs font-medium text-stone-500 mb-1 block">From Land</label>
                      <select value={fromLandId} onChange={(e) => setFromLandId(e.target.value)}
                        className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                        <option value="">Select...</option>
                        {DATA.Lands.map((l) => <option key={l.Land_ID} value={l.Land_ID}>{l.Land_Name}</option>)}
                      </select>
                    </div>
                  )}
                  {needsTo && (
                    <div>
                      <label className="text-xs font-medium text-stone-500 mb-1 block">To Land</label>
                      <select value={toLandId} onChange={(e) => setToLandId(e.target.value)}
                        className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                        <option value="">Select...</option>
                        {DATA.Lands.map((l) => <option key={l.Land_ID} value={l.Land_ID}>{l.Land_Name}</option>)}
                      </select>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="text-xs font-medium text-stone-500 mb-1 block">Notes (optional)</label>
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2}
                  className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
              </div>
            </>
          )}

          {error && <div className="text-xs text-rose-600 bg-rose-50 rounded-lg px-3 py-2">{error}</div>}
        </div>

        <div className="flex gap-2 px-5 py-4 border-t border-stone-200">
          <button onClick={onClose} className="flex-1 rounded-lg border border-stone-200 py-2 text-sm font-medium text-stone-600 hover:bg-stone-50">Cancel</button>
          <button onClick={handleSubmit} disabled={saving || DATA.Inventory_Items.length === 0}
            className="flex-1 rounded-lg bg-emerald-700 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-40">
            {saving ? "Saving..." : "Save Movement"}
          </button>
        </div>
      </div>

      {showAddItem && (
        <AddInventoryItemModal onClose={() => setShowAddItem(false)} onSave={handleNewItem} />
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------
   CSV Import Modal — bulk-add transactions from a spreadsheet export
   Expected columns (case-insensitive): Date, Land, Flow, Category, Notes, Amount
--------------------------------------------------------------------- */
function CSVImportModal({ onClose, onImport }) {
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState([]);
  const [errors, setErrors] = useState([]);
  const [importing, setImporting] = useState(false);

  const landByName = Object.fromEntries(DATA.Lands.map((l) => [l.Land_Name.toLowerCase(), l.Land_ID]));
  const incCatByName = Object.fromEntries(DATA.Income_Categories.map((c) => [c.Income_Name.toLowerCase(), c.Income_Category_ID]));
  const expCatByName = Object.fromEntries(DATA.Expense_Categories.map((c) => [c.Category_Name.toLowerCase(), c.Expense_Category_ID]));

  const handleFile = (file) => {
    setFileName(file.name);
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        const parsedRows = [];
        const errs = [];
        res.data.forEach((raw, i) => {
          const get = (k) => {
            const key = Object.keys(raw).find((h) => h.trim().toLowerCase() === k);
            return key ? String(raw[key] || "").trim() : "";
          };
          const date = get("date");
          const landName = get("land");
          const flow = get("flow");
          const category = get("category");
          const notes = get("notes");
          const amount = parseFloat(get("amount"));

          const rowNum = i + 2; // +1 header, +1 1-indexed
          const landId = landByName[landName.toLowerCase()];
          if (!date) { errs.push(`Row ${rowNum}: missing date`); return; }
          if (!landId) { errs.push(`Row ${rowNum}: unrecognized land "${landName}"`); return; }
          if (flow !== "Income" && flow !== "Expense") { errs.push(`Row ${rowNum}: Flow must be "Income" or "Expense", got "${flow}"`); return; }
          if (!amount || amount <= 0) { errs.push(`Row ${rowNum}: invalid amount`); return; }

          const incCatId = flow === "Income" ? incCatByName[category.toLowerCase()] : null;
          const expCatId = flow === "Expense" ? expCatByName[category.toLowerCase()] : null;
          if (flow === "Income" && !incCatId) { errs.push(`Row ${rowNum}: unrecognized income category "${category}"`); return; }
          if (flow === "Expense" && !expCatId) { errs.push(`Row ${rowNum}: unrecognized expense category "${category}"`); return; }

          parsedRows.push({
            Transaction_ID: "TXN-C" + Date.now().toString(36).toUpperCase() + i,
            Date: date,
            Tx_Flow: flow,
            Land_ID: landId,
            Sub_Property_ID: null,
            Income_Category_ID: incCatId,
            Expense_Category_ID: expCatId,
            Expense_Sub_Category_ID: null,
            Total_Amount: amount,
            Notes: notes,
            Created_By: "csv-import",
            Created_Datetime: new Date().toISOString(),
          });
        });
        setRows(parsedRows);
        setErrors(errs);
      },
    });
  };

  const handleConfirm = async () => {
    setImporting(true);
    await onImport(rows);
    setImporting(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-stone-900/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-lg max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200">
          <h3 className="font-serif text-lg text-stone-900">Import Transactions from CSV</h3>
          <button onClick={onClose} className="text-stone-400 hover:text-stone-700"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-4">
          <div className="text-xs text-stone-500 bg-stone-50 rounded-lg p-3">
            Expected columns: <span className="font-mono">Date, Land, Flow, Category, Notes, Amount</span>.
            Land and Category names must match this system's exactly (e.g. land names as shown in Lands & Properties).
          </div>

          <label className="block rounded-lg border-2 border-dashed border-stone-300 p-6 text-center cursor-pointer hover:border-emerald-500">
            <input type="file" accept=".csv" className="hidden" onChange={(e) => e.target.files[0] && handleFile(e.target.files[0])} />
            <FileText size={22} className="mx-auto text-stone-400 mb-2" />
            <div className="text-sm text-stone-600">{fileName || "Click to choose a .csv file"}</div>
          </label>

          {rows.length > 0 && (
            <div className="text-sm text-emerald-700 bg-emerald-50 rounded-lg px-3 py-2">
              {rows.length} row{rows.length !== 1 ? "s" : ""} ready to import
            </div>
          )}
          {errors.length > 0 && (
            <div className="text-xs text-rose-600 bg-rose-50 rounded-lg px-3 py-2 max-h-32 overflow-y-auto">
              <div className="font-medium mb-1">{errors.length} row{errors.length !== 1 ? "s" : ""} skipped:</div>
              {errors.slice(0, 10).map((e, i) => <div key={i}>{e}</div>)}
              {errors.length > 10 && <div>...and {errors.length - 10} more</div>}
            </div>
          )}
        </div>

        <div className="flex gap-2 px-5 py-4 border-t border-stone-200">
          <button onClick={onClose} className="flex-1 rounded-lg border border-stone-200 py-2 text-sm font-medium text-stone-600 hover:bg-stone-50">Cancel</button>
          <button onClick={handleConfirm} disabled={rows.length === 0 || importing}
            className="flex-1 rounded-lg bg-emerald-700 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-40">
            {importing ? "Importing..." : `Import ${rows.length || ""} Transaction${rows.length === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------
   Detailed Report Panel
--------------------------------------------------------------------- */
function DetailedReportPanel({ transactions }) {
  const today = new Date().toISOString().slice(0, 10);
  const earliest = useMemo(() => {
    const dates = transactions.map((t) => t.Date).filter(Boolean).sort();
    return dates[0] || today;
  }, [transactions]);

  const [start, setStart] = useState(earliest);
  const [end, setEnd] = useState(today);
  const [landFilter, setLandFilter] = useState("All");
  const [generated, setGenerated] = useState(false);

  const filtered = useMemo(() => {
    return transactions.filter((t) => {
      if (t.Date && (t.Date < start || t.Date > end)) return false;
      if (landFilter !== "All" && t.Land_ID !== landFilter) return false;
      return true;
    }).sort((a, b) => (a.Date < b.Date ? -1 : 1));
  }, [transactions, start, end, landFilter]);

  const income = filtered.filter((t) => t.Tx_Flow === "Income").reduce((s, t) => s + (t.Total_Amount || 0), 0);
  const expense = filtered.filter((t) => t.Tx_Flow === "Expense").reduce((s, t) => s + (t.Total_Amount || 0), 0);

  const byCategory = useMemo(() => {
    const m = {};
    filtered.forEach((t) => {
      const name = t.Tx_Flow === "Income"
        ? (incCatById[t.Income_Category_ID]?.Income_Name || "Uncategorized")
        : (expCatById[t.Expense_Category_ID]?.Category_Name || "Uncategorized");
      const key = t.Tx_Flow + "|" + name;
      m[key] ||= { flow: t.Tx_Flow, name, amount: 0, count: 0 };
      m[key].amount += t.Total_Amount || 0;
      m[key].count += 1;
    });
    return Object.values(m).sort((a, b) => b.amount - a.amount);
  }, [filtered]);

  const byLand = useMemo(() => {
    const m = {};
    filtered.forEach((t) => {
      const name = landsById[t.Land_ID]?.Land_Name || "Unknown";
      m[name] ||= { name, income: 0, expense: 0 };
      if (t.Tx_Flow === "Income") m[name].income += t.Total_Amount || 0;
      else m[name].expense += t.Total_Amount || 0;
    });
    return Object.values(m).sort((a, b) => (b.income - b.expense) - (a.income - a.expense));
  }, [filtered]);

  const landName = landFilter === "All" ? "All Lands" : landsById[landFilter]?.Land_Name;

  const exportCSV = () => {
    const rows = [["Date", "Land", "Sub-Property", "Flow", "Category", "Notes", "Amount"]];
    filtered.forEach((t) => {
      const cat = t.Tx_Flow === "Income"
        ? incCatById[t.Income_Category_ID]?.Income_Name
        : expCatById[t.Expense_Category_ID]?.Category_Name;
      rows.push([
        t.Date,
        landsById[t.Land_ID]?.Land_Name || "",
        subPropsById[t.Sub_Property_ID]?.Sub_Property_Name || "",
        t.Tx_Flow,
        cat || "",
        t.Notes || "",
        t.Total_Amount,
      ]);
    });
    rows.push([]);
    rows.push(["", "", "", "", "", "Total Income", income]);
    rows.push(["", "", "", "", "", "Total Expense", expense]);
    rows.push(["", "", "", "", "", "Net", income - expense]);
    downloadCSV(`financial-report_${start}_to_${end}.csv`, rows);
  };

  return (
    <SectionCard title="Detailed Financial Report">
      <div className="flex flex-wrap items-end gap-3 mb-5 print:hidden">
        <div>
          <label className="text-xs font-medium text-stone-500 mb-1 block">From</label>
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)}
            className="rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
        </div>
        <div>
          <label className="text-xs font-medium text-stone-500 mb-1 block">To</label>
          <input type="date" value={end} onChange={(e) => setEnd(e.target.value)}
            className="rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
        </div>
        <div>
          <label className="text-xs font-medium text-stone-500 mb-1 block">Land</label>
          <select value={landFilter} onChange={(e) => setLandFilter(e.target.value)}
            className="rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
            <option value="All">All lands</option>
            {DATA.Lands.map((l) => <option key={l.Land_ID} value={l.Land_ID}>{l.Land_Name}</option>)}
          </select>
        </div>
        <button onClick={() => setGenerated(true)}
          className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 flex items-center gap-1.5">
          <FileText size={14} /> Generate Report
        </button>
        {generated && (
          <>
            <button onClick={exportCSV}
              className="rounded-lg border border-stone-200 px-4 py-2 text-sm font-medium text-stone-600 hover:bg-stone-50 flex items-center gap-1.5">
              <Download size={14} /> Export CSV
            </button>
            <button onClick={() => window.print()}
              className="rounded-lg border border-stone-200 px-4 py-2 text-sm font-medium text-stone-600 hover:bg-stone-50 flex items-center gap-1.5">
              <Printer size={14} /> Print / Save PDF
            </button>
          </>
        )}
      </div>

      {generated && (
        <div id="printable-report">
          <div className="mb-5 pb-4 border-b border-stone-200">
            <div className="font-serif text-lg text-stone-900">{landName} — Financial Report</div>
            <div className="text-xs text-stone-400 mt-0.5">{fmtDate(start)} to {fmtDate(end)} · Generated {fmtDate(today)}</div>
          </div>

          <div className="grid grid-cols-3 gap-4 mb-6">
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3">
              <div className="text-xs text-emerald-700 uppercase tracking-wide">Total Income</div>
              <div className="font-mono text-lg text-emerald-800">{fmtMoney(income)}</div>
            </div>
            <div className="rounded-lg bg-amber-50 border border-amber-200 p-3">
              <div className="text-xs text-amber-700 uppercase tracking-wide">Total Expense</div>
              <div className="font-mono text-lg text-amber-800">{fmtMoney(expense)}</div>
            </div>
            <div className={`rounded-lg border p-3 ${income - expense >= 0 ? "bg-emerald-50 border-emerald-200" : "bg-rose-50 border-rose-200"}`}>
              <div className="text-xs uppercase tracking-wide text-stone-600">Net</div>
              <div className={`font-mono text-lg ${income - expense >= 0 ? "text-emerald-800" : "text-rose-700"}`}>{fmtMoney(income - expense)}</div>
            </div>
          </div>

          {landFilter === "All" && (
            <div className="mb-6">
              <div className="text-xs font-medium uppercase tracking-wide text-stone-400 mb-2">By Land</div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-stone-400 border-b border-stone-200">
                    <th className="py-1.5 pr-3 font-medium">Land</th>
                    <th className="py-1.5 pr-3 font-medium text-right">Income</th>
                    <th className="py-1.5 pr-3 font-medium text-right">Expense</th>
                    <th className="py-1.5 pr-3 font-medium text-right">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {byLand.map((l) => (
                    <tr key={l.name} className="border-b border-stone-100">
                      <td className="py-1.5 pr-3 text-stone-700">{l.name}</td>
                      <td className="py-1.5 pr-3 text-right font-mono text-emerald-700">{fmtMoney(l.income)}</td>
                      <td className="py-1.5 pr-3 text-right font-mono text-amber-700">{fmtMoney(l.expense)}</td>
                      <td className="py-1.5 pr-3 text-right font-mono">{fmtMoney(l.income - l.expense)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mb-6">
            <div className="text-xs font-medium uppercase tracking-wide text-stone-400 mb-2">By Category</div>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-stone-400 border-b border-stone-200">
                  <th className="py-1.5 pr-3 font-medium">Category</th>
                  <th className="py-1.5 pr-3 font-medium">Flow</th>
                  <th className="py-1.5 pr-3 font-medium text-right">Entries</th>
                  <th className="py-1.5 pr-3 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {byCategory.map((c) => (
                  <tr key={c.flow + c.name} className="border-b border-stone-100">
                    <td className="py-1.5 pr-3 text-stone-700">{c.name}</td>
                    <td className="py-1.5 pr-3"><Badge tone={c.flow === "Income" ? "emerald" : "amber"}>{c.flow}</Badge></td>
                    <td className="py-1.5 pr-3 text-right text-stone-500">{c.count}</td>
                    <td className="py-1.5 pr-3 text-right font-mono">{fmtMoney(c.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-stone-400 mb-2">All Transactions ({filtered.length})</div>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-stone-400 border-b border-stone-200">
                  <th className="py-1.5 pr-3 font-medium">Date</th>
                  <th className="py-1.5 pr-3 font-medium">Land</th>
                  <th className="py-1.5 pr-3 font-medium">Category</th>
                  <th className="py-1.5 pr-3 font-medium">Notes</th>
                  <th className="py-1.5 pr-3 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((t) => {
                  const cat = t.Tx_Flow === "Income"
                    ? incCatById[t.Income_Category_ID]?.Income_Name
                    : expCatById[t.Expense_Category_ID]?.Category_Name;
                  return (
                    <tr key={t.Transaction_ID} className="border-b border-stone-100">
                      <td className="py-1.5 pr-3 text-stone-600 whitespace-nowrap">{fmtDate(t.Date)}</td>
                      <td className="py-1.5 pr-3 text-stone-700">{landsById[t.Land_ID]?.Land_Name || "-"}</td>
                      <td className="py-1.5 pr-3 text-stone-600">{cat || "-"}</td>
                      <td className="py-1.5 pr-3 text-stone-500">{t.Notes || "-"}</td>
                      <td className={`py-1.5 pr-3 text-right font-mono ${t.Tx_Flow === "Income" ? "text-emerald-700" : "text-amber-700"}`}>
                        {t.Tx_Flow === "Income" ? "+" : "-"}{fmtMoney(t.Total_Amount)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </SectionCard>
  );
}

/* ---------------------------------------------------------------------
   Views
--------------------------------------------------------------------- */
function DashboardView({ derived, setView }) {
  const { totalIncome, totalExpense, monthly, expByCat, landStats, harvestTrend, lowStockItems } = derived;
  const net = totalIncome - totalExpense;
  const topLands = Object.values(landStats)
    .sort((a, b) => (b.income - b.expense) - (a.income - a.expense))
    .slice(0, 5);
  const dueRecurring = getDueRecurringRules(DATA.Recurring_Transactions);

  return (
    <div className="space-y-6">
      {dueRecurring.length > 0 && (
        <button onClick={() => setView("recurring")}
          className="w-full flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-left hover:bg-emerald-100 transition-colors">
          <CalendarClock size={16} className="text-emerald-600 shrink-0" />
          <span className="text-sm text-emerald-800">
            <strong>{dueRecurring.length}</strong> recurring transaction{dueRecurring.length === 1 ? "" : "s"} due this month — review and confirm
          </span>
        </button>
      )}

      {lowStockItems.length > 0 && (
        <button onClick={() => setView("inventory")}
          className="w-full flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-left hover:bg-amber-100 transition-colors">
          <AlertTriangle size={16} className="text-amber-600 shrink-0" />
          <span className="text-sm text-amber-800">
            <strong>{lowStockItems.length}</strong> item{lowStockItems.length === 1 ? "" : "s"} at or below reorder level —
            {" "}{lowStockItems.map((i) => i.Item_Name).join(", ")}
          </span>
        </button>
      )}

      <div className="flex flex-wrap gap-4">
        <KPICard label="Total Income" value={fmtMoneyShort(totalIncome)} icon={TrendingUp} tone="emerald" />
        <KPICard label="Total Expense" value={fmtMoneyShort(totalExpense)} icon={TrendingDown} tone="amber" />
        <KPICard label="Net Position" value={fmtMoneyShort(net)} icon={Wallet} tone={net >= 0 ? "emerald" : "rose"} />
        <KPICard label="Active Lands" value={DATA.Lands.filter((l) => l.Active).length} icon={Map} tone="stone" sub={`${DATA.Sub_Properties.length} sub-properties`} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <SectionCard title="Income vs Expense by Month" className="lg:col-span-2">
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={monthly}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#78716c" }} />
              <YAxis tick={{ fontSize: 11, fill: "#78716c" }} tickFormatter={fmtMoneyShort} width={70} />
              <Tooltip formatter={(v) => fmtMoney(v)} labelStyle={{ fontWeight: 600 }} contentStyle={{ borderRadius: 8, borderColor: "#e7e5e4", fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="income" name="Income" stroke="#065f46" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="expense" name="Expense" stroke="#b45309" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </SectionCard>

        <SectionCard title="Expense by Category">
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie data={expByCat.slice(0, 6)} dataKey="value" nameKey="name" innerRadius={45} outerRadius={80} paddingAngle={2}>
                {expByCat.slice(0, 6).map((_, i) => (
                  <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip formatter={(v) => fmtMoney(v)} contentStyle={{ borderRadius: 8, borderColor: "#e7e5e4", fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
          <div className="space-y-1 mt-1">
            {expByCat.slice(0, 6).map((c, i) => (
              <div key={c.name} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-stone-600">
                  <span className="inline-block w-2 h-2 rounded-full" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                  {c.name}
                </span>
                <span className="font-mono text-stone-700">{fmtMoneyShort(c.value)}</span>
              </div>
            ))}
          </div>
        </SectionCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <SectionCard title="Harvest Volume by Month" className="lg:col-span-2">
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={harvestTrend}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#78716c" }} />
              <YAxis tick={{ fontSize: 11, fill: "#78716c" }} width={45} tickFormatter={fmtQtyShort} />
              <Tooltip contentStyle={{ borderRadius: 8, borderColor: "#e7e5e4", fontSize: 12 }} formatter={(v) => [fmtQty(v), "Harvest"]} />
              <Bar dataKey="qty" name="Harvest volume" fill="#0e7490" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </SectionCard>

        <SectionCard
          title="Top Lands by Net"
          action={
            <button onClick={() => setView("lands")} className="text-xs text-emerald-700 font-medium flex items-center gap-0.5 hover:underline">
              View all <ChevronRight size={13} />
            </button>
          }
        >
          <div className="space-y-3">
            {topLands.map((s) => {
              const netL = s.income - s.expense;
              return (
                <div key={s.land.Land_ID} className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium text-stone-800">{s.land.Land_Name}</div>
                    <div className="text-xs text-stone-400">{s.land.Land_Category}</div>
                  </div>
                  <div className={`font-mono text-sm ${netL >= 0 ? "text-emerald-700" : "text-rose-600"}`}>
                    {fmtMoneyShort(netL)}
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>
      </div>
    </div>
  );
}

function LandsView({ derived, initialSelectedLandId }) {
  const { landStats, harvestByLand } = derived;
  const [selected, setSelected] = useState(initialSelectedLandId || DATA.Lands[0]?.Land_ID);
  useEffect(() => { if (initialSelectedLandId) setSelected(initialSelectedLandId); }, [initialSelectedLandId]);
  const s = landStats[selected];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-1 space-y-2">
        {DATA.Lands.map((l) => {
          const st = landStats[l.Land_ID];
          const net = st.income - st.expense;
          const active = l.Land_ID === selected;
          return (
            <button
              key={l.Land_ID}
              onClick={() => setSelected(l.Land_ID)}
              className={`w-full text-left rounded-xl border p-3.5 transition-colors ${
                active ? "border-emerald-700 bg-emerald-50" : "border-stone-200 bg-white hover:border-stone-300"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-serif text-sm text-stone-900">{l.Land_Name}</span>
                <Badge tone={l.Land_Category === "Farm" ? "emerald" : "amber"}>{l.Land_Category}</Badge>
              </div>
              <div className="flex items-center justify-between mt-1.5 text-xs text-stone-500">
                <span>{l.Total_Perch} perch · {st.subProps.length} sections</span>
                <span className={`font-mono ${net >= 0 ? "text-emerald-700" : "text-rose-600"}`}>{fmtMoneyShort(net)}</span>
              </div>
            </button>
          );
        })}
      </div>

      {s && (
        <div className="lg:col-span-2 space-y-6">
          <SectionCard title={s.land.Land_Name}>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-5">
              <div>
                <div className="text-xs text-stone-400 uppercase tracking-wide mb-0.5">Size</div>
                <div className="text-sm font-medium text-stone-800">{s.land.Total_Perch} perch</div>
              </div>
              <div>
                <div className="text-xs text-stone-400 uppercase tracking-wide mb-0.5">Category</div>
                <div className="text-sm font-medium text-stone-800">{s.land.Land_Category}</div>
              </div>
              <div>
                <div className="text-xs text-stone-400 uppercase tracking-wide mb-0.5">Income</div>
                <div className="text-sm font-mono text-emerald-700">{fmtMoney(s.income)}</div>
              </div>
              <div>
                <div className="text-xs text-stone-400 uppercase tracking-wide mb-0.5">Expense</div>
                <div className="text-sm font-mono text-amber-700">{fmtMoney(s.expense)}</div>
              </div>
            </div>

            <div className="text-xs text-stone-400 uppercase tracking-wide mb-2">Owners</div>
            <div className="flex flex-wrap gap-2 mb-5">
              {s.owners.map((o, i) => (
                <span key={i} className="inline-flex items-center gap-1.5 rounded-full bg-stone-100 px-3 py-1 text-xs text-stone-700">
                  <Users size={12} /> {o.name} · {o.share}%
                </span>
              ))}
            </div>

            <div className="text-xs text-stone-400 uppercase tracking-wide mb-2">Sub-Properties ({s.subProps.length})</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {s.subProps.map((sp) => (
                <div key={sp.Sub_Property_ID} className="rounded-lg border border-stone-200 p-2.5">
                  <div className="flex items-center gap-1.5 text-sm text-stone-800">
                    <Sprout size={13} className="text-emerald-700 shrink-0" />
                    {sp.Sub_Property_Name}
                  </div>
                  <div className="text-xs text-stone-400 mt-0.5">
                    {cropById[sp.Crop_Type_ID]?.Crop_Type || sp.Sub_Property_Type}
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>

          {harvestByLand[selected] > 0 && (
            <SectionCard title="Total Harvest Recorded">
              <div className="font-serif text-2xl text-stone-900">{fmtQty(harvestByLand[selected])}</div>
            </SectionCard>
          )}
        </div>
      )}
    </div>
  );
}

function TransactionsView({ transactions, onAddClick, onEdit, onDelete, onReverse, reversedIds, onImportClick, onViewReceipt, perms, initialSearch }) {
  const [search, setSearch] = useState(initialSearch || "");
  const [flowFilter, setFlowFilter] = useState("All");
  const [landFilter, setLandFilter] = useState("All");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sortKey, setSortKey] = useState("Date");
  const [sortDir, setSortDir] = useState("desc");
  const [page, setPage] = useState(0);
  const pageSize = 12;

  useEffect(() => { if (initialSearch) setSearch(initialSearch); }, [initialSearch]);
  const filtered = useMemo(() => {
    const rows = transactions.filter((t) => {
      if (flowFilter !== "All" && t.Tx_Flow !== flowFilter) return false;
      if (landFilter !== "All" && t.Land_ID !== landFilter) return false;
      if (dateFrom && t.Date && t.Date < dateFrom) return false;
      if (dateTo && t.Date && t.Date > dateTo) return false;
      if (search) {
        const land = landsById[t.Land_ID]?.Land_Name || "";
        const cat = t.Tx_Flow === "Income"
          ? incCatById[t.Income_Category_ID]?.Income_Name
          : expCatById[t.Expense_Category_ID]?.Category_Name;
        const haystack = `${land} ${cat || ""} ${t.Notes || ""} ${t.Transaction_ID}`.toLowerCase();
        if (!haystack.includes(search.toLowerCase())) return false;
      }
      return true;
    });
    const dir = sortDir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
      if (sortKey === "Amount") return ((a.Total_Amount || 0) - (b.Total_Amount || 0)) * dir;
      return (a.Date < b.Date ? -1 : a.Date > b.Date ? 1 : 0) * dir;
    });
    return rows;
  }, [transactions, search, flowFilter, landFilter, dateFrom, dateTo, sortKey, sortDir]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageRows = filtered.slice(page * pageSize, page * pageSize + pageSize);

  const toggleSort = (key) => {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSortKey(key); setSortDir("desc"); }
  };

  const SortHeader = ({ label, sortField }) => (
    <th className="py-2 pr-3 font-medium cursor-pointer select-none" onClick={() => toggleSort(sortField)}>
      <span className="inline-flex items-center gap-0.5">
        {label}
        {sortKey === sortField && (sortDir === "asc" ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
      </span>
    </th>
  );

  if (!perms.viewLedger) {
    return (
      <SectionCard
        title="Transactions"
        action={
          <button onClick={onAddClick}
            className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 flex items-center gap-1">
            <Plus size={13} /> Add
          </button>
        }
      >
        <EmptyState
          icon={Lock}
          title="Full transaction history is restricted"
          message="Your role can log new entries, but viewing amounts and history is limited to Owners and Managers. Use Add to record an expense or income entry."
          action={
            <button onClick={onAddClick}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 flex items-center gap-1.5">
              <Plus size={14} /> Add Entry
            </button>
          }
        />
      </SectionCard>
    );
  }

  return (
    <SectionCard
      title={`Transaction Ledger (${filtered.length})`}
      action={
        <div className="flex gap-2">
          {perms.canImport && (
          <button onClick={onImportClick}
            className="rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-50 flex items-center gap-1">
            <FileText size={13} /> Import CSV
          </button>
          )}
          <button onClick={onAddClick}
            className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 flex items-center gap-1">
            <Plus size={13} /> Add
          </button>
        </div>
      }
    >
      <div className="flex flex-wrap gap-3 mb-4">
        <div className="relative flex-1 min-w-[180px]">
          <Search size={15} className="absolute left-3 top-2.5 text-stone-400" />
          <input
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            placeholder="Search notes, land, category..."
            className="w-full rounded-lg border border-stone-200 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-transparent"
          />
        </div>
        <select
          value={flowFilter}
          onChange={(e) => { setFlowFilter(e.target.value); setPage(0); }}
          className="rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
        >
          <option>All</option><option>Income</option><option>Expense</option>
        </select>
        <select
          value={landFilter}
          onChange={(e) => { setLandFilter(e.target.value); setPage(0); }}
          className="rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
        >
          <option value="All">All lands</option>
          {DATA.Lands.map((l) => <option key={l.Land_ID} value={l.Land_ID}>{l.Land_Name}</option>)}
        </select>
        <input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPage(0); }}
          className="rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" title="From date" />
        <input type="date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPage(0); }}
          className="rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" title="To date" />
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={Receipt} title="No transactions match these filters" message="Try widening the date range or clearing a filter." />
      ) : (
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-stone-400 border-b border-stone-200">
              <SortHeader label="Date" sortField="Date" />
              <th className="py-2 pr-3 font-medium">Land</th>
              <th className="py-2 pr-3 font-medium">Category</th>
              <th className="py-2 pr-3 font-medium">Notes</th>
              <SortHeader label="Amount" sortField="Amount" />
              <th className="py-2 pr-3 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((t) => {
              const cat = t.Tx_Flow === "Income"
                ? incCatById[t.Income_Category_ID]?.Income_Name
                : (expCatById[t.Expense_Category_ID]?.Category_Name || "");
              const subCat = expSubCatById[t.Expense_Sub_Category_ID]?.Sub_Category_Name;
              const isCustom = t.Transaction_ID?.startsWith("TXN-C");
              const isReversal = !!t.Reversal_Of;
              const wasReversed = reversedIds.includes(t.Transaction_ID);
              const amt = t.Total_Amount || 0;
              return (
                <tr key={t.Transaction_ID} className={`border-b border-stone-100 hover:bg-stone-50 ${wasReversed ? "opacity-60" : ""}`}>
                  <td className="py-2.5 pr-3 text-stone-600 whitespace-nowrap">{fmtDate(t.Date)}</td>
                  <td className="py-2.5 pr-3 text-stone-800">{landsById[t.Land_ID]?.Land_Name || "-"}</td>
                  <td className="py-2.5 pr-3">
                    <Badge tone={t.Tx_Flow === "Income" ? "emerald" : "amber"}>{cat || subCat || "-"}</Badge>
                  </td>
                  <td className="py-2.5 pr-3 text-stone-500 max-w-[200px] truncate">
                    {isCustom && !isReversal && <span className="text-emerald-600 mr-1">●</span>}
                    {isReversal && <Badge tone="rose">Reversal</Badge>}
                    {wasReversed && <Badge tone="stone">Reversed</Badge>}
                    {t.Receipt_Path && (
                      <button onClick={(e) => { e.stopPropagation(); onViewReceipt(t.Receipt_Path); }}
                        title="View receipt" className="inline-flex text-stone-400 hover:text-emerald-700 mr-1 align-middle">
                        <Paperclip size={13} />
                      </button>
                    )}
                    {" "}{t.Notes || "-"}
                  </td>
                  <td className={`py-2.5 pr-3 text-right font-mono ${amt >= 0 ? (t.Tx_Flow === "Income" ? "text-emerald-700" : "text-amber-700") : "text-rose-600"}`}>
                    {amt >= 0 ? (t.Tx_Flow === "Income" ? "+" : "-") : "-"}{fmtMoney(Math.abs(amt))}
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="flex items-center justify-end gap-1">
                      {isCustom && !isReversal && perms.canEdit && (
                        <button onClick={() => onEdit(t)} title="Edit" className="p-1.5 rounded-md text-stone-400 hover:text-emerald-700 hover:bg-emerald-50">
                          <Pencil size={13} />
                        </button>
                      )}
                      {isCustom && !isReversal && perms.canDelete && (
                        <button onClick={() => onDelete(t)} title="Delete" className="p-1.5 rounded-md text-stone-400 hover:text-rose-600 hover:bg-rose-50">
                          <Trash2 size={13} />
                        </button>
                      )}
                      {!isReversal && !wasReversed && perms.canReverse && (
                        <button onClick={() => onReverse(t)} title="Reverse (post a correcting entry)" className="p-1.5 rounded-md text-stone-400 hover:text-stone-700 hover:bg-stone-100">
                          <Undo2 size={13} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      )}

      {filtered.length > 0 && (
      <div className="flex items-center justify-between mt-4 text-sm text-stone-500">
        <span>Page {page + 1} of {pageCount}</span>
        <div className="flex gap-2">
          <button disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="rounded-lg border border-stone-200 p-1.5 disabled:opacity-30 hover:bg-stone-50">
            <ChevronLeft size={16} />
          </button>
          <button disabled={page >= pageCount - 1} onClick={() => setPage((p) => p + 1)} className="rounded-lg border border-stone-200 p-1.5 disabled:opacity-30 hover:bg-stone-50">
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      )}
    </SectionCard>
  );
}

function PluckerBreakdownModal({ harvest, onClose }) {
  const details = DATA.Harvest_Plucker_Details.filter((p) => p.Harvest_ID === harvest.Harvest_ID);
  return (
    <div className="fixed inset-0 bg-stone-900/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-sm" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200">
          <div>
            <h3 className="font-serif text-lg text-stone-900">Plucker Breakdown</h3>
            <p className="text-xs text-stone-400">{fmtDate(harvest.Date)} · {landsById[harvest.Land_ID]?.Land_Name}</p>
          </div>
          <button onClick={onClose} className="text-stone-400 hover:text-stone-700"><X size={18} /></button>
        </div>
        <div className="p-5 space-y-2">
          {details.map((d) => (
            <div key={d.Plucker_Detail_ID} className="flex items-center justify-between text-sm">
              <span className="text-stone-700">{laborersById[d.Laborer_ID]?.Labor_Name || d.Laborer_ID}</span>
              <span className="font-mono text-stone-600">{fmtQty(d.Allocated_Qty)}</span>
            </div>
          ))}
          <div className="flex items-center justify-between text-sm font-medium border-t border-stone-200 pt-2 mt-2">
            <span className="text-stone-800">Total</span>
            <span className="font-mono text-stone-800">{fmtQty(details.reduce((s, d) => s + (d.Allocated_Qty || 0), 0))}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function HarvestView({ derived, onAddClick }) {
  const { harvestTrend } = derived;
  const [page, setPage] = useState(0);
  const pageSize = 10;
  const [viewingPluckers, setViewingPluckers] = useState(null);
  const rows = [...DATA.Crop_Harvest_Log].sort((a, b) => (a.Date < b.Date ? 1 : -1));
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const pageRows = rows.slice(page * pageSize, page * pageSize + pageSize);
  const pluckerCountByHarvest = useMemo(() => {
    const m = {};
    DATA.Harvest_Plucker_Details.forEach((p) => { m[p.Harvest_ID] = (m[p.Harvest_ID] || 0) + 1; });
    return m;
  }, [DATA.Harvest_Plucker_Details]);

  return (
    <div className="space-y-6">
      <SectionCard title="Harvest Volume Trend">
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={harvestTrend}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#78716c" }} />
            <YAxis tick={{ fontSize: 11, fill: "#78716c" }} width={45} tickFormatter={fmtQtyShort} />
            <Tooltip contentStyle={{ borderRadius: 8, borderColor: "#e7e5e4", fontSize: 12 }} formatter={(v) => [fmtQty(v), "Harvest"]} />
            <Bar dataKey="qty" name="Harvest volume" fill="#0e7490" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </SectionCard>

      <SectionCard
        title={`Harvest Log (${rows.length} entries)`}
        action={
          <button onClick={onAddClick}
            className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 flex items-center gap-1">
            <Plus size={13} /> Add
          </button>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-stone-400 border-b border-stone-200">
                <th className="py-2 pr-3 font-medium">Date</th>
                <th className="py-2 pr-3 font-medium">Land</th>
                <th className="py-2 pr-3 font-medium">Sub-Property</th>
                <th className="py-2 pr-3 font-medium">Laborer</th>
                <th className="py-2 pr-3 font-medium text-right">Quantity</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((h) => {
                const pluckerCount = pluckerCountByHarvest[h.Harvest_ID] || 0;
                return (
                  <tr key={h.Harvest_ID} className="border-b border-stone-100 hover:bg-stone-50">
                    <td className="py-2.5 pr-3 text-stone-600 whitespace-nowrap">{fmtDate(h.Date)}</td>
                    <td className="py-2.5 pr-3 text-stone-800">{landsById[h.Land_ID]?.Land_Name || "-"}</td>
                    <td className="py-2.5 pr-3 text-stone-600">{subPropsById[h.Sub_Property_ID]?.Sub_Property_Name || "-"}</td>
                    <td className="py-2.5 pr-3 text-stone-600">
                      {pluckerCount > 0 ? (
                        <button onClick={() => setViewingPluckers(h)}
                          className="inline-flex items-center gap-1 text-emerald-700 hover:underline">
                          <Users size={12} /> {pluckerCount} pluckers
                        </button>
                      ) : (laborersById[h.Laborer_ID]?.Labor_Name || "-")}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-stone-800">{fmtQty(h.Quantity)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between mt-4 text-sm text-stone-500">
          <span>Page {page + 1} of {pageCount}</span>
          <div className="flex gap-2">
            <button disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="rounded-lg border border-stone-200 p-1.5 disabled:opacity-30 hover:bg-stone-50">
              <ChevronLeft size={16} />
            </button>
            <button disabled={page >= pageCount - 1} onClick={() => setPage((p) => p + 1)} className="rounded-lg border border-stone-200 p-1.5 disabled:opacity-30 hover:bg-stone-50">
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </SectionCard>

      {viewingPluckers && (
        <PluckerBreakdownModal harvest={viewingPluckers} onClose={() => setViewingPluckers(null)} />
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------
   Inventory View
--------------------------------------------------------------------- */
function InventoryView({ maskValues = false, onAddMovementClick, onAddItemClick, onEditItem, derived }) {
  const items = DATA.Inventory_Items;
  const movements = DATA.Inventory_Movements;
  const [categoryFilter, setCategoryFilter] = useState("All");

  const categoryCounts = useMemo(() => {
    const m = {};
    items.forEach((it) => {
      const cat = it.Item_Category || "Uncategorized";
      m[cat] = (m[cat] || 0) + 1;
    });
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [items]);

  const filteredItems = categoryFilter === "All"
    ? items
    : items.filter((it) => (it.Item_Category || "Uncategorized") === categoryFilter);

  if (items.length === 0) {
    return (
      <SectionCard
        title="Inventory"
        action={
          <button onClick={onAddItemClick}
            className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 flex items-center gap-1">
            <Plus size={13} /> Add Item
          </button>
        }
      >
        <EmptyState icon={Package} title="No inventory items recorded yet"
          message="Items purchased or assigned to a land will appear here once logged in the source system." />
      </SectionCard>
    );
  }

  return (
    <div className="space-y-6">
      <SectionCard
        title={`Inventory Items (${filteredItems.length}${categoryFilter !== "All" ? ` of ${items.length}` : ""})`}
        action={
          <button onClick={onAddItemClick}
            className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 flex items-center gap-1">
            <Plus size={13} /> Add Item
          </button>
        }
      >
        <div className="flex flex-wrap gap-1.5 mb-4">
          <button onClick={() => setCategoryFilter("All")}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              categoryFilter === "All" ? "bg-emerald-700 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200"
            }`}>
            All ({items.length})
          </button>
          {categoryCounts.map(([cat, count]) => (
            <button key={cat} onClick={() => setCategoryFilter(cat)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                categoryFilter === cat ? "bg-emerald-700 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200"
              }`}>
              {cat} ({count})
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-stone-400 border-b border-stone-200">
                <th className="py-2 pr-3 font-medium">Item</th>
                <th className="py-2 pr-3 font-medium">Category</th>
                <th className="py-2 pr-3 font-medium">Land</th>
                <th className="py-2 pr-3 font-medium">Supplier</th>
                <th className="py-2 pr-3 font-medium text-right">On Hand</th>
                <th className="py-2 pr-3 font-medium text-right">Unit Value</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 pr-3 font-medium text-right">Edit</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.map((it) => {
                const suspicious = it._data_quality_issue || isSuspiciousInventoryItem(it);
                const onHand = derived.onHandByItem[it.Item_ID] ?? 0;
                const isLow = it.Reorder_Level != null && onHand <= it.Reorder_Level;
                return (
                  <tr key={it.Item_ID} className="border-b border-stone-100 hover:bg-stone-50">
                    <td className="py-2.5 pr-3 text-stone-800 font-medium">{it.Item_Name || "-"}</td>
                    <td className="py-2.5 pr-3 text-stone-600">
                      {suspicious ? "-" : (it.Item_Category
                        ? <Badge>{it.Item_Category}</Badge>
                        : <span className="text-stone-300">Uncategorized</span>)}
                    </td>
                    <td className="py-2.5 pr-3 text-stone-600">{suspicious ? "-" : (landsById[it.Land_ID]?.Land_Name || "-")}</td>
                    <td className="py-2.5 pr-3 text-stone-600">{suspicious ? "-" : (supplierById[it.Supplier_ID]?.Supplier_Name || "-")}</td>
                    <td className="py-2.5 pr-3 text-right">
                      <span className={`font-mono ${isLow ? "text-rose-600 font-semibold" : "text-stone-700"}`}>{onHand}</span>
                      {isLow && (
                        <span className="ml-1.5 inline-flex items-center gap-0.5 text-xs text-rose-600 bg-rose-50 rounded-full px-1.5 py-0.5">
                          <AlertTriangle size={10} /> Low
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-stone-700">
                      {maskValues ? (
                        <span className="inline-flex items-center gap-1 text-stone-300"><Lock size={12} /> Hidden</span>
                      ) : (suspicious || !it.Unit_Value ? "-" : fmtMoney(it.Unit_Value))}
                    </td>
                    <td className="py-2.5 pr-3">
                      {suspicious ? (
                        <span className="inline-flex items-center gap-1 text-xs text-amber-700 bg-amber-50 rounded-full px-2 py-0.5">
                          <AlertTriangle size={11} /> Needs review
                        </span>
                      ) : (
                        <Badge tone={it.Active ? "emerald" : "stone"}>{it.Active ? "Active" : "Inactive"}</Badge>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-right">
                      {!maskValues && (
                        <button onClick={() => onEditItem(it)} title="Edit item"
                          className="p-1.5 rounded-md text-stone-400 hover:text-emerald-700 hover:bg-emerald-50">
                          <Pencil size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {items.some((it) => it._data_quality_issue || isSuspiciousInventoryItem(it)) && (
          <div className="mt-3 text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2 flex items-start gap-1.5">
            <AlertTriangle size={13} className="mt-0.5 shrink-0" />
            One or more items have misaligned data carried over from the source spreadsheet (columns shifted
            during entry). Fields are hidden rather than guessed at — click Edit to fill in correct values once
            you know them, which will also clear the "needs review" flag.
          </div>
        )}
      </SectionCard>

      <SectionCard
        title={`Inventory Movements (${movements.length})`}
        action={
          <button onClick={onAddMovementClick}
            className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 flex items-center gap-1">
            <Plus size={13} /> Log Movement
          </button>
        }
      >
        {movements.length === 0 ? (
          <EmptyState icon={Package} title="No movements logged" message="Transfers, purchases, and consumption of items will appear here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-stone-400 border-b border-stone-200">
                  <th className="py-2 pr-3 font-medium">Date</th>
                  <th className="py-2 pr-3 font-medium">Item</th>
                  <th className="py-2 pr-3 font-medium">Type</th>
                  <th className="py-2 pr-3 font-medium">From → To</th>
                  <th className="py-2 pr-3 font-medium text-right">Qty</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((m) => (
                  <tr key={m.Movement_ID} className="border-b border-stone-100">
                    <td className="py-2.5 pr-3 text-stone-600 whitespace-nowrap">{fmtDate(m.Date)}</td>
                    <td className="py-2.5 pr-3 text-stone-800">{inventoryItemsById[m.Item_ID]?.Item_Name || "-"}</td>
                    <td className="py-2.5 pr-3"><Badge>{m.Movement_Type}</Badge></td>
                    <td className="py-2.5 pr-3 text-stone-600 text-xs">
                      {(subPropsById[m.From_Sub_Property_ID]?.Sub_Property_Name || landsById[m.From_Land_ID]?.Land_Name || "-")}
                      {" → "}
                      {(subPropsById[m.To_Sub_Property_ID]?.Sub_Property_Name || landsById[m.To_Land_ID]?.Land_Name || "-")}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">{m.Quantity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}

/* ---------------------------------------------------------------------
   Directory View — Laborers, Suppliers, Buyers
--------------------------------------------------------------------- */
function DirectoryView() {
  const [tab, setTab] = useState("laborers");
  const tabs = [
    { id: "laborers", label: `Laborers (${DATA.Laborers.length})` },
    { id: "suppliers", label: `Suppliers (${DATA.Suppliers.length})` },
    { id: "buyers", label: `Buyers (${DATA.Buyers.length})` },
  ];

  return (
    <SectionCard title="Directory">
      <div className="flex gap-1 mb-4 border-b border-stone-200">
        {tabs.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              tab === t.id ? "border-emerald-700 text-emerald-800" : "border-transparent text-stone-400 hover:text-stone-600"
            }`}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === "laborers" && (
        DATA.Laborers.length === 0 ? <EmptyState icon={Users} title="No laborers recorded" /> : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {DATA.Laborers.map((l) => (
              <div key={l.Laborer_ID} className="rounded-lg border border-stone-200 p-3 flex items-center justify-between">
                <div>
                  <div className="text-sm font-medium text-stone-800">{l.Labor_Name}</div>
                  <div className="text-xs text-stone-400">{taskById[l.Labor_Task_ID]?.Labor_Task_Name || "-"} · {l.Labor_Type}</div>
                </div>
                <div className="text-sm font-mono text-stone-600">{fmtMoney(l.Labor_Rate)}</div>
              </div>
            ))}
          </div>
        )
      )}

      {tab === "suppliers" && (
        DATA.Suppliers.length === 0 ? <EmptyState icon={Contact} title="No suppliers recorded" /> : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {DATA.Suppliers.map((s) => (
              <div key={s.Supplier_ID} className="rounded-lg border border-stone-200 p-3">
                <div className="text-sm font-medium text-stone-800">{s.Supplier_Name}</div>
                <div className="text-xs text-stone-400">{s.Phone || "No phone on file"}</div>
              </div>
            ))}
          </div>
        )
      )}

      {tab === "buyers" && (
        DATA.Buyers.length === 0 ? (
          <EmptyState icon={Contact} title="No buyers recorded yet"
            message="Tea and produce buyers will appear here once added — this connects to the sales batch and allocation workflow." />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {DATA.Buyers.map((b) => (
              <div key={b.Buyer_ID} className="rounded-lg border border-stone-200 p-3">
                <div className="text-sm font-medium text-stone-800">{b.Buyer_Name}</div>
                <div className="text-xs text-stone-400">{b.Payment_Term || "-"}</div>
              </div>
            ))}
          </div>
        )
      )}
    </SectionCard>
  );
}

/* ---------------------------------------------------------------------
   Budget View — planned vs. actual
--------------------------------------------------------------------- */
function BudgetView({ transactions, budgetItems, onAddBudget, canManage = true }) {
  const [showForm, setShowForm] = useState(false);
  const [landId, setLandId] = useState(DATA.Lands[0]?.Land_ID || "");
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [budgetType, setBudgetType] = useState("Expense");
  const [categoryId, setCategoryId] = useState(DATA.Expense_Sub_Categories[0]?.Expense_Sub_Category_ID || "");
  const [plannedAmount, setPlannedAmount] = useState("");

  const rows = useMemo(() => {
    return budgetItems.map((b) => {
      const actual = transactions
        .filter((t) => t.Land_ID === b.Land_ID && monthKey(t.Date) === b.Month && t.Tx_Flow === b.Budget_Type &&
          (b.Budget_Type === "Income" ? t.Income_Category_ID === b.Category_ID : t.Expense_Sub_Category_ID === b.Category_ID))
        .reduce((s, t) => s + (t.Total_Amount || 0), 0);
      const categoryName = b.Budget_Type === "Income"
        ? incCatById[b.Category_ID]?.Income_Name
        : expSubCatById[b.Category_ID]?.Sub_Category_Name;
      return { ...b, actual, categoryName, variance: actual - b.Planned_Amount };
    });
  }, [budgetItems, transactions]);

  const handleSubmit = () => {
    const amt = parseFloat(plannedAmount);
    if (!amt || amt <= 0 || !landId || !categoryId) return;
    onAddBudget({
      Budget_ID: "BUD-" + Date.now().toString(36).toUpperCase(),
      Land_ID: landId,
      Month: month,
      Budget_Type: budgetType,
      Category_ID: categoryId,
      Planned_Amount: amt,
    });
    setPlannedAmount("");
    setShowForm(false);
  };

  const categoryOptions = budgetType === "Income" ? DATA.Income_Categories : DATA.Expense_Sub_Categories;

  return (
    <SectionCard
      title="Budget vs. Actual"
      action={
        canManage && (
          <button onClick={() => setShowForm((s) => !s)}
            className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 flex items-center gap-1">
            <Plus size={13} /> Plan a Line
          </button>
        )
      }
    >
      {DATA.Budget_Planning.length === 0 && budgetItems.length === 0 && !showForm && (
        <div className="mb-4">
          <EmptyState icon={PiggyBank} title="No budget plan in the source system"
            message="This system had no planned budgets recorded. Add a planned amount for a land/category/month below to start tracking actual spend against a target." />
        </div>
      )}

      {showForm && (
        <div className="rounded-lg border border-stone-200 p-4 mb-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Land</label>
            <select value={landId} onChange={(e) => setLandId(e.target.value)}
              className="w-full rounded-lg border border-stone-200 px-2 py-1.5 text-sm bg-white">
              {DATA.Lands.map((l) => <option key={l.Land_ID} value={l.Land_ID}>{l.Land_Name}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Month</label>
            <input type="month" value={month} onChange={(e) => setMonth(e.target.value)}
              className="w-full rounded-lg border border-stone-200 px-2 py-1.5 text-sm" />
          </div>
          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Type</label>
            <select value={budgetType} onChange={(e) => { setBudgetType(e.target.value); setCategoryId(""); }}
              className="w-full rounded-lg border border-stone-200 px-2 py-1.5 text-sm bg-white">
              <option>Expense</option><option>Income</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Category</label>
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}
              className="w-full rounded-lg border border-stone-200 px-2 py-1.5 text-sm bg-white">
              <option value="">Select...</option>
              {categoryOptions.map((c) => (
                <option key={c.Expense_Sub_Category_ID || c.Income_Category_ID} value={c.Expense_Sub_Category_ID || c.Income_Category_ID}>
                  {c.Sub_Category_Name || c.Income_Name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Planned Amount</label>
            <input type="number" value={plannedAmount} onChange={(e) => setPlannedAmount(e.target.value)}
              className="w-full rounded-lg border border-stone-200 px-2 py-1.5 text-sm font-mono" placeholder="0.00" />
          </div>
          <div className="flex items-end">
            <button onClick={handleSubmit} className="rounded-lg bg-emerald-700 px-3 py-1.5 text-sm text-white hover:bg-emerald-800 w-full">Save</button>
          </div>
        </div>
      )}

      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-stone-400 border-b border-stone-200">
                <th className="py-2 pr-3 font-medium">Land</th>
                <th className="py-2 pr-3 font-medium">Month</th>
                <th className="py-2 pr-3 font-medium">Category</th>
                <th className="py-2 pr-3 font-medium text-right">Planned</th>
                <th className="py-2 pr-3 font-medium text-right">Actual</th>
                <th className="py-2 pr-3 font-medium text-right">Variance</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.Budget_ID} className="border-b border-stone-100">
                  <td className="py-2.5 pr-3 text-stone-800">{landsById[r.Land_ID]?.Land_Name}</td>
                  <td className="py-2.5 pr-3 text-stone-600">{monthLabel(r.Month)}</td>
                  <td className="py-2.5 pr-3"><Badge tone={r.Budget_Type === "Income" ? "emerald" : "amber"}>{r.categoryName}</Badge></td>
                  <td className="py-2.5 pr-3 text-right font-mono">{fmtMoney(r.Planned_Amount)}</td>
                  <td className="py-2.5 pr-3 text-right font-mono">{fmtMoney(r.actual)}</td>
                  <td className={`py-2.5 pr-3 text-right font-mono ${
                    (r.Budget_Type === "Expense" ? r.variance <= 0 : r.variance >= 0) ? "text-emerald-700" : "text-rose-600"
                  }`}>
                    {r.variance >= 0 ? "+" : ""}{fmtMoney(r.variance)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}

function PeriodComparisonCard({ transactions }) {
  const [range, setRange] = useState("month"); // month | quarter | year

  const stats = useMemo(() => {
    const now = new Date();
    let curStart, prevStart, prevEnd;
    if (range === "month") {
      curStart = new Date(now.getFullYear(), now.getMonth(), 1);
      prevStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      prevEnd = new Date(now.getFullYear(), now.getMonth(), 0);
    } else if (range === "quarter") {
      const q = Math.floor(now.getMonth() / 3);
      curStart = new Date(now.getFullYear(), q * 3, 1);
      prevStart = new Date(now.getFullYear(), q * 3 - 3, 1);
      prevEnd = new Date(now.getFullYear(), q * 3, 0);
    } else {
      curStart = new Date(now.getFullYear(), 0, 1);
      prevStart = new Date(now.getFullYear() - 1, 0, 1);
      prevEnd = new Date(now.getFullYear() - 1, 11, 31);
    }
    const iso = (d) => d.toISOString().slice(0, 10);
    const sum = (from, to, flow) => transactions
      .filter((t) => t.Date >= iso(from) && t.Date <= iso(to) && t.Tx_Flow === flow)
      .reduce((s, t) => s + (t.Total_Amount || 0), 0);

    const curEnd = now;
    const curIncome = sum(curStart, curEnd, "Income");
    const curExpense = sum(curStart, curEnd, "Expense");
    const prevIncome = sum(prevStart, prevEnd, "Income");
    const prevExpense = sum(prevStart, prevEnd, "Expense");
    const pct = (cur, prev) => (prev === 0 ? (cur === 0 ? 0 : 100) : ((cur - prev) / Math.abs(prev)) * 100);

    return {
      curIncome, curExpense, prevIncome, prevExpense,
      curNet: curIncome - curExpense, prevNet: prevIncome - prevExpense,
      incomePct: pct(curIncome, prevIncome), expensePct: pct(curExpense, prevExpense),
      netPct: pct(curIncome - curExpense, prevIncome - prevExpense),
    };
  }, [transactions, range]);

  const Delta = ({ pct, invert = false }) => {
    const good = invert ? pct <= 0 : pct >= 0;
    return (
      <span className={`inline-flex items-center gap-0.5 text-xs font-medium ${good ? "text-emerald-700" : "text-rose-600"}`}>
        {pct >= 0 ? <ArrowUp size={11} /> : <ArrowDown size={11} />}
        {Math.abs(pct).toFixed(0)}%
      </span>
    );
  };

  return (
    <SectionCard
      title="Period-over-Period"
      action={
        <select value={range} onChange={(e) => setRange(e.target.value)}
          className="rounded-lg border border-stone-200 px-2 py-1 text-xs bg-white">
          <option value="month">This month vs. last</option>
          <option value="quarter">This quarter vs. last</option>
          <option value="year">This year vs. last</option>
        </select>
      }
    >
      <div className="grid grid-cols-3 gap-4">
        <div>
          <div className="text-xs text-stone-400 uppercase tracking-wide mb-1">Income</div>
          <div className="font-mono text-lg text-emerald-700">{fmtMoneyShort(stats.curIncome)}</div>
          <Delta pct={stats.incomePct} />
        </div>
        <div>
          <div className="text-xs text-stone-400 uppercase tracking-wide mb-1">Expense</div>
          <div className="font-mono text-lg text-amber-700">{fmtMoneyShort(stats.curExpense)}</div>
          <Delta pct={stats.expensePct} invert />
        </div>
        <div>
          <div className="text-xs text-stone-400 uppercase tracking-wide mb-1">Net</div>
          <div className={`font-mono text-lg ${stats.curNet >= 0 ? "text-emerald-700" : "text-rose-600"}`}>{fmtMoneyShort(stats.curNet)}</div>
          <Delta pct={stats.netPct} />
        </div>
      </div>
    </SectionCard>
  );
}

/* ---------------------------------------------------------------------
   Add Buyer Modal — small quick-create, same pattern as inventory items
--------------------------------------------------------------------- */
function AddBuyerModal({ onClose, onSave }) {
  const [name, setName] = useState("");
  const [paymentTerm, setPaymentTerm] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    setError("");
    if (!name.trim()) return setError("Give the buyer a name.");
    const buyer = {
      Buyer_ID: "BUY-C" + Date.now().toString(36).toUpperCase(),
      Buyer_Name: name.trim(),
      Payment_Term: paymentTerm || null,
      Phone: phone || null,
    };
    setSaving(true);
    try {
      await onSave(buyer);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-stone-900/50 flex items-center justify-center z-[60] p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-sm" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200">
          <h3 className="font-serif text-lg text-stone-900">New Buyer</h3>
          <button onClick={onClose} className="text-stone-400 hover:text-stone-700"><X size={18} /></button>
        </div>
        <div className="p-5 space-y-4">
          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Buyer / Factory Name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} autoFocus
              className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
          </div>
          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Payment Term (optional)</label>
            <input value={paymentTerm} onChange={(e) => setPaymentTerm(e.target.value)} placeholder="e.g. Net 30"
              className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
          </div>
          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Phone (optional)</label>
            <input value={phone} onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
          </div>
          {error && <div className="text-xs text-rose-600 bg-rose-50 rounded-lg px-3 py-2">{error}</div>}
        </div>
        <div className="flex gap-2 px-5 py-4 border-t border-stone-200">
          <button onClick={onClose} className="flex-1 rounded-lg border border-stone-200 py-2 text-sm font-medium text-stone-600 hover:bg-stone-50">Cancel</button>
          <button onClick={handleSubmit} disabled={saving}
            className="flex-1 rounded-lg bg-emerald-700 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60">
            {saving ? "Saving..." : "Add Buyer"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------
   New Sales Batch Modal
--------------------------------------------------------------------- */
function AddSalesBatchModal({ onClose, onSave, onAddBuyer }) {
  const [fromDate, setFromDate] = useState(new Date().toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(new Date().toISOString().slice(0, 10));
  const [buyerId, setBuyerId] = useState(DATA.Buyers[0]?.Buyer_ID || "");
  const [grossQty, setGrossQty] = useState("");
  const [transportDeduction, setTransportDeduction] = useState("0");
  const [qualityDeduction, setQualityDeduction] = useState("0");
  const [factoryRate, setFactoryRate] = useState("");
  const [netIncomeOverride, setNetIncomeOverride] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [showAddBuyer, setShowAddBuyer] = useState(false);

  const gross = parseFloat(grossQty) || 0;
  const transport = parseFloat(transportDeduction) || 0;
  const quality = parseFloat(qualityDeduction) || 0;
  const rate = parseFloat(factoryRate) || 0;
  const payableQty = Math.max(0, gross - transport - quality);
  const calculatedNetIncome = payableQty * rate;
  const netIncome = netIncomeOverride !== "" ? parseFloat(netIncomeOverride) : calculatedNetIncome;
  const effectiveRate = gross > 0 ? netIncome / gross : 0;

  const handleNewBuyer = async (buyer) => {
    await onAddBuyer(buyer);
    setBuyerId(buyer.Buyer_ID);
  };

  const handleSubmit = async () => {
    setError("");
    if (toDate < fromDate) return setError("'To' date can't be before 'From' date.");
    if (!gross || gross <= 0) return setError("Enter the gross harvest quantity.");
    if (!netIncome || netIncome <= 0) return setError("Net income must be greater than 0 — check the factory rate or enter it manually.");

    const batch = {
      Batch_ID: "BATCH-" + Date.now().toString(36).toUpperCase(),
      From_Date: fromDate,
      To_Date: toDate,
      Buyer_ID: buyerId || null,
      Gross_Harvest_Qty: gross,
      Payable_Qty: payableQty,
      Transport_Deduction: transport,
      Quality_Deduction: quality,
      Net_Income: netIncome,
      Factory_Rate: rate || null,
      Effective_Rate: effectiveRate,
      Notes: notes || "",
    };
    setSaving(true);
    try {
      await onSave(batch);
      onClose();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-stone-900/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200">
          <h3 className="font-serif text-lg text-stone-900">New Tea Sales Batch</h3>
          <button onClick={onClose} className="text-stone-400 hover:text-stone-700"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-4">
          <div className="text-xs text-stone-500 bg-stone-50 rounded-lg px-3 py-2">
            This covers a shipment sold to the factory over a date range. After saving, you'll split the income
            across the lands that contributed harvest during that period.
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">From Date</label>
              <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">To Date</label>
              <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-medium text-stone-500">Buyer / Factory (optional)</label>
              <button type="button" onClick={() => setShowAddBuyer(true)} className="text-xs text-emerald-700 font-medium hover:underline">+ New buyer</button>
            </div>
            <select value={buyerId} onChange={(e) => setBuyerId(e.target.value)}
              className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
              <option value="">None</option>
              {DATA.Buyers.map((b) => <option key={b.Buyer_ID} value={b.Buyer_ID}>{b.Buyer_Name}</option>)}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Gross Harvest Qty (kg)</label>
              <input type="number" min="0" step="0.01" value={grossQty} onChange={(e) => setGrossQty(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600" />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Factory Rate (Rs/kg)</label>
              <input type="number" min="0" step="0.01" value={factoryRate} onChange={(e) => setFactoryRate(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Transport Deduction (kg)</label>
              <input type="number" min="0" step="0.01" value={transportDeduction} onChange={(e) => setTransportDeduction(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600" />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Quality Deduction (kg)</label>
              <input type="number" min="0" step="0.01" value={qualityDeduction} onChange={(e) => setQualityDeduction(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600" />
            </div>
          </div>

          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 grid grid-cols-3 gap-3 text-center">
            <div>
              <div className="text-[10px] text-emerald-700 uppercase tracking-wide">Payable Qty</div>
              <div className="font-mono text-sm text-emerald-900">{fmtQty(payableQty)}</div>
            </div>
            <div>
              <div className="text-[10px] text-emerald-700 uppercase tracking-wide">Effective Rate</div>
              <div className="font-mono text-sm text-emerald-900">{effectiveRate.toFixed(2)}/kg</div>
            </div>
            <div>
              <div className="text-[10px] text-emerald-700 uppercase tracking-wide">Net Income</div>
              <div className="font-mono text-sm text-emerald-900">{fmtMoneyShort(netIncome)}</div>
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">
              Override Net Income (optional — auto-calculated above from qty × rate)
            </label>
            <input type="number" min="0" step="0.01" value={netIncomeOverride} onChange={(e) => setNetIncomeOverride(e.target.value)}
              placeholder={calculatedNetIncome ? calculatedNetIncome.toFixed(2) : "0.00"}
              className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600" />
          </div>

          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Notes (optional)</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2}
              className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
          </div>

          {error && <div className="text-xs text-rose-600 bg-rose-50 rounded-lg px-3 py-2">{error}</div>}
        </div>

        <div className="flex gap-2 px-5 py-4 border-t border-stone-200">
          <button onClick={onClose} className="flex-1 rounded-lg border border-stone-200 py-2 text-sm font-medium text-stone-600 hover:bg-stone-50">Cancel</button>
          <button onClick={handleSubmit} disabled={saving}
            className="flex-1 rounded-lg bg-emerald-700 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60">
            {saving ? "Saving..." : "Save Batch"}
          </button>
        </div>
      </div>

      {showAddBuyer && (
        <AddBuyerModal onClose={() => setShowAddBuyer(false)} onSave={handleNewBuyer} />
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------
   Allocate Batch Modal — splits a batch's net income across lands based
   on each land's share of harvest quantity within the batch's date
   range, then posts real Income transactions to the ledger.
--------------------------------------------------------------------- */
function AllocateBatchModal({ batch, onClose, onPost }) {
  const suggested = useMemo(() => {
    const harvestByLand = {};
    DATA.Crop_Harvest_Log.forEach((h) => {
      if (h.Date >= batch.From_Date && h.Date <= batch.To_Date) {
        harvestByLand[h.Land_ID] = (harvestByLand[h.Land_ID] || 0) + (h.Quantity || 0);
      }
    });
    const totalQty = Object.values(harvestByLand).reduce((s, q) => s + q, 0);
    return Object.entries(harvestByLand).map(([landId, qty]) => ({
      Land_ID: landId,
      Allocated_Qty: qty,
      Allocated_Amount: totalQty > 0 ? Math.round((qty / totalQty) * batch.Net_Income * 100) / 100 : 0,
    }));
  }, [batch]);

  const [rows, setRows] = useState(suggested);
  const [error, setError] = useState("");
  const [posting, setPosting] = useState(false);

  const totalAllocated = rows.reduce((s, r) => s + (parseFloat(r.Allocated_Amount) || 0), 0);
  const remaining = batch.Net_Income - totalAllocated;

  const updateAmount = (landId, value) => {
    setRows((rs) => rs.map((r) => (r.Land_ID === landId ? { ...r, Allocated_Amount: value } : r)));
  };

  const handlePost = async () => {
    setError("");
    const cleanRows = rows.map((r) => ({ ...r, Allocated_Amount: parseFloat(r.Allocated_Amount) || 0 }));
    if (cleanRows.every((r) => r.Allocated_Amount === 0)) return setError("Every land's allocation is zero — nothing to post.");
    setPosting(true);
    try {
      await onPost(cleanRows);
      onClose();
    } catch (err) {
      setError(err.message);
      setPosting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-stone-900/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200">
          <div>
            <h3 className="font-serif text-lg text-stone-900">Allocate to Lands</h3>
            <p className="text-xs text-stone-400">{fmtDate(batch.From_Date)} to {fmtDate(batch.To_Date)} · {fmtMoney(batch.Net_Income)}</p>
          </div>
          <button onClick={onClose} className="text-stone-400 hover:text-stone-700"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-4">
          {rows.length === 0 ? (
            <EmptyState icon={Factory} title="No harvest recorded in this date range"
              message="There's nothing to split — no harvest log entries fall between these dates, so there's no basis for a proportional split." />
          ) : (
            <>
              <div className="text-xs text-stone-500 bg-stone-50 rounded-lg px-3 py-2">
                Suggested split is proportional to each land's harvest quantity in this date range. Adjust any
                amount below if the real settlement doesn't match exactly.
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-stone-400 border-b border-stone-200">
                    <th className="py-2 pr-3 font-medium">Land</th>
                    <th className="py-2 pr-3 font-medium text-right">Harvest Qty</th>
                    <th className="py-2 pr-3 font-medium text-right">Allocated Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.Land_ID} className="border-b border-stone-100">
                      <td className="py-2 pr-3 text-stone-800">{landsById[r.Land_ID]?.Land_Name || r.Land_ID}</td>
                      <td className="py-2 pr-3 text-right font-mono text-stone-600">{fmtQty(r.Allocated_Qty)}</td>
                      <td className="py-2 pr-3 text-right">
                        <input type="number" step="0.01" value={r.Allocated_Amount}
                          onChange={(e) => updateAmount(r.Land_ID, e.target.value)}
                          className="w-28 text-right rounded-lg border border-stone-200 px-2 py-1 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm ${
                Math.abs(remaining) < 0.01 ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"
              }`}>
                <span>Total allocated: {fmtMoney(totalAllocated)}</span>
                <span>{Math.abs(remaining) < 0.01 ? "Fully allocated" : `Rs. ${remaining.toFixed(2)} unallocated`}</span>
              </div>
            </>
          )}

          {error && <div className="text-xs text-rose-600 bg-rose-50 rounded-lg px-3 py-2">{error}</div>}
        </div>

        <div className="flex gap-2 px-5 py-4 border-t border-stone-200">
          <button onClick={onClose} className="flex-1 rounded-lg border border-stone-200 py-2 text-sm font-medium text-stone-600 hover:bg-stone-50">Cancel</button>
          <button onClick={handlePost} disabled={posting || rows.length === 0}
            className="flex-1 rounded-lg bg-emerald-700 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-40">
            {posting ? "Posting..." : "Confirm & Post to Ledger"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------
   Tea Sales View
--------------------------------------------------------------------- */
function TeaSalesView({ onAddBatch, onAddBuyer, onPostAllocation }) {
  const [showAddBatch, setShowAddBatch] = useState(false);
  const [allocatingBatch, setAllocatingBatch] = useState(null);
  const batches = [...DATA.Tea_Sales_Batch].sort((a, b) => (a.From_Date < b.From_Date ? 1 : -1));
  const allocatedBatchIds = new Set(DATA.Sales_Allocation.map((a) => a.Batch_ID));

  return (
    <div className="space-y-6">
      <SectionCard
        title={`Sales Batches (${batches.length})`}
        action={
          <button onClick={() => setShowAddBatch(true)}
            className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 flex items-center gap-1">
            <Plus size={13} /> New Batch
          </button>
        }
      >
        {batches.length === 0 ? (
          <EmptyState icon={Factory} title="No tea sales batches yet"
            message="Record a factory shipment here, then split the proceeds across the lands that contributed harvest during that period." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-stone-400 border-b border-stone-200">
                  <th className="py-2 pr-3 font-medium">Period</th>
                  <th className="py-2 pr-3 font-medium">Buyer</th>
                  <th className="py-2 pr-3 font-medium text-right">Gross Qty</th>
                  <th className="py-2 pr-3 font-medium text-right">Net Income</th>
                  <th className="py-2 pr-3 font-medium text-right">Rate</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => {
                  const isAllocated = allocatedBatchIds.has(b.Batch_ID);
                  return (
                    <tr key={b.Batch_ID} className="border-b border-stone-100 hover:bg-stone-50">
                      <td className="py-2.5 pr-3 text-stone-800 whitespace-nowrap">{fmtDate(b.From_Date)} – {fmtDate(b.To_Date)}</td>
                      <td className="py-2.5 pr-3 text-stone-600">{buyerById[b.Buyer_ID]?.Buyer_Name || "-"}</td>
                      <td className="py-2.5 pr-3 text-right font-mono text-stone-700">{fmtQty(b.Gross_Harvest_Qty)}</td>
                      <td className="py-2.5 pr-3 text-right font-mono text-emerald-700">{fmtMoney(b.Net_Income)}</td>
                      <td className="py-2.5 pr-3 text-right font-mono text-stone-500">{fmtMoney(b.Effective_Rate)}/kg</td>
                      <td className="py-2.5 pr-3">
                        <Badge tone={isAllocated ? "emerald" : "amber"}>{isAllocated ? "Allocated" : "Pending"}</Badge>
                      </td>
                      <td className="py-2.5 pr-3 text-right">
                        {!isAllocated && (
                          <button onClick={() => setAllocatingBatch(b)}
                            className="rounded-lg border border-emerald-200 text-emerald-700 px-2.5 py-1 text-xs font-medium hover:bg-emerald-50 flex items-center gap-1 ml-auto">
                            <Scale size={12} /> Allocate
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {DATA.Sales_Allocation.length > 0 && (
        <SectionCard title="Allocation History">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-stone-400 border-b border-stone-200">
                  <th className="py-2 pr-3 font-medium">Batch</th>
                  <th className="py-2 pr-3 font-medium">Land</th>
                  <th className="py-2 pr-3 font-medium text-right">Qty</th>
                  <th className="py-2 pr-3 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {DATA.Sales_Allocation.map((a) => (
                  <tr key={a.Allocation_ID} className="border-b border-stone-100">
                    <td className="py-2 pr-3 text-stone-600 font-mono text-xs">{a.Batch_ID}</td>
                    <td className="py-2 pr-3 text-stone-800">{landsById[a.Land_ID]?.Land_Name || a.Land_ID}</td>
                    <td className="py-2 pr-3 text-right font-mono text-stone-600">{fmtQty(a.Allocated_Qty)}</td>
                    <td className="py-2 pr-3 text-right font-mono text-emerald-700">{fmtMoney(a.Allocated_Amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {showAddBatch && (
        <AddSalesBatchModal onClose={() => setShowAddBatch(false)} onSave={onAddBatch} onAddBuyer={onAddBuyer} />
      )}
      {allocatingBatch && (
        <AllocateBatchModal
          batch={allocatingBatch}
          onClose={() => setAllocatingBatch(null)}
          onPost={(rows) => onPostAllocation(allocatingBatch, rows)}
        />
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------
   Recurring Transactions
--------------------------------------------------------------------- */
function AddRecurringModal({ onClose, onSave, initial = null }) {
  const isEdit = !!initial;
  const [landId, setLandId] = useState(initial?.Land_ID || DATA.Lands[0]?.Land_ID || "");
  const [subPropId, setSubPropId] = useState(initial?.Sub_Property_ID || "");
  const [flow, setFlow] = useState(initial?.Tx_Flow || "Expense");
  const [incCat, setIncCat] = useState(initial?.Income_Category_ID || DATA.Income_Categories[0]?.Income_Category_ID || "");
  const [expCat, setExpCat] = useState(initial?.Expense_Category_ID || DATA.Expense_Categories[0]?.Expense_Category_ID || "");
  const [expSubCat, setExpSubCat] = useState(initial?.Expense_Sub_Category_ID || "");
  const [amount, setAmount] = useState(initial ? String(initial.Amount) : "");
  const [dayOfMonth, setDayOfMonth] = useState(initial ? String(initial.Day_Of_Month) : "1");
  const [startDate, setStartDate] = useState(initial?.Start_Date || new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(initial?.End_Date || "");
  const [notes, setNotes] = useState(initial?.Notes || "");
  const [active, setActive] = useState(initial ? initial.Active : true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const subProps = subPropsByLand[landId] || [];
  const expSubOptions = DATA.Expense_Sub_Categories.filter((sc) => sc.Expense_Category_ID === expCat);

  const handleSubmit = async () => {
    setError("");
    const amt = parseFloat(amount);
    const dom = parseInt(dayOfMonth, 10);
    if (!landId) return setError("Select a land.");
    if (!amt || amt <= 0) return setError("Enter a valid amount greater than 0.");
    if (!dom || dom < 1 || dom > 28) return setError("Day of month must be between 1 and 28.");

    const rule = {
      Recurring_ID: isEdit ? initial.Recurring_ID : "REC-" + Date.now().toString(36).toUpperCase(),
      Land_ID: landId,
      Sub_Property_ID: subPropId || null,
      Tx_Flow: flow,
      Income_Category_ID: flow === "Income" ? incCat : null,
      Expense_Category_ID: flow === "Expense" ? expCat : null,
      Expense_Sub_Category_ID: flow === "Expense" ? (expSubCat || null) : null,
      Amount: amt,
      Notes: notes || "",
      Day_Of_Month: dom,
      Start_Date: startDate,
      End_Date: endDate || null,
      Active: isEdit ? active : true,
      Created_By: isEdit ? initial.Created_By : "manual-entry",
    };
    setSaving(true);
    try {
      await onSave(rule);
      onClose();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-stone-900/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200">
          <h3 className="font-serif text-lg text-stone-900">{isEdit ? "Edit Recurring Rule" : "New Recurring Transaction"}</h3>
          <button onClick={onClose} className="text-stone-400 hover:text-stone-700"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex rounded-lg border border-stone-200 p-1 bg-stone-50">
            {["Income", "Expense"].map((f) => (
              <button key={f} onClick={() => setFlow(f)}
                className={`flex-1 rounded-md py-1.5 text-sm font-medium transition-colors ${
                  flow === f ? (f === "Income" ? "bg-emerald-700 text-white" : "bg-amber-700 text-white") : "text-stone-500"
                }`}>
                {f}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Amount (Rs.)</label>
              <input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600" />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Day of Month</label>
              <input type="number" min="1" max="28" value={dayOfMonth} onChange={(e) => setDayOfMonth(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600" />
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Land</label>
            <select value={landId} onChange={(e) => { setLandId(e.target.value); setSubPropId(""); }}
              className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
              {DATA.Lands.map((l) => <option key={l.Land_ID} value={l.Land_ID}>{l.Land_Name}</option>)}
            </select>
          </div>

          {subProps.length > 0 && (
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Sub-Property (optional)</label>
              <select value={subPropId} onChange={(e) => setSubPropId(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                <option value="">None</option>
                {subProps.map((sp) => <option key={sp.Sub_Property_ID} value={sp.Sub_Property_ID}>{sp.Sub_Property_Name}</option>)}
              </select>
            </div>
          )}

          {flow === "Income" ? (
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Income Category</label>
              <select value={incCat} onChange={(e) => setIncCat(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                {DATA.Income_Categories.map((c) => <option key={c.Income_Category_ID} value={c.Income_Category_ID}>{c.Income_Name}</option>)}
              </select>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-stone-500 mb-1 block">Expense Category</label>
                <select value={expCat} onChange={(e) => { setExpCat(e.target.value); setExpSubCat(""); }}
                  className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                  {DATA.Expense_Categories.map((c) => <option key={c.Expense_Category_ID} value={c.Expense_Category_ID}>{c.Category_Name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-stone-500 mb-1 block">Sub-Category</label>
                <select value={expSubCat} onChange={(e) => setExpSubCat(e.target.value)}
                  className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600">
                  <option value="">None</option>
                  {expSubOptions.map((c) => <option key={c.Expense_Sub_Category_ID} value={c.Expense_Sub_Category_ID}>{c.Sub_Category_Name}</option>)}
                </select>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">Start Date</label>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-500 mb-1 block">End Date (optional)</label>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Notes (optional)</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2}
              placeholder="e.g. Monthly cottage caretaker salary"
              className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
          </div>

          {isEdit && (
            <label className="flex items-center gap-2 text-sm text-stone-600 cursor-pointer">
              <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)}
                className="rounded border-stone-300 text-emerald-600 focus:ring-emerald-600" />
              Active (uncheck to pause this rule without deleting it)
            </label>
          )}

          {error && <div className="text-xs text-rose-600 bg-rose-50 rounded-lg px-3 py-2">{error}</div>}
        </div>

        <div className="flex gap-2 px-5 py-4 border-t border-stone-200">
          <button onClick={onClose} className="flex-1 rounded-lg border border-stone-200 py-2 text-sm font-medium text-stone-600 hover:bg-stone-50">Cancel</button>
          <button onClick={handleSubmit} disabled={saving}
            className="flex-1 rounded-lg bg-emerald-700 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60">
            {saving ? "Saving..." : (isEdit ? "Save Changes" : "Create Rule")}
          </button>
        </div>
      </div>
    </div>
  );
}

function DueRuleRow({ rule, onPost, onSkip }) {
  const [amount, setAmount] = useState(String(rule.Amount));
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);

  const categoryName = rule.Tx_Flow === "Income"
    ? incCatById[rule.Income_Category_ID]?.Income_Name
    : (expSubCatById[rule.Expense_Sub_Category_ID]?.Sub_Category_Name || expCatById[rule.Expense_Category_ID]?.Category_Name);

  const handlePost = async () => {
    setBusy(true);
    await onPost(rule, parseFloat(amount) || rule.Amount, date);
    setBusy(false);
  };
  const handleSkip = async () => {
    setBusy(true);
    await onSkip(rule, date);
    setBusy(false);
  };

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5">
      <div className="flex-1 min-w-[160px]">
        <div className="text-sm font-medium text-stone-800">{landsById[rule.Land_ID]?.Land_Name} · {categoryName}</div>
        <div className="text-xs text-stone-500">{rule.Notes || (rule.Tx_Flow === "Income" ? "Recurring income" : "Recurring expense")}</div>
      </div>
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
        className="rounded-lg border border-stone-200 px-2 py-1 text-xs" />
      <input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)}
        className="w-24 rounded-lg border border-stone-200 px-2 py-1 text-xs font-mono text-right" />
      <button onClick={handleSkip} disabled={busy} className="rounded-lg border border-stone-200 px-2.5 py-1 text-xs text-stone-600 hover:bg-white">Skip</button>
      <button onClick={handlePost} disabled={busy} className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-800">
        {busy ? "..." : "Post"}
      </button>
    </div>
  );
}

function RecurringView({ onAddRule, onEditRule, onPost, onSkip }) {
  const [showAdd, setShowAdd] = useState(false);
  const [editingRule, setEditingRule] = useState(null);
  const rules = DATA.Recurring_Transactions;
  const dueRules = useMemo(() => getDueRecurringRules(rules), [rules]);

  return (
    <div className="space-y-6">
      {dueRules.length > 0 && (
        <SectionCard title={`Due This Month (${dueRules.length})`}>
          <div className="space-y-2">
            {dueRules.map((r) => (
              <DueRuleRow key={r.Recurring_ID} rule={r} onPost={onPost} onSkip={onSkip} />
            ))}
          </div>
        </SectionCard>
      )}

      <SectionCard
        title={`Recurring Rules (${rules.length})`}
        action={
          <button onClick={() => setShowAdd(true)}
            className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 flex items-center gap-1">
            <Plus size={13} /> New Rule
          </button>
        }
      >
        {rules.length === 0 ? (
          <EmptyState icon={Repeat} title="No recurring transactions set up"
            message="Set up things that repeat every month — salaries, rent, subscriptions — so you get a reminder to confirm them instead of re-entering from scratch." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-stone-400 border-b border-stone-200">
                  <th className="py-2 pr-3 font-medium">Land</th>
                  <th className="py-2 pr-3 font-medium">Category</th>
                  <th className="py-2 pr-3 font-medium text-right">Amount</th>
                  <th className="py-2 pr-3 font-medium">Day</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium text-right">Edit</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((r) => {
                  const categoryName = r.Tx_Flow === "Income"
                    ? incCatById[r.Income_Category_ID]?.Income_Name
                    : (expSubCatById[r.Expense_Sub_Category_ID]?.Sub_Category_Name || expCatById[r.Expense_Category_ID]?.Category_Name);
                  return (
                    <tr key={r.Recurring_ID} className="border-b border-stone-100 hover:bg-stone-50">
                      <td className="py-2.5 pr-3 text-stone-800">{landsById[r.Land_ID]?.Land_Name}</td>
                      <td className="py-2.5 pr-3"><Badge tone={r.Tx_Flow === "Income" ? "emerald" : "amber"}>{categoryName}</Badge></td>
                      <td className="py-2.5 pr-3 text-right font-mono text-stone-700">{fmtMoney(r.Amount)}</td>
                      <td className="py-2.5 pr-3 text-stone-500">Day {r.Day_Of_Month}</td>
                      <td className="py-2.5 pr-3"><Badge tone={r.Active ? "emerald" : "stone"}>{r.Active ? "Active" : "Paused"}</Badge></td>
                      <td className="py-2.5 pr-3 text-right">
                        <button onClick={() => setEditingRule(r)} title="Edit rule"
                          className="p-1.5 rounded-md text-stone-400 hover:text-emerald-700 hover:bg-emerald-50">
                          <Pencil size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {showAdd && <AddRecurringModal onClose={() => setShowAdd(false)} onSave={onAddRule} />}
      {editingRule && (
        <AddRecurringModal
          initial={editingRule}
          onClose={() => setEditingRule(null)}
          onSave={(rule) => onEditRule(rule)}
        />
      )}
    </div>
  );
}

function ReportsView({ derived, transactions }) {
  const { ownerPnL } = derived;
  const rows = Object.values(ownerPnL);

  const exportOwnerCSV = (r) => {
    downloadCSV(`${r.owner.Owner_Name.replace(/\s+/g, "_")}_pnl.csv`, [
      ["Owner", r.owner.Owner_Name],
      [],
      ["Metric", "Amount (LKR)"],
      ["Income (share)", Math.round(r.income)],
      ["Expense (share)", Math.round(r.expense)],
      ["Net", Math.round(r.income - r.expense)],
    ]);
  };

  return (
    <div className="space-y-6">
      <PeriodComparisonCard transactions={transactions} />

      <DetailedReportPanel transactions={transactions} />

      <SectionCard title="Profit & Loss by Owner (weighted by ownership share)">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-stone-400 border-b border-stone-200">
                <th className="py-2 pr-3 font-medium">Owner</th>
                <th className="py-2 pr-3 font-medium text-right">Income (share)</th>
                <th className="py-2 pr-3 font-medium text-right">Expense (share)</th>
                <th className="py-2 pr-3 font-medium text-right">Net</th>
                <th className="py-2 pr-3 font-medium text-right">Export</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const net = r.income - r.expense;
                return (
                  <tr key={r.owner.Owner_ID} className="border-b border-stone-100">
                    <td className="py-3 pr-3 font-medium text-stone-800">{r.owner.Owner_Name}</td>
                    <td className="py-3 pr-3 text-right font-mono text-emerald-700">{fmtMoney(r.income)}</td>
                    <td className="py-3 pr-3 text-right font-mono text-amber-700">{fmtMoney(r.expense)}</td>
                    <td className={`py-3 pr-3 text-right font-mono font-semibold ${net >= 0 ? "text-emerald-700" : "text-rose-600"}`}>{fmtMoney(net)}</td>
                    <td className="py-3 pr-3 text-right">
                      <button onClick={() => exportOwnerCSV(r)} title="Export this owner's P&L" className="p-1.5 rounded-md text-stone-400 hover:text-emerald-700 hover:bg-emerald-50">
                        <Download size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SectionCard>

      <SectionCard title="Expense Categories — Full Breakdown">
        <ResponsiveContainer width="100%" height={Math.max(200, derived.expByCat.length * 32)}>
          <BarChart data={derived.expByCat} layout="vertical" margin={{ left: 10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" horizontal={false} />
            <XAxis type="number" tick={{ fontSize: 11, fill: "#78716c" }} tickFormatter={fmtMoneyShort} />
            <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: "#57534e" }} width={140} />
            <Tooltip formatter={(v) => fmtMoney(v)} contentStyle={{ borderRadius: 8, borderColor: "#e7e5e4", fontSize: 12 }} />
            <Bar dataKey="value" fill="#7c2d12" radius={[0, 4, 4, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </SectionCard>
    </div>
  );
}

/* ---------------------------------------------------------------------
   App shell
--------------------------------------------------------------------- */
const NAV = [
  { id: "dashboard", label: "Dashboard", icon: LayoutGrid },
  { id: "lands", label: "Lands & Properties", icon: Map },
  { id: "transactions", label: "Transactions", icon: Receipt },
  { id: "harvest", label: "Harvest Log", icon: Leaf },
  { id: "tea_sales", label: "Tea Sales", icon: Factory },
  { id: "inventory", label: "Inventory", icon: Package },
  { id: "budget", label: "Budget", icon: PiggyBank },
  { id: "recurring", label: "Recurring", icon: Repeat },
  { id: "directory", label: "Directory", icon: Contact },
  { id: "reports", label: "Reports", icon: PieIcon },
];

// ---------------------------------------------------------------------
// Role permissions — these now mirror the real Row-Level Security
// policies enforced by Postgres (see rls_policies.sql). The `role` value
// itself comes from the logged-in account's row in app_users, passed in
// as a prop from Root.jsx — nobody can change their own role from here.
// This UI gating is a courtesy (hides things that would fail anyway);
// the database is what actually stops unauthorized access.
// ---------------------------------------------------------------------
const ALL_NAV_IDS = NAV.map((n) => n.id);
const ROLES = {
  Owner: {
    label: "Owner", nav: ALL_NAV_IDS,
    canEdit: true, canDelete: true, canReverse: true, canImport: true, canManageBudget: true, viewLedger: true,
  },
  Manager: {
    label: "Manager", nav: ALL_NAV_IDS,
    canEdit: true, canDelete: true, canReverse: true, canImport: true, canManageBudget: true, viewLedger: true,
  },
  Laborer: {
    label: "Laborer", nav: ["transactions", "harvest", "inventory"],
    canEdit: false, canDelete: false, canReverse: false, canImport: false, canManageBudget: false, viewLedger: false,
  },
  Admin: {
    label: "Admin", nav: ALL_NAV_IDS,
    canEdit: true, canDelete: true, canReverse: true, canImport: true, canManageBudget: true, viewLedger: true,
  },
};

/* ---------------------------------------------------------------------
   Global Search — searches names across the reference data that's
   already loaded client-side (lands, laborers, suppliers, buyers,
   inventory items) plus transaction notes. Jumps to the right module,
   pre-selecting/pre-filtering where the target view supports it.
--------------------------------------------------------------------- */
function GlobalSearch({ onNavigate, onClose }) {
  const [query, setQuery] = useState("");
  const inputRef = useRef(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const out = [];

    DATA.Lands.forEach((l) => {
      if (l.Land_Name.toLowerCase().includes(q)) {
        out.push({ type: "Land", label: l.Land_Name, sub: l.Land_Category, action: () => onNavigate("lands", { landId: l.Land_ID }) });
      }
    });
    DATA.Laborers.forEach((p) => {
      if (p.Labor_Name.toLowerCase().includes(q)) {
        out.push({ type: "Laborer", label: p.Labor_Name, sub: p.Labor_Type, action: () => onNavigate("directory") });
      }
    });
    DATA.Suppliers.forEach((s) => {
      if (s.Supplier_Name.toLowerCase().includes(q)) {
        out.push({ type: "Supplier", label: s.Supplier_Name, sub: s.Phone || "", action: () => onNavigate("directory") });
      }
    });
    DATA.Buyers.forEach((b) => {
      if (b.Buyer_Name.toLowerCase().includes(q)) {
        out.push({ type: "Buyer", label: b.Buyer_Name, sub: b.Payment_Term || "", action: () => onNavigate("directory") });
      }
    });
    DATA.Inventory_Items.forEach((it) => {
      if (it.Item_Name.toLowerCase().includes(q)) {
        out.push({ type: "Item", label: it.Item_Name, sub: it.Item_Category || "", action: () => onNavigate("inventory") });
      }
    });
    DATA.Transactions.forEach((t) => {
      if (t.Notes && t.Notes.toLowerCase().includes(q)) {
        out.push({
          type: "Transaction",
          label: t.Notes,
          sub: `${landsById[t.Land_ID]?.Land_Name || ""} · ${fmtMoney(t.Total_Amount)}`,
          action: () => onNavigate("transactions", { search: t.Notes }),
        });
      }
    });

    return out.slice(0, 20); // keep it fast and scannable
  }, [query]);

  return (
    <div className="fixed inset-0 bg-stone-900/40 flex items-start justify-center z-[70] p-4 pt-24" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-lg max-h-[70vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 py-3 border-b border-stone-200">
          <Search size={16} className="text-stone-400 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && onClose()}
            placeholder="Search lands, laborers, suppliers, buyers, items, transaction notes..."
            className="flex-1 text-sm focus:outline-none"
          />
          <button onClick={onClose} className="text-stone-400 hover:text-stone-700"><X size={16} /></button>
        </div>
        <div className="overflow-y-auto flex-1">
          {query.trim().length < 2 ? (
            <div className="px-4 py-8 text-center text-sm text-stone-400">Type at least 2 characters to search</div>
          ) : results.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-stone-400">No matches for "{query}"</div>
          ) : (
            results.map((r, i) => (
              <button key={i} onClick={() => { r.action(); onClose(); }}
                className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-stone-50 border-b border-stone-50 last:border-0">
                <div className="min-w-0">
                  <div className="text-sm text-stone-800 truncate">{r.label}</div>
                  {r.sub && <div className="text-xs text-stone-400 truncate">{r.sub}</div>}
                </div>
                <Badge>{r.type}</Badge>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function ConfirmDialog({ title, message, confirmLabel = "Confirm", tone = "rose", onConfirm, onCancel }) {
  return (
    <div className="fixed inset-0 bg-stone-900/40 flex items-center justify-center z-50 p-4" onClick={onCancel}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-5" onClick={(e) => e.stopPropagation()}>
        <h3 className="font-serif text-lg text-stone-900 mb-1.5">{title}</h3>
        <p className="text-sm text-stone-500 mb-5">{message}</p>
        <div className="flex gap-2">
          <button onClick={onCancel} className="flex-1 rounded-lg border border-stone-200 py-2 text-sm font-medium text-stone-600 hover:bg-stone-50">Cancel</button>
          <button onClick={onConfirm}
            className={`flex-1 rounded-lg py-2 text-sm font-medium text-white ${tone === "rose" ? "bg-rose-600 hover:bg-rose-700" : "bg-emerald-700 hover:bg-emerald-800"}`}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function App({ role, userId, onSignOut }) {
  const [view, setView] = useState("dashboard");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [navParams, setNavParams] = useState({});
  const [showAddModal, setShowAddModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showAddHarvestModal, setShowAddHarvestModal] = useState(false);
  const [showAddMovementModal, setShowAddMovementModal] = useState(false);
  const [showAddItemModal, setShowAddItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [editingTx, setEditingTx] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null); // { type: 'delete'|'reverse', tx }
  const [saveNotice, setSaveNotice] = useState("");
  const [dataVersion, setDataVersion] = useState(0);

  const perms = ROLES[role] || ROLES.Laborer;

  useEffect(() => {
    const handler = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setShowSearch(true);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const handleSearchNavigate = (targetView, params = {}) => {
    setNavParams(params);
    setView(targetView);
  };
  const visibleNav = NAV.filter((n) => perms.nav.includes(n.id));

  useEffect(() => {
    if (!perms.nav.includes(view)) setView(perms.nav[0] || "transactions");
  }, [role]);

  // Pull the latest data from Supabase and force a re-render. Called
  // after every local write, and whenever a realtime change comes in
  // from ANY connected device — this is what makes it real-time.
  const refreshData = async () => {
    const fresh = await loadAllData();
    setLiveData(fresh);
    setDataVersion((v) => v + 1);
  };

  useEffect(() => {
    const unsubscribers = [
      subscribeToTable("transactions", refreshData),
      subscribeToTable("budget_planning", refreshData),
      subscribeToTable("crop_harvest_log", refreshData),
      subscribeToTable("inventory_items", refreshData),
      subscribeToTable("inventory_movements", refreshData),
    ];
    return () => unsubscribers.forEach((unsub) => unsub());
  }, []);

  const allTransactions = DATA.Transactions;
  const derived = useDerived(allTransactions);
  const reversedIds = useMemo(
    () => allTransactions.filter((t) => t.Reversal_Of).map((t) => t.Reversal_Of),
    [dataVersion]
  );

  const notify = (msg) => { setSaveNotice(msg); setTimeout(() => setSaveNotice(""), 2500); };
  const notifyError = (err) => { setSaveNotice("Error: " + err.message); setTimeout(() => setSaveNotice(""), 4000); };

  const handleAddTransaction = async (tx) => {
    try {
      let receiptPath = null;
      if (tx._receiptFile) {
        receiptPath = await uploadReceipt(tx._receiptFile, tx.Transaction_ID);
      }
      const { _receiptFile, ...cleanTx } = tx;
      await insertTransaction({ ...cleanTx, Created_By: userId, Receipt_Path: receiptPath });
      await refreshData();
      notify("Transaction saved to the database");
    } catch (err) { notifyError(err); }
  };

  const handleViewReceipt = async (path) => {
    try {
      const url = await getReceiptSignedUrl(path);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) { notifyError(err); }
  };


  const handleImportTransactions = async (rows) => {
    try {
      for (const row of rows) await insertTransaction({ ...row, Created_By: userId });
      await refreshData();
      notify(`${rows.length} transaction${rows.length === 1 ? "" : "s"} imported`);
    } catch (err) { notifyError(err); }
  };

  const handleEditSave = async (tx) => {
    try {
      let receiptPath = tx.Receipt_Path || null;
      if (tx._receiptFile) {
        receiptPath = await uploadReceipt(tx._receiptFile, tx.Transaction_ID);
      }
      const { _receiptFile, ...cleanTx } = tx;
      await updateTransaction({ ...cleanTx, Receipt_Path: receiptPath });
      await refreshData();
      notify("Transaction updated");
    } catch (err) { notifyError(err); }
  };

  const handleDeleteConfirmed = async (tx) => {
    try {
      await deleteTransaction(tx.Transaction_ID);
      await refreshData();
      notify("Transaction deleted");
    } catch (err) { notifyError(err); }
    setConfirmAction(null);
  };

  const handleReverseConfirmed = async (tx) => {
    const reversal = {
      Transaction_ID: "TXN-R" + Date.now().toString(36).toUpperCase(),
      Date: new Date().toISOString().slice(0, 10),
      Tx_Flow: tx.Tx_Flow,
      Land_ID: tx.Land_ID,
      Sub_Property_ID: tx.Sub_Property_ID,
      Income_Category_ID: tx.Income_Category_ID,
      Expense_Category_ID: tx.Expense_Category_ID,
      Expense_Sub_Category_ID: tx.Expense_Sub_Category_ID,
      Total_Amount: -(tx.Total_Amount || 0),
      Notes: `Reversal of ${tx.Transaction_ID}${tx.Notes ? " — " + tx.Notes : ""}`,
      Created_By: userId,
      Created_Datetime: new Date().toISOString(),
      Reversal_Of: tx.Transaction_ID,
    };
    try {
      await insertTransaction(reversal);
      await refreshData();
      notify("Correcting entry posted");
    } catch (err) { notifyError(err); }
    setConfirmAction(null);
  };

  const handleAddBudget = async (b) => {
    try {
      await insertBudgetLine(b);
      await refreshData();
      notify("Budget line saved to the database");
    } catch (err) { notifyError(err); }
  };

  const handleAddHarvest = async (h) => {
    const { _pluckers, ...cleanHarvest } = h;
    await insertHarvest({ ...cleanHarvest, Created_By: userId }); // let this throw — modal shows the error inline
    if (_pluckers && _pluckers.length > 0) {
      await insertHarvestPluckerDetails(h.Harvest_ID, _pluckers, userId);
    }
    await refreshData();
    notify("Harvest entry saved to the database");
  };

  const handleAddMovement = async (m) => {
    try {
      await insertInventoryMovement({ ...m, Created_By: userId });
      await refreshData();
      notify("Inventory movement saved to the database");
    } catch (err) { notifyError(err); }
  };

  const handleAddInventoryItem = async (item) => {
    await insertInventoryItem(item); // let this throw — the modal shows the error inline
    await refreshData();
    notify("Item added to inventory");
  };

  const handleEditInventoryItem = async (item) => {
    await updateInventoryItem(item);
    await refreshData();
    notify("Item updated");
  };

  const handleAddBuyer = async (buyer) => {
    await insertBuyer(buyer);
    await refreshData();
    notify("Buyer added");
  };

  const handleAddSalesBatch = async (batch) => {
    await insertTeaSalesBatch({ ...batch, Created_By: userId, Created_Datetime: new Date().toISOString() });
    await refreshData();
    notify("Sales batch saved");
  };

  const handlePostAllocation = async (batch, rows) => {
    await postSalesAllocation(batch, rows, userId);
    await refreshData();
    notify(`Allocated across ${rows.filter((r) => r.Allocated_Amount > 0).length} land(s) and posted to the ledger`);
  };

  const handleAddRecurringRule = async (rule) => {
    await insertRecurringRule({ ...rule, Created_By: userId });
    await refreshData();
    notify("Recurring rule created");
  };

  const handleEditRecurringRule = async (rule) => {
    await updateRecurringRule(rule);
    await refreshData();
    notify("Recurring rule updated");
  };

  const handlePostRecurring = async (rule, amount, date) => {
    try {
      await postRecurringOccurrence(rule, amount, date, userId);
      await refreshData();
      notify("Transaction posted to the ledger");
    } catch (err) { notifyError(err); }
  };

  const handleSkipRecurring = async (rule, date) => {
    try {
      await skipRecurringOccurrence(rule, date);
      await refreshData();
      notify("Skipped for this month");
    } catch (err) { notifyError(err); }
  };

  const NavButton = ({ n }) => {
    const Icon = n.icon;
    const active = view === n.id;
    return (
      <button
        onClick={() => { setView(n.id); setMobileNavOpen(false); }}
        className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm transition-colors ${
          active ? "bg-emerald-800 text-white" : "text-emerald-200 hover:bg-emerald-900"
        }`}
      >
        <Icon size={16} />
        {n.label}
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-stone-100 flex" style={{ fontFamily: "'IBM Plex Sans', sans-serif" }}>
      <style>{`
        @media print {
          .print\\:hidden { display: none !important; }
          aside, header { display: none !important; }
          main { width: 100% !important; }
        }
        @media (max-width: 900px) {
          .desktop-sidebar { display: none !important; }
        }
        @media (min-width: 901px) {
          .mobile-sidebar-overlay { display: none !important; }
        }
      `}</style>

      {/* Desktop sidebar */}
      <aside className="desktop-sidebar w-64 shrink-0 bg-emerald-950 text-emerald-50 flex-col print:hidden hidden md:flex">
        <div className="px-5 py-6 border-b border-emerald-900">
          <div className="font-serif text-xl leading-tight">Kurunda Estate</div>
          <div className="text-xs text-emerald-400 mt-0.5 tracking-wide uppercase">Land Management Ledger</div>
        </div>
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {visibleNav.map((n) => <NavButton key={n.id} n={n} />)}
        </nav>
        <div className="px-5 py-4 border-t border-emerald-900 text-xs text-emerald-400">
          {DATA.Owners.length} owners · {DATA.Lands.length} lands
          <div className="mt-0.5">{DATA.Transactions.length} transactions · live</div>
        </div>
      </aside>

      {/* Mobile sidebar overlay */}
      {mobileNavOpen && (
        <div className="mobile-sidebar-overlay fixed inset-0 z-40 flex md:hidden">
          <div className="w-72 bg-emerald-950 text-emerald-50 flex flex-col h-full">
            <div className="px-5 py-6 border-b border-emerald-900 flex items-center justify-between">
              <div>
                <div className="font-serif text-xl leading-tight">Kurunda Estate</div>
                <div className="text-xs text-emerald-400 mt-0.5 tracking-wide uppercase">Land Management Ledger</div>
              </div>
              <button onClick={() => setMobileNavOpen(false)} className="text-emerald-300"><X size={20} /></button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {visibleNav.map((n) => <NavButton key={n.id} n={n} />)}
            </nav>
          </div>
          <div className="flex-1 bg-stone-900/40" onClick={() => setMobileNavOpen(false)} />
        </div>
      )}

      <main className="flex-1 min-w-0">
        <header className="bg-white border-b border-stone-200 px-4 sm:px-8 py-5 flex items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <button onClick={() => setMobileNavOpen(true)} className="md:hidden text-stone-500 shrink-0">
              <Menu size={22} />
            </button>
            <h1 className="font-serif text-xl sm:text-2xl text-stone-900 truncate">
              {NAV.find((n) => n.id === view)?.label}
            </h1>
          </div>
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button onClick={() => setShowSearch(true)} title="Search (Ctrl/Cmd+K)"
              className="flex items-center gap-1.5 rounded-lg border border-stone-200 px-2.5 py-2 text-stone-500 hover:bg-stone-50">
              <Search size={15} />
              <span className="hidden lg:inline text-xs text-stone-400">Ctrl+K</span>
            </button>
            {saveNotice && (
              <span className="hidden lg:flex text-xs text-emerald-700 items-center gap-1"><Check size={13} /> {saveNotice}</span>
            )}
            <div className="hidden sm:flex items-center gap-1.5 rounded-lg border border-stone-200 pl-2.5 pr-2.5 py-1.5 bg-stone-50" title="Your real role, from app_users — set by an Owner/Manager, not editable here">
              <ShieldCheck size={14} className="text-emerald-700" />
              <span className="text-xs font-medium text-stone-700">{perms.label}</span>
            </div>
            <button onClick={onSignOut} title="Sign out"
              className="hidden sm:flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-stone-500 hover:bg-stone-50">
              <LogOut size={13} />
            </button>
            <button
              onClick={() => setShowAddModal(true)}
              className="rounded-lg bg-emerald-700 px-3 sm:px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 flex items-center gap-1.5"
            >
              <Plus size={15} /> <span className="hidden sm:inline">Add Transaction</span>
            </button>
          </div>
        </header>
        <div className="sm:hidden px-4 pt-3 print:hidden flex items-center justify-between">
          <div className="flex items-center gap-1.5 rounded-lg border border-stone-200 pl-2.5 pr-2.5 py-1.5 bg-white w-fit">
            <ShieldCheck size={14} className="text-emerald-700" />
            <span className="text-xs font-medium text-stone-700">{perms.label}</span>
          </div>
          <button onClick={onSignOut} className="text-xs text-stone-500 underline">Sign out</button>
        </div>
        <div className="p-4 sm:p-8">
          {view === "dashboard" && <DashboardView derived={derived} setView={setView} />}
          {view === "lands" && <LandsView derived={derived} initialSelectedLandId={navParams.landId} />}
          {view === "transactions" && (
            <TransactionsView
              transactions={allTransactions}
              onAddClick={() => setShowAddModal(true)}
              onImportClick={() => setShowImportModal(true)}
              onEdit={(t) => setEditingTx(t)}
              onDelete={(t) => setConfirmAction({ type: "delete", tx: t })}
              onReverse={(t) => setConfirmAction({ type: "reverse", tx: t })}
              reversedIds={reversedIds}
              onViewReceipt={handleViewReceipt}
              perms={perms}
              initialSearch={navParams.search}
            />
          )}
          {view === "harvest" && <HarvestView derived={derived} onAddClick={() => setShowAddHarvestModal(true)} />}
          {view === "tea_sales" && (
            <TeaSalesView
              onAddBatch={handleAddSalesBatch}
              onAddBuyer={handleAddBuyer}
              onPostAllocation={handlePostAllocation}
            />
          )}
          {view === "inventory" && (
            <InventoryView
              maskValues={!perms.viewLedger}
              onAddMovementClick={() => setShowAddMovementModal(true)}
              onAddItemClick={() => setShowAddItemModal(true)}
              onEditItem={(it) => setEditingItem(it)}
              derived={derived}
            />
          )}
          {view === "budget" && (
            <BudgetView
              transactions={allTransactions}
              budgetItems={DATA.Budget_Planning}
              onAddBudget={handleAddBudget}
              canManage={perms.canManageBudget}
            />
          )}
          {view === "directory" && <DirectoryView />}
          {view === "recurring" && (
            <RecurringView
              onAddRule={handleAddRecurringRule}
              onEditRule={handleEditRecurringRule}
              onPost={handlePostRecurring}
              onSkip={handleSkipRecurring}
            />
          )}
          {view === "reports" && <ReportsView derived={derived} transactions={allTransactions} />}
        </div>
      </main>

      {showAddModal && (
        <AddTransactionModal onClose={() => setShowAddModal(false)} onSave={handleAddTransaction} />
      )}
      {editingTx && (
        <AddTransactionModal initial={editingTx} onClose={() => setEditingTx(null)} onSave={handleEditSave} />
      )}
      {showSearch && (
        <GlobalSearch onNavigate={handleSearchNavigate} onClose={() => setShowSearch(false)} />
      )}
      {showImportModal && (
        <CSVImportModal onClose={() => setShowImportModal(false)} onImport={handleImportTransactions} />
      )}
      {showAddHarvestModal && (
        <AddHarvestModal onClose={() => setShowAddHarvestModal(false)} onSave={handleAddHarvest} />
      )}
      {showAddMovementModal && (
        <AddMovementModal onClose={() => setShowAddMovementModal(false)} onSave={handleAddMovement} onAddItem={handleAddInventoryItem} />
      )}
      {showAddItemModal && (
        <AddInventoryItemModal onClose={() => setShowAddItemModal(false)} onSave={handleAddInventoryItem} />
      )}
      {editingItem && (
        <AddInventoryItemModal initial={editingItem} onClose={() => setEditingItem(null)} onSave={handleEditInventoryItem} />
      )}
      {confirmAction?.type === "delete" && (
        <ConfirmDialog
          title="Delete this transaction?"
          message="This permanently removes this manually-added entry. This can't be undone."
          confirmLabel="Delete"
          onConfirm={() => handleDeleteConfirmed(confirmAction.tx)}
          onCancel={() => setConfirmAction(null)}
        />
      )}
      {confirmAction?.type === "reverse" && (
        <ConfirmDialog
          title="Reverse this transaction?"
          message="This posts a new correcting entry that offsets this one, keeping both in the ledger for a clean audit trail — nothing gets deleted."
          confirmLabel="Post Reversal"
          tone="emerald"
          onConfirm={() => handleReverseConfirmed(confirmAction.tx)}
          onCancel={() => setConfirmAction(null)}
        />
      )}
    </div>
  );
}
