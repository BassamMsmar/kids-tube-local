/* تلفاز المرح - مشغل فيديو محلي للأطفال */
(function () {
  "use strict";

  const EXT = /\.(mp4|webm|ogg|ogv|m4v|mov|mkv)$/i;
  const EMOJIS = ["🦁", "🐼", "🐪", "🐸", "🐢", "🐳", "🐝", "🦊", "🐧", "🐨", "🚀", "🌙", "⭐", "🍉", "🌴", "🧸", "🐠", "🦋", "🕌", "📖"];
  const COLORS = [
    ["#0f6b5c", "#1f8f78"], ["#1d4e6b", "#2f7a9e"], ["#c9a24a", "#e6c877"], ["#7a2e3a", "#a8475a"],
    ["#2c3e66", "#4a5f94"], ["#3d7a4f", "#64a46f"], ["#b9783f", "#dca368"], ["#1a5c63", "#38898f"]
  ];

  const $ = (id) => document.getElementById(id);
  const els = {
    grid: $("grid"), channels: $("channels"), channelHead: $("channelHead"), empty: $("empty"), home: $("home"), player: $("player"),
    video: $("video"), nowTitle: $("nowTitle"), upnext: $("upnext"), search: $("search"),
    btnRandom: $("btnRandom"), btnHome: $("btnHome"), btnNext: $("btnNext"), btnShuffle: $("btnShuffle"),
    btnLoop: $("btnLoop"), btnFav: $("btnFav"), btnFull: $("btnFull"), folderPick: $("folderPick"),
    nextOverlay: $("nextOverlay"), countdown: $("countdown"), nextThumb: $("nextThumb"), nextTitle: $("nextTitle"),
    btnNextNow: $("btnNextNow"), btnNextCancel: $("btnNextCancel"),
    btnPick: $("btnPick"), btnFolder: $("btnFolder"), btnResume: $("btnResume"), pickBox: $("pickBox"), resumeBox: $("resumeBox")
  };

  let videos = [];
  let currentId = null;
  let filter = "all";
  let query = "";
  let shuffle = true;
  let queue = [];
  let nextId = null;
  let countdownTimer = null;
  let logos = {}; // اسم القناة -> صورة الشعار
  const ROOT_CHANNEL = "منوعات";
  const LOGO = /^(logo|cover|channel|شعار)\.(png|jpe?g|webp|gif)$/i;

  /* ---------- تخزين بسيط ---------- */
  const store = {
    get(k, d) { try { const v = localStorage.getItem("kidstv:" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("kidstv:" + k, JSON.stringify(v)); } catch (e) {} }
  };
  let favs = new Set(store.get("favs", []));
  shuffle = store.get("shuffle", true);

  /* ---------- أدوات ---------- */
  function hash(str) { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0; return Math.abs(h); }
  function prettyTitle(name) {
    return name.replace(/\.[^.]+$/, "").replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim() || name;
  }
  function fmtTime(s) {
    if (!isFinite(s)) return "";
    s = Math.round(s);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const mm = h ? String(m).padStart(2, "0") : m;
    return (h ? h + ":" : "") + mm + ":" + String(sec).padStart(2, "0");
  }
  function shuffled(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function makeVideo(i, relPath, src) {
    const parts = relPath.split("/");
    const file = parts.pop();
    const h = hash(relPath);
    return {
      id: i, key: relPath, title: prettyTitle(file), folder: parts.join(" / "), channel: parts[0] || ROOT_CHANNEL, src,
      emoji: EMOJIS[h % EMOJIS.length], colors: COLORS[h % COLORS.length], duration: null,
      thumbs: [] // canvases waiting for a frame
    };
  }

  /* ---------- تحميل القائمة ---------- */
  const enc = (path) => "video/" + path.split("/").map(encodeURIComponent).join("/");
  function loadFromList(list, logoMap) {
    logos = {};
    Object.keys(logoMap || {}).forEach((ch) => { logos[ch] = enc(logoMap[ch]); });
    videos = list
      .filter((it) => it && it.path && EXT.test(it.path))
      .map((it, i) => makeVideo(i, it.path, enc(it.path)));
    start();
  }
  function setFromFiles(entries) { // entries: [{rel, file}]
    logos = {};
    entries.forEach((e) => {
      const parts = e.rel.split("/");
      if (parts.length === 2 && LOGO.test(parts[1])) logos[parts[0]] = URL.createObjectURL(e.file);
    });
    const vids = entries.filter((e) => EXT.test(e.rel)).sort((a, b) => a.rel.localeCompare(b.rel, "ar"));
    videos = vids.map((e, i) => makeVideo(i, e.rel, URL.createObjectURL(e.file)));
    start();
  }
  function loadFromFiles(fileList) {
    setFromFiles(Array.from(fileList).map((f) => ({
      // نحذف اسم المجلد الأول (مثل video/) من المسار
      rel: (f.webkitRelativePath || f.name).split("/").slice(1).join("/") || f.name, file: f
    })));
  }
  async function loadFromHandle(dir) {
    const out = [];
    async function walk(h, prefix, depth) {
      for await (const [name, entry] of h.entries()) {
        if (entry.kind === "directory") { if (depth < 6) await walk(entry, prefix + name + "/", depth + 1); }
        else if (EXT.test(name) || LOGO.test(name)) out.push({ rel: prefix + name, file: await entry.getFile() });
      }
    }
    await walk(dir, "", 0);
    setFromFiles(out);
  }

  /* حفظ المجلد المختار في المتصفح لفتحه تلقائياً في المرات القادمة */
  const db = {
    open() {
      return new Promise((res, rej) => {
        const r = indexedDB.open("kidstv", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("kv");
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      });
    },
    async get(k) {
      const d = await this.open();
      return new Promise((res) => { const r = d.transaction("kv").objectStore("kv").get(k); r.onsuccess = () => res(r.result); r.onerror = () => res(null); });
    },
    async set(k, v) {
      const d = await this.open();
      return new Promise((res) => { const t = d.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = res; t.onerror = res; });
    }
  };
  async function pickFolder() {
    if (window.showDirectoryPicker) {
      try {
        const dir = await window.showDirectoryPicker({ id: "kidstv-video", mode: "read" });
        try { await db.set("dir", dir); } catch (e) {}
        location.hash = "";
        await loadFromHandle(dir);
      } catch (e) { /* أُلغي الاختيار */ }
    } else {
      els.folderPick.click();
    }
  }
  async function resume() {
    try {
      const dir = await db.get("dir");
      if (dir && (await dir.requestPermission({ mode: "read" })) === "granted") return loadFromHandle(dir);
    } catch (e) {}
    pickFolder();
  }

  function showEmpty(canResume) {
    els.empty.classList.remove("hidden");
    els.resumeBox.classList.toggle("hidden", !canResume);
    els.pickBox.classList.toggle("hidden", !!canResume);
  }

  function start() {
    thumbJobs.length = 0;
    if (!videos.length) {
      showEmpty(false);
      els.grid.innerHTML = ""; els.channels.innerHTML = "";
      els.channels.classList.add("hidden"); els.channelHead.classList.add("hidden");
      return;
    }
    els.empty.classList.add("hidden");
    els.channels.classList.remove("hidden");
    renderChannels();
    renderGrid();
    route();
  }

  /* ---------- صور مصغرة (فيديو واحد مخفي يلتقط الإطارات بالترتيب) ---------- */
  const thumbJobs = [];
  let thumbBusy = false;
  const grabber = document.createElement("video");
  grabber.muted = true; grabber.preload = "auto"; grabber.playsInline = true;

  function requestThumb(v, canvas, durEl) {
    if (v.frame) { paint(canvas, v.frame); if (durEl) durEl.textContent = fmtTime(v.duration); return; }
    if (v.failed) return;
    v.thumbs.push({ canvas, durEl });
    if (!v.queued) { v.queued = true; thumbJobs.unshift(v); pumpThumbs(); }
  }
  function paint(canvas, frame) {
    const ctx = canvas.getContext("2d");
    ctx.drawImage(frame, 0, 0, canvas.width, canvas.height);
    canvas.classList.add("ready");
  }
  function pumpThumbs() {
    if (thumbBusy || !thumbJobs.length) return;
    const v = thumbJobs.shift();
    thumbBusy = true;
    let done = false;
    const finish = (ok) => {
      if (done) return; done = true;
      clearTimeout(timer);
      grabber.onloadedmetadata = grabber.onseeked = grabber.onerror = null;
      if (ok) {
        const c = document.createElement("canvas");
        c.width = 480; c.height = 270;
        try {
          drawCover(c, grabber);
          v.frame = c;
          v.thumbs.forEach((t) => { paint(t.canvas, c); if (t.durEl) t.durEl.textContent = fmtTime(v.duration); });
        } catch (e) { v.failed = true; }
      } else {
        v.failed = true;
        v.thumbs.forEach((t) => { if (t.durEl && v.duration) t.durEl.textContent = fmtTime(v.duration); });
      }
      v.thumbs = [];
      thumbBusy = false;
      setTimeout(pumpThumbs, 30);
    };
    const timer = setTimeout(() => finish(false), 10000);
    grabber.onerror = () => finish(false);
    grabber.onloadedmetadata = () => {
      v.duration = grabber.duration;
      const t = isFinite(grabber.duration) ? Math.min(grabber.duration * 0.25, 20) : 3;
      grabber.currentTime = Math.max(t, 0.5);
    };
    grabber.onseeked = () => finish(grabber.videoWidth > 0);
    grabber.src = v.src;
  }
  function drawCover(canvas, vid) {
    const ctx = canvas.getContext("2d");
    const vw = vid.videoWidth, vh = vid.videoHeight, cw = canvas.width, ch = canvas.height;
    const s = Math.max(cw / vw, ch / vh);
    const w = vw * s, h = vh * s;
    ctx.drawImage(vid, (cw - w) / 2, (ch - h) / 2, w, h);
  }

  const io = "IntersectionObserver" in window ? new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      io.unobserve(e.target);
      const v = videos[+e.target.dataset.id];
      if (v) requestThumb(v, e.target.querySelector("canvas"), e.target.querySelector(".dur"));
    });
  }, { rootMargin: "300px" }) : null;

  function thumbHTML(v) {
    return `<div class="thumb" style="background:linear-gradient(135deg,${v.colors[0]},${v.colors[1]})">
      <span class="ph">${v.emoji}</span>
      <canvas width="480" height="270"></canvas>
      ${favs.has(v.key) ? '<span class="fav">❤️</span>' : ""}
      <span class="play">▶️</span>
      <span class="dur">${v.duration ? fmtTime(v.duration) : ""}</span>
    </div>`;
  }
  function esc(s) { return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

  /* ---------- الصفحة الرئيسية ---------- */
  function channelList() {
    const map = new Map();
    videos.forEach((v) => map.set(v.channel, (map.get(v.channel) || 0) + 1));
    return [...map.entries()]
      .sort((a, b) => (a[0] === ROOT_CHANNEL) - (b[0] === ROOT_CHANNEL) || a[0].localeCompare(b[0], "ar"))
      .map(([name, count]) => ({ name, count }));
  }
  function avatarHTML(name, emoji) {
    const h = hash(name), c = COLORS[h % COLORS.length];
    const inner = logos[name] ? `<img src="${esc(logos[name])}" alt="">` : (emoji || EMOJIS[h % EMOJIS.length]);
    return `<span class="ch-avatar" style="background:linear-gradient(135deg,${c[0]},${c[1]})">${inner}</span>`;
  }
  function renderChannels() {
    const items = [
      { k: "all", name: "الكل", icon: "🌟", count: videos.length },
      { k: "favs", name: "المفضلة", icon: "❤️", count: videos.filter((v) => favs.has(v.key)).length },
      ...channelList().map((c) => ({ k: "ch:" + c.name, name: c.name, count: c.count }))
    ];
    els.channels.innerHTML = items.map((it) => `
      <button class="channel${filter === it.k ? " active" : ""}" data-k="${esc(it.k)}" title="${esc(it.name)}">
        ${avatarHTML(it.k === "all" || it.k === "favs" ? "~" + it.k : it.name, it.icon)}
        <span class="ch-name">${esc(it.name)}</span>
        <span class="ch-count">${it.count} فيديو</span>
      </button>`).join("");
    // رأس القناة المختارة
    if (filter.startsWith("ch:")) {
      const name = filter.slice(3), n = videos.filter((v) => v.channel === name).length;
      els.channelHead.innerHTML = `${avatarHTML(name)}<div><h2>${esc(name)}</h2><p>${n} فيديو</p></div>
        <button class="btn btn-gold" id="btnChannelPlay">🎲 شغّل القناة</button>`;
      els.channelHead.classList.remove("hidden");
    } else {
      els.channelHead.classList.add("hidden");
    }
  }
  function visibleVideos() {
    const q = query.trim().toLowerCase();
    return videos.filter((v) =>
      (filter === "all" || (filter === "favs" ? favs.has(v.key) : v.channel === filter.slice(3))) &&
      (!q || v.title.toLowerCase().includes(q) || v.folder.toLowerCase().includes(q)));
  }
  function renderGrid() {
    const list = visibleVideos();
    if (!list.length) {
      els.grid.innerHTML = `<div class="empty"><div class="empty-emoji">🙈</div><h2>${filter === "favs" ? "لا توجد فيديوهات مفضلة بعد" : "لا توجد نتائج"}</h2>
        <p>${filter === "favs" ? "اضغط زر 🤍 أحبه أثناء المشاهدة لإضافة فيديو هنا." : "جرّب كلمة أخرى."}</p></div>`;
      return;
    }
    els.grid.innerHTML = list.map((v, i) => `
      <button class="card" data-id="${v.id}" style="animation-delay:${Math.min(i, 20) * 30}ms">
        ${thumbHTML(v)}
        <div class="meta">
          <span class="avatar" style="background:${v.colors[0]}">${v.emoji}</span>
          <div><h4 title="${esc(v.title)}">${esc(v.title)}</h4>${v.folder ? `<small>📁 ${esc(v.folder)}</small>` : ""}</div>
        </div>
      </button>`).join("");
    els.grid.querySelectorAll(".card").forEach((card) => {
      if (io) io.observe(card);
      else requestThumb(videos[+card.dataset.id], card.querySelector("canvas"), card.querySelector(".dur"));
    });
  }

  /* ---------- المشغّل ---------- */
  function pool() {
    const list = visibleVideos();
    return list.length ? list : videos;
  }
  function pickNext() {
    const p = pool();
    if (p.length <= 1) return p[0] ? p[0].id : null;
    if (!shuffle) {
      const idx = p.findIndex((v) => v.id === currentId);
      return p[(idx + 1) % p.length].id;
    }
    const ids = new Set(p.map((v) => v.id));
    queue = queue.filter((id) => ids.has(id) && id !== currentId);
    if (!queue.length) queue = shuffled(p.map((v) => v.id).filter((id) => id !== currentId));
    return queue[0];
  }

  function play(id) {
    const v = videos[id];
    if (!v) return;
    hideOverlay();
    currentId = id;
    queue = queue.filter((q) => q !== id);
    els.home.classList.add("hidden");
    els.player.classList.remove("hidden");
    els.video.src = v.src;
    els.video.loop = store.get("loop", false);
    els.video.play().catch(() => {});
    els.nowTitle.textContent = v.emoji + " " + v.title;
    document.title = v.title + " - تلفاز المرح";
    updateButtons();
    renderUpNext();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderUpNext() {
    const next = pickNext();
    nextId = next;
    const others = shuffle ? shuffled(pool().filter((v) => v.id !== currentId && v.id !== next)) : pool().filter((v) => v.id !== currentId && v.id !== next);
    const list = [videos[next], ...others].filter(Boolean).slice(0, 15);
    els.upnext.innerHTML = list.map((v, i) => `
      <button class="mini" data-id="${v.id}">
        ${thumbHTML(v)}
        <div><h4>${esc(v.title)}</h4><small>${i === 0 ? "⏭️ التالي" : v.folder ? "📁 " + esc(v.folder) : ""}</small></div>
      </button>`).join("");
    els.upnext.querySelectorAll(".mini").forEach((m) => {
      const v = videos[+m.dataset.id];
      requestThumb(v, m.querySelector("canvas"), m.querySelector(".dur"));
    });
  }

  function updateButtons() {
    els.btnShuffle.querySelector("b").textContent = shuffle ? "يعمل" : "متوقف";
    els.btnLoop.querySelector("b").textContent = els.video.loop ? "نعم" : "لا";
    const v = videos[currentId];
    els.btnFav.textContent = v && favs.has(v.key) ? "❤️ أحبه" : "🤍 أحبه";
  }

  function goNext() {
    const id = nextId != null ? nextId : pickNext();
    if (id != null) location.hash = "v=" + id;
  }

  /* شاشة "الفيديو التالي" */
  function showOverlay() {
    const v = videos[nextId];
    if (!v) return;
    els.nextTitle.textContent = v.emoji + " " + v.title;
    const ctx = els.nextThumb.getContext("2d");
    const g = ctx.createLinearGradient(0, 0, 320, 180);
    g.addColorStop(0, v.colors[0]); g.addColorStop(1, v.colors[1]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, 320, 180);
    ctx.font = "80px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(v.emoji, 160, 95);
    if (v.frame) ctx.drawImage(v.frame, 0, 0, 320, 180);
    let n = 5;
    els.countdown.textContent = n;
    els.nextOverlay.classList.remove("hidden");
    clearInterval(countdownTimer);
    countdownTimer = setInterval(() => {
      n--; els.countdown.textContent = n;
      if (n <= 0) { hideOverlay(); goNext(); }
    }, 1000);
  }
  function hideOverlay() {
    clearInterval(countdownTimer);
    els.nextOverlay.classList.add("hidden");
  }

  /* ---------- التنقل ---------- */
  function route() {
    const m = location.hash.match(/v=(\d+)/);
    if (m && videos[+m[1]]) {
      play(+m[1]);
    } else {
      hideOverlay();
      els.video.pause();
      els.video.removeAttribute("src"); els.video.load();
      currentId = null;
      els.player.classList.add("hidden");
      els.home.classList.remove("hidden");
      document.title = "تلفاز المرح";
      renderGrid();
    }
  }
  window.addEventListener("hashchange", route);

  /* ---------- الأحداث ---------- */
  els.grid.addEventListener("click", (e) => {
    const c = e.target.closest(".card");
    if (c) location.hash = "v=" + c.dataset.id;
  });
  els.upnext.addEventListener("click", (e) => {
    const c = e.target.closest(".mini");
    if (c) location.hash = "v=" + c.dataset.id;
  });
  els.channels.addEventListener("click", (e) => {
    const c = e.target.closest(".channel");
    if (!c) return;
    filter = c.dataset.k;
    if (currentId != null) location.hash = "";
    renderChannels(); renderGrid();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  els.channelHead.addEventListener("click", (e) => {
    if (e.target.closest("#btnChannelPlay")) els.btnRandom.click();
  });
  els.btnPick.addEventListener("click", pickFolder);
  els.btnFolder.addEventListener("click", pickFolder);
  els.btnResume.addEventListener("click", resume);
  els.search.addEventListener("input", () => {
    query = els.search.value;
    if (currentId != null) location.hash = "";
    else renderGrid();
  });
  els.btnRandom.addEventListener("click", () => {
    if (!videos.length) return;
    shuffle = true; store.set("shuffle", true);
    queue = shuffled(pool().map((v) => v.id));
    const id = queue.find((q) => q !== currentId);
    location.hash = "v=" + (id != null ? id : queue[0]);
  });
  els.btnHome.addEventListener("click", () => { location.hash = ""; });
  els.btnNext.addEventListener("click", goNext);
  els.btnShuffle.addEventListener("click", () => {
    shuffle = !shuffle; store.set("shuffle", shuffle); queue = [];
    updateButtons(); renderUpNext();
  });
  els.btnLoop.addEventListener("click", () => {
    els.video.loop = !els.video.loop; store.set("loop", els.video.loop); updateButtons();
  });
  els.btnFav.addEventListener("click", () => {
    const v = videos[currentId];
    if (!v) return;
    favs.has(v.key) ? favs.delete(v.key) : favs.add(v.key);
    store.set("favs", [...favs]);
    renderChannels();
    updateButtons();
  });
  els.btnFull.addEventListener("click", () => {
    const el = els.video;
    (el.requestFullscreen || el.webkitRequestFullscreen || function () {}).call(el);
  });
  els.video.addEventListener("ended", () => {
    if (!els.video.loop) showOverlay();
  });
  els.video.addEventListener("error", () => {
    // صيغة غير مدعومة: ننتقل للتالي بعد لحظة
    if (currentId == null || !els.video.getAttribute("src")) return;
    els.nowTitle.textContent = "😕 لا يمكن تشغيل هذا الفيديو في المتصفح، سننتقل للتالي...";
    setTimeout(goNext, 2500);
  });
  els.btnNextNow.addEventListener("click", () => { hideOverlay(); goNext(); });
  els.btnNextCancel.addEventListener("click", hideOverlay);
  els.folderPick.addEventListener("change", () => {
    if (els.folderPick.files.length) { location.hash = ""; loadFromFiles(els.folderPick.files); }
  });

  /* ---------- البداية ---------- */
  (async function init() {
    let dir = null;
    try { dir = await db.get("dir"); } catch (e) {}
    // 1) مجلد اختير من قبل ولا يزال مسموحاً: نقرأه مباشرة (دائماً محدّث)
    if (dir) {
      try {
        if ((await dir.queryPermission({ mode: "read" })) === "granted") return await loadFromHandle(dir);
      } catch (e) {}
    }
    // 2) القائمة التي كتبها Start-Kids-TV.bat
    if (Array.isArray(window.VIDEOS) && window.VIDEOS.length) return loadFromList(window.VIDEOS, window.CHANNEL_LOGOS);
    // 3) نحتاج ضغطة واحدة للسماح، أو اختيار المجلد أول مرة
    videos = []; start();
    showEmpty(!!dir);
  })();
})();
