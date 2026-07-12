import { useState, useEffect, useCallback } from "react";

const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:4000/api";

function useAuth() {
  const [token, setToken] = useState(() => {
    try {
      return sessionStorage.getItem("ledgersense_token");
    } catch {
      return null;
    }
  });
  const [user, setUser] = useState(null);

  const login = async (email, password) => {
    let res;
    try {
      res = await fetch(`${API_BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
      });
    } catch {
      // fetch throws on network failure (e.g. backend not running), separately
      // from a non-2xx response, which is handled below via res.ok.
      throw new Error("Couldn't reach the LedgerSense API. Check that the backend is running.");
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Login failed");
    setToken(data.token);
    setUser(data.user);
    try {
      sessionStorage.setItem("ledgersense_token", data.token);
    } catch {}
    return data;
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    try {
      sessionStorage.removeItem("ledgersense_token");
    } catch {}
  };

  useEffect(() => {
    if (token && !user) {
      fetch(`${API_BASE}/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then(setUser)
        .catch(() => logout());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  return { token, user, login, logout };
}

function LoginScreen({ onLogin }) {
  const [email, setEmail] = useState("dana@northgatebooks.com");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await onLogin(email, password);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="brand">
          <span className="brand-mark"></span>
          <span className="brand-name">LedgerSense</span>
        </div>
        <p className="tagline">Expense anomaly detection for small business finance teams</p>
        {error && (
          <div className="error-banner" role="alert" aria-live="assertive">
            {error}
          </div>
        )}
        <form onSubmit={submit} noValidate>
          <label htmlFor="email">Email</label>
          <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" />
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            placeholder="password123"
            autoComplete="current-password"
          />
          <button className="primary" type="submit" disabled={loading} aria-busy={loading}>
            {loading ? "Signing in..." : "Sign in"}
          </button>
        </form>
        <p className="hint">Demo account: dana@northgatebooks.com / password123</p>
      </div>
    </div>
  );
}

function StatCard({ label, value, highlight }) {
  return (
    <div className="stat-card">
      <div className="stat-label">{label}</div>
      <div className={`stat-value ${highlight ? "high" : ""}`}>{value}</div>
    </div>
  );
}

function FlagRow({ flag, onUpdateStatus }) {
  const t = flag.transaction;
  if (!t) return null;
  return (
    <div className="flag-row">
      <span className={`flag-badge ${flag.riskLevel}`}>{flag.riskLevel} risk</span>
      <div className="flag-content">
        <div className="flag-vendor">{t.vendorName}</div>
        <div className="flag-amount">
          ${t.amount.toFixed(2)} &middot; {t.category} &middot; {t.date}
        </div>
        <div className="flag-explanation">{flag.explanation}</div>
        {flag.status === "open" ? (
          <div className="flag-actions">
            <button
              className="confirmed"
              onClick={() => onUpdateStatus(flag.id, "confirmed")}
              aria-label={`Confirm anomaly for ${t.vendorName}, $${t.amount.toFixed(2)}`}
            >
              Confirm issue
            </button>
            <button
              className="dismissed"
              onClick={() => onUpdateStatus(flag.id, "dismissed")}
              aria-label={`Dismiss anomaly for ${t.vendorName}, $${t.amount.toFixed(2)}`}
            >
              Dismiss
            </button>
          </div>
        ) : (
          <div style={{ marginTop: "8px" }}>
            <span className="status-pill" role="status">{flag.status}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function AddTransactionForm({ token, onAdded }) {
  const [form, setForm] = useState({ vendorName: "", amount: "", category: "", date: "", description: "" });
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  const validate = () => {
    const errs = {};
    if (!form.vendorName.trim()) errs.vendorName = "Vendor name is required";
    if (!form.amount || isNaN(form.amount) || Number(form.amount) <= 0) {
      errs.amount = "Enter a positive amount";
    } else if (Number(form.amount) > 10_000_000) {
      errs.amount = "Amount must not exceed $10,000,000";
    }
    if (!form.category.trim()) errs.category = "Category is required";
    if (!form.date) errs.date = "Date is required";
    return errs;
  };

  const submit = async (e) => {
    e.preventDefault();
    const errs = validate();
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setSubmitting(true);
    try {
      let res;
      try {
        res = await fetch(`${API_BASE}/transactions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ ...form, amount: Number(form.amount) })
        });
      } catch {
        throw new Error("Couldn't reach the LedgerSense API. Check your connection and try again.");
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      onAdded(data);
      setForm({ vendorName: "", amount: "", category: "", date: "", description: "" });
      setErrors({});
    } catch (err) {
      setErrors({ submit: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="add-txn-form" onSubmit={submit} noValidate aria-label="Add a transaction">
      <div>
        <label htmlFor="txn-vendor">Vendor</label>
        <input
          id="txn-vendor"
          value={form.vendorName}
          onChange={(e) => setForm({ ...form, vendorName: e.target.value })}
          aria-invalid={!!errors.vendorName}
          aria-describedby={errors.vendorName ? "txn-vendor-error" : undefined}
        />
        {errors.vendorName && (
          <div className="field-error" id="txn-vendor-error" role="alert">
            {errors.vendorName}
          </div>
        )}
      </div>
      <div>
        <label htmlFor="txn-amount">Amount ($)</label>
        <input
          id="txn-amount"
          type="number"
          step="0.01"
          min="0.01"
          value={form.amount}
          onChange={(e) => setForm({ ...form, amount: e.target.value })}
          aria-invalid={!!errors.amount}
          aria-describedby={errors.amount ? "txn-amount-error" : undefined}
        />
        {errors.amount && (
          <div className="field-error" id="txn-amount-error" role="alert">
            {errors.amount}
          </div>
        )}
      </div>
      <div>
        <label htmlFor="txn-category">Category</label>
        <input
          id="txn-category"
          value={form.category}
          onChange={(e) => setForm({ ...form, category: e.target.value })}
          placeholder="e.g. Software"
          aria-invalid={!!errors.category}
          aria-describedby={errors.category ? "txn-category-error" : undefined}
        />
        {errors.category && (
          <div className="field-error" id="txn-category-error" role="alert">
            {errors.category}
          </div>
        )}
      </div>
      <div>
        <label htmlFor="txn-date">Date</label>
        <input
          id="txn-date"
          type="date"
          value={form.date}
          onChange={(e) => setForm({ ...form, date: e.target.value })}
          aria-invalid={!!errors.date}
          aria-describedby={errors.date ? "txn-date-error" : undefined}
        />
        {errors.date && (
          <div className="field-error" id="txn-date-error" role="alert">
            {errors.date}
          </div>
        )}
      </div>
      <div className="full">
        <label htmlFor="txn-description">Description (optional)</label>
        <input
          id="txn-description"
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
        />
      </div>
      <div className="full">
        {errors.submit && (
          <div className="field-error" role="alert" style={{ marginBottom: "8px" }}>
            {errors.submit}
          </div>
        )}
        <button className="scan-btn" type="submit" disabled={submitting}>
          {submitting ? "Adding..." : "Add transaction"}
        </button>
      </div>
    </form>
  );
}

function Dashboard({ token, user, onLogout }) {
  const [transactions, setTransactions] = useState([]);
  const [flags, setFlags] = useState([]);
  const [aiMode, setAiMode] = useState("mock");
  const [scanning, setScanning] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [sensitivity, setSensitivity] = useState(user?.sensitivity || "medium");

  const authHeaders = { Authorization: `Bearer ${token}` };

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const [txnsRes, flagsRes, healthRes] = await Promise.all([
        fetch(`${API_BASE}/transactions`, { headers: authHeaders }),
        fetch(`${API_BASE}/anomalies`, { headers: authHeaders }),
        fetch(`${API_BASE}/health`)
      ]);
      if (!txnsRes.ok || !flagsRes.ok) throw new Error("Failed to load data");
      setTransactions(await txnsRes.json());
      setFlags(await flagsRes.json());
      const health = await healthRes.json();
      setAiMode(health.aiIntegrationMode);
    } catch (err) {
      setErrorMsg("Couldn't reach the LedgerSense API. Is the backend running on port 4000?");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const runScan = async () => {
    setScanning(true);
    setErrorMsg("");
    try {
      const res = await fetch(`${API_BASE}/anomalies/scan`, { method: "POST", headers: authHeaders });
      if (!res.ok) throw new Error("Scan failed");
      await loadData();
    } catch (err) {
      setErrorMsg("Anomaly scan failed. Please try again.");
    } finally {
      setScanning(false);
    }
  };

  const updateFlagStatus = async (id, status) => {
    try {
      const res = await fetch(`${API_BASE}/anomalies/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({ status })
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Couldn't update that flag. Please try again.");
      }
      const updated = await res.json();
      setFlags((prev) => prev.map((f) => (f.id === updated.id ? { ...f, status: updated.status } : f)));
    } catch (err) {
      setErrorMsg(err.message || "Couldn't update that flag. Please try again.");
    }
  };

  const updateSensitivity = async (value) => {
    const previous = sensitivity;
    setSensitivity(value); // optimistic update
    try {
      const res = await fetch(`${API_BASE}/settings/sensitivity`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({ sensitivity: value })
      });
      if (!res.ok) throw new Error("Couldn't save sensitivity setting.");
    } catch (err) {
      setSensitivity(previous); // roll back the optimistic update on failure
      setErrorMsg(err.message || "Couldn't save sensitivity setting.");
    }
  };

  const openFlags = flags.filter((f) => f.status === "open");
  const totalSpend = transactions.reduce((sum, t) => sum + t.amount, 0);

  return (
    <div className="app-shell">
      <div className="sidebar">
        <div className="brand">
          <span className="brand-mark" style={{ background: "white" }}></span>
          <span className="brand-name">LedgerSense</span>
        </div>
        <div className="nav-labels">
          <div className="nav-item active">Dashboard</div>
        </div>
        <div className="sidebar-footer">
          <div className="business-name">{user?.business}</div>
          <div>{user?.name}</div>
          <div style={{ marginTop: "12px" }}>
            <span className="badge-mode">AI mode: {aiMode}</span>
          </div>
          <div style={{ marginTop: "14px" }}>
            <button
              onClick={onLogout}
              style={{
                background: "none",
                border: "none",
                color: "inherit",
                textDecoration: "underline",
                cursor: "pointer",
                font: "inherit",
                padding: 0
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </div>

      <div className="main">
        <div className="page-header">
          <div>
            <h1>Expense overview</h1>
            <p className="subtitle">
              {transactions.length} transactions on record for {user?.business}
            </p>
          </div>
          <button className="scan-btn" onClick={runScan} disabled={scanning}>
            {scanning ? "Scanning..." : "Run anomaly scan"}
          </button>
        </div>

        {errorMsg && (
          <div className="error-banner" role="alert" aria-live="assertive">
            {errorMsg}
          </div>
        )}

        <div className="stat-row">
          <StatCard label="Total tracked spend" value={`$${totalSpend.toFixed(2)}`} />
          <StatCard label="Open anomaly flags" value={openFlags.length} highlight={openFlags.length > 0} />
          <StatCard label="Transactions reviewed" value={transactions.length} />
        </div>

        <div className="panel">
          <div className="panel-header">
            <span>Anomaly flags</span>
            <span className="count">{openFlags.length} open</span>
          </div>
          <div className="sensitivity-row">
            <label htmlFor="sensitivity-select" style={{ margin: 0 }}>Sensitivity</label>
            <select id="sensitivity-select" value={sensitivity} onChange={(e) => updateSensitivity(e.target.value)}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </div>
          {loading ? (
            <div className="empty-state">Loading...</div>
          ) : flags.length === 0 ? (
            <div className="empty-state">No anomalies flagged yet. Run a scan to check your transactions.</div>
          ) : (
            flags
              .slice()
              .sort((a, b) => (a.status === "open" ? -1 : 1))
              .map((f) => <FlagRow key={f.id} flag={f} onUpdateStatus={updateFlagStatus} />)
          )}
        </div>

        <div className="panel">
          <div className="panel-header">Add a transaction</div>
          <AddTransactionForm token={token} onAdded={(t) => setTransactions((prev) => [...prev, t])} />
        </div>

        <div className="panel">
          <div className="panel-header">
            <span>Transaction history</span>
            <span className="count">{transactions.length} total</span>
          </div>
          {loading ? (
            <div className="empty-state">Loading...</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Vendor</th>
                  <th>Category</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {transactions
                  .slice()
                  .reverse()
                  .map((t) => (
                    <tr key={t.id}>
                      <td>{t.date}</td>
                      <td>{t.vendorName}</td>
                      <td>{t.category}</td>
                      <td className="amount-cell">${t.amount.toFixed(2)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const { token, user, login, logout } = useAuth();
  if (!token || !user) {
    return <LoginScreen onLogin={login} />;
  }
  return <Dashboard token={token} user={user} onLogout={logout} />;
}
