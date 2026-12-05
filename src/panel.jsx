// Řídicí panel R.P. – zdroják hlavní aplikace (React z CDN).
// Build: ./build.sh  →  panel.js (načítá ho index.html). Upravuj jen tenhle soubor, ne panel.js.

const { useState, useEffect, useMemo, useRef } = React,
  LI = window.LucideReact || window.lucideReact || {};
function Icon({ name, size = 16, ...p }) {
  const C = LI[name];
  return C ? React.createElement(C, { size, strokeWidth: 1.9, "aria-hidden": "true", ...p }) : null;
}
const KEY = "rpdash.v1.",
  CFG = window.RP_CONFIG || {},
  SYNC_KEYS = [
    "events3",
    "tests",
    "tasks",
    "shop",
    "subs",
    "goals2",
    "cal",
    "icsUrl",
    "calHidden",
    "reminders",
    "people",
    "watchers",
    "notifSettings",
    "health",
  ],
  Sync = (() => {
    const ls = {
        get(k) {
          try {
            const r = localStorage.getItem(KEY + k);
            return r == null ? void 0 : JSON.parse(r);
          } catch {
            return;
          }
        },
        set(k, v) {
          try {
            localStorage.setItem(KEY + k, JSON.stringify(v));
          } catch {}
        },
      },
      listeners = new Map(),
      statusFns = new Set(),
      timers = {};
    let client = null,
      user = null,
      status = "off",
      lastErr = "",
      channel = null,
      pulling = null,
      dirty = ls.get("__dirty") || {};
    const setDirty = (k, on) => {
        (on ? (dirty[k] = 1) : delete dirty[k], ls.set("__dirty", dirty));
      },
      setStatus = (s, err) => {
        ((status = s), (lastErr = err || ""), statusFns.forEach((f) => f({ status, user, err: lastErr })));
      },
      emit = (k, v) => {
        (ls.set(k, v), (listeners.get(k) || []).forEach((f) => f(v)));
      };
    async function push(k) {
      if (!client || !user) return !1;
      const value = ls.get(k);
      if (value === void 0) return (setDirty(k, !1), !0);
      const { error } = await client
        .from("kv")
        .upsert(
          { user_id: user.id, key: k, value, updated_at: new Date().toISOString() },
          { onConflict: "user_id,key" },
        );
      return error
        ? (setStatus("error", error.message), !1)
        : (setDirty(k, !1), Object.keys(dirty).length || setStatus("ok"), !0);
    }
    async function pullNow() {
      if (!client || !user) return;
      setStatus("syncing");
      const { data, error } = await client.from("kv").select("key,value");
      if (error) {
        setStatus(
          "error",
          navigator.onLine
            ? error.message
            : "Jsi offline. Zm\u011Bny se ode\u0161lou, a\u017E bude\u0161 online.",
        );
        return;
      }
      const remote = new Map(data.map((r) => [r.key, r.value]));
      for (const k of SYNC_KEYS) {
        if (dirty[k]) {
          await push(k);
          continue;
        }
        remote.has(k) ? emit(k, remote.get(k)) : ls.get(k) !== void 0 && (setDirty(k, !0), await push(k));
      }
      status === "syncing" && setStatus("ok");
    }
    const pull = () => (
      pulling ||
        (pulling = pullNow().finally(() => {
          pulling = null;
        })),
      pulling
    );
    function subscribe() {
      (channel && client.removeChannel(channel),
        (channel = client
          .channel("kv-" + user.id)
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "kv", filter: "user_id=eq." + user.id },
            (p) => {
              const r = p.new;
              r && SYNC_KEYS.includes(r.key) && !dirty[r.key] && emit(r.key, r.value);
            },
          )
          .subscribe()));
    }
    async function onUser(u) {
      if (((user = u), !u)) {
        (channel && (client.removeChannel(channel), (channel = null)), setStatus("signedout"));
        return;
      }
      (await pull(), subscribe());
    }
    function init() {
      if (!CFG.supabaseUrl || !CFG.supabaseKey || !window.supabase) {
        setStatus("off");
        return;
      }
      ((client = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
        auth: { persistSession: !0, autoRefreshToken: !0 },
      })),
        setStatus("signedout"),
        client.auth.getSession().then(({ data }) => onUser(data.session ? data.session.user : null)),
        client.auth.onAuthStateChange((ev, session) => {
          const u = session ? session.user : null;
          (u && u.id) !== (user && user.id) && onUser(u);
        }),
        document.addEventListener("visibilitychange", () => {
          document.visibilityState === "visible" && user && pull();
        }),
        window.addEventListener("online", () => {
          user && pull();
        }));
    }
    return {
      init,
      pull,
      get client() {
        return client;
      },
      get user() {
        return user;
      },
      on(k, f) {
        return (
          listeners.has(k) || listeners.set(k, new Set()),
          listeners.get(k).add(f),
          () => listeners.get(k).delete(f)
        );
      },
      onStatus(f) {
        return (statusFns.add(f), f({ status, user, err: lastErr }), () => statusFns.delete(f));
      },
      changed(k) {
        !SYNC_KEYS.includes(k) ||
          !user ||
          (setDirty(k, !0),
          setStatus("syncing"),
          clearTimeout(timers[k]),
          (timers[k] = setTimeout(() => push(k), 800)));
      },
      async token() {
        if (!client) return null;
        const { data } = await client.auth.getSession();
        return data.session ? data.session.access_token : null;
      },
    };
  })();
Sync.init();
function useSyncStatus() {
  const [s, setS] = useState({ status: "off", user: null, err: "" });
  return (useEffect(() => Sync.onStatus(setS), []), s);
}
function SyncChip({ onClick }) {
  const { status } = useSyncStatus(),
    map = {
      off: ["", "HardDrive", "Jen v tomto za\u0159\xEDzen\xED"],
      signedout: ["chip-mid", "LogIn", "P\u0159ihl\xE1sit"],
      syncing: ["", "RefreshCw", "Synchronizuji\u2026"],
      ok: ["chip-ok", "Cloud", "Synchronizov\xE1no"],
      error: ["chip-hi", "CloudOff", "Nesynchronizov\xE1no"],
    },
    [cls, icon, txt] = map[status] || map.off;
  return React.createElement(
    "button",
    { type: "button", className: "chip " + cls, style: { padding: "6px 11px" }, onClick },
    React.createElement(Icon, { name: icon, size: 13 }),
    txt,
  );
}
function AccountPanel() {
  const { status, user, err } = useSyncStatus(),
    [email, setEmail] = useState(""),
    [pw, setPw] = useState(""),
    [msg, setMsg] = useState(""),
    [busy, setBusy] = useState(!1),
    run = async (fn) => {
      (setBusy(!0), setMsg(""));
      try {
        await fn();
      } finally {
        setBusy(!1);
      }
    },
    signIn = (e) => {
      (e.preventDefault(),
        run(async () => {
          const { error } = await Sync.client.auth.signInWithPassword({ email: email.trim(), password: pw });
          error &&
            setMsg(
              /confirm/i.test(error.message)
                ? "Nejd\u0159\xEDv potvr\u010F e\u2011mail. Odkaz ti p\u0159i\u0161el do schr\xE1nky."
                : "P\u0159ihl\xE1\u0161en\xED se nepovedlo. Zkontroluj e\u2011mail a heslo.",
            );
        }));
    },
    signUp = () =>
      run(async () => {
        if (pw.length < 8) {
          setMsg("Heslo mus\xED m\xEDt aspo\u0148 8 znak\u016F.");
          return;
        }
        const { data, error } = await Sync.client.auth.signUp({
          email: email.trim(),
          password: pw,
          options: { emailRedirectTo: location.origin + location.pathname },
        });
        error
          ? setMsg("\xDA\u010Det se nepoda\u0159ilo vytvo\u0159it: " + error.message)
          : data.session ||
            setMsg(
              "Hotovo. Potvr\u010F e\u2011mail p\u0159es odkaz ve schr\xE1nce a pak se tady p\u0159ihlas.",
            );
      });
  return status === "off"
    ? React.createElement(
        "p",
        { className: "text-sm text-muted" },
        "Synchronizace zat\xEDm nen\xED nastaven\xE1. Data se ukl\xE1daj\xED jen v tomto za\u0159\xEDzen\xED. Do souboru ",
        React.createElement("code", { className: "font-mono" }, "config.js"),
        " je pot\u0159eba doplnit adresu a kl\xED\u010D ze Supabase.",
      )
    : user
      ? React.createElement(
          "div",
          { className: "flex flex-col gap-3 text-sm" },
          React.createElement(
            "div",
            { className: "flex items-center gap-2" },
            React.createElement(Icon, { name: "UserCheck", size: 16, className: "text-ok" }),
            "P\u0159ihl\xE1\u0161en jako ",
            React.createElement("b", { className: "break-all" }, user.email),
          ),
          React.createElement(
            "div",
            { className: "text-muted" },
            status === "ok"
              ? "V\u0161echno je synchronizovan\xE9."
              : status === "syncing"
                ? "Synchronizuji\u2026"
                : status === "error"
                  ? "Posledn\xED synchronizace selhala: " + err
                  : "",
          ),
          React.createElement(
            "div",
            { className: "flex flex-wrap gap-2" },
            React.createElement(
              "button",
              { className: "btn", type: "button", onClick: () => Sync.pull() },
              React.createElement(Icon, { name: "RefreshCw", size: 14 }),
              "Synchronizovat te\u010F",
            ),
            React.createElement(
              "button",
              { className: "btn", type: "button", onClick: () => Sync.client.auth.signOut() },
              React.createElement(Icon, { name: "LogOut", size: 14 }),
              "Odhl\xE1sit",
            ),
          ),
        )
      : React.createElement(
          "form",
          { onSubmit: signIn, className: "flex flex-col gap-3 text-sm" },
          React.createElement(
            "p",
            { className: "text-muted" },
            "P\u0159ihlas se stejn\xFDm \xFA\u010Dtem na Macu, iPadu i iPhonu a v\u0161ude uvid\xED\u0161 stejn\xE1 data.",
          ),
          React.createElement(
            "label",
            { className: "flex flex-col gap-1" },
            React.createElement("span", { className: "label" }, "E\u2011mail"),
            React.createElement("input", {
              id: "acc-email",
              type: "email",
              autoComplete: "email",
              className: "field",
              value: email,
              onChange: (e) => setEmail(e.target.value),
              required: !0,
            }),
          ),
          React.createElement(
            "label",
            { className: "flex flex-col gap-1" },
            React.createElement("span", { className: "label" }, "Heslo"),
            React.createElement("input", {
              id: "acc-pw",
              type: "password",
              autoComplete: "current-password",
              className: "field",
              value: pw,
              onChange: (e) => setPw(e.target.value),
              required: !0,
            }),
          ),
          React.createElement(
            "div",
            { className: "flex flex-wrap gap-2" },
            React.createElement(
              "button",
              { className: "btn btn-primary", type: "submit", disabled: busy },
              React.createElement(Icon, { name: "LogIn", size: 14 }),
              "P\u0159ihl\xE1sit",
            ),
            React.createElement(
              "button",
              { className: "btn", type: "button", disabled: busy || !email || !pw, onClick: signUp },
              "Vytvo\u0159it \xFA\u010Det",
            ),
          ),
          msg && React.createElement("p", { style: { color: "var(--accent)" } }, msg),
        );
}
function usePersist(key, init) {
  const [v, setV] = useState(() => {
      try {
        const r = localStorage.getItem(KEY + key);
        if (r != null) return JSON.parse(r);
      } catch {}
      return typeof init == "function" ? init() : init;
    }),
    cur = useRef(v),
    first = useRef(!0),
    fromRemote = useRef(!1);
  return (
    (cur.current = v),
    useEffect(
      () =>
        Sync.on(key, (val) => {
          JSON.stringify(val) !== JSON.stringify(cur.current) && ((fromRemote.current = !0), setV(val));
        }),
      [key],
    ),
    useEffect(() => {
      try {
        localStorage.setItem(KEY + key, JSON.stringify(v));
      } catch {}
      if (first.current) {
        first.current = !1;
        return;
      }
      if (fromRemote.current) {
        fromRemote.current = !1;
        return;
      }
      Sync.changed(key);
    }, [key, v]),
    [v, setV]
  );
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
  pad = (n) => String(n).padStart(2, "0"),
  toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
  parse = (s) => {
    const [y, m, d] = s.split("-").map(Number);
    return new Date(y, m - 1, d);
  },
  TODAY = toISO(new Date()),
  diffDays = (s) => Math.round((parse(s) - parse(TODAY)) / 864e5),
  fmtDate = (s) =>
    s
      ? parse(s).toLocaleDateString("cs-CZ", {
          weekday: "short",
          day: "numeric",
          month: "numeric",
          year: "numeric",
        })
      : "",
  fmtShort = (s) => (s ? parse(s).toLocaleDateString("cs-CZ", { day: "numeric", month: "numeric" }) : ""),
  fmtDay = (s) => parse(s).toLocaleDateString("cs-CZ", { weekday: "long", day: "numeric", month: "long" }),
  dny = (n) => {
    const a = Math.abs(n);
    return a === 1 ? "den" : a >= 2 && a <= 4 ? "dny" : "dn\xED";
  };
// Když se aplikace otevře v jiný den (nebo přejde půlnoc), načti ji znovu, ať odpočty sedí.
function useDayRollover() {
  useEffect(() => {
    const check = () => {
      document.visibilityState !== "hidden" && toISO(new Date()) !== TODAY && location.reload();
    };
    const t = setInterval(check, 6e4);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", check);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", check);
    };
  }, []);
}
function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())),
    day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t - y0) / 864e5 + 1) / 7);
}
const kc = (n) => (Number(n) || 0).toLocaleString("cs-CZ") + " K\u010D",
  ymd = (s) => s.replace(/-/g, ""),
  plusDay = (s) => {
    const d = parse(s);
    return (d.setDate(d.getDate() + 1), toISO(d));
  };
// ---------- časové pásmo ----------
// Aplikace počítá v místním čase zařízení. Pásmo pro připomínky (server) je v notifSettings.tz:
// tzMode "auto" = vždy podle zařízení, "manual" = pevně zvolené pásmo.
const HOME_TZ = "Europe/Prague",
  deviceTZ = () => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || HOME_TZ;
    } catch {
      return HOME_TZ;
    }
  },
  tzParts = (tz, ms = Date.now()) => {
    const o = {};
    for (const p of new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(ms)))
      o[p.type] = p.value;
    return o;
  },
  // Kolik minut je dané pásmo napřed před UTC v okamžiku ms
  tzOffsetMin = (tz, ms = Date.now()) => {
    const p = tzParts(tz, ms);
    return Math.round((Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms) / 6e4);
  },
  // Nástěnný čas v pásmu tz → skutečný okamžik (ms)
  wallToMs = (tz, y, mo, d, h, mi, s) => {
    const guess = Date.UTC(y, mo - 1, d, h, mi, s);
    let ms = guess - tzOffsetMin(tz, guess) * 6e4;
    return guess - tzOffsetMin(tz, ms) * 6e4;
  },
  tzCity = (tz) => (tz.split("/").pop() || tz).replace(/_/g, " "),
  fmtOffset = (min) => {
    const s = min < 0 ? "−" : "+",
      a = Math.abs(min);
    return `UTC${s}${Math.floor(a / 60)}${a % 60 ? ":" + pad(a % 60) : ""}`;
  };
function gcalUrl({ title, date, end, details, from, to }) {
  let dates;
  if (from && to) {
    const hhmm = (t) => t.replace(":", "") + "00";
    dates = ymd(date) + "T" + hhmm(from) + "/" + ymd(to <= from ? plusDay(date) : date) + "T" + hhmm(to);
  } else {
    const last = end && end >= date ? end : date;
    dates = ymd(date) + "/" + ymd(plusDay(last));
  }
  return (
    "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" +
    encodeURIComponent(title) +
    "&dates=" +
    dates +
    "&details=" +
    encodeURIComponent(details || "P\u0159id\xE1no z \u0158\xEDdic\xEDho panelu R.P.") +
    "&ctz=" +
    encodeURIComponent(deviceTZ())
  );
}
function readOld(key) {
  try {
    const r = localStorage.getItem(KEY + key);
    return r ? JSON.parse(r) : null;
  } catch {
    return null;
  }
}
function nextFriday() {
  const d = parse(TODAY),
    add = (5 - d.getDay() + 7) % 7;
  return (d.setDate(d.getDate() + add), toISO(d));
}
const SEED_EVENTS = [],
  TASK_CATS = [
    { id: "skola", label: "\u0160kola / Projekt", icon: "GraduationCap" },
    { id: "osobni", label: "Osobn\xED \u017Eivot", icon: "User" },
    { id: "resell", label: "Resell & Vinted", icon: "Recycle" },
    { id: "video", label: "Videotvorba / Vlogy", icon: "Video" },
  ],
  PRIO = {
    high: { label: "Vysok\xE1", cls: "chip-hi", rank: 0 },
    mid: { label: "St\u0159edn\xED", cls: "chip-mid", rank: 1 },
    low: { label: "N\xEDzk\xE1", cls: "chip-lo", rank: 2 },
  },
  SEED_TASKS = [],
  SHOP_CATS = [
    { id: "tech", label: "Technika a videotvorba", icon: "Camera" },
    { id: "proj", label: "Projekt a d\xEDly", icon: "Cpu" },
    { id: "osobni", label: "Osobn\xED n\xE1kupy / Oble\u010Den\xED", icon: "Shirt" },
  ],
  SHOP_STATUS = [
    { id: "wait", label: "\u010Cek\xE1 na cashflow" },
    { id: "future", label: "Koup\xEDm v budoucnu" },
    { id: "bought", label: "Koupeno" },
  ],
  SUB_PERIOD = { m: "m\u011Bs\xED\u010Dn\u011B", y: "ro\u010Dn\u011B" },
  SEED_SHOP = [],
  GOAL_CATS = [
    { id: "skilly", label: "Cvi\u010Den\xED & skilly", filter: "Sport/Skill", icon: "Dumbbell" },
    {
      id: "zazitky",
      label: "Z\xE1\u017Eitky & cestov\xE1n\xED",
      filter: "Z\xE1\u017Eitky",
      icon: "Mountain",
    },
    { id: "video", label: "Pen\xEDze, byznys & videotvorba", filter: "Pen\xEDze & Video", icon: "Briefcase" },
    { id: "lucka", label: "P\u0159\xEDtelkyn\u011B (Lucka) & vztahy", filter: "Vztah", icon: "Heart" },
    { id: "skola", label: "\u0160kola & maturita", filter: "\u0160kola", icon: "GraduationCap" },
    { id: "material", label: "Materi\xE1ln\xED c\xEDle", filter: "Materi\xE1ln\xED", icon: "Gem" },
    { id: "rodina", label: "Osobn\xED, \u017Eivotn\xED styl & rodina", filter: "Rodina", icon: "Home" },
  ],
  GOAL_SEED_RAW = Object.fromEntries(GOAL_CATS.map((c) => [c.id, []]));
let goalNo = 0;
const SEED_GOALS = GOAL_CATS.flatMap((c) =>
  GOAL_SEED_RAW[c.id].map((title, i) => ({
    id: "g2-" + c.id + "-" + i,
    n: ++goalNo,
    title,
    cat: c.id,
    status: "todo",
    custom: !1,
  })),
);
function initGoals() {
  const old = readOld("goals") || [],
    st = new Map(old.map((g) => [g.title.toLowerCase(), g.status]));
  return [
    ...SEED_GOALS.map((g) => ({ ...g, status: st.get(g.title.toLowerCase()) || "todo" })),
    ...old.filter((g) => g.custom),
  ];
}
function initEvents() {
  const old = readOld("events2") || readOld("events") || [],
    ids = new Set(SEED_EVENTS.map((e) => e.id));
  return [
    ...SEED_EVENTS.map((sd) => {
      const o = old.find((x) => x.id === sd.id);
      return o ? { ...sd, ...o, cat: o.cat || sd.cat, from: o.from || sd.from, to: o.to || sd.to } : sd;
    }),
    ...old.filter((e) => !ids.has(e.id)),
  ];
}
const PREDMETY = [
  "Anglick\xFD jazyk",
  "Automatizace",
  "Ciz\xED jazyk odborn\xFD",
  "\u010Cesk\xFD jazyk a literatura",
  "Elektrotechnika a elektronika",
  "Matematika",
  "N\u011Bmeck\xFD jazyk",
  "Praxe",
  "Projekt",
  "Technick\xE1 m\u011B\u0159en\xED a diagnostika",
  "Technick\xE9 vybaven\xED budov",
  "T\u011Blesn\xE1 v\xFDchova",
  "Z\xE1klady spole\u010Densk\xFDch v\u011Bd",
];
function weightInfo(w) {
  return typeof w == "number"
    ? { cls: w >= 40 ? "chip-hi" : w >= 20 ? "chip-mid" : "chip-lo", short: "V\xE1ha " + w, label: String(w) }
    : WEIGHTS.find((x) => x.id === w) || WEIGHTS[1];
}
const testTitle = (t) => (t.topic ? `${t.subject} \u2013 ${t.topic}` : t.subject),
  clampW = (v) => Math.min(80, Math.max(5, Math.round(Number(v) || 5))),
  WEIGHTS = [
    { id: "hi", label: "Velk\xFD test / vysok\xE1 v\xE1ha", cls: "chip-hi", short: "V\xE1ha \u2191" },
    { id: "mid", label: "B\u011B\u017En\xFD test", cls: "chip-mid", short: "V\xE1ha =" },
    { id: "lo", label: "Mal\xFD test / zkou\u0161en\xED", cls: "chip-lo", short: "V\xE1ha \u2193" },
  ];
function SectionHead({ icon, title, children }) {
  return React.createElement(
    "div",
    { className: "flex flex-wrap items-end justify-between gap-3 mb-4" },
    React.createElement(
      "h2",
      { className: "font-display text-xl font-semibold flex items-center gap-2" },
      React.createElement(
        "span",
        { className: "text-muted" },
        React.createElement(Icon, { name: icon, size: 18 }),
      ),
      title,
    ),
    children,
  );
}
function Seg({ value, onChange, options }) {
  return React.createElement(
    "div",
    { className: "seg", role: "group" },
    options.map((o) =>
      React.createElement(
        "button",
        { key: o.id, type: "button", "aria-pressed": value === o.id, onClick: () => onChange(o.id) },
        o.label,
      ),
    ),
  );
}
function Empty({ icon, children }) {
  return React.createElement(
    "div",
    { className: "card border-dashed p-6 text-center text-muted flex flex-col items-center gap-2" },
    React.createElement(Icon, { name: icon, size: 22 }),
    React.createElement("div", { className: "text-sm max-w-sm" }, children),
  );
}
function Check({ on, onClick, label }) {
  return React.createElement(
    "button",
    {
      type: "button",
      className: "check " + (on ? "on" : ""),
      onClick,
      "aria-label": label,
      "aria-pressed": on,
    },
    on && React.createElement(Icon, { name: "Check", size: 14, strokeWidth: 3 }),
  );
}
function GCalButton({ title, date, end, details, from, to }) {
  const inner = React.createElement(
    React.Fragment,
    null,
    React.createElement(Icon, { name: "CalendarPlus", size: 13 }),
    React.createElement("span", { className: "hidden sm:inline" }, "P\u0159idat do Google Kalend\xE1\u0159e"),
    React.createElement("span", { className: "sm:hidden" }, "Google Kalend\xE1\u0159"),
  );
  return date
    ? React.createElement(
        "a",
        {
          className: "gcal",
          href: gcalUrl({ title, date, end, details, from, to }),
          target: "_blank",
          rel: "noopener noreferrer",
          "aria-label": "P\u0159idat do Google Kalend\xE1\u0159e: " + title,
        },
        inner,
      )
    : React.createElement(
        "span",
        { className: "gcal off", title: "Nejd\u0159\xEDv dopl\u0148 datum" },
        inner,
      );
}
let toastFn = null;
function toast(msg, undo) {
  toastFn && toastFn({ msg, undo, id: uid() });
}
function ToastHost() {
  const [t, setT] = useState(null);
  return (
    useEffect(
      () => (
        (toastFn = setT),
        () => {
          toastFn = null;
        }
      ),
      [],
    ),
    useEffect(() => {
      if (!t) return;
      const h = setTimeout(() => setT(null), 5e3);
      return () => clearTimeout(h);
    }, [t]),
    t
      ? React.createElement(
          "div",
          {
            className: "fixed z-40 left-0 right-0 flex justify-center gutter pointer-events-none",
            style: { bottom: "calc(env(safe-area-inset-bottom, 0px) + 16px)" },
            role: "status",
          },
          React.createElement(
            "div",
            {
              className: "card px-4 py-3 flex items-center gap-3 text-sm pointer-events-auto",
              style: { background: "var(--panel2)", boxShadow: "0 8px 30px rgba(0,0,0,.45)" },
            },
            React.createElement(Icon, { name: "CheckCircle2", size: 16, className: "text-ok" }),
            React.createElement("span", { className: "min-w-0" }, t.msg),
            t.undo &&
              React.createElement(
                "button",
                {
                  type: "button",
                  className: "font-semibold text-accent",
                  onClick: () => {
                    (t.undo(), setT(null));
                  },
                },
                "Vr\xE1tit",
              ),
          ),
        )
      : null
  );
}
function countdown(ev) {
  if (!ev.date) return { big: "\u2014", unit: "", note: "Dopl\u0148 datum" };
  const d = diffDays(ev.date);
  if (ev.end) {
    const e = diffDays(ev.end);
    if (d <= 0 && e >= 0)
      return {
        big: String(1 - d),
        unit: ". den",
        note: `prob\xEDh\xE1, zb\xFDv\xE1 ${e} ${dny(e)}`,
        live: !0,
      };
    if (e < 0) return { big: "\u2713", unit: "", note: "prob\u011Bhlo", past: !0 };
  }
  return d === 0
    ? { big: "DNES", unit: "", note: "je to tady", live: !0 }
    : d === 1
      ? { big: "Z\xCDTRA", unit: "", note: "zb\xFDv\xE1 1 den", live: !0 }
      : d < 0
        ? { big: "\u2713", unit: "", note: "prob\u011Bhlo", past: !0 }
        : { big: String(d), unit: dny(d), note: "zb\xFDv\xE1" };
}
function EventCard({ ev, onChange, onDelete }) {
  const [edit, setEdit] = useState(!ev.date),
    c = countdown(ev),
    soon = ev.date && diffDays(ev.date) >= 0 && diffDays(ev.date) <= 7;
  return React.createElement(
    "div",
    {
      className: "card p-4 flex flex-col gap-3 " + (soon || c.live ? "hot" : ""),
      style: c.past ? { opacity: 0.55 } : null,
    },
    React.createElement(
      "div",
      { className: "flex items-start justify-between gap-2" },
      React.createElement(
        "div",
        { className: "flex items-center gap-2 text-muted" },
        React.createElement(Icon, { name: ev.icon || "CalendarDays", size: 16 }),
        React.createElement("span", { className: "label" }, ev.end ? "V\xEDcedenn\xED" : "Ud\xE1lost"),
      ),
      React.createElement(
        "div",
        { className: "flex -mr-2 -mt-1" },
        React.createElement(
          "button",
          { className: "icon-btn", onClick: () => setEdit(!edit), "aria-label": "Upravit datum" },
          React.createElement(Icon, { name: "Pencil", size: 14 }),
        ),
        React.createElement(
          "button",
          { className: "icon-btn danger", onClick: onDelete, "aria-label": "Smazat ud\xE1lost" },
          React.createElement(Icon, { name: "Trash2", size: 14 }),
        ),
      ),
    ),
    React.createElement(
      "div",
      { className: "font-display font-semibold text-[17px] leading-snug min-w-0" },
      ev.title,
    ),
    React.createElement(
      "div",
      { className: "flex items-baseline gap-2 mt-auto" },
      React.createElement(
        "span",
        {
          className:
            "font-display font-bold tnum leading-none " +
            (c.big.length > 3 ? "text-3xl" : "text-5xl") +
            (soon || c.live ? " text-accent" : ""),
        },
        c.big,
      ),
      React.createElement("span", { className: "text-muted text-sm" }, c.unit),
    ),
    React.createElement(
      "div",
      { className: "text-xs text-muted font-mono" },
      c.note,
      ev.date &&
        React.createElement(
          React.Fragment,
          null,
          " \xB7 ",
          fmtShort(ev.date),
          ev.end ? "\u2013" + fmtShort(ev.end) : "",
          ev.from ? ` \xB7 ${ev.from}\u2013${ev.to}` : "",
        ),
    ),
    !c.past &&
      React.createElement(
        "div",
        null,
        React.createElement(GCalButton, {
          title: ev.title,
          date: ev.date,
          end: ev.end,
          from: ev.from,
          to: ev.to,
        }),
      ),
    edit &&
      React.createElement(
        "div",
        { className: "grid grid-cols-2 gap-2" },
        React.createElement(
          "label",
          { className: "flex flex-col gap-1" },
          React.createElement("span", { className: "label" }, "Od"),
          React.createElement("input", {
            id: "ev-d-" + ev.id,
            type: "date",
            className: "field",
            value: ev.date,
            onChange: (e) => onChange({ ...ev, date: e.target.value }),
          }),
        ),
        React.createElement(
          "label",
          { className: "flex flex-col gap-1" },
          React.createElement("span", { className: "label" }, "Do (voliteln\xE9)"),
          React.createElement("input", {
            id: "ev-e-" + ev.id,
            type: "date",
            className: "field",
            value: ev.end || "",
            onChange: (e) => onChange({ ...ev, end: e.target.value }),
          }),
        ),
      ),
  );
}
function PlanTab({ events, setEvents, tests, setTests }) {
  const [newEv, setNewEv] = useState({ title: "", date: "" }),
    [f, setF] = useState({ subject: "", date: "", weight: 10 }),
    sortedEvents = useMemo(
      () =>
        events
          .filter((e) => !e.date || diffDays(e.end || e.date) >= 0)
          .sort((a, b) => {
            const ka = a.date ? (diffDays(a.end || a.date) < 0 ? 1e6 : diffDays(a.date)) : 5e5,
              kb = b.date ? (diffDays(b.end || b.date) < 0 ? 1e6 : diffDays(b.date)) : 5e5;
            return ka - kb;
          }),
      [events],
    ),
    addEvent = (e) => {
      (e.preventDefault(),
        newEv.title.trim() &&
          (setEvents([
            ...events,
            { id: uid(), title: newEv.title.trim(), date: newEv.date, icon: "CalendarDays" },
          ]),
          setNewEv({ title: "", date: "" })));
    },
    addTest = (e) => {
      (e.preventDefault(),
        !(!f.subject || !f.date) &&
          (setTests([
            ...tests,
            { id: uid(), subject: f.subject, topic: "", date: f.date, weight: clampW(f.weight), done: !1 },
          ]),
          setF({ ...f, subject: "", date: "" })));
    },
    open = tests.filter((t) => !t.done).sort((a, b) => a.date.localeCompare(b.date)),
    groups = [];
  return (
    open.forEach((t) => {
      const g = groups[groups.length - 1];
      g && g.date === t.date ? g.items.push(t) : groups.push({ date: t.date, items: [t] });
    }),
    React.createElement(
      "div",
      { className: "flex flex-col gap-10" },
      React.createElement(
        "section",
        null,
        React.createElement(SectionHead, {
          icon: "Timer",
          title: "Odpo\u010Det kl\xED\u010Dov\xFDch ud\xE1lost\xED",
        }),
        React.createElement(
          "div",
          { className: "grid gap-3 sm:grid-cols-2 lg:grid-cols-3" },
          sortedEvents.map((ev) =>
            React.createElement(EventCard, {
              key: ev.id,
              ev,
              onChange: (n) => setEvents(events.map((x) => (x.id === ev.id ? n : x))),
              onDelete: () => setEvents(events.filter((x) => x.id !== ev.id)),
            }),
          ),
        ),
        React.createElement(
          "form",
          { onSubmit: addEvent, className: "mt-3 flex flex-wrap gap-2" },
          React.createElement("input", {
            id: "ev-new-title",
            className: "field flex-1",
            style: { minWidth: 180 },
            placeholder: "Nov\xE1 ud\xE1lost (nap\u0159. P\u0159ed\xE1vka zak\xE1zky)",
            value: newEv.title,
            onChange: (e) => setNewEv({ ...newEv, title: e.target.value }),
          }),
          React.createElement("input", {
            id: "ev-new-date",
            type: "date",
            className: "field",
            style: { width: "auto" },
            value: newEv.date,
            onChange: (e) => setNewEv({ ...newEv, date: e.target.value }),
          }),
          React.createElement(
            "button",
            { className: "btn", type: "submit" },
            React.createElement(Icon, { name: "Plus", size: 15 }),
            "P\u0159idat ud\xE1lost",
          ),
        ),
      ),
      React.createElement(
        "section",
        null,
        React.createElement(
          SectionHead,
          { icon: "GraduationCap", title: "\u0160koln\xED testy a zkou\u0161en\xED" },
          React.createElement("span", { className: "label" }, open.length, " p\u0159ed tebou"),
        ),
        React.createElement(
          "div",
          { className: "grid gap-6 lg:grid-cols-[320px_1fr]" },
          React.createElement(
            "form",
            { onSubmit: addTest, className: "card p-4 flex flex-col gap-4 self-start" },
            React.createElement("div", { className: "label" }, "Rychle p\u0159idat test"),
            React.createElement(
              "label",
              { className: "flex flex-col gap-1" },
              React.createElement("span", { className: "label" }, "P\u0159edm\u011Bt"),
              React.createElement(
                "select",
                {
                  id: "t-subject",
                  className: "field",
                  value: f.subject,
                  onChange: (e) => setF({ ...f, subject: e.target.value }),
                },
                React.createElement("option", { value: "", disabled: !0 }, "Vyberte p\u0159edm\u011Bt\u2026"),
                PREDMETY.map((p) => React.createElement("option", { key: p, value: p }, p)),
              ),
            ),
            React.createElement(
              "label",
              { className: "flex flex-col gap-1" },
              React.createElement("span", { className: "label" }, "Datum testu"),
              React.createElement("input", {
                id: "t-date",
                type: "date",
                className: "field",
                value: f.date,
                onChange: (e) => setF({ ...f, date: e.target.value }),
              }),
            ),
            React.createElement(
              "div",
              { className: "flex flex-col gap-1" },
              React.createElement(
                "label",
                { htmlFor: "t-weight-range", className: "label flex justify-between" },
                React.createElement("span", null, "V\xE1ha zn\xE1mky"),
                React.createElement("span", { className: "text-accent font-bold tnum" }, f.weight),
              ),
              React.createElement(
                "div",
                { className: "flex items-center gap-3" },
                React.createElement("input", {
                  id: "t-weight-range",
                  type: "range",
                  min: "5",
                  max: "80",
                  step: "5",
                  value: f.weight,
                  onChange: (e) => setF({ ...f, weight: Number(e.target.value) }),
                  className: "flex-1 min-w-0",
                  style: { accentColor: "var(--accent)" },
                }),
                React.createElement("input", {
                  id: "t-weight",
                  type: "number",
                  min: "5",
                  max: "80",
                  "aria-label": "V\xE1ha zn\xE1mky",
                  className: "field tnum text-center",
                  style: { width: 64 },
                  value: f.weight,
                  onChange: (e) =>
                    setF({ ...f, weight: e.target.value === "" ? "" : Number(e.target.value) }),
                  onBlur: () => setF((p) => ({ ...p, weight: clampW(p.weight) })),
                }),
              ),
            ),
            React.createElement(
              "button",
              {
                className: "btn btn-primary justify-center",
                type: "submit",
                disabled: !f.subject || !f.date,
                style: !f.subject || !f.date ? { opacity: 0.45, cursor: "not-allowed" } : null,
              },
              React.createElement(Icon, { name: "Plus", size: 15 }),
              "P\u0159idat test",
            ),
          ),
          React.createElement(
            "div",
            { className: "flex flex-col gap-5 min-w-0" },
            groups.length === 0 &&
              React.createElement(
                Empty,
                { icon: "CalendarCheck" },
                "\u017D\xE1dn\xFD test na obzoru. P\u0159idej ho vlevo a se\u0159ad\xED se sem podle data. Testy na dne\u0161ek a z\xEDt\u0159ek se zv\xFDrazn\xED.",
              ),
            groups.map((g) => {
              const d = diffDays(g.date),
                badge = d === 0 ? "DNES" : d === 1 ? "Z\xCDTRA" : d < 0 ? "PROB\u011AHLO?" : null;
              return React.createElement(
                "div",
                { key: g.date },
                React.createElement(
                  "div",
                  { className: "flex items-center gap-2 mb-2" },
                  React.createElement(
                    "span",
                    { className: "font-display font-semibold capitalize" },
                    fmtDay(g.date),
                  ),
                  badge
                    ? React.createElement(
                        "span",
                        { className: "chip " + (d < 0 ? "chip-hi" : "chip-solid") },
                        badge,
                      )
                    : React.createElement("span", { className: "label" }, "za ", d, " ", dny(d)),
                ),
                React.createElement(
                  "div",
                  { className: "flex flex-col gap-2" },
                  g.items.map((t) => {
                    const w = weightInfo(t.weight);
                    return React.createElement(
                      "div",
                      {
                        key: t.id,
                        className: "card p-3 flex items-center gap-3 " + (d >= 0 && d <= 1 ? "hot" : ""),
                      },
                      React.createElement(Check, {
                        on: !1,
                        onClick: () => {
                          (setTests((p) => p.filter((x) => x.id !== t.id)),
                            toast("Test hotov\xFD: " + testTitle(t), () => setTests((p) => [...p, t])));
                        },
                        label: "Ozna\u010Dit jako napsan\xFD",
                      }),
                      React.createElement(
                        "div",
                        { className: "flex-1 min-w-0" },
                        React.createElement("div", { className: "font-medium break-words" }, testTitle(t)),
                        React.createElement(
                          "div",
                          { className: "flex flex-wrap gap-1.5 mt-1" },
                          React.createElement("span", { className: "chip " + w.cls }, w.short),
                          React.createElement(GCalButton, {
                            title: `Test: ${testTitle(t)}`,
                            date: t.date,
                            details: `P\u0159edm\u011Bt: ${t.subject}${
                              t.topic
                                ? `
T\xE9ma: ${t.topic}`
                                : ""
                            }
V\xE1ha: ${w.label}`,
                          }),
                        ),
                      ),
                      React.createElement(
                        "button",
                        {
                          className: "icon-btn danger",
                          onClick: () => setTests(tests.filter((x) => x.id !== t.id)),
                          "aria-label": "Smazat test",
                        },
                        React.createElement(Icon, { name: "Trash2", size: 15 }),
                      ),
                    );
                  }),
                ),
              );
            }),
          ),
        ),
      ),
    )
  );
}
function TodoTab({ tasks, setTasks }) {
  const [cat, setCat] = useState("all"),
    [f, setF] = useState({ text: "", cat: "skola", due: "", prio: "mid" }),
    add = (e) => {
      (e.preventDefault(),
        f.text.trim() &&
          (setTasks([{ id: uid(), ...f, text: f.text.trim(), done: !1 }, ...tasks]),
          setF({ ...f, text: "", due: "" })));
    },
    list = tasks
      .filter((t) => cat === "all" || t.cat === cat)
      .filter((t) => !t.done)
      .sort(
        (a, b) => PRIO[a.prio].rank - PRIO[b.prio].rank || (a.due || "9999").localeCompare(b.due || "9999"),
      ),
    counts = Object.fromEntries(
      TASK_CATS.map((c) => [c.id, tasks.filter((t) => t.cat === c.id && !t.done).length]),
    ),
    urgent = tasks.filter((t) => !t.done && t.due && diffDays(t.due) <= 1).length;
  return React.createElement(
    "div",
    { className: "flex flex-col gap-6" },
    React.createElement(
      SectionHead,
      { icon: "ListTodo", title: "Co te\u010F d\u011Blat" },
      React.createElement(
        "span",
        { className: "label" },
        tasks.filter((t) => !t.done).length,
        " aktivn\xEDch \xB7 ",
        urgent,
        " ho\u0159\xED (dnes/z\xEDtra/po term\xEDnu)",
      ),
    ),
    React.createElement(
      "form",
      { onSubmit: add, className: "card p-4 grid gap-3 md:grid-cols-[1fr_auto_auto_auto_auto] items-end" },
      React.createElement(
        "label",
        { className: "flex flex-col gap-1 min-w-0" },
        React.createElement("span", { className: "label" }, "\xDAkol"),
        React.createElement("input", {
          id: "task-text",
          className: "field",
          placeholder: "Co je pot\u0159eba ud\u011Blat?",
          value: f.text,
          onChange: (e) => setF({ ...f, text: e.target.value }),
        }),
      ),
      React.createElement(
        "label",
        { className: "flex flex-col gap-1" },
        React.createElement("span", { className: "label" }, "Kategorie"),
        React.createElement(
          "select",
          {
            id: "task-cat",
            className: "field",
            value: f.cat,
            onChange: (e) => setF({ ...f, cat: e.target.value }),
          },
          TASK_CATS.map((c) => React.createElement("option", { key: c.id, value: c.id }, c.label)),
        ),
      ),
      React.createElement(
        "label",
        { className: "flex flex-col gap-1" },
        React.createElement("span", { className: "label" }, "Term\xEDn"),
        React.createElement("input", {
          id: "task-due",
          type: "date",
          className: "field",
          value: f.due,
          onChange: (e) => setF({ ...f, due: e.target.value }),
        }),
      ),
      React.createElement(
        "label",
        { className: "flex flex-col gap-1" },
        React.createElement("span", { className: "label" }, "Priorita"),
        React.createElement(
          "select",
          {
            id: "task-prio",
            className: "field",
            value: f.prio,
            onChange: (e) => setF({ ...f, prio: e.target.value }),
          },
          Object.entries(PRIO).map(([k, p]) => React.createElement("option", { key: k, value: k }, p.label)),
        ),
      ),
      React.createElement(
        "button",
        { className: "btn btn-primary justify-center", type: "submit" },
        React.createElement(Icon, { name: "Plus", size: 15 }),
        "P\u0159idat",
      ),
    ),
    React.createElement(
      "div",
      { className: "flex flex-wrap items-center justify-between gap-3" },
      React.createElement(
        "div",
        { className: "scroll-x max-w-full" },
        React.createElement(
          "div",
          { className: "flex gap-2 w-max" },
          React.createElement(
            "button",
            {
              className: "chip " + (cat === "all" ? "chip-solid" : ""),
              style: { padding: "6px 12px" },
              onClick: () => setCat("all"),
            },
            "V\u0161e",
          ),
          TASK_CATS.map((c) =>
            React.createElement(
              "button",
              {
                key: c.id,
                className: "chip " + (cat === c.id ? "chip-solid" : ""),
                style: { padding: "6px 12px" },
                onClick: () => setCat(c.id),
              },
              React.createElement(Icon, { name: c.icon, size: 13 }),
              c.label,
              React.createElement("span", { className: "opacity-70" }, counts[c.id]),
            ),
          ),
        ),
      ),
    ),
    React.createElement(
      "div",
      { className: "flex flex-col gap-2" },
      list.length === 0 &&
        React.createElement(
          Empty,
          { icon: "CheckCircle2" },
          "Tady je \u010Disto. P\u0159idej \xFAkol naho\u0159e.",
        ),
      list.map((t) => {
        const c = TASK_CATS.find((x) => x.id === t.cat),
          d = t.due ? diffDays(t.due) : null,
          dueCls = t.done ? "" : d !== null && d < 0 ? "chip-hi" : d !== null && d <= 1 ? "chip-mid" : "",
          dueTxt =
            d === null
              ? null
              : d === 0
                ? "DNES"
                : d === 1
                  ? "Z\xCDTRA"
                  : d < 0
                    ? `po term\xEDnu ${-d} ${dny(d)}`
                    : fmtShort(t.due);
        return React.createElement(
          "div",
          {
            key: t.id,
            className: "card p-3 flex items-center gap-3",
            style: t.done ? { opacity: 0.65 } : null,
          },
          React.createElement(Check, {
            on: !1,
            onClick: () => {
              (setTasks((p) => p.filter((x) => x.id !== t.id)),
                toast("Hotovo: " + t.text, () => setTasks((p) => [t, ...p])));
            },
            label: "Ozna\u010Dit jako hotov\xE9",
          }),
          React.createElement(
            "div",
            { className: "flex-1 min-w-0" },
            React.createElement(
              "div",
              { className: "break-words " + (t.done ? "done-text" : "font-medium") },
              t.text,
            ),
            React.createElement(
              "div",
              { className: "flex flex-wrap gap-1.5 mt-1" },
              React.createElement(
                "span",
                { className: "chip" },
                React.createElement(Icon, { name: c.icon, size: 12 }),
                c.label,
              ),
              React.createElement("span", { className: "chip " + PRIO[t.prio].cls }, PRIO[t.prio].label),
              dueTxt &&
                React.createElement(
                  "span",
                  { className: "chip " + dueCls },
                  React.createElement(Icon, { name: "Clock", size: 12 }),
                  dueTxt,
                ),
              !t.done &&
                React.createElement(GCalButton, {
                  title: t.text,
                  date: t.due,
                  details: `Kategorie: ${c.label}
Priorita: ${PRIO[t.prio].label}`,
                }),
            ),
          ),
          React.createElement(
            "button",
            {
              className: "icon-btn danger",
              onClick: () => setTasks(tasks.filter((x) => x.id !== t.id)),
              "aria-label": "Smazat \xFAkol",
            },
            React.createElement(Icon, { name: "Trash2", size: 15 }),
          ),
        );
      }),
    ),
  );
}
const monthly = (s) => (s.period === "y" ? (Number(s.price) || 0) / 12 : Number(s.price) || 0);
function ShopTab({ shop, setShop, subs, setSubs }) {
  const [f, setF] = useState({ name: "", cat: "tech", price: "", must: !0, status: "wait" }),
    [sf, setSf] = useState({ name: "", price: "", period: "m" });
  useEffect(() => {
    shop.some((i) => i.status === "now") &&
      setShop((p) => p.map((i) => (i.status === "now" ? { ...i, status: "wait" } : i)));
  }, []);
  const active = shop.filter((i) => i.status !== "bought"),
    bought = shop
      .filter((i) => i.status === "bought")
      .sort((a, b) => (b.boughtAt || "").localeCompare(a.boughtAt || "")),
    sum = (list) => list.reduce((s, i) => s + (Number(i.price) || 0), 0),
    subMonth = Math.round(subs.reduce((s, x) => s + monthly(x), 0)),
    add = (e) => {
      (e.preventDefault(),
        f.name.trim() &&
          (setShop([...shop, { id: uid(), ...f, name: f.name.trim(), price: Number(f.price) || 0 }]),
          setF({ ...f, name: "", price: "" })));
    },
    addSub = (e) => {
      (e.preventDefault(),
        sf.name.trim() &&
          (setSubs([
            ...subs,
            { id: uid(), name: sf.name.trim(), price: Number(sf.price) || 0, period: sf.period },
          ]),
          setSf({ ...sf, name: "", price: "" })));
    },
    upd = (id, patch) => setShop((p) => p.map((i) => (i.id === id ? { ...i, ...patch } : i))),
    setStatus = (i, st) => {
      st === "bought"
        ? (upd(i.id, { status: "bought", boughtAt: TODAY }),
          toast("Koupeno: " + i.name + " \u2192 Koupeno v minulosti", () =>
            upd(i.id, { status: i.status, boughtAt: void 0 }),
          ))
        : upd(i.id, { status: st });
    };
  return React.createElement(
    "div",
    { className: "flex flex-col gap-6" },
    React.createElement(SectionHead, { icon: "ShoppingCart", title: "N\xE1kupn\xED seznam & budget" }),
    React.createElement(
      "div",
      { className: "grid grid-cols-2 lg:grid-cols-4 gap-3" },
      [
        [
          "Celkem pl\xE1nov\xE1no",
          kc(sum(active)),
          "text-fg",
          "V\u0161e, co je\u0161t\u011B nen\xED koupen\xE9",
        ],
        [
          "\u010Cek\xE1 na cashflow",
          kc(sum(active.filter((i) => i.status === "wait"))),
          "text-accent",
          "A\u017E p\u0159ijde zak\xE1zka",
        ],
        [
          "Koup\xEDm v budoucnu",
          kc(sum(active.filter((i) => i.status === "future"))),
          "text-teal",
          "Bez sp\u011Bchu",
        ],
        ["P\u0159edplatn\xE9", kc(subMonth) + " / m\u011Bs.", "text-fg", kc(subMonth * 12) + " za rok"],
      ].map(([l, v, cls, hint]) =>
        React.createElement(
          "div",
          { key: l, className: "card p-4 min-w-0" },
          React.createElement("div", { className: "label" }, l),
          React.createElement(
            "div",
            { className: "font-display font-bold text-2xl tnum mt-1 break-words " + cls },
            v,
          ),
          React.createElement("div", { className: "text-xs text-muted mt-1" }, hint),
        ),
      ),
    ),
    React.createElement(
      "form",
      {
        onSubmit: add,
        className: "card p-4 grid gap-3 md:grid-cols-[1fr_auto_130px_auto_auto_auto] items-end",
      },
      React.createElement(
        "label",
        { className: "flex flex-col gap-1 min-w-0" },
        React.createElement("span", { className: "label" }, "N\xE1zev"),
        React.createElement("input", {
          id: "shop-name",
          className: "field",
          placeholder: "nap\u0159. Gimbal, SD karta 256 GB",
          value: f.name,
          onChange: (e) => setF({ ...f, name: e.target.value }),
        }),
      ),
      React.createElement(
        "label",
        { className: "flex flex-col gap-1" },
        React.createElement("span", { className: "label" }, "Kategorie"),
        React.createElement(
          "select",
          {
            id: "shop-cat",
            className: "field",
            value: f.cat,
            onChange: (e) => setF({ ...f, cat: e.target.value }),
          },
          SHOP_CATS.map((c) => React.createElement("option", { key: c.id, value: c.id }, c.label)),
        ),
      ),
      React.createElement(
        "label",
        { className: "flex flex-col gap-1" },
        React.createElement("span", { className: "label" }, "Cena (K\u010D)"),
        React.createElement("input", {
          id: "shop-price",
          type: "number",
          min: "0",
          inputMode: "numeric",
          className: "field tnum",
          placeholder: "0",
          value: f.price,
          onChange: (e) => setF({ ...f, price: e.target.value }),
        }),
      ),
      React.createElement(
        "label",
        { className: "flex flex-col gap-1" },
        React.createElement("span", { className: "label" }, "Priorita"),
        React.createElement(
          "select",
          {
            id: "shop-must",
            className: "field",
            value: f.must ? "m" : "n",
            onChange: (e) => setF({ ...f, must: e.target.value === "m" }),
          },
          React.createElement("option", { value: "m" }, "Must-have"),
          React.createElement("option", { value: "n" }, "Nice-to-have"),
        ),
      ),
      React.createElement(
        "label",
        { className: "flex flex-col gap-1" },
        React.createElement("span", { className: "label" }, "Stav"),
        React.createElement(
          "select",
          {
            id: "shop-status",
            className: "field",
            value: f.status,
            onChange: (e) => setF({ ...f, status: e.target.value }),
          },
          SHOP_STATUS.filter((s) => s.id !== "bought").map((s) =>
            React.createElement("option", { key: s.id, value: s.id }, s.label),
          ),
        ),
      ),
      React.createElement(
        "button",
        { className: "btn btn-primary justify-center", type: "submit" },
        React.createElement(Icon, { name: "Plus", size: 15 }),
        "P\u0159idat",
      ),
    ),
    SHOP_CATS.map((c) => {
      const items = active
        .filter((i) => i.cat === c.id)
        .sort((a, b) => b.must - a.must || (a.status === "wait" ? -1 : 1));
      return React.createElement(
        "section",
        { key: c.id },
        React.createElement(
          "div",
          { className: "flex items-center justify-between gap-2 mb-2" },
          React.createElement(
            "h3",
            { className: "font-display font-semibold flex items-center gap-2" },
            React.createElement(Icon, { name: c.icon, size: 16 }),
            c.label,
          ),
          React.createElement("span", { className: "label tnum" }, "zb\xFDv\xE1 ", kc(sum(items))),
        ),
        items.length === 0
          ? React.createElement(
              Empty,
              { icon: "Package" },
              "Nic k n\xE1kupu. P\u0159idej v\u011Bc formul\xE1\u0159em naho\u0159e.",
            )
          : React.createElement(
              "div",
              { className: "flex flex-col gap-2" },
              items.map((i) =>
                React.createElement(
                  "div",
                  { key: i.id, className: "card p-3 flex flex-wrap items-center gap-x-3 gap-y-2" },
                  React.createElement(
                    "div",
                    { className: "flex-1 min-w-[160px]" },
                    React.createElement("div", { className: "font-medium break-words" }, i.name),
                    React.createElement(
                      "button",
                      {
                        type: "button",
                        className: "chip mt-1 " + (i.must ? "chip-hi" : "chip-lo"),
                        onClick: () => upd(i.id, { must: !i.must }),
                        title: "P\u0159epnout prioritu",
                      },
                      i.must ? "Must-have" : "Nice-to-have",
                    ),
                  ),
                  React.createElement(
                    "div",
                    { className: "flex items-center gap-1" },
                    React.createElement("input", {
                      id: "price-" + i.id,
                      type: "number",
                      min: "0",
                      inputMode: "numeric",
                      "aria-label": "Cena " + i.name,
                      className: "field tnum text-right",
                      style: { width: 110 },
                      value: i.price,
                      onChange: (e) => upd(i.id, { price: Number(e.target.value) || 0 }),
                    }),
                    React.createElement("span", { className: "text-muted text-sm" }, "K\u010D"),
                  ),
                  React.createElement(Seg, {
                    value: i.status === "now" ? "wait" : i.status,
                    onChange: (v) => setStatus(i, v),
                    options: SHOP_STATUS,
                  }),
                  React.createElement(
                    "button",
                    {
                      className: "icon-btn danger",
                      onClick: () => setShop((p) => p.filter((x) => x.id !== i.id)),
                      "aria-label": "Smazat polo\u017Eku",
                    },
                    React.createElement(Icon, { name: "Trash2", size: 15 }),
                  ),
                ),
              ),
            ),
      );
    }),
    React.createElement(
      "section",
      { className: "card p-4 flex flex-col gap-3" },
      React.createElement(
        "div",
        { className: "flex flex-wrap items-center justify-between gap-2" },
        React.createElement(
          "h3",
          { className: "font-display font-semibold flex items-center gap-2" },
          React.createElement(
            "span",
            { className: "text-muted" },
            React.createElement(Icon, { name: "Repeat", size: 16 }),
          ),
          "P\u0159edplatn\xE9",
        ),
        React.createElement(
          "span",
          { className: "label tnum" },
          kc(subMonth),
          " m\u011Bs\xED\u010Dn\u011B \xB7 ",
          kc(subMonth * 12),
          " ro\u010Dn\u011B",
        ),
      ),
      React.createElement(
        "form",
        {
          onSubmit: addSub,
          className: "grid gap-2 grid-cols-2 sm:grid-cols-[1fr_120px_auto_auto] items-end",
        },
        React.createElement(
          "label",
          { className: "flex flex-col gap-1 col-span-2 sm:col-span-1 min-w-0" },
          React.createElement("span", { className: "label" }, "Slu\u017Eba"),
          React.createElement("input", {
            id: "sub-name",
            className: "field",
            placeholder: "nap\u0159. DaVinci, iCloud, Spotify",
            value: sf.name,
            onChange: (e) => setSf({ ...sf, name: e.target.value }),
          }),
        ),
        React.createElement(
          "label",
          { className: "flex flex-col gap-1" },
          React.createElement("span", { className: "label" }, "Cena (K\u010D)"),
          React.createElement("input", {
            id: "sub-price",
            type: "number",
            min: "0",
            inputMode: "numeric",
            className: "field tnum",
            placeholder: "0",
            value: sf.price,
            onChange: (e) => setSf({ ...sf, price: e.target.value }),
          }),
        ),
        React.createElement(
          "label",
          { className: "flex flex-col gap-1" },
          React.createElement("span", { className: "label" }, "Platba"),
          React.createElement(
            "select",
            {
              id: "sub-period",
              className: "field",
              value: sf.period,
              onChange: (e) => setSf({ ...sf, period: e.target.value }),
            },
            React.createElement("option", { value: "m" }, "M\u011Bs\xED\u010Dn\u011B"),
            React.createElement("option", { value: "y" }, "Ro\u010Dn\u011B"),
          ),
        ),
        React.createElement(
          "button",
          { className: "btn btn-primary justify-center col-span-2 sm:col-span-1", type: "submit" },
          React.createElement(Icon, { name: "Plus", size: 15 }),
          "P\u0159idat",
        ),
      ),
      subs.length === 0
        ? React.createElement(
            "p",
            { className: "text-sm text-muted" },
            "Zat\xEDm \u017E\xE1dn\xE9 p\u0159edplatn\xE9. P\u0159idej slu\u017Ebu a uvid\xED\u0161, kolik t\u011B m\u011Bs\xED\u010Dn\u011B stoj\xED.",
          )
        : React.createElement(
            "ul",
            { className: "flex flex-col" },
            subs.map((x) =>
              React.createElement(
                "li",
                {
                  key: x.id,
                  className:
                    "flex flex-wrap items-center gap-x-3 gap-y-1 py-2 border-t border-line first:border-t-0",
                },
                React.createElement(
                  "span",
                  { className: "flex-1 min-w-[140px] font-medium break-words" },
                  x.name,
                ),
                React.createElement("span", { className: "tnum" }, kc(x.price)),
                React.createElement(
                  "span",
                  { className: "chip" },
                  SUB_PERIOD[x.period] || "m\u011Bs\xED\u010Dn\u011B",
                ),
                x.period === "y" &&
                  React.createElement(
                    "span",
                    { className: "label tnum" },
                    "\u2248 ",
                    kc(Math.round(monthly(x))),
                    " / m\u011Bs.",
                  ),
                React.createElement(
                  "button",
                  {
                    className: "icon-btn danger",
                    onClick: () => setSubs((p) => p.filter((s) => s.id !== x.id)),
                    "aria-label": "Smazat " + x.name,
                  },
                  React.createElement(Icon, { name: "Trash2", size: 14 }),
                ),
              ),
            ),
          ),
    ),
    React.createElement(
      "details",
      { className: "card p-4" },
      React.createElement(
        "summary",
        { className: "cursor-pointer flex flex-wrap items-center justify-between gap-2" },
        React.createElement(
          "span",
          { className: "font-display font-semibold inline-flex items-center gap-2" },
          React.createElement(
            "span",
            { className: "text-ok" },
            React.createElement(Icon, { name: "PackageCheck", size: 16 }),
          ),
          "Koupeno v minulosti (",
          bought.length,
          ")",
        ),
        React.createElement("span", { className: "label tnum" }, "utraceno ", kc(sum(bought))),
      ),
      bought.length === 0
        ? React.createElement(
            "p",
            { className: "text-sm text-muted mt-3" },
            "Zat\xEDm nic. Kdy\u017E u v\u011Bci zvol\xED\u0161 \u201EKoupeno\u201C, p\u0159esune se sem.",
          )
        : React.createElement(
            "ul",
            { className: "flex flex-col mt-3" },
            bought.map((i) =>
              React.createElement(
                "li",
                {
                  key: i.id,
                  className:
                    "flex flex-wrap items-center gap-x-3 gap-y-1 py-2 border-t border-line first:border-t-0",
                },
                React.createElement(
                  "span",
                  { className: "text-muted flex-none" },
                  React.createElement(Icon, {
                    name: (SHOP_CATS.find((c) => c.id === i.cat) || SHOP_CATS[0]).icon,
                    size: 14,
                  }),
                ),
                React.createElement("span", { className: "flex-1 min-w-[140px] break-words" }, i.name),
                React.createElement("span", { className: "tnum text-sm" }, kc(i.price)),
                i.boughtAt && React.createElement("span", { className: "label tnum" }, fmtShort(i.boughtAt)),
                React.createElement(
                  "button",
                  {
                    type: "button",
                    className: "chip",
                    onClick: () => upd(i.id, { status: "wait", boughtAt: void 0 }),
                  },
                  React.createElement(Icon, { name: "Undo2", size: 12 }),
                  "Vr\xE1tit",
                ),
                React.createElement(
                  "button",
                  {
                    className: "icon-btn danger",
                    onClick: () => setShop((p) => p.filter((x) => x.id !== i.id)),
                    "aria-label": "Smazat z historie",
                  },
                  React.createElement(Icon, { name: "Trash2", size: 14 }),
                ),
              ),
            ),
          ),
    ),
  );
}
const GOAL_STATUS = [
    { id: "todo", label: "Nespln\u011Bno" },
    { id: "active", label: "V \u0159e\u0161en\xED" },
    { id: "done", label: "Spln\u011Bno" },
  ],
  norm = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
function BucketTab({ goals, setGoals }) {
  const [filter, setFilter] = useState("V\u0161e"),
    [view, setView] = useState("all"),
    [q, setQ] = useState(""),
    [adding, setAdding] = useState(!1),
    [f, setF] = useState({ title: "", cat: "zazitky" }),
    total = goals.length,
    doneN = goals.filter((g) => g.status === "done").length,
    activeN = goals.filter((g) => g.status === "active").length,
    pct = total ? Math.round((doneN / total) * 100) : 0,
    filters = ["V\u0161e", ...GOAL_CATS.map((c) => c.filter)],
    setStatus = (id, st) => {
      const g0 = goals.find((g) => g.id === id);
      (setGoals((p) =>
        p.map((g) => (g.id === id ? { ...g, status: st, doneAt: st === "done" ? TODAY : void 0 } : g)),
      ),
        st === "done" &&
          g0 &&
          toast("Spln\u011Bno: " + g0.title, () => setGoals((p) => p.map((g) => (g.id === id ? g0 : g)))));
    },
    add = (e) => {
      (e.preventDefault(),
        f.title.trim() &&
          (setGoals([...goals, { id: uid(), title: f.title.trim(), cat: f.cat, status: "todo", custom: !0 }]),
          setF({ ...f, title: "" }),
          setAdding(!1)));
    },
    nq = norm(q.trim()),
    order = { active: 0, todo: 1, done: 2 },
    sections = GOAL_CATS.filter((c) => filter === "V\u0161e" || c.filter === filter)
      .map((c) => {
        const all = goals.filter((g) => g.cat === c.id),
          items = all
            .filter((g) => g.status !== "done" && (view === "all" || g.status === view))
            .filter((g) => !nq || norm(g.title).includes(nq))
            .sort((a, b) => order[a.status] - order[b.status] || (a.n || 999) - (b.n || 999));
        return { c, all, items };
      })
      .filter((s) => s.items.length > 0 || (view === "all" && !nq)),
    doneList = goals
      .filter((g) => g.status === "done")
      .filter((g) => filter === "V\u0161e" || (GOAL_CATS.find((c) => c.id === g.cat) || {}).filter === filter)
      .filter((g) => !nq || norm(g.title).includes(nq))
      .sort((a, b) => (b.doneAt || "").localeCompare(a.doneAt || "") || (a.n || 999) - (b.n || 999));
  return React.createElement(
    "div",
    { className: "flex flex-col gap-6" },
    React.createElement(
      "div",
      { className: "card p-5 relative overflow-hidden" },
      
      React.createElement(
        "div",
        { className: "relative flex flex-col gap-4" },
        React.createElement(
          "div",
          { className: "flex flex-wrap items-end justify-between gap-3" },
          React.createElement(
            "h2",
            { className: "font-display text-2xl font-bold flex items-center gap-2" },
            React.createElement(
              "span",
              { className: "text-muted" },
              React.createElement(Icon, { name: "Target", size: 22 }),
            ),
            "Bucket List",
          ),
          React.createElement(
            "button",
            { className: "btn btn-primary", onClick: () => setAdding(!adding) },
            React.createElement(Icon, { name: adding ? "X" : "Plus", size: 15 }),
            adding ? "Zav\u0159\xEDt" : "P\u0159idat c\xEDl",
          ),
        ),
        React.createElement(
          "div",
          { className: "grid grid-cols-2 sm:grid-cols-4 gap-4" },
          [
            ["Celkem c\xEDl\u016F", total, ""],
            ["Spln\u011Bno", doneN, "text-ok"],
            ["V \u0159e\u0161en\xED", activeN, "text-accent"],
            ["Dokon\u010Deno", pct + " %", "text-teal"],
          ].map(([l, v, cls]) =>
            React.createElement(
              "div",
              { key: l },
              React.createElement("div", { className: "label" }, l),
              React.createElement("div", { className: "font-display font-bold text-3xl tnum " + cls }, v),
            ),
          ),
        ),
        React.createElement(
          "div",
          {
            className: "bar",
            role: "progressbar",
            "aria-valuenow": pct,
            "aria-valuemin": "0",
            "aria-valuemax": "100",
          },
          React.createElement("span", { style: { width: pct + "%" } }),
        ),
        adding &&
          React.createElement(
            "form",
            { onSubmit: add, className: "grid gap-2 sm:grid-cols-[1fr_auto_auto]" },
            React.createElement("input", {
              id: "goal-title",
              autoFocus: !0,
              className: "field",
              placeholder: "Nov\xFD c\xEDl",
              value: f.title,
              onChange: (e) => setF({ ...f, title: e.target.value }),
            }),
            React.createElement(
              "select",
              {
                id: "goal-cat",
                className: "field",
                value: f.cat,
                onChange: (e) => setF({ ...f, cat: e.target.value }),
              },
              GOAL_CATS.map((c) => React.createElement("option", { key: c.id, value: c.id }, c.label)),
            ),
            React.createElement(
              "button",
              { className: "btn btn-primary justify-center", type: "submit" },
              "Ulo\u017Eit c\xEDl",
            ),
          ),
      ),
    ),
    React.createElement(
      "div",
      { className: "flex flex-col gap-3" },
      React.createElement(
        "div",
        { className: "flex flex-wrap items-center gap-3" },
        React.createElement(
          "label",
          { className: "search flex-1", style: { minWidth: 200 } },
          React.createElement(Icon, { name: "Search", size: 15 }),
          React.createElement("input", {
            id: "goal-search",
            type: "search",
            className: "field",
            placeholder: "Hledat c\xEDl",
            value: q,
            onChange: (e) => setQ(e.target.value),
            "aria-label": "Hledat v c\xEDlech",
          }),
        ),
        React.createElement(Seg, {
          value: view,
          onChange: setView,
          options: [
            { id: "all", label: "V\u0161echny" },
            { id: "active", label: "V \u0159e\u0161en\xED" },
            { id: "todo", label: "Nespln\u011Bno" },
          ],
        }),
      ),
      React.createElement(
        "div",
        { className: "scroll-x max-w-full" },
        React.createElement(
          "div",
          { className: "flex gap-2 w-max" },
          filters.map((x) =>
            React.createElement(
              "button",
              {
                key: x,
                className: "chip " + (filter === x ? "chip-solid" : ""),
                style: { padding: "6px 12px" },
                onClick: () => setFilter(x),
              },
              x,
            ),
          ),
        ),
      ),
    ),
    sections.length === 0 &&
      React.createElement(
        Empty,
        { icon: "SearchX" },
        "\u017D\xE1dn\xFD c\xEDl neodpov\xEDd\xE1 hled\xE1n\xED a filtru. Zkus jin\xE9 slovo nebo p\u0159epni na \u201EV\u0161echny\u201C.",
      ),
    React.createElement(
      "div",
      { className: "grid gap-4 lg:grid-cols-2 items-start" },
      sections.map(({ c, all, items }) => {
        const cDone = all.filter((g) => g.status === "done").length;
        return React.createElement(
          "section",
          { key: c.id, className: "card p-4 min-w-0" },
          React.createElement(
            "div",
            { className: "flex items-center justify-between gap-2 mb-3" },
            React.createElement(
              "h3",
              { className: "font-display font-semibold flex items-center gap-2" },
              React.createElement(
                "span",
                { className: "text-muted" },
                React.createElement(Icon, { name: c.icon, size: 16 }),
              ),
              c.label,
            ),
            React.createElement("span", { className: "label tnum" }, cDone, "/", all.length),
          ),
          React.createElement(
            "div",
            { className: "bar mb-2", style: { height: 4 } },
            React.createElement("span", {
              style: { width: (all.length ? (cDone / all.length) * 100 : 0) + "%" },
            }),
          ),
          items.length === 0 &&
            React.createElement(
              "p",
              { className: "text-sm text-muted py-2" },
              "V\u0161echno v t\xE9hle kategorii m\xE1\u0161 spln\u011Bn\xE9.",
            ),
          React.createElement(
            "ul",
            { className: "flex flex-col" },
            items.map((g) =>
              React.createElement(
                "li",
                {
                  key: g.id,
                  className:
                    "flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2 border-t border-line first:border-t-0",
                },
                React.createElement(
                  "span",
                  { className: "font-mono text-xs text-muted tnum w-6 text-right flex-none" },
                  g.n || "+",
                ),
                React.createElement(
                  "span",
                  {
                    className:
                      "flex-1 min-w-[150px] break-words " +
                      (g.status === "active" ? "text-accent font-medium" : ""),
                  },
                  g.title,
                ),
                React.createElement(
                  "div",
                  { className: "flex items-center gap-1 ml-9 sm:ml-0" },
                  React.createElement(
                    "div",
                    { className: "seg seg-sm" },
                    GOAL_STATUS.map((s) =>
                      React.createElement(
                        "button",
                        {
                          key: s.id,
                          type: "button",
                          "aria-pressed": g.status === s.id,
                          onClick: () => setStatus(g.id, s.id),
                        },
                        s.label,
                      ),
                    ),
                  ),
                  g.custom &&
                    React.createElement(
                      "button",
                      {
                        className: "icon-btn danger",
                        onClick: () => setGoals(goals.filter((x) => x.id !== g.id)),
                        "aria-label": "Smazat c\xEDl",
                      },
                      React.createElement(Icon, { name: "X", size: 14 }),
                    ),
                ),
              ),
            ),
          ),
        );
      }),
    ),
    React.createElement(
      "section",
      { className: "card p-4" },
      React.createElement(
        "div",
        { className: "flex items-center justify-between gap-2 mb-3" },
        React.createElement(
          "h3",
          { className: "font-display font-semibold flex items-center gap-2" },
          React.createElement(
            "span",
            { className: "text-ok" },
            React.createElement(Icon, { name: "Trophy", size: 16 }),
          ),
          "Spln\u011Bn\xE9 c\xEDle",
        ),
        React.createElement("span", { className: "label tnum" }, doneN),
      ),
      doneList.length === 0
        ? React.createElement(
            "p",
            { className: "text-sm text-muted" },
            "Zat\xEDm tu nic nen\xED. Kdy\u017E u c\xEDle klikne\u0161 na \u201ESpln\u011Bno\u201C, p\u0159esune se sem.",
          )
        : React.createElement(
            "ul",
            { className: "flex flex-col" },
            doneList.map((g) => {
              const c = GOAL_CATS.find((x) => x.id === g.cat) || GOAL_CATS[0];
              return React.createElement(
                "li",
                {
                  key: g.id,
                  className:
                    "flex flex-wrap items-center gap-x-3 gap-y-1 py-2 border-t border-line first:border-t-0",
                },
                React.createElement(
                  "span",
                  { className: "text-ok flex-none" },
                  React.createElement(Icon, { name: c.icon, size: 15 }),
                ),
                React.createElement("span", { className: "flex-1 min-w-[150px] break-words" }, g.title),
                g.doneAt && React.createElement("span", { className: "label tnum" }, fmtShort(g.doneAt)),
                React.createElement(
                  "button",
                  { type: "button", className: "chip", onClick: () => setStatus(g.id, "todo") },
                  React.createElement(Icon, { name: "Undo2", size: 12 }),
                  "Vr\xE1tit",
                ),
              );
            }),
          ),
    ),
  );
}
const GC = "Google Calendar",
  CAL_CATS = [
    { id: "navyky", label: "Opakovan\xE9 n\xE1vyky", color: "#039be5", g: "7" },
    { id: "vztahy", label: "Vztahy", color: "#b80672", g: "4" },
    { id: "penize", label: "Pen\xEDze", color: "#0b8043", g: "10" },
    { id: "vv", label: "Vertical Vision", color: "#8e24aa", g: "3" },
    { id: "trenink", label: "Tr\xE9ninky", color: "#f6bf26", g: "5", dark: !0 },
    { id: "spont", label: "Spont\xE1nn\xED ud\xE1losti", color: "#616161", g: "8" },
    { id: "skola", label: "\u0160kola & Projekt", color: "#3f51b5", g: "9" },
    { id: "content", label: "Content", color: "#d50000", g: "11" },
    { id: "narozeniny", label: "Narozeniny / Sv\xE1tek", color: "#33b679", g: "2" },
  ],
  GCOLOR = Object.fromEntries(CAL_CATS.map((c) => [c.g, c.id])),
  catOf = (id) => CAL_CATS.find((c) => c.id === id) || CAL_CATS[5],
  catStyle = (id) => {
    const c = catOf(id);
    return { background: c.color, color: c.dark ? "#1f1a05" : "#fff" };
  };
function guessCat(title, colorId) {
  if (colorId && GCOLOR[colorId]) return GCOLOR[colorId];
  const t = norm(title || "");
  return /narozenin|svatek|jmeniny/.test(t)
    ? "narozeniny"
    : /skola|test|maturit|zkous|projekt|resers|ucen/.test(t)
      ? "skola"
      : /trenin|kalistenik|posilovn|plavan|beh\b|hrazd/.test(t)
        ? "trenink"
        : /vertical|vv\b|natacen|zakazk|klient|strih/.test(t)
          ? "vv"
          : /content|vlog|reel|tiktok|instagram|video/.test(t)
            ? "content"
            : /lucka|rande/.test(t)
              ? "vztahy"
              : /faktur|vyplat|penize|vinted|resell/.test(t)
                ? "penize"
                : "navyky";
}
const CAL_START = 6,
  CAL_END = 24,
  HOUR_PX = 44,
  MPX = HOUR_PX / 60,
  addDays = (iso, n) => {
    const d = parse(iso);
    return (d.setDate(d.getDate() + n), toISO(d));
  },
  mondayOf = (iso) => {
    const d = parse(iso);
    return (d.setDate(d.getDate() - ((d.getDay() + 6) % 7)), toISO(d));
  },
  daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5),
  fmtHM = (ms) => {
    const d = new Date(ms);
    return pad(d.getHours()) + ":" + pad(d.getMinutes());
  },
  toMs = (iso, hmStr) => new Date(`${iso}T${hmStr}:00`).getTime(),
  isoLocal = (ms) => {
    const d = new Date(ms);
    return `${toISO(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
  },
  itemKey = (x) =>
    `${x.title.trim().toLowerCase()}|${x.allDay ? x.d1 : toISO(new Date(x.s)) + "|" + fmtHM(x.s)}`;
function timedItem(base, s, e) {
  return { ...base, allDay: !1, s, e: e > s ? e : s + 36e5 };
}
function fromLocal(c) {
  const base = { key: "c-" + c.id, id: c.id, title: c.title, cat: c.cat, src: "local", raw: c };
  if (c.allDay || !c.from) return { ...base, allDay: !0, d1: c.date, d2: c.date };
  let e = c.to ? toMs(c.date, c.to) : 0;
  const s = toMs(c.date, c.from);
  return (c.to && e <= s && (e += 864e5), timedItem(base, s, e));
}
function fromMilestone(m) {
  if (!m.date) return null;
  const base = { key: "m-" + m.id, title: m.title, cat: m.cat || "skola", src: "milestone", raw: m };
  return m.from && m.to
    ? timedItem(base, toMs(m.date, m.from), toMs(m.date, m.to))
    : { ...base, allDay: !0, d1: m.date, d2: m.end && m.end >= m.date ? m.end : m.date };
}
function fromTest(t) {
  return {
    key: "t-" + t.id,
    title: `Test: ${testTitle(t)}`,
    cat: "skola",
    src: "test",
    allDay: !0,
    d1: t.date,
    d2: t.date,
  };
}
function fromGoogle(g) {
  if (!g || g.status === "cancelled" || !g.start) return null;
  const title = g.summary || "(bez n\xE1zvu)",
    base = { key: "g-" + g.id, title, cat: guessCat(title, g.colorId), src: "google", link: g.htmlLink };
  if (g.start.date) {
    const d1 = g.start.date.slice(0, 10),
      d2 = g.end && g.end.date ? addDays(g.end.date.slice(0, 10), -1) : d1;
    return { ...base, allDay: !0, d1, d2: d2 < d1 ? d1 : d2 };
  }
  const s = new Date(g.start.dateTime).getTime();
  return isNaN(s)
    ? null
    : timedItem(base, s, new Date((g.end && g.end.dateTime) || g.start.dateTime).getTime());
}
function icsDate(v, params) {
  if (/VALUE=DATE(;|$)/i.test(params || "") || /^\d{8}$/.test(v))
    return { allDay: !0, iso: `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` };
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!m) return null;
  const a = m.slice(1, 7).map(Number);
  if (m[7]) return { allDay: !1, ms: Date.UTC(a[0], a[1] - 1, a[2], a[3], a[4], a[5]) };
  // Čas s TZID (např. Europe/Prague) přepočítat na skutečný okamžik, ať sedí i v jiném pásmu
  const tzid = ((params || "").match(/TZID=("?)([^";:]+)\1/i) || [])[2];
  if (tzid)
    try {
      return { allDay: !1, ms: wallToMs(tzid, a[0], a[1], a[2], a[3], a[4], a[5]) };
    } catch {}
  return { allDay: !1, ms: new Date(a[0], a[1] - 1, a[2], a[3], a[4], a[5]).getTime() };
}
function icsDur(v) {
  const m = (v || "").match(/P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?/);
  if (!m) return 0;
  const [w, d, h, mi, s] = m.slice(1).map((x) => +x || 0);
  return ((w * 7 + d) * 86400 + h * 3600 + mi * 60 + s) * 1e3;
}
function icsExpand(ds, rr, winStart, winEnd) {
  const r = Object.fromEntries(rr.split(";").map((p) => p.split("="))),
    iv = +r.INTERVAL || 1,
    count = r.COUNT ? +r.COUNT : 1 / 0,
    u = r.UNTIL ? icsDate(r.UNTIL, "") : null,
    end = Math.min(u ? (u.allDay ? parse(u.iso).getTime() + 864e5 - 1 : u.ms) : 1 / 0, winEnd),
    start = ds.allDay ? parse(ds.iso) : new Date(ds.ms),
    out = [];
  let n = 0,
    guard = 0;
  const emit = (d2) => {
      d2.getTime() >= winStart && out.push(ds.allDay ? toISO(d2) : d2.getTime());
    },
    DAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
  if (r.FREQ === "WEEKLY" && r.BYDAY) {
    const wd = r.BYDAY.split(",")
        .map((x) => DAYS[x.slice(-2)])
        .filter((x) => x != null)
        .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)),
      wk = new Date(start);
    for (wk.setDate(wk.getDate() - ((wk.getDay() + 6) % 7)); guard++ < 3e3; ) {
      for (const w of wd) {
        const d2 = new Date(wk);
        if ((d2.setDate(d2.getDate() + ((w + 6) % 7)), !(d2 < start))) {
          if (d2.getTime() > end || n >= count) return out;
          (emit(d2), n++);
        }
      }
      wk.setDate(wk.getDate() + 7 * iv);
    }
    return out;
  }
  const d = new Date(start);
  for (; guard++ < 4e4 && !(d.getTime() > end || n >= count); )
    if ((emit(new Date(d)), n++, r.FREQ === "DAILY")) d.setDate(d.getDate() + iv);
    else if (r.FREQ === "WEEKLY") d.setDate(d.getDate() + 7 * iv);
    else if (r.FREQ === "MONTHLY") d.setMonth(d.getMonth() + iv);
    else if (r.FREQ === "YEARLY") d.setFullYear(d.getFullYear() + iv);
    else break;
  return out;
}
function parseICS(text) {
  const lines = text
      .replace(
        /\r\n?/g,
        `
`,
      )
      .replace(/\n[ \t]/g, "").split(`
`),
    evs = [];
  let cur = null;
  const unesc = (v) =>
    v
      .replace(/\\n/gi, " ")
      .replace(/\\([,;\\])/g, "$1")
      .trim();
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      cur = { ex: [] };
      continue;
    }
    if (line === "END:VEVENT") {
      (cur && evs.push(cur), (cur = null));
      continue;
    }
    if (!cur) continue;
    const i = line.indexOf(":");
    if (i < 0) continue;
    const [name, ...ps] = line.slice(0, i).split(";"),
      params = ";" + ps.join(";"),
      val = line.slice(i + 1);
    switch (name.toUpperCase()) {
      case "SUMMARY":
        cur.title = unesc(val);
        break;
      case "DTSTART":
        cur.ds = icsDate(val, params);
        break;
      case "DTEND":
        cur.de = icsDate(val, params);
        break;
      case "DURATION":
        cur.dur = val;
        break;
      case "RRULE":
        cur.rr = val;
        break;
      case "UID":
        cur.uid = val;
        break;
      case "STATUS":
        cur.status = val.toUpperCase();
        break;
      case "RECURRENCE-ID":
        cur.rid = icsDate(val, params);
        break;
      case "EXDATE":
        val.split(",").forEach((x) => {
          const d = icsDate(x, params);
          d && cur.ex.push(d.allDay ? d.iso : d.ms);
        });
        break;
    }
  }
  const overrides = {};
  evs.forEach((e) => {
    e.rid &&
      e.uid &&
      (overrides[e.uid] = overrides[e.uid] || new Set()).add(e.rid.allDay ? e.rid.iso : e.rid.ms);
  });
  const winStart = Date.now() - 60 * 864e5,
    winEnd = Date.now() + 400 * 864e5,
    out = [];
  return (
    evs.forEach((e, ei) => {
      if (!e.ds || e.status === "CANCELLED") return;
      const title = e.title || "(bez n\xE1zvu)",
        cat = guessCat(title),
        skip = new Set([...e.ex, ...(!e.rid && overrides[e.uid] ? overrides[e.uid] : [])]),
        starts =
          e.rr && !e.rid ? icsExpand(e.ds, e.rr, winStart, winEnd) : [e.ds.allDay ? e.ds.iso : e.ds.ms];
      if (e.ds.allDay) {
        const span = e.de && e.de.allDay ? Math.max(0, daysBetween(e.ds.iso, e.de.iso) - 1) : 0;
        starts.forEach((iso, k) => {
          if (skip.has(iso)) return;
          const t = parse(iso).getTime();
          t < winStart - span * 864e5 ||
            t > winEnd ||
            out.push({
              key: `i-${ei}-${k}`,
              title,
              cat,
              src: "ics",
              allDay: !0,
              d1: iso,
              d2: addDays(iso, span),
            });
        });
      } else {
        const dur = e.de && !e.de.allDay ? e.de.ms - e.ds.ms : icsDur(e.dur) || 36e5;
        starts.forEach((ms, k) => {
          skip.has(ms) ||
            ms < winStart ||
            ms > winEnd ||
            out.push({
              key: `i-${ei}-${k}`,
              title,
              cat,
              src: "ics",
              allDay: !1,
              s: ms,
              e: ms + Math.max(dur, 15 * 6e4),
            });
        });
      }
    }),
    out.slice(0, 4e3)
  );
}
function Modal({ title, onClose, children }) {
  return (
    useEffect(() => {
      const k = (e) => {
        e.key === "Escape" && onClose();
      };
      return (window.addEventListener("keydown", k), () => window.removeEventListener("keydown", k));
    }, [onClose]),
    React.createElement(
      "div",
      {
        className: "fixed inset-0 z-50 overflow-y-auto gutter",
        style: {
          background: "rgba(4,7,11,.72)",
          paddingTop: "calc(env(safe-area-inset-top, 0px) + 48px)",
          paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 32px)",
        },
        onClick: onClose,
      },
      React.createElement(
        "div",
        {
          className: "card p-5 max-w-lg mx-auto flex flex-col gap-4",
          style: { background: "var(--panel)" },
          onClick: (e) => e.stopPropagation(),
          role: "dialog",
          "aria-modal": "true",
          "aria-label": title,
        },
        React.createElement(
          "div",
          { className: "flex items-center justify-between gap-3" },
          React.createElement("h2", { className: "font-display text-xl font-semibold" }, title),
          React.createElement(
            "button",
            { className: "icon-btn", onClick: onClose, "aria-label": "Zav\u0159\xEDt" },
            React.createElement(Icon, { name: "X", size: 18 }),
          ),
        ),
        children,
      ),
    )
  );
}
const BACKUP_SKIP = ["ics", "icalCache", "tab"];
function exportData() {
  const data = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(KEY)) continue;
      const short = k.slice(KEY.length);
      short.startsWith("__") ||
        BACKUP_SKIP.includes(short) ||
        (data[short] = JSON.parse(localStorage.getItem(k)));
    }
  } catch {}
  return JSON.stringify({ app: "ridici-panel-rp", v: 1, at: new Date().toISOString(), data });
}
function DataBackup({ allowImport }) {
  const [out] = useState(exportData),
    [inp, setInp] = useState(""),
    [msg, setMsg] = useState(""),
    copy = (e) => {
      const ta = document.getElementById("backup-out"),
        sel = () => {
          ta && (ta.focus(), ta.select());
        };
      try {
        navigator.clipboard.writeText(out).then(
          () => setMsg("Zkop\xEDrov\xE1no do schr\xE1nky."),
          () => {
            (sel(), setMsg("Text je ozna\u010Den\xFD, zkop\xEDruj ho ru\u010Dn\u011B (\u2318C)."));
          },
        );
      } catch {
        (sel(), setMsg("Text je ozna\u010Den\xFD, zkop\xEDruj ho ru\u010Dn\u011B (\u2318C)."));
      }
    },
    doImport = () => {
      let parsed;
      try {
        parsed = JSON.parse(inp.trim());
      } catch {
        setMsg("Tohle nen\xED platn\xE1 z\xE1loha. Vlo\u017E cel\xFD zkop\xEDrovan\xFD text.");
        return;
      }
      if (!parsed || parsed.app !== "ridici-panel-rp" || typeof parsed.data != "object") {
        setMsg("Tohle nen\xED z\xE1loha z \u0158\xEDdic\xEDho panelu.");
        return;
      }
      try {
        const keys = Object.keys(parsed.data);
        keys.forEach((k) => localStorage.setItem(KEY + k, JSON.stringify(parsed.data[k])));
        const dirty = {};
        (keys.forEach((k) => {
          dirty[k] = 1;
        }),
          localStorage.setItem(KEY + "__dirty", JSON.stringify(dirty)));
      } catch {
        setMsg("Data se nepoda\u0159ilo ulo\u017Eit.");
        return;
      }
      location.reload();
    };
  return React.createElement(
    "div",
    { className: "flex flex-col gap-4 text-sm" },
    React.createElement(
      "div",
      { className: "flex flex-col gap-2" },
      React.createElement(
        "div",
        { className: "font-medium" },
        "Exportovat data z tohoto za\u0159\xEDzen\xED",
      ),
      React.createElement("textarea", {
        id: "backup-out",
        className: "field font-mono",
        rows: "4",
        readOnly: !0,
        value: out,
        onFocus: (e) => e.target.select(),
      }),
      React.createElement(
        "div",
        { className: "flex items-center gap-3" },
        React.createElement(
          "button",
          { type: "button", className: "btn btn-primary", onClick: copy },
          React.createElement(Icon, { name: "Copy", size: 14 }),
          "Kop\xEDrovat z\xE1lohu",
        ),
        !allowImport && msg && React.createElement("span", { className: "text-muted" }, msg),
      ),
    ),
    allowImport &&
      React.createElement(
        "div",
        { className: "flex flex-col gap-2 border-t border-line pt-4" },
        React.createElement("div", { className: "font-medium" }, "Importovat z\xE1lohu"),
        React.createElement(
          "p",
          { className: "text-muted" },
          "Vlo\u017E text zkop\xEDrovan\xFD z dashboardu v Claude. P\u0159ep\xED\u0161e \xFAkoly, testy, n\xE1kupy, c\xEDle i kalend\xE1\u0159 v aplikaci a po p\u0159ihl\xE1\u0161en\xED je po\u0161le na ostatn\xED za\u0159\xEDzen\xED.",
        ),
        React.createElement("textarea", {
          id: "backup-in",
          className: "field font-mono",
          rows: "4",
          placeholder: '{"app":"ridici-panel-rp",\u2026}',
          value: inp,
          onChange: (e) => setInp(e.target.value),
        }),
        React.createElement(
          "div",
          { className: "flex flex-wrap items-center gap-3" },
          React.createElement(
            "button",
            { type: "button", className: "btn", disabled: !inp.trim(), onClick: doImport },
            React.createElement(Icon, { name: "Upload", size: 14 }),
            "Importovat",
          ),
          msg && React.createElement("span", { className: "text-muted" }, msg),
        ),
      ),
  );
}
const VAPID_PUBLIC =
    "BAJnX0EmORIEnVvI7Q0ifYZcun6XTnZa6SbKGKeXDqmXjv0d42jZOQppqkYLO56davpKfO6j5DCLYGgD88Zw1vs",
  DEFAULT_NS = {
    bdayOn: !0,
    bdayTime: "08:00",
    bdayBefore: !0,
    testOn: !0,
    testTime: "18:00",
    taskOn: !0,
    taskTime: "07:30",
    calBefore: 0,
    calIgnore: "span\xED, \u0161kola",
  },
  REPEATS = [
    { id: "daily", label: "Ka\u017Ed\xFD den" },
    { id: "weekdays", label: "Pracovn\xED dny" },
    { id: "weekly", label: "Vybran\xE9 dny" },
    { id: "once", label: "Jednou" },
  ],
  WD = ["Po", "\xDAt", "St", "\u010Ct", "P\xE1", "So", "Ne"],
  BDAY_RX = /narozenin|svatek|jmenin|birthday/,
  b64uToBytes = (s) => {
    for (s = s.replace(/-/g, "+").replace(/_/g, "/"); s.length % 4; ) s += "=";
    const r = atob(s),
      o = new Uint8Array(r.length);
    for (let i = 0; i < r.length; i++) o[i] = r.charCodeAt(i);
    return o;
  };
async function callTick(body) {
  const tok = await Sync.token();
  if (!tok) throw new Error("Nejd\u0159\xEDv se p\u0159ihlas.");
  const r = await fetch(CFG.supabaseUrl + "/functions/v1/tick", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + tok,
        apikey: CFG.supabaseKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }),
    j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Server vr\xE1til chybu " + r.status);
  return j;
}
const relDays = (n) => (n === 0 ? "dnes" : n === 1 ? "z\xEDtra" : `za ${n} ${dny(n)}`);
function nextOccurrence(mmdd) {
  const y = parse(TODAY).getFullYear();
  let iso = `${y}-${mmdd}`;
  return (
    mmdd === "02-29" && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) && (iso = `${y}-02-28`),
    iso < TODAY && (iso = `${y + 1}-${mmdd === "02-29" ? "02-28" : mmdd}`),
    iso
  );
}
function Toggle({ id, on, onChange, label }) {
  return React.createElement(
    "button",
    {
      id,
      type: "button",
      role: "switch",
      "aria-checked": on,
      "aria-label": label,
      onClick: () => onChange(!on),
      className: "flex-none",
      style: {
        width: 40,
        height: 24,
        borderRadius: 99,
        border: "1px solid var(--line)",
        background: on ? "var(--ok)" : "var(--panel2)",
        position: "relative",
        transition: "background .15s",
      },
    },
    React.createElement("span", {
      style: {
        position: "absolute",
        top: 2,
        left: on ? 18 : 2,
        width: 18,
        height: 18,
        borderRadius: 99,
        background: on ? "#0a0f15" : "var(--muted)",
        transition: "left .15s",
      },
    }),
  );
}
function Spark({ hist }) {
  const pts = (hist || []).map((h) => h.p).filter((p) => p > 0);
  if (pts.length < 2) return null;
  const W = 120,
    H = 30,
    lo = Math.min(...pts),
    hi = Math.max(...pts),
    span = hi - lo || 1,
    xy = pts.map((p, i) => [(i / (pts.length - 1)) * (W - 4) + 2, H - 3 - ((p - lo) / span) * (H - 6)]),
    last = xy[xy.length - 1];
  return React.createElement(
    "svg",
    { width: W, height: H, viewBox: `0 0 ${W} ${H}`, "aria-label": "V\xFDvoj ceny", className: "flex-none" },
    React.createElement("polyline", {
      points: xy.map((p) => p.join(",")).join(" "),
      fill: "none",
      stroke: "var(--teal)",
      strokeWidth: "1.6",
      strokeLinejoin: "round",
    }),
    React.createElement("circle", { cx: last[0], cy: last[1], r: "2.6", fill: "var(--accent)" }),
  );
}
function DeviceNotif() {
  const { user } = useSyncStatus(),
    supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window,
    isIOS =
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1),
    standalone =
      (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === !0,
    [on, setOn] = useState(null),
    [msg, setMsg] = useState(""),
    [busy, setBusy] = useState(!1);
  useEffect(() => {
    supported &&
      navigator.serviceWorker.ready
        .then((r) => r.pushManager.getSubscription())
        .then((s) => setOn(!!s && Notification.permission === "granted"))
        .catch(() => setOn(!1));
  }, []);
  const enable = async () => {
      (setBusy(!0), setMsg(""));
      try {
        if ((await Notification.requestPermission()) !== "granted") {
          setMsg(
            "Notifikace jsou zak\xE1zan\xE9. Povol je v Nastaven\xED \u2192 Ozn\xE1men\xED \u2192 Panel R.P.",
          );
          return;
        }
        const reg = await navigator.serviceWorker.ready,
          j = (
            (await reg.pushManager.getSubscription()) ||
            (await reg.pushManager.subscribe({
              userVisibleOnly: !0,
              applicationServerKey: b64uToBytes(VAPID_PUBLIC),
            }))
          ).toJSON(),
          { error } = await Sync.client
            .from("push_subs")
            .upsert(
              {
                endpoint: j.endpoint,
                user_id: Sync.user.id,
                p256dh: j.keys.p256dh,
                auth: j.keys.auth,
                ua: navigator.userAgent.slice(0, 200),
              },
              { onConflict: "endpoint" },
            );
        if (error) throw new Error(error.message);
        (setOn(!0), setMsg("Hotovo. Tohle za\u0159\xEDzen\xED te\u010F dost\xE1v\xE1 notifikace."));
      } catch (e) {
        setMsg("Nepovedlo se: " + (e.message || e));
      } finally {
        setBusy(!1);
      }
    },
    disable = async () => {
      setBusy(!0);
      try {
        const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
        (s &&
          (await Sync.client.from("push_subs").delete().eq("endpoint", s.endpoint), await s.unsubscribe()),
          setOn(!1),
          setMsg("Notifikace na tomto za\u0159\xEDzen\xED jsou vypnut\xE9."));
      } catch (e) {
        setMsg("Nepovedlo se: " + (e.message || e));
      } finally {
        setBusy(!1);
      }
    },
    test = async () => {
      (setBusy(!0), setMsg(""));
      try {
        const r = await callTick({ action: "test" });
        setMsg(
          r.sent
            ? `Odesl\xE1no na ${r.sent} ${(r.sent === 1, "za\u0159\xEDzen\xED")}.`
            : "\u017D\xE1dn\xE9 za\u0159\xEDzen\xED nem\xE1 notifikace zapnut\xE9.",
        );
      } catch (e) {
        setMsg(e.message);
      } finally {
        setBusy(!1);
      }
    };
  let body;
  return (
    supported
      ? user
        ? (body = React.createElement(
            "div",
            { className: "flex flex-wrap items-center gap-2" },
            on
              ? React.createElement(
                  "span",
                  { className: "chip chip-ok" },
                  React.createElement(Icon, { name: "BellRing", size: 12 }),
                  "Zapnuto na tomto za\u0159\xEDzen\xED",
                )
              : React.createElement("span", { className: "chip" }, "Na tomto za\u0159\xEDzen\xED vypnuto"),
            !on &&
              React.createElement(
                "button",
                { className: "btn btn-primary", disabled: busy, onClick: enable },
                React.createElement(Icon, { name: "Bell", size: 14 }),
                "Zapnout notifikace",
              ),
            on &&
              React.createElement(
                "button",
                { className: "btn", disabled: busy, onClick: test },
                React.createElement(Icon, { name: "Send", size: 14 }),
                "Poslat zku\u0161ebn\xED",
              ),
            on &&
              React.createElement(
                "button",
                { className: "btn", disabled: busy, onClick: disable },
                React.createElement(Icon, { name: "BellOff", size: 14 }),
                "Vypnout",
              ),
          ))
        : (body = React.createElement(
            "p",
            { className: "text-sm text-muted" },
            "P\u0159ihlas se vpravo naho\u0159e. Notifikace pos\xEDl\xE1 tv\u016Fj \xFA\u010Det.",
          ))
      : (body = React.createElement(
          "p",
          { className: "text-sm text-muted" },
          isIOS && !standalone
            ? "Na iPhonu a iPadu funguj\xED notifikace jen v aplikaci p\u0159idan\xE9 na plochu. V Safari dej Sd\xEDlet \u2192 P\u0159idat na plochu a otev\u0159i aplikaci odtamtud."
            : "Tenhle prohl\xED\u017Ee\u010D notifikace neum\xED. Pou\u017Eij Safari nebo Chrome.",
        )),
    React.createElement(
      "section",
      { className: "card p-4 flex flex-col gap-3" },
      React.createElement(
        "h3",
        { className: "font-display font-semibold flex items-center gap-2" },
        React.createElement(
          "span",
          { className: "text-muted" },
          React.createElement(Icon, { name: "Smartphone", size: 16 }),
        ),
        "Notifikace na tomto za\u0159\xEDzen\xED",
      ),
      body,
      msg && React.createElement("p", { className: "text-sm", style: { color: "var(--accent)" } }, msg),
      React.createElement(
        "p",
        { className: "text-xs text-muted" },
        "Zapni je zvl\xE1\u0161\u0165 na iPhonu, iPadu i Macu. Notifikace chod\xED, i kdy\u017E je aplikace zav\u0159en\xE1, obvykle do 5 minut od nastaven\xE9ho \u010Dasu.",
      ),
    )
  );
}
function AutoRow({ id, icon, title, on, onToggle, children }) {
  return React.createElement(
    "div",
    { className: "flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 border-t border-line first:border-t-0" },
    React.createElement(
      "span",
      { className: "text-muted flex-none" },
      React.createElement(Icon, { name: icon, size: 16 }),
    ),
    React.createElement("span", { className: "flex-1 min-w-[150px] font-medium" }, title),
    on && children,
    React.createElement(Toggle, { id, on, onChange: onToggle, label: title }),
  );
}
function ReminderSection({ reminders, setReminders, ns, setNs }) {
  const [f, setF] = useState({ title: "", time: "08:00", repeat: "daily", days: [1], date: TODAY }),
    S = { ...DEFAULT_NS, ...ns },
    setS = (patch) => setNs({ ...S, ...patch }),
    add = (e) => {
      (e.preventDefault(),
        !(!f.title.trim() || !f.time) &&
          (setReminders([
            ...reminders,
            {
              id: uid(),
              title: f.title.trim(),
              time: f.time,
              repeat: f.repeat,
              days: f.days,
              date: f.date,
              active: !0,
            },
          ]),
          setF({ ...f, title: "" })));
    },
    upd = (id, patch) => setReminders((p) => p.map((r) => (r.id === id ? { ...r, ...patch } : r))),
    repeatText = (r) =>
      r.repeat === "weekly"
        ? (r.days || [])
            .slice()
            .sort()
            .map((d) => WD[d - 1])
            .join(", ")
        : r.repeat === "once"
          ? fmtDate(r.date)
          : (REPEATS.find((x) => x.id === r.repeat) || REPEATS[0]).label,
    sorted = [...reminders].sort((a, b) => a.time.localeCompare(b.time));
  return React.createElement(
    "section",
    { className: "card p-4 flex flex-col gap-4" },
    React.createElement(
      "h3",
      { className: "font-display font-semibold flex items-center gap-2" },
      React.createElement(
        "span",
        { className: "text-muted" },
        React.createElement(Icon, { name: "AlarmClock", size: 16 }),
      ),
      "P\u0159ipom\xEDnky",
    ),
    React.createElement(
      "form",
      { onSubmit: add, className: "grid gap-2 sm:grid-cols-[1fr_110px_auto_auto] items-end" },
      React.createElement(
        "label",
        { className: "flex flex-col gap-1 min-w-0" },
        React.createElement("span", { className: "label" }, "Co p\u0159ipomenout"),
        React.createElement("input", {
          id: "rem-title",
          className: "field",
          placeholder: "nap\u0159. Vz\xEDt kreatin",
          value: f.title,
          onChange: (e) => setF({ ...f, title: e.target.value }),
        }),
      ),
      React.createElement(
        "label",
        { className: "flex flex-col gap-1" },
        React.createElement("span", { className: "label" }, "\u010Cas"),
        React.createElement("input", {
          id: "rem-time",
          type: "time",
          className: "field tnum",
          value: f.time,
          onChange: (e) => setF({ ...f, time: e.target.value }),
        }),
      ),
      React.createElement(
        "label",
        { className: "flex flex-col gap-1" },
        React.createElement("span", { className: "label" }, "Opakov\xE1n\xED"),
        React.createElement(
          "select",
          {
            id: "rem-repeat",
            className: "field",
            value: f.repeat,
            onChange: (e) => setF({ ...f, repeat: e.target.value }),
          },
          REPEATS.map((r) => React.createElement("option", { key: r.id, value: r.id }, r.label)),
        ),
      ),
      React.createElement(
        "button",
        { className: "btn btn-primary justify-center", type: "submit" },
        React.createElement(Icon, { name: "Plus", size: 15 }),
        "P\u0159idat",
      ),
      f.repeat === "weekly" &&
        React.createElement(
          "div",
          { className: "flex flex-wrap gap-1.5 sm:col-span-4" },
          WD.map((d, i) => {
            const on = f.days.includes(i + 1);
            return React.createElement(
              "button",
              {
                key: d,
                type: "button",
                className: "chip " + (on ? "chip-solid" : ""),
                style: { padding: "5px 11px" },
                "aria-pressed": on,
                onClick: () =>
                  setF({ ...f, days: on ? f.days.filter((x) => x !== i + 1) : [...f.days, i + 1] }),
              },
              d,
            );
          }),
        ),
      f.repeat === "once" &&
        React.createElement(
          "label",
          { className: "flex flex-col gap-1 sm:col-span-2" },
          React.createElement("span", { className: "label" }, "Datum"),
          React.createElement("input", {
            id: "rem-date",
            type: "date",
            className: "field",
            value: f.date,
            onChange: (e) => setF({ ...f, date: e.target.value }),
          }),
        ),
    ),
    sorted.length === 0
      ? React.createElement(
          "p",
          { className: "text-sm text-muted" },
          "Zat\xEDm \u017E\xE1dn\xE9 vlastn\xED p\u0159ipom\xEDnky. P\u0159idej t\u0159eba \u201EVz\xEDt kreatin\u201C ka\u017Ed\xFD den v 8:00.",
        )
      : React.createElement(
          "ul",
          { className: "flex flex-col" },
          sorted.map((r) =>
            React.createElement(
              "li",
              {
                key: r.id,
                className:
                  "flex flex-wrap items-center gap-x-3 gap-y-1 py-2 border-t border-line first:border-t-0",
                style: r.active === !1 ? { opacity: 0.5 } : null,
              },
              React.createElement(
                "span",
                { className: "font-display font-semibold tnum text-lg w-14 flex-none" },
                r.time,
              ),
              React.createElement(
                "span",
                { className: "flex-1 min-w-[140px] break-words font-medium" },
                r.title,
              ),
              React.createElement("span", { className: "chip" }, repeatText(r)),
              React.createElement(Toggle, {
                id: "rem-on-" + r.id,
                on: r.active !== !1,
                onChange: (v) => upd(r.id, { active: v }),
                label: "Zapnout " + r.title,
              }),
              React.createElement(
                "button",
                {
                  className: "icon-btn danger",
                  onClick: () => {
                    setReminders((p) => p.filter((x) => x.id !== r.id));
                    toast("Smaz\xE1no: " + r.title, () => setReminders((p) => [...p, r]));
                  },
                  "aria-label": "Smazat " + r.title,
                  title: "Smazat",
                },
                React.createElement(Icon, { name: "Trash2", size: 14 }),
              ),
            ),
          ),
        ),
    React.createElement(
      "div",
      { className: "flex flex-col" },
      React.createElement("div", { className: "label mb-1" }, "Automaticky"),
      React.createElement(
        AutoRow,
        {
          id: "ns-bday",
          icon: "Cake",
          title: "Narozeniny a sv\xE1tky",
          on: S.bdayOn,
          onToggle: (v) => setS({ bdayOn: v }),
        },
        React.createElement("input", {
          id: "ns-bday-time",
          type: "time",
          className: "field tnum",
          style: { width: 104 },
          value: S.bdayTime,
          onChange: (e) => setS({ bdayTime: e.target.value }),
          "aria-label": "\u010Cas p\u0159ipom\xEDnky narozenin",
        }),
        React.createElement(
          "label",
          { className: "flex items-center gap-1.5 text-sm text-muted" },
          React.createElement("input", {
            id: "ns-bday-before",
            type: "checkbox",
            checked: S.bdayBefore,
            onChange: (e) => setS({ bdayBefore: e.target.checked }),
            style: { accentColor: "var(--accent)" },
          }),
          "i den p\u0159edem",
        ),
      ),
      React.createElement(
        AutoRow,
        {
          id: "ns-test",
          icon: "GraduationCap",
          title: "Testy (ve\u010Der p\u0159edem)",
          on: S.testOn,
          onToggle: (v) => setS({ testOn: v }),
        },
        React.createElement("input", {
          id: "ns-test-time",
          type: "time",
          className: "field tnum",
          style: { width: 104 },
          value: S.testTime,
          onChange: (e) => setS({ testTime: e.target.value }),
          "aria-label": "\u010Cas p\u0159ipom\xEDnky test\u016F",
        }),
      ),
      React.createElement(
        AutoRow,
        {
          id: "ns-task",
          icon: "ListTodo",
          title: "\xDAkoly s term\xEDnem na dne\u0161ek",
          on: S.taskOn,
          onToggle: (v) => setS({ taskOn: v }),
        },
        React.createElement("input", {
          id: "ns-task-time",
          type: "time",
          className: "field tnum",
          style: { width: 104 },
          value: S.taskTime,
          onChange: (e) => setS({ taskTime: e.target.value }),
          "aria-label": "\u010Cas p\u0159ipom\xEDnky \xFAkol\u016F",
        }),
      ),
      React.createElement(
        AutoRow,
        {
          id: "ns-cal",
          icon: "CalendarClock",
          title: "Ud\xE1losti z Google Kalend\xE1\u0159e",
          on: Number(S.calBefore) > 0,
          onToggle: (v) => setS({ calBefore: v ? 30 : 0 }),
        },
        React.createElement(
          "select",
          {
            id: "ns-cal-before",
            className: "field",
            style: { width: "auto" },
            value: S.calBefore,
            onChange: (e) => setS({ calBefore: Number(e.target.value) }),
            "aria-label": "Kolik minut p\u0159edem",
          },
          [10, 15, 30, 60, 120].map((m) =>
            React.createElement("option", { key: m, value: m }, m, " min p\u0159edem"),
          ),
        ),
      ),
      Number(S.calBefore) > 0 &&
        React.createElement(
          "label",
          { className: "flex flex-col gap-1 pt-1 pb-2" },
          React.createElement(
            "span",
            { className: "label" },
            "Neupozor\u0148ovat na ud\xE1losti obsahuj\xEDc\xED (odd\u011Blen\xE9 \u010D\xE1rkou)",
          ),
          React.createElement("input", {
            id: "ns-cal-ignore",
            className: "field",
            value: S.calIgnore,
            onChange: (e) => setS({ calIgnore: e.target.value }),
          }),
        ),
    ),
  );
}
function PeopleSection({ people, setPeople, cal = [], ns, setNs }) {
  const [f, setF] = useState({ name: "", kind: "narozeniny", date: "" }),
    S = { ...DEFAULT_NS, ...ns },
    hiddenCal = S.bdayHide || [],
    delOwn = (id) => {
      const p0 = people.find((x) => x.id === id);
      if (!p0) return;
      setPeople((q) => q.filter((x) => x.id !== id));
      toast("Smaz\xE1no: " + p0.name, () => setPeople((q) => [...q, p0]));
    },
    hideCal = (title) => {
      setNs({ ...S, bdayHide: [...hiddenCal, norm(title)] });
      toast("Skryto: " + title, () => setNs((cur) => ({ ...cur, bdayHide: (cur.bdayHide || []).filter((t) => t !== norm(title)) })));
    };
  const add = (e) => {
      (e.preventDefault(),
        !(!f.name.trim() || !f.date) &&
          (setPeople([...people, { id: uid(), name: f.name.trim(), kind: f.kind, date: f.date }]),
          setF({ ...f, name: "", date: "" })));
    },
    list = [];
  people.forEach((p) => {
    const next = nextOccurrence(p.date.slice(5)),
      y = +p.date.slice(0, 4),
      age = p.kind === "narozeniny" && y < parse(TODAY).getFullYear() ? +next.slice(0, 4) - y : null;
    list.push({ key: p.id, name: p.name, kind: p.kind, next, age, own: !0 });
  });
  const seen = new Set(people.map((p) => norm(p.name))),
    limit = addDays(TODAY, 120);
  (cal
    .filter((x) => x.allDay && x.d1 >= TODAY && x.d1 <= limit && BDAY_RX.test(norm(x.title)))
    .sort((a, b) => a.d1.localeCompare(b.d1))
    .forEach((x) => {
      const t = norm(x.title);
      hiddenCal.includes(t) ||
        [...seen].some((n) => t.includes(n)) ||
        (seen.add(t),
        list.push({
          key: "c" + x.key,
          name: x.title,
          kind: /svatek|jmenin/.test(t) ? "svatek" : "narozeniny",
          next: x.d1,
          age: null,
          own: !1,
        }));
    }),
    list.sort((a, b) => a.next.localeCompare(b.next)));
  const upcoming = list.filter((x) => daysBetween(TODAY, x.next) <= 60);
  return React.createElement(
    "section",
    { className: "card p-4 flex flex-col gap-4" },
    React.createElement(
      "h3",
      { className: "font-display font-semibold flex items-center gap-2" },
      React.createElement(
        "span",
        { className: "text-muted" },
        React.createElement(Icon, { name: "Cake", size: 16 }),
      ),
      "Narozeniny a sv\xE1tky",
    ),
    React.createElement(
      "form",
      { onSubmit: add, className: "grid gap-2 grid-cols-2 sm:grid-cols-[1fr_auto_160px_auto] items-end" },
      React.createElement(
        "label",
        { className: "flex flex-col gap-1 col-span-2 sm:col-span-1 min-w-0" },
        React.createElement("span", { className: "label" }, "Jm\xE9no"),
        React.createElement("input", {
          id: "pp-name",
          className: "field",
          placeholder: "nap\u0159. Bohdan",
          value: f.name,
          onChange: (e) => setF({ ...f, name: e.target.value }),
        }),
      ),
      React.createElement(
        "label",
        { className: "flex flex-col gap-1" },
        React.createElement("span", { className: "label" }, "Co slav\xED"),
        React.createElement(
          "select",
          {
            id: "pp-kind",
            className: "field",
            value: f.kind,
            onChange: (e) => setF({ ...f, kind: e.target.value }),
          },
          React.createElement("option", { value: "narozeniny" }, "Narozeniny"),
          React.createElement("option", { value: "svatek" }, "Sv\xE1tek"),
        ),
      ),
      React.createElement(
        "label",
        { className: "flex flex-col gap-1" },
        React.createElement("span", { className: "label" }, "Datum"),
        React.createElement("input", {
          id: "pp-date",
          type: "date",
          className: "field",
          value: f.date,
          onChange: (e) => setF({ ...f, date: e.target.value }),
        }),
      ),
      React.createElement(
        "button",
        { className: "btn btn-primary justify-center col-span-2 sm:col-span-1", type: "submit" },
        React.createElement(Icon, { name: "Plus", size: 15 }),
        "P\u0159idat",
      ),
    ),
    React.createElement(
      "p",
      { className: "text-xs text-muted -mt-2" },
      "U narozenin zadej skute\u010Dn\xE9 datum narozen\xED a uk\xE1\u017Ee se i v\u011Bk. U sv\xE1tku na roku nez\xE1le\u017E\xED.",
    ),
    React.createElement(
      "div",
      null,
      React.createElement("div", { className: "label mb-1" }, "Nejbli\u017E\u0161\xEDch 60 dn\xED"),
      upcoming.length === 0
        ? React.createElement(
            "p",
            { className: "text-sm text-muted" },
            "Nic v dohledu. ",
            cal.length
              ? ""
              : "Narozeniny z Google Kalend\xE1\u0159e se uk\xE1\u017Eou, a\u017E dole vypln\xED\u0161 adresu kalend\xE1\u0159e.",
          )
        : React.createElement(
            "ul",
            { className: "flex flex-col" },
            upcoming.map((x) => {
              const d = daysBetween(TODAY, x.next);
              return React.createElement(
                "li",
                {
                  key: x.key,
                  className:
                    "flex flex-wrap items-center gap-x-3 gap-y-1 py-2 border-t border-line first:border-t-0 " +
                    (d <= 1 ? "text-accent" : ""),
                },
                React.createElement(
                  "span",
                  {
                    className: "flex-none",
                    style: { color: x.kind === "svatek" ? "var(--teal)" : "var(--accent)" },
                  },
                  React.createElement(Icon, { name: x.kind === "svatek" ? "Flower2" : "Cake", size: 15 }),
                ),
                React.createElement(
                  "span",
                  { className: "flex-1 min-w-[140px] font-medium break-words" },
                  x.name,
                  x.age ? ` \xB7 ${x.age} let` : "",
                ),
                React.createElement("span", { className: "label tnum" }, fmtShort(x.next)),
                React.createElement(
                  "span",
                  { className: "chip " + (d <= 1 ? "chip-solid" : "") },
                  relDays(d),
                ),
                !x.own && React.createElement("span", { className: "chip" }, "z kalend\xE1\u0159e"),
                React.createElement(
                  "button",
                  {
                    type: "button",
                    className: "icon-btn danger",
                    onClick: () => (x.own ? delOwn(x.key) : hideCal(x.name)),
                    "aria-label": (x.own ? "Smazat " : "Skr\xFDt ") + x.name,
                    title: x.own ? "Smazat" : "Skr\xFDt",
                  },
                  React.createElement(Icon, { name: x.own ? "Trash2" : "EyeOff", size: 14 }),
                ),
              );
            }),
          ),
    ),
    hiddenCal.length > 0 &&
      React.createElement(
        "details",
        null,
        React.createElement("summary", { className: "cursor-pointer label" }, "Skryt\xE9 z kalend\xE1\u0159e (", hiddenCal.length, ")"),
        React.createElement(
          "ul",
          { className: "flex flex-col mt-2" },
          hiddenCal.map((t) =>
            React.createElement(
              "li",
              { key: t, className: "flex items-center gap-3 py-1.5 text-sm" },
              React.createElement("span", { className: "flex-1 min-w-0 break-words" }, t),
              React.createElement(
                "button",
                { type: "button", className: "chip", onClick: () => setNs({ ...S, bdayHide: hiddenCal.filter((x) => x !== t) }) },
                "Zobrazit",
              ),
            ),
          ),
        ),
      ),
    people.length > 0 &&
      React.createElement(
        "details",
        null,
        React.createElement(
          "summary",
          { className: "cursor-pointer label" },
          "Ru\u010Dn\u011B p\u0159idan\xED (",
          people.length,
          ")",
        ),
        React.createElement(
          "ul",
          { className: "flex flex-col mt-2" },
          people.map((p) =>
            React.createElement(
              "li",
              { key: p.id, className: "flex items-center gap-3 py-1.5 text-sm" },
              React.createElement(
                "span",
                { className: "flex-1 min-w-0 break-words" },
                p.name,
                " \xB7 ",
                p.kind === "svatek" ? "sv\xE1tek" : "narozeniny",
                " ",
                fmtShort(p.date),
              ),
              React.createElement(
                "button",
                {
                  className: "icon-btn danger",
                  onClick: () => delOwn(p.id),
                  "aria-label": "Smazat " + p.name,
                },
                React.createElement(Icon, { name: "Trash2", size: 14 }),
              ),
            ),
          ),
        ),
      ),
  );
}
function WatchSection({ watchers, setWatchers }) {
  const { user } = useSyncStatus(),
    [f, setF] = useState({ url: "", name: "", target: "" }),
    [state, setState] = useState({}),
    [busy, setBusy] = useState({}),
    [msg, setMsg] = useState(""),
    load = async () => {
      if (!Sync.client || !Sync.user) return;
      const { data } = await Sync.client.from("watch_state").select("*");
      data && setState(Object.fromEntries(data.map((r) => [r.watch_id, r])));
    };
  useEffect(() => {
    load();
  }, [user]);
  const check = async (w) => {
      (setBusy((b) => ({ ...b, [w.id]: !0 })), setMsg(""));
      try {
        const r = await callTick({ action: "check", watch: w });
        setState((s) => ({ ...s, [w.id]: r }));
      } catch (e) {
        setMsg(e.message);
      } finally {
        setBusy((b) => ({ ...b, [w.id]: !1 }));
      }
    },
    add = (e) => {
      e.preventDefault();
      const url = f.url.trim();
      if (!/^https?:\/\//.test(url)) {
        setMsg("Vlo\u017E cel\xFD odkaz na produkt (za\u010D\xEDn\xE1 https://).");
        return;
      }
      const w = { id: uid(), url, name: f.name.trim(), target: Number(f.target) || 0, active: !0 };
      (setWatchers([...watchers, w]), setF({ url: "", name: "", target: "" }), Sync.user && check(w));
    },
    upd = (id, patch) => setWatchers((p) => p.map((w) => (w.id === id ? { ...w, ...patch } : w))),
    ago = (iso) => {
      if (!iso) return "zat\xEDm nezkontrolov\xE1no";
      const m = Math.round((Date.now() - Date.parse(iso)) / 6e4);
      return m < 1
        ? "pr\xE1v\u011B te\u010F"
        : m < 60
          ? `p\u0159ed ${m} min`
          : m < 1440
            ? `p\u0159ed ${Math.round(m / 60)} h`
            : `p\u0159ed ${Math.round(m / 1440)} d`;
    },
    host = (u) => {
      try {
        return new URL(u).hostname.replace(/^www\./, "");
      } catch {
        return u;
      }
    };
  return React.createElement(
    "section",
    { className: "card p-4 flex flex-col gap-4" },
    React.createElement(
      "div",
      { className: "flex flex-wrap items-center justify-between gap-2" },
      React.createElement(
        "h3",
        { className: "font-display font-semibold flex items-center gap-2" },
        React.createElement(
          "span",
          { className: "text-muted" },
          React.createElement(Icon, { name: "Dog", size: 16 }),
        ),
        "Hl\xEDdac\xED psi",
      ),
      React.createElement("span", { className: "label" }, "kontrola ka\u017Ed\xE9 3 h"),
    ),
    React.createElement(
      "form",
      { onSubmit: add, className: "grid gap-2 sm:grid-cols-[1fr_180px_130px_auto] items-end" },
      React.createElement(
        "label",
        { className: "flex flex-col gap-1 min-w-0" },
        React.createElement("span", { className: "label" }, "Odkaz na produkt"),
        React.createElement("input", {
          id: "w-url",
          type: "url",
          inputMode: "url",
          className: "field",
          placeholder: "https://store.dji.com/\u2026",
          value: f.url,
          onChange: (e) => setF({ ...f, url: e.target.value }),
        }),
      ),
      React.createElement(
        "label",
        { className: "flex flex-col gap-1 min-w-0" },
        React.createElement("span", { className: "label" }, "N\xE1zev (nepovinn\xE9)"),
        React.createElement("input", {
          id: "w-name",
          className: "field",
          placeholder: "DJI Avata 2",
          value: f.name,
          onChange: (e) => setF({ ...f, name: e.target.value }),
        }),
      ),
      React.createElement(
        "label",
        { className: "flex flex-col gap-1" },
        React.createElement("span", { className: "label" }, "Hl\xEDdat pod (K\u010D)"),
        React.createElement("input", {
          id: "w-target",
          type: "number",
          min: "0",
          inputMode: "numeric",
          className: "field tnum",
          placeholder: "20000",
          value: f.target,
          onChange: (e) => setF({ ...f, target: e.target.value }),
        }),
      ),
      React.createElement(
        "button",
        { className: "btn btn-primary justify-center", type: "submit" },
        React.createElement(Icon, { name: "Plus", size: 15 }),
        "Hl\xEDdat",
      ),
    ),
    msg && React.createElement("p", { className: "text-sm", style: { color: "var(--danger)" } }, msg),
    !user &&
      React.createElement(
        "p",
        { className: "text-sm text-muted" },
        "Ceny kontroluje server, tak\u017Ee hl\xEDdac\xED psi b\u011B\u017E\xED jen po p\u0159ihl\xE1\u0161en\xED.",
      ),
    watchers.length === 0
      ? React.createElement(
          "p",
          { className: "text-sm text-muted" },
          "Zat\xEDm nic nehl\xEDd\xE1\u0161. Vlo\u017E odkaz na produkt a cenu, pod kterou ti m\xE1 p\u0159ij\xEDt notifikace.",
        )
      : React.createElement(
          "div",
          { className: "flex flex-col gap-2" },
          watchers.map((w) => {
            const st = state[w.id] || {},
              below = st.price && w.target && st.price <= w.target;
            return React.createElement(
              "div",
              {
                key: w.id,
                className: "rounded-lg p-3 flex flex-col gap-2",
                style: {
                  background: "var(--panel2)",
                  border: "1px solid " + (below ? "var(--ok)" : "var(--line)"),
                  opacity: w.active === !1 ? 0.55 : 1,
                },
              },
              React.createElement(
                "div",
                { className: "flex flex-wrap items-start gap-x-3 gap-y-1" },
                React.createElement(
                  "div",
                  { className: "flex-1 min-w-[160px]" },
                  React.createElement(
                    "div",
                    { className: "font-medium break-words" },
                    w.name || st.title || host(w.url),
                  ),
                  React.createElement(
                    "a",
                    {
                      className: "text-xs text-teal break-all",
                      href: w.url,
                      target: "_blank",
                      rel: "noopener noreferrer",
                    },
                    host(w.url),
                    " \u2197",
                  ),
                ),
                React.createElement(
                  "div",
                  { className: "text-right" },
                  React.createElement(
                    "div",
                    { className: "font-display font-bold text-xl tnum " + (below ? "text-ok" : "") },
                    st.price ? kc(st.price) : "\u2014",
                  ),
                  React.createElement(
                    "div",
                    { className: "label tnum" },
                    "hranice ",
                    w.target ? kc(w.target) : "\u2014",
                  ),
                ),
              ),
              React.createElement(
                "div",
                { className: "flex flex-wrap items-center gap-x-3 gap-y-2" },
                below
                  ? React.createElement(
                      "span",
                      { className: "chip chip-ok" },
                      React.createElement(Icon, { name: "TrendingDown", size: 12 }),
                      "Pod hranic\xED",
                    )
                  : st.price
                    ? React.createElement(
                        "span",
                        { className: "chip" },
                        "nad hranic\xED o ",
                        kc(st.price - w.target),
                      )
                    : null,
                st.lowest &&
                  React.createElement("span", { className: "label tnum" }, "nejn\xED\u017E ", kc(st.lowest)),
                React.createElement(Spark, { hist: st.history }),
                React.createElement("span", { className: "label flex-1" }, ago(st.checked_at)),
                React.createElement(
                  "button",
                  {
                    className: "btn",
                    style: { padding: "5px 10px" },
                    disabled: busy[w.id] || !user,
                    onClick: () => check(w),
                  },
                  React.createElement(Icon, { name: busy[w.id] ? "Loader2" : "RefreshCw", size: 13 }),
                  busy[w.id] ? "Kontroluji\u2026" : "Zkontrolovat te\u010F",
                ),
                React.createElement(Toggle, {
                  id: "w-on-" + w.id,
                  on: w.active !== !1,
                  onChange: (v) => upd(w.id, { active: v }),
                  label: "Hl\xEDdat",
                }),
                React.createElement(
                  "button",
                  {
                    className: "icon-btn danger",
                    onClick: () => {
                      setWatchers((p) => p.filter((x) => x.id !== w.id));
                      toast("Smaz\xE1no: " + (w.name || "hl\xEDdac\xED pes"), () => setWatchers((p) => [...p, w]));
                    },
                    "aria-label": "Smazat hl\xEDdac\xEDho psa",
                  },
                  React.createElement(Icon, { name: "Trash2", size: 14 }),
                ),
              ),
              st.error &&
                React.createElement(
                  "p",
                  { className: "text-sm", style: { color: "var(--danger)" } },
                  st.error,
                ),
            );
          }),
        ),
  );
}
// ---------- časové pásmo pro připomínky ----------
const TZ_COMMON = [
  "Europe/Prague",
  "Europe/London",
  "Atlantic/Canary",
  "America/New_York",
  "America/Los_Angeles",
  "Asia/Dubai",
  "Asia/Bangkok",
  "Asia/Tokyo",
  "Australia/Perth",
  "Australia/Brisbane",
  "Australia/Sydney",
  "Australia/Melbourne",
  "Pacific/Auckland",
];
function useClock(stepMs = 3e4) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), stepMs);
    return () => clearInterval(t);
  }, [stepMs]);
  return now;
}
function TimezoneCard({ ns, setNs }) {
  const S = { ...DEFAULT_NS, ...ns },
    auto = S.tzMode !== "manual",
    dev = deviceTZ(),
    tz = auto ? dev : S.tz || HOME_TZ,
    now = useClock(),
    hm = (z) => {
      const p = tzParts(z, now);
      return `${+p.hour}:${p.minute}`;
    },
    all = useMemo(() => {
      let list = [];
      try {
        list = Intl.supportedValuesOf("timeZone");
      } catch {}
      return [...new Set([...TZ_COMMON, dev, S.tz || HOME_TZ, ...list])];
    }, [dev]),
    setMode = (on) => setNs({ ...S, tzMode: on ? "auto" : "manual", tz: on ? dev : S.tz || dev });
  return (
    <section className="card p-5 flex flex-col gap-4" aria-labelledby="tz-title">
      <div className="flex items-center justify-between gap-4">
        <h3 id="tz-title" className="font-display font-semibold">
          Časové pásmo připomínek
        </h3>
        <label className="flex items-center gap-3 text-sm text-muted">
          <span>Podle zařízení</span>
          <Toggle id="tz-auto" on={auto} onChange={setMode} label="Časové pásmo podle zařízení" />
        </label>
      </div>
      <div className="grid gap-x-12 gap-y-4 md:grid-cols-[auto_1fr] md:items-end">
        <div className="flex flex-wrap items-baseline gap-x-8 gap-y-3">
          <div>
            <div className="text-[28px] font-semibold tnum leading-none">{hm(tz)}</div>
            <div className="text-sm text-muted mt-1.5">
              {tzCity(tz)} · {fmtOffset(tzOffsetMin(tz, now))}
            </div>
          </div>
          {tz !== HOME_TZ && (
            <div>
              <div className="text-[28px] font-semibold tnum leading-none text-muted">{hm(HOME_TZ)}</div>
              <div className="text-sm text-muted mt-1.5">Praha · {fmtOffset(tzOffsetMin(HOME_TZ, now))}</div>
            </div>
          )}
        </div>
        {auto ? (
          <p className="text-sm text-muted max-w-prose">
            Připomínka nastavená na 8:00 přijde v 8:00 místního času. Když otevřeš aplikaci v jiné zemi, pásmo se
            přepne samo.
          </p>
        ) : (
          <label className="flex flex-col gap-1.5 max-w-sm">
            <span className="label">Pevné pásmo</span>
            <select
              className="field"
              value={S.tz || HOME_TZ}
              onChange={(e) => setNs({ ...S, tzMode: "manual", tz: e.target.value })}
            >
              {all.map((z) => (
                <option key={z} value={z}>
                  {tzCity(z)} ({z})
                </option>
              ))}
            </select>
            <span className="text-xs text-muted">Připomínky chodí podle tohohle času, ať jsi kdekoli.</span>
          </label>
        )}
      </div>
    </section>
  );
}

// Google Kalendář (tajná iCal adresa) – načítá se přes edge funkci `ical`.
// Dřív to dělala záložka Týden; teď to slouží pro narozeniny z kalendáře a nastavení adresy.
function readIcalCache(url) {
  try {
    const c = JSON.parse(localStorage.getItem(KEY + "icalCache") || "null");
    return c && c.url === url ? c : null;
  } catch {
    return null;
  }
}
function useIcal(icsUrl) {
  const [g, setG] = useState(() => {
    const c = readIcalCache(icsUrl);
    return c ? { status: "ok", items: c.items, at: c.at } : { status: "idle", items: [], at: null };
  });
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!/^https:\/\//.test(icsUrl || "") || !CFG.supabaseUrl) {
      setG({ status: "idle", items: [], at: null });
      return;
    }
    let stop = false;
    const c = readIcalCache(icsUrl);
    c && setG({ status: "ok", items: c.items, at: c.at });
    const load = async () => {
      setG((p) => ({ ...p, status: p.items.length ? p.status : "loading" }));
      try {
        const tok = await Sync.token();
        if (!tok) {
          stop || setG((p) => ({ ...p, status: "signin" }));
          return;
        }
        const r = await fetch(CFG.supabaseUrl + "/functions/v1/ical?url=" + encodeURIComponent(icsUrl), {
          headers: { Authorization: "Bearer " + tok, apikey: CFG.supabaseKey },
        });
        if (!r.ok) throw new Error("HTTP " + r.status);
        const items = parseICS(await r.text()).map((x) => ({ ...x, key: "g" + x.key, src: "google" }));
        if (stop) return;
        const at = Date.now();
        setG({ status: "ok", items, at });
        try {
          localStorage.setItem(KEY + "icalCache", JSON.stringify({ url: icsUrl, at, items }));
        } catch {}
      } catch {
        stop || setG((p) => ({ ...p, status: "error" }));
      }
    };
    const t = setTimeout(load, 400);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [icsUrl, nonce]);
  return { ...g, reload: () => setNonce((n) => n + 1) };
}
function CalendarCard({ icsUrl, setIcsUrl, g }) {
  const [draft, setDraft] = useState(icsUrl || "");
  useEffect(() => setDraft(icsUrl || ""), [icsUrl]);
  const dirty = draft.trim() !== (icsUrl || ""),
    stat =
      g.status === "loading"
        ? "Načítám…"
        : g.status === "error"
          ? "Kalendář se nepodařilo načíst."
          : g.status === "signin"
            ? "Přihlas se, aby šel kalendář načíst."
            : g.status === "ok"
              ? `Načteno ${g.items.length} událostí${g.at ? " · " + new Date(g.at).toLocaleTimeString("cs-CZ", { hour: "numeric", minute: "2-digit" }) : ""}`
              : "Kalendář není připojený.";
  return (
    <section className="card p-4 flex flex-col gap-3">
      <h3 className="font-display font-semibold flex items-center gap-2">
        <span className="text-muted">
          <Icon name="CalendarDays" size={16} />
        </span>
        Google Kalendář
      </h3>
      <p className="text-sm text-muted">
        Z kalendáře se berou narozeniny a upozornění na události (nastavení výš v Připomínkách).
      </p>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setIcsUrl(draft.trim());
          dirty || g.reload();
        }}
      >
        <input
          id="ics-url"
          className="field"
          placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        <button className={"btn " + (dirty ? "btn-primary" : "")} type="submit">
          {dirty ? "Uložit" : "Obnovit"}
        </button>
      </form>
      <div className="text-xs text-muted" style={g.status === "error" ? { color: "var(--danger)" } : null}>{stat}</div>
      <p className="text-xs text-muted">
        Adresu najdeš v Google Kalendáři na webu: Nastavení → tvůj kalendář → Integrovat kalendář → Tajná adresa
        ve formátu iCal. Nikomu ji neukazuj.
      </p>
    </section>
  );
}
function NotifTab(p) {
  const g = useIcal(p.icsUrl);
  return React.createElement(
    "div",
    { className: "flex flex-col gap-6" },
    React.createElement(SectionHead, { icon: "Bell", title: "P\u0159ipom\xEDnky a hl\xEDd\xE1n\xED" }),
    React.createElement(DeviceNotif, null),
    React.createElement(
      "div",
      { className: "grid gap-6 lg:grid-cols-2 items-start" },
      React.createElement(ReminderSection, {
        reminders: p.reminders,
        setReminders: p.setReminders,
        ns: p.ns,
        setNs: p.setNs,
      }),
      React.createElement(PeopleSection, {
        people: p.people,
        setPeople: p.setPeople,
        cal: g.items,
        ns: p.ns,
        setNs: p.setNs,
      }),
    ),
    React.createElement(WatchSection, { watchers: p.watchers, setWatchers: p.setWatchers }),
    React.createElement(TimezoneCard, { ns: p.ns, setNs: p.setNs }),
    React.createElement(CalendarCard, { icsUrl: p.icsUrl, setIcsUrl: p.setIcsUrl, g }),
  );
}
const TABS = [
  { id: "plan", label: "\u010Casov\xE1 osa & testy", icon: "CalendarDays" },
  { id: "todo", label: "Co te\u010F d\u011Blat", icon: "ListTodo" },
  { id: "shop", label: "N\xE1kupy & budget", icon: "ShoppingCart" },
  { id: "bucket", label: "Bucket List", icon: "Target" },
  { id: "notif", label: "P\u0159ipom\xEDnky", icon: "Bell" },
  { id: "resell", label: "Resell", icon: "Shirt" },
];
function App() {
  useDayRollover();
  const [tabRaw, setTab] = usePersist("tab", "plan"),
    { user: rsUser } = useSyncStatus(),
    rsRole = window.RPResell.useRole(Sync.client, rsUser),
    limited = rsRole === "member",
    canResell = rsRole === "owner" || limited,
    rsLoading = rsRole === "loading",
    tab = rsLoading
      ? ""
      : limited
        ? "resell"
        : (tabRaw === "resell" && !canResell) || !TABS.some((t) => t.id === tabRaw)
          ? "plan"
          : tabRaw,
    [events, setEvents] = usePersist("events3", initEvents),
    [tests, setTests] = usePersist("tests", []),
    [tasks, setTasks] = usePersist("tasks", SEED_TASKS),
    [shop, setShop] = usePersist("shop", SEED_SHOP),
    [subs, setSubs] = usePersist("subs", []),
    [reminders, setReminders] = usePersist("reminders", []),
    [people, setPeople] = usePersist("people", []),
    [watchers, setWatchers] = usePersist("watchers", []),
    [ns, setNs] = usePersist("notifSettings", DEFAULT_NS),
    [icsUrl, setIcsUrl] = usePersist("icsUrl", "");
  // Automatické časové pásmo: zapiš pásmo tohohle zařízení, ať server posílá připomínky ve správný čas
  useEffect(() => {
    if (!rsUser || limited) return;
    const sync = () => {
      const dev = deviceTZ();
      setNs((cur) => {
        const S = { ...DEFAULT_NS, ...cur };
        return S.tzMode === "manual" || S.tz === dev ? cur : { ...S, tzMode: "auto", tz: dev };
      });
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, [rsUser && rsUser.id, limited]);
  useEffect(() => {
    const go = () => {
      const id = location.hash.slice(1);
      TABS.some((t) => t.id === id) && setTab(id);
    };
    (go(), window.addEventListener("hashchange", go));
    const onMsg = (e) => {
      if (e.data && e.data.type === "open" && e.data.url) {
        const id = String(e.data.url).split("#")[1];
        TABS.some((t) => t.id === id) && setTab(id);
      }
    };
    return (
      navigator.serviceWorker && navigator.serviceWorker.addEventListener("message", onMsg),
      () => {
        (window.removeEventListener("hashchange", go),
          navigator.serviceWorker && navigator.serviceWorker.removeEventListener("message", onMsg));
      }
    );
  }, []);
  const [goals, setGoals] = usePersist("goals2", initGoals),
    [panel, setPanel] = useState(!1),
    next = useMemo(
      () =>
        events.filter((e) => e.date && diffDays(e.date) >= 0).sort((a, b) => a.date.localeCompare(b.date))[0],
      [events],
    ),
    nextTest = useMemo(
      () =>
        tests.filter((t) => !t.done && diffDays(t.date) >= 0).sort((a, b) => a.date.localeCompare(b.date))[0],
      [tests],
    ),
    now = new Date(),
    counts = {
      plan: tests.filter((t) => !t.done).length,
      todo: tasks.filter((t) => !t.done).length,
    };
  return React.createElement(
    "div",
    { className: "min-h-screen" },
    React.createElement(
      "header",
      {
        className: "sticky z-20 border-b border-line",
        style: { top: "env(safe-area-inset-top, 0px)", background: "var(--bg)" },
      },
      React.createElement(
        "div",
        { className: "gutter" },
        React.createElement(
          "div",
          { className: "max-w-6xl mx-auto pt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2" },
          React.createElement(
            "div",
            { className: "min-w-0" },
            React.createElement(
              "div",
              { className: "label" },
              now.toLocaleDateString("cs-CZ", {
                weekday: "long",
                day: "numeric",
                month: "long",
                year: "numeric",
              }),
              " \xB7 t\xFDden ",
              isoWeek(now),
              deviceTZ() !== HOME_TZ ? " \xB7 m\xEDstn\xED \u010Das " + tzCity(deviceTZ()) : "",
            ),
            React.createElement(
              "h1",
              { className: "text-[22px] sm:text-2xl font-semibold tracking-tight" },
              limited ? "Resell" : "\u0158\xEDdic\xED panel R.P.",
            ),
          ),
          React.createElement(
            "div",
            { className: "flex flex-wrap gap-2" },
            React.createElement(SyncChip, { onClick: () => setPanel(!0) }),
            !limited &&
              next &&
              React.createElement(
                "div",
                { className: "card px-3 py-2 flex items-center gap-2 text-sm" },
                React.createElement(Icon, { name: "Timer", size: 15, className: "text-muted" }),
                React.createElement("span", { className: "text-muted" }, "Nejbl\xED\u017E:"),
                React.createElement("span", { className: "font-medium" }, next.title),
                React.createElement(
                  "span",
                  { className: "chip chip-solid tnum" },
                  diffDays(next.date) === 0
                    ? "Dnes"
                    : diffDays(next.date) === 1
                      ? "Z\xEDtra"
                      : diffDays(next.date) + " " + dny(diffDays(next.date)),
                ),
              ),
            !limited &&
              nextTest &&
              React.createElement(
                "div",
                { className: "card px-3 py-2 hidden md:flex items-center gap-2 text-sm" },
                React.createElement(Icon, { name: "GraduationCap", size: 15, className: "text-muted" }),
                React.createElement("span", { className: "font-medium" }, nextTest.subject),
                React.createElement("span", { className: "text-muted" }, fmtShort(nextTest.date)),
              ),
          ),
        ),
        React.createElement(
          "nav",
          { className: "max-w-6xl mx-auto scroll-x", role: "tablist" },
          React.createElement(
            "div",
            { className: "flex w-max" },
            TABS.filter(
              (t) =>
                !rsLoading &&
                (limited ? t.id === "resell" : (t.id !== "resell" || canResell)),
            ).map((t) =>
              React.createElement(
                "button",
                {
                  key: t.id,
                  role: "tab",
                  "aria-selected": tab === t.id,
                  className: "tab",
                  onClick: () => setTab(t.id),
                },
                React.createElement(Icon, { name: t.icon, size: 16 }),
                t.label,
                counts[t.id] > 0 &&
                  React.createElement(
                    "span",
                    { className: "chip", style: { padding: "0 7px" } },
                    counts[t.id],
                  ),
              ),
            ),
          ),
        ),
      ),
    ),
    React.createElement(
      "main",
      { className: "gutter", style: { paddingBlock: "28px 64px" } },
      React.createElement(
        "div",
        { className: "max-w-6xl mx-auto" },
        tab === "plan" && React.createElement(PlanTab, { events, setEvents, tests, setTests }),
        tab === "todo" && React.createElement(TodoTab, { tasks, setTasks }),
        tab === "shop" && React.createElement(ShopTab, { shop, setShop, subs, setSubs }),
        tab === "bucket" && React.createElement(BucketTab, { goals, setGoals }),
        tab === "resell" &&
          React.createElement(window.RPResell.ResellTab, {
            client: Sync.client,
            user: rsUser,
            role: rsRole,
            onLogin: () => setPanel(!0),
          }),
        rsLoading &&
          React.createElement("p", { className: "text-muted" }, "Ov\u011B\u0159uji p\u0159\xEDstup\u2026"),
        tab === "notif" &&
          React.createElement(NotifTab, {
            reminders,
            setReminders,
            people,
            setPeople,
            watchers,
            setWatchers,
            ns,
            setNs,
            icsUrl,
            setIcsUrl,
          }),
      ),
    ),
    React.createElement(ToastHost, null),
    panel &&
      React.createElement(
        Modal,
        { title: "\xDA\u010Det a synchronizace", onClose: () => setPanel(!1) },
        React.createElement(AccountPanel, null),
        React.createElement(
          "div",
          { className: "border-t border-line pt-4" },
          !limited && React.createElement(DataBackup, { allowImport: !0 }),
        ),
      ),
  );
}
ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(App, null));
