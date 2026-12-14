import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Apply embedded layout from the URL using this external script (inline scripts are blocked by CSP).
if (new URLSearchParams(window.location.search).get("embedded") === "1") {
  document.documentElement.classList.add("embedded-admin");
}

    const SUPABASE_URL = "https://mfzdowwfbrwbnrliprsx.supabase.co";
    const FUNCTION_URL = `${SUPABASE_URL}/functions/v1/earntaka-admin-withdrawals`;
    const STORAGE_KEY = "earntaka_admin_anon_key";
    // Optional. Publishable key only, never service_role. Leave empty to use the key form.
    const DEFAULT_PUBLISHABLE_KEY = "sb_publishable_D7GQEVwNmheMQKLXeuMYVA_W7UniOta";

    const $ = (id) => document.getElementById(id);
    const num = (v) => Number(v) || 0;
    const COINS_PER_USD = 100;
    const coinsToCents = (coins) => Math.ceil(Math.max(0, num(coins)) * 100 / COINS_PER_USD);
    const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const fmt = (d) => (d ? new Date(d).toLocaleString() : "");

    let client = null;
    let clientKey = null;
    let authListenerSet = false;
    let currentAdminRole = null;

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

    const ROLE_TABS = {
      owner: ["t-overview","t-users","t-pending","t-offers","t-history","t-support","t-fees","t-providers","t-finance","t-rewards","t-security","t-notifications","t-team"],
      finance_manager: ["t-overview","t-pending","t-offers","t-history","t-fees","t-providers","t-finance","t-rewards"],
      support_agent: ["t-overview","t-users","t-support","t-notifications"],
      moderator: ["t-overview","t-users","t-offers","t-security"],
    };
    function applyRoleAccess(role) {
      currentAdminRole = role || "moderator";
      const allowed = new Set(ROLE_TABS[currentAdminRole] || ROLE_TABS.moderator);
      document.querySelectorAll(".tab-btn").forEach((button) => button.classList.toggle("hidden", !allowed.has(button.dataset.tab)));
      const teamForm = $("addAdminForm");
      if (teamForm) teamForm.classList.toggle("hidden", currentAdminRole !== "owner");
      const note = $("teamPermissionNote");
      if (note) note.textContent = currentAdminRole === "owner"
        ? "You are the Owner. You can add existing accounts, change administrator roles and revoke access. Keep at least one Owner."
        : "Your role is " + currentAdminRole.replaceAll("_", " ") + ". Only the Owner can manage team membership and roles.";
      const active = document.querySelector(".tab-btn.active");
      if (!active || !allowed.has(active.dataset.tab)) {
        const first = document.querySelector(".tab-btn:not(.hidden)");
        if (first) first.click();
      }
      // Open a deep-linked module only after server-verified role filtering.
      const requestedTab = new URLSearchParams(window.location.search).get("tab");
      const requestedButton = requestedTab && document.querySelector(`.tab-btn[data-tab="${CSS.escape(requestedTab)}"]`);
      if (requestedButton && allowed.has(requestedTab)) requestedButton.click();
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
        // Refresh notification read_at values whenever an administrator opens this tab.
        if (b.dataset.tab === "t-notifications") {
          const list = $("notificationsList");
          if (list) list.textContent = "Refreshing notification status…";
          loadWorkspaceData().catch((error) => {
            if (list) list.textContent = "Could not refresh notifications: " + error.message;
          });
        }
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
      if (session) {
        loadDashboard();
      }
    }

    /* ---------- Rendering ---------- */
    function setListError(msg) {
      ["pendingList", "offersList", "historyList", "ticketsList", "deletionsList", "feesList", "providersList", "securityEventsList", "auditLogsList", "notificationsList", "administratorsList"].forEach((id) => {
        $(id).textContent = msg;
      });
    }


    let cachedUsers = [];
    function renderUsers(list) {
      cachedUsers = Array.isArray(list) ? list : [];
      const query = ($("userSearch")?.value || "").trim().toLowerCase();
      const filtered = cachedUsers.filter((u) =>
        [u.display_name, u.email, u.id].some((v) => String(v || "").toLowerCase().includes(query))
      );
      $("userCount").textContent = query ? `${filtered.length} of ${cachedUsers.length} users` : `${cachedUsers.length} recent users`;
      const box = $("usersList");
      box.innerHTML = "";
      if (!filtered.length) {
        const empty = document.createElement("div");
        empty.className = "empty-state";
        empty.textContent = query ? "No users match this search." : "No registered users were returned.";
        box.appendChild(empty);
        return;
      }
      const head = document.createElement("div");
      head.className = "user-row user-head";
      head.innerHTML = "<span>Member</span><span>Email</span><span>Joined</span><span>Verification</span>";
      box.appendChild(head);
      filtered.forEach((u) => {
        const row = document.createElement("div");
        row.className = "user-row";
        const name = document.createElement("strong");
        name.textContent = u.display_name || (u.email ? u.email.split("@")[0] : "EarnTaka member");
        const id = document.createElement("div");
        id.className = "meta";
        id.textContent = String(u.id || "").slice(0, 12);
        const email = document.createElement("span");
        email.className = "user-email";
        email.textContent = u.email || "Email unavailable";
        const joined = document.createElement("span");
        joined.textContent = fmt(u.created_at) || "—";
        const verified = document.createElement("span");
        verified.className = "status-pill" + (u.email_confirmed_at ? "" : " unverified");
        verified.textContent = u.email_confirmed_at ? "Verified" : "Unverified";
        const member = document.createElement("div");
        member.append(name,id);
        row.append(member,email,joined,verified);
        box.appendChild(row);
      });
    }
    $("userSearch").addEventListener("input", () => renderUsers(cachedUsers));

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
        const grossCents = coinsToCents(w.coins);
        const netCents = coinsToCents(w.net_coins);
        const feeCents = Math.max(0, grossCents - netCents);
        el.innerHTML = `
          <div><strong>Litecoin (LTC)</strong> — ${num(w.coins)} coins (${usd(grossCents)}) · fee ${num(w.fee_coins)} coins (${usd(feeCents)}) · net ${num(w.net_coins)} coins (${usd(netCents)})</div>
          <div class="meta"><strong>User:</strong> ${esc(w.user_name)} (${esc(w.user_id)})</div>
          <div class="meta"><strong>Destination:</strong> ${esc(w.destination)}</div>
          <div class="meta"><strong>Requested:</strong> ${fmt(w.created_at)}</div>
          <div class="meta"><strong>Status:</strong> ${esc(String(w.status || "pending").toUpperCase())}${w.status === "approved" ? " · Cleared funds reserved — send LTC to the user, then confirm payment." : " · Awaiting funds approval."}</div>
          <div class="row-actions">
            <button class="btn-dark btn-sm details-btn" type="button">Review user &amp; offer history</button>
            ${w.status === "pending" ? '<button class="btn-green btn-sm approve-btn" type="button">Approve &amp; reserve funds</button>' : '<button class="btn-green btn-sm paid-btn" type="button">Confirm LTC payment</button>'}
            <button class="btn-danger btn-sm reject-btn" type="button">Reject with cause</button>
          </div>
          <div class="review-details meta" hidden></div>`;
        const details = el.querySelector(".review-details");
        el.querySelector(".details-btn").addEventListener("click", (e) => run(e.currentTarget, async () => {
          if (!details.hidden) { details.hidden = true; return; }
          const data = await api({ action: "withdrawal_details", withdrawal_id: w.id });
          const events = data.offer_events || [];
          const ledger = data.ledger_entries || [];
          const security = data.security_events || [];
          const eventRows = events.length ? events.map((ev) => {
            const p = ev.payload || {};
            const label = p.offer_name || p.offer || p.name || p.title || p.campaign_name || "Offer / survey completion";
            return `<div class="item"><strong>${esc(label)}</strong> — ${num(ev.coins)} coins<br><span class="meta">${esc(ev.provider)} · ${esc(ev.status)} · ${fmt(ev.created_at)} · Tx: ${esc(ev.provider_transaction_id)}</span></div>`;
          }).join("") : '<p class="meta">No linked provider completion records found.</p>';
          const ledgerRows = ledger.length ? ledger.map((l) => `<div class="meta">${esc(l.entry_type)} · ${num(l.coins)} coins · ${fmt(l.created_at)} · ${esc(l.description || "")}</div>`).join("") : '<p class="meta">No ledger entries found.</p>';
          const securityRows = security.length ? security.map((v) => `<div class="item"><strong>Observed IP:</strong> ${esc(v.observed_ip || "Unavailable")} · <strong>Country:</strong> ${esc(v.country_code || "Unknown")}<br><span class="meta">${esc(v.event_type)} · ${fmt(v.created_at)} · VPN/proxy: ${esc(v.vpn_proxy_status || "not checked")} · source: ${esc(v.ip_source || "unknown")}</span><br><span class="meta">${esc(v.user_agent || "")}</span></div>`).join("") : '<p class="meta">No security IP history has been recorded. No GPS data is collected; VPN status is not checked unless a verified reputation service is configured.</p>';
          const sharedIpCount = data.shared_ip_other_accounts === null ? "Unavailable" : num(data.shared_ip_other_accounts);
          const sharedIpLine = `<p class="meta">Other accounts observed from the same IP address: <strong>${sharedIpCount}</strong>. Shared household/mobile networks can be legitimate; this is a review signal, not proof of fraud.</p>`;
          details.innerHTML = `<hr><strong>Offer and survey history</strong>${eventRows}<strong>Wallet credits</strong>${ledgerRows}<strong>Security review (approximate IP data only)</strong>${sharedIpLine}${securityRows}`;
          details.hidden = false;
        }));
        if (w.status === "pending") {
          el.querySelector(".approve-btn").addEventListener("click", (e) => run(e.currentTarget, async () => {
            if (financeAvailableCents < coinsToCents(w.net_coins)) {
              throw new Error("Insufficient available cleared funds. This approval needs " + usd(coinsToCents(w.net_coins)) +
                ", but only " + usd(financeAvailableCents) + " is currently unreserved. Record a verified provider payment first.");
            }
            const ok = await askAction({
              title: "Approve withdrawal and reserve funds",
              text: "This reserves " + num(w.net_coins) + " coins (" + usd(coinsToCents(w.net_coins)) + ") from cleared provider payments. It does not send LTC. After approval, send LTC manually and then confirm payment.",
              noInput: true,
              okText: "Approve and reserve funds",
            });
            if (!ok) return;
            await api({ action: "approve", withdrawal_id: w.id });
            showStatus("Withdrawal approved. Cleared funds reserved. Send LTC, then confirm payment.");
            await loadDashboard();
          }));
        }
        el.querySelector(".paid-btn")?.addEventListener("click", (e) => run(e.currentTarget, async () => {
          const ref = await askAction({
            title: "Confirm payment",
            text: `Only confirm after you have sent the Litecoin equivalent of ${usd(coinsToCents(w.net_coins))} to this destination: ${w.destination}`,
            label: "Payment transaction reference (the user will see this)",
            validate: (v) => (v.length < 3 || v.length > 100 ? "Reference must be 3–100 characters." : null),
            okText: "Confirm payment",
          });
          if (ref === null) return;
          await api({ action: "mark_paid", withdrawal_id: w.id, payment_reference: ref });
          showStatus("LTC payment recorded. User notified.");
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
        const payload = ev.payload || {};
        const offerName = payload.offer_name || payload.offer || payload.name || payload.title || payload.campaign_name || "Offer / survey";
        el.innerHTML = `
          <div><strong>${esc(offerName)}</strong> · ${esc(ev.provider)} — +${num(ev.coins)} coins (${esc(ev.status)})</div>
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
        const grossCents = coinsToCents(w.coins);
        const netCents = coinsToCents(w.net_coins);
        const feeCents = Math.max(0, grossCents - netCents);
        el.innerHTML = `
          <div><strong>Litecoin (LTC)</strong> — ${num(w.coins)} coins (${usd(grossCents)}) · ${esc(String(w.status).toUpperCase())}</div>
          <div class="meta">User: ${esc(w.user_name)} | Fee: ${num(w.fee_coins)} coins (${usd(feeCents)}) | Net: ${num(w.net_coins)} coins (${usd(netCents)})` +
          `${w.admin_reference ? " | Ref: " + esc(w.admin_reference) : ""}` +
          `${w.rejection_reason ? " | Cause: " + esc(w.rejection_reason) : ""}` +
          `${w.paid_at ? " | Paid: " + esc(fmt(w.paid_at)) : ""}</div>`;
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
        if (d.status === "pending") {
          const actions = document.createElement("div");
          actions.className = "row-actions";
          const del = document.createElement("button");
          del.className = "btn-danger btn-sm";
          del.type = "button";
          del.textContent = "Approve & delete account";
          del.addEventListener("click", (e) => run(e.currentTarget, async () => {
            const ok = await askAction({
              title: "Permanently delete this account?",
              text: "This removes the user's authentication account and profile. Financial and provider audit rows are retained with the user link anonymized.",
              noInput: true, okText: "Delete account", danger: true,
            });
            if (!ok) return;
            const result = await api({ action: "delete_account", request_id: d.id });
            if (result.audit_logged) showStatus("Account deleted. Financial audit history retained in anonymized form.");
            else showStatus("Account deleted, but the audit record could not be saved. Check server logs.", true);
            await loadDashboard();
          }));
          actions.appendChild(del);
          el.appendChild(actions);
        }
        box.appendChild(el);
      });
    }

    let cachedProviders = [];
    function resetProviderForm() {
      $("providerForm").reset();
      $("providerOriginalId").value = "";
      $("providerIdInput").disabled = false;
      $("providerFormTitle").textContent = "Add an offerwall or survey provider";
      $("providerRateInput").value = "80";
      $("providerCurrencyInput").value = "USD";
      $("providerUserParamInput").value = "user_id";
      $("providerTransactionParamInput").value = "transaction_id";
      $("providerAmountParamInput").value = "amount";
      $("providerSignatureParamInput").value = "signature"; $("providerStatusParamInput").value = "status"; $("providerCurrencyParamInput").value = "currency";
      ["providerPublisherInput","providerApiBaseInput","providerOfferwallUrlInput","providerSurveyUrlInput","providerSignatureHeaderInput","providerAllowedIpsInput","providerApiKeyInput","providerApiSecretInput","providerSecretInput"].forEach(id => $(id).value = "");
      $("providerSignatureAlgorithmInput").value = "hmac_sha256"; $("providerSuccessValueInput").value = "1"; $("providerReversalValueInput").value = "-1"; $("providerMinRewardInput").value = "0"; $("providerMaxRewardInput").value = "0";
    }
    function fillFinanceProviderOptions(list) {
      ["accrualProvider","paymentProvider"].forEach(id => {
        const select = $(id), previous = select.value;
        select.innerHTML = "";
        const active = list.filter(p => p.enabled);
        if (!active.length) {
          const option = document.createElement("option"); option.value = ""; option.textContent = "No enabled providers"; select.appendChild(option);
        } else active.forEach(p => {
          const option = document.createElement("option"); option.value = p.provider; option.textContent = p.display_name; select.appendChild(option);
        });
        if (active.some(p => p.provider === previous)) select.value = previous;
      });
    }
    function renderProviders(list) {
      cachedProviders = Array.isArray(list) ? list : [];
      fillFinanceProviderOptions(cachedProviders);
      const box = $("providersList");
      box.innerHTML = "";
      if (!cachedProviders.length) {
        const empty = document.createElement("div"); empty.className = "empty-state";
        empty.textContent = "No offerwall providers configured. Add your first provider using the form above.";
        box.appendChild(empty); return;
      }
      cachedProviders.forEach(p => {
        const el = document.createElement("div"); el.className = "item";
        const details = document.createElement("div");
        details.innerHTML = '<strong>' + esc(p.display_name) + '</strong> · ' +
          (p.enabled ? '<span class="status-pill">ENABLED</span>' : '<span class="status-pill unverified">DISABLED</span>') +
          '<div class="meta">ID: ' + esc(p.provider) + ' · ' + esc(p.integration_type || "postback") +
          ' · ' + esc(p.currency || "USD") + ' · ' + esc(p.coins_per_unit || 80) + ' coins/unit</div>' +
          '<div class="meta">Website: ' + esc(p.website_url || "Not set") + '</div>' +
          '<div class="meta">Callback: ' + esc(p.provider === "timewall" ? "https://mfzdowwfbrwbnrliprsx.supabase.co/functions/v1/earntaka-timewall-postback" : (p.postback_url || "Generated after deployment")) + '</div>' +
          '<div class="meta">Credentials: ' + (p.has_credentials ? "Saved securely" : "Not configured") +
          ' · Signature mapping: ' + esc(p.signature_param || "Not set") + '</div>' +
          (p.provider === "timewall" ? '<div class="meta">TimeWall approval: ' + esc(((p.integration_config || {}).approval_status || "pending_approval").replaceAll("_", " ").toUpperCase()) + ' · Placement ID: ' + esc((p.integration_config || {}).publisher_id || "Not set") + '</div>' : '') +
          '<div class="meta">' + (p.provider === "ayetstudios" ? 'ayeT signed-query adapter: ' : p.provider === "timewall" ? 'TimeWall GET SHA-256 adapter: ' : 'Generic raw-body HMAC adapter: ') + ((p.integration_config || {}).adapter_ready === true ? (p.provider === "timewall" && (p.integration_config || {}).approval_status !== "approved" ? "CONFIGURED — PENDING APPROVAL" : "READY") : (p.provider === "ayetstudios" ? "NOT READY — requires Publisher API Key, exact security-hash header and externalIdentifier={user_id}" : p.provider === "timewall" ? "NOT READY — requires Placement ID, exact mappings and Postback Hash secret" : "NOT READY — requires USD, HMAC-SHA256, signature header, signing secret and {user_id} URL")) + '</div>' +
          '<div class="meta">' + esc(p.public_note || "") + '</div>';
        const actions = document.createElement("div"); actions.className = "row-actions";
        const edit = document.createElement("button"); edit.className = "btn-dark btn-sm"; edit.type = "button"; edit.textContent = "Edit configuration";
        edit.addEventListener("click", () => {
          $("providerOriginalId").value = p.provider;
          $("providerIdInput").value = p.provider; $("providerIdInput").disabled = true;
          $("providerNameInput").value = p.display_name || "";
          $("providerWebsiteInput").value = p.website_url || "";
          $("providerIntegrationInput").value = p.integration_type || "postback";
          $("providerCurrencyInput").value = p.currency || "USD";
          $("providerRateInput").value = String(p.coins_per_unit || 100);
          $("providerUserParamInput").value = p.user_id_param || "user_id";
          $("providerTransactionParamInput").value = p.transaction_id_param || "transaction_id";
          $("providerAmountParamInput").value = p.amount_param || "amount";
          $("providerSignatureParamInput").value = p.signature_param || "signature"; $("providerStatusParamInput").value = p.status_param || "status"; $("providerCurrencyParamInput").value = p.currency_param || "currency";
          const cfg = p.integration_config || {};
          $("providerPublisherInput").value = cfg.publisher_id || "";
          $("providerApprovalInput").value = cfg.approval_status || "pending_approval";
          $("providerApiBaseInput").value = cfg.api_base_url || "";
          $("providerOfferwallUrlInput").value = cfg.offerwall_url_template || "";
          $("providerSurveyUrlInput").value = cfg.survey_url_template || "";
          $("providerSignatureAlgorithmInput").value = cfg.signature_algorithm || "hmac_sha256";
          $("providerSignatureHeaderInput").value = cfg.signature_header || "";
          $("providerSuccessValueInput").value = cfg.success_value || "1";
          $("providerReversalValueInput").value = cfg.reversal_value || "-1";
          $("providerMinRewardInput").value = String(cfg.minimum_reward || 0);
          $("providerMaxRewardInput").value = String(cfg.maximum_reward || 0);
          $("providerAllowedIpsInput").value = (cfg.allowed_ips || []).join(", ");
          $("providerApiKeyInput").value = ""; $("providerApiSecretInput").value = "";
          $("providerSecretInput").value = "";
          $("providerNoteInput").value = p.public_note || "";
          $("providerFormTitle").textContent = "Edit " + p.display_name;
          $("providerForm").scrollIntoView({behavior:"smooth",block:"start"});
        });
        const toggle = document.createElement("button"); toggle.className = "btn-blue btn-sm"; toggle.type = "button"; toggle.textContent = p.enabled ? "Pause provider" : "Enable provider";
        toggle.addEventListener("click", e => run(e.currentTarget, async () => {
          const toggleGuidance = p.provider === "ayetstudios"
            ? "Enable only after ayeT approval and a successful signed conversion test. The Publisher API Key signs callbacks; the offerwall URL must pass externalIdentifier={user_id}. Reversal handling must also be tested."
            : p.provider === "timewall"
              ? "Enable only after TimeWall approves the placement, the Placement ID and Postback Hash secret are saved, and both a credit and chargeback test have been verified. The callback verifies SHA-256(userID + exact revenue text + secret)."
              : "Enable only after the provider has been approved and tested with the documented raw-body HMAC-SHA256 callback contract. This generic adapter cannot support other signature schemes or provider-specific API protocols.";
          const ok = await askAction({title:(p.enabled?"Pause ":"Enable ")+p.display_name+"?",text:toggleGuidance,noInput:true,okText:p.enabled?"Pause":"Enable",danger:p.enabled});
          if (!ok) return;
          await api({action:"update_provider_setting",operation:"toggle",provider:p.provider,enabled:!p.enabled});
          showStatus("Provider status updated."); await loadDashboard();
        }));
        const remove = document.createElement("button"); remove.className = "btn-danger btn-sm"; remove.type = "button"; remove.textContent = "Remove";
        remove.addEventListener("click", e => run(e.currentTarget, async () => {
          const ok = await askAction({title:"Remove "+p.display_name+"?",text:"The provider profile will be removed. Financial and offer event history is retained.",noInput:true,okText:"Remove provider",danger:true});
          if (!ok) return;
          await api({action:"update_provider_setting",operation:"delete",provider:p.provider});
          showStatus("Provider removed."); await loadDashboard();
        }));
        actions.append(edit,toggle,remove); el.append(details,actions); box.appendChild(el);
      });
    }
    $("providerForm").addEventListener("submit", e => {
      e.preventDefault();
      run(e.submitter || e.currentTarget.querySelector("button[type=submit]"), async () => {
        const original = $("providerOriginalId").value;
        const payload = {
          action:"update_provider_setting", operation: original ? "update" : "create",
          provider:$("providerIdInput").value.trim().toLowerCase(),
          display_name:$("providerNameInput").value.trim(),
          website_url:$("providerWebsiteInput").value.trim(),
          integration_type:$("providerIntegrationInput").value,
          currency:$("providerCurrencyInput").value.trim().toUpperCase(),
          coins_per_unit:Number($("providerRateInput").value),
          user_id_param:$("providerUserParamInput").value.trim(),
          transaction_id_param:$("providerTransactionParamInput").value.trim(),
          amount_param:$("providerAmountParamInput").value.trim(),
          signature_param:$("providerSignatureParamInput").value.trim(), status_param:$("providerStatusParamInput").value.trim(), currency_param:$("providerCurrencyParamInput").value.trim(),
          public_note:$("providerNoteInput").value.trim(),
          integration_config:{publisher_id:$("providerPublisherInput").value.trim(),approval_status:$("providerApprovalInput").value,api_base_url:$("providerApiBaseInput").value.trim(),offerwall_url_template:$("providerOfferwallUrlInput").value.trim(),survey_url_template:$("providerSurveyUrlInput").value.trim(),signature_algorithm:$("providerSignatureAlgorithmInput").value,signature_header:$("providerSignatureHeaderInput").value.trim(),success_value:$("providerSuccessValueInput").value.trim(),reversal_value:$("providerReversalValueInput").value.trim(),minimum_reward:Number($("providerMinRewardInput").value),maximum_reward:Number($("providerMaxRewardInput").value),allowed_ips:$("providerAllowedIpsInput").value.split(",").map(v=>v.trim()).filter(Boolean)},
          credentials:Object.fromEntries([["api_key",$("providerApiKeyInput").value],["api_secret",$("providerApiSecretInput").value],["postback_secret",$("providerSecretInput").value]].filter(([,v])=>v))
        };
        await api(payload); resetProviderForm();
        showStatus(original ? "Provider configuration saved." : "Provider added. It remains disabled until integration testing is complete.");
        await loadDashboard();
      });
    });
    $("providerCancelEdit").addEventListener("click", resetProviderForm);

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
              <span class="meta-pill">Only user payout method</span>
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
        box.appendChild(el);
      });
    }


    let financeAvailableCents = 0;
    let financeHistoryCache = [];
    const usd = (cents) => (Number(cents || 0) / 100).toLocaleString(undefined, { style: "currency", currency: "USD" });
    function renderFinance(finance) {
      financeAvailableCents = Number(finance.available_funds_cents || 0);
      const metrics = [
        ["Provider revenue accrued", usd(finance.provider_accrued_cents)],
        ["Pending revenue (not cash)", usd(finance.pending_revenue_cents)],
        ["Provider payments received", usd(finance.provider_received_cents)],
        ["Available cleared funds", usd(finance.available_funds_cents)],
        ["Reserved for approved withdrawals", usd(finance.reserved_withdrawal_funds_cents)],
        ["User payable balance", usd(finance.user_payable_cents)],
        ["Surplus before operating costs", usd(finance.business_revenue_cents)],
        ["Unverified provider receipts", usd(finance.unverified_provider_payments_cents)],
        ["Funding shortfall (if any)", usd(finance.funding_shortfall_cents)],
        ["Gross margin after rewards", usd(finance.gross_margin_cents)],
        ["Gross margin percentage", finance.gross_margin_percent == null ? "—" : Number(finance.gross_margin_percent).toFixed(2) + "%"],
        ["Rewards issued (USD equivalent)", usd(finance.reward_issued_cents)],
        ["Total LTC payouts", usd(finance.total_user_payouts_cents)]
      ];
      $("financeSummary").innerHTML = metrics.map(([label, value]) =>
        '<div class="stat-box"><strong>' + esc(value) + '</strong><span>' + esc(label) + '</span></div>'
      ).join("");
      const providers = finance.provider_balances || [];
      $("providerBalances").innerHTML = providers.length ? providers.map(p =>
        '<div class="meta" style="padding:8px 0;border-bottom:1px solid #e8edf4;"><strong>' + esc(p.provider) +
        '</strong> · Accrued ' + usd(p.accrued_cents) + ' · Received ' + usd(p.received_cents) +
        ' · Still owed ' + usd(p.pending_cents) + '</div>'
      ).join("") : "No provider revenue has been recorded yet.";
      financeHistoryCache = finance.history || [];
      renderFinanceHistory();
    }
    function renderFinanceHistory() {
      const from = $("financeFromDate")?.value || "";
      const to = $("financeToDate")?.value || "";
      const history = financeHistoryCache.filter(t => {
        const day = String(t.created_at || "").slice(0,10);
        return (!from || day >= from) && (!to || day <= to);
      });
      const owner = currentAdminRole === "owner";
      $("financeHistory").innerHTML = history.length ? history.map(t => {
        const labels = {provider_accrual:"Pending provider revenue",provider_reversal:"Provider revenue reversed",provider_payment:"Provider payment received",user_payout:"User LTC payout"};
        const label = labels[t.transaction_type] || t.transaction_type;
        return '<div class="meta" style="padding:8px 0;border-bottom:1px solid #e8edf4;"><strong>' +
          esc(label) + '</strong> · ' + usd(t.amount_cents) + ' · ' + esc(t.provider || "EarnTaka") +
          ' · ' + esc(t.provider_reference || t.reference_id || "") +
          (t.payment_method ? ' · via ' + esc(t.payment_method) : '') +
          (t.transaction_type === "provider_payment" ? ' · Status: <strong>' + esc(t.verification_status || "pending") + '</strong>' : '') +
          '<br>' + esc(t.notes || "") + ' · ' + fmt(t.received_at || t.created_at) +
          (owner && t.transaction_type === "provider_payment" && t.verification_status === "pending" ?
            '<div class="row-actions"><button class="btn-green btn-sm" data-finance-decision="verified" data-finance-id="' + esc(t.id) + '">Verify receipt</button><button class="btn-danger btn-sm" data-finance-decision="rejected" data-finance-id="' + esc(t.id) + '">Reject receipt</button></div>' : '') + '</div>';
      }).join("") : "No financial transactions recorded yet.";
    }
    async function recordFinance(form, type) {
      const prefix = type === "provider_accrual" ? "accrual" : "payment";
      const amount = Number($(prefix + "Amount").value);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) throw new Error("Enter a valid USD amount.");
      const cents = Math.round(amount * 100);
      if (!Number.isSafeInteger(cents) || cents < 1) throw new Error("Enter a valid amount to the nearest cent.");
      const provider = ($(prefix + "ProviderOther")?.value || "").trim() || $(prefix + "Provider").value;
      if (provider.length < 2 || provider.length > 40) throw new Error("Enter a provider name or choose a configured provider (2–40 characters).");
      const reference = $(prefix + "Reference").value.trim();
      const notes = $(prefix + "Notes").value.trim();
      const paymentMethod = type === "provider_payment" ? $("paymentMethod").value.trim() : "";
      await api({ action:"record_finance_transaction", transaction_type:type, provider, amount_cents:cents, provider_reference:reference, payment_method:paymentMethod, notes });
      form.reset();
      showStatus(type === "provider_accrual" ? "Pending provider revenue recorded. It is not available for payouts." : "Provider receipt recorded as pending verification; it does not increase available funds yet.");
      await loadDashboard();
    }
    $("financeAccrualForm").addEventListener("submit", (e) => {
      e.preventDefault();
      run(e.submitter || e.currentTarget.querySelector("button"), async () => recordFinance(e.currentTarget, "provider_accrual"));
    });
    $("financePaymentForm").addEventListener("submit", (e) => {
      e.preventDefault();
      run(e.submitter || e.currentTarget.querySelector("button"), async () => recordFinance(e.currentTarget, "provider_payment"));
    });

    $("financeHistory").addEventListener("click", (event) => {
      const button = event.target.closest("[data-finance-decision]");
      if (!button || currentAdminRole !== "owner") return;
      run(button, async () => {
        const decision = button.dataset.financeDecision;
        let reason = "";
        if (decision === "rejected") {
          const answer = await askAction({ title:"Reject provider receipt?", text:"This receipt will remain excluded from cleared funds. Enter a short reason.", label:"Rejection reason", okText:"Reject receipt", danger:true });
          if (answer === null) return;
          reason = String(answer || "").trim();
          if (reason.length < 3) throw new Error("A rejection reason of at least 3 characters is required.");
        } else {
          const ok = await askAction({ title:"Verify provider receipt?", text:"Verify only after matching the amount and reference against the bank, wallet or provider statement.", noInput:true, okText:"Verify receipt" });
          if (!ok) return;
        }
        await api({ action:"verify_provider_payment", transaction_id:button.dataset.financeId, decision, reason });
        showStatus(decision === "verified" ? "Provider receipt verified and included in cleared funds." : "Provider receipt rejected; it remains excluded from cleared funds.");
        await loadDashboard();
      });
    });
    ["financeFromDate","financeToDate"].forEach(id => $(id)?.addEventListener("change", renderFinanceHistory));
    $("financeClearDates")?.addEventListener("click", () => {
      $("financeFromDate").value = ""; $("financeToDate").value = ""; renderFinanceHistory();
    });
    $("financeExportCsv")?.addEventListener("click", () => {
      const from = $("financeFromDate").value, to = $("financeToDate").value;
      const rows = financeHistoryCache.filter(t => {
        const day = String(t.created_at || "").slice(0,10);
        return (!from || day >= from) && (!to || day <= to);
      });
      const columns = ["created_at","transaction_type","provider","amount_cents","currency","provider_reference","payment_method","verification_status","received_at","verified_at","notes"];
      const csv = [columns.join(","), ...rows.map(row => columns.map(key => {
        const value = row[key] == null ? "" : String(row[key]);
        return '"' + value.replace(/"/g,'""') + '"';
      }).join(","))].join("\r\n");
      const blob = new Blob([csv], {type:"text/csv;charset=utf-8"});
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a"); link.href = url; link.download = "earntaka-finance-history.csv";
      document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
    });


    function renderSecurityWorkspace(data) {
      const security = data.security_events || [];
      const audit = data.audit_logs || [];
      const flagged = security.filter(e => ["review", "high_risk"].includes(e.vpn_proxy_status));
      const usersSeen = new Set(security.map(e => e.user_id).filter(Boolean)).size;
      $("securityMetrics").innerHTML = [
        ["Recorded security events", security.length],
        ["Review / high-risk signals", flagged.length],
        ["Accounts represented", usersSeen],
        ["Admin actions logged", audit.length],
      ].map(([label, value]) => '<div class="workspace-metric"><strong>' + esc(value) + '</strong><span>' + esc(label) + '</span></div>').join("");
      $("securityEventsList").innerHTML = security.length ? security.map(e => {
        const risk = e.vpn_proxy_status || "not_checked";
        const pill = risk === "high_risk" ? "pill-warning" : (risk === "review" ? "pill-warning" : "pill-neutral");
        return '<div class="log-row"><div class="log-title">' + esc(e.event_type) +
          ' <span class="status-pill ' + pill + '">' + esc(risk.replace("_", " ")) + '</span></div>' +
          '<div class="log-meta">User: ' + esc(e.user_id || "Unknown") + ' · IP: ' + esc(e.observed_ip || "Unavailable") +
          ' · Country: ' + esc(e.country_code || "Unknown") + ' · ' + esc(fmt(e.created_at)) + '</div>' +
          '<div class="log-meta">Source: ' + esc(e.ip_source || "unknown") + ' · ' + esc(e.user_agent || "No user agent recorded") + '</div></div>';
      }).join("") : '<div class="empty-state">No security events have been recorded yet.</div>';
      $("auditLogsList").innerHTML = audit.length ? audit.map(e =>
        '<div class="log-row"><div class="log-title">' + esc(e.action) + '</div>' +
        '<div class="log-meta">Admin: ' + esc(e.admin_user_id || "System") + ' · Target: ' + esc(e.target_user_id || "—") +
        ' · ' + esc(fmt(e.created_at)) + '</div><div class="log-meta">' + esc(JSON.stringify(e.details || {})) + '</div></div>'
      ).join("") : '<div class="empty-state">No administrator audit entries yet.</div>';
    }

    function renderNotificationWorkspace(data) {
      const items = data.user_notifications || [];
      const unread = items.filter(n => !n.read_at).length;
      $("notificationMetrics").innerHTML = [
        ["Recent notifications", items.length],
        ["Unread at query time", unread],
      ].map(([label, value]) => '<div class="workspace-metric"><strong>' + esc(value) + '</strong><span>' + esc(label) + '</span></div>').join("");
      $("notificationsList").innerHTML = items.length ? items.map(n =>
        '<div class="log-row"><div class="log-title">' + esc(n.title) +
        ' <span class="status-pill ' + (n.read_at ? "pill-neutral" : "pill-success") + '">' + (n.read_at ? "Read" : "Unread") + '</span></div>' +
        '<div>' + esc(n.body) + '</div><div class="log-meta">Type: ' + esc(n.notification_type) +
        ' · User: ' + esc(n.user_id) + ' · ' + esc(fmt(n.created_at)) + '</div></div>'
      ).join("") : '<div class="empty-state">No in-app notifications have been issued yet.</div>';
    }

    function renderAdministrators(data) {
      const admins = data.administrators || [];
      const owner = currentAdminRole === "owner";
      const labels = { owner:"Owner", finance_manager:"Finance Manager", support_agent:"Support Agent", moderator:"Moderator" };
      $("administratorsList").innerHTML = admins.length ? admins.map(a =>
        '<div class="log-row"><div class="log-title">' + esc(a.email || a.user_id) +
        (a.current_admin ? ' <span class="status-pill pill-success">Current session</span>' : '') + '</div>' +
        '<div class="log-meta">Role: <strong>' + esc(labels[a.role] || a.role || "Moderator") + '</strong> · Added: ' + esc(fmt(a.created_at)) +
        ' · Last sign-in: ' + esc(fmt(a.last_sign_in_at) || "Not available") + '</div>' +
        (owner && !a.current_admin ? '<div class="row-actions"><select id="role-' + esc(a.user_id) + '" aria-label="Role for ' + esc(a.email || a.user_id) + '" style="padding:8px;border:1px solid #dbe3ed;border-radius:9px;background:#fff;color:#142033;"><option value="owner" ' + (a.role==="owner"?"selected":"") + '>Owner</option><option value="finance_manager" ' + (a.role==="finance_manager"?"selected":"") + '>Finance Manager</option><option value="support_agent" ' + (a.role==="support_agent"?"selected":"") + '>Support Agent</option><option value="moderator" ' + (a.role==="moderator"?"selected":"") + '>Moderator</option></select><button class="btn-blue btn-sm" data-team-action="update_role" data-user-id="' + esc(a.user_id) + '">Save role</button><button class="btn-danger btn-sm" data-team-action="remove" data-user-id="' + esc(a.user_id) + '">Remove access</button></div>' : '') +
        '</div>'
      ).join("") : '<div class="empty-state">No administrator memberships found.</div>';
    }

    async function loadWorkspaceData() {
      const data = await api({ action: "admin_workspace_data" });
      if (data.current_admin_role) applyRoleAccess(data.current_admin_role);
      renderSecurityWorkspace(data);
      renderNotificationWorkspace(data);
      renderAdministrators(data);
    }

    $("addAdminForm")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      run(form.querySelector("button"), async () => {
        await api({ action:"admin_manage_team", operation:"add", email:$("adminEmailInput").value.trim(), role:$("adminRoleInput").value });
        form.reset();
        showStatus("Administrator added. They can sign in with their existing EarnTaka account.");
        await loadWorkspaceData();
      });
    });

    $("administratorsList")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-team-action]");
      if (!button) return;
      run(button, async () => {
        const userId = button.dataset.userId;
        const operation = button.dataset.teamAction;
        if (operation === "remove") {
          const ok = await askAction({ title:"Remove administrator access?", text:"This person will lose access to the EarnTaka admin panel. Their user account will not be deleted.", noInput:true, okText:"Remove access", danger:true });
          if (!ok) return;
          await api({ action:"admin_manage_team", operation:"remove", user_id:userId });
          showStatus("Administrator access removed.");
        } else {
          const role = $("role-" + userId)?.value;
          await api({ action:"admin_manage_team", operation:"update_role", user_id:userId, role });
          showStatus("Administrator role updated.");
        }
        await loadWorkspaceData();
      });
    });
    $("workspaceRefreshBtn")?.addEventListener("click", (e) => run(e.currentTarget, loadWorkspaceData));
    $("notificationsRefreshBtn")?.addEventListener("click", (e) => run(e.currentTarget, async () => {
      $("notificationsList").textContent = "Refreshing notification status…";
      await loadWorkspaceData();
      showStatus("Notification activity refreshed.");
    }));


    let rewardCampaignCache = [];
    function renderRewardAdmin(data) {
      rewardCampaignCache = Array.isArray(data.campaigns) ? data.campaigns : [];
      const budget = data.budget || {};
      $("rewardBudgetPercent").value = Number(budget.budget_percent ?? 15);
      $("rewardMonthlyCap").value = budget.monthly_cap_cents == null ? "" : (Number(budget.monthly_cap_cents) / 100).toFixed(2);
      $("rewardCampaignsAdmin").innerHTML = rewardCampaignCache.length ? rewardCampaignCache.map(c => {
        return '<div class="log-row"><div class="log-title">' + esc(c.name) + ' ' +
          (c.enabled ? '<span class="status-pill pill-success">Enabled</span>' : '<span class="status-pill">Disabled</span>') + '</div>' +
          '<div class="log-meta">Offer threshold: ' + usd(c.min_offer_value_cents) + ' · Bonus: ' + Number(c.reward_coins) + ' coins · Monthly campaign cap: ' +
          (c.max_budget_cents == null ? 'No separate cap' : usd(c.max_budget_cents)) + '</div>' +
          '<div class="row-actions"><button class="btn-dark btn-sm" type="button" data-reward-edit="' + esc(c.id) + '">Edit</button>' +
          '<button class="' + (c.enabled ? 'btn-danger' : 'btn-green') + ' btn-sm" type="button" data-reward-toggle="' + esc(c.id) + '">' +
          (c.enabled ? 'Disable campaign' : 'Enable campaign') + '</button></div></div>';
      }).join("") : '<div class="empty-state">No reward campaigns configured yet.</div>';
      const claims = Array.isArray(data.claims) ? data.claims : [];
      $("rewardClaimsAdmin").innerHTML = claims.length ? claims.map(c =>
        '<div class="log-row"><div class="log-title">' + esc(c.provider) + ' · User ' + esc(c.user_id) + '</div>' +
        '<div class="log-meta">Offer value: ' + usd(c.offer_value_cents) + ' · Bonus: ' + Number(c.reward_coins) +
        ' coins · Status: <strong>' + esc(c.status) + '</strong> · ' + esc(fmt(c.created_at)) + '</div></div>'
      ).join("") : '<div class="empty-state">No reward claims have been created yet.</div>';
    }
    async function loadRewardAdmin() {
      const data = await api({action:"get_reward_admin"});
      renderRewardAdmin(data);
    }
    $("rewardBudgetForm").addEventListener("submit", (event) => {
      event.preventDefault();
      run(event.submitter || event.currentTarget.querySelector("button"), async () => {
        const percent = Number($("rewardBudgetPercent").value);
        const capValue = $("rewardMonthlyCap").value.trim();
        const cap = capValue === "" ? null : Math.round(Number(capValue) * 100);
        await api({action:"update_reward_budget",budget_percent:percent,monthly_cap_cents:cap});
        showStatus("Reward budget settings saved.");
        await loadRewardAdmin();
      });
    });
    $("rewardCampaignForm").addEventListener("submit", (event) => {
      event.preventDefault();
      run(event.submitter || event.currentTarget.querySelector("button"), async () => {
        const threshold = Math.round(Number($("rewardThresholdUsd").value) * 100);
        const rewardCoins = Number($("rewardCoinsInput").value);
        const capValue = $("rewardCampaignCapUsd").value.trim();
        const cap = capValue === "" ? null : Math.round(Number(capValue) * 100);
        await api({
          action:"save_reward_campaign",
          campaign_id:$("rewardCampaignId").value || null,
          name:$("rewardCampaignName").value.trim(),
          min_offer_value_cents:threshold,
          reward_coins:rewardCoins,
          max_budget_cents:cap,
          enabled:$("rewardCampaignEnabled").checked
        });
        event.currentTarget.reset();
        $("rewardCampaignId").value = "";
        $("rewardCampaignFormTitle").textContent = "Create a reward campaign";
        showStatus("Reward campaign saved.");
        await loadRewardAdmin();
      });
    });
    $("rewardCampaignsAdmin").addEventListener("click", (event) => {
      const edit = event.target.closest("[data-reward-edit]");
      const toggle = event.target.closest("[data-reward-toggle]");
      if (!edit && !toggle) return;
      const campaign = rewardCampaignCache.find(c => c.id === (edit || toggle).dataset.rewardEdit || c.id === (edit || toggle).dataset.rewardToggle);
      if (!campaign) return;
      if (edit) {
        $("rewardCampaignId").value = campaign.id;
        $("rewardCampaignName").value = campaign.name;
        $("rewardThresholdUsd").value = (Number(campaign.min_offer_value_cents) / 100).toFixed(2);
        $("rewardCoinsInput").value = campaign.reward_coins;
        $("rewardCampaignCapUsd").value = campaign.max_budget_cents == null ? "" : (Number(campaign.max_budget_cents) / 100).toFixed(2);
        $("rewardCampaignEnabled").checked = !!campaign.enabled;
        $("rewardCampaignFormTitle").textContent = "Edit reward campaign";
        $("rewardCampaignName").focus();
        return;
      }
      run(toggle, async () => {
        await api({
          action:"save_reward_campaign",campaign_id:campaign.id,name:campaign.name,
          min_offer_value_cents:Number(campaign.min_offer_value_cents),reward_coins:Number(campaign.reward_coins),
          max_budget_cents:campaign.max_budget_cents == null ? null : Number(campaign.max_budget_cents),
          enabled:!campaign.enabled
        });
        showStatus(campaign.enabled ? "Reward campaign disabled." : "Reward campaign enabled.");
        await loadRewardAdmin();
      });
    });
    $("rewardCampaignResetBtn").addEventListener("click", () => {
      $("rewardCampaignForm").reset();
      $("rewardCampaignId").value = "";
      $("rewardCampaignFormTitle").textContent = "Create a reward campaign";
    });
    $("rewardAdminRefreshBtn").addEventListener("click", (event) => run(event.currentTarget, loadRewardAdmin));

    async function loadDashboard() {
      try {
        const data = await api({ action: "dashboard_overview" });
        if (data.current_admin_role) applyRoleAccess(data.current_admin_role);
        renderStats(data.stats || {});
        renderUsers(data.users || []);
        renderPending(data.pending_withdrawals || []);
        renderOffers(data.provider_events || []);
        renderHistory(data.all_withdrawals || []);
        renderTickets(data.support_tickets || []);
        renderDeletions(data.deletion_requests || []);
        renderFees(data.fee_config || []);
        renderProviders(data.providers || []);
        renderFinance(data.finance || {});
        if (currentAdminRole === "owner" || currentAdminRole === "finance_manager") {
          try { await loadRewardAdmin(); } catch (rewardError) { $("rewardCampaignsAdmin").textContent = rewardError.message; }
        }
        try { await loadWorkspaceData(); } catch (workspaceError) {
          ["securityEventsList", "auditLogsList", "notificationsList", "administratorsList"].forEach(id => { $(id).textContent = workspaceError.message; });
        }
      } catch (e) {
        showStatus(e.message, true);
        setListError("Could not load data. Try Refresh.");
        if (/sign in/i.test(e.message)) checkSession();
      }
    }

    checkSession();
