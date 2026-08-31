import { supabase } from "./supabaseClient";

// PostgREST column aliasing (alias:column) lets us reconstruct the exact
// PascalCase field names the UI components already expect, so none of the
// view/component code needs to change — only this loading layer is new.
const SELECTS = {
  item_units: "Unit_ID:unit_id,Unit_Name:unit_name,Active:active",
  crop_metrics: "Crop_Type_ID:crop_type_id,Crop_Type:crop_type,Default_Unit_ID:default_unit_id",
  expense_categories: "Expense_Category_ID:expense_category_id,Category_Name:category_name,Expense_Class:expense_class,Active:active",
  expense_sub_categories: "Expense_Sub_Category_ID:expense_sub_category_id,Expense_Category_ID:expense_category_id,Sub_Category_Name:sub_category_name,Active:active",
  income_categories: "Income_Category_ID:income_category_id,Income_Name:income_name,Metric_Source:metric_source,Active:active",
  labor_task_types: "Labor_Task_ID:labor_task_id,Labor_Task_Name:labor_task_name,Active:active",
  material_types: "Material_Type_ID:material_type_id,Material_Name:material_name,Default_Unit_ID:default_unit_id,Category:category,Active:active",
  owners: "Owner_ID:owner_id,Owner_Name:owner_name,Phone:phone,Email:email,Active:active",
  lands: "Land_ID:land_id,Land_Name:land_name,Land_Category:land_category,Total_Perch:total_perch,Active:active",
  land_owners: "LandOwner_ID:landowner_id,Land_ID:land_id,Owner_ID:owner_id,Share_Percentage:share_percentage,Start_Date:start_date,End_Date:end_date,Active:active",
  sub_properties: "Sub_Property_ID:sub_property_id,Sub_Property_Name:sub_property_name,Land_ID:land_id,Sub_Property_Type:sub_property_type,Crop_Type_ID:crop_type_id,Plantation_Age:plantation_age,Active:active",
  laborers: "Laborer_ID:laborer_id,Labor_Name:labor_name,Labor_Type:labor_type,Labor_Task_ID:labor_task_id,Labor_Rate:labor_rate,Phone:phone,Active:active",
  suppliers: "Supplier_ID:supplier_id,Supplier_Name:supplier_name,Phone:phone,Active:active",
  buyers: "Buyer_ID:buyer_id,Buyer_Name:buyer_name,Payment_Term:payment_term,Phone:phone,Active:active",
  crop_harvest_log: "Harvest_ID:harvest_id,Date:harvest_date,Land_ID:land_id,Sub_Property_ID:sub_property_id,Laborer_ID:laborer_id,Quantity:quantity,Buyer_ID:buyer_id,Plucker_Count:plucker_count,Notes:notes,Created_By:created_by,Created_DateTime:created_datetime",
  harvest_plucker_details: "Plucker_Detail_ID:plucker_detail_id,Harvest_ID:harvest_id,Laborer_ID:laborer_id,Allocated_Qty:allocated_qty,Allocation_Method:allocation_method,Notes:notes,Created_By:created_by,Created_DateTime:created_datetime",
  transactions: "Transaction_ID:transaction_id,Date:tx_date,Tx_Flow:tx_flow,Land_ID:land_id,Sub_Property_ID:sub_property_id,Income_Category_ID:income_category_id,Expense_Category_ID:expense_category_id,Expense_Sub_Category_ID:expense_sub_category_id,Labor_Task_ID:labor_task_id,Laborer_ID:laborer_id,Item_ID:item_id,Material_Type_ID:material_type_id,Quantity:quantity,Unit_ID:unit_id,Unit_Price:unit_price,Total_Amount:total_amount,Document_No:document_no,Notes:notes,Created_By:created_by,Created_DateTime:created_datetime,Reversal_Of:reversal_of_transaction_id,Receipt_Path:receipt_path",
  inventory_items: "Item_ID:item_id,Item_Name:item_name,Material_Type_ID:material_type_id,Item_Category:item_category,Expense_Category_ID:expense_category_id,Expense_Sub_Category_ID:expense_sub_category_id,Land_ID:land_id,Sub_Property_ID:sub_property_id,Is_Inventory_Controlled:is_inventory_controlled,Unit_Value:unit_value,Unit_ID:unit_id,Purchase_Date:purchase_date,Quantity_Initial:quantity_initial,Brand_Company:brand_company,Supplier_ID:supplier_id,Serial_No:serial_no,Reorder_Level:reorder_level,Notes:notes,Active:active",
  inventory_movements: "Movement_ID:movement_id,Date:movement_date,Item_ID:item_id,Movement_Type:movement_type,From_Land_ID:from_land_id,From_Sub_Property_ID:from_sub_property_id,To_Land_ID:to_land_id,To_Sub_Property_ID:to_sub_property_id,Quantity:quantity,Notes:notes,Created_By:created_by,Created_DateTime:created_datetime",
  budget_planning: "Budget_ID:budget_id,Land_ID:land_id,Month:budget_month,Budget_Type:budget_type,Income_Category_ID:income_category_id,Expense_Sub_Category_ID:expense_sub_category_id,Planned_Amount:planned_amount",
  tea_sales_batch: "Batch_ID:batch_id,From_Date:from_date,To_Date:to_date,Buyer_ID:buyer_id,Gross_Harvest_Qty:gross_harvest_qty,Payable_Qty:payable_qty,Transport_Deduction:transport_deduction,Quality_Deduction:quality_deduction,Net_Income:net_income,Factory_Rate:factory_rate,Effective_Rate:effective_rate,Notes:notes,Created_By:created_by,Created_DateTime:created_datetime",
  sales_allocation: "Allocation_ID:allocation_id,Batch_ID:batch_id,Land_ID:land_id,Allocated_Qty:allocated_qty,Allocated_Amount:allocated_amount",
  recurring_transactions: "Recurring_ID:recurring_id,Land_ID:land_id,Sub_Property_ID:sub_property_id,Tx_Flow:tx_flow,Income_Category_ID:income_category_id,Expense_Category_ID:expense_category_id,Expense_Sub_Category_ID:expense_sub_category_id,Amount:amount,Notes:notes,Day_Of_Month:day_of_month,Start_Date:start_date,End_Date:end_date,Last_Generated_Month:last_generated_month,Active:active,Created_By:created_by,Created_DateTime:created_datetime",
};

async function fetchTable(table) {
  const { data, error } = await supabase.from(table).select(SELECTS[table]);
  if (error) {
    // Attach the table name so callers can report exactly what failed,
    // instead of silently returning an empty array (that's what caused
    // the "everything loads but shows zero data" bug).
    throw new Error(`${table}: ${error.message}`);
  }
  return data || [];
}

// budget_planning has two possible category columns (Income vs Expense side);
// the UI works with a single Category_ID, so we flatten it here.
function flattenBudget(rows) {
  return rows.map((r) => ({
    ...r,
    Category_ID: r.Budget_Type === "Income" ? r.Income_Category_ID : r.Expense_Sub_Category_ID,
  }));
}

export async function loadAllData() {
  const tables = Object.keys(SELECTS);
  const results = await Promise.allSettled(tables.map(fetchTable));

  const failed = results
    .map((r, i) => ({ table: tables[i], result: r }))
    .filter((x) => x.result.status === "rejected");

  if (failed.length > 0) {
    const summary = failed.map((f) => f.result.reason.message).join("; ");
    throw new Error(`Failed to load: ${summary}`);
  }

  const data = Object.fromEntries(tables.map((t, i) => [t, results[i].value]));

  return {
    Item_Units: data.item_units,
    Crop_Metrics: data.crop_metrics,
    Expense_Categories: data.expense_categories,
    Expense_Sub_Categories: data.expense_sub_categories,
    Income_Categories: data.income_categories,
    Labor_Task_Types: data.labor_task_types,
    Material_Types: data.material_types,
    Owners: data.owners,
    Lands: data.lands,
    Land_Owners: data.land_owners,
    Sub_Properties: data.sub_properties,
    Laborers: data.laborers,
    Suppliers: data.suppliers,
    Buyers: data.buyers,
    Crop_Harvest_Log: data.crop_harvest_log,
    Harvest_Plucker_Details: data.harvest_plucker_details,
    Transactions: data.transactions,
    Inventory_Items: data.inventory_items,
    Inventory_Movements: data.inventory_movements,
    Budget_Planning: flattenBudget(data.budget_planning),
    Tea_Sales_Batch: data.tea_sales_batch,
    Sales_Allocation: data.sales_allocation,
    Recurring_Transactions: data.recurring_transactions,
  };
}

// ---------------------------------------------------------------------
// Write operations — these replace the old window.storage-based
// "shared" persistence entirely. A write here is a real database write,
// visible to every connected device.
// ---------------------------------------------------------------------

export async function insertTransaction(tx) {
  const { error } = await supabase.from("transactions").insert({
    transaction_id: tx.Transaction_ID,
    tx_date: tx.Date,
    tx_flow: tx.Tx_Flow,
    land_id: tx.Land_ID,
    sub_property_id: tx.Sub_Property_ID,
    income_category_id: tx.Income_Category_ID,
    expense_category_id: tx.Expense_Category_ID,
    expense_sub_category_id: tx.Expense_Sub_Category_ID,
    total_amount: tx.Total_Amount,
    notes: tx.Notes,
    created_by: tx.Created_By,
    created_datetime: tx.Created_Datetime,
    reversal_of_transaction_id: tx.Reversal_Of || null,
    receipt_path: tx.Receipt_Path || null,
  });
  if (error) throw error;
}

export async function updateTransaction(tx) {
  const { error } = await supabase.from("transactions").update({
    tx_date: tx.Date,
    tx_flow: tx.Tx_Flow,
    land_id: tx.Land_ID,
    sub_property_id: tx.Sub_Property_ID,
    income_category_id: tx.Income_Category_ID,
    expense_category_id: tx.Expense_Category_ID,
    expense_sub_category_id: tx.Expense_Sub_Category_ID,
    total_amount: tx.Total_Amount,
    notes: tx.Notes,
    receipt_path: tx.Receipt_Path || null,
  }).eq("transaction_id", tx.Transaction_ID);
  if (error) throw error;
}

export async function deleteTransaction(transactionId) {
  const { error } = await supabase.from("transactions").delete().eq("transaction_id", transactionId);
  if (error) throw error;
}

// ---------------------------------------------------------------------
// Receipt attachments — stored in the private "receipts" Supabase
// Storage bucket, path-keyed by transaction ID so each transaction's
// file(s) live in their own folder.
// ---------------------------------------------------------------------
export async function uploadReceipt(file, transactionId) {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${transactionId}/${Date.now()}_${safeName}`;
  const { error } = await supabase.storage.from("receipts").upload(path, file, { upsert: false });
  if (error) throw error;
  return path;
}

// Bucket is private, so viewing a file requires a short-lived signed URL
// rather than a plain public link.
export async function getReceiptSignedUrl(path) {
  const { data, error } = await supabase.storage.from("receipts").createSignedUrl(path, 60 * 10); // 10 min
  if (error) throw error;
  return data.signedUrl;
}

export async function insertBudgetLine(b) {
  const payload = {
    budget_id: b.Budget_ID,
    land_id: b.Land_ID,
    budget_month: b.Month + "-01",
    budget_type: b.Budget_Type,
    income_category_id: b.Budget_Type === "Income" ? b.Category_ID : null,
    expense_sub_category_id: b.Budget_Type === "Expense" ? b.Category_ID : null,
    planned_amount: b.Planned_Amount,
  };
  const { error } = await supabase.from("budget_planning").insert(payload);
  if (error) throw error;
}

export async function insertHarvest(h) {
  const { error } = await supabase.from("crop_harvest_log").insert({
    harvest_id: h.Harvest_ID,
    harvest_date: h.Date,
    land_id: h.Land_ID,
    sub_property_id: h.Sub_Property_ID,
    laborer_id: h.Laborer_ID,
    quantity: h.Quantity,
    buyer_id: h.Buyer_ID,
    plucker_count: h.Plucker_Count,
    notes: h.Notes,
    created_by: h.Created_By,
    created_datetime: h.Created_Datetime,
  });
  if (error) throw error;
}

// Splits one harvest entry's quantity across multiple pluckers. Called
// right after insertHarvest succeeds, using the same Harvest_ID.
export async function insertHarvestPluckerDetails(harvestId, pluckers, createdBy) {
  const rows = pluckers.map((p) => ({
    plucker_detail_id: "PLK-" + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 1000),
    harvest_id: harvestId,
    laborer_id: p.Laborer_ID,
    allocated_qty: p.Allocated_Qty,
    allocation_method: "Manual",
    created_by: createdBy,
    created_datetime: new Date().toISOString(),
  }));
  const { error } = await supabase.from("harvest_plucker_details").insert(rows);
  if (error) throw error;
}

export async function insertInventoryMovement(m) {
  const { error } = await supabase.from("inventory_movements").insert({
    movement_id: m.Movement_ID,
    movement_date: m.Date,
    item_id: m.Item_ID,
    movement_type: m.Movement_Type,
    from_land_id: m.From_Land_ID,
    from_sub_property_id: m.From_Sub_Property_ID,
    to_land_id: m.To_Land_ID,
    to_sub_property_id: m.To_Sub_Property_ID,
    quantity: m.Quantity,
    notes: m.Notes,
    created_by: m.Created_By,
    created_datetime: m.Created_Datetime,
  });
  if (error) throw error;
}

export async function insertInventoryItem(item) {
  const { error } = await supabase.from("inventory_items").insert({
    item_id: item.Item_ID,
    item_name: item.Item_Name,
    material_type_id: item.Material_Type_ID || null,
    item_category: item.Item_Category || null,
    land_id: item.Land_ID || null,
    supplier_id: item.Supplier_ID || null,
    unit_id: item.Unit_ID || null,
    unit_value: item.Unit_Value || null,
    purchase_date: item.Purchase_Date || null,
    active: true,
  });
  if (error) throw error;
}

export async function updateInventoryItem(item) {
  const { error } = await supabase.from("inventory_items").update({
    item_name: item.Item_Name,
    material_type_id: item.Material_Type_ID || null,
    item_category: item.Item_Category || null,
    land_id: item.Land_ID || null,
    supplier_id: item.Supplier_ID || null,
    unit_id: item.Unit_ID || null,
    unit_value: item.Unit_Value || null,
    purchase_date: item.Purchase_Date || null,
  }).eq("item_id", item.Item_ID);
  if (error) throw error;
}

export async function insertBuyer(buyer) {
  const { error } = await supabase.from("buyers").insert({
    buyer_id: buyer.Buyer_ID,
    buyer_name: buyer.Buyer_Name,
    payment_term: buyer.Payment_Term || null,
    phone: buyer.Phone || null,
    active: true,
  });
  if (error) throw error;
}

export async function insertTeaSalesBatch(batch) {
  const { error } = await supabase.from("tea_sales_batch").insert({
    batch_id: batch.Batch_ID,
    from_date: batch.From_Date,
    to_date: batch.To_Date,
    buyer_id: batch.Buyer_ID || null,
    gross_harvest_qty: batch.Gross_Harvest_Qty,
    payable_qty: batch.Payable_Qty,
    transport_deduction: batch.Transport_Deduction || 0,
    quality_deduction: batch.Quality_Deduction || 0,
    net_income: batch.Net_Income,
    factory_rate: batch.Factory_Rate,
    effective_rate: batch.Effective_Rate,
    notes: batch.Notes || null,
    created_by: batch.Created_By,
    created_datetime: batch.Created_Datetime,
  });
  if (error) throw error;
}

// Posts a batch's allocation across lands: writes the sales_allocation
// rows (the permanent record of how the split was calculated) AND an
// Income transaction per land (so the money actually shows up in the
// ledger/reports/P&L — this is the step that closes the loop between
// harvest and income).
export async function postSalesAllocation(batch, allocations, createdBy) {
  const allocRows = allocations
    .filter((a) => a.Allocated_Amount > 0)
    .map((a) => ({
      allocation_id: "ALLOC-" + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 1000),
      batch_id: batch.Batch_ID,
      land_id: a.Land_ID,
      allocated_qty: a.Allocated_Qty,
      allocated_amount: a.Allocated_Amount,
    }));
  if (allocRows.length === 0) throw new Error("Nothing to allocate — every land's share is zero.");

  const { error: allocError } = await supabase.from("sales_allocation").insert(allocRows);
  if (allocError) throw allocError;

  const txRows = allocRows.map((a) => ({
    transaction_id: "TXN-C" + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 1000),
    tx_date: batch.To_Date,
    tx_flow: "Income",
    land_id: a.land_id,
    income_category_id: "INCI0001", // Raw - Sales
    total_amount: a.allocated_amount,
    notes: `Tea sales batch ${batch.Batch_ID} (${batch.From_Date} to ${batch.To_Date})`,
    created_by: createdBy,
    created_datetime: new Date().toISOString(),
  }));
  const { error: txError } = await supabase.from("transactions").insert(txRows);
  if (txError) throw txError; // note: allocation rows are already saved at this point — see caller
}

export async function insertRecurringRule(rule) {
  const { error } = await supabase.from("recurring_transactions").insert({
    recurring_id: rule.Recurring_ID,
    land_id: rule.Land_ID,
    sub_property_id: rule.Sub_Property_ID || null,
    tx_flow: rule.Tx_Flow,
    income_category_id: rule.Income_Category_ID,
    expense_category_id: rule.Expense_Category_ID,
    expense_sub_category_id: rule.Expense_Sub_Category_ID,
    amount: rule.Amount,
    notes: rule.Notes || null,
    day_of_month: rule.Day_Of_Month,
    start_date: rule.Start_Date,
    end_date: rule.End_Date || null,
    active: true,
    created_by: rule.Created_By,
  });
  if (error) throw error;
}

export async function updateRecurringRule(rule) {
  const { error } = await supabase.from("recurring_transactions").update({
    land_id: rule.Land_ID,
    sub_property_id: rule.Sub_Property_ID || null,
    tx_flow: rule.Tx_Flow,
    income_category_id: rule.Income_Category_ID,
    expense_category_id: rule.Expense_Category_ID,
    expense_sub_category_id: rule.Expense_Sub_Category_ID,
    amount: rule.Amount,
    notes: rule.Notes || null,
    day_of_month: rule.Day_Of_Month,
    start_date: rule.Start_Date,
    end_date: rule.End_Date || null,
    active: rule.Active,
  }).eq("recurring_id", rule.Recurring_ID);
  if (error) throw error;
}

// Posts one recurring rule's transaction for the current month, and
// advances the rule so it won't be suggested again until next month.
export async function postRecurringOccurrence(rule, amount, date, createdBy) {
  const tx = {
    transaction_id: "TXN-C" + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 1000),
    tx_date: date,
    tx_flow: rule.Tx_Flow,
    land_id: rule.Land_ID,
    sub_property_id: rule.Sub_Property_ID,
    income_category_id: rule.Income_Category_ID,
    expense_category_id: rule.Expense_Category_ID,
    expense_sub_category_id: rule.Expense_Sub_Category_ID,
    total_amount: amount,
    notes: rule.Notes ? `${rule.Notes} (recurring)` : "Recurring transaction",
    created_by: createdBy,
    created_datetime: new Date().toISOString(),
  };
  const { error: txError } = await supabase.from("transactions").insert(tx);
  if (txError) throw txError;

  const monthStart = date.slice(0, 7) + "-01";
  const { error: ruleError } = await supabase.from("recurring_transactions")
    .update({ last_generated_month: monthStart })
    .eq("recurring_id", rule.Recurring_ID);
  if (ruleError) throw ruleError; // transaction already posted at this point — see caller
}

// Skips this month for a rule without posting anything (e.g. rent paused
// one month) — still advances it so it won't keep nagging.
export async function skipRecurringOccurrence(rule, date) {
  const monthStart = date.slice(0, 7) + "-01";
  const { error } = await supabase.from("recurring_transactions")
    .update({ last_generated_month: monthStart })
    .eq("recurring_id", rule.Recurring_ID);
  if (error) throw error;
}

// Subscribe to live changes on a table. Calls `onChange` with no args
// whenever a row is inserted/updated/deleted anywhere — the caller decides
// whether to refetch everything or patch state. This is what makes the
// app genuinely real-time across devices.
export function subscribeToTable(table, onChange) {
  const channel = supabase
    .channel(`${table}-changes`)
    .on("postgres_changes", { event: "*", schema: "public", table }, onChange)
    .subscribe();
  return () => supabase.removeChannel(channel);
}
