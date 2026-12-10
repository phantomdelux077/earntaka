import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

    const SUPABASE_URL = "https://mfzdowwfbrwbnrliprsx.supabase.co";
    const FUNCTION_URL = `${SUPABASE_URL}/functions/v1/earntaka-admin-withdrawals`;
    const STORAGE_KEY = "earntaka_admin_anon_key";
    // Optional. Publishable key only, never service_role. Leave empty to use the key form.
    const DEFAULT_PUBLISHABLE_KEY = "sb_publishable_D7GQEVwNmheMQKLXeuMYVA_W7UniOta";

    const $ = (id) => document.getElementById(id);
    const num = (v) => Number(v) || 0;
    const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const fmt = (d) => (d ? new Date(d).toLocaleString() : "");

    let client = null;
    let clientKey = null;
    let authListenerSet = false;

    function getKey() {
      return localStorage.getItem(STORAGE_KEY) || DEFAULT_PUBLISHABLE_KEY || "";
    }

    function getClient() {
      const key = getKey();
      if (!key) return null;
      if (!client || clientKey !== key) {
        client = createClient(SUPABASE_URL, key);
        clientKey = key;
        authListenerSet = false;
      }
      if (!authListenerSet) {
        authListenerSet = true;
        client.auth.onAuthStateChange((event) => {
          if (event === "INITIAL_SESSION" || event === "SIGNED_IN" || event === "SIGNED_OUT") {
            setTimeout(checkSession, 0);
          }
        });
      }
      return client;
    }

    let statusTimer;
    function showStatus(msg, isError = false) {
      const box = $("statusBox");
      box.textContent = msg;
      box.className = "status-msg " + (isError ? "err" : "ok");
      clearTimeout(statusTimer);
      if (!isError) statusTimer = setTimeout(() => (box.className = "status-msg"), 4000);
    }

    async function api(payload) {
      const c = getClient();
      if (!c) throw new Error("Save your publishable key first.");
      const { data: { session } } = await c.auth.getSession();
      if (!session) throw new Error("Please sign in first.");
      const res = await fetch(FUNCTION_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${session.access_token}`,
          "apikey": getKey(),
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
      return json;
    }

    /* ---------- Action dialog ---------- */
    function askAction({ title, text = "", label = "", value = "", noInput = false, validate, okText = "Confirm", danger = false }) {
      return new Promise((resolve) => {
        const dlg = $("actionDlg");
        $("actionTitle").textContent = title;
        $("actionText").textContent = text;
        $("actionLabel").textContent = label;
        $("actionLabel").hidden = noInput;
        $("actionInput").hidden = noInput;
        $("actionInput").value = value;
        $("actionError").hidden = true;
        $("actionOk").textContent = okText;
        $("actionOk").className = danger ? "btn-danger" : "btn-blue";

        const finish = (result) => { dlg.close(); resolve(result); };
        $("actionOk").onclick = () => {
          if (noInput) return finish(true);
          const v = $("actionInput").value.trim();
          const err = validate ? validate(v) : (v ? null : "This field is required.");
          if (err) {
            $("actionError").textContent = err;
            $("actionError").hidden = false;
            return;
          }
          finish(v);
        };
        $("actionCancel").onclick = () => finish(null);
        dlg.onclose = () => resolve(null);
        dlg.showModal();
        if (!noInput) $("actionInput").focus();
      });
    }

    /* Disable a button while its action runs, so double-clicks cannot send duplicates. */
    async function run(btn, fn) {
      btn.disabled = true;
      try {
        await fn();
      } catch (e) {
        showStatus(e.message, true);
      } finally {
        btn.disabled = false;
      }
    }

    /* ---------- Tabs ---------- */
    document.querySelectorAll(".tab-btn").forEach((b) => {
      b.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach((x) => {
          x.classList.remove("active");
          x.setAttribute("aria-selected", "false");
        });
        document.querySelectorAll(".tab-panel").forEach((p) => p.classList.add("hidden"));
        b.classList.add("active");
        b.setAttribute("aria-selected", "true");
        $(b.dataset.tab).classList.remove("hidden");
      });
    });

    /* ---------- Key & login ---------- */
    $("keyToggleBtn").addEventListener("click", () => {
      $("anonKeyInput").value = getKey();
      $("keyCard").classList.toggle("hidden");
    });

    $("saveKeyBtn").addEventListener("click", () => {
      const val = $("anonKeyInput").value.trim();
      if (!val) return showStatus("Please paste your Supabase publishable key.", true);
      if (val.startsWith("sb_secret_") || val.includes("service_role")) {
        return showStatus("That looks like a secret key. Use the publishable key only.", true);
      }
      localStorage.setItem(STORAGE_KEY, val);
      $("keyCard").classList.add("hidden");
      showStatus("Publishable key saved on this device.");
      checkSession();
    });

    $("loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const c = getClient();
      if (!c) {
        $("keyCard").classList.remove("hidden");
        return showStatus("Save your publishable key first.", true);
      }
      const btn = $("loginBtn");
      btn.disabled = true;
      const { error } = await c.auth.signInWithPassword({
        email: $("emailInput").value.trim(),
        password: $("passwordInput").value,
      });
      btn.disabled = false;
      $("passwordInput").value = "";
      if (error) showStatus(error.message, true);
      // Session change is handled by onAuthStateChange.
    });

    $("signOutBtn").addEventListener("click", async (e) => {
      const c = getClient();
      if (c) await c.auth.signOut();
      showStatus("Signed out.");
    });

    $("refreshBtn").addEventListener("click", (e) => run(e.currentTarget, loadDashboard));

    async function checkSession() {
      const c = getClient();
      const session = c ? (await c.auth.getSession()).data.session : null;
      $("keyCard").classList.toggle("hidden", !!c);
      $("loginCard").classList.toggle("hidden", !!session);
      $("dashboardArea").classList.toggle("hidden", !session);
      $("signOutBtn").classList.toggle("hidden", !session);
      $("refreshBtn").classList.toggle("hidden", !session);
      if (session) loadDashboard();
    }

    /* ---------- Rendering ---------- */
    function setListError(msg) {
      ["pendingList", "offersList", "historyList", "ticketsList", "deletionsList", "feesList"].forEach((id) => {
        $(id).textContent = msg;
      });
    }

    function renderStats(st) {
      $("stUsers").textContent = num(st.total_users);
      $("stPending").textContent = num(st.pending_withdrawals);
      $("stPaid").textContent = num(st.paid_withdrawals);
      $("stEvents").textContent = num(st.total_completions);
      $("stCoins").textContent = num(st.total_credited_coins);
    }

    function renderPending(list) {
      const box = $("pendingList");
      box.innerHTML = "";
      if (!list.length) return (box.textContent = "No pending withdrawals right now.");
      list.forEach((w) => {
        const el = document.createElement("div");
        el.className = "item";
        el.innerHTML = `
          <div><strong>${esc(w.method)}</strong> — ${num(w.coins)} coins (fee ${num(w.fee_coins)}, net ${num(w.net_coins)})</div>
          <div class="meta"><strong>User:</strong> ${esc(w.user_name)} (${esc(w.user_id)})</div>
          <div class="meta"><strong>Destination:</strong> ${esc(w.destination)}</div>
          <div class="meta"><strong>Requested:</strong> ${fmt(w.created_at)}</div>
          <div class="row-actions">
            <button class="btn-green btn-sm paid-btn" type="button">Confirm payment</button>
            <button class="btn-danger btn-sm reject-btn" type="button">Reject with cause</button>
          </div>`;
        el.querySelector(".paid-btn").addEventListener("click", (e) => run(e.currentTarget, async () => {
          const ref = await askAction({
            title: "Confirm payment",
            text: `Only confirm after you have sent ${num(w.net_coins)} coins to this destination: ${w.destination}`,
            label: "Payment transaction reference (the user will see this)",
            validate: (v) => (v.length < 3 || v.length > 100 ? "Reference must be 3–100 characters." : null),
            okText: "Confirm payment",
          });
          if (ref === null) return;
          await api({ action: "mark_paid", withdrawal_id: w.id, payment_reference: ref });
          showStatus("Payment confirmed. User notified.");
          await loadDashboard();
        }));
        el.querySelector(".reject-btn").addEventListener("click", (e) => run(e.currentTarget, async () => {
          const reason = await askAction({
            title: "Reject withdrawal",
            text: `${num(w.coins)} coins will be refunded to the user.`,
            label: "Reason (the user will see this)",
            validate: (v) => (v.length < 3 || v.length > 300 ? "Reason must be 3–300 characters." : null),
            okText: "Reject and refund",
            danger: true,
          });
          if (reason === null) return;
          await api({ action: "reject", withdrawal_id: w.id, reason });
          showStatus("Withdrawal rejected and coins refunded. User notified.");
          await loadDashboard();
        }));
        box.appendChild(el);
      });
    }

    function renderOffers(list) {
      const box = $("offersList");
      box.innerHTML = "";
      if (!list.length) return (box.textContent = "No completed offers or surveys yet.");
      list.forEach((ev) => {
        const el = document.createElement("div");
        el.className = "item";
        el.innerHTML = `
          <div><strong>${esc(ev.provider)}</strong> — +${num(ev.coins)} coins (${esc(ev.status)})</div>
          <div class="meta">User: ${esc(ev.user_name)} | Tx: ${esc(ev.provider_transaction_id)} | ${fmt(ev.created_at)}</div>`;
        box.appendChild(el);
      });
    }

    function renderHistory(list) {
      const box = $("historyList");
      box.innerHTML = "";
      if (!list.length) return (box.textContent = "No withdrawal history yet.");
      list.forEach((w) => {
        const el = document.createElement("div");
        el.className = "item";
        el.innerHTML = `
          <div><strong>${esc(w.method)}</strong> — ${num(w.coins)} coins (${esc(String(w.status).toUpperCase())})</div>
          <div class="meta">User: ${esc(w.user_name)} | Net: ${num(w.net_coins)} coins` +
          `${w.admin_reference ? " | Ref: " + esc(w.admin_reference) : ""}` +
          `${w.rejection_reason ? " | Cause: " + esc(w.rejection_reason) : ""}</div>`;
        box.appendChild(el);
      });
    }

    function renderTickets(list) {
      const box = $("ticketsList");
      box.innerHTML = "";
      if (!list.length) return (box.textContent = "No support tickets yet.");
      list.forEach((t) => {
        const el = document.createElement("div");
        el.className = "item";
        el.innerHTML = `
          <div><strong>${esc(t.subject)}</strong> (${esc(t.status)})</div>
          <div class="meta">From: ${esc(t.user_name)} • ${fmt(t.created_at)}</div>
          <div class="meta">${esc(t.message)}</div>
          ${t.admin_reply ? `<div class="meta" style="color:#6ee7b7;">Reply: ${esc(t.admin_reply)}</div>` : ""}
          <div class="row-actions"><button class="btn-blue btn-sm reply-btn" type="button">Reply &amp; resolve</button></div>`;
        el.querySelector(".reply-btn").addEventListener("click", (e) => run(e.currentTarget, async () => {
          const reply = await askAction({
            title: "Reply to ticket",
            text: `${t.subject}`,
            label: "Reply to the user",
            value: t.admin_reply || "",
            validate: (v) => (v.length < 2 || v.length > 2000 ? "Reply must be 2–2000 characters." : null),
            okText: "Save and resolve",
          });
          if (reply === null) return;
          await api({ action: "reply_ticket", ticket_id: t.id, admin_reply: reply, status: "resolved" });
          showStatus("Reply saved and ticket resolved.");
          await loadDashboard();
        }));
        box.appendChild(el);
      });
    }

    function renderDeletions(list) {
      const box = $("deletionsList");
      box.innerHTML = "";
      if (!list.length) return (box.textContent = "No account deletion requests.");
      list.forEach((d) => {
        const el = document.createElement("div");
        el.className = "item";
        el.innerHTML = `<div><strong>${esc(d.user_name)}</strong> (${esc(d.status)})</div>` +
          `<div class="meta">Reason: ${esc(d.reason || "None")} • ${fmt(d.created_at)}</div>`;
        box.appendChild(el);
      });
    }

    function renderFees(list) {
      const box = $("feesList");
      box.innerHTML = "";
      if (!list.length) return (box.textContent = "No withdrawal methods configured.");
      list.forEach((f) => {
        const el = document.createElement("div");
        el.className = "item";
        el.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <div><strong>${esc(f.method)}</strong> — fee ${num(f.fee_coins)} coins (${f.enabled ? "ENABLED" : "DISABLED"})</div>
            <div class="row-actions" style="margin-top:0;">
              <button class="btn-dark btn-sm edit-fee-btn" type="button">Edit fee</button>
              <button class="btn-blue btn-sm toggle-fee-btn" type="button">${f.enabled ? "Disable" : "Enable"}</button>
            </div>
          </div>`;
        el.querySelector(".edit-fee-btn").addEventListener("click", (e) => run(e.currentTarget, async () => {
          const val = await askAction({
            title: `Fee for ${f.method}`,
            text: "Whole coins, 0 to 10,000.",
            label: "Fee (coins)",
            value: String(num(f.fee_coins)),
            validate: (v) => {
              if (!/^\d+$/.test(v)) return "Enter a whole number of coins.";
              if (Number(v) > 10000) return "Maximum fee is 10,000 coins.";
              return null;
            },
            okText: "Save fee",
          });
          if (val === null) return;
          await api({ action: "update_fee_config", method: f.method, fee_coins: Number(val), enabled: f.enabled });
          showStatus(`${f.method} fee updated.`);
          await loadDashboard();
        }));
        el.querySelector(".toggle-fee-btn").addEventListener("click", (e) => run(e.currentTarget, async () => {
          const turnOn = !f.enabled;
          const ok = await askAction({
            title: `${turnOn ? "Enable" : "Disable"} ${f.method}?`,
            text: turnOn ? "Users will be able to choose this method." : "Users will no longer be able to choose this method.",
            noInput: true,
            okText: turnOn ? "Enable" : "Disable",
            danger: !turnOn,
          });
          if (!ok) return;
          await api({ action: "update_fee_config", method: f.method, fee_coins: num(f.fee_coins), enabled: turnOn });
          showStatus(`${f.method} ${turnOn ? "enabled" : "disabled"}.`);
          await loadDashboard();
        }));
        box.appendChild(el);
      });
    }

    async function loadDashboard() {
      try {
        const data = await api({ action: "dashboard_overview" });
        renderStats(data.stats || {});
        renderPending(data.pending_withdrawals || []);
        renderOffers(data.provider_events || []);
        renderHistory(data.all_withdrawals || []);
        renderTickets(data.support_tickets || []);
        renderDeletions(data.deletion_requests || []);
        renderFees(data.fee_config || []);
      } catch (e) {
        showStatus(e.message, true);
        setListError("Could not load data. Try Refresh.");
        if (/sign in/i.test(e.message)) checkSession();
      }
    }

    checkSession();
