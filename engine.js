/* ================================================================
   CHRISTMAS HUNT — shared engine (used by player + host pages)
   You shouldn't need to edit this file.
   ================================================================ */
firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();
const storage = firebase.storage();
const FV = firebase.firestore.FieldValue;

// every collection and the upload folder start with HUNT.dataPrefix, so this hunt's data stays apart from other hunts in the same project
const PFX = HUNT.dataPrefix || "";
const COL = Object.fromEntries(["state", "teams", "uploads", "chat", "events", "locations", "votes", "awards"].map(k => [k, PFX + k]));
const UPLOAD_DIR = PFX + "uploads";
const stateRef = db.collection(COL.state).doc("main");

/* ---------- helpers ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const slug = s => String(s).toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
const fmt = s => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
// saved settings get the hunt's prefix: the Halloween hunt lives on the same site, so its keys would collide
const store = {
  get(k) { try { return localStorage.getItem(PFX + k) || ""; } catch { return ""; } },
  set(k, v) { try { v ? localStorage.setItem(PFX + k, v) : localStorage.removeItem(PFX + k); } catch {} }
};

/* Item lookup for the fixed list */
const ITEMS = {};
CATEGORIES.forEach(c => c.items.forEach((it, i) => {
  const o = typeof it === "string" ? { name: it } : it, id = `${c.key}-${i}`;
  ITEMS[id] = { id, name: o.name, icon: o.icon || c.icon, hint: o.hint || "", cat: c.key, pts: o.pts ?? c.pts, video: !!o.video };
}));
const ITEM_TOTAL = Object.keys(ITEMS).length;
const GT = Object.assign({ pts: 2, seconds: 15, ready: 3, cooldownMinutes: 10 }, HUNT.snowball || {});   // Snowball Fight settings

/* Live leaderboard rows (shared by player + host) */
function boardHTML(teams, myId, prev = {}) {
  if (!teams.length) return `<div class="small">No teams yet…</div>`;
  return `<div class="lb-head"><span>#</span><span>Team</span><span>Found</span><span>Pts</span></div>` + teams.map((t, i) => {
    const found = (t.done || []).filter(id => ITEMS[id]).length, bump = prev[t.id] !== undefined && prev[t.id] !== t.points;
    return `<div class="row lb ${t.id === myId ? "me" : ""} ${i < 3 ? "top" + (i + 1) : ""} ${bump ? "bump" : ""}">
      <span class="rk">${["🥇", "🥈", "🥉"][i] || "#" + (i + 1)}</span>
      <span class="nm">${esc(t.name)}<small>${(t.members || []).length} player${(t.members || []).length === 1 ? "" : "s"}</small></span>
      <span class="fd">${ITEM_TOTAL ? `${found}<small>/${ITEM_TOTAL}</small>` : "–"}</span><span class="pt">${t.points || 0}</span></div>`;
  }).join("");
}
const CAT = Object.fromEntries(CATEGORIES.map(c => [c.key, c]));
const EVENT_DEFS = Object.fromEntries(EVENTS.map(e => [e.id, e]));

/* ---------- hunt clock ---------- */
function elapsedSec(state) {
  if (!state?.startTime) return 0;
  return Math.floor((Date.now() - state.startTime.toDate().getTime()) / 1000);
}
function secondsLeft(state) {
  if (!state?.startTime) return state?.duration ?? HUNT.defaultMinutes * 60;
  return Math.max(0, state.duration - elapsedSec(state));
}
function phase(state) {
  const st = state?.status || "waiting";
  if (st === "running" && state.startTime && secondsLeft(state) <= 0) return "ended";
  return st;
}
function makeSchedule(durationSec) {
  const sched = {};
  EVENTS.forEach(e => {
    const [a, b] = e.window || [0.1, 0.9];
    sched[e.id] = Math.round(durationSec * (a + Math.random() * (b - a)));
  });
  return sched;
}

/* ---------- live events ---------- */
// Fires an event exactly once, no matter how many phones try at the same moment.
async function fireEvent(def) {
  const evRef = db.collection(COL.events).doc(def.id);
  const needsTeams = def.type === "points" || def.type === "steal";
  const teamIds = needsTeams ? (await db.collection(COL.teams).get()).docs.map(d => d.id) : [];

  return db.runTransaction(async tx => {
    const ev = await tx.get(evRef);
    if (ev.exists) return false;

    const snaps = await Promise.all(teamIds.map(id => tx.get(db.collection(COL.teams).doc(id))));
    const teams = snaps.filter(s => s.exists).map(s => ({ id: s.id, ref: s.ref, ...s.data() }))
      .sort((x, y) => (y.points || 0) - (x.points || 0));
    const pick = w => w === "leader" ? teams[0] : w === "last" ? teams[teams.length - 1]
      : String(w).startsWith("team:") ? teams.find(t => t.id === w.slice(5)) : null;
    let result = "";

    if (def.type === "points" && teams.length) {
      const targets = def.target === "all" ? teams : [pick(def.target)].filter(Boolean);
      targets.forEach(t => {
        const change = Math.max(def.pts, -(t.points || 0)); // never below 0
        tx.update(t.ref, { points: FV.increment(change) });
      });
      result = targets.map(t => `${t.name} ${def.pts >= 0 ? "+" : ""}${def.pts}`).join(", ");
    }
    if (def.type === "steal" && teams.length > 1) {
      const from = pick(def.from), to = pick(def.to);
      if (from && to && from.id !== to.id) {
        const amt = Math.min(def.pts, from.points || 0);
        tx.update(from.ref, { points: FV.increment(-amt) });
        tx.update(to.ref, { points: FV.increment(amt) });
        result = `${from.name} −${amt} → ${to.name} +${amt}`;
      }
    }

    const doc = {
      defId: def.id, type: def.type, title: def.title || "", text: def.text || "",
      result, firedAt: FV.serverTimestamp(), firedAtMs: Date.now()
    };
    if (def.type === "bonus") {
      Object.assign(doc, { task: def.task, pts: def.pts, firstOnly: !!def.firstOnly,
        expiresAtMs: Date.now() + (def.minutes || 5) * 60000, claimedBy: null });
    }
    tx.set(evRef, doc);
    tx.set(db.collection(COL.chat).doc(), {
      kind: "event", name: def.title || "Event",
      text: [def.text, def.task ? `Task: ${def.task} (${def.pts} pts)` : "", result].filter(Boolean).join(" · "),
      createdAt: FV.serverTimestamp()
    });
    return true;
  });
}

// Every open page runs this; whoever gets there first fires the event.
function startAutoEvents(getState, getFired) {
  if (HUNT.autoEvents === false) return;
  const tried = new Set();
  setInterval(() => {
    const s = getState();
    if (phase(s) !== "running" || !s.schedule || !s.startTime) return;
    const el = elapsedSec(s), fired = getFired();
    Object.entries(s.schedule).forEach(([id, at]) => {
      if (el >= at && !fired.has(id) && !tried.has(id) && EVENT_DEFS[id]) {
        tried.add(id);
        setTimeout(() => fireEvent(EVENT_DEFS[id]).catch(e => { console.warn("event", e); tried.delete(id); }),
          Math.random() * 2500);
      }
    });
  }, 1000);
}

/* ---------- chat ---------- */
function sendChat(name, team, text, kind = "user") {
  text = String(text || "").trim().slice(0, 500);
  if (!text) return Promise.resolve();
  return db.collection(COL.chat).add({ kind, name: name.slice(0, 40), team: team || "", text, createdAt: FV.serverTimestamp() });
}
function listenChat(cb) {
  return db.collection(COL.chat).orderBy("createdAt").limitToLast(200)
    .onSnapshot(s => cb(s.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }))), e => console.warn("chat", e));
}
function chatHTML(m, me) {
  const t = m.createdAt?.toDate ? m.createdAt.toDate().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
  if (m.kind === "event") return `<div class="msg ev"><b>${esc(m.name)}</b><div>${esc(m.text)}</div></div>`;
  if (m.kind === "feed") return `<div class="msg feed">${esc(m.text)}</div>`;
  const mine = me && m.name === me.name && m.team === me.team;
  return `<div class="msg ${m.kind === "host" ? "host" : ""} ${mine ? "mine" : ""}">
    <div class="who">${esc(m.name)}${m.team ? ` <span>· ${esc(m.team)}</span>` : ""}<i>${t}</i></div>
    <div>${esc(m.text)}</div></div>`;
}

/* ---------- lofi Christmas sound engine (no audio files needed) ---------- */
const SOUND = (() => {
  let ctx, master, verbIn, delayIn, NB;
  let muted = store.get("muted") === "1";
  function init() {
    if (ctx) { if (ctx.state === "suspended" && ctx.resume) { try { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch {} } return ctx; }
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    master = ctx.createGain(); master.gain.value = muted ? 0 : .85;
    const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = .001; lim.release.value = .1;
    master.connect(comp).connect(lim).connect(ctx.destination);
    // warm room reverb
    const verb = ctx.createConvolver(), len = Math.floor(ctx.sampleRate * 2.6), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    verb.buffer = ir; verbIn = ctx.createGain(); const vLp = ctx.createBiquadFilter(), vOut = ctx.createGain();
    vLp.type = "lowpass"; vLp.frequency.value = 5200; vOut.gain.value = .42;
    verbIn.connect(verb).connect(vLp).connect(vOut).connect(master);
    // tape echo
    const dl = ctx.createDelay(1.5), fb = ctx.createGain(), lp = ctx.createBiquadFilter(), dOut = ctx.createGain();
    dl.delayTime.value = .32; fb.gain.value = .34; lp.type = "lowpass"; lp.frequency.value = 2400; dOut.gain.value = .3;
    delayIn = ctx.createGain(); delayIn.connect(dl); dl.connect(lp).connect(fb).connect(dl); lp.connect(dOut).connect(master);
    // one shared 4-second noise buffer, reused by every noise hit
    NB = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const nd = NB.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    return ctx;
  }
  const T = () => ctx.currentTime;
  function out(node, { verb = .3, delay = 0, bus } = {}) {
    node.connect(bus || master);
    if (verb) { const g = ctx.createGain(); g.gain.value = verb; node.connect(g).connect(verbIn); }
    if (delay) { const g = ctx.createGain(); g.gain.value = delay; node.connect(g).connect(delayIn); }
  }
  // one synth voice: detuned oscillators -> lowpass with envelope -> amp envelope
  function synth({ f, at = 0, dur = .3, type = "sawtooth", vol = .15, detune = 9, voices = 2, cut = 2400, cutEnd, q = 4,
                   a = .005, r, glide, verb, delay, t0, bus }) {
    const t = (t0 ?? T()) + at, rel = r ?? dur * .8;
    const filt = ctx.createBiquadFilter(); filt.type = "lowpass"; filt.Q.value = q;
    filt.frequency.setValueAtTime(cut, t); if (cutEnd) filt.frequency.exponentialRampToValueAtTime(cutEnd, t + dur);
    const amp = ctx.createGain(); amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(vol, t + a);
    amp.gain.setValueAtTime(vol, t + Math.max(a, dur - rel)); amp.gain.exponentialRampToValueAtTime(.0001, t + dur);
    for (let i = 0; i < voices; i++) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
      if (glide) o.frequency.exponentialRampToValueAtTime(glide, t + dur);
      o.detune.value = voices > 1 ? (i - (voices - 1) / 2) * detune * 2 : 0;
      o.connect(filt); o.start(t); o.stop(t + dur + .05);
    }
    filt.connect(amp); out(amp, { verb, delay, bus });
  }
  function noise({ at = 0, dur = .5, vol = .2, type = "bandpass", f = 1200, fEnd, q = 1, a = .01, verb = .3, t0, bus }) {
    const t = (t0 ?? T()) + at, src = ctx.createBufferSource(); src.buffer = NB;
    const filt = ctx.createBiquadFilter(); filt.type = type; filt.Q.value = q; filt.frequency.setValueAtTime(f, t);
    if (fEnd) filt.frequency.exponentialRampToValueAtTime(fEnd, t + dur);
    const amp = ctx.createGain(); amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(vol, t + a); amp.gain.exponentialRampToValueAtTime(.0001, t + dur);
    src.connect(filt).connect(amp); out(amp, { verb, bus });
    src.start(t, Math.random() * Math.max(0, 3.8 - dur)); src.stop(t + dur + .05);
  }
  // struck tones (glockenspiel, music box, electric piano): sine partials that each fade on their own
  const GLOCK = [[1, 1, 1], [2.76, .3, .3], [5.4, .1, .13], [8.93, .04, .07]];
  const BOX = [[1, 1, 1], [3, .13, .3], [4.16, .07, .16]];
  const EP = [[1, 1, 1], [2, .15, .55], [3, .045, .25], [7.1, .06, .05]];
  function bell({ f, at = 0, t0, dur = 1.2, vol = .1, parts = GLOCK, cut = 9000, a = .002, verb = .25, delay = 0, bus }) {
    const t = (t0 ?? T()) + at, filt = ctx.createBiquadFilter(); filt.type = "lowpass"; filt.frequency.value = cut; filt.Q.value = .5;
    for (const [ratio, g, k] of parts) {
      const fr = f * ratio; if (fr > 15000) continue;
      const o = ctx.createOscillator(), amp = ctx.createGain(), d = Math.max(.03, dur * k);
      o.type = "sine"; o.frequency.setValueAtTime(fr, t);
      amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(vol * g, t + a); amp.gain.exponentialRampToValueAtTime(.0001, t + a + d);
      o.connect(amp).connect(filt); o.start(t); o.stop(t + a + d + .05);
    }
    out(filt, { verb, delay, bus });
  }
  // sleigh bells: a quick cluster of tiny metallic jingles
  function jingle({ at = 0, t0, vol = .1, n = 6, spread = .05, verb = .15, bus }) {
    const t = (t0 ?? T()) + at;
    for (let i = 0; i < n; i++) {
      const tt = t + Math.random() * spread, v = vol * (.45 + Math.random() * .55);
      noise({ t0: tt, dur: .05 + Math.random() * .08, vol: v, type: "highpass", f: 6500 + Math.random() * 2500, q: .7, a: .001, verb, bus });
      bell({ f: 3600 + Math.random() * 3600, t0: tt, dur: .14, vol: v * .14, parts: [[1, 1, 1], [1.41, .6, .7]], verb, bus });
    }
  }
  const N = n => 440 * Math.pow(2, (n - 69) / 12);   // MIDI note -> Hz
  const play = fn => { if (muted) return; try { init(); fn(); } catch (e) { console.warn("sound", e); } };

  // ---------- lofi Christmas soundtrack ----------
  // Public-domain carol melodies (Jingle Bells, 1857; Deck the Halls, traditional Welsh) in an original lofi arrangement, no vinyl crackle.
  let mBus, mPlaying = false, mTimer = null, mNext = 0, mStep = 0, mHeld = false;
  const BPM = 76, S16 = 60 / BPM / 4;
  const V = {                        // [bass root, rootless electric-piano voicing]
    C9: [36, [52, 55, 59, 62]], C69: [36, [52, 55, 57, 62]], Am9: [33, [55, 59, 60, 64]], Dm9: [38, [53, 57, 60, 64]],
    G13: [43, [53, 57, 59, 64]], G9s: [43, [53, 57, 60, 62]], F9: [41, [55, 57, 60, 64]], Fm6: [41, [53, 56, 60, 62]],
    Em7: [40, [55, 59, 62, 64]], A7b9: [33, [55, 58, 61, 65]], D9: [38, [54, 57, 60, 64]]
  };
  const midi = s => { const m = /^([A-G])([#b]?)(\d)$/.exec(s); return 12 * (+m[3] + 1) + { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0); };
  // melody: "note:length-in-eighths", bars split by "|" (for reading only)
  function mel(str) {
    const m = {}; let s = 0;
    str.split(/\s+/).filter(x => x && x !== "|").forEach(tok => { const [n, d] = tok.split(":"), len = +d * 2; if (n !== "r") m[s] = [midi(n), len]; s += len; });
    return m;
  }
  const bars = str => str.split("|").map(b => b.trim().split(/\s+/));
  const SEC = {
    intro: { ch: bars("C9 | Am9 | Dm9 | G13"), vamp: true, drums: false },
    verse: { lead: ["box", "ep"],
      ch: bars("C9 | C9 | C9 | F9 | F9 | G13 | G13 | C9 A7b9 | C9 | Am9 | Dm9 | F9 | F9 | G13 | Dm9 G13 | C69"),
      mel: mel(`G3:2 E4:2 D4:2 C4:2 | G3:6 G3:1 G3:1 | G3:2 E4:2 D4:2 C4:2 | A3:8 | A3:2 F4:2 E4:2 D4:2 | B3:8 | G4:2 G4:2 F4:2 D4:2 | E4:8 |
                G3:2 E4:2 D4:2 C4:2 | G3:6 G3:1 G3:1 | G3:2 E4:2 D4:2 C4:2 | A3:6 A3:2 | A3:2 F4:2 E4:2 D4:2 | G4:2 G4:2 G4:2 G4:2 | A4:2 G4:2 F4:2 D4:2 | C4:6 r:2`) },
    chorus: { lead: ["ep", "box"],
      ch: bars("C9 | Am9 | Dm9 G9s | C9 A7b9 | F9 | F9 A7b9 | D9 | G13 | C9 | Am9 | Dm9 G9s | C9 A7b9 | F9 | Em7 A7b9 | Dm9 G13 | C69"),
      mel: mel(`E4:2 E4:2 E4:4 | E4:2 E4:2 E4:4 | E4:2 G4:2 C4:3 D4:1 | E4:8 | F4:2 F4:2 F4:3 F4:1 | F4:2 E4:2 E4:2 E4:1 E4:1 | E4:2 D4:2 D4:2 E4:2 | D4:4 G4:4 |
                E4:2 E4:2 E4:4 | E4:2 E4:2 E4:4 | E4:2 G4:2 C4:3 D4:1 | E4:8 | F4:2 F4:2 F4:2 F4:2 | F4:2 E4:2 E4:2 E4:1 E4:1 | G4:2 G4:2 F4:2 D4:2 | C4:6 r:2`) },
    inter: { ch: bars("F9 | Em7 A7b9 | Dm9 | G13"), vamp: true },
    deck: { lead: ["glock", "box"],
      ch: bars("C9 | F9 | Dm9 G13 | C69 | Am9 | F9 | Dm9 G13 | C69 | Dm9 | Am9 | D9 | G13 | C9 | F9 | F9 Fm6 | G13 C69"),
      mel: mel(`G4:3 F4:1 E4:2 D4:2 | C4:2 D4:2 E4:2 C4:2 | D4:1 E4:1 F4:1 D4:1 E4:3 D4:1 | C4:2 B3:2 C4:4 |
                G4:3 F4:1 E4:2 D4:2 | C4:2 D4:2 E4:2 C4:2 | D4:1 E4:1 F4:1 D4:1 E4:3 D4:1 | C4:2 B3:2 C4:4 |
                D4:3 E4:1 F4:2 D4:2 | E4:3 F4:1 G4:2 D4:2 | E4:1 F#4:1 G4:2 A4:1 B4:1 C5:2 | B4:2 A4:2 G4:4 |
                G4:3 F4:1 E4:2 D4:2 | C4:2 D4:2 E4:2 C4:2 | A4:1 A4:1 A4:1 A4:1 G4:3 F4:1 | E4:2 D4:2 C4:4`) },
    outro: { ch: bars("F9 | Fm6 | C9 | G13"), vamp: true }
  };
  const FIRST = ["intro", "verse", "chorus", "inter", "deck", "outro"], LOOP = FIRST.slice(1);
  const lay = list => list.flatMap(k => SEC[k].ch.map((_, b) => ({ sec: k, b })));
  const FIRST_BARS = lay(FIRST), LOOP_BARS = lay(LOOP);
  function songAt(bar) {
    if (bar < FIRST_BARS.length) return { ...FIRST_BARS[bar], pass: 0 };
    const k = bar - FIRST_BARS.length;
    return { ...LOOP_BARS[k % LOOP_BARS.length], pass: 1 + Math.floor(k / LOOP_BARS.length) };
  }
  function lead(kind, n, t, len) {
    const dur = Math.max(.7, len * S16 + .5), bus = mBus;
    if (kind === "ep") bell({ f: N(n + 12), t0: t, dur: dur + .6, vol: .21, parts: EP, cut: 3400, verb: 0, delay: .12, bus });
    else if (kind === "glock") bell({ f: N(n + 12), t0: t, dur: 1.4, vol: .17, parts: GLOCK, verb: 0, delay: .2, bus });
    else bell({ f: N(n + 12), t0: t, dur: 1.1, vol: .2, parts: BOX, verb: 0, delay: .18, bus });
  }
  function mInit() {
    if (mBus) return;
    mBus = ctx.createGain(); mBus.gain.value = 0;
    // tape wobble: a tiny, slowly swaying delay bends the pitch like a worn cassette
    const wob = ctx.createDelay(.1), lfo = ctx.createOscillator(), depth = ctx.createGain();
    wob.delayTime.value = .014; lfo.frequency.value = .45; depth.gain.value = .0014; lfo.connect(depth).connect(wob.delayTime); lfo.start();
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 3600; lp.Q.value = .5;
    const send = ctx.createGain(); send.gain.value = .3;
    mBus.connect(wob).connect(lp).connect(master); lp.connect(send).connect(verbIn);
  }
  function mPlayStep(s, t0) {
    const bar = Math.floor(s / 16), pos = s % 16, { sec, b, pass } = songAt(bar), S = SEC[sec], bus = mBus;
    const t = t0 + (pos % 4 === 2 ? S16 * .3 : 0);                // lazy swing on the off-beats
    const inBar = S.ch[b], two = inBar.length > 1, ch = V[inBar[two && pos >= 8 ? 1 : 0]];
    const change = pos === 0 || (two && pos === 8), len = (two ? 8 : 16) * S16;
    if (change) {
      ch[1].forEach((n, i) => bell({ f: N(n), t0: t0 + i * .016, dur: len + 1, vol: .04, parts: EP, cut: 2400, verb: 0, bus }));   // strummed e-piano
      ch[1].forEach(n => synth({ f: N(n), t0, dur: len + .4, type: "triangle", vol: .011, voices: 2, detune: 8, cut: 900, a: .5, r: .7, bus, verb: 0 }));   // soft pad
      synth({ f: N(ch[0]), t0, dur: S16 * (two ? 5 : 7), type: "triangle", vol: .26, voices: 1, cut: 420, a: .01, r: .5, bus, verb: 0 });
    }
    if (!two && pos === 6) ch[1].forEach((n, i) => bell({ f: N(n), t0: t + i * .012, dur: .55, vol: .02, parts: EP, cut: 1900, verb: 0, bus }));
    if (!two && pos === 10) synth({ f: N(ch[0] + (b % 2 ? 7 : 12)), t0: t, dur: S16 * 3, type: "triangle", vol: .16, voices: 1, cut: 420, bus, verb: 0 });
    const drums = S.drums !== false || pass > 0;
    if (drums) {
      if (pos === 0 || pos === 10 || (pos === 7 && b % 2)) synth({ f: 112, glide: 42, t0: t, dur: .32, type: "sine", vol: .42, voices: 1, cut: 800, a: .002, r: .3, bus, verb: 0 });
      if (pos === 4 || pos === 12) {
        noise({ t0: t, dur: .17, vol: .15, type: "bandpass", f: 1800, q: .7, a: .002, bus, verb: 0 });
        synth({ f: 210, glide: 160, t0: t, dur: .09, type: "triangle", vol: .07, voices: 1, bus, verb: 0 });
      }
      if (pos % 2 === 0) noise({ t0: t, dur: .03, vol: pos % 4 ? .02 : .032, type: "highpass", f: 8000, a: .001, bus, verb: 0 });
    }
    if (pos % 2 === 0 && (drums || pos % 4 === 2))                     // sleigh bells shaking on the eighths
      jingle({ t0: t, vol: pos % 4 ? .045 : .026, n: 3, spread: .03, verb: 0, bus });
    if (S.mel) { const nt = S.mel[b * 16 + pos]; if (nt) lead(S.lead[pass % 2], nt[0], t, nt[1]); }
    if (S.vamp && b % 2 === 1 && pos === 8) {                        // little music-box answer in the vamps
      const top = [...ch[1]].sort((x, y) => y - x).slice(0, 3);
      top.forEach((n, i) => bell({ f: N(n + 12), t0: t + i * S16 * 2, dur: 1, vol: .05, parts: BOX, verb: 0, delay: .3, bus }));
    }
  }
  function mSchedule() {
    if (mNext < ctx.currentTime - .3) mNext = ctx.currentTime + .05;   // tab was asleep: skip ahead
    while (mNext < ctx.currentTime + .3) { mPlayStep(mStep, mNext); mStep++; mNext += S16; }
  }
  function fadeTo(v, sec) {
    const t = ctx.currentTime; mBus.gain.cancelScheduledValues(t); mBus.gain.setValueAtTime(mBus.gain.value, t); mBus.gain.linearRampToValueAtTime(v, t + sec);
  }
  const music = {
    get playing() { return mPlaying; },
    start() {
      if (mPlaying) return; init(); mInit(); mPlaying = true; mStep = 0; mNext = ctx.currentTime + .1;
      fadeTo(mHeld ? .1 : .9, 3); mTimer = setInterval(mSchedule, 60); mSchedule();
    },
    stop(fade = 1.5) {
      if (!mPlaying) return; mPlaying = false; clearInterval(mTimer); fadeTo(0, fade);
    },
    duck(sec = 3) {
      if (!mPlaying) return; const t = ctx.currentTime;
      mBus.gain.cancelScheduledValues(t); mBus.gain.setValueAtTime(mBus.gain.value, t);
      mBus.gain.linearRampToValueAtTime(.2, t + .2); mBus.gain.setValueAtTime(.2, t + sec); mBus.gain.linearRampToValueAtTime(.9, t + sec + 1.5);
    },
    // for offline previews: schedule N steps immediately
    prerender(steps, from = 0) { init(); mInit(); mBus.gain.value = .9; for (let i = 0; i < steps; i++) mPlayStep(from + i, .1 + i * S16); return .1 + steps * S16; }
  };

  // ---------- finale: Carol of the Bells (Leontovych's "Shchedryk", 1914, public domain), original arrangement ----------
  // 3/4 at 160 bpm, six eighth-note steps a bar. It builds every 4 bars during the countdown, then the
  // reveal "drops" into a full version with drums and sleigh bells.
  let fBus, fPlaying = false, fTimer = null, fNext = 0, fStep = 0, fT0 = 0, fDrums = false;
  const F16 = 60 / 160 / 2;                                            // one step = an eighth note
  const FOST = [[70, 2], null, [69, 1], [70, 1], [67, 2], null];      // B♭ A B♭ G: the famous four-note ostinato (note, length in steps)
  const FTHIRD = { 70: 74, 69: 72, 67: 70 };                           // the same figure a third higher (D C D B♭)
  const FBASS = [43, 41, 39, 38];                                      // G F E♭ D: the falling bass, one note a bar
  const FPAD = [[55, 58, 62], [53, 58, 62], [51, 55, 58], [50, 57, 62]];
  const FTOLL = [79, 77, 75, 74];                                      // high "ding… dong…" bells on each downbeat
  function fInit() {
    if (fBus) return;
    fBus = ctx.createGain(); fBus.gain.value = 0;
    const send = ctx.createGain(); send.gain.value = .35;
    fBus.connect(master); fBus.connect(send).connect(verbIn);
  }
  function fPlayStep(s, t) {
    const bar = Math.floor(s / 6), pos = s % 6, b4 = bar % 4, bus = fBus;
    const sec = fDrums ? 4 : Math.min(3, Math.floor(bar / 4));          // 0-3: a new layer every 4 bars · 4: after the reveal
    const open = fDrums ? 1 : Math.min(1, Math.max(0, (t - fT0) / 16)); // the sound slowly brightens = rising tension
    const o = FOST[pos];
    if (o) {
      const [n, len] = o, d = len * F16;
      bell({ f: N(n + 12), t0: t, dur: 1, vol: .075 + open * .035, parts: GLOCK, bus, verb: 0, delay: .15 });                       // glockenspiel
      synth({ f: N(n), t0: t, dur: d * .95, type: "triangle", vol: .05 + open * .035, voices: 2, detune: 5, cut: 1300 + open * 3200, q: 2, a: .004, r: d * .6, bus, verb: 0 }); // plucked strings
      if (sec >= 2) synth({ f: N(FTHIRD[n]), t0: t, dur: d * .95, type: "sawtooth", vol: .028 + open * .02, voices: 2, detune: 6, cut: 900 + open * 2600, q: 3, a: .006, r: d * .6, bus, verb: 0 });
      if (sec >= 3) bell({ f: N(n + 24), t0: t, dur: .7, vol: .03 + (fDrums ? .02 : 0), parts: GLOCK, bus, verb: 0, delay: .25 });    // octave sparkle
    }
    if (pos === 0) {
      if (sec >= 1) {
        synth({ f: N(FBASS[b4]), t0: t, dur: F16 * 6, type: "sawtooth", vol: .11, voices: 2, detune: 8, cut: 320 + open * 700, q: 4, a: .008, r: .35, bus, verb: 0 });
        synth({ f: N(FBASS[b4] - 12), t0: t, dur: F16 * 6, type: "sine", vol: .16, voices: 1, a: .01, r: .3, bus, verb: 0 });
        FPAD[b4].forEach(n => synth({ f: N(n), t0: t, dur: F16 * 6 + .35, vol: .014 + open * .012, voices: 3, detune: 12, cut: 900 + open * 1800, a: .25, r: .8, bus, verb: 0 }));
      }
      if (sec >= 2) bell({ f: N(FTOLL[b4]), t0: t, dur: 2.4, vol: .05 + open * .04, parts: GLOCK, bus, verb: 0, delay: .3 });
      synth({ f: 62, glide: 40, t0: t, dur: .45, type: "sine", vol: fDrums ? .48 : .26 + open * .14, voices: 1, a: .002, r: .4, bus, verb: 0 });   // heartbeat kick
    }
    if (!fDrums && sec >= 3 && pos === 4) synth({ f: 58, glide: 40, t0: t, dur: .3, type: "sine", vol: .2, voices: 1, a: .002, r: .25, bus, verb: 0 });
    if (fDrums) {
      if (pos === 3) synth({ f: 60, glide: 40, t0: t, dur: .35, type: "sine", vol: .4, voices: 1, a: .002, r: .3, bus, verb: 0 });
      if (pos === 2 || pos === 4) noise({ t0: t, dur: .22, vol: pos === 4 ? .22 : .14, type: "bandpass", f: 1800, q: .7, a: .002, bus, verb: 0 });   // snare
      jingle({ t0: t, vol: pos % 2 ? .035 : .06, n: 3, spread: .025, verb: 0, bus });                                                                  // sleigh bells every eighth
    }
  }
  function fSchedule() {
    if (fNext < ctx.currentTime - .3) fNext = ctx.currentTime + .05;
    while (fNext < ctx.currentTime + .3) { fPlayStep(fStep, fNext); fStep++; fNext += F16; }
  }
  const finale = {
    get playing() { return fPlaying; },
    start() {
      if (fPlaying || muted) return; init(); fInit(); fPlaying = true; fStep = 0; fNext = ctx.currentTime + .1; fT0 = fNext; fDrums = false;
      const t = ctx.currentTime; fBus.gain.cancelScheduledValues(t); fBus.gain.setValueAtTime(0, t); fBus.gain.linearRampToValueAtTime(mHeld ? .1 : .95, t + 2.5);
      fTimer = setInterval(fSchedule, 60); fSchedule();
    },
    drop() { fDrums = true; fT0 = -99; },
    stop(fade = 1.5) {
      if (!fPlaying) return; fPlaying = false; clearInterval(fTimer);
      const t = ctx.currentTime; fBus.gain.cancelScheduledValues(t); fBus.gain.setValueAtTime(fBus.gain.value, t); fBus.gain.linearRampToValueAtTime(0, t + fade);
    },
    prerender(steps, drums, at = .1) { init(); fInit(); fBus.gain.value = .95; fT0 = at; fDrums = !!drums; for (let i = 0; i < steps; i++) fPlayStep(i, at + i * F16); return at + steps * F16; }
  };

  // keep the music low while someone watches a video with sound, then bring it back up
  function hold(on) {
    mHeld = !!on; if (!ctx) return; const t = ctx.currentTime;
    const ramp = (g, v, s) => { g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(v, t + s); };
    if (mBus && mPlaying) ramp(mBus.gain, on ? .1 : .9, on ? .35 : 1.2);
    if (fBus && fPlaying) ramp(fBus.gain, on ? .1 : .95, on ? .35 : 1.2);
  }

  return {
    init, N, music, finale, hold,

    // building drum roll for the big reveal
    drumroll: (sec = 4) => play(() => {
      const n = Math.floor(sec * 16);
      for (let i = 0; i < n; i++) { const k = i / n; noise({ at: k * sec, dur: .07, vol: .05 + .2 * k * k, type: "bandpass", f: 1500 + k * 900, q: .8, a: .002, verb: .25 }); }
      noise({ dur: sec, vol: .14, type: "highpass", f: 300, fEnd: 7000, q: .7, a: sec * .95, verb: .5 });
      for (let i = 0; i < 8; i++) jingle({ at: sec * (.5 + i / 16), vol: .03 + i * .012, n: 4 });
    }),

    // winner reveal: impact + bright major chord + sleigh bells + sparkle
    reveal: () => play(() => {
      synth({ f: 70, glide: 30, dur: 2.2, type: "sine", vol: .55, voices: 1, verb: .4 });
      noise({ dur: 1.8, vol: .3, type: "lowpass", f: 1400, fEnd: 120, a: .004, verb: .9 });
      [43, 50, 55, 62, 67, 74, 79].forEach(n => synth({ f: N(n), dur: 3, vol: .048, voices: 3, detune: 12, cut: 4000, cutEnd: 900, q: 3, a: .01, r: 2.2, verb: .7 }));
      [74, 79, 82, 86, 91, 94, 98].forEach((n, i) => bell({ f: N(n), at: .2 + i * .07, dur: 1.4, vol: .08, verb: .5, delay: .3 }));
      for (let i = 0; i < 6; i++) jingle({ at: i * .17, vol: .12 - i * .012, n: 7 });
    }),

    // a single vote cast
    vote: () => play(() => {
      bell({ f: N(84), dur: .5, vol: .16, verb: .2 });
      bell({ f: N(91), at: .07, dur: .8, vol: .14, delay: .35, verb: .3 });
    }),
    get muted() { return muted; },
    setMuted(m) { muted = m; store.set("muted", m ? "1" : ""); if (master) master.gain.value = m ? 0 : .85; },

    // a shooting star: soft whoosh + a falling sprinkle of chimes
    shimmer: () => play(() => {
      noise({ dur: 1.2, vol: .05, type: "bandpass", f: 6000, fEnd: 2500, q: 1.2, a: .4, verb: .8 });
      [96, 93, 91, 88, 86, 84, 81, 79].forEach((n, i) => bell({ f: N(n), at: .15 + i * .085, dur: 1.6, vol: .11 - i * .007, verb: .7, delay: .35 }));
    }),

    // rival nearby: sonar-style double ping with echo + a jingle
    proximity: () => play(() => {
      [0, .32].forEach((at, k) => {
        synth({ f: N(k ? 88 : 83), at, dur: .9, type: "sine", vol: .32, voices: 1, a: .003, r: .85, verb: .6, delay: .5 });
        synth({ f: N(k ? 100 : 95), at, dur: .4, type: "sine", vol: .06, voices: 1, a: .002, verb: .4 });
      });
      synth({ f: 90, glide: 55, at: .02, dur: .35, type: "sine", vol: .25, voices: 1, verb: .1 });
      jingle({ at: .7, vol: .1, n: 7 });
    }),

    // Snowball Fight pop-up: a shake of sleigh bells, then "Jingle bells, jingle bells, jingle all the way" (1857) on glockenspiel
    snowAlert: () => play(() => {
      for (let i = 0; i < 6; i++) jingle({ at: i * .09, vol: .14 - i * .015, n: 7 });
      const q = .15;   // one eighth note
      [[76, 0], [76, 1], [76, 2, 2], [76, 4], [76, 5], [76, 6, 2], [76, 8], [79, 9], [72, 10, 1.5], [74, 11.5, .5], [76, 12, 3]].forEach(([n, s, len = 1]) => {
        bell({ f: N(n + 12), at: .35 + s * q, dur: .5 + len * .25, vol: .12, verb: .35, delay: .2 });
        bell({ f: N(n), at: .35 + s * q, dur: .45 + len * .2, vol: .07, parts: EP, verb: .3 });
      });
      jingle({ at: .35 + 12 * q, vol: .12, n: 8 });
    }),

    // one snowball thrown: a soft crunch and a tiny random chime
    snowTap: () => play(() => {
      noise({ dur: .07, vol: .12, type: "bandpass", f: 700 + Math.random() * 900, q: 1.2, a: .002, verb: .05 });
      bell({ f: N([84, 88, 91, 96][Math.floor(Math.random() * 4)]), dur: .22, vol: .045, verb: .12 });
    }),

    // VHS tape hiss for the intro
    staticBurst: () => play(() => {
      noise({ dur: .75, vol: .2, type: "bandpass", f: 3200, q: .3, a: .005, verb: .2 });
      synth({ f: 60, dur: .75, type: "square", vol: .05, voices: 1, cut: 400, verb: 0 });
    }),

    // tiny UI tick for taps/tabs
    tap: () => play(() => bell({ f: N(96), dur: .18, vol: .14, parts: [[1, 1, 1], [2.76, .3, .4]], verb: .08 })),

    // joining a team: sleigh bells + rising glockenspiel + soft thump
    join: () => play(() => {
      jingle({ vol: .14, n: 9, spread: .12 });
      noise({ dur: .9, vol: .07, type: "bandpass", f: 400, fEnd: 5000, q: 2, a: .6, verb: .4 });
      [72, 76, 79, 84, 88].forEach((n, i) => bell({ f: N(n), at: .12 + i * .08, dur: 1.5, vol: .1, verb: .4, delay: .3 }));
      synth({ f: 45, glide: 35, at: .5, dur: .5, type: "sine", vol: .45, voices: 1, verb: .2 });
    }),

    // points scored: bright major glockenspiel run + sleigh bells
    score: (big) => play(() => {
      const seq = big ? [72, 76, 79, 84, 88, 91, 96] : [79, 84, 88, 91];
      seq.forEach((n, i) => bell({ f: N(n), at: i * .065, dur: 1.2, vol: .11, delay: .35, verb: .3 }));
      jingle({ vol: big ? .13 : .09, n: big ? 9 : 6, spread: .1 });
      if (big) [48, 55, 64, 67, 71].forEach(n => bell({ f: N(n), dur: 2, vol: .05, parts: EP, verb: .5 }));
      synth({ f: 55, glide: 40, dur: .25, type: "sine", vol: .3, voices: 1, verb: 0 });
    }),

    // upload failed / not allowed
    error: () => play(() => {
      synth({ f: N(40), dur: .35, type: "square", vol: .12, cut: 900, voices: 2, detune: 30, verb: .2 });
      synth({ f: N(39), at: .18, dur: .4, type: "square", vol: .12, cut: 700, voices: 2, detune: 30, verb: .3 });
    }),

    // chat message: two-tone glockenspiel ding
    chat: () => play(() => {
      bell({ f: N(88), dur: .5, vol: .12, delay: .3, verb: .2 });
      bell({ f: N(95), at: .08, dur: .7, vol: .1, delay: .3, verb: .2 });
    }),

    // LIVE EVENT stinger: riser -> sleigh-bell hit + chord (bright for bonuses, warm for messages, sour for penalties)
    event: (kind = "message") => play(() => {
      noise({ dur: .55, vol: .14, type: "highpass", f: 400, fEnd: 8000, q: .7, a: .5, verb: .5 });
      const hit = .55, sour = kind === "steal" || kind === "penalty";
      synth({ f: 70, glide: 32, at: hit, dur: 1.6, type: "sine", vol: .5, voices: 1, verb: .3 });
      jingle({ at: hit, vol: .14, n: 10, spread: .14 });
      const chord = kind === "bonus" ? [48, 55, 62, 64, 69] : sour ? [45, 52, 55, 60, 63] : [41, 52, 57, 60, 64];   // C6/9 · A minor-ish · Fmaj9
      chord.forEach(n => bell({ f: N(n + 12), at: hit, dur: 2.6, vol: .06, parts: EP, cut: 3000, verb: .6 }));
      chord.forEach(n => synth({ f: N(n), at: hit, dur: 2.4, vol: .03, voices: 3, detune: 14, cut: 600, cutEnd: 2000, q: 3, a: .05, r: 1.6, verb: .7 }));
      if (kind === "bonus") [76, 79, 84, 88, 91].forEach((n, i) => bell({ f: N(n), at: hit + .35 + i * .09, dur: 1.2, vol: .08, delay: .4 }));
      if (sour) synth({ f: N(64), glide: N(28), at: hit + .4, dur: 1.2, vol: .1, voices: 3, detune: 25, cut: 3000, cutEnd: 200, verb: .6 });
    }),

    // last 10 seconds tick (higher on the final 3)
    tick: (urgent) => play(() => {
      bell({ f: urgent ? N(91) : N(84), dur: .25, vol: urgent ? .3 : .22, parts: [[1, 1, 1], [2.76, .4, .4]], verb: .15 });
      noise({ dur: .04, vol: .1, type: "highpass", f: 6000, verb: 0 });
    }),

    // 5-minute warning: three double chimes
    warning: () => play(() => {
      for (let i = 0; i < 3; i++) {
        bell({ f: N(88), at: i * .5, dur: .8, vol: .16, verb: .4 });
        bell({ f: N(81), at: i * .5 + .25, dur: .8, vol: .16, verb: .4 });
      }
      jingle({ at: 1.5, vol: .1, n: 7 });
    }),

    // hunt over: warm cadence on electric piano + bells
    end: () => play(() => {
      synth({ f: 60, glide: 25, dur: 2.5, type: "sine", vol: .5, voices: 1, verb: .4 });
      jingle({ vol: .15, n: 12, spread: .2 });
      const prog = [[41, 55, 57, 60, 64], [43, 53, 57, 59, 64], [36, 52, 55, 59, 62]];   // Fmaj9  G13  Cmaj9
      prog.forEach((ch, i) => ch.forEach((n, j) => bell({ f: N(n), at: .4 + i * .95 + j * .02, dur: i === 2 ? 3.5 : 1.6, vol: .07, parts: EP, cut: 3000, verb: .6 })));
      [79, 76, 74, 72].forEach((n, i) => bell({ f: N(n + 12), at: .4 + i * .7, dur: 1.4, vol: .07, delay: .4, verb: .5 }));
    })
  };
})();
document.addEventListener("pointerdown", () => { try { if (!SOUND.muted) SOUND.init(); } catch {} }, { once: true });
// legacy names used by the pages
const SFX = { score: () => SOUND.score(), event: k => SOUND.event(k), chat: () => SOUND.chat(), end: () => SOUND.end() };

/* ---------- screen effects ---------- */
function flickerScreen() {
  document.body.classList.remove("flicker"); void document.body.offsetWidth;
  document.body.classList.add("flicker");
  setTimeout(() => document.body.classList.remove("flicker"), 1500);
}

// gently falling snow in the background
function startSnow(canvasId) {
  const c = document.getElementById(canvasId); if (!c) return;
  const g = c.getContext("2d"), dpr = Math.min(2, devicePixelRatio || 1); let W, H;
  const resize = () => { W = c.width = Math.round(innerWidth * dpr); H = c.height = Math.round(innerHeight * dpr); };
  resize(); addEventListener("resize", resize);
  // one soft flake sprite, drawn once and scaled per flake
  const sp = document.createElement("canvas"); sp.width = sp.height = 64;
  const sg = sp.getContext("2d"), grd = sg.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, "rgba(255,255,255,1)"); grd.addColorStop(.3, "rgba(240,246,255,.85)"); grd.addColorStop(1, "rgba(220,235,255,0)");
  sg.fillStyle = grd; sg.fillRect(0, 0, 64, 64);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const count = reduce ? 28 : Math.min(150, Math.round(innerWidth / 7));
  // z = depth: near flakes are bigger, brighter and fall faster
  const mk = top => { const z = Math.random();
    return { x: Math.random() * W, y: top ? -30 * dpr : Math.random() * H, z, r: (1 + z * z * 4) * dpr, vy: (.3 + z * 1.1) * dpr,
      vx: (Math.random() - .5) * .3 * dpr, w: Math.random() * 6.28, ws: .006 + Math.random() * .02, a: .3 + z * .6 }; };
  const flakes = Array.from({ length: count }, () => mk());
  let last = performance.now(), idle = false;
  // a page can pause the snow to save battery (canvas data-paused); c.resumeSnow() starts it again
  c.resumeSnow = () => { if (!idle) return; idle = false; last = performance.now(); requestAnimationFrame(frame); };
  function frame(now) {
    if (c.dataset.paused) { idle = true; g.clearRect(0, 0, W, H); return; }
    const dt = Math.min(3, (now - last) / 16.7 || 1); last = now;
    const wind = Math.sin(now / 7000) * .35 * dpr, sp8 = reduce ? .4 : 1;
    g.clearRect(0, 0, W, H);
    for (const p of flakes) {
      p.w += p.ws * dt; p.y += p.vy * dt * sp8; p.x += (p.vx + Math.sin(p.w) * .35 * dpr + wind * p.z) * dt * sp8;
      if (p.y > H + 30 * dpr) Object.assign(p, mk(true));
      if (p.x < -30 * dpr) p.x = W + 20 * dpr; else if (p.x > W + 30 * dpr) p.x = -20 * dpr;
      const s = p.r * 2.6; g.globalAlpha = p.a; g.drawImage(sp, p.x - s / 2, p.y - s / 2, s, s);
    }
    g.globalAlpha = 1;
    requestAnimationFrame(frame);
  }
  frame(last);
}

// Realistic procedural full moon (near-side layout), drawn once into a canvas.
function drawMoon(cv, px = 360) {
  cv.width = cv.height = px;
  const N = px * px, R = px / 2, A = new Float32Array(N), H = new Float32Array(N);
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const P = new Float32Array(256 * 256); for (let i = 0; i < P.length; i++) P[i] = rnd();
  const sm = t => t * t * (3 - 2 * t);
  const vn = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = sm(x - xi), yf = sm(y - yi);
    const a = P[(xi & 255) + (yi & 255) * 256], b = P[((xi + 1) & 255) + (yi & 255) * 256], c = P[(xi & 255) + ((yi + 1) & 255) * 256], e = P[((xi + 1) & 255) + ((yi + 1) & 255) * 256];
    return (a * (1 - xf) + b * xf) * (1 - yf) + (c * (1 - xf) + e * xf) * yf; };
  const fbm = (x, y, o) => { let s = 0, a = .5, f = 1; for (let i = 0; i < o; i++) { s += a * vn(x * f, y * f); a *= .5; f *= 2.02; } return s; };
  // maria: overlapping soft ellipses [x, y, rx, ry, rot] laid out like the real near side (north up)
  const maria = [
    [-.36,-.44,.27,.25,0],                                           // Mare Imbrium
    [-.66,-.06,.20,.40,.15], [-.58,.26,.16,.16,0], [-.74,-.36,.10,.10,0], // Oceanus Procellarum
    [-.47,.47,.10,.09,0],                                            // Mare Humorum
    [-.16,.43,.15,.10,.2],                                           // Mare Nubium
    [-.02,-.18,.08,.06,0],                                           // Mare Vaporum
    [-.28,-.06,.15,.13,0], [-.32,.2,.11,.09,0],                      // Mare Insularum + Cognitum
    [-.05,-.70,.36,.06,0],                                           // Mare Frigoris
    [.18,-.38,.15,.14,0],                                            // Mare Serenitatis
    [.34,-.08,.19,.15,.4],                                           // Mare Tranquillitatis
    [.56,.18,.09,.15,-.25],                                          // Mare Fecunditatis
    [.32,.34,.08,.07,0],                                             // Mare Nectaris
    [.69,-.30,.10,.09,0]                                             // Mare Crisium
  ];
  for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
    const nx = (x + .5 - px / 2) / R, ny = (y + .5 - px / 2) / R, r2 = nx * nx + ny * ny, i = y * px + x;
    if (r2 > 1.0) { A[i] = -1; continue; }
    // domain-warped coords give the seas ragged, organic shorelines
    const wx = nx + (fbm(nx * 2 + 7, ny * 2, 4) - .5) * .14 + (fbm(nx * 8, ny * 8 + 2, 3) - .5) * .025, wy = ny + (fbm(nx * 2, ny * 2 + 9, 4) - .5) * .14 + (fbm(nx * 8 + 5, ny * 8, 3) - .5) * .025;
    let f = 0;                                                       // metaball field: seas melt into each other
    for (const [mx, my, sx, sy, rot] of maria) {
      const c = Math.cos(rot), sn = Math.sin(rot), dx = wx - mx, dy = wy - my, u = (dx * c + dy * sn) / sx, v = (-dx * sn + dy * c) / sy;
      f += Math.exp(-(u * u + v * v) * .95);
    }
    f += (fbm(nx * 5 + 2, ny * 5 + 8, 4) - .5) * .22;
    const m = sm(Math.min(1, Math.max(0, (f - .24) / .5)));
    const hl = .86 + (fbm(nx * 5 + 3, ny * 5 + 1, 5) - .5) * .2 + (fbm(nx * 18, ny * 18, 3) - .5) * .06;               // bright, mottled highlands
    const sea = .6 + (fbm(nx * 4 + 11, ny * 4 + 4, 4) - .5) * .2;             // darker basalt seas with tone variation
    A[i] = hl * (1 - m) + sea * m - .05 * m * m + (vn(nx * 70, ny * 70) - .5) * .035;
    H[i] = m;
  }
  // craters stamped in their bounding boxes: subtle bowl shading + faint bright rims (full moon = low contrast)
  const L = [.55, -.6];
  const stamp = (cx, cy, cr, k) => {
    const x0 = Math.max(0, Math.floor((cx - cr * 1.6) * R + px / 2)), x1 = Math.min(px - 1, Math.ceil((cx + cr * 1.6) * R + px / 2));
    const y0 = Math.max(0, Math.floor((cy - cr * 1.6) * R + px / 2)), y1 = Math.min(px - 1, Math.ceil((cy + cr * 1.6) * R + px / 2));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * px + x; if (A[i] < 0) continue;
      const nx = (x + .5 - px / 2) / R, ny = (y + .5 - px / 2) / R, dx = (nx - cx) / cr, dy = (ny - cy) / cr, dd = Math.hypot(dx, dy);
      if (dd < 1) A[i] += k * (-.05 * (1 - dd * dd) + .05 * (dx * L[0] + dy * L[1]) * dd);
      else if (dd < 1.5) A[i] += k * .045 * (1 - (dd - 1) / .5);
    }
  };
  for (let n = 0; n < 300; n++) { const r = .005 + Math.pow(rnd(), 4.5) * .05; stamp(rnd() * 2 - 1, rnd() * 2 - 1, r, .25 + rnd() * .35); }
  // ray craters: Tycho (south), Copernicus, Kepler, Aristarchus (brightest spot)
  const rayC = [[-.05, .62, .028, 1.0, 1.3], [-.33, -.08, .022, .18, .45], [-.52, -.02, .016, .25, .35], [-.62, -.28, .012, .45, .15]];
  for (const [cx, cy, cr, rayAmt, rayLen] of rayC) {
    const angs = Array.from({ length: 30 }, () => rnd() * Math.PI * 2), wid = angs.map(() => .05 + rnd() * .1), len = angs.map(() => (.4 + rnd() * .8) * rayLen);
    for (let i = 0, y = 0; y < px; y++) for (let x = 0; x < px; x++, i++) {
      if (A[i] < 0) continue;
      const nx = (x + .5 - px / 2) / R, ny = (y + .5 - px / 2) / R, dx = nx - cx, dy = ny - cy, dist = Math.hypot(dx, dy);
      if (dist > 1.4 * rayLen + .1) continue;
      const ang = Math.atan2(dy, dx); let ray = 0;
      for (let k = 0; k < angs.length; k++) { let da = Math.abs(ang - angs[k]); da = Math.min(da, Math.PI * 2 - da);
        if (da < wid[k] * 3) ray = Math.max(ray, Math.exp(-((da / wid[k]) ** 2)) * Math.exp(-dist / len[k])); }
      A[i] += rayAmt * (.05 * ray * (1 - H[i] * .2) + .14 * Math.exp(-((dist / (cr * 2)) ** 2)) + .04 * Math.exp(-((dist / (cr * 6)) ** 2)));
    }
  }
  const g = cv.getContext("2d"), img = g.createImageData(px, px), d = img.data;
  for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
    const i = y * px + x, o = i * 4; if (A[i] < 0) { d[o + 3] = 0; continue; }
    const nx = (x + .5 - px / 2) / R, ny = (y + .5 - px / 2) / R, r2 = nx * nx + ny * ny, nz = Math.sqrt(Math.max(0, 1 - r2));
    const lum = Math.max(0, Math.min(1.08, A[i] * (.9 + .1 * Math.pow(nz, .5))));   // gentle limb darkening
    d[o] = Math.min(255, lum * 252); d[o + 1] = Math.min(255, lum * 242); d[o + 2] = Math.min(255, lum * 228);
    d[o + 3] = r2 > .99 ? Math.round(255 * Math.min(1, (1 - r2) / .01)) : 255;
  }
  g.putImageData(img, 0, 0);
}

/* ---------- live location helpers ---------- */
// seconds into the hunt before rival alerts / Snowball Fight switch on (short test rounds use a 15 s delay)
function proxDelaySec(s) {
  return (s?.duration || 0) > 0 && s.duration <= 300 ? (HUNT.proximityTestStartSeconds ?? 15) : (HUNT.proximityStartMinutes || 0) * 60;
}
function fmtRange(ft) {
  if (HUNT.proximityLabel && ft === HUNT.proximityFeet) return HUNT.proximityLabel;
  if (ft === 5280) return "a mile";
  if (ft === 2640) return "half a mile";
  if (ft === 1320) return "a quarter mile";
  return ft >= 1000 ? `${+(ft / 5280).toFixed(2)} mi` : `${ft} ft`;
}
const playerKey = (teamId, name) => `${teamId}__${slug(name) || "player"}`.slice(0, 90);

/* ---------- end-of-game finale: shared timeline, polls and awards ---------- */
const FIN = Object.assign({ pollSeconds: 45, pts: 2, introSeconds: 10, resultSeconds: 7, emptySeconds: 5, suspenseSeconds: 12, polls: [] },
  typeof FINALE === "object" ? FINALE : {});
const tsMs = t => t?.toMillis ? t.toMillis() : (typeof t === "number" ? t : null);
function huntEndMs(s) {
  if (!s) return null;
  const e = tsMs(s.endedAt); if (e) return e;
  const st = tsMs(s.startTime); return st && s.duration ? st + s.duration * 1000 : null;
}
const runOf = s => String(tsMs(s?.startTime) || "x");
function pollCands(poll, uploads, endAt) {
  const late = endAt ? endAt + 20000 : Infinity;   // uploads that finish long after the buzzer don't count
  return uploads.filter(u => (tsMs(u.createdAt) ?? 0) <= late &&
    (poll.item ? u.itemId === poll.item : poll.video ? (u.contentType || "").startsWith("video") : false));
}
// every phone builds the same schedule from the moment the clock hit zero
function finaleTimeline(s, uploads) {
  const t0 = huntEndMs(s); if (!t0) return [];
  const segs = []; let t = t0;
  const push = (kind, sec, extra = {}) => { segs.push({ kind, start: t, end: t + sec * 1000, ...extra }); t += sec * 1000; };
  push("intro", FIN.introSeconds);
  FIN.polls.forEach((p, i) => {
    const cands = pollCands(p, uploads, t0);
    if (cands.length) { push("poll", FIN.pollSeconds, { poll: p, idx: i, cands }); push("result", FIN.resultSeconds, { poll: p, idx: i, cands }); }
    else push("empty", FIN.emptySeconds, { poll: p, idx: i, cands });
  });
  push("suspense", FIN.suspenseSeconds);
  segs.push({ kind: "reveal", start: t, end: Infinity });
  return segs;
}
const finaleAt = (segs, now = Date.now()) => segs.find(g => now < g.end) || segs[segs.length - 1];
function tallyVotes(votes, pollKey, closeMs) {
  const c = {};
  votes.forEach(v => { if (v.poll === pollKey && (!closeMs || (v.at || 0) <= closeMs + 2000)) c[v.uploadId] = (c[v.uploadId] || 0) + 1; });
  return c;
}
// pays out a poll exactly once, no matter how many phones try
async function awardPoll(s, seg, votes) {
  const run = runOf(s), ref = db.collection(COL.awards).doc(`${run}_${seg.poll.key}`);
  const counts = tallyVotes(votes, seg.poll.key, seg.start);
  const max = Math.max(0, ...seg.cands.map(c => counts[c.id] || 0));
  const win = max ? seg.cands.filter(c => (counts[c.id] || 0) === max) : [];
  const teamIds = [...new Set(win.map(c => c.teamId))];
  let names = null;
  await db.runTransaction(async tx => {
    names = null;
    const a = await tx.get(ref); if (a.exists) return;
    const snaps = await Promise.all(teamIds.map(id => tx.get(db.collection(COL.teams).doc(id))));
    const ok = snaps.filter(x => x.exists);
    names = ok.map(x => x.data().name);
    tx.set(ref, { run, poll: seg.poll.key, title: seg.poll.title, winners: win.map(c => c.id), teams: names, votes: max, at: Date.now() });
    ok.forEach(x => tx.update(x.ref, { points: FV.increment(FIN.pts) }));
  });
  if (names) sendChat("", "", names.length ? `🏆 ${seg.poll.title}: ${names.join(" & ")} +${FIN.pts}!` : `🗳 ${seg.poll.title}: no votes, no points.`, "feed");
}
function distMeters(a, b) {                     // haversine
  const R = 6371000, toR = Math.PI / 180, dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
