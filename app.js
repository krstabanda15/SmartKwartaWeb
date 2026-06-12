const state = {
  transactions: [],
  savingsGoals: [
    { id: 1, name: "Emergency Fund", target: 50000, saved: 10000 }
  ],
  budgets: [
    { id: 1, name: "Essentials", category: "All", limit: 20000 }
  ],
  logs: [
    { time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), message: 'Welcome to Smart Kwarta' }
  ],
  settings: {
    name: "User",
    email: "user@email.com",
    currency: "PHP",
    budgetStartDay: 1
  }
};

const CATEGORIES = {
  income:  ["Salary", "Freelance", "Business", "Investment", "Gift", "Other"],
  expense: ["Food", "Transport", "Bills", "Shopping", "Entertainment", "Health", "Education", "Other"],
  savings: ["Emergency Fund", "Travel", "Investment", "Retirement", "Education", "Other"]
};

const TUTORIAL_STEPS = [
  {
    title: "Record your first transaction",
    description: "Click the + Add Transaction button to record income, expenses, or savings deposits.",
    selector: "#addTransactionBtn"
  },
  {
    title: "Create budgets",
    description: "Open the Budgets tab to create budgets and track spending by category.",
    selector: "button[data-section='budgets']"
  },
  {
    title: "Manage savings goals",
    description: "Visit the Savings Goals section to add and deposit directly into your financial goals.",
    selector: "button[data-section='savings']"
  },
  {
    title: "Export your reports",
    description: "Go to Reports to download your transaction history as CSV, XLS, or PDF.",
    selector: "button[data-section='reports']"
  },
  {
    title: "Return to the guide",
    description: "Come back here anytime for quick tips, FAQs, and the interactive walkthrough.",
    selector: "button[data-section='guide']"
  }
];

let tutorialState = { currentStep: 0 };
let _tutorialBackdropPrev = null;

document.addEventListener("DOMContentLoaded", async () => {

  let session = sessionStorage.getItem("sk_user");
  // If Supabase client exists, prefer its auth session
  if (window.supabaseClient && window.supabaseClient.auth) {
    try {
      // v2: getUser()
      const ures = await window.supabaseClient.auth.getUser?.();
      const user = ures?.data?.user || null;
      if (user) {
        sessionStorage.setItem('sk_user', JSON.stringify({ name: user.user_metadata?.full_name || user.email, email: user.email, id: user.id }));
        session = sessionStorage.getItem("sk_user");
      }
    } catch (e) { /* ignore */ }
  }

  if (!session) {
    window.location.href = "auth.html";
    return;
  }

  // If Supabase client is available (configured in supabase-config.js), prefer remote load
  if (window.supabaseClient) {
    await loadFromSupabase();
  } else {
    loadFromStorage();
  }

  try {
    const user = JSON.parse(session);
    if (user.name)  state.settings.name  = user.name;
    if (user.email) state.settings.email = user.email;
    if (user.id)    state.settings.user_id = user.id;
  } catch (e) { /* ignore */ }

  applyUserProfile();
  initNavigation();
  initModals();
  initTransactionForm();
  setCurrentMonthLabel();
  renderAll();

  // If user hasn't seen the guide yet, show it and start the interactive tutorial
  try {
    if (!localStorage.getItem("sk_seenGuide")) {
      // open the guide and start the tutorial for first-time users
      openTutorialModal();
    }
  } catch (e) { /* ignore storage errors */ }
});

// Supabase status UI removed: background sync remains active when configured.


function saveToStorage() {
  try {
    localStorage.setItem("sk_transactions", JSON.stringify(state.transactions));
    localStorage.setItem("sk_savingsGoals", JSON.stringify(state.savingsGoals));
    localStorage.setItem("sk_budgets",      JSON.stringify(state.budgets));
    localStorage.setItem("sk_logs",         JSON.stringify(state.logs));
    localStorage.setItem("sk_settings",     JSON.stringify(state.settings));
  } catch (e) {
    console.warn("Could not save to localStorage:", e);
  }
  // Also try to sync to Supabase in the background when configured
  if (window.supabaseClient) {
    syncToSupabase().catch(() => {});
  }
}

function loadFromStorage() {
  try {
    const tx   = localStorage.getItem("sk_transactions");
    const sg   = localStorage.getItem("sk_savingsGoals");
    const bd   = localStorage.getItem("sk_budgets");
    const logs = localStorage.getItem("sk_logs");
    const stng = localStorage.getItem("sk_settings");

    if (tx)   state.transactions = JSON.parse(tx);
    if (sg)   state.savingsGoals = JSON.parse(sg);
    if (bd)   state.budgets      = JSON.parse(bd);
    if (logs) state.logs         = JSON.parse(logs);
    if (stng) state.settings     = { ...state.settings, ...JSON.parse(stng) };
  } catch (e) {
    console.warn("Could not load from localStorage:", e);
  }
}

// Attempt to load data from Supabase when available.
async function loadFromSupabase() {
  const sb = window.supabaseClient;
  if (!sb) {
    loadFromStorage();
    return;
  }

  // helper to try selecting with common user column names, fallback to no filter
  async function fetchTable(table) {
    const email = state.settings.email || null;
    const cols = ['user_email', 'email', 'owner'];
    if (email) {
      for (const col of cols) {
        try {
          const r = await sb.from(table).select('*').eq(col, email);
          if (!r.error && Array.isArray(r.data) && r.data.length) return r.data;
        } catch (e) { /* continue */ }
      }
    }
    // final attempt without filter
    try {
      const r = await sb.from(table).select('*');
      if (!r.error && Array.isArray(r.data)) return r.data;
    } catch (e) { /* ignore */ }
    return null;
  }

  try {
    const tx = await fetchTable('transactions');
    const sg = await fetchTable('savings_goals');
    const bd = await fetchTable('budgets');
    const logs = await fetchTable('logs');

    // Load user profile from profiles table
    let profileRow = null;
    try {
      const userId = state.settings.user_id || null;
      if (userId) {
        const r = await sb.from('profiles').select('*').eq('id', userId).limit(1);
        if (!r.error && Array.isArray(r.data) && r.data.length) {
          profileRow = r.data[0];
        }
      }
    } catch (e) { console.warn('Could not load profile:', e); }

    // Try settings specially: fetch single row where possible
    let settingsRows = null;
    try {
      const email = state.settings.email || null;
      if (email) {
        const r = await sb.from('settings').select('*').eq('user_email', email).limit(1);
        if (!r.error && Array.isArray(r.data) && r.data.length) settingsRows = r.data;
      }
      if (!settingsRows) {
        const r2 = await sb.from('settings').select('*').limit(1);
        if (!r2.error && Array.isArray(r2.data)) settingsRows = r2.data;
      }
    } catch (e) { /* ignore */ }

    if (Array.isArray(tx)) state.transactions = tx.map(t => ({
      id: t.id,
      date: t.date,
      type: t.type,
      category: t.category,
      description: t.description,
      amount: Number(t.amount) || 0,
      goalId: t.goal_id || t.goalId || null
    }));

    if (Array.isArray(sg)) state.savingsGoals = sg.map(g => ({
      id: g.id,
      name: g.name,
      target: Number(g.target) || 0,
      saved: Number(g.saved) || Number(g.current_saved) || 0
    }));

    if (Array.isArray(bd)) state.budgets = bd.map(b => ({
      id: b.id,
      name: b.name,
      category: b.category,
      limit: Number(b.limit_amount) || Number(b.limit) || Number(b.amount) || 0
    }));

    if (Array.isArray(logs)) state.logs = logs.map(l => ({ time: l.time || l.created_at || new Date().toLocaleTimeString(), message: l.message }));

    // Merge profile data (priority: profiles table)
    if (profileRow) {
      state.settings = { 
        ...state.settings, 
        ...profileRow,
        budgetStartDay: profileRow.budget_start_day || state.settings.budgetStartDay
      };
    }

    if (Array.isArray(settingsRows) && settingsRows[0]) {
      const row = settingsRows[0];
      state.settings = { 
        ...state.settings, 
        ...row,
        budgetStartDay: row.budget_start_day || state.settings.budgetStartDay
      };
    }

    saveToStorage();
    setSyncStatus('Loaded from Supabase', true);
  } catch (err) {
    console.warn('Could not load from Supabase, falling back to localStorage:', err);
    setSyncStatus('Failed to load from Supabase', false);
    loadFromStorage();
  }
}

// Sync local state to Supabase with upserts. Silent failure falls back to local only.
async function syncToSupabase() {
  const sb = window.supabaseClient;
  if (!sb) return;

  try {
    const userId = state.settings.user_id || null;
    const email = state.settings.email || null;

    // helper to attach user id/email when possible
    const attachUser = (rows) => rows.map(r => {
      const out = { ...r };
      if (userId) out.user_id = userId;
      else if (email) out.user_email = email;
      return out;
    });

    if (state.transactions && state.transactions.length) {
      const rows = state.transactions.map(t => ({ id: t.id, date: t.date, type: t.type, category: t.category, description: t.description, amount: t.amount, goal_id: t.goalId }));
      const res = await sb.from('transactions').upsert(attachUser(rows), { onConflict: 'id' });
      if (res.error) throw res.error;
    }

    if (state.savingsGoals && state.savingsGoals.length) {
      const rows = state.savingsGoals.map(g => ({ id: g.id, name: g.name, target: g.target, saved: g.saved }));
      const res = await sb.from('savings_goals').upsert(attachUser(rows), { onConflict: 'id' });
      if (res.error) throw res.error;
    }

    if (state.budgets && state.budgets.length) {
      const rows = state.budgets.map(b => ({ id: b.id, name: b.name, category: b.category, limit_amount: b.limit }));
      const res = await sb.from('budgets').upsert(attachUser(rows), { onConflict: 'id' });
      if (res.error) throw res.error;
    }

    if (state.logs && state.logs.length) {
      const rows = state.logs.map((l, idx) => ({ id: l.id || Date.now() + idx, time: l.time, message: l.message }));
      const res = await sb.from('logs').upsert(attachUser(rows), { onConflict: 'id' });
      if (res.error) throw res.error;
    }

    if (state.settings) {
      const userId = state.settings.user_id || null;
      if (userId) {
        // Upsert into profiles table (user profile info)
        const profileRow = {
          id: userId,
          name: state.settings.name,
          email: state.settings.email,
          currency: state.settings.currency,
          budget_start_day: state.settings.budgetStartDay
        };
        const res = await sb.from('profiles').upsert(profileRow, { onConflict: 'id' });
        if (res.error) throw res.error;
      
        // Upsert to settings table using user_id only
        const settingsRow = {
          user_id: userId,
          name: state.settings.name,
          email: state.settings.email,
          currency: state.settings.currency,
          budget_start_day: state.settings.budgetStartDay
        };
        const res2 = await sb.from('settings').upsert(settingsRow, { onConflict: 'user_id' });
        if (res2.error) throw res2.error;
      }
    }

    setSyncStatus('Last sync: ' + new Date().toLocaleTimeString(), true);
  } catch (err) {
    console.warn('Could not sync to Supabase:', err);
    setSyncStatus('Sync failed: ' + (err.message || String(err)), false);
    throw err;
  }
}

function setSyncStatus(msg, ok) {
  const el = document.getElementById('syncStatus');
  if (!el) return;
  el.textContent = msg;
  el.style.color = ok ? '' : 'var(--danger)';
}


function initNavigation() {
  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const section = btn.dataset.section;
      showSection(section);
    });
  });


  const active = document.querySelector(".nav-btn.active");
  if (active) {
    showSection(active.dataset.section || "dashboard");
  } else {
    showSection("dashboard");
  }
}

function showSection(name) {
  // Update nav buttons
  document.querySelectorAll(".nav-btn").forEach(btn => {
    const isActive = btn.dataset.section === name;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-current", isActive ? "page" : "false");
  });

  // Show/hide sections
  document.querySelectorAll(".page-section").forEach(sec => {
    sec.classList.toggle("hidden", sec.id !== `${name}-section`);
  });

  // Update topbar title
  const titles = {
    dashboard:    ["Dashboard",      "Manage your finances smarter"],
    transactions: ["Transactions",   "Your full transaction history"],
    budgets:      ["Budgets",        "Track your spending limits"],
    savings:      ["Savings Goals",  "Work toward your financial goals"],
    reports:      ["Reports",        "Visualize your money"],
    settings:     ["Settings",       "Customize Smart Kwarta"],
    guide:        ["Guide",          "Get started with Smart Kwarta"]
  };

  if (titles[name]) {
    setText("pageTitle",    titles[name][0]);
    setText("pageSubtitle", titles[name][1]);
  }

  // Close mobile sidebar
  closeSidebar();

  // Lazy-render charts only when reports tab is opened
  if (name === "reports") renderCharts();

  // Populate settings form when opened
  if (name === "settings") populateSettingsForm();

  // Render savings full page
  if (name === "savings") renderSavingsPage();
}

function openTutorialModal() {
  tutorialState.currentStep = 0;
  showSection("guide");
  renderTutorialStep();
  // Temporarily reduce backdrop blur so highlights are visible
  const backdrop = document.getElementById('modalBackdrop');
  if (backdrop) {
    _tutorialBackdropPrev = { backdropFilter: backdrop.style.backdropFilter || '', background: backdrop.style.background || '' };
    backdrop.style.backdropFilter = 'none';
    backdrop.style.background = 'rgba(15,23,42,0.12)';
  }
  openModal("tutorialModal");
}

function renderTutorialStep() {
  const step = TUTORIAL_STEPS[tutorialState.currentStep];
  const text = document.getElementById("tutorialStepText");
  const nextBtn = document.getElementById("tutorialNextBtn");
  if (!step || !text || !nextBtn) return;

  text.innerHTML = `<strong>${escHtml(step.title)}</strong><br>${escHtml(step.description)}`;
  nextBtn.textContent = tutorialState.currentStep === TUTORIAL_STEPS.length - 1 ? "Finish" : "OK";
  setTutorialHighlight(step.selector);
}

function nextTutorialStep() {
  tutorialState.currentStep += 1;
  if (tutorialState.currentStep >= TUTORIAL_STEPS.length) {
    try {
      localStorage.setItem("sk_seenGuide", "1");
    } catch (e) { /* ignore */ }
    addLogEntry("Completed interactive tutorial");
    closeTutorialModal();
    showToast("Tutorial complete. Return to the guide anytime.");
    return;
  }
  renderTutorialStep();
}

function closeTutorialModal() {
  closeModal("tutorialModal");
  clearTutorialHighlights();
  // restore backdrop style
  const backdrop = document.getElementById('modalBackdrop');
  if (backdrop && _tutorialBackdropPrev) {
    backdrop.style.backdropFilter = _tutorialBackdropPrev.backdropFilter;
    backdrop.style.background = _tutorialBackdropPrev.background;
    _tutorialBackdropPrev = null;
  }
}

function setTutorialHighlight(selector) {
  clearTutorialHighlights();
  const target = document.querySelector(selector);
  if (!target) return;
  // Scroll target into view first so bounding box is correct
  target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });

  // Create a top-level highlight overlay positioned over the element
  const rect = target.getBoundingClientRect();
  const existing = document.getElementById("tutorialHighlight");
  if (existing) existing.remove();

  const hl = document.createElement("div");
  hl.id = "tutorialHighlight";
  Object.assign(hl.style, {
    position: "fixed",
    left: `${rect.left - 8}px`,
    top: `${rect.top - 8}px`,
    width: `${rect.width + 16}px`,
    height: `${rect.height + 16}px`,
    borderRadius: "14px",
    pointerEvents: "none",
    zIndex: 9999,
    boxShadow: "0 6px 30px rgba(59,130,246,0.18)",
    outline: "3px solid rgba(59,130,246,0.95)",
    transition: "all .18s ease"
  });

  document.body.appendChild(hl);
}

function clearTutorialHighlights() {
  // Remove any element-based highlights
  document.querySelectorAll(".highlight-target").forEach(el => el.classList.remove("highlight-target"));
  const hl = document.getElementById("tutorialHighlight");
  if (hl) hl.remove();
}

// ============================================================
// MOBILE SIDEBAR
// ============================================================

function toggleSidebar() {
  const sidebar  = document.getElementById("sidebar");
  const overlay  = document.getElementById("sidebarOverlay");
  const toggle   = document.getElementById("menuToggle");
  const isOpen   = sidebar.classList.toggle("open");

  overlay.classList.toggle("hidden", !isOpen);
  toggle.setAttribute("aria-expanded", isOpen);
}

function closeSidebar() {
  const sidebar = document.getElementById("sidebar");
  const overlay = document.getElementById("sidebarOverlay");
  const toggle  = document.getElementById("menuToggle");

  sidebar.classList.remove("open");
  overlay.classList.add("hidden");
  if (toggle) toggle.setAttribute("aria-expanded", "false");
}

// ============================================================
// MODALS
// ============================================================

function initModals() {
  // Close on backdrop click
  document.getElementById("modalBackdrop")?.addEventListener("click", closeAllModals);

  // Close on Escape key
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") closeAllModals();
  });

  // Populate goal selector whenever modal opens
  document.getElementById("transactionType")?.addEventListener("change", updateGoalOptions);
}

function openModal(id) {
  document.getElementById(id)?.classList.remove("hidden");
  document.getElementById("modalBackdrop")?.classList.remove("hidden");
  document.body.style.overflow = "hidden";

  // Focus first input in modal for accessibility
  setTimeout(() => {
    const first = document.getElementById(id)?.querySelector("input, select, button");
    first?.focus();
  }, 50);
}

function closeModal(id) {
  document.getElementById(id)?.classList.add("hidden");
  const anyOpen = [...document.querySelectorAll(".modal")].some(m => !m.classList.contains("hidden"));
  if (!anyOpen) {
    document.getElementById("modalBackdrop")?.classList.add("hidden");
    document.body.style.overflow = "";
  }
}

function closeAllModals() {
  clearTutorialHighlights();
  document.querySelectorAll(".modal").forEach(m => m.classList.add("hidden"));
  document.getElementById("modalBackdrop")?.classList.add("hidden");
  document.body.style.overflow = "";
}

// Transaction modal
function openTransactionModal(defaultType = "expense", preselectedGoalId = null) {
  resetTransactionForm(defaultType, preselectedGoalId);
  openModal("transactionModal");
}

function closeTransactionModal() {
  closeModal("transactionModal");
}

// Budget modal
function openBudgetModal(budgetId) {
  const nameInput = document.getElementById("budgetName");
  const categorySel = document.getElementById("budgetCategory");
  const amountInput = document.getElementById("budgetAmount");
  const hiddenId = document.getElementById("budgetId");

  if (!nameInput || !categorySel || !amountInput || !hiddenId) return;

  if (budgetId) {
    const budget = state.budgets.find(b => b.id === budgetId);
    if (budget) {
      nameInput.value = budget.name;
      categorySel.value = budget.category;
      amountInput.value = budget.limit;
      hiddenId.value = String(budget.id);
    }
  } else {
    nameInput.value = "";
    categorySel.value = "All";
    amountInput.value = "";
    hiddenId.value = "";
  }

  openModal("budgetModal");
}

function closeBudgetModal() {
  closeModal("budgetModal");
}

// ============================================================
// TRANSACTION FORM
// ============================================================

function initTransactionForm() {
  // Set today's date as default
  const dateInput = document.getElementById("transactionDate");
  if (dateInput) dateInput.value = todayISO();

  // Wire up type→category and goal selector sync
  document.getElementById("transactionType")?.addEventListener("change", updateCategoryOptions);
  document.getElementById("transactionGoal")?.addEventListener("change", () => {
    const goalSelect = document.getElementById("transactionGoal");
    const catSel = document.getElementById("transactionCategory");
    if (goalSelect?.value && catSel) {
      catSel.value = "Savings";
    }
  });
}

function updateCategoryOptions(preselectedGoalId) {
  const type     = document.getElementById("transactionType")?.value;
  const catSel   = document.getElementById("transactionCategory");
  const goalGroup = document.getElementById("goalSelectGroup");
  const goalSel = document.getElementById("transactionGoal");
  if (!catSel || !type) return;

  if (type === "savings") {
    catSel.innerHTML = `<option value="Savings">Savings</option>`;
    catSel.value = "Savings";
    if (goalGroup) goalGroup.classList.remove("hidden");
    if (goalSel) {
      const options = state.savingsGoals.length > 0
        ? ["<option value=\"\">Select a goal</option>", ...state.savingsGoals.map(goal => `<option value=\"${goal.id}\">${escHtml(goal.name)}</option>`)]
        : ["<option value=\"\" disabled>No goals available</option>"];
      goalSel.innerHTML = options.join("");
      if (preselectedGoalId) goalSel.value = String(preselectedGoalId);
    }
  } else {
    const options = CATEGORIES[type] || CATEGORIES.expense;
    catSel.innerHTML = options.map(c => `<option value="${c}">${c}</option>`).join("");
    if (goalGroup) goalGroup.classList.add("hidden");
    if (goalSel) goalSel.value = "";
  }
}

function resetTransactionForm(defaultType = "expense", preselectedGoalId = null) {
  const fields = ["transactionAmount", "transactionDescription"];
  fields.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  const dateInput = document.getElementById("transactionDate");
  if (dateInput) dateInput.value = todayISO();

  const typeEl = document.getElementById("transactionType");
  if (typeEl) typeEl.value = defaultType;
  const goalSel = document.getElementById("transactionGoal");
  if (goalSel) goalSel.value = "";

  updateCategoryOptions(preselectedGoalId);
  hideFormError();
}

function addTransaction() {
  const typeEl    = document.getElementById("transactionType");
  const amountEl  = document.getElementById("transactionAmount");
  const descEl    = document.getElementById("transactionDescription");
  const catEl     = document.getElementById("transactionCategory");
  const dateEl    = document.getElementById("transactionDate");
  const goalSel   = document.getElementById("transactionGoal");

  // Validate
  const amount = parseFloat(amountEl?.value);
  if (!amount || amount <= 0) {
    showFormError("Please enter a valid amount greater than ₱0.");
    amountEl?.focus();
    return;
  }

  const type = typeEl?.value || "expense";
  const goalId = type === "savings" ? parseInt(goalSel?.value) : null;
  const goal = state.savingsGoals.find(g => g.id === goalId);

  if (type === "savings" && !goal) {
    showFormError("Please choose a savings goal to deposit into.");
    goalSel?.focus();
    return;
  }

  const tx = {
    id:          Date.now(),
    type,
    amount,
    description: (descEl?.value || "").trim() || (type === "savings" ? `Deposit to ${goal?.name || "goal"}` : "No description"),
    category:    type === "savings" ? (goal ? `Savings to ${goal.name}` : "Savings") : catEl?.value || "Other",
    date:        dateEl?.value || todayISO(),
    goalId:      goalId || undefined
  };

  state.transactions.unshift(tx);

  if (goal) {
    goal.saved = Math.min(goal.target, (goal.saved || 0) + amount);
  }

  addLogEntry(`Added ${type} transaction: ${formatMoney(amount)}${goal ? ` to ${goal.name}` : ""}`);
  saveToStorage();
  closeTransactionModal();
  renderAll();
  showToast(`Transaction added: ${formatMoney(tx.amount)}`);
}

function deleteTransaction(id) {
  const tx = state.transactions.find(t => t.id === id);
  if (!tx) return;
  if (tx.type === 'savings' && tx.goalId) {
    const goal = state.savingsGoals.find(g => g.id === tx.goalId);
    const msg = `Delete this deposit of ${formatMoney(tx.amount)} to ${goal ? goal.name : 'goal'} on ${formatDate(tx.date)}? This will remove the deposit but keep the goal.`;
    if (!confirm(msg)) return;
    // Deduct saved amount from the goal (never below 0)
    if (goal) {
      goal.saved = Math.max(0, (goal.saved || 0) - tx.amount);
    }
  } else {
    if (!confirm("Delete this transaction?")) return;
  }

  state.transactions = state.transactions.filter(t => t.id !== id);
  addLogEntry(`Deleted transaction: ${tx.type} ${formatMoney(tx.amount)} on ${tx.date}`);
  saveToStorage();
  renderAll();
  showToast("Transaction deleted.");
}

function filterTransactions() {
  const type     = document.getElementById("filterType")?.value     || "all";
  const category = document.getElementById("filterCategory")?.value || "all";

  const filtered = state.transactions.filter(t => {
    const typeMatch = type === "all"     || t.type     === type;
    const catMatch  = category === "all" || t.category === category;
    return typeMatch && catMatch;
  });

  renderTransactionsTable(filtered);
}

// ============================================================
// BUDGET
// ============================================================

function saveBudget() {
  const nameInput   = document.getElementById("budgetName");
  const categorySel = document.getElementById("budgetCategory");
  const amountInput = document.getElementById("budgetAmount");
  const hiddenId    = document.getElementById("budgetId");

  if (!nameInput || !categorySel || !amountInput || !hiddenId) return;

  const name = (nameInput.value || "").trim();
  const category = categorySel.value || "All";
  const amount = parseFloat(amountInput.value);
  const id = hiddenId.value ? parseInt(hiddenId.value) : null;

  if (!name) {
    alert("Please enter a budget name.");
    return;
  }

  if (!amount || amount <= 0) {
    alert("Please enter a valid budget amount.");
    return;
  }

  if (id) {
    const budget = state.budgets.find(b => b.id === id);
    if (budget) {
      budget.name = name;
      budget.category = category;
      budget.limit = amount;
      addLogEntry(`Updated budget: ${budget.name}`);
    }
  } else {
    state.budgets.push({ id: Date.now(), name, category, limit: amount });
    addLogEntry(`Created budget: ${name}`);
  }

  saveToStorage();
  closeBudgetModal();
  renderAll();
  showToast(`Budget saved: ${name}`);
}

// ============================================================
// SETTINGS
// ============================================================

function populateSettingsForm() {
  setVal("settingName",     state.settings.name);
  setVal("settingEmail",    state.settings.email);
  setVal("settingCurrency", state.settings.currency);
  setVal("settingMonth",    state.settings.budgetStartDay);
}

function saveSettings() {
  state.settings.name           = document.getElementById("settingName")?.value.trim()  || state.settings.name;
  state.settings.email          = document.getElementById("settingEmail")?.value.trim() || state.settings.email;
  state.settings.currency       = document.getElementById("settingCurrency")?.value     || "PHP";
  state.settings.budgetStartDay = parseInt(document.getElementById("settingMonth")?.value) || 1;

  // Apply profile display
  setText("userName",  state.settings.name);
  setText("userEmail", state.settings.email);

  addLogEntry("Updated profile settings.");
  showToast("Settings saved.");
}

function logout() {
  if (!confirm("Log out of Smart Kwarta?")) return;
  sessionStorage.removeItem("sk_user");
  window.location.href = "auth.html";
}

// ============================================================
// RENDER ALL
// ============================================================

function renderAll() {
  updateSummaryCards();
  renderRecentTransactions();
  renderTransactionsTable(state.transactions);
  renderBudgetProgress();
  renderSavingsGoals("savingsGoals");   // dashboard widget
  renderBudgetsSection();
  applyUserProfile();
}

function applyUserProfile() {
  setText("userName",  state.settings.name);
  setText("userEmail", state.settings.email);
  renderActivityLog();
}

function renderActivityLog() {
  const logList = document.getElementById("activityLog");
  const countEl = document.getElementById("activityCount");
  if (!logList || !countEl) return;

  const recent = state.logs.slice(-5).reverse();
  logList.innerHTML = recent.map(log => `
    <li>
      <span class="log-time">${escHtml(log.time)}</span>
      <span class="log-message">${escHtml(log.message)}</span>
    </li>
  `).join("");

  countEl.textContent = `${state.logs.length} ${state.logs.length === 1 ? 'entry' : 'entries'}`;
}

function addLogEntry(message) {
  state.logs.push({
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    message: String(message)
  });
  state.logs = state.logs.slice(-20);
  saveToStorage();
  renderActivityLog();
}

// ============================================================
// SUMMARY CARDS
// ============================================================

function updateSummaryCards() {
  const { income, expenses, savings } = getMonthTotals();
  const balance = income - expenses - savings;

  setText("totalIncome",      formatMoney(income));
  setText("totalExpenses",    formatMoney(expenses));
  setText("totalSavings",     formatMoney(savings));
  setText("remainingBalance", formatMoney(balance));
  setText("netIncome",        formatMoney(income - expenses));

  const savingsRate  = income > 0 ? ((savings  / income) * 100).toFixed(1) : 0;
  const expenseRatio = income > 0 ? ((expenses / income) * 100).toFixed(1) : 0;

  setText("savingsRate",  savingsRate  + "%");
  setText("expenseRatio", expenseRatio + "%");
}

function getMonthTotals() {
  const now   = new Date();
  const year  = now.getFullYear();
  const month = now.getMonth();

  const thisMonth = state.transactions.filter(t => {
    const d = new Date(t.date);
    return d.getFullYear() === year && d.getMonth() === month;
  });

  return {
    income:   sum(thisMonth, "income"),
    expenses: sum(thisMonth, "expense"),
    savings:  sum(thisMonth, "savings")
  };
}

function sum(list, type) {
  return list
    .filter(t => t.type === type)
    .reduce((acc, t) => acc + t.amount, 0);
}

// ============================================================
// RECENT TRANSACTIONS (dashboard widget)
// ============================================================

function renderRecentTransactions() {
  const container = document.getElementById("recentTransactions");
  if (!container) return;

  const recent = state.transactions.slice(0, 5);

  if (recent.length === 0) {
    container.innerHTML = emptyState("📭", "No transactions yet.<br>Add one to get started.");
    return;
  }

  container.innerHTML = recent.map(t => `
    <div class="transaction-item">
      <div class="transaction-left">
        <span class="transaction-name">${escHtml(t.description)}</span>
        <span class="transaction-meta">${t.category} &middot; ${formatDate(t.date)}</span>
      </div>
      <span class="transaction-amount ${t.type}">
        ${t.type === "expense" ? "−" : "+"}${formatMoney(t.amount)}
      </span>
    </div>
  `).join("");
}

// ============================================================
// TRANSACTIONS TABLE
// ============================================================

function renderTransactionsTable(list = state.transactions) {
  const tbody = document.getElementById("recordsTable");
  if (!tbody) return;

  if (list.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="empty-table-row">
          ${emptyState("📭", "No transactions found.")}
        </td>
      </tr>`;
    return;
  }

  tbody.innerHTML = list.map(t => `
    <tr>
      <td><span class="badge badge-${t.type}">${capitalize(t.type)}</span></td>
      <td>${escHtml(t.category)}</td>
      <td>${escHtml(t.description)}</td>
      <td class="transaction-amount ${t.type}">${formatMoney(t.amount)}</td>
      <td>${formatDate(t.date)}</td>
      <td>
        <button
          class="icon-btn danger"
          onclick="deleteTransaction(${t.id})"
          aria-label="Delete transaction ${escHtml(t.description)}">
          🗑
        </button>
      </td>
    </tr>
  `).join("");
}

// ============================================================
// BUDGET PROGRESS
// ============================================================

function getTotalBudgetLimit() {
  return state.budgets.reduce((sum, budget) => sum + (budget.limit || 0), 0);
}

function getBudgetSpent(category) {
  const monthNow = new Date();
  return state.transactions
    .filter(t => t.type === "expense")
    .filter(t => {
      const d = new Date(t.date);
      return d.getFullYear() === monthNow.getFullYear() && d.getMonth() === monthNow.getMonth();
    })
    .filter(t => category === "All" || t.category === category)
    .reduce((sum, tx) => sum + tx.amount, 0);
}

function renderBudgetProgress() {
  const totalBudget = getTotalBudgetLimit();
  const totalExpense = getBudgetSpent("All");
  const pct = totalBudget > 0 ? Math.min((totalExpense / totalBudget) * 100, 100) : 0;

  const meter = document.getElementById("budgetMeter");
  if (meter) {
    meter.style.width = pct + "%";
    meter.classList.remove("warn", "over");
    if (pct >= 100) meter.classList.add("over");
    else if (pct >= 75) meter.classList.add("warn");
  }

  const bar = document.getElementById("budgetProgressBar");
  if (bar) bar.setAttribute("aria-valuenow", Math.round(pct));

  setText("budgetStatus",
    totalBudget > 0
      ? `${formatMoney(totalExpense)} of ${formatMoney(totalBudget)} used (${pct.toFixed(0)}%)`
      : "No budgets set yet. Add one to track spending."
  );
}

// ============================================================
// SAVINGS GOALS
// ============================================================

function renderSavingsGoals(containerId = "savingsGoals") {
  const container = document.getElementById(containerId);
  if (!container) return;

  if (state.savingsGoals.length === 0) {
    container.innerHTML = emptyState("🎯", "No goals yet.");
    return;
  }

  container.innerHTML = state.savingsGoals.map(goal => {
    const pct   = goal.target > 0 ? Math.min((goal.saved / goal.target) * 100, 100) : 0;
    const done  = pct >= 100;
    // collect deposits for this goal (most recent first)
    const deposits = state.transactions
      .filter(t => t.type === 'savings' && t.goalId === goal.id)
      .sort((a,b) => b.id - a.id);

    const depositsHtml = deposits.length > 0
      ? `<ul class="deposit-list">${deposits.map(d => `
          <li>
            <span class="deposit-amount">${formatMoney(d.amount)}</span>
            <span class="deposit-date">${formatDate(d.date)}</span>
            <button class="icon-btn" title="Delete deposit" onclick="deleteTransaction(${d.id})">🗑</button>
          </li>`).join('')}</ul>`
      : `<div class="deposit-empty">No deposits yet.</div>`;

    return `
      <div class="goal-card">
        <div class="goal-header">
          <span class="goal-name">${done ? "✅" : "🎯"} ${escHtml(goal.name)}</span>
          <span class="goal-amount">${formatMoney(goal.saved)} / ${formatMoney(goal.target)}</span>
        </div>
        <div class="goal-progress-track">
          <div class="goal-progress-fill" style="width:${pct}%"></div>
        </div>
        <div class="goal-meta">
          <span>${pct.toFixed(0)}% complete</span>
          <span>${goal.target - goal.saved > 0 ? `Remaining ${formatMoney(goal.target - goal.saved)}` : "Goal completed"}</span>
        </div>
        <div class="goal-deposits">
          <h4>Recent deposits</h4>
          ${depositsHtml}
        </div>
        <div class="goal-actions">
          <button class="text-btn" onclick="openGoalDepositModal(${goal.id})">Add to goal</button>
          <button class="text-btn" onclick="editSavingsGoal(${goal.id})">Edit</button>
          <button class="text-btn danger" onclick="deleteSavingsGoal(${goal.id})">Delete</button>
        </div>
      </div>
    `;
  }).join("");
}

function openGoalDepositModal(goalId) {
  openTransactionModal("savings", goalId);
}

function deleteBudget(id) {
  const budget = state.budgets.find(b => b.id === id);
  if (!budget) return;
  if (!confirm(`Delete budget "${budget.name}"?`)) return;
  state.budgets = state.budgets.filter(b => b.id !== id);
  addLogEntry(`Deleted budget: ${budget.name}`);
  saveToStorage();
  renderAll();
  showToast("Budget deleted.");
}
function editSavingsGoal(id) {
  openGoalModal(id);
}

function deleteSavingsGoal(id) {
  const goal = state.savingsGoals.find(g => g.id === id);
  if (!goal) return;
  if (!confirm(`Delete savings goal "${goal.name}"?`)) return;
  state.savingsGoals = state.savingsGoals.filter(g => g.id !== id);
  // Remove any transactions that referenced the goal? We'll keep transactions but clear goalId
  state.transactions = state.transactions.map(t => t.goalId === id ? { ...t, goalId: null } : t);
  saveToStorage();
  addLogEntry(`Deleted savings goal: ${goal.name}`);
  renderSavingsGoals("savingsGoals");
  renderSavingsGoals("savingsGoalsList");
  showToast("Savings goal deleted.");
}

// Open the Add/Edit Goal modal. If goalId is provided, populate fields for edit.
function openGoalModal(goalId) {
  const nameEl = document.getElementById('goalName');
  const targetEl = document.getElementById('goalTarget');
  const idEl = document.getElementById('goalId');
  const savedInfo = document.getElementById('goalSavedInfo');
  if (!nameEl || !targetEl || !idEl) return;

  if (goalId) {
    const goal = state.savingsGoals.find(g => g.id === goalId);
    if (!goal) return;
    nameEl.value = goal.name;
    targetEl.value = goal.target;
    idEl.value = String(goal.id);
    if (savedInfo) {
      savedInfo.textContent = `Current saved: ${formatMoney(goal.saved || 0)}.`;
      if ((goal.saved || 0) > 0 && goal.target < (goal.saved || 0)) {
        savedInfo.textContent += ` Target is less than current saved; saved will be clamped to ${formatMoney(goal.target)} when saving.`;
      }
    }
  } else {
    nameEl.value = '';
    targetEl.value = '';
    idEl.value = '';
    if (savedInfo) savedInfo.textContent = '';
  }

  openModal('goalModal');
}

function closeGoalModal() {
  closeModal('goalModal');
}

async function saveGoalModal() {
  const nameEl = document.getElementById('goalName');
  const targetEl = document.getElementById('goalTarget');
  const idEl = document.getElementById('goalId');
  const debugEl = document.getElementById('saveDebug');
  if (!nameEl || !targetEl || !idEl) return;

  const name = (nameEl.value || '').trim();
  const target = parseFloat(targetEl.value);
  const id = idEl.value ? parseInt(idEl.value) : null;

  if (!name) { alert('Please enter a goal name.'); return; }
  if (!target || target <= 0) { alert('Please enter a valid target amount.'); return; }

  if (id) {
    const goal = state.savingsGoals.find(g => g.id === id);
    if (!goal) return;
    // If target reduced below saved, ask to clamp
    if (target < (goal.saved || 0)) {
      if (confirm(`New target is less than current saved (${formatMoney(goal.saved)}). Reduce saved to new target?`)) {
        goal.saved = target;
      }
    }
    goal.name = name;
    goal.target = target;
    addLogEntry(`Updated savings goal: ${goal.name}`);
    showToast(`Goal "${goal.name}" updated.`);
  } else {
    const newGoal = { id: Date.now(), name, target, saved: 0 };
    state.savingsGoals.push(newGoal);
    addLogEntry(`Created savings goal: ${name}`);
    showToast(`Goal "${name}" added.`);
  }
  try {
    saveToStorage();
    // Attempt an immediate sync so we can surface errors to the user
    if (debugEl) {
      debugEl.style.display = 'block';
      debugEl.textContent = 'Saving…';
    }
    if (window.supabaseClient) {
      await syncToSupabase();
      if (debugEl) debugEl.textContent = 'Saved locally and synced to Supabase.';
    } else {
      if (debugEl) debugEl.textContent = 'Saved locally (no Supabase configured).';
    }
  } catch (err) {
    console.warn('Error saving goal or syncing:', err);
    if (debugEl) debugEl.textContent = 'Saved locally but failed to sync to Supabase: ' + (err?.message || String(err));
  }

  // Close modal and refresh UI
  closeGoalModal();
  renderSavingsGoals('savingsGoals');
  renderSavingsGoals('savingsGoalsList');
}

function renderSavingsPage() {
  renderSavingsGoals("savingsGoalsList");
}

function addSavingsGoal() {
  openGoalModal();
}

// ============================================================
// BUDGETS SECTION
// ============================================================

function renderBudgetsSection() {
  const container = document.getElementById("budgetsList");
  if (!container) return;

  if (state.budgets.length === 0) {
    container.innerHTML = emptyState("🎯", "No budgets set yet. Add a budget to track category spending.");
    return;
  }

  const budgetCards = state.budgets.map(budget => {
    const spent = getBudgetSpent(budget.category);
    const pct = budget.limit > 0 ? Math.min((spent / budget.limit) * 100, 100) : 0;
    const statusClass = pct >= 100 ? "expense" : pct >= 75 ? "balance" : "income";

    return `
      <div class="goal-card">
        <div class="goal-header">
          <span class="goal-name">${escHtml(budget.name)}</span>
          <span class="goal-amount transaction-amount ${statusClass}">
            ${formatMoney(spent)} / ${formatMoney(budget.limit)}
          </span>
        </div>
        <div class="goal-meta">
          <span>Category: ${escHtml(budget.category)}</span>
          <span>${pct.toFixed(0)}% used</span>
        </div>
        <div class="goal-progress-track">
          <div class="goal-progress-fill ${pct >= 100 ? "over" : pct >= 75 ? "warn" : ""}"
               style="width:${pct}%"></div>
        </div>
        <div class="goal-actions">
          <button class="text-btn" onclick="openBudgetModal(${budget.id})">Edit</button>
          <button class="text-btn danger" onclick="deleteBudget(${budget.id})">Delete</button>
        </div>
      </div>
    `;
  }).join("");

  container.innerHTML = budgetCards;
}

// ============================================================
// CHARTS (lazy — only when Reports tab is active)
// ============================================================

let chartsInitialized = false;
let chartInstances = {};

function renderCharts() {
  if (typeof Chart === "undefined") {
    loadScript(
      "https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js",
      () => { chartsInitialized = false; renderCharts(); }
    );
    return;
  }

  // Destroy stale instances before re-drawing
  Object.values(chartInstances).forEach(c => c?.destroy());
  chartInstances = {};

  const { income, expenses, savings } = getMonthTotals();

  // 1. Expenses by category (doughnut)
  const catData = buildCategoryData("expense");
  chartInstances.category = new Chart(
    document.getElementById("categoryChart"),
    {
      type: "doughnut",
      data: {
        labels: catData.labels,
        datasets: [{
          data: catData.values,
          backgroundColor: ["#22c55e","#ef4444","#3b82f6","#f59e0b","#8b5cf6","#ec4899","#14b8a6","#64748b"]
        }]
      },
      options: chartOptions({ legend: true })
    }
  );

  // 2. Weekly spending (bar)
  const weeklyData = buildWeeklyData();
  chartInstances.weekly = new Chart(
    document.getElementById("weeklyChart"),
    {
      type: "bar",
      data: {
        labels: weeklyData.labels,
        datasets: [{
          label: "Expenses",
          data: weeklyData.values,
          backgroundColor: "#ef4444",
          borderRadius: 6
        }]
      },
      options: chartOptions()
    }
  );

  // 3. Savings growth (line)
  const savingsData = buildSavingsData();
  chartInstances.savings = new Chart(
    document.getElementById("savingsChart"),
    {
      type: "line",
      data: {
        labels: savingsData.labels,
        datasets: [{
          label: "Savings",
          data: savingsData.values,
          borderColor: "#3b82f6",
          backgroundColor: "rgba(59,130,246,.1)",
          fill: true,
          tension: .4,
          pointRadius: 4
        }]
      },
      options: chartOptions()
    }
  );

  // 4. Income vs Expense (bar)
  chartInstances.trend = new Chart(
    document.getElementById("trendChart"),
    {
      type: "bar",
      data: {
        labels: ["This Month"],
        datasets: [
          { label: "Income",   data: [income],   backgroundColor: "#22c55e", borderRadius: 6 },
          { label: "Expenses", data: [expenses],  backgroundColor: "#ef4444", borderRadius: 6 },
          { label: "Savings",  data: [savings],   backgroundColor: "#3b82f6", borderRadius: 6 }
        ]
      },
      options: chartOptions()
    }
  );
}

function chartOptions({ legend = false } = {}) {
  return {
    responsive: true,
    maintainAspectRatio: true,
    plugins: {
      legend: { display: legend, position: "bottom" },
      tooltip: {
        callbacks: {
          label: ctx => " " + formatMoney(ctx.parsed.y ?? ctx.parsed)
        }
      }
    },
    scales: legend ? {} : {
      x: { grid: { display: false } },
      y: {
        grid: { color: "#f1f5f9" },
        ticks: { callback: v => "₱" + v.toLocaleString() }
      }
    }
  };
}

function buildCategoryData(type) {
  const map = {};
  state.transactions
    .filter(t => t.type === type)
    .forEach(t => { map[t.category] = (map[t.category] || 0) + t.amount; });
  return { labels: Object.keys(map), values: Object.values(map) };
}

function buildWeeklyData() {
  const days   = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
  const totals = new Array(7).fill(0);
  const now    = new Date();
  const weekAgo = new Date(now); weekAgo.setDate(now.getDate() - 6);

  state.transactions
    .filter(t => t.type === "expense" && new Date(t.date) >= weekAgo)
    .forEach(t => { totals[new Date(t.date).getDay()] += t.amount; });

  // Rotate so today is last
  const today = now.getDay();
  const rotated = [...totals.slice(today + 1), ...totals.slice(0, today + 1)];
  const labels  = [...days.slice(today + 1), ...days.slice(0, today + 1)];
  return { labels, values: rotated };
}

function buildSavingsData() {
  const months = [];
  const values = [];
  let running  = 0;

  const sorted = [...state.transactions]
    .filter(t => t.type === "savings")
    .sort((a, b) => new Date(a.date) - new Date(b.date));

  sorted.forEach(t => {
    running += t.amount;
    months.push(formatDate(t.date, "short"));
    values.push(running);
  });

  if (months.length === 0) {
    return { labels: ["No data"], values: [0] };
  }
  return { labels: months, values };
}

function loadScript(src, cb) {
  const script = document.createElement("script");
  script.src = src;
  script.onload = cb;
  document.head.appendChild(script);
}

function downloadFile(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function exportTransactions(format) {
  const rows = [
    ["Date", "Type", "Category", "Description", "Amount", "Goal"]
  ];
  state.transactions.forEach(tx => {
    rows.push([
      tx.date,
      tx.type,
      tx.category,
      tx.description,
      tx.amount.toFixed(2),
      tx.goalId ? (state.savingsGoals.find(g => g.id === tx.goalId)?.name || "") : ""
    ]);
  });

  if (format === "csv") {
    const csv = rows.map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    downloadFile(csv, "smart-kwarta-transactions.csv", "text/csv;charset=utf-8;");
    addLogEntry("Exported transactions as CSV.");
    showToast("Transactions exported as CSV.");
    return;
  }

  if (format === "xlsx") {
    const html = [`<table><thead><tr>${rows[0].map(cell => `<th>${escHtml(cell)}</th>`).join("")}</tr></thead><tbody>`,
      rows.slice(1).map(row => `<tr>${row.map(cell => `<td>${escHtml(cell)}</td>`).join("")}</tr>`).join(""),
      `</tbody></table>`
    ].join("");
    const uri = "data:application/vnd.ms-excel;base64," + btoa(unescape(encodeURIComponent(html)));
    const link = document.createElement("a");
    link.href = uri;
    link.download = "smart-kwarta-transactions.xls";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    addLogEntry("Exported transactions as XLS.");
    showToast("Transactions exported as XLS.");
    return;
  }

  if (format === "pdf") {
    const renderPdf = () => {
      const { jsPDF } = window.jspdf || {};
      if (!jsPDF) {
        loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js", renderPdf);
        return;
      }
      const doc = new jsPDF({ unit: "pt", format: "letter" });
      const pageWidth = doc.internal.pageSize.getWidth();
      const margin = 40;
      doc.setFontSize(14);
      doc.text("Smart Kwarta Transactions", margin, 40);
      doc.setFontSize(10);

      let y = 70;
      rows.forEach((row, index) => {
        const rowText = row.map(cell => String(cell)).join("   ");
        doc.text(rowText, margin, y);
        y += 18;
        if (y > doc.internal.pageSize.getHeight() - 40) {
          doc.addPage();
          y = 40;
        }
      });
      doc.save("smart-kwarta-transactions.pdf");
      addLogEntry("Exported transactions as PDF.");
      showToast("Transactions exported as PDF.");
    };
    renderPdf();
  }
}

// ============================================================
// TOAST NOTIFICATION
// ============================================================

function showToast(message, duration = 3000) {
  let toast = document.getElementById("sk-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "sk-toast";
    Object.assign(toast.style, {
      position:     "fixed",
      bottom:       "90px",
      right:        "28px",
      background:   "#0f172a",
      color:        "#fff",
      padding:      "12px 18px",
      borderRadius: "10px",
      fontSize:     "14px",
      fontWeight:   "500",
      zIndex:       "9999",
      boxShadow:    "0 4px 16px rgba(0,0,0,.2)",
      transition:   "opacity .3s",
      maxWidth:     "320px"
    });
    document.body.appendChild(toast);
  }

  toast.textContent = message;
  toast.style.opacity = "1";

  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    toast.style.opacity = "0";
  }, duration);
}

// ============================================================
// FORM HELPERS
// ============================================================

function showFormError(msg) {
  const el = document.getElementById("formError");
  if (!el) return;
  el.textContent = msg;
  el.classList.remove("hidden");
}

function hideFormError() {
  document.getElementById("formError")?.classList.add("hidden");
}

// ============================================================
// UTILITY HELPERS
// ============================================================

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function setVal(id, value) {
  const el = document.getElementById(id);
  if (el) el.value = value ?? "";
}

function formatMoney(amount) {
  return new Intl.NumberFormat("en-PH", {
    style:    "currency",
    currency: "PHP",
    minimumFractionDigits: 2
  }).format(amount || 0);
}

function formatDate(iso, style = "medium") {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00"); // Force local timezone
  return d.toLocaleDateString("en-PH", { dateStyle: style });
}

function todayISO() {
  return new Date().toISOString().split("T")[0];
}

function capitalize(str) {
  return str ? str.charAt(0).toUpperCase() + str.slice(1) : "";
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function emptyState(icon, message) {
  return `
    <div class="empty-state">
      <span>${icon}</span>
      <p>${message}</p>
    </div>`;
}

function setCurrentMonthLabel() {
  const el = document.getElementById("currentMonth");
  if (!el) return;
  let label = "";
  try {
    label = new Date().toLocaleDateString("en-PH", { month: "long", year: "numeric" }) || "";
  } catch (e) {
    label = "";
  }

  // Fallback if toLocaleDateString returned empty or unsupported
  if (!label) {
    const d = new Date();
    const months = ["January","February","March","April","May","June","July","August","September","October","November","December"];
    label = `${months[d.getMonth()]} ${d.getFullYear()}`;
  }

  el.textContent = label;
  el.setAttribute('title', label);
}