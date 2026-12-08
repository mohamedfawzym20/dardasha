import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  getDatabase, ref, push, set, get, remove, onValue, onChildAdded,
  onChildChanged, onChildRemoved, off, query, orderByKey, limitToLast,
  endBefore, onDisconnect
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-database.js";

/* ---------------- config ---------------- */
const firebaseConfig = {
  apiKey: "AIzaSyAA4LnT6c_gxZhMX-7uSuBn64wPXWihc7A",
  authDomain: "dardasha-592fa.firebaseapp.com",
  databaseURL: "https://dardasha-592fa-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "dardasha-592fa",
  appId: "1:22411155254:web:5f884893bc3c5148870597"
};

/* ---------------- helpers ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const PAGE = 30;
const EMOJIS = ["❤️", "👍", "😂", "😮", "😢", "🙏"];

const homeEl = $("#home"), roomEl = $("#room"), loaderEl = $("#loader");
const nameInput = $("#nameInput"), roomInput = $("#roomInput"), createBtn = $("#createBtn");
const recentWrap = $("#recentWrap"), recentList = $("#recentList");
const roomTitle = $("#roomTitle"), roomSub = $("#roomSub"), msgList = $("#msgList"), msgInner = $("#msgInner");
const emptyRoom = $("#emptyRoom"), loadOlderWrap = $("#loadOlderWrap"), loadOlder = $("#loadOlder");
const typingEl = $("#typing"), jumpBtn = $("#jumpBtn");
const composer = $("#composer"), msgInput = $("#msgInput"), sendBtn = $("#sendBtn"), photoBtn = $("#photoBtn"), photoInput = $("#photoInput");
const attachPreview = $("#attachPreview"), attachImg = $("#attachImg"), attachCancel = $("#attachCancel");
const replyBar = $("#replyBar"), replyTxt = $("#replyTxt"), replyCancel = $("#replyCancel");
const scrim = $("#scrim"), infoSheet = $("#infoSheet"), actionsEl = $("#actions"), emojiRow = $("#emojiRow");
const roomLinkInput = $("#roomLink"), copyLink = $("#copyLink"), shareSheet = $("#shareSheet");
const membersList = $("#membersList"), memberCount = $("#memberCount"), infoTitle = $("#infoTitle"), leaveRoom = $("#leaveRoom");
const lightbox = $("#lightbox"), lightboxImg = $("#lightboxImg"), toastEl = $("#toast");

let app, auth, db;
let uid = null, myName = "", roomId = null, roomMeta = {};
let messages = new Map();
let oldestKey = null, newestTs = 0, lastDay = null;
let readsMap = {}, membersMap = {};
let initialDone = false, dividerDone = false, lastReadTs = 0;
let pendingImg = null, pendingReply = null;
let audioCtx = null, typingWrite = 0, typingStop = null, readTimer = null;
let actionTarget = null;
let pendingJoin = null;

const timeFmt = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { hour: "2-digit", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { day: "numeric", month: "long" });

function fmtTime(ts) { try { return timeFmt.format(new Date(ts || Date.now())); } catch (e) { return ""; } }
function dayKey(ts) { const d = new Date(ts || Date.now()); return d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate(); }
function dayLabel(ts) {
  const d = new Date(ts || Date.now()), n = new Date();
  const k = dayKey(ts);
  if (k === dayKey(n.getTime())) return "اليوم";
  if (k === dayKey(n.getTime() - 86400000)) return "أمس";
  return dayFmt.format(d);
}
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add("on");
  clearTimeout(toastEl._t);
  toastEl._t = setTimeout(() => toastEl.classList.remove("on"), 1900);
}

/* ---------------- boot ---------------- */
function fatal(msg) {
  loaderEl.innerHTML = '<div class="fatal">' + msg + "</div>";
  loaderEl.classList.remove("hidden");
}

function boot() {
  try {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getDatabase(app);
  } catch (e) {
    fatal("مشكلة في إعداد التطبيق. جرّب تحديث الصفحة.");
    return;
  }
  onAuthStateChanged(auth, (u) => {
    if (u && !uid) { uid = u.uid; onReady(); }
  });
  signInAnonymously(auth).catch((e) => {
    console.error(e);
    fatal("مش قادر أوصل للسيرفر. اتأكد من النت وجرّب تحديث الصفحة.");
  });
}

function onReady() {
  loaderEl.classList.add("hidden");
  myName = localStorage.getItem("dd_name") || "";
  nameInput.value = myName;
  renderRecent();
  route();
}

function route() {
  const m = (location.hash || "").match(/r=([a-z0-9]+)/i);
  const savedName = (localStorage.getItem("dd_name") || "").trim();
  if (m && savedName) { pendingJoin = null; setJoinMode(false); openRoom(m[1]); }
  else if (m) { pendingJoin = m[1]; showHome(); setJoinMode(true); }
  else { pendingJoin = null; showHome(); setJoinMode(false); }
}

function setJoinMode(on) {
  createBtn.textContent = on ? "دخول الغرفة" : "إنشاء غرفة";
  const roomField = roomInput.closest(".field");
  if (roomField) roomField.style.display = on ? "none" : "";
  const hint = document.querySelector(".hint");
  if (hint) hint.textContent = on
    ? "اكتب اسمك وهتدخل الغرفة على طول."
    : "هتاخد لينك تبعته لأي حد، وأول ما يفتحه هيدخل الغرفة معاك.";
  if (on) nameInput.focus();
}

function showHome() {
  closeRoom();
  roomEl.classList.add("hidden");
  homeEl.classList.remove("hidden");
  renderRecent();
}

/* ---------------- home ---------------- */
function getRecent() {
  try { return JSON.parse(localStorage.getItem("dd_rooms") || "[]"); } catch (e) { return []; }
}
function addRecent(id, name) {
  const list = getRecent().filter((r) => r.id !== id);
  list.unshift({ id, name: name || "دردشة", ts: Date.now() });
  localStorage.setItem("dd_rooms", JSON.stringify(list.slice(0, 8)));
  renderRecent();
}
function renderRecent() {
  const list = getRecent();
  if (!list.length) { recentWrap.classList.add("hidden"); return; }
  recentWrap.classList.remove("hidden");
  recentList.innerHTML = "";
  list.forEach((r) => {
    const row = document.createElement("div");
    row.className = "room-row";
    const av = document.createElement("div"); av.className = "av"; av.textContent = "💬";
    const nm = document.createElement("div"); nm.className = "nm";
    const b = document.createElement("b"); b.textContent = r.name || "دردشة";
    const s = document.createElement("span"); s.textContent = "افتح الغرفة";
    nm.appendChild(b); nm.appendChild(s);
    row.appendChild(av); row.appendChild(nm);
    row.addEventListener("click", () => { location.hash = "r=" + r.id; });
    recentList.appendChild(row);
  });
}

async function createRoom() {
  const typed = (nameInput.value || "").trim();
  if (pendingJoin) {
    if (!typed) { toast("اكتب اسمك الأول"); nameInput.focus(); return; }
    myName = typed;
    localStorage.setItem("dd_name", typed);
    const id = pendingJoin;
    pendingJoin = null;
    setJoinMode(false);
    location.hash = "r=" + id;
    openRoom(id);
    return;
  }
  const name = typed || "ضيف";
  myName = name;
  localStorage.setItem("dd_name", name);
  const id = Math.random().toString(36).slice(2, 10);
  const rname = (roomInput.value || "").trim() || "دردشة";
  createBtn.disabled = true;
  try {
    await set(ref(db, "rooms/" + id + "/meta"), { name: rname, createdBy: name, createdAt: Date.now() });
    addRecent(id, rname);
    roomInput.value = "";
    location.hash = "r=" + id;
  } catch (e) {
    console.error(e);
    toast("الغرفة ماتعملتش، جرّب تاني");
  }
  createBtn.disabled = false;
}

createBtn.addEventListener("click", createRoom);
roomInput.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); createRoom(); } });
nameInput.addEventListener("change", () => {
  const n = nameInput.value.trim();
  if (n) { myName = n; localStorage.setItem("dd_name", n); if (roomId) setupPresence(); }
});

/* ---------------- room ---------------- */
function roomUrl() { return location.origin + location.pathname + "#r=" + roomId; }

function closeRoom() {
  if (!roomId) return;
  try { off(ref(db, "rooms/" + roomId + "/meta")); } catch (e) {}
  try { off(ref(db, "rooms/" + roomId + "/messages")); } catch (e) {}
  try { off(ref(db, "rooms/" + roomId + "/reads")); } catch (e) {}
  try { off(ref(db, "rooms/" + roomId + "/presence")); } catch (e) {}
  try { off(ref(db, "rooms/" + roomId + "/typing")); } catch (e) {}
  if (uid) { try { onDisconnect(ref(db, "rooms/" + roomId + "/presence/" + uid)).cancel(); } catch (e) {} }
  roomId = null;
}

async function openRoom(id) {
  if (roomId === id) return;
  closeRoom();
  roomId = id;
  homeEl.classList.add("hidden");
  roomEl.classList.remove("hidden");
  msgInner.innerHTML = "";
  messages.clear();
  oldestKey = null; newestTs = 0; lastDay = null;
  readsMap = {}; membersMap = {};
  initialDone = false; dividerDone = false;
  pendingImg = null; pendingReply = null;
  clearAttach(); clearReply();
  emptyRoom.classList.add("hidden");
  loadOlderWrap.classList.add("hidden");
  jumpBtn.classList.add("hidden");
  typingEl.textContent = "";
  roomTitle.textContent = "الغرفة";
  roomSub.textContent = "…";
  if (!myName) myName = localStorage.getItem("dd_name") || "ضيف";
  lastReadTs = Number(localStorage.getItem("dd_read_" + id) || 0);
  roomLinkInput.value = roomUrl();

  // room must exist (a shared link may point at a fresh id)
  try {
    const metaSnap = await get(ref(db, "rooms/" + id + "/meta"));
    if (!metaSnap.exists()) {
      await set(ref(db, "rooms/" + id + "/meta"), { name: "دردشة", createdBy: myName, createdAt: Date.now() });
    }
  } catch (e) { console.error(e); }

  // register membership: rules only let members read/write a room
  try {
    await set(ref(db, "rooms/" + id + "/members/" + uid), { name: myName || "ضيف", joinedAt: Date.now() });
  } catch (e) {
    console.error(e);
    toast("مش قادر أدخل الغرفة، جرّب تحديث الصفحة");
  }

  onValue(ref(db, "rooms/" + id + "/meta"), (s) => {
    roomMeta = s.val() || {};
    const n = roomMeta.name || "دردشة";
    roomTitle.textContent = n;
    infoTitle.textContent = n;
    roomLinkInput.value = roomUrl();
    addRecent(id, n);
  });

  const q = query(ref(db, "rooms/" + id + "/messages"), orderByKey(), limitToLast(PAGE));
  onChildAdded(q, (snap) => addMessage(snap, !initialDone));
  onChildChanged(q, (snap) => changeMessage(snap));
  onChildRemoved(q, (snap) => removeMessage(snap));
  setTimeout(() => { initialDone = true; }, 900);

  onValue(ref(db, "rooms/" + id + "/reads"), (s) => { readsMap = s.val() || {}; updateTicks(); });
  onValue(ref(db, "rooms/" + id + "/presence"), (s) => { membersMap = s.val() || {}; renderMembers(); });
  onValue(ref(db, "rooms/" + id + "/typing"), (s) => renderTyping(s.val() || {}));

  setupPresence();
  scheduleRead();
  setTimeout(() => scrollToBottom(false), 60);
}

function setupPresence() {
  if (!roomId || !uid) return;
  const pr = ref(db, "rooms/" + roomId + "/presence/" + uid);
  set(pr, { name: myName || "ضيف", online: true, ts: Date.now() }).catch(() => {});
  onDisconnect(pr).set({ name: myName || "ضيف", online: false }).catch(() => {});
}

function renderMembers() {
  const list = Object.entries(membersMap).map(([u, v]) => ({ u, name: (v && v.name) || "ضيف", online: !!(v && v.online) }));
  list.sort((a, b) => (b.online ? 1 : 0) - (a.online ? 1 : 0));
  const online = list.filter((m) => m.online).length;
  roomSub.textContent = online > 1 ? online + " متصلين دلوقتي" : online === 1 ? "متصل دلوقتي" : "مش متصل";
  memberCount.textContent = list.length ? "(" + list.length + " • " + online + " متصل)" : "";
  membersList.innerHTML = "";
  list.forEach((m) => {
    const el = document.createElement("div"); el.className = "member";
    const d = document.createElement("span"); d.className = "dot" + (m.online ? " on" : "");
    const s = document.createElement("span"); s.textContent = m.name + (m.u === uid ? " (إنت)" : "");
    el.appendChild(d); el.appendChild(s);
    membersList.appendChild(el);
  });
}

function renderTyping(map) {
  const now = Date.now();
  const names = Object.entries(map)
    .filter(([u, v]) => u !== uid && v && now - (v.ts || 0) < 6000)
    .map(([, v]) => v.name || "حد");
  typingEl.textContent = names.length === 0 ? "" :
    names.length === 1 ? names[0] + " بيكتب…" : names.join("، ") + " بيكتبوا…";
}

/* ---------------- messages ---------------- */
function addMessage(snap, isInitial) {
  const key = snap.key, data = snap.val() || {};
  if (!key || messages.has(key)) return;
  const node = renderMsg(key, data);
  msgInner.appendChild(node);
  messages.set(key, { data, node });
  if (!oldestKey) oldestKey = key;
  if (data.ts && data.ts > newestTs) newestTs = data.ts;
  if (!dividerDone && lastReadTs && data.ts && data.ts > lastReadTs) {
    const sep = document.createElement("div");
    sep.className = "unread-sep"; sep.textContent = "رسائل جديدة";
    node.parentNode.insertBefore(sep, node);
    dividerDone = true;
  }
  if (isInitial) { dividerDone = true; }
  ensureSeparators();
  emptyRoom.classList.add("hidden");
  if (isInitial) { scrollToBottom(false); }
  else {
    if (data.uid !== uid) incoming();
    scrollIfNear();
    scheduleRead();
  }
}

function changeMessage(snap) {
  const key = snap.key, data = snap.val() || {};
  const cur = messages.get(key);
  if (!cur) return;
  const fresh = renderMsg(key, data);
  cur.node.replaceWith(fresh);
  cur.data = data; cur.node = fresh;
  updateTicks();
}

function removeMessage(snap) {
  const cur = messages.get(snap.key);
  if (!cur) return;
  cur.node.remove();
  messages.delete(snap.key);
}

function renderMsg(key, data) {
  const mine = data.uid === uid;
  const row = document.createElement("div");
  row.className = "msg" + (mine ? " me" : "");
  row.dataset.key = key;
  const b = document.createElement("div"); b.className = "bubble";
  if (!mine && data.name) {
    const w = document.createElement("div"); w.className = "who"; w.textContent = data.name; b.appendChild(w);
  }
  if (data.replyTo) {
    const q = document.createElement("div"); q.className = "quote";
    const qb = document.createElement("b"); qb.textContent = data.replyTo.name || "";
    const qs = document.createElement("span"); qs.textContent = data.replyTo.text || "صورة";
    q.appendChild(qb); q.appendChild(qs); b.appendChild(q);
  }
  if (data.img) {
    const img = document.createElement("img");
    img.className = "photo"; img.alt = "صورة"; img.loading = "lazy"; img.src = data.img;
    img.addEventListener("click", () => { lightboxImg.src = data.img; lightbox.classList.remove("hidden"); });
    b.appendChild(img);
  }
  if (data.text) {
    const t = document.createElement("div"); t.className = "txt"; t.dir = "auto"; t.textContent = data.text; b.appendChild(t);
  }
  const rx = document.createElement("div"); rx.className = "reactions"; b.appendChild(rx);
  const meta = document.createElement("div"); meta.className = "meta";
  const time = document.createElement("span"); time.textContent = fmtTime(data.ts); meta.appendChild(time);
  if (mine) { const tk = document.createElement("span"); tk.className = "ticks"; meta.appendChild(tk); }
  b.appendChild(meta);
  row.appendChild(b);
  renderReactions(rx, data);
  attachLongPress(row, key);
  return row;
}

function renderReactions(box, data) {
  box.innerHTML = "";
  const r = data.r || {};
  Object.keys(r).forEach((emoji) => {
    const users = Object.keys(r[emoji] || {});
    if (!users.length) return;
    const chip = document.createElement("span");
    chip.className = "rx" + (users.indexOf(uid) >= 0 ? " mine" : "");
    chip.textContent = emoji + " " + users.length;
    box.appendChild(chip);
  });
  box.style.display = box.children.length ? "flex" : "none";
}

function updateTicks() {
  const others = Object.keys(readsMap).filter((u) => u !== uid);
  messages.forEach((m) => {
    if (m.data.uid !== uid) return;
    const tk = m.node.querySelector(".ticks");
    if (!tk) return;
    const seen = others.length > 0 && others.every((u) => (readsMap[u] || 0) >= (m.data.ts || 0));
    tk.className = "ticks" + (seen ? " seen" : "");
    tk.innerHTML = seen
      ? '<svg viewBox="0 0 24 24"><path d="M2 12.5l4.5 4.5L15 8.5"/><path d="M9.5 16.5L18 8"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M5 13l4.5 4.5L19 8"/></svg>';
  });
}

function ensureSeparators() {
  msgInner.querySelectorAll(".day-sep").forEach((n) => n.remove());
  let last = null;
  Array.from(msgInner.querySelectorAll(".msg")).forEach((row) => {
    const m = messages.get(row.dataset.key);
    if (!m || !m.data.ts) return;
    const k = dayKey(m.data.ts);
    if (k !== last) {
      const sep = document.createElement("div"); sep.className = "day-sep";
      const s = document.createElement("span"); s.textContent = dayLabel(m.data.ts);
      sep.appendChild(s);
      row.parentNode.insertBefore(sep, row);
      last = k;
    }
  });
}

/* ---------------- send ---------------- */
async function sendMessage() {
  if (!roomId) return;
  const text = (msgInput.value || "").trim();
  const img = pendingImg;
  if (!text && !img) return;
  const data = { uid: uid, name: myName || "ضيف", ts: Date.now() };
  if (text) data.text = text;
  if (img) data.img = img;
  if (pendingReply) data.replyTo = pendingReply;
  msgInput.value = "";
  autosize();
  clearReply(); clearAttach();
  try {
    await set(push(ref(db, "rooms/" + roomId + "/messages")), data);
  } catch (e) {
    console.error(e);
    toast("الرسالة مابعتتش، جرّب تاني");
  }
  try { remove(ref(db, "rooms/" + roomId + "/typing/" + uid)); } catch (e) {}
  scrollToBottom(true);
}

composer.addEventListener("submit", (e) => { e.preventDefault(); sendMessage(); });
msgInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && window.innerWidth > 640) { e.preventDefault(); sendMessage(); }
});
msgInput.addEventListener("input", () => {
  autosize();
  if (!roomId) return;
  const now = Date.now();
  if (now - typingWrite > 1200) {
    typingWrite = now;
    set(ref(db, "rooms/" + roomId + "/typing/" + uid), { name: myName || "ضيف", ts: now }).catch(() => {});
  }
  clearTimeout(typingStop);
  typingStop = setTimeout(() => { try { remove(ref(db, "rooms/" + roomId + "/typing/" + uid)); } catch (e) {} }, 2600);
});
function autosize() {
  msgInput.style.height = "auto";
  msgInput.style.height = Math.min(msgInput.scrollHeight, 118) + "px";
}

/* ---------------- photos ---------------- */
photoBtn.addEventListener("click", () => photoInput.click());
photoInput.addEventListener("change", async (e) => {
  const f = e.target.files && e.target.files[0];
  photoInput.value = "";
  if (!f) return;
  if (!/^image\//.test(f.type)) { toast("اختار صورة بس"); return; }
  toast("بنجهّز الصورة…");
  try {
    const url = await compressImage(f);
    pendingImg = url;
    attachImg.src = url;
    attachPreview.classList.remove("hidden");
    toast("");
    toastEl.classList.remove("on");
  } catch (err) {
    console.error(err);
    toast("مش قادر أقرا الصورة دي");
  }
});
attachCancel.addEventListener("click", clearAttach);
function clearAttach() { pendingImg = null; attachPreview.classList.add("hidden"); attachImg.removeAttribute("src"); }

async function compressImage(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); }
  catch (e) {
    bmp = await new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = rej;
      img.src = URL.createObjectURL(file);
    });
  }
  const w0 = bmp.width || bmp.naturalWidth, h0 = bmp.height || bmp.naturalHeight;
  const max = 1280;
  const scale = Math.min(1, max / Math.max(w0, h0));
  const w = Math.round(w0 * scale), h = Math.round(h0 * scale);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  let q = 0.62;
  let url = c.toDataURL("image/jpeg", q);
  while (url.length > 480000 && q > 0.28) { q -= 0.1; url = c.toDataURL("image/jpeg", q); }
  return url;
}

/* ---------------- reactions / actions ---------------- */
function attachLongPress(row, key) {
  let timer = null, moved = false;
  const start = (e) => {
    moved = false;
    clearTimeout(timer);
    timer = setTimeout(() => { if (!moved) openActions(key); }, 430);
  };
  const cancel = () => clearTimeout(timer);
  row.addEventListener("pointerdown", start);
  row.addEventListener("pointermove", () => { moved = true; cancel(); });
  row.addEventListener("pointerup", cancel);
  row.addEventListener("pointercancel", cancel);
  row.addEventListener("pointerleave", cancel);
  row.addEventListener("contextmenu", (e) => { e.preventDefault(); openActions(key); });
}

function openActions(key) {
  const m = messages.get(key);
  if (!m) return;
  actionTarget = key;
  emojiRow.innerHTML = "";
  EMOJIS.forEach((em) => {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = em;
    b.addEventListener("click", () => { toggleReaction(key, em); closeSheets(); });
    emojiRow.appendChild(b);
  });
  vibrate(18);
  openSheet(actionsEl);
}

$("#actReply").addEventListener("click", () => {
  const m = messages.get(actionTarget);
  if (m) {
    pendingReply = { id: actionTarget, name: m.data.name || "", text: (m.data.text || "").slice(0, 90) || "صورة" };
    replyTxt.textContent = (m.data.name ? m.data.name + ": " : "") + pendingReply.text;
    replyBar.classList.remove("hidden");
    msgInput.focus();
  }
  closeSheets();
});
$("#actCopy").addEventListener("click", async () => {
  const m = messages.get(actionTarget);
  if (m && m.data.text) await copyText(m.data.text);
  closeSheets();
});
$("#actClose").addEventListener("click", closeSheets);
replyCancel.addEventListener("click", clearReply);
function clearReply() { pendingReply = null; replyBar.classList.add("hidden"); }

async function toggleReaction(key, emoji) {
  if (!roomId) return;
  const m = messages.get(key);
  const mine = !!(m && m.data && m.data.r && m.data.r[emoji] && m.data.r[emoji][uid]);
  const p = ref(db, "rooms/" + roomId + "/messages/" + key + "/r/" + emoji + "/" + uid);
  try {
    if (mine) { await remove(p); vibrate(10); }
    else { await set(p, true); vibrate(14); }
  } catch (e) { console.error(e); }
}

/* ---------------- sheets ---------------- */
function openSheet(el) {
  scrim.classList.add("on");
  el.classList.add("on");
}
function closeSheets() {
  scrim.classList.remove("on");
  infoSheet.classList.remove("on");
  actionsEl.classList.remove("on");
  actionTarget = null;
}
scrim.addEventListener("click", closeSheets);
$("#infoBtn").addEventListener("click", () => { roomLinkInput.value = roomUrl(); renderMembers(); openSheet(infoSheet); });
$("#shareBtn").addEventListener("click", shareRoom);
shareSheet.addEventListener("click", shareRoom);
copyLink.addEventListener("click", () => copyText(roomUrl()));
leaveRoom.addEventListener("click", () => { closeSheets(); location.hash = ""; showHome(); });
lightbox.addEventListener("click", () => lightbox.classList.add("hidden"));

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); toast("اتنسخ"); }
  catch (e) {
    roomLinkInput.value = t; roomLinkInput.select();
    try { document.execCommand("copy"); toast("اتنسخ"); } catch (e2) { toast("انسخ اللينك من فوق"); }
  }
}

async function shareRoom() {
  const url = roomUrl();
  if (navigator.share) {
    try { await navigator.share({ title: "دردشة", text: "اتفضل ادخل الغرفة", url }); return; }
    catch (e) { if (e && e.name === "AbortError") return; }
  }
  copyText(url);
}

/* ---------------- scroll / read ---------------- */
function isNearBottom() {
  return msgList.scrollHeight - msgList.scrollTop - msgList.clientHeight < 90;
}
function scrollToBottom(smooth) {
  try { msgList.scrollTo({ top: msgList.scrollHeight, behavior: smooth ? "smooth" : "auto" }); } catch (e) { msgList.scrollTop = msgList.scrollHeight; }
  jumpBtn.classList.add("hidden");
}
function scrollIfNear() {
  if (isNearBottom()) scrollToBottom(true);
  else jumpBtn.classList.remove("hidden");
}
msgList.addEventListener("scroll", () => {
  if (isNearBottom()) jumpBtn.classList.add("hidden");
});
jumpBtn.addEventListener("click", () => scrollToBottom(true));

function scheduleRead() {
  clearTimeout(readTimer);
  readTimer = setTimeout(writeRead, 1200);
}
function writeRead() {
  if (!roomId || !uid || !newestTs) return;
  if (document.visibilityState !== "visible") return;
  localStorage.setItem("dd_read_" + roomId, String(newestTs));
  set(ref(db, "rooms/" + roomId + "/reads/" + uid), newestTs).catch(() => {});
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { scheduleRead(); if (roomId) scrollIfNear(); } });

/* older history */
loadOlder.addEventListener("click", async () => {
  if (!roomId || !oldestKey) return;
  loadOlder.disabled = true;
  try {
    const snap = await get(query(ref(db, "rooms/" + roomId + "/messages"), orderByKey(), endBefore(oldestKey), limitToLast(PAGE)));
    const rows = [];
    snap.forEach((c) => { rows.push({ key: c.key, data: c.val() || {} }); });
    const prevH = msgList.scrollHeight;
    rows.reverse().forEach((r) => {
      if (messages.has(r.key)) return;
      const node = renderMsg(r.key, r.data);
      msgInner.insertBefore(node, msgInner.firstChild);
      messages.set(r.key, { data: r.data, node });
    });
    if (rows.length) oldestKey = rows[rows.length - 1].key;
    ensureSeparators();
    updateTicks();
    msgList.scrollTop = msgList.scrollHeight - prevH + msgList.scrollTop;
    if (rows.length < PAGE) loadOlderWrap.classList.add("hidden");
  } catch (e) { console.error(e); }
  loadOlder.disabled = false;
});

/* ---------------- notify ---------------- */
function unlockAudio() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
  } catch (e) {}
}
document.addEventListener("pointerdown", unlockAudio, { once: true });

function beep() {
  try {
    unlockAudio();
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    [[880, 0], [1240, 0.1]].forEach(([f, d]) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + d);
      g.gain.exponentialRampToValueAtTime(0.1, t + d + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.13);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(t + d); o.stop(t + d + 0.15);
    });
  } catch (e) {}
}
function vibrate(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }
function incoming() { beep(); vibrate(35); }

/* ---------------- misc ---------------- */
window.addEventListener("hashchange", route);
const backBtn = $("#backBtn");
backBtn.addEventListener("click", () => { location.hash = ""; showHome(); });

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}

boot();
