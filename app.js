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
    const isValidUsername = (v) => /^[a-z0-9][a-z0-9_]{2,19}$/.test(v);
    const isReservedIdentityName = (v) => /(^|[^a-z0-9])(admin|administrator|owner|moderator|manager|staff|support|team|official|employee|operator|helpdesk|earntaka|developer|founder|ceo|cto|security|service|agent)([a-z0-9_]*|$)/i.test(v.toLowerCase());
    function makeUsernameSuggestion() {
      const first = ["bright", "swift", "clever", "happy", "calm", "golden", "silver", "gentle", "brave", "lucky"];
      const second = ["otter", "falcon", "tiger", "panda", "comet", "river", "maple", "sparrow", "turtle", "fox"];
      const bytes = new Uint32Array(3);
      crypto.getRandomValues(bytes);
      const suffix = String(bytes[2] % 10000).padStart(4, "0");
      return first[bytes[0] % first.length] + second[bytes[1] % second.length] + suffix;
    }

    const state = {
      balance: 0,
      earningsSummary: null,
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
      ledgerChannel: null,
      withdrawalsChannel: null,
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
      "view-earn": "/",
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
      // Keep old /earn bookmarks working, but always use the homepage URL.
      if (path === "/earn") {
        window.history.replaceState(window.history.state, "", "/");
        return "view-earn";
      }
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
      if (isSignup) $("authUsername").value = makeUsernameSuggestion();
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
        const username = $("authUsername").value.trim().toLowerCase();
        const name = username;
        if (!isValidUsername(username)) return modalMsg("Username must be 3–20 characters and use only letters, numbers, or underscores.");
        if (isReservedIdentityName(username)) {
          return modalMsg("Staff titles such as Admin, Owner, Moderator, Manager and Support are reserved for EarnTaka staff.");
        }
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
          options: { data: { username, signup_country: signupCountry }, emailRedirectTo: window.location.origin },
        });
        setBusy(btn, false);
        if (error) {
          if (/already registered|already exists/i.test(error.message)) return modalMsg("This email address is already registered.");
          if (/database error saving new user|duplicate key|unique constraint|protected EarnTaka/i.test(error.message)) {
            $("authUsername").value = makeUsernameSuggestion();
            return modalMsg("That username is already taken or protected. A fresh username suggestion is ready; please choose another username.");
          }
          return modalMsg(error.message);
        }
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

    /* ---------- Reward and withdrawal sounds ---------- */
    let audioCtx = null;
    function unlockAudio() {
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        audioCtx = audioCtx || new Ctx();
        if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
      } catch (_) { /* audio is optional */ }
    }
    document.addEventListener("pointerdown", unlockAudio, { passive: true });
    document.addEventListener("keydown", unlockAudio);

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

    function playWithdrawalSound() {
      try {
        unlockAudio();
        if (!audioCtx) return;
        const start = audioCtx.currentTime;
        [659.25, 880, 1174.66].forEach((frequency, index) => {
          const at = start + index * 0.11;
          const oscillator = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          oscillator.type = "sine";
          oscillator.frequency.setValueAtTime(frequency, at);
          gain.gain.setValueAtTime(0.0001, at);
          gain.gain.exponentialRampToValueAtTime(0.16, at + 0.025);
          gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.38);
          oscillator.connect(gain);
          gain.connect(audioCtx.destination);
          oscillator.start(at);
          oscillator.stop(at + 0.4);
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
      state.surveyProviders = [];
      state.offerwallError = null;
      try {
        const headers = {
          "Content-Type": "application/json",
          "apikey": CONFIG.SUPABASE_PUBLISHABLE_KEY,
        };
        if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
        const response = await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/earntaka-public-offerwalls`, {
          method: "POST",
          headers,
          body: "{}",
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Offerwalls are temporarily unavailable.");
        state.offerwalls = Array.isArray(data.offerwall_providers) ? data.offerwall_providers : (Array.isArray(data.providers) ? data.providers : []);
        state.surveyProviders = Array.isArray(data.survey_providers) ? data.survey_providers : [];
        state.rewardCampaigns = Array.isArray(data.reward_campaigns) ? data.reward_campaigns : [];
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

    async function loadEarningsSummary() {
      try {
        const { data, error } = await supabase.rpc("get_my_earnings_summary");
        if (error) throw error;
        state.earningsSummary = data || null;
      } catch (error) {
        state.earningsSummary = null;
        console.warn("Earnings summary is temporarily unavailable.", error);
      }
    }

    async function loadProfile() {
      const { data, error } = await supabase
        .from("profiles")
        .select("username, display_name, created_at, country_code, avatar_path")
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
        .select("id, coins, entry_type, reference_id, description, created_at")
        .order("created_at", { ascending: false })
        .limit(CONFIG.LEDGER_LIMIT);
      if (error) throw error;
      const rows = data || [];
      const newestKey = rows[0] ? String(rows[0].id ?? rows[0].created_at) : null;
      state.lastLedgerKey = newestKey;
      state.ledger = rows;
    }

    async function loadRewardData() {
      if (!state.userId) {
        state.rewardClaims = [];
        return;
      }
      const { data, error } = await supabase.from("reward_claims")
        .select("id, campaign_id, provider, offer_value_cents, reward_coins, status, created_at, claimed_at")
        .order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      state.rewardClaims = data || [];
    }

    async function loadWithdrawals() {
      const { data, error } = await supabase
        .from("withdrawals")
        .select("id, coins, method, fee_coins, net_coins, status, admin_reference, rejection_reason, created_at, updated_at, paid_at")
        .order("created_at", { ascending: false })
        .limit(100);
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
      if (state.ledgerChannel) {
        supabase.removeChannel(state.ledgerChannel);
        state.ledgerChannel = null;
      }
      if (state.withdrawalsChannel) {
        supabase.removeChannel(state.withdrawalsChannel);
        state.withdrawalsChannel = null;
      }
      Object.assign(state, {
        balance: 0, earningsSummary: null, ledger: [], rewardCampaigns: [], rewardClaims: [], withdrawals: [], tickets: [], notifications: [], deletion: null,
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

    function renderTickerActivity(entry) {
      const isSignup = String(entry.label || '').trim().toLowerCase() === 'new account' || entry.type === 'signup';
      const activityLabel = isSignup ? 'Joined EarnTaka' : (entry.label || 'Activity');
      const amountMarkup = isSignup ? '' : `<strong class="ticker-amount">${esc(entry.amount || '—')}</strong>`;
      return `<span class="ticker-item"><strong class="ticker-name">${countryFlagImage(entry.country_code, "ticker-flag-img")}<span class="ticker-name-text">${esc(entry.name || 'EarnTaka member')}</span></strong><span class="ticker-label">${esc(activityLabel)}</span>${amountMarkup}<span class="ticker-time" data-created-at="${esc(entry.created_at || '')}">${esc(relativeActivityTime(entry.created_at))}</span></span>`;
    }

    function startTickerMarquee(items, cycleDuration) {
      const track = $('tickerTrack');
      if (!track) return;
      const orderedItems = [...items].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
      if (!orderedItems.length) {
        track.replaceChildren();
        return;
      }
      const sequence = orderedItems.map(renderTickerActivity).join('');
      // Two identical inline sequences make the marquee loop seamlessly.
      track.innerHTML = `<div class="ticker-sequence">${sequence}</div><div class="ticker-sequence" aria-hidden="true">${sequence}</div>`;
      track.style.setProperty('--ticker-cycle-duration', `${cycleDuration}ms`);
      track.classList.toggle('ticker-static', window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      updateTickerTimes();
    }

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
          const announcementText = esc(settings.announcement_text);
          banner.innerHTML = `<div class="announcement-viewport"><div class="announcement-track"><span>${announcementText}</span><span aria-hidden="true">${announcementText}</span></div></div>`;
          banner.style.backgroundColor = settings.announcement_background_color || 'transparent';
          banner.style.color = settings.announcement_text_color || '#f0fdf4';
          banner.style.fontSize = `${Number(settings.announcement_font_size_px) || 14}px`;
          banner.style.fontWeight = String(Number(settings.announcement_font_weight) || 700);
          banner.style.fontFamily = settings.announcement_font_family || 'inherit';
          banner.style.height = `${Number(settings.announcement_height_px) || 42}px`;
          banner.style.borderColor = settings.announcement_border_color || 'transparent';
          banner.style.borderRadius = `${Number(settings.announcement_border_radius_px) || 0}px`;
          const announcementTrack = banner.querySelector('.announcement-track');
          announcementTrack.style.animationDuration = `${Math.min(90000, Math.max(8000, Number(settings.announcement_speed_ms) || 28000))}ms`;
          banner.classList.add('active');
        } else {
          banner.classList.remove('active');
          banner.replaceChildren();
        }
        const items = settings.live_activity_enabled && Array.isArray(data.items) ? data.items : [];
        ticker.classList.toggle('hidden', !settings.live_activity_enabled || !items.length);
        if (!items.length) {
          track.replaceChildren();
          return;
        }
        startTickerMarquee(items, Math.min(300000, Math.max(12000, Number(settings.ticker_speed_ms) || 60000)));
        if (!tickerTimeInterval) tickerTimeInterval = setInterval(updateTickerTimes, 60_000);
      } catch (err) {
        console.warn('Presentation settings or live activity unavailable.');
        banner.classList.remove('active');
        ticker.classList.add('hidden');
        track.replaceChildren();
      }
    }

    function subscribeToLedger() {
      if (!state.userId || state.ledgerChannel) return;
      state.ledgerChannel = supabase
        .channel(`user-ledger-${state.userId}`)
        .on("postgres_changes", {
          event: "INSERT", schema: "public", table: "ledger",
          filter: `user_id=eq.${state.userId}`,
        }, async (payload) => {
          const entry = payload.new || {};
          if (num(entry.coins) <= 0) return;
          try {
            await Promise.all([loadLedger(), loadBalance()]);
            renderLedger();
            renderBalance();
            playCoinSound();
            showToast(`Verified task reward received: +${num(entry.coins)} coins!`);
          } catch (error) {
            console.warn("Reward activity refresh failed.", error);
          }
        })
        .subscribe();
    }

    function subscribeToWithdrawals() {
      if (!state.userId || state.withdrawalsChannel) return;
      state.withdrawalsChannel = supabase
        .channel(`user-withdrawals-${state.userId}`)
        .on("postgres_changes", {
          event: "UPDATE", schema: "public", table: "withdrawals",
          filter: `user_id=eq.${state.userId}`,
        }, async (payload) => {
          const before = payload.old || {};
          const after = payload.new || {};
          const knownWithdrawal = state.withdrawals.find((withdrawal) => String(withdrawal.id) === String(after.id));
          const previousStatus = knownWithdrawal?.status ?? before.status;
          if (previousStatus === after.status) return;
          try {
            await loadWithdrawals();
            renderWithdrawals();
            if (after.status === "paid") {
              playWithdrawalSound();
              showToast("Your Litecoin withdrawal has been paid.");
            } else if (after.status === "approved") {
              showToast("Your withdrawal has been approved.");
            } else if (after.status === "rejected") {
              showToast("Your withdrawal request was rejected.", true);
            }
          } catch (error) {
            console.warn("Withdrawal status refresh failed.", error);
          }
        })
        .subscribe();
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
          await loadOfferwalls(null);
          renderAll();
          return;
        }
        state.userId = session.user.id;
        state.email = session.user.email || "";
        subscribeToNotifications();
        subscribeToLedger();
        subscribeToWithdrawals();
        subscribeToCommunityChat();
        recordSecurityEvent(session);
        await Promise.all([loadOfferwalls(session), loadBalance(), loadEarningsSummary(), loadProfile(), loadLedger(), loadRewardData(), loadWithdrawals(), loadRecentOffers(), loadTickets(), loadDeletion(), loadNotifications(), loadChatMessages()]);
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

    function renderEarningsSummary() {
      const box = $("earningsSummary");
      if (!box) return;
      const summary = state.earningsSummary;
      if (!state.userId) { box.textContent = "Sign in to view your earnings summary."; return; }
      if (!summary) { box.textContent = "Your earnings summary is temporarily unavailable. Refresh to try again."; return; }
      const rows = [
        ["Offer rewards (net)", summary.provider_rewards_coins],
        ["Bonus rewards (net)", summary.bonus_rewards_coins],
        ["All rewards (net)", summary.total_rewards_coins],
        ["Last 30 days", summary.last_30_days_rewards_coins],
        ["Paid in Litecoin", summary.paid_ltc_net_coins],
        ["Pending / approved", summary.pending_withdrawal_coins],
      ];
      box.innerHTML = rows.map(([label, value]) => {
        const coins = num(value);
        return `<div class="earnings-summary-tile"><span>${esc(label)}</span><strong>${coins.toLocaleString()} coins</strong><small>≈ ${coinsToUsd(coins)} USD</small></div>`;
      }).join("");
    }

    const ledgerItem = (l) => {
      const coins = num(l.coins);
      const sign = coins > 0 ? "+" : "";
      const label = String(l.entry_type || "wallet activity").replaceAll("_", " ");
      return item(
        `<strong>${sign}${coins.toLocaleString()} coins</strong> <span class="meta-pill">${esc(label)}</span>` +
        `<div class="list-meta">${sign}${coinsToUsd(coins)} USD equivalent · ${esc(l.description || "Wallet activity")} · ${fmtDate(l.created_at)}</div>`
      );
    };

    const withdrawalItem = (w) => {
      const gross = num(w.coins), fee = num(w.fee_coins), net = num(w.net_coins);
      const status = String(w.status || "pending").toLowerCase();
      const statusText = status === "paid" ? "Paid — Litecoin sent" : status === "approved" ? "Approved — awaiting manual LTC transfer" : status === "rejected" ? "Rejected — reserved coins refunded" : "Pending — awaiting review and cleared funds";
      return item(
        `<strong>Litecoin (LTC) · ${gross.toLocaleString()} coins (≈ ${coinsToUsd(gross)} USD)</strong> <span class="meta-pill">${esc(status.toUpperCase())}</span>` +
        `<div class="list-meta">Fee: ${fee.toLocaleString()} coins · Net payout: ${net.toLocaleString()} coins (≈ ${coinsToUsd(net)} USD)</div>` +
        `<div class="list-meta">${esc(statusText)} · Requested ${fmtDate(w.created_at)} · Request #${esc(String(w.id || "").slice(0, 8))}</div>` +
        `${status === "paid" && w.paid_at ? `<div class="list-meta">Paid ${fmtDate(w.paid_at)}</div>` : ""}` +
        `${w.admin_reference ? `<div class="list-meta">LTC transaction reference: ${esc(w.admin_reference)}</div>` : ""}` +
        `${status === "rejected" && w.rejection_reason ? `<div class="list-meta">Reason: ${esc(w.rejection_reason)}</div>` : ""}`
      );
    };

    function renderProviderList(targetId, providers, options) {
      const box = $(targetId);
      if (!box) return;
      box.replaceChildren();
      const empty = document.createElement("div");
      empty.className = "empty-box";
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
        const hasSafeUrl = typeof url === "string" && url.startsWith("https://");
        const card = document.createElement("div");
        card.className = "list-item";
        const title = document.createElement("strong");
        title.textContent = provider.name || options.defaultName;
        const note = document.createElement("div");
        note.className = "list-meta";
        note.textContent = provider.public_note || options.defaultNote;
        if (hasSafeUrl) {
          const open = document.createElement("a");
          open.className = "btn btn-blue btn-sm";
          open.href = url;
          open.target = "_blank";
          open.rel = "noopener noreferrer";
          open.referrerPolicy = "no-referrer";
          open.textContent = options.buttonText;
          card.append(title, note, open);
        } else {
          const signIn = document.createElement("button");
          signIn.className = "btn btn-blue btn-sm";
          signIn.type = "button";
          signIn.dataset.auth = "signup";
          signIn.textContent = "Sign up to start";
          card.append(title, note, signIn);
        }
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
        .select("id,user_id,sender_name,sender_country_code,sender_is_admin,sender_title,message,created_at")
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
          const flagCode = String(message.sender_country_code || "").trim().toLowerCase();
          if (/^[a-z]{2}$/.test(flagCode) && flagCode !== "xx" && flagCode !== "t1") {
            const flagNode = document.createElement("img");
            flagNode.className = "chat-flag-img";
            flagNode.src = `https://flagcdn.com/w40/${flagCode}.png`;
            flagNode.alt = `${countryDisplayName(flagCode)} flag`;
            flagNode.width = 20;
            flagNode.height = 15;
            flagNode.loading = "lazy";
            flagNode.decoding = "async";
            head.appendChild(flagNode);
          }
          const name = document.createElement("span");
          name.textContent = message.sender_name || "EarnTaka member";
          head.appendChild(name);
          if (message.sender_is_admin) {
            const badge = document.createElement("span");
            badge.className = "chat-admin-tag";
            badge.textContent = message.sender_title || "ADMIN";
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

    function countryFlagImage(code, className = "country-flag-img") {
      const normalized = String(code || "").trim().toLowerCase();
      if (!/^[a-z]{2}$/.test(normalized) || normalized === "xx" || normalized === "t1") return "";
      const label = countryDisplayName(normalized.toUpperCase());
      return `<img class="${className}" src="https://flagcdn.com/w40/${normalized}.png" alt="${esc(label)} flag" width="20" height="15" loading="lazy" decoding="async" />`;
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
      const username = (p && p.username) || state.email.split('@')[0] || 'member';
      const name = '@' + username;
      const initial = username.charAt(0).toUpperCase();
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
      $('profileCountry').innerHTML = profileCountryCode
        ? countryFlagImage(profileCountryCode, "profile-flag-img") + `<span>${esc(countryDisplayName(profileCountryCode))}</span>`
        : 'Country unavailable';
      $('profileUid').textContent = state.userId || '—';
      $('pUsername').value = (p && p.username) || '';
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
      if (content) content.classList.remove("hidden");
      const claimsSection = $("rewardClaimsSection");
      if (claimsSection) claimsSection.classList.toggle("hidden", !state.userId);
      const guestClaimsNote = $("rewardGuestNote");
      if (guestClaimsNote) guestClaimsNote.classList.toggle("hidden", !!state.userId);

      const campaignsBox = $("rewardCampaigns");
      if (campaignsBox) {
        campaignsBox.innerHTML = state.rewardCampaigns.length
          ? state.rewardCampaigns.map((campaign) => {
              const threshold = (num(campaign.min_offer_value_cents) / 100).toFixed(2);
              const bonus = num(campaign.reward_coins);
              return '<div class="list-item"><div style="display:flex;justify-content:space-between;gap:10px;align-items:center;"><strong>' +
                esc(campaign.name) + '</strong><strong style="color:#86efac;">+' + bonus +
                ' coins</strong></div><div class="list-meta">Complete an eligible offer worth $' +
                threshold + ' or more. Bonus is separate from your normal offer earnings.</div></div>';
            }).join("")
          : '<div class="empty-box">No bonus campaigns are active yet. New rewards will appear here when EarnTaka partner campaigns are enabled.</div>';
      }

      const claimsBox = $("rewardClaimsList");
      if (claimsBox) {
        const activeCampaignIds = new Set(state.rewardCampaigns.map((campaign) => campaign.id));
        claimsBox.innerHTML = state.rewardClaims.length
          ? state.rewardClaims.map((claim) => {
              const status = claim.status === "eligible" ? "Verified · check cleared funds"
                : claim.status === "claimed" ? "Claimed"
                : claim.status === "reversed" ? "Reversed"
                : claim.status === "rejected" ? "Rejected" : claim.status;
              const canClaim = claim.status === "eligible" && activeCampaignIds.has(claim.campaign_id);
              const action = canClaim
                ? '<button class="btn btn-green btn-sm" type="button" data-claim-reward="' + esc(claim.id) + '">Check &amp; claim +' + num(claim.reward_coins) + ' coins</button>'
                : "";
              const statusColor = claim.status === "claimed" ? "#86efac"
                : claim.status === "eligible" ? "#fcd34d" : "#9aa8c2";
              return '<div class="list-item"><div style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap;"><strong>' +
                esc(claim.provider || "Offerwall") + ' · +' + num(claim.reward_coins) +
                ' coins</strong><span style="color:' + statusColor + ';font-weight:700;">' + esc(status) +
                '</span></div><div class="list-meta">$' + (num(claim.offer_value_cents) / 100).toFixed(2) +
                ' offer · ' + fmtDate(claim.created_at) + '</div>' + action + '</div>';
            }).join("")
          : '<div class="empty-box">No bonus rewards yet. Complete eligible partner offers to unlock bonus claims.</div>';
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
      const card = $("ledgerCard");
      if (card) card.classList.toggle("hidden", !state.userId);
      if (!state.userId) return;
      renderList($("ledgerList"), state.ledger, "No ledger entries yet.", ledgerItem);
    }

    function renderWithdrawals() {
      renderList($("withdrawalList"), state.withdrawals, "No withdrawal requests yet.", withdrawalItem);
      if (!state.userId) $("withdrawalList").textContent = "Sign in to view your withdrawal history and status.";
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
      renderEarningsSummary();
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
        playWithdrawalSound();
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
      const username = $("pUsername").value.trim().toLowerCase();
      if (!isValidUsername(username)) return showToast("Username must be 3–20 characters and use only letters, numbers, or underscores.", true);
      setBusy(btn, true, "Saving…");
      try {
        if (isReservedIdentityName(username)) {
          throw new Error("Staff titles such as Admin, Owner, Moderator, Manager and Support are reserved for EarnTaka staff.");
        }
        const { error } = await supabase.from("profiles").update({ username }).eq("id", state.userId);
        if (error) {
          if (error.code === "23505") throw new Error("That username is already in use.");
          throw error;
        }
        showToast("Username updated.");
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

  