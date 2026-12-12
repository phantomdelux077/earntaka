import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

    /* ---------- Configuration: edit only here ---------- */
    const CONFIG = {
      SUPABASE_URL: "https://mfzdowwfbrwbnrliprsx.supabase.co",
      // Publishable key only. Never put a service_role or secret key in this file.
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_D7GQEVwNmheMQKLXeuMYVA_W7UniOta",
      SUPPORT_EMAIL: "support.earntaka@gmail.com",
      MIN_WITHDRAW_COINS: 50,
      COINS_PER_USD: 100,
      LEDGER_LIMIT: 1000,
    };

    const supabase = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_PUBLISHABLE_KEY);

    /* ---------- Helpers ---------- */
    const $ = (id) => document.getElementById(id);
    const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const num = (v) => Number(v) || 0;
    const fmtDate = (d) => (d ? new Date(d).toLocaleString() : "");
    const coinsToUsd = (c) => (num(c) / CONFIG.COINS_PER_USD).toFixed(2);
    const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
    const isValidName = (v) => v.length >= 2 && v.length <= 30 && /^[\p{L}\p{N} ._-]+$/u.test(v);

    const state = {
      balance: 0,
      fees: new Map(),
      ledger: [],
      rewardCampaigns: [],
      rewardClaims: [],
      withdrawals: [],
      tickets: [],
      notifications: [],
      deletion: null,
      profile: null,
      avatarUrl: null,
      avatarRetryPath: null,
      recentOffers: [],
      email: "",
      userId: null,
      authMode: "login",
      lastLedgerKey: null,
      withdrawKey: null,
      securityEventRecorded: false,
      liveActivityLoaded: false,
      offerwalls: [],
      surveyProviders: [],
      offerwallError: null,
      notificationsChannel: null,
      chatChannel: null,
      chatMessages: [],
      presentationSettings: { announcement_text: '', announcement_color: '#16a34a', announcement_active: false, ticker_speed_ms: 28000, live_activity_enabled: true },
    };

    function setBusy(btn, busy, label = "Please wait…") {
      if (!btn) return;
      if (busy) {
        btn.dataset.label = btn.dataset.label || btn.textContent;
        btn.textContent = label;
        btn.disabled = true;
      } else {
        btn.textContent = btn.dataset.label || btn.textContent;
        btn.disabled = false;
      }
    }

    let toastTimer;
    function showToast(msg, isErr = false) {
      const t = $("globalToast");
      t.textContent = msg;
      t.className = "toast " + (isErr ? "err" : "ok");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => t.classList.add("hidden"), 5000);
    }

    function modalMsg(msg, isErr = true) {
      const t = $("modalToast");
      t.textContent = msg;
      t.className = "toast " + (isErr ? "err" : "ok");
    }

    /* ---------- Navigation ---------- */
    const VIEW_ROUTES = Object.freeze({
      "view-earn": "/earn",
      "view-cashout": "/cashout",
      "view-chat": "/chat",
      "view-profile": "/profile",
      "view-notifications": "/notifications",
      "view-rewards": "/rewards",
      "view-menu": "/menu",
    });
    const ROUTE_VIEWS = Object.fromEntries(Object.entries(VIEW_ROUTES).map(([view, path]) => [path, view]));

    function viewFromLocation() {
      const path = window.location.pathname.replace(/\/+$/, "") || "/";
      return ROUTE_VIEWS[path] || "view-earn";
    }

    function switchView(viewId, anchor, options = {}) {
      if (!VIEW_ROUTES[viewId]) return;
      document.querySelectorAll(".tab-view").forEach((v) => v.classList.toggle("hidden", v.id !== viewId));
      document.querySelectorAll(".bnav-btn, .rail-btn").forEach((b) => {
        const on = b.dataset.view === viewId;
        b.classList.toggle("active", on);
        if (on) b.setAttribute("aria-current", "page");
        else b.removeAttribute("aria-current");
      });
      if (options.updateUrl !== false) {
        const nextUrl = VIEW_ROUTES[viewId];
        if (window.location.pathname !== nextUrl) window.history.pushState({ viewId }, "", nextUrl);
      }
      const target = anchor ? $(anchor) : null;
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      else if (options.scroll !== false) window.scrollTo({ top: 0, behavior: "smooth" });
    }

    window.addEventListener("popstate", () => {
      switchView(viewFromLocation(), null, { updateUrl: false });
    });
    switchView(viewFromLocation(), null, { updateUrl: false, scroll: false });

    document.addEventListener("click", (e) => {
      const nav = e.target.closest("[data-view]");
      if (nav) {
        e.preventDefault();
        switchView(nav.dataset.view, nav.dataset.anchor);
        return;
      }
      const auth = e.target.closest("[data-auth]");
      if (auth) openAuth(auth.dataset.auth);
    });

    document.querySelectorAll("[data-support-email]").forEach((a) => {
      a.href = `mailto:${CONFIG.SUPPORT_EMAIL}`;
      if (!a.textContent.trim()) a.textContent = CONFIG.SUPPORT_EMAIL;
    });

    /* ---------- Auth modal ---------- */
    const authModal = $("authModal");
    let lastFocus = null;

    function openAuth(mode) {
      state.authMode = mode;
      lastFocus = document.activeElement;
      $("modalToast").classList.add("hidden");
      const isSignup = mode === "signup";
      $("segLoginBtn").classList.toggle("active", !isSignup);
      $("segSignupBtn").classList.toggle("active", isSignup);
      $("modalHeading").textContent = isSignup ? "Create your account" : "Welcome back";
      $("modalSub").textContent = isSignup ? "Join EarnTaka (18+) and track verified rewards." : "Sign in to continue earning with EarnTaka.";
      $("nameGroup").classList.toggle("hidden", !isSignup);
      $("termsGroup").classList.toggle("hidden", !isSignup);
      $("forgotRow").classList.toggle("hidden", isSignup);
      $("authPassword").autocomplete = isSignup ? "new-password" : "current-password";
      $("authSubmitBtn").textContent = isSignup ? "Create My Account" : "Sign In Securely";
      authModal.classList.remove("hidden");
      $("authEmail").focus();
    }

    function closeAuth() {
      authModal.classList.add("hidden");
      if (lastFocus) lastFocus.focus();
    }

    $("loginOpenBtn").addEventListener("click", () => openAuth("login"));
    $("signupOpenBtn").addEventListener("click", () => openAuth("signup"));
    $("segLoginBtn").addEventListener("click", () => openAuth("login"));
    $("segSignupBtn").addEventListener("click", () => openAuth("signup"));
    $("closeAuthBtn").addEventListener("click", closeAuth);
    authModal.addEventListener("click", (e) => { if (e.target === authModal) closeAuth(); });
    const authIntent = new URLSearchParams(window.location.search).get("auth");
    if (authIntent === "signup" || authIntent === "login") openAuth(authIntent);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !authModal.classList.contains("hidden")) closeAuth();
    });

    $("randomNameBtn").addEventListener("click", () => {
      const names = ["Rafi", "Tamim", "Nabil", "Ayan", "Zayn", "Sami", "Tarek"];
      $("authName").value = names[Math.floor(Math.random() * names.length)] + Math.floor(10 + Math.random() * 89);
    });

    $("togglePassBtn").addEventListener("click", () => {
      const p = $("authPassword");
      p.type = p.type === "password" ? "text" : "password";
    });

    $("forgotBtn").addEventListener("click", async (e) => {
      const email = $("authEmail").value.trim();
      if (!isEmail(email)) return modalMsg("Enter a valid email address first.");
      setBusy(e.currentTarget, true, "Sending…");
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
      setBusy(e.currentTarget, false);
      // Same message whether or not the account exists, so the form cannot be used to find accounts.
      if (error) modalMsg("Could not send the reset email. Please try again shortly.");
      else modalMsg("If an account exists for this email, a reset link has been sent.", false);
    });

    $("authForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("authSubmitBtn");
      const email = $("authEmail").value.trim().toLowerCase();
      const password = $("authPassword").value;

      if (!isEmail(email)) return modalMsg("Please enter a valid email address.");
      if (password.length < 8) return modalMsg("Password must be at least 8 characters.");

      if (state.authMode === "signup") {
        const name = $("authName").value.trim();
        if (name && !isValidName(name)) return modalMsg("Display name must be 2–30 characters: letters, numbers, spaces, dots, dashes or underscores.");
        if (!$("ageCheck").checked) return modalMsg("You must confirm you are 18+ and accept the Terms.");

        setBusy(btn, true, "Creating account…");
        let signupCountry = null;
        try {
          const countryResponse = await fetch("/api/country", { cache: "no-store" });
          if (countryResponse.ok) {
            const countryData = await countryResponse.json();
            const candidate = String(countryData.country_code || "").toUpperCase();
            if (/^[A-Z]{2}$/.test(candidate) && candidate !== "XX" && candidate !== "T1") signupCountry = candidate;
          }
        } catch {
          // Country is optional; account creation must still work if geolocation is unavailable.
        }
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { name, signup_country: signupCountry }, emailRedirectTo: window.location.origin },
        });
        setBusy(btn, false);
        if (error) return modalMsg(error.message);
        // Supabase returns no identities when the email is already registered.
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          return modalMsg("An account with this email already exists. Please sign in.");
        }
        $("authPassword").value = "";
        return modalMsg("Account created! Check your email to confirm, then sign in.", false);
      }

      setBusy(btn, true, "Signing in…");
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      setBusy(btn, false);
      if (error) return modalMsg(error.message);
      $("authPassword").value = "";
      closeAuth();
      showToast("Signed in!");
    });

    /* ---------- Coin sound: always attempt playback; browsers may require prior interaction ---------- */
    let audioCtx = null;
    function playCoinSound() {
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        audioCtx = audioCtx || new Ctx();
        if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
        const t0 = audioCtx.currentTime;
        [1318.5, 1661.2, 1975.5, 2637.0].forEach((freq, i) => {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(freq, t0 + i * 0.06);
          gain.gain.setValueAtTime(0.001, t0 + i * 0.06);
          gain.gain.exponentialRampToValueAtTime(0.2, t0 + i * 0.06 + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.06 + 0.28);
          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start(t0 + i * 0.06);
          osc.stop(t0 + i * 0.06 + 0.3);
        });
      } catch (_) { /* audio is optional */ }
    }

    /* ---------- Data loading ---------- */
    async function loadFees() {
      const { data, error } = await supabase
        .from("withdrawal_fee_config")
        .select("method, fee_coins")
        .eq("enabled", true)
        .eq("method", "LTC")
        .order("method");
      const sel = $("wMethod");
      sel.innerHTML = "";
      state.fees = new Map();
      if (error) console.error(error);
      (data || []).forEach((m) => state.fees.set(m.method, num(m.fee_coins)));
      state.fees.forEach((fee, method) => {
        const opt = document.createElement("option");
        opt.value = method;
        opt.textContent = `${method} (fee ${fee} coins)`;
        sel.appendChild(opt);
      });
      if (!state.fees.size) {
        const opt = document.createElement("option");
        opt.textContent = "No payout methods available";
        sel.appendChild(opt);
      }
      const hasMethods = state.fees.size > 0;
      sel.disabled = !hasMethods;
      $("cashoutSubmitBtn").disabled = !hasMethods;
      updateFeePreview();
    }

    async function loadOfferwalls(session) {
      state.offerwalls = [];
      state.offerwallError = null;
      if (!session?.access_token) return;
      try {
        const response = await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/earntaka-public-offerwalls`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${session.access_token}`,
            "apikey": CONFIG.SUPABASE_PUBLISHABLE_KEY,
          },
          body: "{}",
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Offerwalls are temporarily unavailable.");
        state.offerwalls = Array.isArray(data.offerwall_providers) ? data.offerwall_providers : (Array.isArray(data.providers) ? data.providers : []);
        state.surveyProviders = Array.isArray(data.survey_providers) ? data.survey_providers : [];
      } catch (error) {
        console.error("Offerwalls could not be loaded", error);
        state.offerwallError = "Offerwalls could not be loaded right now. Please refresh and try again.";
      }
    }

    async function loadBalance() {
      const { data, error } = await supabase.rpc("get_my_wallet_balance");
      if (error) throw error;
      state.balance = num(data);
    }

    async function loadProfile() {
      const { data, error } = await supabase
        .from("profiles")
        .select("display_name, created_at, country_code, avatar_path")
        .eq("id", state.userId)
        .maybeSingle();
      if (error) throw error;
      state.profile = data;
      state.avatarUrl = null;
      state.avatarRetryPath = null;
      if (data && data.avatar_path) {
        try {
          state.avatarUrl = await loadAvatarDataUrl(data.avatar_path);
        } catch (avatarError) {
          console.warn("Profile avatar could not be downloaded:", avatarError && avatarError.message);
        }
      }
    }

    async function loadRecentOffers() {
      const { data, error } = await supabase
        .from("offerwall_postbacks")
        .select("id, provider, reward_coins, status, received_at, metadata")
        .neq("status", "duplicate")
        .order("received_at", { ascending: false })
        .limit(5);
      if (error) throw error;
      state.recentOffers = data || [];
    }

    async function loadLedger() {
      const { data, error } = await supabase
        .from("ledger")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(CONFIG.LEDGER_LIMIT);
      if (error) throw error;
      const rows = data || [];
      const newestKey = rows[0] ? String(rows[0].id ?? rows[0].created_at) : null;
      // Celebrate only genuinely new credits, not the first page load.
      if (state.lastLedgerKey !== null && newestKey && newestKey !== state.lastLedgerKey && num(rows[0].coins) > 0) {
        playCoinSound();
        showToast(`Verified reward received: +${num(rows[0].coins)} coins!`);
      }
      state.lastLedgerKey = newestKey;
      state.ledger = rows;
    }

    async function loadRewardData() {
      const [campaignsResult, claimsResult] = await Promise.all([
        supabase.from("reward_campaigns").select("id, name, min_offer_value_cents, reward_coins, max_budget_cents").eq("enabled", true).order("min_offer_value_cents"),
        supabase.from("reward_claims").select("id, campaign_id, provider, offer_value_cents, reward_coins, status, created_at, claimed_at").order("created_at", { ascending: false }).limit(100),
      ]);
      if (campaignsResult.error) throw campaignsResult.error;
      if (claimsResult.error) throw claimsResult.error;
      state.rewardCampaigns = campaignsResult.data || [];
      state.rewardClaims = claimsResult.data || [];
    }

    async function loadWithdrawals() {
      const { data, error } = await supabase
        .from("withdrawals")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      state.withdrawals = data || [];
    }

    async function loadTickets() {
      const { data, error } = await supabase
        .from("support_tickets")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      state.tickets = data || [];
    }

    async function loadDeletion() {
      const { data, error } = await supabase
        .from("account_deletion_requests")
        .select("*")
        .eq("user_id", state.userId)
        .order("created_at", { ascending: false })
        .limit(1);
      if (error) throw error;
      state.deletion = (data && data[0]) || null;
    }

    function resetUserState() {
      if (state.notificationsChannel) {
        supabase.removeChannel(state.notificationsChannel);
        state.notificationsChannel = null;
      }
      if (state.chatChannel) {
        supabase.removeChannel(state.chatChannel);
        state.chatChannel = null;
      }
      Object.assign(state, {
        balance: 0, ledger: [], rewardCampaigns: [], rewardClaims: [], withdrawals: [], tickets: [], notifications: [], deletion: null,
        profile: null, avatarUrl: null, avatarRetryPath: null, recentOffers: [], email: "", userId: null, lastLedgerKey: null, withdrawKey: null, securityEventRecorded: false,
        offerwalls: [], surveyProviders: [], offerwallError: null, chatMessages: [],
      });
    }

    function setLoggedInUI(on) {
      const hide = (id, hidden) => $(id).classList.toggle("hidden", hidden);
      hide("loginOpenBtn", on);
      hide("signupOpenBtn", on);
      hide("walletChip", !on);
      hide("avatarBtn", !on);
      hide("profileAuthGate", on);
      hide("profileContent", !on);
      hide("cashoutGate", on);
      hide("cashoutForm", !on);
      hide("refreshLedgerBtn", !on);
      hide("supportGate", on);
      hide("ticketForm", !on);
      hide("chatAuthGate", on);
      hide("chatContent", !on);
    }

    function relativeActivityTime(value) {
      const timestamp = Date.parse(value || "");
      if (!Number.isFinite(timestamp)) return "";
      const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
      if (seconds < 60) return "just now";
      const units = [
        { size: 86400, label: "day" },
        { size: 3600, label: "hour" },
        { size: 60, label: "minute" },
      ];
      for (const unit of units) {
        const amount = Math.floor(seconds / unit.size);
        if (amount >= 1) return `${amount} ${unit.label}${amount === 1 ? "" : "s"} ago`;
      }
      return "just now";
    }

    function updateTickerTimes() {
      document.querySelectorAll("#tickerTrack [data-created-at]").forEach((node) => {
        node.textContent = relativeActivityTime(node.dataset.createdAt);
      });
    }

    let tickerTimeInterval = null;
    let tickerRefreshInterval = null;

    async function loadLiveActivity() {
      const banner = $('siteAnnouncement');
      const ticker = $('siteTicker');
      const track = $('tickerTrack');
      if (!track) return;
      try {
        const response = await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/earntaka-live-activity`, { headers: { apikey: CONFIG.SUPABASE_PUBLISHABLE_KEY } });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Activity unavailable');
        const settings = Object.assign({}, state.presentationSettings, data.settings || {});
        state.presentationSettings = settings;
        if (!tickerRefreshInterval) tickerRefreshInterval = setInterval(loadLiveActivity, 60_000);
        if (settings.announcement_active && String(settings.announcement_text || '').trim()) {
          banner.textContent = settings.announcement_text;
          banner.style.backgroundColor = settings.announcement_color || '#16a34a';
          banner.classList.add('active');
        } else banner.classList.remove('active');
        const items = settings.live_activity_enabled && Array.isArray(data.items) ? data.items : [];
        ticker.classList.toggle('hidden', !settings.live_activity_enabled || !items.length);
        if (!items.length) { track.replaceChildren(); return; }
        const markup = items.map((entry) => {
          const isSignup = String(entry.label || '').trim().toLowerCase() === 'new account' || entry.type === 'signup';
          const activityLabel = isSignup ? 'Joined EarnTaka' : (entry.label || 'Activity');
          const amountMarkup = isSignup ? '' : `<strong class="ticker-amount">${esc(entry.amount || '—')}</strong>`;
          return `<span class="ticker-item"><strong class="ticker-name">${countryFlagEmoji(entry.country_code) ? `<span class="ticker-flag">${countryFlagEmoji(entry.country_code)}</span>` : ""}<span class="ticker-name-text">${esc(entry.name || 'EarnTaka member')}</span></strong><span class="ticker-label">${esc(activityLabel)}</span>${amountMarkup}<span class="ticker-time" data-created-at="${esc(entry.created_at || '')}">${esc(relativeActivityTime(entry.created_at))}</span></span>`;
        }).join('');
        // A single genuine event should appear once, not loop as a duplicate.
        track.innerHTML = items.length > 1 ? markup + markup : markup;
        track.style.animation = items.length > 1
          ? `ticker-scroll ${Math.min(90000, Math.max(12000, Number(settings.ticker_speed_ms) || 28000))}ms linear infinite`
          : 'none';
        updateTickerTimes();
        if (!tickerTimeInterval) tickerTimeInterval = setInterval(updateTickerTimes, 60_000);
      } catch (err) {
        console.warn('Presentation settings or live activity unavailable.');
        banner.classList.remove('active');
        ticker.classList.add('hidden');
        track.replaceChildren();
      }
    }

    function subscribeToNotifications() {
      if (!state.userId || state.notificationsChannel) return;
      state.notificationsChannel = supabase
        .channel(`user-notifications-${state.userId}`)
        .on("postgres_changes", {
          event: "INSERT", schema: "public", table: "user_notifications",
          filter: `user_id=eq.${state.userId}`,
        }, async (payload) => {
          await loadNotifications();
          renderNotifications();
          if (payload.new?.title) showToast(payload.new.title);
        })
        .subscribe();
    }

    async function recordSecurityEvent(session) {
      if (state.securityEventRecorded || !session?.access_token) return;
      state.securityEventRecorded = true;
      try {
        await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/earntaka-security-event`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${session.access_token}`,
            "apikey": CONFIG.SUPABASE_PUBLISHABLE_KEY,
          },
          body: JSON.stringify({ event_type: "session_seen" }),
        });
      } catch (err) {
        // Security telemetry is best-effort and must not block sign-in or wallet access.
        console.warn("Security event could not be recorded.");
      }
    }

    async function loadAll() {
      try {
        await loadFees();
        loadLiveActivity();
        const { data: { session } } = await supabase.auth.getSession();
        setLoggedInUI(!!session);
        if (!session) {
          resetUserState();
          renderAll();
          return;
        }
        state.userId = session.user.id;
        state.email = session.user.email || "";
        subscribeToNotifications();
        subscribeToCommunityChat();
        recordSecurityEvent(session);
        await Promise.all([loadOfferwalls(session), loadBalance(), loadProfile(), loadLedger(), loadRewardData(), loadWithdrawals(), loadRecentOffers(), loadTickets(), loadDeletion(), loadNotifications(), loadChatMessages()]);
        renderAll();
      } catch (err) {
        console.error(err);
        showToast("We could not load your account. Please refresh the page.", true);
      }
    }

    // One source of truth for session changes. setTimeout avoids calling Supabase inside its own auth callback.
    supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setTimeout(showPasswordRecovery, 0);
      if (event === "INITIAL_SESSION" || event === "SIGNED_IN" || event === "SIGNED_OUT") setTimeout(loadAll, 0);
    });

    function showPasswordRecovery() {
      const authForm = $("authForm");
      const modal = $("authModal");
      if (!modal || !authForm) return;
      modal.classList.remove("hidden");
      authForm.classList.add("hidden");
      $("segLoginBtn").parentElement.classList.add("hidden");
      $("modalHeading").textContent = "Set a new password";
      $("modalSub").textContent = "Choose a new password for your EarnTaka account.";
      let form = $("recoveryForm");
      if (!form) {
        form = document.createElement("form");
        form.id = "recoveryForm";
        form.innerHTML = '<label for="recoveryPassword">New password</label><input id="recoveryPassword" type="password" minlength="8" autocomplete="new-password" required><label for="recoveryPasswordConfirm">Confirm new password</label><input id="recoveryPasswordConfirm" type="password" minlength="8" autocomplete="new-password" required><button class="btn btn-blue" style="width:100%;margin-top:16px;padding:12px;" type="submit">Update password</button>';
        authForm.insertAdjacentElement("afterend", form);
        form.addEventListener("submit", async (e) => {
          e.preventDefault();
          const password = $("recoveryPassword").value;
          const confirmPassword = $("recoveryPasswordConfirm").value;
          if (password.length < 8) return modalMsg("Password must be at least 8 characters.");
          if (password !== confirmPassword) return modalMsg("Passwords do not match.");
          const submit = form.querySelector('button[type="submit"]');
          setBusy(submit, true, "Updating…");
          const { error } = await supabase.auth.updateUser({ password });
          setBusy(submit, false);
          if (error) return modalMsg(error.message);
          form.remove();
          authForm.classList.remove("hidden");
          $("segLoginBtn").parentElement.classList.remove("hidden");
          await supabase.auth.signOut();
          closeAuth();
          showToast("Your password has been updated. You can now sign in.");
        });
      }
      form.classList.remove("hidden");
      $("recoveryPassword").focus();
    }

    /* ---------- Rendering ---------- */
    function item(html) {
      const d = document.createElement("div");
      d.className = "list-item";
      d.innerHTML = html;
      return d;
    }

    function renderList(el, rows, emptyText, toItem) {
      el.innerHTML = "";
      if (!rows.length) {
        const empty = document.createElement("div");
        empty.className = "sec-sub";
        empty.textContent = emptyText;
        el.appendChild(empty);
        return;
      }
      rows.forEach((r) => el.appendChild(toItem(r)));
    }

    const ledgerItem = (l) => item(
      `<strong>${l.coins > 0 ? "+" : ""}${num(l.coins)} Coins</strong> (${esc(l.entry_type)})` +
      `<div class="list-meta">${esc(l.description || "")} • ${fmtDate(l.created_at)}</div>`
    );

    const withdrawalItem = (w) => item(
      `<strong>${esc(w.method)} — ${num(w.coins)} Coins (${esc(String(w.status).toUpperCase())})</strong>` +
      `<div class="list-meta">${w.status === "approved" ? "Cleared funds reserved. LTC payment is being processed manually." : w.status === "pending" ? "Awaiting review and sufficient cleared funds." : ""}</div>` +
      `<div class="list-meta">Fee: ${num(w.fee_coins)} | Net: ${num(w.net_coins)} coins` +
      `${w.admin_reference ? " | Ref: " + esc(w.admin_reference) : ""}` +
      `${w.rejection_reason ? " | Reason: " + esc(w.rejection_reason) : ""}</div>`
    );

    function renderProviderList(targetId, providers, options) {
      const box = $(targetId);
      if (!box) return;
      box.replaceChildren();
      const empty = document.createElement("div");
      empty.className = "empty-box";
      if (!state.userId) {
        empty.textContent = "Sign in to view available providers.";
        box.appendChild(empty);
        return;
      }
      if (state.offerwallError) {
        empty.textContent = state.offerwallError;
        box.appendChild(empty);
        return;
      }
      if (!providers.length) {
        empty.textContent = options.emptyText;
        box.appendChild(empty);
        return;
      }
      providers.forEach((provider) => {
        const url = provider[options.urlField];
        if (typeof url !== "string" || !url.startsWith("https://")) return;
        const card = document.createElement("div");
        card.className = "list-item";
        const title = document.createElement("strong");
        title.textContent = provider.name || options.defaultName;
        const note = document.createElement("div");
        note.className = "list-meta";
        note.textContent = provider.public_note || options.defaultNote;
        const open = document.createElement("a");
        open.className = "btn btn-blue btn-sm";
        open.href = url;
        open.target = "_blank";
        open.rel = "noopener noreferrer";
        open.referrerPolicy = "no-referrer";
        open.textContent = options.buttonText;
        card.append(title, note, open);
        box.appendChild(card);
      });
      if (!box.childElementCount) {
        empty.textContent = options.emptyText;
        box.appendChild(empty);
      }
    }

    function renderOfferwalls() {
      renderProviderList("offerwallList", state.offerwalls, {
        urlField: "offerwall_url",
        defaultName: "Offerwall provider",
        defaultNote: "Complete eligible offers. Rewards are credited after the provider verifies completion.",
        buttonText: "Open offerwall",
        emptyText: "No verified offerwall providers are available right now. Approved and tested partners will appear here.",
      });
    }

    function renderSurveyProviders() {
      renderProviderList("surveyProviderList", state.surveyProviders, {
        urlField: "survey_url",
        defaultName: "Survey provider",
        defaultNote: "Complete eligible research surveys. Rewards are credited after the provider verifies completion.",
        buttonText: "Open surveys",
        emptyText: "No verified survey providers are available right now. Approved and tested survey partners will appear here.",
      });
    }

    async function loadChatMessages() {
      if (!state.userId) { state.chatMessages = []; return; }
      const { data, error } = await supabase.from("chat_messages")
        .select("id,user_id,sender_name,sender_country_code,sender_is_admin,message,created_at")
        .order("created_at", { ascending: false })
        .limit(80);
      if (error) throw error;
      state.chatMessages = (data || []).reverse();
    }

    function renderChatMessages(forceBottom = false) {
      const box = $("chatMessages");
      if (!box) return;
      const wasNearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 100;
      const fragment = document.createDocumentFragment();
      if (!state.chatMessages.length) {
        const empty = document.createElement("div");
        empty.className = "empty-box";
        empty.textContent = "No messages yet. Start the conversation!";
        fragment.appendChild(empty);
      } else {
        state.chatMessages.forEach((message) => {
          const item = document.createElement("article");
          item.className = "chat-message" + (message.user_id === state.userId ? " mine" : "");
          const head = document.createElement("div");
          head.className = "chat-message-head";
          const flag = countryFlagEmoji(message.sender_country_code);
          if (flag) {
            const flagNode = document.createElement("span");
            flagNode.className = "chat-flag";
            flagNode.textContent = flag;
            flagNode.setAttribute("aria-label", countryDisplayName(message.sender_country_code));
            head.appendChild(flagNode);
          }
          const name = document.createElement("span");
          name.textContent = message.sender_name || "EarnTaka member";
          head.appendChild(name);
          if (message.sender_is_admin) {
            const badge = document.createElement("span");
            badge.className = "chat-admin-tag";
            badge.textContent = "ADMIN";
            head.appendChild(badge);
          }
          const body = document.createElement("div");
          body.className = "chat-message-body";
          body.textContent = message.message || "";
          const time = document.createElement("div");
          time.className = "chat-message-time";
          time.textContent = relativeActivityTime(message.created_at);
          item.append(head, body, time);
          fragment.appendChild(item);
        });
      }
      box.replaceChildren(fragment);
      if (forceBottom || wasNearBottom) box.scrollTop = box.scrollHeight;
    }

    function subscribeToCommunityChat() {
      if (!state.userId || state.chatChannel) return;
      state.chatChannel = supabase
        .channel("earntaka-community-chat")
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages" }, async () => {
          try { await loadChatMessages(); renderChatMessages(); }
          catch (error) { console.warn("Community chat refresh failed.", error); }
        })
        .subscribe();
    }

    function renderBalance() {
      const usd = coinsToUsd(state.balance);
      $("walletText").textContent = `${state.balance} coins`;
      $("statBalanceUsd").textContent = `$${usd}`;
      $("statBalanceCoins").textContent = `${state.balance} Coins`;
      $("balanceHint").textContent = `Available: ${state.balance} coins ($${usd} USD)`;
      updateFeePreview();
    }

    function countryFlagEmoji(value) {
      const code = String(value || "").trim().toUpperCase();
      if (!/^[A-Z]{2}$/.test(code) || code === "XX" || code === "T1") return "";
      return String.fromCodePoint(...Array.from(code, (letter) => 127397 + letter.charCodeAt(0)));
    }

    function countryDisplayName(value) {
      const code = String(value || "").trim().toUpperCase();
      if (!/^[A-Z]{2}$/.test(code)) return "Country unavailable";
      try {
        return new Intl.DisplayNames(["en"], { type: "region" }).of(code) || code;
      } catch {
        return code;
      }
    }

    function avatarDataCacheKey(userId = state.userId) {
      return "earntaka_avatar_data_" + userId;
    }

    async function loadAvatarDataUrl(path, forceDownload = false) {
      if (!path || !state.userId) throw new Error("Avatar path is unavailable.");
      const cacheKey = avatarDataCacheKey();
      if (!forceDownload) {
        try {
          const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
          if (cached && cached.path === path &&
              typeof cached.dataUrl === "string" &&
              /^data:image\/(?:webp|jpeg|png);base64,/i.test(cached.dataUrl) &&
              cached.dataUrl.length <= 3 * 1024 * 1024) {
            return cached.dataUrl;
          }
        } catch {
          // Ignore invalid or unavailable local avatar cache.
        }
      }

      // Download through the authenticated Storage API. This keeps the bucket
      // private and avoids browser img requests to signed Storage URLs.
      const { data: blob, error } = await supabase.storage.from("avatars").download(path);
      if (error) throw error;
      if (!(blob instanceof Blob) || !["image/webp", "image/jpeg", "image/png"].includes(blob.type) ||
          blob.size <= 0 || blob.size > 2 * 1024 * 1024) {
        throw new Error("The saved profile photo has an unsupported image format or size.");
      }
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read profile photo."));
        reader.onerror = () => reject(new Error("Could not read profile photo."));
        reader.readAsDataURL(blob);
      });
      if (!/^data:image\/(?:webp|jpeg|png);base64,/i.test(dataUrl)) {
        throw new Error("The downloaded profile photo is not a supported image.");
      }
      try {
        localStorage.setItem(cacheKey, JSON.stringify({ path, dataUrl }));
        localStorage.removeItem("earntaka_avatar_url_" + state.userId);
      } catch {
        // The in-memory image still works if browser storage is full or disabled.
      }
      return dataUrl;
    }

    function renderAvatar(element, imageUrl, initial, hasSavedPhoto = false) {
      if (!element) return;
      element.replaceChildren();
      if (imageUrl) {
        const image = document.createElement("img");
        image.alt = "";
        image.decoding = "async";
        image.loading = "eager";
        image.addEventListener("error", () => {
          if (!element.contains(image)) return;
          element.replaceChildren();
          element.textContent = initial;
          element.removeAttribute("data-avatar-loading");
          element.setAttribute("data-avatar-error", "true");

          const path = state.profile && state.profile.avatar_path;
          if (!path || state.avatarRetryPath === path) return;
          state.avatarRetryPath = path;
          try { localStorage.removeItem(avatarDataCacheKey()); } catch {}
          loadAvatarDataUrl(path, true).then((freshDataUrl) => {
            if (!state.profile || state.profile.avatar_path !== path) return;
            state.avatarUrl = freshDataUrl;
            renderProfile();
          }).catch(() => console.warn("Profile photo could not be reloaded."));
        }, { once: true });
        image.addEventListener("load", () => {
          element.removeAttribute("data-avatar-loading");
        }, { once: true });
        image.src = imageUrl;
        element.appendChild(image);
        element.removeAttribute("data-avatar-error");
        element.setAttribute("data-avatar-loading", "true");
      } else if (hasSavedPhoto) {
        element.setAttribute("data-avatar-loading", "true");
        element.removeAttribute("data-avatar-error");
      } else {
        element.textContent = initial;
        element.removeAttribute("data-avatar-error");
        element.removeAttribute("data-avatar-loading");
      }
    }

    function getOfferStatus(row) {
      if (row.metadata && row.metadata.event_type === "reversal") return "Rejected";
      if (row.status === "processed") return "Completed";
      if (row.status === "received" || row.status === "verified") return "Pending";
      return "Rejected";
    }

    function renderProfile() {
      const p = state.profile;
      const name = (p && p.display_name) || state.email.split('@')[0] || 'EarnTaka User';
      const initial = name.charAt(0).toUpperCase();
      const positive = state.ledger.filter((l) => num(l.coins) > 0);
      const last30 = positive.filter((l) => Date.now() - new Date(l.created_at).getTime() <= 30 * 86400000);
      const total = positive.reduce((sum, l) => sum + num(l.coins), 0);
      const recentTotal = last30.reduce((sum, l) => sum + num(l.coins), 0);
      const pending = state.withdrawals.filter((w) => ['pending', 'approved'].includes(w.status)).reduce((sum, w) => sum + num(w.coins), 0);
      const surveys = positive.filter((l) => /survey/i.test(String(l.description || '') + ' ' + String(l.entry_type || ''))).length;
      const level = Math.floor(Math.sqrt(total / 1000)) + 1;
      $('profileDisplayName').textContent = name;
      $('profileEmail').textContent = state.email;
      const profileCountryCode = p && p.country_code ? String(p.country_code).toUpperCase() : "";
      const profileFlag = countryFlagEmoji(profileCountryCode);
      $('profileCountry').textContent = profileCountryCode ? profileFlag + ' ' + countryDisplayName(profileCountryCode) : 'Country unavailable';
      $('profileUid').textContent = state.userId || '—';
      $('pName').value = (p && p.display_name) || '';
      const hasSavedPhoto = Boolean(p && p.avatar_path);
      renderAvatar($('avatarBtn'), state.avatarUrl, initial, hasSavedPhoto);
      renderAvatar($('profileAvatarLg'), state.avatarUrl, initial, hasSavedPhoto);
      $('profileJoined').textContent = p && p.created_at ? 'Joined ' + new Date(p.created_at).toLocaleDateString() : 'Member';
      $('statOffersCount').textContent = String(positive.length);
      $('statTotalEarnings').textContent = '$' + coinsToUsd(total);
      $('stat30DayEarnings').textContent = '$' + coinsToUsd(recentTotal);
      $('statSurveys').textContent = String(surveys);
      $('statPending').textContent = '$' + coinsToUsd(pending);
      $('profileLevel').textContent = 'Level ' + level + ' · ' + (level === 1 ? 'Starter' : 'Achiever');

      const offersBox = $('recentOffersList');
      const recentOffers = state.recentOffers || [];
      if (offersBox) {
        offersBox.innerHTML = recentOffers.length ? recentOffers.map((offer) => {
          const status = getOfferStatus(offer);
          const provider = String(offer.provider || 'Offerwall').replace(/[_-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
          const reward = num(offer.reward_coins) > 0 ? num(offer.reward_coins).toLocaleString() + ' coins' : 'Reward pending';
          return '<div class="profile-activity-row"><div><strong>' + esc(provider) + ' offer</strong><div class="list-meta">' + esc(reward) + ' · ' + fmtDate(offer.received_at) + '</div></div><span class="activity-status ' + status.toLowerCase() + '">' + status + '</span></div>';
        }).join('') : '<div class="empty-box">No offer activity yet.</div>';
      }

      const withdrawalsBox = $('recentWithdrawalsList');
      const recentWithdrawals = state.withdrawals.slice(0, 5);
      if (withdrawalsBox) {
        withdrawalsBox.innerHTML = recentWithdrawals.length ? recentWithdrawals.map((withdrawal) => {
          const status = withdrawal.status === 'paid' ? 'Sent' : withdrawal.status === 'rejected' ? 'Rejected' : 'Pending';
          const amount = coinsToUsd(withdrawal.net_coins ?? withdrawal.coins);
          return '<div class="profile-activity-row"><div><strong>$' + amount + ' · Litecoin (LTC)</strong><div class="list-meta">' + fmtDate(withdrawal.created_at) + '</div></div><span class="activity-status ' + status.toLowerCase() + '">' + status + '</span></div>';
        }).join('') : '<div class="empty-box">No withdrawal requests yet.</div>';
      }
    }
    function renderRewards() {
      const gate = $("rewardsAuthGate");
      const content = $("rewardsContent");
      if (gate) gate.classList.toggle("hidden", !!state.userId);
      if (content) content.classList.toggle("hidden", !state.userId);
      const campaignsBox = $("rewardCampaigns");
      if (campaignsBox) {
        campaignsBox.innerHTML = state.rewardCampaigns.length ? state.rewardCampaigns.map((campaign) => {
          const threshold = (num(campaign.min_offer_value_cents) / 100).toFixed(2);
          const bonus = num(campaign.reward_coins);
          return '<div class="list-item"><div style="display:flex;justify-content:space-between;gap:10px;align-items:center;"><strong>' + esc(campaign.name) + '</strong><strong style="color:#86efac;">+' + bonus + ' coins</strong></div><div class="list-meta">Complete an eligible offer worth 
    function renderWithdrawals() {
      renderList($("withdrawalList"), state.withdrawals, "No withdrawal requests yet.", withdrawalItem);
    }

    function renderTickets() {
      renderList($("ticketList"), state.tickets, "No support tickets yet.", (t) => item(
        `<strong>${esc(t.subject)}</strong> <span class="meta-pill">${esc(t.status)}</span>` +
        `<div class="list-meta">${esc(t.message)}</div>` +
        `${t.admin_reply ? `<div class="list-meta" style="color:#6ee7b7;margin-top:6px;">Support reply: ${esc(t.admin_reply)}</div>` : ""}` +
        `<div class="list-meta">${fmtDate(t.created_at)}</div>`
      ));
    }

    function renderDeletion() {
      const d = state.deletion;
      $("deletionStatus").textContent = d ? `Latest request: ${String(d.status).toUpperCase()} (${fmtDate(d.created_at)})` : "";
      const locked = !!d && d.status !== "rejected";
      $("deletionSubmitBtn").disabled = locked;
      $("dReason").disabled = locked;
    }

    async function loadNotifications() {
      const { data, error } = await supabase.from("user_notifications")
        .select("id, notification_type, title, body, metadata, read_at, created_at")
        .order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      state.notifications = data || [];
    }

    function renderNotifications() {
      const list = state.notifications;
      renderList($("notificationsList"), list, "No notifications yet.", (n) => item(
        `<div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;"><strong>${esc(n.title)}</strong><span class="meta-pill">${n.read_at ? "Read" : "Unread"}</span></div><div class="list-meta">${esc(n.body)} • ${fmtDate(n.created_at)}</div>` +
        `${n.read_at ? "" : `<button class="btn btn-dark btn-sm" type="button" data-notification-read="${esc(n.id)}" style="margin-top:8px;">Mark as read</button>`}`
      ));
      const unread = list.filter((n) => !n.read_at).length;
      $("notifDot").classList.toggle("hidden", unread === 0);
      const markAll = $("markAllNotificationsReadBtn");
      if (markAll) {
        markAll.disabled = unread === 0;
        markAll.textContent = unread ? `Mark all as read (${unread})` : "All caught up";
      }
    }

    function renderAll() {
      renderOfferwalls();
      renderSurveyProviders();
      renderChatMessages(true);
      renderBalance();
      renderProfile();
      renderLedger();
      renderRewards();
      renderWithdrawals();
      renderTickets();
      renderDeletion();
      renderNotifications();
    }

    /* ---------- Interactions ---------- */
    $("notifBtn").addEventListener("click", () => {
      renderNotifications();
      switchView("view-notifications");
    });

    async function markNotificationRead(notificationId) {
      const { error } = await supabase.from("user_notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("id", notificationId)
        .is("read_at", null);
      if (error) {
        showToast("Could not mark this notification as read.", true);
        return;
      }
      await loadNotifications();
      renderNotifications();
    }

    $("notificationsList").addEventListener("click", async (event) => {
      const button = event.target.closest("[data-notification-read]");
      if (!button) return;
      button.disabled = true;
      await markNotificationRead(button.dataset.notificationRead);
    });

    $("markAllNotificationsReadBtn").addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      const { error } = await supabase.from("user_notifications")
        .update({ read_at: new Date().toISOString() })
        .is("read_at", null);
      if (error) {
        showToast("Could not mark notifications as read.", true);
        button.disabled = false;
        return;
      }
      await loadNotifications();
      renderNotifications();
      showToast("All notifications marked as read.");
    });

    $("rewardClaimsList").addEventListener("click", (event) => {
      const button = event.target.closest("[data-claim-reward]");
      if (!button) return;
      claimReward(button.dataset.claimReward, button);
    });

    $("refreshLedgerBtn").addEventListener("click", async (e) => {
      setBusy(e.currentTarget, true, "Refreshing…");
      await loadAll();
      setBusy(e.currentTarget, false);
    });

    $("profileLogoutBtn").addEventListener("click", async (e) => {
      setBusy(e.currentTarget, true, "Logging out…");
      await supabase.auth.signOut();
      setBusy(e.currentTarget, false);
      showToast("You are logged out.");
      switchView("view-earn");
    });

    /* Cashout */
    function updateFeePreview() {
      const method = $("wMethod").value;
      const coins = num($("wCoins").value);
      const fee = state.fees.get(method) ?? 0;
      const net = Math.max(0, coins - fee);
      $("feePreview").textContent = `Fee: ${fee} coins • Net payout: ${net} coins ($${coinsToUsd(net)} USD)`;
    }
    $("wMethod").addEventListener("change", updateFeePreview);
    $("wCoins").addEventListener("input", updateFeePreview);
    // Changing the request invalidates its idempotency key, so a new request is never mistaken for a retry.
    ["wMethod", "wCoins", "wDest"].forEach((id) => $(id).addEventListener("input", () => { state.withdrawKey = null; }));

    $("cashoutForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("cashoutSubmitBtn");
      const method = "LTC";
      const coins = Number($("wCoins").value);
      const dest = $("wDest").value.trim();

      if (method !== "LTC" || !state.fees.has("LTC")) return showToast("LTC withdrawals are currently unavailable.", true);
      if (!Number.isInteger(coins) || coins < CONFIG.MIN_WITHDRAW_COINS) return showToast(`The minimum withdrawal is ${CONFIG.MIN_WITHDRAW_COINS} coins.`, true);
      if (coins > state.balance) return showToast(`You have ${state.balance} coins available.`, true);
      if (dest.length < 4 || dest.length > 120) return showToast("Please enter a valid payout destination.", true);
      const fee = state.fees.get(method) || 0;
      if (coins - fee <= 0) return showToast("The amount must be higher than the fee.", true);

      const ok = confirm(
        `Request ${coins} coins to your Litecoin (LTC) wallet?\n` +
        `Fee: ${fee} coins. Net payout: ${coins - fee} coins.\n` +
        `Every withdrawal is reviewed manually.`
      );
      if (!ok) return;

      state.withdrawKey = state.withdrawKey || crypto.randomUUID();
      setBusy(btn, true, "Submitting…");
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) throw new Error("Please sign in again.");
        const res = await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/earntaka-create-withdrawal`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${session.access_token}`,
            "apikey": CONFIG.SUPABASE_PUBLISHABLE_KEY,
          },
          body: JSON.stringify({ request_key: state.withdrawKey, coins, method, destination: dest }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || `Withdrawal failed (${res.status}).`);
        state.withdrawKey = null;
        $("wDest").value = "";
        showToast("Withdrawal submitted for manual review.");
        await loadAll();
      } catch (err) {
        // Keep the key on network failure so a retry of the same request cannot create a second withdrawal.
        showToast(err.message || "Withdrawal failed. Please try again.", true);
      } finally {
        setBusy(btn, false);
      }
    });

    /* Community chat */
    $("chatForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.userId) return showToast("Sign in to send a message.", true);
      const message = $("chatInput").value.trim();
      if (!message || message.length > 1000) return showToast("Messages must be between 1 and 1,000 characters.", true);
      const btn = $("chatSendBtn");
      setBusy(btn, true, "Sending…");
      try {
        const { error } = await supabase.from("chat_messages").insert({ user_id: state.userId, message });
        if (error) throw error;
        $("chatInput").value = "";
        await loadChatMessages();
        renderChatMessages(true);
      } catch (error) {
        showToast(error.message || "Message could not be sent. Please try again.", true);
      } finally {
        setBusy(btn, false);
      }
    });

    /* Support */
    $("ticketForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("ticketSubmitBtn");
      const subject = $("tSubject").value.trim();
      const message = $("tMessage").value.trim();
      if (subject.length < 3 || message.length < 10) return showToast("Please add a subject (3+ characters) and a message (10+ characters).", true);
      setBusy(btn, true, "Sending…");
      try {
        const { error } = await supabase.from("support_tickets").insert({ user_id: state.userId, subject, message });
        if (error) throw error;
        $("ticketForm").reset();
        showToast("Support ticket submitted.");
        await loadAll();
      } catch (err) {
        showToast(err.message || "Could not submit your ticket.", true);
      } finally {
        setBusy(btn, false);
      }
    });

    /* Profile avatar upload */
    $('profileAvatarLg').addEventListener('click', () => $('profileAvatarInput').click());

    async function resizeAvatarImage(file) {
      if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        throw new Error('Choose a JPG, PNG, or WebP photo from your gallery.');
      }
      if (file.size > 15 * 1024 * 1024) throw new Error('Please choose a photo smaller than 15 MB.');
      let bitmap;
      if (typeof createImageBitmap === 'function') {
        bitmap = await createImageBitmap(file);
      } else {
        bitmap = await new Promise((resolve, reject) => {
          const objectUrl = URL.createObjectURL(file);
          const image = new Image();
          image.onload = () => { URL.revokeObjectURL(objectUrl); resolve(image); };
          image.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error('This photo could not be opened.')); };
          image.src = objectUrl;
        });
      }
      const sourceWidth = bitmap.width || bitmap.naturalWidth;
      const sourceHeight = bitmap.height || bitmap.naturalHeight;
      const maxDimension = 512;
      const scale = Math.min(1, maxDimension / Math.max(sourceWidth, sourceHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(sourceWidth * scale));
      canvas.height = Math.max(1, Math.round(sourceHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('This photo could not be prepared on this device.');
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      if (typeof bitmap.close === 'function') bitmap.close();
      const toBlob = (type) => new Promise((resolve) => canvas.toBlob(resolve, type, 0.86));
      let blob = await toBlob('image/webp');
      if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg');
      if (!blob || blob.size > 2 * 1024 * 1024) throw new Error('This photo is still too large. Please choose another image.');
      return { blob, contentType: blob.type, extension: blob.type === 'image/webp' ? 'webp' : 'jpg' };
    }

    $('profileAvatarInput').addEventListener('change', async (event) => {
      const file = event.target.files && event.target.files[0];
      if (!file || !state.userId) return;
      const button = $('profileAvatarLg');
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      let uploadedPath = null;
      try {
        const prepared = await resizeAvatarImage(file);
        const oldPath = state.profile && state.profile.avatar_path ? state.profile.avatar_path : null;
        uploadedPath = state.userId + '/' + crypto.randomUUID() + '.' + prepared.extension;
        const { error: uploadError } = await supabase.storage.from('avatars').upload(uploadedPath, prepared.blob, {
          contentType: prepared.contentType, cacheControl: '3600', upsert: false,
        });
        if (uploadError) throw uploadError;
        const imageDataUrl = await loadAvatarDataUrl(uploadedPath, true);
        const { error: profileError } = await supabase.from('profiles').update({ avatar_path: uploadedPath }).eq('id', state.userId);
        if (profileError) throw profileError;
        state.profile = { ...state.profile, avatar_path: uploadedPath };
        state.avatarUrl = imageDataUrl;
        state.avatarRetryPath = null;
        try { localStorage.removeItem("earntaka_avatar_url_" + state.userId); } catch {}
        if (oldPath && oldPath !== uploadedPath) {
          const { error: removeError } = await supabase.storage.from('avatars').remove([oldPath]);
          if (removeError) console.warn('Previous profile photo could not be cleaned up.');
        }
        renderProfile();
        showToast('Profile photo updated.');
        uploadedPath = null;
      } catch (error) {
        if (uploadedPath) await supabase.storage.from('avatars').remove([uploadedPath]).catch(() => {});
        showToast(error.message || 'Could not update your profile photo.', true);
      } finally {
        button.disabled = false;
        button.removeAttribute('aria-busy');
        event.target.value = '';
      }
    });
    /* Profile */
    $("profileForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("profileSaveBtn");
      const name = $("pName").value.trim();
      if (!isValidName(name)) return showToast("Display name must be 2–30 characters: letters, numbers, spaces, dots, dashes or underscores.", true);
      setBusy(btn, true, "Saving…");
      try {
        const { error } = await supabase.from("profiles").update({ display_name: name }).eq("id", state.userId);
        if (error) throw error;
        showToast("Display name saved.");
        await loadAll();
      } catch (err) {
        showToast(err.message || "Could not save your name.", true);
      } finally {
        setBusy(btn, false);
      }
    });

    /* Account deletion */
    $("deletionForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (state.deletion && state.deletion.status !== "rejected") return;
      const ok = confirm("Submit a permanent account deletion request? Once it is processed, your account cannot be recovered.");
      if (!ok) return;
      const btn = $("deletionSubmitBtn");
      setBusy(btn, true, "Submitting…");
      try {
        const reason = $("dReason").value.trim().slice(0, 300);
        const { error } = await supabase.from("account_deletion_requests").insert({ user_id: state.userId, reason });
        if (error) throw error;
        showToast("Account deletion request submitted.");
        await loadAll();
      } catch (err) {
        showToast(err.message || "Could not submit the request.", true);
      } finally {
        setBusy(btn, false);
      }
    });

   + threshold + ' or more. Bonus is separate from your normal offer earnings.</div></div>';
        }).join('') : '<div class="empty-box">No bonus campaigns are active yet. New rewards will appear here when EarnTaka partner campaigns are enabled.</div>';
      }
      const claimsBox = $("rewardClaimsList");
      if (claimsBox) {
        const activeCampaignIds = new Set(state.rewardCampaigns.map(c => c.id));
        claimsBox.innerHTML = state.rewardClaims.length ? state.rewardClaims.map((claim) => {
          const status = claim.status === "eligible" ? "Verified · check cleared funds" : claim.status === "claimed" ? "Claimed" : claim.status === "reversed" ? "Reversed" : claim.status === "rejected" ? "Rejected" : claim.status;
          const canClaim = claim.status === "eligible" && activeCampaignIds.has(claim.campaign_id);
          const action = canClaim ? '<button class="btn btn-green btn-sm" type="button" data-claim-reward="' + esc(claim.id) + '">Check &amp; claim +' + num(claim.reward_coins) + ' coins</button>' : '';
          const statusColor = claim.status === "claimed" ? "#86efac" : claim.status === "eligible" ? "#fcd34d" : "#9aa8c2";
          return '<div class="list-item"><div style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap;"><strong>' + esc(claim.provider || "Offerwall") + ' · 
    function renderWithdrawals() {
      renderList($("withdrawalList"), state.withdrawals, "No withdrawal requests yet.", withdrawalItem);
    }

    function renderTickets() {
      renderList($("ticketList"), state.tickets, "No support tickets yet.", (t) => item(
        `<strong>${esc(t.subject)}</strong> <span class="meta-pill">${esc(t.status)}</span>` +
        `<div class="list-meta">${esc(t.message)}</div>` +
        `${t.admin_reply ? `<div class="list-meta" style="color:#6ee7b7;margin-top:6px;">Support reply: ${esc(t.admin_reply)}</div>` : ""}` +
        `<div class="list-meta">${fmtDate(t.created_at)}</div>`
      ));
    }

    function renderDeletion() {
      const d = state.deletion;
      $("deletionStatus").textContent = d ? `Latest request: ${String(d.status).toUpperCase()} (${fmtDate(d.created_at)})` : "";
      const locked = !!d && d.status !== "rejected";
      $("deletionSubmitBtn").disabled = locked;
      $("dReason").disabled = locked;
    }

    async function loadNotifications() {
      const { data, error } = await supabase.from("user_notifications")
        .select("id, notification_type, title, body, metadata, read_at, created_at")
        .order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      state.notifications = data || [];
    }

    function renderNotifications() {
      const list = state.notifications;
      renderList($("notificationsList"), list, "No notifications yet.", (n) => item(
        `<div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;"><strong>${esc(n.title)}</strong><span class="meta-pill">${n.read_at ? "Read" : "Unread"}</span></div><div class="list-meta">${esc(n.body)} • ${fmtDate(n.created_at)}</div>` +
        `${n.read_at ? "" : `<button class="btn btn-dark btn-sm" type="button" data-notification-read="${esc(n.id)}" style="margin-top:8px;">Mark as read</button>`}`
      ));
      const unread = list.filter((n) => !n.read_at).length;
      $("notifDot").classList.toggle("hidden", unread === 0);
      const markAll = $("markAllNotificationsReadBtn");
      if (markAll) {
        markAll.disabled = unread === 0;
        markAll.textContent = unread ? `Mark all as read (${unread})` : "All caught up";
      }
    }

    function renderAll() {
      renderOfferwalls();
      renderSurveyProviders();
      renderChatMessages(true);
      renderBalance();
      renderProfile();
      renderLedger();
      renderWithdrawals();
      renderTickets();
      renderDeletion();
      renderNotifications();
    }

    /* ---------- Interactions ---------- */
    $("notifBtn").addEventListener("click", () => {
      renderNotifications();
      switchView("view-notifications");
    });

    async function markNotificationRead(notificationId) {
      const { error } = await supabase.from("user_notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("id", notificationId)
        .is("read_at", null);
      if (error) {
        showToast("Could not mark this notification as read.", true);
        return;
      }
      await loadNotifications();
      renderNotifications();
    }

    $("notificationsList").addEventListener("click", async (event) => {
      const button = event.target.closest("[data-notification-read]");
      if (!button) return;
      button.disabled = true;
      await markNotificationRead(button.dataset.notificationRead);
    });

    $("markAllNotificationsReadBtn").addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      const { error } = await supabase.from("user_notifications")
        .update({ read_at: new Date().toISOString() })
        .is("read_at", null);
      if (error) {
        showToast("Could not mark notifications as read.", true);
        button.disabled = false;
        return;
      }
      await loadNotifications();
      renderNotifications();
      showToast("All notifications marked as read.");
    });

    $("refreshLedgerBtn").addEventListener("click", async (e) => {
      setBusy(e.currentTarget, true, "Refreshing…");
      await loadAll();
      setBusy(e.currentTarget, false);
    });

    $("profileLogoutBtn").addEventListener("click", async (e) => {
      setBusy(e.currentTarget, true, "Logging out…");
      await supabase.auth.signOut();
      setBusy(e.currentTarget, false);
      showToast("You are logged out.");
      switchView("view-earn");
    });

    /* Cashout */
    function updateFeePreview() {
      const method = $("wMethod").value;
      const coins = num($("wCoins").value);
      const fee = state.fees.get(method) ?? 0;
      const net = Math.max(0, coins - fee);
      $("feePreview").textContent = `Fee: ${fee} coins • Net payout: ${net} coins ($${coinsToUsd(net)} USD)`;
    }
    $("wMethod").addEventListener("change", updateFeePreview);
    $("wCoins").addEventListener("input", updateFeePreview);
    // Changing the request invalidates its idempotency key, so a new request is never mistaken for a retry.
    ["wMethod", "wCoins", "wDest"].forEach((id) => $(id).addEventListener("input", () => { state.withdrawKey = null; }));

    $("cashoutForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("cashoutSubmitBtn");
      const method = "LTC";
      const coins = Number($("wCoins").value);
      const dest = $("wDest").value.trim();

      if (method !== "LTC" || !state.fees.has("LTC")) return showToast("LTC withdrawals are currently unavailable.", true);
      if (!Number.isInteger(coins) || coins < CONFIG.MIN_WITHDRAW_COINS) return showToast(`The minimum withdrawal is ${CONFIG.MIN_WITHDRAW_COINS} coins.`, true);
      if (coins > state.balance) return showToast(`You have ${state.balance} coins available.`, true);
      if (dest.length < 4 || dest.length > 120) return showToast("Please enter a valid payout destination.", true);
      const fee = state.fees.get(method) || 0;
      if (coins - fee <= 0) return showToast("The amount must be higher than the fee.", true);

      const ok = confirm(
        `Request ${coins} coins to your Litecoin (LTC) wallet?\n` +
        `Fee: ${fee} coins. Net payout: ${coins - fee} coins.\n` +
        `Every withdrawal is reviewed manually.`
      );
      if (!ok) return;

      state.withdrawKey = state.withdrawKey || crypto.randomUUID();
      setBusy(btn, true, "Submitting…");
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) throw new Error("Please sign in again.");
        const res = await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/earntaka-create-withdrawal`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${session.access_token}`,
            "apikey": CONFIG.SUPABASE_PUBLISHABLE_KEY,
          },
          body: JSON.stringify({ request_key: state.withdrawKey, coins, method, destination: dest }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || `Withdrawal failed (${res.status}).`);
        state.withdrawKey = null;
        $("wDest").value = "";
        showToast("Withdrawal submitted for manual review.");
        await loadAll();
      } catch (err) {
        // Keep the key on network failure so a retry of the same request cannot create a second withdrawal.
        showToast(err.message || "Withdrawal failed. Please try again.", true);
      } finally {
        setBusy(btn, false);
      }
    });

    /* Community chat */
    $("chatForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.userId) return showToast("Sign in to send a message.", true);
      const message = $("chatInput").value.trim();
      if (!message || message.length > 1000) return showToast("Messages must be between 1 and 1,000 characters.", true);
      const btn = $("chatSendBtn");
      setBusy(btn, true, "Sending…");
      try {
        const { error } = await supabase.from("chat_messages").insert({ user_id: state.userId, message });
        if (error) throw error;
        $("chatInput").value = "";
        await loadChatMessages();
        renderChatMessages(true);
      } catch (error) {
        showToast(error.message || "Message could not be sent. Please try again.", true);
      } finally {
        setBusy(btn, false);
      }
    });

    /* Support */
    $("ticketForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("ticketSubmitBtn");
      const subject = $("tSubject").value.trim();
      const message = $("tMessage").value.trim();
      if (subject.length < 3 || message.length < 10) return showToast("Please add a subject (3+ characters) and a message (10+ characters).", true);
      setBusy(btn, true, "Sending…");
      try {
        const { error } = await supabase.from("support_tickets").insert({ user_id: state.userId, subject, message });
        if (error) throw error;
        $("ticketForm").reset();
        showToast("Support ticket submitted.");
        await loadAll();
      } catch (err) {
        showToast(err.message || "Could not submit your ticket.", true);
      } finally {
        setBusy(btn, false);
      }
    });

    /* Profile avatar upload */
    $('profileAvatarLg').addEventListener('click', () => $('profileAvatarInput').click());

    async function resizeAvatarImage(file) {
      if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        throw new Error('Choose a JPG, PNG, or WebP photo from your gallery.');
      }
      if (file.size > 15 * 1024 * 1024) throw new Error('Please choose a photo smaller than 15 MB.');
      let bitmap;
      if (typeof createImageBitmap === 'function') {
        bitmap = await createImageBitmap(file);
      } else {
        bitmap = await new Promise((resolve, reject) => {
          const objectUrl = URL.createObjectURL(file);
          const image = new Image();
          image.onload = () => { URL.revokeObjectURL(objectUrl); resolve(image); };
          image.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error('This photo could not be opened.')); };
          image.src = objectUrl;
        });
      }
      const sourceWidth = bitmap.width || bitmap.naturalWidth;
      const sourceHeight = bitmap.height || bitmap.naturalHeight;
      const maxDimension = 512;
      const scale = Math.min(1, maxDimension / Math.max(sourceWidth, sourceHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(sourceWidth * scale));
      canvas.height = Math.max(1, Math.round(sourceHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('This photo could not be prepared on this device.');
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      if (typeof bitmap.close === 'function') bitmap.close();
      const toBlob = (type) => new Promise((resolve) => canvas.toBlob(resolve, type, 0.86));
      let blob = await toBlob('image/webp');
      if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg');
      if (!blob || blob.size > 2 * 1024 * 1024) throw new Error('This photo is still too large. Please choose another image.');
      return { blob, contentType: blob.type, extension: blob.type === 'image/webp' ? 'webp' : 'jpg' };
    }

    $('profileAvatarInput').addEventListener('change', async (event) => {
      const file = event.target.files && event.target.files[0];
      if (!file || !state.userId) return;
      const button = $('profileAvatarLg');
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      let uploadedPath = null;
      try {
        const prepared = await resizeAvatarImage(file);
        const oldPath = state.profile && state.profile.avatar_path ? state.profile.avatar_path : null;
        uploadedPath = state.userId + '/' + crypto.randomUUID() + '.' + prepared.extension;
        const { error: uploadError } = await supabase.storage.from('avatars').upload(uploadedPath, prepared.blob, {
          contentType: prepared.contentType, cacheControl: '3600', upsert: false,
        });
        if (uploadError) throw uploadError;
        const imageDataUrl = await loadAvatarDataUrl(uploadedPath, true);
        const { error: profileError } = await supabase.from('profiles').update({ avatar_path: uploadedPath }).eq('id', state.userId);
        if (profileError) throw profileError;
        state.profile = { ...state.profile, avatar_path: uploadedPath };
        state.avatarUrl = imageDataUrl;
        state.avatarRetryPath = null;
        try { localStorage.removeItem("earntaka_avatar_url_" + state.userId); } catch {}
        if (oldPath && oldPath !== uploadedPath) {
          const { error: removeError } = await supabase.storage.from('avatars').remove([oldPath]);
          if (removeError) console.warn('Previous profile photo could not be cleaned up.');
        }
        renderProfile();
        showToast('Profile photo updated.');
        uploadedPath = null;
      } catch (error) {
        if (uploadedPath) await supabase.storage.from('avatars').remove([uploadedPath]).catch(() => {});
        showToast(error.message || 'Could not update your profile photo.', true);
      } finally {
        button.disabled = false;
        button.removeAttribute('aria-busy');
        event.target.value = '';
      }
    });
    /* Profile */
    $("profileForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("profileSaveBtn");
      const name = $("pName").value.trim();
      if (!isValidName(name)) return showToast("Display name must be 2–30 characters: letters, numbers, spaces, dots, dashes or underscores.", true);
      setBusy(btn, true, "Saving…");
      try {
        const { error } = await supabase.from("profiles").update({ display_name: name }).eq("id", state.userId);
        if (error) throw error;
        showToast("Display name saved.");
        await loadAll();
      } catch (err) {
        showToast(err.message || "Could not save your name.", true);
      } finally {
        setBusy(btn, false);
      }
    });

    /* Account deletion */
    $("deletionForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (state.deletion && state.deletion.status !== "rejected") return;
      const ok = confirm("Submit a permanent account deletion request? Once it is processed, your account cannot be recovered.");
      if (!ok) return;
      const btn = $("deletionSubmitBtn");
      setBusy(btn, true, "Submitting…");
      try {
        const reason = $("dReason").value.trim().slice(0, 300);
        const { error } = await supabase.from("account_deletion_requests").insert({ user_id: state.userId, reason });
        if (error) throw error;
        showToast("Account deletion request submitted.");
        await loadAll();
      } catch (err) {
        showToast(err.message || "Could not submit the request.", true);
      } finally {
        setBusy(btn, false);
      }
    });

   + (num(claim.offer_value_cents) / 100).toFixed(2) + ' offer</strong><span style="color:' + statusColor + ';font-weight:700;">' + esc(status) + '</span></div><div class="list-meta">Bonus: ' + num(claim.reward_coins) + ' coins · ' + esc(fmtDate(claim.created_at)) + '</div>' + action + '</div>';
        }).join('') : '<div class="empty-box">No bonus rewards yet. Complete eligible partner offers to unlock bonus claims.</div>';
      }
    }

    async function claimReward(claimId, button) {
      setBusy(button, true, "Checking funds…");
      try {
        const { data, error } = await supabase.rpc("claim_reward", { p_claim_id: claimId });
        if (error) throw error;
        if (!data?.success) {
          const messages = {
            insufficient_cleared_funds: "This bonus is waiting for sufficient provider payments to clear. Please check again later.",
            reward_budget_exhausted: "The current reward budget has been used. More bonuses may become available next month.",
            campaign_budget_exhausted: "This campaign has reached its reward limit.",
            campaign_disabled: "This campaign is no longer active.",
            offer_invalid_or_reversed: "This offer was reversed or could not be verified, so the bonus is unavailable.",
            not_eligible: "This bonus is not eligible to claim.",
          };
          showToast(messages[data?.reason] || "This bonus cannot be claimed right now.", true);
        } else {
          showToast(data.already_claimed ? "This bonus was already claimed." : "Bonus claimed successfully: +" + num(data.coins_credited) + " coins!");
          playCoinSound();
        }
        await Promise.all([loadBalance(), loadLedger(), loadRewardData()]);
        renderAll();
      } catch (error) {
        console.error("Reward claim failed", error);
        showToast("Could not claim this reward. Please try again.", true);
      } finally {
        setBusy(button, false);
      }
    }

    function renderLedger() {
      renderList($("ledgerList"), state.ledger, "No ledger entries yet.", ledgerItem);
    }

    function renderWithdrawals() {
      renderList($("withdrawalList"), state.withdrawals, "No withdrawal requests yet.", withdrawalItem);
    }

    function renderTickets() {
      renderList($("ticketList"), state.tickets, "No support tickets yet.", (t) => item(
        `<strong>${esc(t.subject)}</strong> <span class="meta-pill">${esc(t.status)}</span>` +
        `<div class="list-meta">${esc(t.message)}</div>` +
        `${t.admin_reply ? `<div class="list-meta" style="color:#6ee7b7;margin-top:6px;">Support reply: ${esc(t.admin_reply)}</div>` : ""}` +
        `<div class="list-meta">${fmtDate(t.created_at)}</div>`
      ));
    }

    function renderDeletion() {
      const d = state.deletion;
      $("deletionStatus").textContent = d ? `Latest request: ${String(d.status).toUpperCase()} (${fmtDate(d.created_at)})` : "";
      const locked = !!d && d.status !== "rejected";
      $("deletionSubmitBtn").disabled = locked;
      $("dReason").disabled = locked;
    }

    async function loadNotifications() {
      const { data, error } = await supabase.from("user_notifications")
        .select("id, notification_type, title, body, metadata, read_at, created_at")
        .order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      state.notifications = data || [];
    }

    function renderNotifications() {
      const list = state.notifications;
      renderList($("notificationsList"), list, "No notifications yet.", (n) => item(
        `<div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;"><strong>${esc(n.title)}</strong><span class="meta-pill">${n.read_at ? "Read" : "Unread"}</span></div><div class="list-meta">${esc(n.body)} • ${fmtDate(n.created_at)}</div>` +
        `${n.read_at ? "" : `<button class="btn btn-dark btn-sm" type="button" data-notification-read="${esc(n.id)}" style="margin-top:8px;">Mark as read</button>`}`
      ));
      const unread = list.filter((n) => !n.read_at).length;
      $("notifDot").classList.toggle("hidden", unread === 0);
      const markAll = $("markAllNotificationsReadBtn");
      if (markAll) {
        markAll.disabled = unread === 0;
        markAll.textContent = unread ? `Mark all as read (${unread})` : "All caught up";
      }
    }

    function renderAll() {
      renderOfferwalls();
      renderSurveyProviders();
      renderChatMessages(true);
      renderBalance();
      renderProfile();
      renderLedger();
      renderWithdrawals();
      renderTickets();
      renderDeletion();
      renderNotifications();
    }

    /* ---------- Interactions ---------- */
    $("notifBtn").addEventListener("click", () => {
      renderNotifications();
      switchView("view-notifications");
    });

    async function markNotificationRead(notificationId) {
      const { error } = await supabase.from("user_notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("id", notificationId)
        .is("read_at", null);
      if (error) {
        showToast("Could not mark this notification as read.", true);
        return;
      }
      await loadNotifications();
      renderNotifications();
    }

    $("notificationsList").addEventListener("click", async (event) => {
      const button = event.target.closest("[data-notification-read]");
      if (!button) return;
      button.disabled = true;
      await markNotificationRead(button.dataset.notificationRead);
    });

    $("markAllNotificationsReadBtn").addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      const { error } = await supabase.from("user_notifications")
        .update({ read_at: new Date().toISOString() })
        .is("read_at", null);
      if (error) {
        showToast("Could not mark notifications as read.", true);
        button.disabled = false;
        return;
      }
      await loadNotifications();
      renderNotifications();
      showToast("All notifications marked as read.");
    });

    $("refreshLedgerBtn").addEventListener("click", async (e) => {
      setBusy(e.currentTarget, true, "Refreshing…");
      await loadAll();
      setBusy(e.currentTarget, false);
    });

    $("profileLogoutBtn").addEventListener("click", async (e) => {
      setBusy(e.currentTarget, true, "Logging out…");
      await supabase.auth.signOut();
      setBusy(e.currentTarget, false);
      showToast("You are logged out.");
      switchView("view-earn");
    });

    /* Cashout */
    function updateFeePreview() {
      const method = $("wMethod").value;
      const coins = num($("wCoins").value);
      const fee = state.fees.get(method) ?? 0;
      const net = Math.max(0, coins - fee);
      $("feePreview").textContent = `Fee: ${fee} coins • Net payout: ${net} coins ($${coinsToUsd(net)} USD)`;
    }
    $("wMethod").addEventListener("change", updateFeePreview);
    $("wCoins").addEventListener("input", updateFeePreview);
    // Changing the request invalidates its idempotency key, so a new request is never mistaken for a retry.
    ["wMethod", "wCoins", "wDest"].forEach((id) => $(id).addEventListener("input", () => { state.withdrawKey = null; }));

    $("cashoutForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("cashoutSubmitBtn");
      const method = "LTC";
      const coins = Number($("wCoins").value);
      const dest = $("wDest").value.trim();

      if (method !== "LTC" || !state.fees.has("LTC")) return showToast("LTC withdrawals are currently unavailable.", true);
      if (!Number.isInteger(coins) || coins < CONFIG.MIN_WITHDRAW_COINS) return showToast(`The minimum withdrawal is ${CONFIG.MIN_WITHDRAW_COINS} coins.`, true);
      if (coins > state.balance) return showToast(`You have ${state.balance} coins available.`, true);
      if (dest.length < 4 || dest.length > 120) return showToast("Please enter a valid payout destination.", true);
      const fee = state.fees.get(method) || 0;
      if (coins - fee <= 0) return showToast("The amount must be higher than the fee.", true);

      const ok = confirm(
        `Request ${coins} coins to your Litecoin (LTC) wallet?\n` +
        `Fee: ${fee} coins. Net payout: ${coins - fee} coins.\n` +
        `Every withdrawal is reviewed manually.`
      );
      if (!ok) return;

      state.withdrawKey = state.withdrawKey || crypto.randomUUID();
      setBusy(btn, true, "Submitting…");
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) throw new Error("Please sign in again.");
        const res = await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/earntaka-create-withdrawal`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${session.access_token}`,
            "apikey": CONFIG.SUPABASE_PUBLISHABLE_KEY,
          },
          body: JSON.stringify({ request_key: state.withdrawKey, coins, method, destination: dest }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || `Withdrawal failed (${res.status}).`);
        state.withdrawKey = null;
        $("wDest").value = "";
        showToast("Withdrawal submitted for manual review.");
        await loadAll();
      } catch (err) {
        // Keep the key on network failure so a retry of the same request cannot create a second withdrawal.
        showToast(err.message || "Withdrawal failed. Please try again.", true);
      } finally {
        setBusy(btn, false);
      }
    });

    /* Community chat */
    $("chatForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.userId) return showToast("Sign in to send a message.", true);
      const message = $("chatInput").value.trim();
      if (!message || message.length > 1000) return showToast("Messages must be between 1 and 1,000 characters.", true);
      const btn = $("chatSendBtn");
      setBusy(btn, true, "Sending…");
      try {
        const { error } = await supabase.from("chat_messages").insert({ user_id: state.userId, message });
        if (error) throw error;
        $("chatInput").value = "";
        await loadChatMessages();
        renderChatMessages(true);
      } catch (error) {
        showToast(error.message || "Message could not be sent. Please try again.", true);
      } finally {
        setBusy(btn, false);
      }
    });

    /* Support */
    $("ticketForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("ticketSubmitBtn");
      const subject = $("tSubject").value.trim();
      const message = $("tMessage").value.trim();
      if (subject.length < 3 || message.length < 10) return showToast("Please add a subject (3+ characters) and a message (10+ characters).", true);
      setBusy(btn, true, "Sending…");
      try {
        const { error } = await supabase.from("support_tickets").insert({ user_id: state.userId, subject, message });
        if (error) throw error;
        $("ticketForm").reset();
        showToast("Support ticket submitted.");
        await loadAll();
      } catch (err) {
        showToast(err.message || "Could not submit your ticket.", true);
      } finally {
        setBusy(btn, false);
      }
    });

    /* Profile avatar upload */
    $('profileAvatarLg').addEventListener('click', () => $('profileAvatarInput').click());

    async function resizeAvatarImage(file) {
      if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        throw new Error('Choose a JPG, PNG, or WebP photo from your gallery.');
      }
      if (file.size > 15 * 1024 * 1024) throw new Error('Please choose a photo smaller than 15 MB.');
      let bitmap;
      if (typeof createImageBitmap === 'function') {
        bitmap = await createImageBitmap(file);
      } else {
        bitmap = await new Promise((resolve, reject) => {
          const objectUrl = URL.createObjectURL(file);
          const image = new Image();
          image.onload = () => { URL.revokeObjectURL(objectUrl); resolve(image); };
          image.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error('This photo could not be opened.')); };
          image.src = objectUrl;
        });
      }
      const sourceWidth = bitmap.width || bitmap.naturalWidth;
      const sourceHeight = bitmap.height || bitmap.naturalHeight;
      const maxDimension = 512;
      const scale = Math.min(1, maxDimension / Math.max(sourceWidth, sourceHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(sourceWidth * scale));
      canvas.height = Math.max(1, Math.round(sourceHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('This photo could not be prepared on this device.');
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      if (typeof bitmap.close === 'function') bitmap.close();
      const toBlob = (type) => new Promise((resolve) => canvas.toBlob(resolve, type, 0.86));
      let blob = await toBlob('image/webp');
      if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg');
      if (!blob || blob.size > 2 * 1024 * 1024) throw new Error('This photo is still too large. Please choose another image.');
      return { blob, contentType: blob.type, extension: blob.type === 'image/webp' ? 'webp' : 'jpg' };
    }

    $('profileAvatarInput').addEventListener('change', async (event) => {
      const file = event.target.files && event.target.files[0];
      if (!file || !state.userId) return;
      const button = $('profileAvatarLg');
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      let uploadedPath = null;
      try {
        const prepared = await resizeAvatarImage(file);
        const oldPath = state.profile && state.profile.avatar_path ? state.profile.avatar_path : null;
        uploadedPath = state.userId + '/' + crypto.randomUUID() + '.' + prepared.extension;
        const { error: uploadError } = await supabase.storage.from('avatars').upload(uploadedPath, prepared.blob, {
          contentType: prepared.contentType, cacheControl: '3600', upsert: false,
        });
        if (uploadError) throw uploadError;
        const imageDataUrl = await loadAvatarDataUrl(uploadedPath, true);
        const { error: profileError } = await supabase.from('profiles').update({ avatar_path: uploadedPath }).eq('id', state.userId);
        if (profileError) throw profileError;
        state.profile = { ...state.profile, avatar_path: uploadedPath };
        state.avatarUrl = imageDataUrl;
        state.avatarRetryPath = null;
        try { localStorage.removeItem("earntaka_avatar_url_" + state.userId); } catch {}
        if (oldPath && oldPath !== uploadedPath) {
          const { error: removeError } = await supabase.storage.from('avatars').remove([oldPath]);
          if (removeError) console.warn('Previous profile photo could not be cleaned up.');
        }
        renderProfile();
        showToast('Profile photo updated.');
        uploadedPath = null;
      } catch (error) {
        if (uploadedPath) await supabase.storage.from('avatars').remove([uploadedPath]).catch(() => {});
        showToast(error.message || 'Could not update your profile photo.', true);
      } finally {
        button.disabled = false;
        button.removeAttribute('aria-busy');
        event.target.value = '';
      }
    });
    /* Profile */
    $("profileForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("profileSaveBtn");
      const name = $("pName").value.trim();
      if (!isValidName(name)) return showToast("Display name must be 2–30 characters: letters, numbers, spaces, dots, dashes or underscores.", true);
      setBusy(btn, true, "Saving…");
      try {
        const { error } = await supabase.from("profiles").update({ display_name: name }).eq("id", state.userId);
        if (error) throw error;
        showToast("Display name saved.");
        await loadAll();
      } catch (err) {
        showToast(err.message || "Could not save your name.", true);
      } finally {
        setBusy(btn, false);
      }
    });

    /* Account deletion */
    $("deletionForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (state.deletion && state.deletion.status !== "rejected") return;
      const ok = confirm("Submit a permanent account deletion request? Once it is processed, your account cannot be recovered.");
      if (!ok) return;
      const btn = $("deletionSubmitBtn");
      setBusy(btn, true, "Submitting…");
      try {
        const reason = $("dReason").value.trim().slice(0, 300);
        const { error } = await supabase.from("account_deletion_requests").insert({ user_id: state.userId, reason });
        if (error) throw error;
        showToast("Account deletion request submitted.");
        await loadAll();
      } catch (err) {
        showToast(err.message || "Could not submit the request.", true);
      } finally {
        setBusy(btn, false);
      }
    });

  