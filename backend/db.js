// In-memory data store for LedgerSense.
// Simulates a relational schema (users, vendors, transactions, anomaly flags)
// without requiring an external database for local development.

let nextTxnId = 1;
let nextFlagId = 1;

const users = [
  {
    id: 1,
    name: "Dana Whitfield",
    email: "dana@northgatebooks.com",
    // password: "password123" (hashed at server startup)
    passwordHash: null,
    business: "Northgate Books LLC",
    sensitivity: "medium" // low | medium | high
  }
];

const vendors = [
  { id: 1, name: "Riverbend Office Supply" },
  { id: 2, name: "ClearPath Logistics" },
  { id: 3, name: "Summit Cloud Hosting" },
  { id: 4, name: "Union Street Catering" },
  { id: 5, name: "BrightWave Marketing" }
];

const transactions = [
  { id: nextTxnId++, userId: 1, vendorId: 1, vendorName: "Riverbend Office Supply", amount: 214.50, category: "Office Supplies", date: "2026-06-28", description: "Printer paper and toner" },
  { id: nextTxnId++, userId: 1, vendorId: 2, vendorName: "ClearPath Logistics", amount: 1450.00, category: "Shipping", date: "2026-06-29", description: "Monthly freight contract" },
  { id: nextTxnId++, userId: 1, vendorId: 3, vendorName: "Summit Cloud Hosting", amount: 89.00, category: "Software", date: "2026-06-29", description: "Monthly hosting plan" },
  { id: nextTxnId++, userId: 1, vendorId: 2, vendorName: "ClearPath Logistics", amount: 1450.00, category: "Shipping", date: "2026-06-29", description: "Monthly freight contract" }, // duplicate!
  { id: nextTxnId++, userId: 1, vendorId: 4, vendorName: "Union Street Catering", amount: 3200.00, category: "Meals & Entertainment", date: "2026-06-30", description: "Client appreciation event" }, // spike
  { id: nextTxnId++, userId: 1, vendorId: 5, vendorName: "BrightWave Marketing", amount: 600.00, category: "Marketing", date: "2026-07-01", description: "Social media ad spend" },
  { id: nextTxnId++, userId: 1, vendorId: 1, vendorName: "Riverbend Office Supply", amount: 178.20, category: "Office Supplies", date: "2026-07-01", description: "Desk chairs" },
  { id: nextTxnId++, userId: 1, vendorId: 6, vendorName: "New Vendor - Falcon Trading Co", amount: 4800.00, category: "Uncategorized", date: "2026-07-02", description: "One-time consulting payment" } // new vendor, large payment
];

const anomalyFlags = []; // populated by scoring service, { id, transactionId, status: 'open'|'confirmed'|'dismissed', ... }

export const dataStore = {
  users,
  vendors,
  transactions,
  anomalyFlags,
  nextFlagId: () => nextFlagId++,
  nextTxnId: () => nextTxnId++
};
