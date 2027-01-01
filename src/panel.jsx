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
    "earn",
    "notes",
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
function SyncChip({ onClick, compact }) {
  const { status, user } = useSyncStatus(),
    map = {
      off: ["var(--faint)", "Jen v tomto zařízení", "Offline"],
      signedout: ["var(--warn)", "Přihlásit se", "Přihlásit"],
      syncing: ["var(--faint)", "Synchronizuji…", "Ukládám…"],
      ok: ["var(--accent)", "Synchronizováno", "Účet"],
      error: ["var(--danger)", "Nesynchronizováno", "Chyba"],
    },
    [col, txt, short] = map[status] || map.off;
  return compact ? (
    <button type="button" className="btn btn-sm" onClick={onClick} aria-label={"Účet a nastavení: " + txt}>
      <span className="dot" style={{ background: col }} />
      {short}
    </button>
  ) : (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-2.5 w-full text-left rounded-xl px-2.5 py-2 hover:bg-panel2 transition-colors"
      aria-label={"Účet a nastavení: " + txt}
    >
      <span className="dot" style={{ background: col }} />
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium">{txt}</span>
        {user && <span className="block text-[12px] text-muted truncate">{user.email}</span>}
      </span>
      <Icon name="Settings" size={15} className="text-muted" />
    </button>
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
            null,
            React.createElement("div", { className: "label" }, "P\u0159ihl\xE1\u0161en jako"),
            React.createElement("div", { className: "font-semibold break-all" }, user.email),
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
    ? { cls: w >= 40 ? "chip-mid" : "", short: "V\xE1ha " + w, label: String(w) }
    : WEIGHTS.find((x) => x.id === w) || WEIGHTS[1];
}
const testTitle = (t) => (t.topic ? `${t.subject} \u2013 ${t.topic}` : t.subject),
  clampW = (v) => Math.min(80, Math.max(5, Math.round(Number(v) || 5))),
  WEIGHTS = [
    { id: "hi", label: "Velk\xFD test / vysok\xE1 v\xE1ha", cls: "chip-hi", short: "V\xE1ha \u2191" },
    { id: "mid", label: "B\u011B\u017En\xFD test", cls: "chip-mid", short: "V\xE1ha =" },
    { id: "lo", label: "Mal\xFD test / zkou\u0161en\xED", cls: "chip-lo", short: "V\xE1ha \u2193" },
  ];
function SectionHead({ title, children, as = "h2" }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-3">
      {React.createElement(as, { className: "text-[17px] font-semibold leading-snug" }, title)}
      {children}
    </div>
  );
}
// Nadpis stránky (jedno h1 na záložku): serif, pod ním šedý řádek s tím podstatným a vpravo hlavní akce.
function PageTitle({ title, sub, children, greet }) {
  return (
    <div className="ptitle">
      <div className="min-w-0">
        <h1 className={greet ? "greet" : void 0}>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}
// Když je na dotykovém zařízení otevřená klávesnice, schová se spodní lišta (jinak na iPhonu skáče nad klávesnici).
function useTypingClass() {
  useEffect(() => {
    const isField = (el) => el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !/^(checkbox|radio|range|button|submit|file)$/.test(el.type || ""));
    const on = (e) => isField(e.target) && document.documentElement.classList.add("typing"),
      off = () =>
        setTimeout(() => {
          isField(document.activeElement) || document.documentElement.classList.remove("typing");
        }, 60);
    document.addEventListener("focusin", on);
    document.addEventListener("focusout", off);
    return () => {
      document.removeEventListener("focusin", on);
      document.removeEventListener("focusout", off);
    };
  }, []);
}
function useWide(q = "(min-width: 768px)") {
  const get = () => (window.matchMedia ? matchMedia(q).matches : true);
  const [w, setW] = useState(get);
  useEffect(() => {
    if (!window.matchMedia) return;
    const m = matchMedia(q),
      f = () => setW(m.matches);
    m.addEventListener ? m.addEventListener("change", f) : m.addListener(f);
    return () => (m.removeEventListener ? m.removeEventListener("change", f) : m.removeListener(f));
  }, [q]);
  return w;
}
// Formulář na přidání: na Macu a iPadu je vidět rovnou, na iPhonu se schová za jedno tlačítko, ať nezabírá celou obrazovku.
// Plus ve spodní liště: App pošle událost „rp:plus“ se jménem záložky a ta otevře svůj formulář v okně.
function usePlus(name, fn) {
  const r = useRef(fn);
  r.current = fn;
  useEffect(() => {
    if (!name) return;
    const h = (e) => e.detail === name && r.current();
    window.addEventListener("rp:plus", h);
    return () => window.removeEventListener("rp:plus", h);
  }, [name]);
}
function PlusBox({ plus, label, children }) {
  const [pop, setPop] = useState(!1);
  usePlus(plus, () => setPop(!0));
  return pop ? (
    <Modal title={label} onClose={() => setPop(!1)}>
      <div className="plus-form" onSubmit={() => setTimeout(() => setPop(!1), 0)}>
        {children}
      </div>
    </Modal>
  ) : null;
}
function Composer({ label, children, plus }) {
  return (
    <>
      <ComposerIn label={label}>{children}</ComposerIn>
      <PlusBox plus={plus} label={label}>
        {children}
      </PlusBox>
    </>
  );
}
function ComposerIn({ label, children }) {
  const wide = useWide(),
    [open, setOpen] = useState(!1);
  if (wide) return children;
  return open ? (
    <div className="flex flex-col gap-2">
      {children}
      <button type="button" className="btn btn-ghost self-center" onClick={() => setOpen(!1)}>
        Zavřít
      </button>
    </div>
  ) : (
    <button type="button" className="btn btn-primary w-full" style={{ height: 46 }} onClick={() => setOpen(!0)}>
      <Icon name="Plus" size={16} />
      {label}
    </button>
  );
}
function Seg({ value, onChange, options }) {
  return (
    <div className="seg" role="group">
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
function Empty({ children }) {
  return <div className="card border-dashed px-5 py-4 text-sm text-muted">{children}</div>;
}
function Check({ on, onClick, label }) {
  return (
    <button type="button" className={"check " + (on ? "on" : "")} onClick={onClick} aria-label={label} aria-pressed={on} title={label}>
      {on && <Icon name="Check" size={14} strokeWidth={3} />}
    </button>
  );
}
// Koš: vlastní SVG, ať je vidět vždycky (nezávisle na knihovně ikon).
function TrashSvg({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
    </svg>
  );
}
function DelBtn({ label, onClick }) {
  return (
    <button type="button" className="icon-btn danger" onClick={onClick} aria-label={label} title={label}>
      <TrashSvg size={16} />
    </button>
  );
}
// ---------- potvrzení smazání ----------
// del({ what: "úkol", name }, smaž, vrať) → zeptá se, smaže a nabídne „Vrátit“.
let confirmFn = null;
function askConfirm(o) {
  return new Promise((res) => (confirmFn ? confirmFn({ ...o, res }) : res(window.confirm(o.title))));
}
async function del({ what, name, body, ok = "Smazat", done = "Smazáno" }, doIt, undo) {
  const yes = await askConfirm({
    title: `Smazat ${what}?`,
    body: body || (name ? `„${name}“ zmizí ze všech tvých zařízení.` : "Zmizí ze všech tvých zařízení."),
    ok,
  });
  if (!yes) return !1;
  doIt();
  toast(name ? `${done}: ${name}` : done, undo);
  return !0;
}
function ConfirmHost() {
  const [c, setC] = useState(null),
    cancelRef = useRef(null);
  useEffect(() => ((confirmFn = setC), () => (confirmFn = null)), []);
  const close = (v) => {
    c && c.res(v);
    setC(null);
  };
  useEffect(() => {
    if (!c) return;
    const prev = document.activeElement;
    cancelRef.current && cancelRef.current.focus();
    const k = (e) => {
      e.key === "Escape" && e.stopPropagation();
      e.key === "Escape" && (e.preventDefault(), close(!1));
    };
    window.addEventListener("keydown", k, !0);
    return () => {
      window.removeEventListener("keydown", k, !0);
      prev && prev.focus && prev.focus();
    };
  }, [c]);
  if (!c) return null;
  return (
    <div className="scrim" style={{ zIndex: 70 }} onClick={() => close(!1)}>
      <div
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="cf-t"
        aria-describedby="cf-b"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="cf-t">{c.title}</h2>
        <p id="cf-b">{c.body}</p>
        <div className="acts">
          <button ref={cancelRef} type="button" className="btn" onClick={() => close(!1)}>
            Zrušit
          </button>
          <button type="button" className="btn btn-danger" onClick={() => close(!0)}>
            {c.ok || "Smazat"}
          </button>
        </div>
      </div>
    </div>
  );
}
function GCalButton({ title, date, end, details, from, to, icon }) {
  if (icon)
    return date ? (
      <a className="icon-btn" href={gcalUrl({ title, date, end, details, from, to })} target="_blank" rel="noopener noreferrer" aria-label={"Přidat do Google Kalendáře: " + title} title="Přidat do Google Kalendáře">
        <Icon name="CalendarPlus" size={16} />
      </a>
    ) : null;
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
  useEffect(() => ((toastFn = setT), () => (toastFn = null)), []);
  useEffect(() => {
    if (!t) return;
    const h = setTimeout(() => setT(null), t.undo ? 7e3 : 4e3);
    return () => clearTimeout(h);
  }, [t]);
  return t ? (
    <div
      className="fixed z-50 left-0 right-0 flex justify-center gutter pointer-events-none toast-wrap"
      role="status"
    >
      <div className="toast px-4 py-3 flex items-center gap-4 text-sm pointer-events-auto max-w-md">
        <span className="min-w-0 break-words">{t.msg}</span>
        {t.undo && (
          <button
            type="button"
            className="undo flex-none"
            onClick={() => {
              t.undo();
              setT(null);
            }}
          >
            Vrátit
          </button>
        )}
      </div>
    </div>
  ) : null;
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
function greet(d = new Date()) {
  const h = d.getHours();
  return h < 4 ? "Dobrou noc" : h < 10 ? "Dobré ráno" : h < 18 ? "Dobrý den" : h < 22 ? "Dobrý večer" : "Dobrou noc";
}
const plural = (n, one, few, many) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many);
// Jedna věta s tím nejdůležitějším z dneška: testy na zítra, úkoly po termínu, nebo nejbližší událost.
function todayFinding({ events, tests, tasks }) {
  const tTom = tests.filter((t) => !t.done && t.date && diffDays(t.date) === 1),
    tToday = tests.filter((t) => !t.done && t.date && diffDays(t.date) === 0),
    late = tasks.filter((t) => !t.done && t.due && diffDays(t.due) < 0).length,
    dueToday = tasks.filter((t) => !t.done && t.due && diffDays(t.due) === 0).length,
    next = events
      .filter((e) => e.date && diffDays(e.date) >= 0)
      .sort((a, b) => a.date.localeCompare(b.date))[0],
    parts = [];
  tToday.length && parts.push(`Dnes píšeš: ${tToday.map((t) => t.subject).join(", ")}.`);
  tTom.length && parts.push(`Zítra ${tTom.length === 1 ? "tě čeká test" : "tě čekají testy"}: ${tTom.map((t) => t.subject).join(", ")}.`);
  late && parts.push(`${late} ${plural(late, "úkol je", "úkoly jsou", "úkolů je")} po termínu.`);
  !late && dueToday && parts.push(`Dnes ${plural(dueToday, "máš 1 úkol", "máš " + dueToday + " úkoly", "máš " + dueToday + " úkolů")} s termínem.`);
  if (next && parts.length < 2) {
    const d = diffDays(next.date);
    parts.push(d === 0 ? `Dnes: ${next.title}.` : d === 1 ? `Zítra: ${next.title}.` : `${next.title} za ${d} ${dny(d)}.`);
  }
  return parts.join(" ") || "Nic nehoří. Přidej si událost nebo test a uvidíš ho tady.";
}
// Dva týdny (tento a příští, od pondělí): události, testy a úkoly s termínem podle dne.
// Na iPhonu jako seznam dní, ve kterých něco je.
function DaysStrip({ events, tests, tasks }) {
  const wide = useWide(),
    mon = mondayOf(TODAY),
    days = Array.from({ length: 14 }, (_, i) => addDays(mon, i)),
    by = Object.fromEntries(days.map((d) => [d, []]));
  events.forEach((e) => {
    if (!e.date) return;
    const last = e.end && e.end >= e.date ? e.end : e.date;
    const first = e.date > TODAY ? e.date : TODAY,
      t = e.end && e.end > e.date ? `${e.title} (${fmtShort(e.date)}–${fmtShort(e.end)})` : e.title;
    days.forEach((d) => d >= e.date && d <= last && (wide || d === first) && by[d].push({ k: "e" + e.id, cls: "ev", t: wide ? e.title : t }));
  });
  tests.forEach((t) => !t.done && by[t.date] && by[t.date].push({ k: "t" + t.id, cls: "ts", t: "Test: " + testTitle(t) }));
  tasks.forEach((t) => !t.done && t.due && by[t.due] && by[t.due].push({ k: "k" + t.id, cls: "tk", t: t.text }));
  const dayName = (d) => {
      const n = diffDays(d);
      return n === 0 ? "dnes" : n === 1 ? "zítra" : parse(d).toLocaleDateString("cs-CZ", { weekday: "short" });
    },
    legend = (
      <span className="label flex items-center gap-3">
        <span className="flex items-center gap-1.5"><span className="dot" style={{ background: "var(--accent)" }} />událost</span>
        <span className="flex items-center gap-1.5"><span className="dot" style={{ background: "var(--bg)", boxShadow: "inset 0 0 0 1.5px var(--accent)" }} />test</span>
        <span className="flex items-center gap-1.5"><span className="dot" style={{ background: "var(--control)" }} />úkol</span>
      </span>
    );
  if (!wide) {
    const agenda = days.filter((d) => d >= TODAY && by[d].length);
    return (
      <section>
        <SectionHead title="Příštích 14 dní">{legend}</SectionHead>
        {agenda.length === 0 ? (
          <Empty>Dva týdny bez testů, událostí i termínů.</Empty>
        ) : (
          <div className="tl">
            {agenda.map((d) => (
              <div key={d} className={"td" + (diffDays(d) === 0 ? " now" : "")}>
                <div className="bb">
                  <span>{diffDays(d) === 0 ? "dnes" : parse(d).toLocaleDateString("cs-CZ", { weekday: "short" })}</span>
                  <b className="tnum">{parse(d).getDate()}.</b>
                </div>
                <div className="card days-ag">
                  {by[d].map((x) => (
                    <div key={x.k} className={"it " + x.cls}>
                      <span>{x.t}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    );
  }
  return (
    <section>
      <SectionHead title="Tento a příští týden">{legend}</SectionHead>
      <div className="card overflow-hidden">
        <div className="days">
          {days.map((d) => {
            const dt = parse(d),
              wd = dt.getDay(),
              n = diffDays(d),
              items = by[d],
              shown = items.slice(0, 3);
            return (
              <div key={d} className={(wd === 0 || wd === 6 ? "we " : "") + (n === 0 ? "today " : "") + (n < 0 ? "past" : "")}>
                <div className="dn">
                  <b>{dt.getDate()}.</b>
                  {dayName(d)}
                </div>
                {shown.map((x) => (
                  <div key={x.k} className={"it " + x.cls} title={x.t}>
                    <span>{x.t}</span>
                  </div>
                ))}
                {items.length > 3 && <div className="label">+{items.length - 3} další</div>}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
function EventRow({ ev, onChange, onDelete }) {
  const [edit, setEdit] = useState(!ev.date),
    c = countdown(ev),
    soon = ev.date && diffDays(ev.date) >= 0 && diffDays(ev.date) <= 7,
    hi = soon || c.live,
    word = isNaN(Number(c.big));
  return (
    <div className={"row flex flex-wrap items-center gap-x-4 gap-y-3 " + (hi ? "hot" : "")} style={c.past ? { opacity: 0.55 } : null}>
      <div className="w-[64px] sm:w-[76px] flex-none" style={hi ? { color: "var(--accent)" } : null}>
        <div className={word ? "cd-word" : "cd-big"}>{word ? c.big.toLowerCase() : c.big}</div>
        {c.unit && <div className="text-[13px] text-muted mt-1">{c.unit.startsWith(".") ? "den akce" : c.unit}</div>}
      </div>
      <div className="flex-1 min-w-[150px]">
        <div className="font-medium text-[15.5px] leading-snug break-words">{ev.title}</div>
        <div className="text-[13px] text-muted mt-0.5 tnum">
          {ev.date ? fmtDay(ev.date) : "Bez data"}
          {ev.end ? " – " + fmtShort(ev.end) : ""}
          {ev.from ? ` · ${ev.from}–${ev.to}` : ""}
          {c.live && c.note ? " · " + c.note : ""}
        </div>
      </div>
      <div className="flex items-center gap-1 -mr-2">
        {!c.past && ev.date && (
          <span className="hidden sm:inline-flex mr-1">
            <GCalButton title={ev.title} date={ev.date} end={ev.end} from={ev.from} to={ev.to} />
          </span>
        )}
        <button type="button" className="icon-btn" onClick={() => setEdit(!edit)} aria-label={"Upravit datum: " + ev.title} title="Upravit datum">
          <Icon name="Pencil" size={15} />
        </button>
        <DelBtn label={"Smazat událost " + ev.title} onClick={onDelete} />
      </div>
      {edit && (
        <div className="grid grid-cols-2 gap-2 w-full sm:pl-[92px]">
          <label className="flex flex-col gap-1">
            <span className="label">Od</span>
            <input id={"ev-d-" + ev.id} type="date" className="field" value={ev.date} onChange={(e) => onChange({ ...ev, date: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="label">Do (nepovinné)</span>
            <input id={"ev-e-" + ev.id} type="date" className="field" value={ev.end || ""} onChange={(e) => onChange({ ...ev, end: e.target.value })} />
          </label>
        </div>
      )}
    </div>
  );
}
function PlanTab({ events, setEvents, tests, setTests, tasks }) {
  const wide = useWide(),
    [newEv, setNewEv] = useState({ title: "", date: "" }),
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
      e.preventDefault();
      newEv.title.trim() &&
        (setEvents([...events, { id: uid(), title: newEv.title.trim(), date: newEv.date, icon: "CalendarDays" }]),
        setNewEv({ title: "", date: "" }));
    },
    addTest = (e) => {
      e.preventDefault();
      !(!f.subject || !f.date) &&
        (setTests([...tests, { id: uid(), subject: f.subject, topic: "", date: f.date, weight: clampW(f.weight), done: !1 }]),
        setF({ ...f, subject: "", date: "" }));
    },
    delEvent = (ev) =>
      del({ what: "událost", name: ev.title }, () => setEvents((p) => p.filter((x) => x.id !== ev.id)), () => setEvents((p) => [...p, ev])),
    delTest = (t) =>
      del({ what: "test", name: testTitle(t) }, () => setTests((p) => p.filter((x) => x.id !== t.id)), () => setTests((p) => [...p, t])),
    open = tests.filter((t) => !t.done).sort((a, b) => a.date.localeCompare(b.date)),
    groups = [],
    now = new Date();
  open.forEach((t) => {
    const g = groups[groups.length - 1];
    g && g.date === t.date ? g.items.push(t) : groups.push({ date: t.date, items: [t] });
  });
  return (
    <div className="flex flex-col gap-9">
      <PageTitle
        title="Časová osa"
        sub={
          <>
            <span className="text-fg">{todayFinding({ events, tests, tasks })}</span>
            <br />
            {now.toLocaleDateString("cs-CZ", { weekday: "long", day: "numeric", month: "long" })} · týden {isoWeek(now)}
            {deviceTZ() !== HOME_TZ ? " · místní čas " + tzCity(deviceTZ()) : ""}
          </>
        }
      />
      <DaysStrip events={events} tests={tests} tasks={tasks} />
      <section>
        <SectionHead title="Odpočty">
          <span className="label">{sortedEvents.length} {plural(sortedEvents.length, "událost", "události", "událostí")}</span>
        </SectionHead>
        <div className="card">
          {sortedEvents.length > 0 && (
            <div className="list">
              {sortedEvents.map((ev) => (
                <EventRow
                  key={ev.id}
                  ev={ev}
                  onChange={(n) => setEvents((p) => p.map((x) => (x.id === ev.id ? n : x)))}
                  onDelete={() => delEvent(ev)}
                />
              ))}
            </div>
          )}
          <form onSubmit={addEvent} className={"grid gap-2 grid-cols-[1fr_auto] sm:grid-cols-[1fr_190px_auto] items-end p-4 sm:px-5 " + (sortedEvents.length ? "border-t border-line" : "")}>
            <label className="flex flex-col gap-1 min-w-0 col-span-2 sm:col-span-1">
              <span className="label">Nová událost</span>
              <input
                id="ev-new-title"
                className="field"
                placeholder="třeba Předávka zakázky"
                value={newEv.title}
                onChange={(e) => setNewEv({ ...newEv, title: e.target.value })}
              />
            </label>
            <label className="flex flex-col gap-1 min-w-0">
              <span className="label">Datum</span>
              <input id="ev-new-date" type="date" className="field" value={newEv.date} onChange={(e) => setNewEv({ ...newEv, date: e.target.value })} />
            </label>
            <button className="btn btn-primary" style={{ height: 42 }} type="submit" disabled={!newEv.title.trim()}>
              <Icon name="Plus" size={15} />
              Přidat
            </button>
          </form>
        </div>
      </section>
      <section>
        <SectionHead title="Školní testy a zkoušení">
          <span className="label">
            {open.length} {plural(open.length, "test", "testy", "testů")} před tebou
          </span>
        </SectionHead>
        <div className="grid gap-4 lg:grid-cols-[300px_1fr] items-start">
          <Composer label="Přidat test">
            <form onSubmit={addTest} className="card p-5 flex flex-col gap-4">
              <label className="flex flex-col gap-1">
                <span className="label">Předmět</span>
                <select id="t-subject" className="field" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })}>
                  <option value="" disabled>
                    Vyber předmět…
                  </option>
                  {PREDMETY.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="label">Datum testu</span>
                <input id="t-date" type="date" className="field" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
              </label>
              <div className="flex flex-col gap-1">
                <label htmlFor="t-weight-range" className="label">
                  Váha známky
                </label>
                <div className="flex items-center gap-3">
                  <input
                    id="t-weight-range"
                    type="range"
                    min="5"
                    max="80"
                    step="5"
                    value={f.weight}
                    onChange={(e) => setF({ ...f, weight: Number(e.target.value) })}
                    className="flex-1 min-w-0"
                  />
                  <input
                    id="t-weight"
                    type="number"
                    min="5"
                    max="80"
                    aria-label="Váha známky"
                    className="field tnum text-center"
                    style={{ width: 68 }}
                    value={f.weight}
                    onChange={(e) => setF({ ...f, weight: e.target.value === "" ? "" : Number(e.target.value) })}
                    onBlur={() => setF((p) => ({ ...p, weight: clampW(p.weight) }))}
                  />
                </div>
              </div>
              <button className="btn btn-primary" type="submit" disabled={!f.subject || !f.date}>
                <Icon name="Plus" size={15} />
                Přidat test
              </button>
            </form>
          </Composer>
          <div className="min-w-0">
            {groups.length === 0 ? (
              <Empty>Žádný test na obzoru. Přidej ho a seřadí se sem podle data. Testy na dnešek a zítřek se zvýrazní.</Empty>
            ) : (
              <div className="card py-1">
                {groups.map((g, gi) => {
                  const d = diffDays(g.date),
                    badge = d === 0 ? "dnes" : d === 1 ? "zítra" : d < 0 ? "proběhlo?" : `za ${d} ${dny(d)}`;
                  return (
                    <div key={g.date} className={gi ? "border-t border-line" : ""}>
                      <div className="flex items-center gap-2 px-4 sm:px-5 pt-4 pb-1">
                        <span className="text-[13px] font-semibold first-up">{fmtDay(g.date)}</span>
                        <span className={"chip " + (d < 0 ? "chip-hi" : d <= 1 ? "chip-ok" : "")}>{badge}</span>
                      </div>
                      {g.items.map((t) => {
                        const w = weightInfo(t.weight);
                        return (
                          <div key={t.id} className="flex items-center gap-3 px-4 sm:px-5 py-2.5">
                            <Check
                              on={!1}
                              onClick={() => {
                                setTests((p) => p.filter((x) => x.id !== t.id));
                                toast("Test hotový: " + testTitle(t), () => setTests((p) => [...p, t]));
                              }}
                              label={"Označit jako napsaný: " + testTitle(t)}
                            />
                            <div className="flex-1 min-w-0">
                              <div className="font-medium break-words">{testTitle(t)}</div>
                              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                <span className={"chip " + w.cls}>{w.short}</span>
                                {wide && (
                                <GCalButton
                                  title={`Test: ${testTitle(t)}`}
                                  date={t.date}
                                  details={`Předmět: ${t.subject}${t.topic ? `\nTéma: ${t.topic}` : ""}\nVáha: ${w.label}`}
                                />
                                )}
                              </div>
                            </div>
                            <div className="flex items-center -mr-2">
                              {!wide && <GCalButton icon title={`Test: ${testTitle(t)}`} date={t.date} details={`Předmět: ${t.subject}${t.topic ? `\nTéma: ${t.topic}` : ""}\nVáha: ${w.label}`} />}
                              <DelBtn label={"Smazat test " + testTitle(t)} onClick={() => delTest(t)} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
function TodoTab({ tasks, setTasks }) {
  const wide = useWide(),
    [cat, setCat] = useState("all"),
    [f, setF] = useState({ text: "", cat: "skola", due: "", prio: "mid" }),
    add = (e) => {
      e.preventDefault();
      f.text.trim() && (setTasks([{ id: uid(), ...f, text: f.text.trim(), done: !1 }, ...tasks]), setF({ ...f, text: "", due: "" }));
    },
    list = tasks
      .filter((t) => cat === "all" || t.cat === cat)
      .filter((t) => !t.done)
      .sort((a, b) => PRIO[a.prio].rank - PRIO[b.prio].rank || (a.due || "9999").localeCompare(b.due || "9999")),
    // Nahoře velký: co hoří nejdřív podle termínu.
    main = [...list].sort(byUrgency)[0],
    counts = Object.fromEntries(TASK_CATS.map((c) => [c.id, tasks.filter((t) => t.cat === c.id && !t.done).length])),
    activeN = tasks.filter((t) => !t.done).length,
    late = tasks.filter((t) => !t.done && t.due && diffDays(t.due) < 0).length,
    soon = tasks.filter((t) => !t.done && t.due && diffDays(t.due) >= 0 && diffDays(t.due) <= 1).length,
    delTask = (t) =>
      del({ what: "úkol", name: t.text }, () => setTasks((p) => p.filter((x) => x.id !== t.id)), () => setTasks((p) => [t, ...p]));
  return (
    <div className="flex flex-col gap-6">
      <PageTitle
        title="Co teď dělat"
        sub={
          activeN === 0 ? (
            "Žádný otevřený úkol."
          ) : (
            <>
              {activeN} {plural(activeN, "otevřený úkol", "otevřené úkoly", "otevřených úkolů")}
              {late > 0 && (
                <>
                  {" · "}
                  <b style={{ color: "var(--danger)" }}>{late} po termínu</b>
                </>
              )}
              {soon > 0 && (
                <>
                  {" · "}
                  <b>{soon} na dnes a zítra</b>
                </>
              )}
            </>
          )
        }
      />
      {cat === "all" && list.length > 0 && <FocusCard task={main} setTasks={setTasks} left={list.length} />}
      <Composer label="Nový úkol" plus="todo">
        <form onSubmit={add} className="card p-4 sm:p-5 grid gap-3 md:grid-cols-[1fr_auto_auto_auto_auto] items-end">
          <label className="flex flex-col gap-1 min-w-0">
            <span className="label">Úkol</span>
            <input id="task-text" className="field" placeholder="Co je potřeba udělat?" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="label">Kategorie</span>
            <select id="task-cat" className="field" value={f.cat} onChange={(e) => setF({ ...f, cat: e.target.value })}>
              {TASK_CATS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="label">Termín</span>
            <input id="task-due" type="date" className="field" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="label">Priorita</span>
            <select id="task-prio" className="field" value={f.prio} onChange={(e) => setF({ ...f, prio: e.target.value })}>
              {Object.entries(PRIO).map(([k, p]) => (
                <option key={k} value={k}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <button className="btn btn-primary" style={{ height: 42 }} type="submit" disabled={!f.text.trim()}>
            <Icon name="Plus" size={15} />
            Přidat
          </button>
        </form>
      </Composer>
      <div className="scroll-x">
        <div className="flex gap-2 w-max">
          <button className={"chip " + (cat === "all" ? "chip-solid" : "")} style={{ padding: "5px 12px" }} aria-pressed={cat === "all"} onClick={() => setCat("all")}>
            Vše <span className="opacity-70 tnum">{activeN}</span>
          </button>
          {TASK_CATS.map((c) => (
            <button
              key={c.id}
              className={"chip " + (cat === c.id ? "chip-solid" : "")}
              style={{ padding: "5px 12px" }}
              aria-pressed={cat === c.id}
              onClick={() => setCat(c.id)}
            >
              {c.label} <span className="opacity-70 tnum">{counts[c.id]}</span>
            </button>
          ))}
        </div>
      </div>
      {cat === "all" && list.length === 1 ? null : list.length === 0 ? (
        <Empty>{cat === "all" ? "Tady je čisto. Přidej úkol nahoře." : "V téhle kategorii nic otevřeného není."}</Empty>
      ) : (
        <div className="card list">
          {list.filter((t) => cat !== "all" || t.id !== main.id).map((t) => {
            const c = TASK_CATS.find((x) => x.id === t.cat) || TASK_CATS[0],
              d = t.due ? diffDays(t.due) : null,
              dueCls = d !== null && d < 0 ? "chip-hi" : d !== null && d <= 1 ? "chip-mid" : "",
              dueTxt = d === null ? null : d === 0 ? "dnes" : d === 1 ? "zítra" : d < 0 ? `po termínu ${-d} ${dny(d)}` : fmtShort(t.due);
            return (
              <div key={t.id} className="row flex items-center gap-3">
                <Check
                  on={!1}
                  onClick={() => {
                    setTasks((p) => p.filter((x) => x.id !== t.id));
                    toast("Hotovo: " + t.text, () => setTasks((p) => [t, ...p]));
                  }}
                  label={"Označit jako hotové: " + t.text}
                />
                <div className="flex-1 min-w-0">
                  <div className="font-medium break-words">{t.text}</div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    {dueTxt && <span className={"chip tnum " + dueCls}>{dueTxt}</span>}
                    {t.prio === "high" && <span className="chip chip-hi">Vysoká priorita</span>}
                    {t.prio === "low" && <span className="chip">Nízká priorita</span>}
                    <span className="text-[12.5px] text-muted px-1">{c.label}</span>
                    {t.due && wide && <GCalButton title={t.text} date={t.due} details={`Kategorie: ${c.label}\nPriorita: ${PRIO[t.prio].label}`} />}
                  </div>
                </div>
                <div className="flex items-center -mr-2">
                  {t.due && !wide && <GCalButton icon title={t.text} date={t.due} details={`Kategorie: ${c.label}\nPriorita: ${PRIO[t.prio].label}`} />}
                  <DelBtn label={"Smazat úkol " + t.text} onClick={() => delTask(t)} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
const monthly = (s) => (s.period === "y" ? (Number(s.price) || 0) / 12 : Number(s.price) || 0);
function ShopTab({ shop, setShop, subs, setSubs }) {
  const wide = useWide("(min-width: 900px)"),
    [f, setF] = useState({ name: "", cat: "tech", price: "", must: !0, status: "wait" }),
    [sf, setSf] = useState({ name: "", price: "", period: "m" });
  useEffect(() => {
    shop.some((i) => i.status === "now") && setShop((p) => p.map((i) => (i.status === "now" ? { ...i, status: "wait" } : i)));
  }, []);
  const active = shop.filter((i) => i.status !== "bought"),
    bought = shop.filter((i) => i.status === "bought").sort((a, b) => (b.boughtAt || "").localeCompare(a.boughtAt || "")),
    sum = (list) => list.reduce((s, i) => s + (Number(i.price) || 0), 0),
    subMonth = Math.round(subs.reduce((s, x) => s + monthly(x), 0)),
    add = (e) => {
      e.preventDefault();
      f.name.trim() && (setShop([...shop, { id: uid(), ...f, name: f.name.trim(), price: Number(f.price) || 0 }]), setF({ ...f, name: "", price: "" }));
    },
    addSub = (e) => {
      e.preventDefault();
      sf.name.trim() &&
        (setSubs([...subs, { id: uid(), name: sf.name.trim(), price: Number(sf.price) || 0, period: sf.period }]), setSf({ ...sf, name: "", price: "" }));
    },
    upd = (id, patch) => setShop((p) => p.map((i) => (i.id === id ? { ...i, ...patch } : i))),
    setStatus = (i, st) => {
      st === "bought"
        ? (upd(i.id, { status: "bought", boughtAt: TODAY }),
          toast("Koupeno: " + i.name, () => upd(i.id, { status: i.status, boughtAt: void 0 })))
        : upd(i.id, { status: st });
    },
    delItem = (i, what = "položku") =>
      del({ what, name: i.name }, () => setShop((p) => p.filter((x) => x.id !== i.id)), () => setShop((p) => [...p, i])),
    delSub = (x) =>
      del({ what: "předplatné", name: x.name }, () => setSubs((p) => p.filter((s) => s.id !== x.id)), () => setSubs((p) => [...p, x]));
  return (
    <div className="flex flex-col gap-8">
      <PageTitle
        title="Nákupy a budget"
        sub={
          <>
            V plánu <b className="tnum">{kc(sum(active))}</b> za {active.length} {plural(active.length, "věc", "věci", "věcí")} · předplatné{" "}
            <b className="tnum">{kc(subMonth)}</b> měsíčně
          </>
        }
      />
      <div className="card strip">
        {[
          ["Celkem v plánu", kc(sum(active)), "Všechno, co ještě není koupené"],
          ["Čeká na cashflow", kc(sum(active.filter((i) => i.status === "wait"))), "Až přijde zakázka"],
          ["Koupím v budoucnu", kc(sum(active.filter((i) => i.status === "future"))), "Bez spěchu"],
          ["Předplatné", kc(subMonth), kc(subMonth * 12) + " za rok"],
        ].map(([l, v, h]) => (
          <div key={l} className="min-w-0">
            <div className="label">{l}</div>
            <div className="v break-words">{v}</div>
            <div className="h">{h}</div>
          </div>
        ))}
      </div>
      <Composer label="Přidat věc na seznam" plus="shop">
        <form onSubmit={add} className="card p-4 sm:p-5 grid gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-[minmax(200px,1fr)_190px_110px_140px_170px_auto] items-end">
          <label className="flex flex-col gap-1 min-w-0 col-span-2 md:col-span-3 xl:col-span-1">
            <span className="label">Název</span>
            <input id="shop-name" className="field" placeholder="třeba Gimbal, SD karta 256 GB" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 col-span-2 md:col-span-1">
            <span className="label">Kategorie</span>
            <select id="shop-cat" className="field" value={f.cat} onChange={(e) => setF({ ...f, cat: e.target.value })}>
              {SHOP_CATS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="label">Cena (Kč)</span>
            <input id="shop-price" type="number" min="0" inputMode="numeric" className="field tnum" placeholder="0" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="label">Priorita</span>
            <select id="shop-must" className="field" value={f.must ? "m" : "n"} onChange={(e) => setF({ ...f, must: e.target.value === "m" })}>
              <option value="m">Must-have</option>
              <option value="n">Nice-to-have</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 col-span-2 md:col-span-1">
            <span className="label">Stav</span>
            <select id="shop-status" className="field" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
              {SHOP_STATUS.filter((s) => s.id !== "bought").map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <button className="btn btn-primary col-span-2 md:col-span-1" style={{ height: 42 }} type="submit" disabled={!f.name.trim()}>
            <Icon name="Plus" size={15} />
            Přidat
          </button>
        </form>
      </Composer>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px] items-start">
        <div className="flex flex-col gap-8 min-w-0">
          {SHOP_CATS.map((c) => {
            const items = active.filter((i) => i.cat === c.id).sort((a, b) => b.must - a.must || (a.status === "wait" ? -1 : 1));
            return (
              <section key={c.id}>
                <SectionHead title={c.label}>
                  <span className="label tnum">{items.length ? "zbývá " + kc(sum(items)) : "nic v plánu"}</span>
                </SectionHead>
                {items.length === 0 ? (
                  <Empty>Nic k nákupu. Přidej věc formulářem nahoře.</Empty>
                ) : (
                  <div className="card list">
                    {items.map((i) => {
                      const must = (
                          <button type="button" className={"chip " + (i.must ? "chip-mid" : "")} onClick={() => upd(i.id, { must: !i.must })} title="Přepnout prioritu">
                            {i.must ? "Must-have" : "Nice-to-have"}
                          </button>
                        ),
                        price = (
                          <div className="flex items-center gap-1.5 flex-none">
                            <input
                              id={"price-" + i.id}
                              type="number"
                              min="0"
                              inputMode="numeric"
                              aria-label={"Cena " + i.name}
                              className="field tnum text-right"
                              style={{ width: 96, minHeight: 36, paddingBlock: 5 }}
                              value={i.price}
                              onChange={(e) => upd(i.id, { price: Number(e.target.value) || 0 })}
                            />
                            <span className="text-muted text-sm">Kč</span>
                          </div>
                        ),
                        st = i.status === "now" ? "wait" : i.status;
                      return wide ? (
                        <div key={i.id} className="row flex flex-wrap items-center gap-x-3 gap-y-2">
                          <div className="flex-1 min-w-[170px]">
                            <div className="font-medium break-words">{i.name}</div>
                            <div className="mt-1">{must}</div>
                          </div>
                          {price}
                          <Seg value={st} onChange={(v) => setStatus(i, v)} options={SHOP_STATUS} />
                          <DelBtn label={"Smazat " + i.name} onClick={() => delItem(i)} />
                        </div>
                      ) : (
                        <div key={i.id} className="row flex flex-col gap-2.5">
                          <div className="flex items-start gap-3">
                            <div className="flex-1 min-w-0">
                              <div className="font-medium break-words">{i.name}</div>
                              <div className="mt-1">{must}</div>
                            </div>
                            {price}
                          </div>
                          <div className="flex items-center gap-2">
                            <select className="field flex-1" style={{ minHeight: 40, paddingBlock: 6 }} aria-label={"Stav " + i.name} value={st} onChange={(e) => setStatus(i, e.target.value)}>
                              {SHOP_STATUS.map((o) => (
                                <option key={o.id} value={o.id}>
                                  {o.label}
                                </option>
                              ))}
                            </select>
                            <DelBtn label={"Smazat " + i.name} onClick={() => delItem(i)} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
        <div className="flex flex-col gap-8 min-w-0">
          <section>
            <SectionHead title="Předplatné">
              <span className="label tnum">{kc(subMonth)} / měs.</span>
            </SectionHead>
            <div className="card">
              {subs.length === 0 ? (
                <p className="text-sm text-muted px-5 pt-4">Zatím žádné předplatné. Přidej službu a uvidíš, kolik tě měsíčně stojí.</p>
              ) : (
                <div className="list">
                  {subs.map((x) => (
                    <div key={x.id} className="row flex items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="font-medium break-words">{x.name}</div>
                        <div className="text-[13px] text-muted tnum">
                          {kc(x.price)} {SUB_PERIOD[x.period] || "měsíčně"}
                          {x.period === "y" ? ` · ≈ ${kc(Math.round(monthly(x)))} / měs.` : ""}
                        </div>
                      </div>
                      <DelBtn label={"Smazat předplatné " + x.name} onClick={() => delSub(x)} />
                    </div>
                  ))}
                </div>
              )}
              <form onSubmit={addSub} className="grid gap-2 grid-cols-[1fr_96px] p-4 border-t border-line">
                <input id="sub-name" className="field col-span-2" placeholder="Služba, třeba iCloud" aria-label="Služba" value={sf.name} onChange={(e) => setSf({ ...sf, name: e.target.value })} />
                <select id="sub-period" className="field" aria-label="Platba" value={sf.period} onChange={(e) => setSf({ ...sf, period: e.target.value })}>
                  <option value="m">Měsíčně</option>
                  <option value="y">Ročně</option>
                </select>
                <input id="sub-price" type="number" min="0" inputMode="numeric" className="field tnum" placeholder="Kč" aria-label="Cena v Kč" value={sf.price} onChange={(e) => setSf({ ...sf, price: e.target.value })} />
                <button className="btn col-span-2" type="submit" disabled={!sf.name.trim()}>
                  <Icon name="Plus" size={15} />
                  Přidat předplatné
                </button>
              </form>
            </div>
          </section>
          <details className="card">
            <summary className="cursor-pointer flex items-center justify-between gap-2 px-5 py-4">
              <span className="font-semibold inline-flex items-center gap-2">
                <span className="chev text-muted">
                  <Icon name="ChevronRight" size={15} />
                </span>
                Koupeno <span className="text-muted font-normal tnum">{bought.length}</span>
              </span>
              <span className="label tnum">utraceno {kc(sum(bought))}</span>
            </summary>
            {bought.length === 0 ? (
              <p className="text-sm text-muted px-5 pb-4">Zatím nic. Když u věci zvolíš „Koupeno“, přesune se sem.</p>
            ) : (
              <div className="list border-t border-line">
                {bought.map((i) => (
                  <div key={i.id} className="row flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="break-words">{i.name}</div>
                      <div className="text-[13px] text-muted tnum">
                        {kc(i.price)}
                        {i.boughtAt ? " · " + fmtShort(i.boughtAt) : ""}
                      </div>
                    </div>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => upd(i.id, { status: "wait", boughtAt: void 0 })}>
                      Vrátit
                    </button>
                    <DelBtn label={"Smazat z historie " + i.name} onClick={() => delItem(i, "z historie")} />
                  </div>
                ))}
              </div>
            )}
          </details>
        </div>
      </div>
    </div>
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
    delGoal = (g) =>
      del({ what: "cíl", name: g.title }, () => setGoals((p) => p.filter((x) => x.id !== g.id)), () => setGoals((p) => [...p, g])),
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
  const goalForm = (
        <form onSubmit={add} className="card p-4 sm:p-5 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
          <input id="goal-title" autoFocus className="field" placeholder="Nový cíl" aria-label="Nový cíl" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <select id="goal-cat" className="field" aria-label="Kategorie" value={f.cat} onChange={(e) => setF({ ...f, cat: e.target.value })}>
            {GOAL_CATS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <button className="btn btn-primary" style={{ height: 42 }} type="submit" disabled={!f.title.trim()}>
            Uložit cíl
          </button>
        </form>
  );
  return (
    <div className="flex flex-col gap-6">
      <PageTitle
        title="Bucket list"
        sub={
          <>
            Splněno <b className="tnum">{doneN}</b> z {total} · {activeN} v řešení
          </>
        }
      >
        <button className="btn btn-primary" onClick={() => setAdding(!adding)} aria-expanded={adding}>
          <Icon name={adding ? "X" : "Plus"} size={15} />
          {adding ? "Zavřít" : "Přidat cíl"}
        </button>
      </PageTitle>
      {adding && goalForm}
      <PlusBox plus="bucket" label="Nový cíl">
        {goalForm}
      </PlusBox>
      <div className="card px-5 py-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-[15px]">
            <span className="cd-big" style={{ fontSize: 34, color: "var(--accent)" }}>
              {pct} %
            </span>{" "}
            <span className="text-muted">bucket listu hotovo</span>
          </span>
          <span className="label tnum">
            {doneN} splněno · {activeN} v řešení · {total - doneN - activeN} čeká
          </span>
        </div>
        <div className="bar" role="progressbar" aria-label="Splněno z bucket listu" aria-valuenow={pct} aria-valuemin="0" aria-valuemax="100">
          <span style={{ width: pct + "%" }} />
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="search flex-1" style={{ minWidth: 200 }}>
            <Icon name="Search" size={15} />
            <input id="goal-search" type="search" className="field" placeholder="Hledat cíl" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Hledat v cílech" />
          </label>
          <Seg
            value={view}
            onChange={setView}
            options={[
              { id: "all", label: "Všechny" },
              { id: "active", label: "V řešení" },
              { id: "todo", label: "Nesplněno" },
            ]}
          />
        </div>
        <div className="scroll-x">
          <div className="flex gap-2 w-max">
            {filters.map((x) => (
              <button key={x} className={"chip " + (filter === x ? "chip-solid" : "")} style={{ padding: "5px 12px" }} aria-pressed={filter === x} onClick={() => setFilter(x)}>
                {x}
              </button>
            ))}
          </div>
        </div>
      </div>
      {sections.length === 0 && <Empty>Žádný cíl neodpovídá hledání a filtru. Zkus jiné slovo nebo přepni na „Všechny“.</Empty>}
      <div className="lg:columns-2 gap-4">
        {sections.filter(({ c, all }) => all.length > 0 || filter === c.filter).map(({ c, all, items }) => {
          const cDone = all.filter((g) => g.status === "done").length;
          return (
            <section key={c.id} className="card min-w-0 mb-4 break-inside-avoid">
              <div className="px-5 pt-4 pb-2 flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="font-semibold">{c.label}</h2>
                  <span className="label tnum">
                    {cDone}/{all.length}
                  </span>
                </div>
                <div className="bar" style={{ height: 4 }}>
                  <span style={{ width: (all.length ? (cDone / all.length) * 100 : 0) + "%" }} />
                </div>
              </div>
              {items.length === 0 ? (
                <p className="text-sm text-muted px-5 pb-4">{all.length ? "Všechno v téhle kategorii máš splněné." : "Zatím tu žádný cíl není."}</p>
              ) : (
                <div className="list">
                  {items.map((g) => (
                    <div key={g.id} className="row flex flex-wrap items-center gap-x-3 gap-y-2">
                      <span className={"flex-1 min-w-[160px] break-words " + (g.status === "active" ? "font-medium" : "")}>
                        {g.status === "active" && <span className="dot mr-2 align-middle" style={{ background: "var(--accent)" }} />}
                        {g.title}
                      </span>
                      <div className="flex items-center gap-1">
                        <div className="seg seg-sm">
                          {GOAL_STATUS.map((st) => (
                            <button key={st.id} type="button" aria-pressed={g.status === st.id} onClick={() => setStatus(g.id, st.id)}>
                              {st.label}
                            </button>
                          ))}
                        </div>
                        <DelBtn label={"Smazat cíl " + g.title} onClick={() => delGoal(g)} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
      <section>
        <SectionHead title="Splněné cíle">
          <span className="label tnum">{doneN}</span>
        </SectionHead>
        {doneList.length === 0 ? (
          <Empty>Zatím tu nic není. Když u cíle klikneš na „Splněno“, přesune se sem.</Empty>
        ) : (
          <div className="card list">
            {doneList.map((g) => {
              const c = GOAL_CATS.find((x) => x.id === g.cat) || GOAL_CATS[0];
              return (
                <div key={g.id} className="row flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="check on" aria-hidden="true">
                    <Icon name="Check" size={14} strokeWidth={3} />
                  </span>
                  <div className="flex-1 min-w-[150px]">
                    <div className="break-words">{g.title}</div>
                    <div className="text-[13px] text-muted">
                      {c.filter}
                      {g.doneAt ? " · splněno " + fmtShort(g.doneAt) : ""}
                    </div>
                  </div>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setStatus(g.id, "todo")}>
                    Vrátit
                  </button>
                  <DelBtn label={"Smazat cíl " + g.title} onClick={() => delGoal(g)} />
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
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
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  // Do <body>: uvnitř skleněné karty (backdrop-filter) by se okno přichytilo ke kartě, ne k obrazovce.
  return ReactDOM.createPortal(
    <div className="scrim" style={{ overflowY: "auto", placeItems: "start center" }} onClick={onClose}>
      <div
        className="dialog flex flex-col gap-5"
        style={{ maxWidth: 520, marginTop: "max(24px, env(safe-area-inset-top, 0px))" }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex items-center justify-between gap-3">
          <h2>{title}</h2>
          <button className="icon-btn -mr-2" onClick={onClose} aria-label="Zavřít">
            <Icon name="X" size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
// Světlý / tmavý vzhled. Uloženo jen v tomhle zařízení (nesynchronizuje se).
function ThemePicker() {
  const [t, setT] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY + "theme") || '"auto"');
    } catch {
      return "auto";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(KEY + "theme", JSON.stringify(t));
    } catch {}
    t === "auto" ? delete document.documentElement.dataset.theme : (document.documentElement.dataset.theme = t);
  }, [t]);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="font-medium text-sm">Vzhled</span>
      <Seg
        value={t}
        onChange={setT}
        options={[
          { id: "auto", label: "Podle systému" },
          { id: "light", label: "Světlý" },
          { id: "dark", label: "Tmavý" },
        ]}
      />
    </div>
  );
}
const BACKUP_SKIP = ["ics", "icalCache", "tab", "tab2"];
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
    earnOn: !0,
    earnTime: "20:00",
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
  return (
    <button id={id} type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={"tgl" + (on ? " on" : "")}>
      <span />
    </button>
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
            "Nejd\u0159\xEDv se p\u0159ihlas p\u0159es tla\u010D\xEDtko \xDA\u010Det. Notifikace pos\xEDl\xE1 tv\u016Fj \xFA\u010Det.",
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
  const remForm = React.createElement(
      "form",
      { onSubmit: add, className: "grid gap-2 grid-cols-2 sm:grid-cols-[120px_1fr_auto] items-end" },
      React.createElement(
        "label",
        { className: "flex flex-col gap-1 min-w-0 col-span-full" },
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
        { className: "btn btn-primary justify-center col-span-2 sm:col-span-1", style: { height: 42 }, type: "submit", disabled: !f.title.trim() || !f.time || (f.repeat === "weekly" && !f.days.length) || (f.repeat === "once" && !f.date) },
        React.createElement(Icon, { name: "Plus", size: 15 }),
        "P\u0159idat",
      ),
      f.repeat === "weekly" &&
        React.createElement(
          "div",
          { className: "flex flex-wrap gap-1.5 col-span-full" },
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
          { className: "flex flex-col gap-1 col-span-full sm:col-span-2" },
          React.createElement("span", { className: "label" }, "Datum"),
          React.createElement("input", {
            id: "rem-date",
            type: "date",
            className: "field",
            value: f.date,
            onChange: (e) => setF({ ...f, date: e.target.value }),
          }),
        ),
    );
  return React.createElement(
    "section",
    { className: "card p-4 flex flex-col gap-4" },
    React.createElement(
      "h3",
      { className: "font-display font-semibold flex items-center gap-2" },
      "P\u0159ipom\xEDnky",
    ),
    remForm,
    <PlusBox plus="notif" label="Nová připomínka">{remForm}</PlusBox>,
    sorted.length === 0
      ? React.createElement(
          "p",
          { className: "text-sm text-muted" },
          "Zat\xEDm \u017E\xE1dn\xE9 vlastn\xED p\u0159ipom\xEDnky. P\u0159idej t\u0159eba \u201EVz\xEDt kreatin\u201C ka\u017Ed\xFD den v 8:00.",
        )
      : React.createElement(
          "ul",
          { className: "flex flex-col" },
          sorted.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2.5 border-t border-line first:border-t-0" style={r.active === !1 ? { opacity: 0.5 } : null}>
              <span className="font-semibold tnum text-[17px] w-[52px] flex-none">{r.time}</span>
              <span className="flex-1 min-w-0">
                <span className="block font-medium break-words">{r.title}</span>
                <span className="block text-[13px] text-muted">{repeatText(r)}</span>
              </span>
              <Toggle id={"rem-on-" + r.id} on={r.active !== !1} onChange={(v) => upd(r.id, { active: v })} label={"Zapnout " + r.title} />
              <DelBtn
                label={"Smazat připomínku " + r.title}
                onClick={() =>
                  del({ what: "připomínku", name: r.title }, () => setReminders((p) => p.filter((x) => x.id !== r.id)), () => setReminders((p) => [...p, r]))
                }
              />
            </li>
          )),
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
      <AutoRow id="ns-earn" icon="Wallet" title="Výdělek na konci měsíce" on={S.earnOn} onToggle={(v) => setS({ earnOn: v })}>
        <input id="ns-earn-time" type="time" className="field tnum" style={{ width: 104 }} value={S.earnTime} onChange={(e) => e.target.value && setS({ earnTime: e.target.value })} aria-label="Čas souhrnu výdělku" />
      </AutoRow>,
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
// ---------- hromadné uložení narozenin (CSV z Google Kontaktů, kalendář) ----------
// Rok u kontaktu často chybí. Ukládá se pak 2096: je přestupný (29. 2.) a v budoucnu, takže se neukazuje věk.
const BEZ_ROKU = "2096";
function csvRows(text) {
  text = text.replace(/^\uFEFF/, "");
  const head = text.split(/\r?\n/, 1)[0],
    sep = [",", ";", "\t"].sort((a, b) => head.split(b).length - head.split(a).length)[0],
    rows = [];
  let row = [], c = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch !== '"') c += ch;
      else if (text[i + 1] === '"') (c += '"'), i++;
      else q = false;
    } else if (ch === '"') q = true;
    else if (ch === sep) row.push(c), (c = "");
    else if (ch === "\n") row.push(c), rows.push(row), (row = []), (c = "");
    else if (ch !== "\r") c += ch;
  }
  (c || row.length) && (row.push(c), rows.push(row));
  return rows;
}
function bdayDate(v) {
  v = (v || "").trim();
  let y, m, d, r;
  if ((r = v.match(/^(\d{4})-?(\d{2})-?(\d{2})/))) [, y, m, d] = r;
  else if ((r = v.match(/^--?(\d{1,2})-?(\d{1,2})$/))) [, m, d] = r;
  else if ((r = v.match(/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})?$/))) [, d, m, y] = r;
  else return null;
  // Google a iPhone značí chybějící rok jako 0000 nebo 1604
  if (!y || +y < 1900) y = BEZ_ROKU;
  const t = new Date(Date.UTC(+y, +m - 1, +d));
  return t.getUTCMonth() === +m - 1 && t.getUTCDate() === +d ? t.toISOString().slice(0, 10) : null;
}
function bdaysFromCsv(text) {
  const rows = csvRows(text),
    h = (rows[0] || []).map((x) => norm(x.trim())),
    col = (...n) => h.findIndex((x) => n.includes(x)),
    bi = col("birthday", "narozeniny", "datum narozeni");
  if (bi < 0) throw new Error("V souboru není sloupec Birthday. Vyexportuj kontakty jako „Google CSV“.");
  const full = col("name", "jmeno"),
    parts = [col("first name", "given name", "krestni jmeno"), col("middle name", "additional name"), col("last name", "family name", "prijmeni")],
    alt = [col("nickname"), col("file as"), col("organization name", "organization 1 - name")],
    out = [];
  let bad = 0;
  rows.slice(1).forEach((r) => {
    if (!(r[bi] || "").trim()) return;
    const g = (i) => (i < 0 ? "" : (r[i] || "").trim()),
      name = parts.map(g).filter(Boolean).join(" ") || g(full) || alt.map(g).find(Boolean),
      date = bdayDate(r[bi]);
    name && date ? out.push({ name, date }) : bad++;
  });
  return { out, bad };
}
function bdaysFromCal(cal) {
  const seen = new Set(),
    out = [];
  cal
    .filter((x) => x.allDay && x.d1 >= TODAY && /narozenin|birthday/.test(norm(x.title)))
    .sort((a, b) => a.d1.localeCompare(b.d1))
    .forEach((x) => {
      const name = x.title
        .replace(/['’]s birthday|birthday|narozeniny|narozenin/gi, "")
        .replace(/[^\p{L}\p{N}\s,.&'’-]/gu, "")
        .replace(/\s+/g, " ")
        .replace(/^[\s,-]+|[\s,-]+$/g, "");
      if (!name || /^(moje|me|my)$/.test(norm(name)) || seen.has(norm(name))) return;
      seen.add(norm(name));
      out.push({ name, date: BEZ_ROKU + x.d1.slice(4) });
    });
  return out;
}
function BdayImport({ found, people, bad, onSave, onClose }) {
  const rows = useMemo(
      () =>
        found
          .map((f) => {
            const own = people.filter((p) => p.kind === "narozeniny"),
              same = own.find((p) => norm(p.name) === norm(f.name)),
              md = f.date.slice(5),
              first = norm(f.name).split(" ")[0],
              alike = !same && own.find((p) => p.date.slice(5) === md && norm(p.name).split(/[\s,]+/).includes(first)),
              known = f.date.slice(0, 4) !== BEZ_ROKU,
              done = same && same.date.slice(5) === md && (!known || same.date === f.date);
            return { ...f, same, done, known, note: done ? "už uloženo" : same ? "nahradí " + fmtDate(same.date).replace(/\s*2096/, "") : alike ? "nejspíš už máš jako " + alike.name : "", on: !done && !alike };
          })
          .sort((a, b) => a.date.slice(5).localeCompare(b.date.slice(5))),
      [found],
    ),
    [on, setOn] = useState(() => rows.map((r) => r.on)),
    n = on.filter(Boolean).length;
  return (
    <Modal title="Uložit narozeniny natrvalo" onClose={onClose}>
      <p className="text-sm text-muted">
        Našel jsem {rows.length}. Co necháš zaškrtnuté, připomene se každý rok.
        {bad ? ` ${bad} řádků nešlo přečíst.` : ""}
      </p>
      <ul className="flex flex-col" style={{ maxHeight: "48vh", overflowY: "auto" }}>
        {rows.map((r, i) => (
          <li key={i} className="border-t border-line first:border-t-0">
            <label className="flex items-center gap-3 py-2.5" style={r.done ? { opacity: 0.55 } : null}>
              <input type="checkbox" disabled={r.done} checked={on[i]} onChange={(e) => setOn(on.map((v, k) => (k === i ? e.target.checked : v)))} style={{ accentColor: "var(--accent)", width: 18, height: 18 }} />
              <span className="flex-1 min-w-0">
                <span className="block font-medium break-words">{r.name}</span>
                {r.note && <span className="block text-[13px] text-muted">{r.note}</span>}
              </span>
              <span className="tnum text-sm text-muted flex-none">{r.known ? fmtDate(r.date) : fmtShort(r.date)}</span>
            </label>
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn-primary justify-center" disabled={!n} onClick={() => onSave(rows.filter((_, i) => on[i]))}>
        {n ? `Uložit (${n})` : "Nic nového k uložení"}
      </button>
    </Modal>
  );
}
function PeopleSection({ people, setPeople, cal = [], ns, setNs }) {
  const [f, setF] = useState({ name: "", kind: "narozeniny", date: "" }),
    [imp, setImp] = useState(null),
    S = { ...DEFAULT_NS, ...ns },
    hiddenCal = S.bdayHide || [],
    calB = useMemo(() => bdaysFromCal(cal), [cal]),
    readCsv = async (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      try {
        const r = bdaysFromCsv(await file.text());
        r.out.length ? setImp({ found: r.out, bad: r.bad }) : toast("V souboru nemá nikdo vyplněné narozeniny.");
      } catch (err) {
        toast(err.message);
      }
    },
    saveImp = (rows) => {
      const before = people,
        ids = new Set(rows.filter((r) => r.same).map((r) => r.same.id));
      setPeople([...people.filter((p) => !ids.has(p.id)), ...rows.map((r) => ({ id: r.same ? r.same.id : uid(), name: r.name, kind: "narozeniny", date: r.date }))]);
      setImp(null);
      toast(`Uloženo natrvalo: ${rows.length}`, () => setPeople(before));
    },
    delOwn = (id) => {
      const p0 = people.find((x) => x.id === id);
      if (!p0) return;
      del({ what: p0.kind === "svatek" ? "svátek" : "narozeniny", name: p0.name, body: `${p0.name} zmizí z narozenin a svátků i z notifikací.` }, () => setPeople((q) => q.filter((x) => x.id !== id)), () => setPeople((q) => [...q, p0]));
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
      "Narozeniny a sv\xE1tky",
    ),
    React.createElement(
      "form",
      { onSubmit: add, className: "grid gap-2 grid-cols-2 sm:grid-cols-[1fr_1fr_auto] items-end" },
      React.createElement(
        "label",
        { className: "flex flex-col gap-1 col-span-full min-w-0" },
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
        { className: "btn btn-primary justify-center col-span-2 sm:col-span-1", style: { height: 42 }, type: "submit" },
        React.createElement(Icon, { name: "Plus", size: 15 }),
        "P\u0159idat",
      ),
    ),
    React.createElement(
      "p",
      { className: "text-xs text-muted -mt-2" },
      "U narozenin zadej skute\u010Dn\xE9 datum narozen\xED a uk\xE1\u017Ee se i v\u011Bk. U sv\xE1tku na roku nez\xE1le\u017E\xED.",
    ),
    <div className="flex flex-col gap-2">
      <div className="label">Uložit víc lidí najednou</div>
      <div className="flex flex-wrap gap-2">
        <label className="btn" style={{ cursor: "pointer" }}>
          <Icon name="Upload" size={15} />
          CSV z Google Kontaktů
          <input id="pp-csv" type="file" accept=".csv,text/csv" onChange={readCsv} className="sr-only" />
        </label>
        {calB.length > 0 && (
          <button type="button" id="pp-cal" className="btn" onClick={() => setImp({ found: calB, bad: 0 })}>
            <Icon name="CalendarDays" size={15} />
            Z kalendáře ({calB.length})
          </button>
        )}
      </div>
    </div>,
    imp && <BdayImport {...imp} people={people} onSave={saveImp} onClose={() => setImp(null)} />,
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
              return (
                <li key={x.key} className="flex items-center gap-3 py-2.5 border-t border-line first:border-t-0">
                  <span className="flex-1 min-w-0">
                    <span className="block font-medium break-words">
                      {x.name}
                      {x.age ? ` · ${x.age} let` : ""}
                    </span>
                    <span className="block text-[13px] text-muted tnum">
                      {x.kind === "svatek" ? "Svátek" : "Narozeniny"} {fmtShort(x.next)}
                      {x.own ? "" : " · z kalendáře"}
                    </span>
                  </span>
                  <span className={"chip tnum " + (d <= 1 ? "chip-ok" : "")}>{relDays(d)}</span>
                  {x.own ? (
                    <DelBtn label={"Smazat " + x.name} onClick={() => delOwn(x.key)} />
                  ) : (
                    <button type="button" className="icon-btn" onClick={() => hideCal(x.name)} aria-label={"Skrýt " + x.name} title="Skrýt z narozenin">
                      <Icon name="EyeOff" size={16} />
                    </button>
                  )}
                </li>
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
          "Ulo\u017Een\xED natrvalo (",
          people.length,
          ")",
        ),
        React.createElement(
          "ul",
          { className: "flex flex-col mt-2" },
          [...people].sort((a, b) => a.date.slice(5).localeCompare(b.date.slice(5))).map((p) =>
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
                React.createElement(TrashSvg, { size: 16 }),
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
                className: "rounded-2xl p-4 flex flex-col gap-2",
                style: {
                  background: "var(--bg)",
                  boxShadow: below ? "inset 0 0 0 1.5px var(--accent)" : "none",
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
                    { className: "text-xl tnum " + (below ? "text-ok" : "") },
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
              <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
                {below ? <span className="chip chip-ok">Pod hranicí</span> : st.price ? <span className="chip">nad hranicí o {kc(st.price - w.target)}</span> : null}
                {st.lowest && <span className="label tnum">nejníž {kc(st.lowest)}</span>}
                <Spark hist={st.history} />
                <span className="label">{ago(st.checked_at)}</span>
              </div>,
              <div className="flex items-center gap-2 pt-1">
                <button className="btn btn-sm" disabled={busy[w.id] || !user} onClick={() => check(w)}>
                  <Icon name={busy[w.id] ? "Loader2" : "RefreshCw"} size={13} />
                  {busy[w.id] ? "Kontroluji…" : "Zkontrolovat teď"}
                </button>
                <span className="flex-1" />
                <Toggle id={"w-on-" + w.id} on={w.active !== !1} onChange={(v) => upd(w.id, { active: v })} label={"Hlídat " + (w.name || host(w.url))} />
                <DelBtn
                  label={"Smazat hlídacího psa " + (w.name || host(w.url))}
                  onClick={() =>
                    del({ what: "hlídacího psa", name: w.name || host(w.url) }, () => setWatchers((p) => p.filter((x) => x.id !== w.id)), () => setWatchers((p) => [...p, w]))
                  }
                />
              </div>,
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
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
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
    React.createElement(PageTitle, {
      title: "P\u0159ipom\xEDnky",
      sub: (() => {
        const a = (p.reminders || []).filter((r) => r.active !== !1).length,
          w = (p.watchers || []).filter((x) => x.active !== !1).length;
        return `${a} ${plural(a, "aktivn\xED p\u0159ipom\xEDnka", "aktivn\xED p\u0159ipom\xEDnky", "aktivn\xEDch p\u0159ipom\xEDnek")} \xB7 ${w} ${plural(w, "hl\xEDdan\xFD produkt", "hl\xEDdan\xE9 produkty", "hl\xEDdan\xFDch produkt\u016F")} \xB7 narozeniny a sv\xE1tky z kalend\xE1\u0159e`;
      })(),
    }),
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
// ---------- výdělky ----------
// Data (klíč „earn“): { rate, entries: [{ id, date, hours, rate, amount, note }], months: { "2026-11": { total, hours, n } } }
// Záznamy zůstávají za aktuální a minulý měsíc. Starší se sečtou do „months“ a zůstane z nich jen sloupec v grafu.
// Součet měsíce = „months“ (už sečtené) + záznamy, které ještě máme. Vždy počítej přes earnSum().
const MONTHS_CS = ["leden", "únor", "březen", "duben", "květen", "červen", "červenec", "srpen", "září", "říjen", "listopad", "prosinec"],
  MONTHS_SHORT = ["led", "úno", "bře", "dub", "kvě", "čvn", "čvc", "srp", "zář", "říj", "lis", "pro"],
  EARN_INIT = { rate: 200, entries: [], months: {} },
  ym = (iso) => iso.slice(0, 7),
  ymAdd = (m, n) => {
    const [y, mo] = m.split("-").map(Number),
      d = new Date(y, mo - 1 + n, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  },
  hoursTxt = (h) => (Math.round(h * 100) / 100).toLocaleString("cs-CZ") + " h",
  kcShort = (n) => (n >= 1e4 ? (Math.round(n / 100) / 10).toLocaleString("cs-CZ") + " tis." : kc(Math.round(n)));
function earnSum(e, m) {
  const o = { total: 0, hours: 0, n: 0, ...((e.months || {})[m] || {}) };
  (e.entries || []).forEach((x) => {
    if (ym(x.date) !== m) return;
    o.total += Number(x.amount) || 0;
    o.hours += Number(x.hours) || 0;
    o.n++;
  });
  return o;
}
function rollEarn(e) {
  const keep = ymAdd(ym(TODAY), -1),
    old = [...new Set((e.entries || []).map((x) => ym(x.date)).filter((m) => m < keep))];
  if (!old.length) return null;
  const months = { ...(e.months || {}) };
  old.forEach((m) => (months[m] = earnSum(e, m)));
  return { ...e, months, entries: e.entries.filter((x) => ym(x.date) >= keep) };
}
function EarnChart({ e, cur }) {
  const keys = Array.from({ length: 12 }, (_, i) => ymAdd(cur, i - 11)),
    vals = keys.map((k) => earnSum(e, k).total),
    max = Math.max(...vals, 1),
    firstData = vals.findIndex((v) => v > 0),
    shown = firstData < 0 ? keys.slice(-6) : keys.slice(Math.min(firstData, 6)),
    sv = shown.map((k) => vals[keys.indexOf(k)]);
  return (
    <div className="card p-5">
      <div className="flex items-end gap-1.5 sm:gap-3" style={{ height: 180 }} role="img" aria-label={"Výdělky po měsících: " + shown.map((k, i) => `${MONTHS_CS[+k.slice(5) - 1]} ${kc(sv[i])}`).join(", ")}>
        {shown.map((k, i) => {
          const v = sv[i],
            isCur = k === cur;
          return (
            <div key={k} className="flex-1 min-w-0 h-full flex flex-col justify-end items-center gap-1.5" title={`${MONTHS_CS[+k.slice(5) - 1]} ${k.slice(0, 4)}: ${kc(v)}`}>
              <span className="text-[11.5px] tnum text-muted whitespace-nowrap">{v ? kcShort(v).replace(" Kč", "") : ""}</span>
              <div
                className="w-full max-w-[44px] rounded-t-md rounded-b-sm"
                style={{ height: `${Math.max(v ? 3 : 0, (v / max) * 128)}px`, background: isCur ? "var(--accent)" : "var(--teal)", opacity: isCur ? 1 : 0.85 }}
              />
            </div>
          );
        })}
      </div>
      <div className="flex gap-1.5 sm:gap-3 mt-2 pt-2 border-t border-line">
        {shown.map((k) => (
          <div key={k} className={"flex-1 min-w-0 text-center text-[12px] " + (k === cur ? "font-semibold" : "text-muted")}>
            {MONTHS_SHORT[+k.slice(5) - 1]}
          </div>
        ))}
      </div>
    </div>
  );
}
function EarnTab({ earn, setEarn }) {
  const e = { ...EARN_INIT, ...(earn || {}) },
    cur = ym(TODAY),
    last = ymAdd(cur, -1),
    [view, setView] = useState(cur),
    [mode, setMode] = useState(() => {
      try {
        return JSON.parse(localStorage.getItem(KEY + "earnMode")) || "range";
      } catch {
        return "range";
      }
    }),
    [f, setF] = useState(() => ({ date: TODAY, from: "08:00", to: "16:00", pause: "", hours: "", rate: String(e.rate || 200), amount: "", note: "" }));
  useEffect(() => {
    try {
      localStorage.setItem(KEY + "earnMode", JSON.stringify(mode));
    } catch {}
  }, [mode]);
  useEffect(() => {
    const r = rollEarn(e);
    r && setEarn(r);
  }, [earn]);
  const byMonth = (m) => (e.entries || []).filter((x) => ym(x.date) === m).sort((a, b) => b.date.localeCompare(a.date) || (b.ts || 0) - (a.ts || 0)),
    entries = byMonth(cur),
    shown = view === cur ? entries : byMonth(view),
    // Co z měsíce zbylo jen jako součet (sečteno starší verzí, která minulý měsíc mazala).
    rest = (e.months || {})[view],
    viewSum = earnSum(e, view),
    nameOf = (m) => MONTHS_CS[+m.slice(5) - 1],
    total = entries.reduce((s2, x) => s2 + (Number(x.amount) || 0), 0),
    hours = entries.reduce((s2, x) => s2 + (Number(x.hours) || 0), 0),
    hourEarn = entries.filter((x) => x.hours).reduce((s2, x) => s2 + (Number(x.amount) || 0), 0),
    avg = hours ? Math.round(hourEarn / hours) : 0,
    prev = earnSum(e, last),
    year = Array.from({ length: +cur.slice(5) }, (_, i) => earnSum(e, ymAdd(cur, -i)).total).reduce((a, b) => a + b, 0),
    num = (v) => Number(String(v).replace(",", ".")) || 0,
    // Od–do: přes půlnoc se počítá do dalšího dne (22:00–06:00 = 8 h), pauza v minutách se odečte.
    rangeH = (() => {
      const m = (t) => (/^\d{1,2}:\d{2}$/.test(t || "") ? +t.split(":")[0] * 60 + +t.split(":")[1] : null),
        a = m(f.from),
        b = m(f.to);
      if (a === null || b === null || a === b) return 0;
      const mins = (b > a ? b - a : b + 1440 - a) - num(f.pause);
      return mins > 0 ? Math.round((mins / 60) * 100) / 100 : 0;
    })(),
    workH = mode === "range" ? rangeH : num(f.hours),
    preview = mode === "amount" ? Math.round(num(f.amount)) : Math.round(workH * num(f.rate)),
    notes = [...new Set((e.entries || []).map((x) => x.note).filter(Boolean))].slice(0, 12),
    valid = f.date && preview > 0,
    add = (ev) => {
      ev.preventDefault();
      if (!valid) return;
      const base = { id: uid(), ts: Date.now(), date: f.date, amount: preview, note: f.note.trim() },
        item =
          mode === "amount"
            ? base
            : mode === "range"
              ? { ...base, from: f.from, to: f.to, pause: num(f.pause) || void 0, hours: rangeH, rate: num(f.rate) }
              : { ...base, hours: num(f.hours), rate: num(f.rate) };
      setEarn({ ...e, rate: mode === "amount" ? e.rate : num(f.rate), entries: [...(e.entries || []), item] });
      setF({ ...f, hours: "", amount: "", note: "" });
      const m = ym(f.date);
      m < last ? toast("Záznam je ze staršího měsíce, přičetl jsem ho jen do grafu.") : setView(m < cur ? last : cur);
    },
    delEntry = (x) =>
      del(
        { what: "záznam", name: (x.note || "Výdělek") + " · " + kc(x.amount) },
        () => setEarn((p) => ({ ...EARN_INIT, ...p, entries: (p.entries || []).filter((y) => y.id !== x.id) })),
        () => setEarn((p) => ({ ...EARN_INIT, ...p, entries: [...(p.entries || []), x] })),
      ),
    delRest = (m, r) =>
      del(
        { what: "součet", name: nameOf(m) + " · " + kc(r.total), body: "Součet zmizí i z grafu. Hodí se to, když chceš dny zapsat znovu po jednom." },
        () =>
          setEarn((p) => {
            const months = { ...(p.months || {}) };
            delete months[m];
            return { ...p, months };
          }),
        () => setEarn((p) => ({ ...p, months: { ...(p.months || {}), [m]: r } })),
      ),
    mName = nameOf(cur);
  return (
    <div className="flex flex-col gap-8">
      <PageTitle
        title="Výdělky"
        sub={
          entries.length ? (
            <>
              {mName[0].toUpperCase() + mName.slice(1)}: <b className="tnum">{kc(total)}</b>
              {hours > 0 && (
                <>
                  {" "}
                  za {hoursTxt(hours)} · průměr <b className="tnum">{kc(avg)}/h</b>
                </>
              )}
            </>
          ) : (
            `V ${mName === "leden" ? "lednu" : "tomhle měsíci"} zatím nic. Zapiš první odpracovaný den.`
          )
        }
      />
      <div className="card strip">
        {[
          ["Tento měsíc", kc(total), entries.length + " " + plural(entries.length, "záznam", "záznamy", "záznamů"), !0],
          ["Odpracováno", hoursTxt(hours), avg ? `průměr ${kc(avg)}/h` : "zatím bez hodin"],
          ["Minulý měsíc", prev.n ? kc(prev.total) : "—", nameOf(last) + (prev.hours ? " · " + hoursTxt(prev.hours) : "")],
          [`Letos (${cur.slice(0, 4)})`, kc(year), "včetně tohoto měsíce"],
        ].map(([l, v, h, hi]) => (
          <div key={l} className="min-w-0">
            <div className="label">{l}</div>
            <div className="v break-words" style={hi ? { color: "var(--accent)" } : null}>
              {v}
            </div>
            <div className="h">{h}</div>
          </div>
        ))}
      </div>
      <div className="grid gap-8 lg:grid-cols-[340px_minmax(0,1fr)] items-start">
        <Composer label="Zapsat výdělek" plus="earn">
          <form onSubmit={add} className="card p-5 flex flex-col gap-4">
            <Seg
              value={mode}
              onChange={setMode}
              options={[
                { id: "range", label: "Od–do" },
                { id: "hours", label: "Hodiny" },
                { id: "amount", label: "Částka" },
              ]}
            />
            <label className="flex flex-col gap-1">
              <span className="label">Datum</span>
              <input id="earn-date" type="date" className="field" value={f.date} onChange={(x) => setF({ ...f, date: x.target.value })} />
            </label>
            {mode === "range" && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1 min-w-0">
                    <span className="label">Od</span>
                    <input id="earn-from" type="time" step="300" className="field tnum" value={f.from} onChange={(x) => setF({ ...f, from: x.target.value })} />
                  </label>
                  <label className="flex flex-col gap-1 min-w-0">
                    <span className="label">Do</span>
                    <input id="earn-to" type="time" step="300" className="field tnum" value={f.to} onChange={(x) => setF({ ...f, to: x.target.value })} />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1 min-w-0">
                    <span className="label">Pauza (min)</span>
                    <input id="earn-pause" type="number" inputMode="numeric" min="0" step="5" className="field tnum" placeholder="0" value={f.pause} onChange={(x) => setF({ ...f, pause: x.target.value })} />
                  </label>
                  <label className="flex flex-col gap-1 min-w-0">
                    <span className="label">Sazba (Kč/h)</span>
                    <input id="earn-rate" type="number" inputMode="decimal" min="0" className="field tnum" value={f.rate} onChange={(x) => setF({ ...f, rate: x.target.value })} />
                  </label>
                </div>
              </>
            )}
            {mode === "hours" && (
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 min-w-0">
                  <span className="label">Hodiny</span>
                  <input id="earn-hours" type="number" inputMode="decimal" min="0" step="0.25" className="field tnum" placeholder="8" value={f.hours} onChange={(x) => setF({ ...f, hours: x.target.value })} />
                </label>
                <label className="flex flex-col gap-1 min-w-0">
                  <span className="label">Sazba (Kč/h)</span>
                  <input id="earn-rate" type="number" inputMode="decimal" min="0" className="field tnum" value={f.rate} onChange={(x) => setF({ ...f, rate: x.target.value })} />
                </label>
              </div>
            )}
            {mode === "amount" && (
              <label className="flex flex-col gap-1">
                <span className="label">Částka (Kč)</span>
                <input id="earn-amount" type="number" inputMode="decimal" min="0" className="field tnum" placeholder="třeba 3500" value={f.amount} onChange={(x) => setF({ ...f, amount: x.target.value })} />
              </label>
            )}
            <label className="flex flex-col gap-1">
              <span className="label">Co to bylo</span>
              <input id="earn-note" className="field" list="earn-notes" placeholder="třeba LPP drony – nálet skladu" value={f.note} onChange={(x) => setF({ ...f, note: x.target.value })} />
              <datalist id="earn-notes">
                {notes.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
            </label>
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="tnum">
                <span className="label block">Vyděláno{mode !== "amount" && workH > 0 ? ` · ${hoursTxt(workH)}` : ""}</span>
                <span className="text-[22px]">{kc(preview)}</span>
              </span>
              <button className="btn btn-primary" style={{ height: 44 }} type="submit" disabled={!valid}>
                <Icon name="Plus" size={15} />
                Zapsat
              </button>
            </div>
          </form>
        </Composer>
        <div className="flex flex-col gap-8 min-w-0">
          <section>
            <SectionHead title="Záznamy">
              <span className="label tnum">{kc(viewSum.total)}</span>
            </SectionHead>
            <div className="mb-3">
              <Seg
                value={view}
                onChange={setView}
                options={[cur, last].map((m) => ({ id: m, label: nameOf(m)[0].toUpperCase() + nameOf(m).slice(1) }))}
              />
            </div>
            {shown.length === 0 && !rest ? (
              <Empty>{view === cur ? "Tady se objeví každý zapsaný den. Záznamy uvidíš i celý další měsíc, pak zůstane jen součet v grafu." : "Za minulý měsíc tu nic není."}</Empty>
            ) : (
              <div className="card list">
                {rest && (
                  <div className="row flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="font-medium">Sečteno bez podrobností</div>
                      <div className="text-[13px] text-muted tnum">
                        {rest.n} {plural(rest.n, "záznam", "záznamy", "záznamů")}
                        {rest.hours ? ` · ${hoursTxt(rest.hours)}` : ""}
                      </div>
                    </div>
                    <div className="tnum text-[15.5px] font-medium text-right whitespace-nowrap">{kc(rest.total)}</div>
                    <span className="-mr-2">
                      <DelBtn label={"Smazat součet za " + nameOf(view)} onClick={() => delRest(view, rest)} />
                    </span>
                  </div>
                )}
                {shown.map((x) => (
                  <div key={x.id} className="row flex items-center gap-3">
                    <div className="w-[56px] flex-none text-[15px] font-medium tnum leading-tight whitespace-nowrap">
                      {parse(x.date).getDate()}. {parse(x.date).getMonth() + 1}.
                      <div className="text-[12px] text-muted font-normal">{parse(x.date).toLocaleDateString("cs-CZ", { weekday: "short" })}</div>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium break-words">{x.note || "Bez popisu"}</div>
                      <div className="text-[13px] text-muted tnum">
                        {x.from ? `${x.from}–${x.to}${x.pause ? ` (pauza ${x.pause} min)` : ""} · ` : ""}
                        {x.hours ? `${hoursTxt(x.hours)} × ${kc(x.rate)}` : "pevná částka"}
                      </div>
                    </div>
                    <div className="tnum text-[15.5px] font-medium text-right whitespace-nowrap">{kc(x.amount)}</div>
                    <span className="-mr-2">
                      <DelBtn label={"Smazat záznam " + (x.note || "") + " " + kc(x.amount)} onClick={() => delEntry(x)} />
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
          <section>
            <SectionHead title="Po měsících">
              <span className="label">starší než minulý měsíc jen jako součet</span>
            </SectionHead>
            <EarnChart e={e} cur={cur} />
          </section>
        </div>
      </div>
    </div>
  );
}
const TABS = [
  { id: "home", label: "Přehled", short: "Přehled", icon: "LayoutDashboard" },
  { id: "plan", label: "Časová osa", short: "Osa", icon: "CalendarDays" },
  { id: "todo", label: "Co teď dělat", short: "Úkoly", icon: "ListTodo" },
  { id: "notes", label: "Poznámky", short: "Poznámky", icon: "StickyNote" },
  { id: "earn", label: "Výdělky", short: "Výdělky", icon: "Wallet" },
  { id: "shop", label: "Nákupy", short: "Nákupy", icon: "ShoppingBag" },
  { id: "bucket", label: "Bucket list", short: "Cíle", icon: "Target" },
  { id: "notif", label: "Připomínky", short: "Připomínky", icon: "Bell" },
  { id: "resell", label: "Resell", short: "Resell", icon: "Shirt" },
];
// ---------- přehled ----------
const CAT_DOT = { skola: "#3f51b5", osobni: "#a3195b", resell: "#0b7a3e", video: "#c8321f" },
  byUrgency = (a, b) => (a.due || "9999").localeCompare(b.due || "9999") || PRIO[a.prio].rank - PRIO[b.prio].rank,
  dueText = (t) => {
    if (!t.due) return "bez termínu";
    const d = diffDays(t.due);
    return d < 0 ? `po termínu ${-d} ${dny(-d)}` : relDays(d);
  },
  finishTask = (t, setTasks) => {
    setTasks((p) => p.filter((x) => x.id !== t.id));
    toast("Hotovo: " + t.text, () => setTasks((p) => [t, ...p]));
  };
// Skleněná koule: hladina stoupá, jak se událost blíží (plná = dnes).
function Orb({ fill }) {
  const y = 100 - Math.max(0.06, Math.min(1, fill)) * 84;
  return (
    <div className="orb" aria-hidden="true">
      <svg viewBox="0 0 100 100">
        <g className="lv">
          <path className="w1" d={`M0 ${y - 4} q12 -7 25 0 t25 0 t25 0 t25 0 V100 H0z`} />
          <path className="w2" d={`M0 ${y} q12 6 25 0 t25 0 t25 0 t25 0 V100 H0z`} />
        </g>
      </svg>
    </div>
  );
}
// Jeden hlavní úkol přes celou šířku: buď hotovo, nebo odložit o den.
function FocusCard({ task: t, setTasks, left }) {
  const c = TASK_CATS.find((x) => x.id === t.cat) || TASK_CATS[0],
    later = () => {
      const due = addDays(t.due && t.due > TODAY ? t.due : TODAY, 1);
      setTasks((p) => p.map((x) => (x.id === t.id ? { ...x, due } : x)));
      toast("Odloženo na " + fmtShort(due), () => setTasks((p) => p.map((x) => (x.id === t.id ? t : x))));
    };
  return (
    <section className={"focus" + (left > 2 ? " st2" : left > 1 ? " st1" : "")} aria-label="Teď na řadě">
      <div className="card" key={t.id}>
        <div className="fk">
          <span className="flex items-center gap-2">
            <span className="dot" style={{ background: CAT_DOT[c.id] }} />
            {c.label}
          </span>
          <span className={t.due && diffDays(t.due) < 0 ? "late" : ""}>{dueText(t)}</span>
        </div>
        <div className="ft">{t.text}</div>
        <div className="fa">
          <button type="button" className="btn" onClick={later}>
            Odložit o den
          </button>
          <button type="button" className="btn btn-primary" onClick={() => finishTask(t, setTasks)}>
            Hotovo
          </button>
        </div>
      </div>
    </section>
  );
}
function HomeTab({ events, tests, tasks, setTasks, shop, subs, earn, goals, go }) {
  const now = new Date(),
    next = events
      .filter((e) => e.date && diffDays(e.end || e.date) >= 0)
      .sort((a, b) => a.date.localeCompare(b.date))[0],
    c = next && countdown(next),
    nd = next ? Math.max(0, diffDays(next.date)) : 0,
    test = tests.filter((t) => !t.done && t.date && diffDays(t.date) >= 0).sort((a, b) => a.date.localeCompare(b.date)),
    open = tasks.filter((t) => !t.done).sort(byUrgency),
    cart = shop.filter((i) => i.status !== "bought"),
    E = { ...EARN_INIT, ...(earn || {}) },
    cur = ym(TODAY),
    monthSum = (E.entries || []).filter((x) => ym(x.date) === cur).reduce((a, x) => a + (Number(x.amount) || 0), 0),
    bars = Array.from({ length: 6 }, (_, i) => ymAdd(cur, i - 5)).map((k) => earnSum(E, k).total),
    top = Math.max(...bars, 1),
    days = Array.from({ length: 14 }, (_, i) => addDays(TODAY, i)).map((d) => ({
      d,
      n:
        events.filter((e) => e.date && d >= e.date && d <= (e.end && e.end >= e.date ? e.end : e.date)).length +
        tests.filter((t) => !t.done && t.date === d).length +
        open.filter((t) => t.due === d).length,
    })),
    goalsDone = goals.filter((g) => g.status === "done").length,
    goalsOn = goals.filter((g) => g.status === "active").length;
  return (
    <div className="flex flex-col gap-5">
      <PageTitle
        greet
        title={`${greet(now)}, Robine`}
        sub={
          <>
            {todayFinding({ events, tests, tasks })}
            {deviceTZ() !== HOME_TZ ? " Místní čas " + tzCity(deviceTZ()) + "." : ""}
          </>
        }
      />
      <div className="wg">
        <button type="button" className="card w-date" onClick={() => go("plan")} aria-label={"Dnes " + fmtDay(TODAY)}>
          <span className="wt first-up">{now.toLocaleDateString("cs-CZ", { weekday: "long" })}</span>
          <span className="w-num tnum">{now.getDate()}</span>
          <span className="ws">
            {MONTHS_CS[now.getMonth()]} · týden {isoWeek(now)}
          </span>
        </button>
        <button type="button" className="card" onClick={() => go("plan")}>
          {next ? (
            <>
              <span className="w-orb">
                <span className={isNaN(Number(c.big)) ? "w-word" : "w-big tnum"}>{isNaN(Number(c.big)) ? c.big.toLowerCase() : c.big}</span>
                <Orb fill={1 - nd / 45} />
              </span>
              <span className="min-w-0 w-full">
                <span className="wt block w-clip">{next.title}</span>
                <span className="ws block">{c.live && c.note !== "je to tady" ? c.note : nd > 1 ? `za ${nd} ${dny(nd)}` : fmtDay(next.date)}</span>
              </span>
            </>
          ) : (
            <>
              <span className="wt">Odpočet</span>
              <span className="ws">Přidej událost a uvidíš, za kolik dní to je.</span>
            </>
          )}
        </button>
        <section className="card w2 w-tasks">
          <div className="wh">
            <h2>Teď na řadě</h2>
            <button type="button" className="w-link tnum" onClick={() => go("todo")}>
              {open.length > 3 ? `Všech ${open.length}` : "Úkoly"}
            </button>
          </div>
          {open.length === 0 ? (
            <p className="ws">Nic otevřeného. Užij si klid.</p>
          ) : (
            open.slice(0, 3).map((t) => (
              <div key={t.id} className="wr">
                <Check on={!1} onClick={() => finishTask(t, setTasks)} label={"Označit jako hotové: " + t.text} />
                <span className="flex-1 min-w-0">
                  <span className="block font-medium break-words leading-snug">{t.text}</span>
                  <span className="ws" style={t.due && diffDays(t.due) < 0 ? { color: "var(--danger)" } : null}>
                    {dueText(t)}
                  </span>
                </span>
                <span className="dot" style={{ background: CAT_DOT[t.cat] || CAT_DOT.osobni }} />
              </div>
            ))
          )}
        </section>
        <button type="button" className="card" onClick={() => go("earn")}>
          <span className="wt">Výdělky</span>
          <span className="w-spark" aria-hidden="true">
            {bars.map((v, i) => (
              <i key={i} style={{ height: Math.max(9, (v / top) * 100) + "%" }} />
            ))}
          </span>
          <span className="w-mid tnum">{kc(monthSum)}</span>
        </button>
        <button type="button" className="card" onClick={() => go("shop")}>
          <span className="wt">Nákupy</span>
          <span className="w-big tnum">{cart.length}</span>
          <span className="ws tnum">za {kc(cart.reduce((a, i) => a + (Number(i.price) || 0), 0))}</span>
        </button>
        <section className="card w2">
          <div className="wh">
            <h2>Dva týdny dopředu</h2>
          </div>
          <div className="w-days">
            {days.map(({ d, n }) => (
              <span key={d} title={`${fmtDay(d)}: ${n || "nic"}`}>
                <i className={n ? "f" : ""} style={{ height: 12 + Math.min(n, 4) * 15 }} />
                <span className={"tnum" + (d === TODAY ? " t" : "")}>{parse(d).getDate()}</span>
              </span>
            ))}
          </div>
        </section>
        <button type="button" className="card w2 w-row" onClick={() => go("plan")}>
          <span className="wt">Škola</span>
          {test.length ? (
            test.slice(0, 2).map((t) => (
              <span key={t.id} className="wl">
                <span className="min-w-0 flex-1 break-words">{testTitle(t)}</span>
                <b className="tnum">{relDays(diffDays(t.date))}</b>
              </span>
            ))
          ) : (
            <span className="ws">Žádný test na obzoru.</span>
          )}
        </button>
        <button type="button" className="card w2 w-row" onClick={() => go("bucket")}>
          <span className="wl">
            <span className="wt">Bucket list</span>
            <b className="tnum">
              {goalsDone} z {goals.length}
            </b>
          </span>
          <span className="bar block w-full">
            <span style={{ width: (goals.length ? (goalsDone / goals.length) * 100 : 0) + "%" }} />
          </span>
          <span className="ws">{goalsOn ? `${goalsOn} ${plural(goalsOn, "cíl právě řešíš", "cíle právě řešíš", "cílů právě řešíš")}` : "Vyber si cíl, do kterého se pustíš."}</span>
        </button>
      </div>
    </div>
  );
}
// ---------- poznámky ----------
const NOTE_COLORS = [
    ["", "Bez barvy"],
    ["y", "Žlutá"],
    ["g", "Zelená"],
    ["b", "Modrá"],
    ["r", "Růžová"],
  ],
  noteName = (n) => n.title || (n.text || "").trim().split("\n")[0].slice(0, 60) || "Poznámka",
  noteWhen = (ts) => {
    const d = new Date(ts),
      iso = toISO(d),
      n = diffDays(iso);
    return n === 0 ? "dnes " + d.toLocaleTimeString("cs-CZ", { hour: "numeric", minute: "2-digit" }) : n === -1 ? "včera" : fmtDate(iso);
  };
// Ukládá se samo při psaní. Prázdná poznámka po zavření zmizí.
function NoteEditor({ note, setNotes, onClose }) {
  const [n, setN] = useState(note),
    ta = useRef(null),
    empty = !n.title.trim() && !n.text.trim(),
    change = (patch) => {
      const x = { ...n, ...patch, ts: "text" in patch || "title" in patch ? Date.now() : n.ts };
      setN(x);
      (x.title.trim() || x.text.trim()) && setNotes((p) => (p.some((y) => y.id === x.id) ? p.map((y) => (y.id === x.id ? x : y)) : [x, ...p]));
    },
    close = () => {
      empty && setNotes((p) => (p.some((y) => y.id === n.id) ? p.filter((y) => y.id !== n.id) : p));
      onClose();
    };
  useEffect(() => {
    !note.text && !note.title && ta.current && ta.current.focus();
  }, []);
  return (
    <Modal title={note.text || note.title ? "Poznámka" : "Nová poznámka"} onClose={close}>
      <input id="note-title" className="field note-title" placeholder="Nadpis (nepovinný)" aria-label="Nadpis" value={n.title} onChange={(e) => change({ title: e.target.value })} />
      <textarea id="note-text" ref={ta} className="field note-text" placeholder="Piš…" aria-label="Text poznámky" value={n.text} onChange={(e) => change({ text: e.target.value })} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1" role="group" aria-label="Barva">
          {NOTE_COLORS.map(([c, l]) => (
            <button key={c} type="button" className={"note-dot nc-" + (c || "0")} aria-label={l} aria-pressed={n.color === c} onClick={() => change({ color: c })} />
          ))}
        </div>
        <button type="button" className={"chip " + (n.pin ? "chip-solid" : "")} aria-pressed={n.pin} onClick={() => change({ pin: !n.pin })}>
          <Icon name="Pin" size={15} />
          {n.pin ? "Připnuto" : "Připnout"}
        </button>
      </div>
      <div className="flex items-center justify-between gap-3">
        {empty ? (
          <span />
        ) : (
          <DelBtn
            label="Smazat poznámku"
            onClick={() =>
              del(
                { what: "poznámku", name: noteName(n) },
                () => {
                  setNotes((p) => p.filter((y) => y.id !== n.id));
                  onClose();
                },
                () => setNotes((p) => [n, ...p]),
              )
            }
          />
        )}
        <button type="button" className="btn btn-primary" style={{ height: 46, minWidth: 130 }} onClick={close}>
          Hotovo
        </button>
      </div>
    </Modal>
  );
}
function NotesTab({ notes, setNotes }) {
  const [q, setQ] = useState(""),
    [open, setOpen] = useState(null),
    novy = () => setOpen({ id: uid(), title: "", text: "", pin: !1, color: "", ts: Date.now() }),
    list = notes.filter((n) => !q.trim() || norm(n.title + " " + n.text).includes(norm(q.trim()))).sort((a, b) => !!b.pin - !!a.pin || (b.ts || 0) - (a.ts || 0));
  usePlus("notes", novy);
  return (
    <div className="flex flex-col gap-6">
      <PageTitle title="Poznámky" sub={notes.length ? `${notes.length} ${plural(notes.length, "poznámka", "poznámky", "poznámek")}` : "Nápady, kódy, seznamy, cokoliv nechceš zapomenout."}>
        <button type="button" className="btn btn-primary" onClick={novy}>
          <Icon name="Plus" size={15} />
          Nová poznámka
        </button>
      </PageTitle>
      {notes.length > 3 && (
        <label className="search">
          <Icon name="Search" size={15} />
          <input id="note-search" type="search" className="field" placeholder="Hledat v poznámkách" aria-label="Hledat v poznámkách" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      )}
      {!list.length ? (
        <Empty>{notes.length ? "Nic takového tu není. Zkus jiné slovo." : "Zatím prázdno. Klepni na plus a piš, ukládá se to samo."}</Empty>
      ) : (
        <div className="notes">
          {list.map((n) => (
            <button key={n.id} type="button" className={"card note nc-" + (n.color || "0")} onClick={() => setOpen(n)}>
              {n.title && <b>{n.title}</b>}
              {n.text.trim() && <span className="nt">{n.text.trim()}</span>}
              <span className="nw">
                {n.pin && <Icon name="Pin" size={13} />}
                {noteWhen(n.ts)}
              </span>
            </button>
          ))}
        </div>
      )}
      {open && <NoteEditor key={open.id} note={open} setNotes={setNotes} onClose={() => setOpen(null)} />}
    </div>
  );
}
// Přidání z tlačítka plus na Přehledu (výběr) a na Ose (událost nebo test).
function QuickAdd({ start, kinds, onClose, add }) {
  const [k, setK] = useState(start),
    [f, setF] = useState({ text: "", date: "", cat: "skola", subject: "", price: "" }),
    ok = k === "test" ? f.subject && f.date : f.text.trim(),
    save = (e) => {
      e.preventDefault();
      if (!ok) return;
      const id = uid(),
        text = f.text.trim();
      k === "task" && add.task({ id, text, cat: f.cat, due: f.date, prio: "mid", done: !1 });
      k === "test" && add.test({ id, subject: f.subject, topic: text, date: f.date, weight: 10, done: !1 });
      k === "event" && add.event({ id, title: text, date: f.date, icon: "CalendarDays" });
      k === "shop" && add.shop({ id, name: text, cat: "osobni", price: Number(f.price) || 0, must: !1, status: "wait" });
      k === "note" && add.note({ id, title: "", text, pin: !1, color: "", ts: Date.now() });
      onClose();
      toast("Přidáno: " + (k === "test" ? f.subject : text.split("\n")[0].slice(0, 40)));
    };
  return (
    <Modal title="Přidat" onClose={onClose}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <Seg
          value={k}
          onChange={setK}
          options={[
            { id: "task", label: "Úkol" },
            { id: "event", label: "Událost" },
            { id: "test", label: "Test" },
            { id: "shop", label: "Nákup" },
            { id: "note", label: "Poznámka" },
          ].filter((o) => !kinds || kinds.includes(o.id))}
        />
        {k === "test" && (
          <label className="flex flex-col gap-1">
            <span className="label">Předmět</span>
            <select id="q-subject" className="field" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })}>
              <option value="" disabled>
                Vyber předmět…
              </option>
              {PREDMETY.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1">
          <span className="label">{k === "test" ? "Téma (nepovinné)" : k === "note" ? "Text" : "Název"}</span>
          {k === "note" ? (
            <textarea id="q-text" autoFocus rows={5} className="field" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} />
          ) : (
            <input id="q-text" autoFocus className="field" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} />
          )}
        </label>
        <div className={k === "task" ? "grid gap-3 grid-cols-2" : ""}>
          {k === "task" && (
            <label className="flex flex-col gap-1 min-w-0">
              <span className="label">Kategorie</span>
              <select id="q-cat" className="field" value={f.cat} onChange={(e) => setF({ ...f, cat: e.target.value })}>
                {TASK_CATS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {k === "shop" ? (
            <label className="flex flex-col gap-1 min-w-0">
              <span className="label">Cena (Kč)</span>
              <input id="q-price" type="number" min="0" inputMode="numeric" className="field tnum" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} />
            </label>
          ) : k === "note" ? null : (
            <label className="flex flex-col gap-1 min-w-0">
              <span className="label">{k === "task" ? "Termín" : "Datum"}</span>
              <input id="q-date" type="date" className="field" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
            </label>
          )}
        </div>
        <button className="btn btn-primary" style={{ height: 50 }} type="submit" disabled={!ok}>
          Přidat
        </button>
      </form>
    </Modal>
  );
}
function Mark({ sub }) {
  return (
    <div className="mark">
      <span className="mark-glyph" aria-hidden="true">
        R
      </span>
      <span className="min-w-0">
        <span className="mark-name block">Řídicí panel</span>
        {sub && <span className="mark-sub block">{sub}</span>}
      </span>
    </div>
  );
}
function App() {
  useDayRollover();
  const [tabRaw, setTab] = usePersist("tab2", "home"),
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
          ? "home"
          : tabRaw,
    [events, setEvents] = usePersist("events3", initEvents),
    [tests, setTests] = usePersist("tests", []),
    [tasks, setTasks] = usePersist("tasks", SEED_TASKS),
    [shop, setShop] = usePersist("shop", SEED_SHOP),
    [subs, setSubs] = usePersist("subs", []),
    [reminders, setReminders] = usePersist("reminders", []),
    [earn, setEarn] = usePersist("earn", EARN_INIT),
    [notes, setNotes] = usePersist("notes", []),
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
    counts = {
      plan: tests.filter((t) => !t.done && diffDays(t.date) >= 0 && diffDays(t.date) <= 1).length,
      todo: tasks.filter((t) => !t.done && t.due && diffDays(t.due) <= 0).length,
    },
    _typing = useTypingClass(),
    [more, setMore] = useState(!1),
    [quick, setQuick] = useState(!1),
    navTabs = TABS.filter((t) => !rsLoading && (limited ? t.id === "resell" : t.id !== "resell" || canResell)),
    go = (id) => {
      setTab(id);
      window.scrollTo(0, 0);
    };
  // Po přepnutí záložky se sklo (sklo.js) přepočítá na nové prvky.
  useEffect(() => {
    window.LiquidGlassRefraction && window.LiquidGlassRefraction.refresh();
  }, [tab, limited]);
  const navLabel = limited ? "Resell" : "Robin Petrus",
    // Na iPhonu se do spodní lišty vejde 5 položek: Přehled, Osa, Úkoly, Poznámky + „Více“.
    PRIMARY = ["home", "plan", "todo", "notes"],
    // Co přidá plus v které záložce. Přehled má výběr, Osa událost nebo test, ostatní rovnou svůj formulář.
    PLUS = { plan: "Přidat událost nebo test", todo: "Přidat úkol", notes: "Nová poznámka", earn: "Zapsat výdělek", shop: "Přidat nákup", bucket: "Přidat cíl", notif: "Přidat připomínku", resell: "Přidat kus" },
    plusLabel = PLUS[tab] || "Přidat",
    onPlus = () => {
      if (tab === "home" || tab === "plan") return setQuick(!0);
      if (tab === "resell") {
        const b = [...document.querySelectorAll("main button")].find((x) => x.textContent.trim() === "Přidat kus");
        return b ? b.click() : setQuick(!0);
      }
      window.dispatchEvent(new CustomEvent("rp:plus", { detail: tab }));
    },
    over = navTabs.length > 5,
    barTabs = over ? navTabs.filter((t) => PRIMARY.includes(t.id)) : navTabs,
    moreTabs = over ? navTabs.filter((t) => !PRIMARY.includes(t.id)) : [];
  return (
    <div className="shell">
      <aside className="side" aria-label="Navigace" data-refract="1.2" data-refract-blur="12" data-refract-bezel="24">
        <Mark sub={navLabel} />
        {!limited && (
          <nav className="nav">
            {navTabs.map((t) => (
              <button key={t.id} type="button" aria-current={tab === t.id ? "page" : void 0} onClick={() => go(t.id)}>
                <Icon name={t.icon} size={17} />
                {t.label}
                {counts[t.id] > 0 && <span className="count" title={t.id === "plan" ? "Testy dnes a zítra" : "Úkoly na dnes a po termínu"}>{counts[t.id]}</span>}
              </button>
            ))}
          </nav>
        )}
        {!limited && (
          <button type="button" className="btn btn-primary side-add" onClick={onPlus}>
            <Icon name="Plus" size={16} />
            {tab === "plan" ? "Přidat" : plusLabel}
          </button>
        )}
        <div className="side-foot">
          <div className="text-[12px] text-muted px-1">
            {new Date().toLocaleDateString("cs-CZ", { weekday: "long", day: "numeric", month: "long" })}
          </div>
          <SyncChip onClick={() => setPanel(!0)} />
        </div>
      </aside>
      <header className="topbar gutter">
        <div className="topbar-in">
          <Mark />
          <SyncChip onClick={() => setPanel(!0)} compact />
        </div>
      </header>
      <main className="sheet">
        <div className="page gutter" key={tab}>
          {tab === "home" && <HomeTab events={events} tests={tests} tasks={tasks} setTasks={setTasks} shop={shop} subs={subs} earn={earn} goals={goals} go={go} />}
          {tab === "plan" && <PlanTab events={events} setEvents={setEvents} tests={tests} setTests={setTests} tasks={tasks} />}
          {tab === "todo" && <TodoTab tasks={tasks} setTasks={setTasks} />}
          {tab === "notes" && <NotesTab notes={notes} setNotes={setNotes} />}
          {tab === "earn" && <EarnTab earn={earn} setEarn={setEarn} />}
          {tab === "shop" && <ShopTab shop={shop} setShop={setShop} subs={subs} setSubs={setSubs} />}
          {tab === "bucket" && <BucketTab goals={goals} setGoals={setGoals} />}
          {tab === "resell" && (
            <>
              <div className="mb-6">
                <PageTitle title="Resell" sub="Oblečení na prodej přes Vinted a Facebook." />
              </div>
              <window.RPResell.ResellTab client={Sync.client} user={rsUser} role={rsRole} onLogin={() => setPanel(!0)} />
            </>
          )}
          {rsLoading && <p className="text-muted">Ověřuji přístup…</p>}
          {tab === "notif" && (
            <NotifTab
              reminders={reminders}
              setReminders={setReminders}
              people={people}
              setPeople={setPeople}
              watchers={watchers}
              setWatchers={setWatchers}
              ns={ns}
              setNs={setNs}
              icsUrl={icsUrl}
              setIcsUrl={setIcsUrl}
            />
          )}
        </div>
      </main>
      {!limited && navTabs.length > 1 && (
        <div className="dock">
        <nav className="tabbar" aria-label="Záložky" data-refract="1.4" data-refract-blur="9" data-refract-bezel="22">
          {barTabs.map((t) => (
            <button key={t.id} type="button" aria-current={tab === t.id ? "page" : void 0} onClick={() => go(t.id)}>
              <span className="tb-ico">
                <Icon name={t.icon} size={19} />
              </span>
              {t.short}
              {counts[t.id] > 0 && <span className="tb-badge">{counts[t.id]}</span>}
            </button>
          ))}
          {moreTabs.length > 0 && (
            <button type="button" aria-current={moreTabs.some((t) => t.id === tab) ? "page" : void 0} aria-expanded={more} onClick={() => setMore(!more)}>
              <span className="tb-ico">
                <Icon name="LayoutGrid" size={19} />
              </span>
              {moreTabs.find((t) => t.id === tab)?.short || "Více"}
            </button>
          )}
        </nav>
        <button type="button" className="fab" aria-label={plusLabel} onClick={onPlus}>
          <Icon name="Plus" size={25} />
        </button>
        </div>
      )}
      {more && (
        <div className="scrim" onClick={() => setMore(!1)}>
          <div className="dialog" style={{ padding: 10, marginBottom: 84 }} role="dialog" aria-label="Další záložky" onClick={(e) => e.stopPropagation()}>
            <div className="flex flex-col">
              {moreTabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={"flex items-center gap-3 rounded-2xl px-4 text-left text-[16px] font-medium " + (tab === t.id ? "bg-panel2" : "")}
                  style={{ height: 54 }}
                  onClick={() => {
                    setMore(!1);
                    go(t.id);
                  }}
                >
                  <Icon name={t.icon} size={19} />
                  {t.label}
                  {counts[t.id] > 0 && <span className="ml-auto label tnum">{counts[t.id]}</span>}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      <ToastHost />
      <ConfirmHost />
      {quick && (
        <QuickAdd
          start={tab === "plan" ? "event" : "task"}
          kinds={tab === "plan" ? ["event", "test"] : null}
          onClose={() => setQuick(!1)}
          add={{
            task: (x) => setTasks((p) => [x, ...p]),
            test: (x) => setTests((p) => [...p, x]),
            event: (x) => setEvents((p) => [...p, x]),
            shop: (x) => setShop((p) => [...p, x]),
            note: (x) => setNotes((p) => [x, ...p]),
          }}
        />
      )}
      {panel && (
        <Modal title="Účet a nastavení" onClose={() => setPanel(!1)}>
          <AccountPanel />
          <div className="border-t border-line pt-4">
            <ThemePicker />
          </div>
          {!limited && (
            <div className="border-t border-line pt-4">
              <DataBackup allowImport={!0} />
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(App, null));
