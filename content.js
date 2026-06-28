// Idea Capture — content script.
// Lives on every page. Holds the floating recorder, the box-draw overlay,
// the note panel (type + dictate), and persists everything to chrome.storage
// so a session survives scrolling and navigation across pages.

(() => {
  if (window.__ideaCaptureLoaded) return;
  window.__ideaCaptureLoaded = true;

  const KEY_ACTIVE = "ic_active";
  const KEY_NOTES = "ic_notes";

  let recognizer = null; // SpeechRecognition instance, lazily created

  // ---------- storage helpers ----------
  const getActive = () =>
    new Promise((r) => chrome.storage.local.get(KEY_ACTIVE, (o) => r(!!o[KEY_ACTIVE])));
  const setActive = (v) =>
    new Promise((r) => chrome.storage.local.set({ [KEY_ACTIVE]: v }, r));
  const getNotes = () =>
    new Promise((r) => chrome.storage.local.get(KEY_NOTES, (o) => r(o[KEY_NOTES] || [])));
  const setNotes = (n) =>
    new Promise((r) => chrome.storage.local.set({ [KEY_NOTES]: n }, r));

  // ---------- floating recorder bar ----------
  let bar, countEl;

  function buildBar() {
    if (bar) return;
    bar = document.createElement("div");
    bar.className = "ic-bar";
    bar.innerHTML = `
      <span class="ic-dot"></span>
      <span class="ic-title">Idea Capture</span>
      <span class="ic-count" data-ic="count">0 notes</span>
      <button class="ic-btn ic-box" data-ic="box">▢ Box note</button>
      <button class="ic-btn ic-done" data-ic="done">■ Done</button>
      <button class="ic-btn ic-cancel" data-ic="cancel" title="Discard session">✕</button>
    `;
    document.documentElement.appendChild(bar);
    countEl = bar.querySelector('[data-ic="count"]');
    bar.querySelector('[data-ic="box"]').onclick = startDraw;
    bar.querySelector('[data-ic="done"]').onclick = finish;
    bar.querySelector('[data-ic="cancel"]').onclick = discard;
  }

  function removeBar() {
    if (bar) bar.remove();
    bar = null;
  }

  async function refreshCount() {
    if (!countEl) return;
    const notes = await getNotes();
    countEl.textContent = `${notes.length} note${notes.length === 1 ? "" : "s"}`;
  }

  // ---------- box drawing ----------
  function startDraw() {
    const overlay = document.createElement("div");
    overlay.className = "ic-overlay";
    const sel = document.createElement("div");
    sel.className = "ic-sel";
    overlay.appendChild(sel);
    document.documentElement.appendChild(overlay);

    let sx = 0, sy = 0, drawing = false;

    overlay.addEventListener("mousedown", (e) => {
      drawing = true;
      sx = e.clientX;
      sy = e.clientY;
      Object.assign(sel.style, { left: sx + "px", top: sy + "px", width: "0px", height: "0px", display: "block" });
    });
    overlay.addEventListener("mousemove", (e) => {
      if (!drawing) return;
      const x = Math.min(e.clientX, sx);
      const y = Math.min(e.clientY, sy);
      sel.style.left = x + "px";
      sel.style.top = y + "px";
      sel.style.width = Math.abs(e.clientX - sx) + "px";
      sel.style.height = Math.abs(e.clientY - sy) + "px";
    });
    overlay.addEventListener("mouseup", async (e) => {
      drawing = false;
      const rect = {
        x: Math.min(e.clientX, sx),
        y: Math.min(e.clientY, sy),
        w: Math.abs(e.clientX - sx),
        h: Math.abs(e.clientY - sy),
        vw: window.innerWidth,
        vh: window.innerHeight,
        scrollY: Math.round(window.scrollY),
      };
      overlay.remove();
      if (rect.w < 6 || rect.h < 6) return; // ignore stray clicks
      const shot = await captureWithBox(rect);
      openNotePanel(rect, shot);
    });
    // ESC cancels the draw
    const esc = (e) => {
      if (e.key === "Escape") {
        overlay.remove();
        document.removeEventListener("keydown", esc, true);
      }
    };
    document.addEventListener("keydown", esc, true);
  }

  // Capture the clean viewport, then paint the rectangle onto it so Claude
  // sees the exact spot WITH its surrounding context.
  function captureWithBox(rect) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "CAPTURE_VIEWPORT" }, (res) => {
        if (!res || !res.ok) {
          resolve(null);
          return;
        }
        const img = new Image();
        img.onload = () => {
          const dpr = img.naturalWidth / window.innerWidth || 1;
          const c = document.createElement("canvas");
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          const ctx = c.getContext("2d");
          ctx.drawImage(img, 0, 0);
          ctx.strokeStyle = "#F5A623";
          ctx.lineWidth = Math.max(2, 3 * dpr);
          ctx.strokeRect(rect.x * dpr, rect.y * dpr, rect.w * dpr, rect.h * dpr);
          ctx.fillStyle = "rgba(245,166,35,0.12)";
          ctx.fillRect(rect.x * dpr, rect.y * dpr, rect.w * dpr, rect.h * dpr);
          resolve(c.toDataURL("image/png"));
        };
        img.onerror = () => resolve(null);
        img.src = res.dataUrl;
      });
    });
  }

  // ---------- note panel (type + dictate) ----------
  function openNotePanel(rect, shot) {
    const panel = document.createElement("div");
    panel.className = "ic-panel";
    panel.innerHTML = `
      <div class="ic-panel-head">Note about the boxed area</div>
      <textarea class="ic-text" rows="4" placeholder="Type your idea, or click 🎤 and speak..."></textarea>
      <div class="ic-panel-row">
        <button class="ic-btn ic-mic" data-ic="mic">🎤 Dictate</button>
        <span class="ic-mic-state" data-ic="micstate"></span>
        <span class="ic-spacer"></span>
        <button class="ic-btn ic-cancel2" data-ic="cancel2">Cancel</button>
        <button class="ic-btn ic-save" data-ic="save">Save note</button>
      </div>
    `;
    document.documentElement.appendChild(panel);
    const ta = panel.querySelector(".ic-text");
    const micBtn = panel.querySelector('[data-ic="mic"]');
    const micState = panel.querySelector('[data-ic="micstate"]');
    ta.focus();

    let listening = false;
    const stopMic = () => {
      if (recognizer) try { recognizer.stop(); } catch (e) {}
      listening = false;
      micBtn.classList.remove("ic-mic-on");
      micState.textContent = "";
    };

    micBtn.onclick = () => {
      if (listening) {
        stopMic();
        return;
      }
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        micState.textContent = "Voice not supported in this browser — type instead.";
        return;
      }
      recognizer = new SR();
      recognizer.continuous = true;
      recognizer.interimResults = true;
      recognizer.lang = navigator.language || "en-US";
      let committed = ta.value ? ta.value + " " : "";
      recognizer.onresult = (ev) => {
        let interim = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const t = ev.results[i][0].transcript;
          if (ev.results[i].isFinal) committed += t + " ";
          else interim += t;
        }
        ta.value = (committed + interim).replace(/\s+/g, " ").trimStart();
      };
      recognizer.onerror = (e) => {
        micState.textContent = "Mic error: " + e.error;
        stopMic();
      };
      recognizer.onend = () => {
        if (listening) {
          try { recognizer.start(); } catch (e) {} // keep going if it auto-stopped
        }
      };
      listening = true;
      micBtn.classList.add("ic-mic-on");
      micState.textContent = "Listening…";
      try { recognizer.start(); } catch (e) {}
    };

    panel.querySelector('[data-ic="cancel2"]').onclick = () => {
      stopMic();
      panel.remove();
    };
    panel.querySelector('[data-ic="save"]').onclick = async () => {
      stopMic();
      const notes = await getNotes();
      notes.push({
        id: notes.length + 1,
        url: location.href,
        title: document.title,
        rect,
        shot,
        text: ta.value.trim(),
        ts: new Date().toISOString(),
      });
      await setNotes(notes);
      await refreshCount();
      panel.remove();
    };
  }

  // ---------- finish / discard ----------
  async function finish() {
    const notes = await getNotes();
    if (!notes.length) {
      alert("No notes yet — draw a box and add at least one.");
      return;
    }
    // One self-contained .zip: session.md + shots/*.png. The user drags a
    // single file into their repo; Claude unzips and reads it.
    const files = [{ name: "session.md", bytes: new TextEncoder().encode(buildMarkdown(notes)) }];
    notes.forEach((n, i) => {
      if (n.shot) {
        files.push({
          name: `shots/note-${String(i + 1).padStart(2, "0")}.png`,
          bytes: dataUrlToBytes(n.shot),
        });
      }
    });

    const zipBytes = zipStore(files);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const blob = new Blob([zipBytes], { type: "application/zip" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `idea-capture_${stamp}.zip`;
    document.documentElement.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);

    await setNotes([]);
    await setActive(false);
    removeBar();
    toast("Saved one .zip to Downloads — drag it into your repo for Claude.");
  }

  // ---------- minimal STORED zip writer (no dependency) ----------
  function dataUrlToBytes(dataUrl) {
    const bin = atob(dataUrl.split(",")[1]);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function zipStore(files) {
    const enc = new TextEncoder();
    const u16 = (v) => [v & 0xff, (v >>> 8) & 0xff];
    const u32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
    const local = [];
    const central = [];
    let offset = 0;

    for (const f of files) {
      const name = enc.encode(f.name);
      const crc = crc32(f.bytes);
      const size = f.bytes.length;
      const lfh = [].concat(
        u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0),
        u32(crc), u32(size), u32(size), u16(name.length), u16(0)
      );
      local.push(new Uint8Array(lfh), name, f.bytes);
      const cdr = [].concat(
        u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0),
        u32(crc), u32(size), u32(size), u16(name.length), u16(0), u16(0), u16(0), u16(0),
        u32(0), u32(offset)
      );
      central.push(new Uint8Array(cdr), name);
      offset += lfh.length + name.length + size;
    }

    let centralSize = 0;
    for (const c of central) centralSize += c.length;
    const eocd = new Uint8Array(
      [].concat(
        u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length),
        u32(centralSize), u32(offset), u16(0)
      )
    );

    const parts = [...local, ...central, eocd];
    let total = 0;
    for (const p of parts) total += p.length;
    const out = new Uint8Array(total);
    let pos = 0;
    for (const p of parts) {
      out.set(p, pos);
      pos += p.length;
    }
    return out;
  }

  async function discard() {
    if (!confirm("Discard this capture session and all notes?")) return;
    await setNotes([]);
    await setActive(false);
    removeBar();
  }

  function buildMarkdown(notes) {
    const lines = [];
    lines.push("# Idea Capture session");
    lines.push("");
    lines.push(`_Captured ${new Date().toLocaleString()} · ${notes.length} note(s)._`);
    lines.push("");
    lines.push(
      "Each note below is a region a human boxed on a live page, with their spoken/typed " +
        "instruction. The screenshot shows the **orange rectangle** marking the exact spot. " +
        "Treat each note as: *“at the boxed location, do this.”*"
    );
    lines.push("");
    notes.forEach((n, i) => {
      const idx = i + 1;
      lines.push(`## Note ${idx} — ${n.title || "(untitled page)"}`);
      lines.push("");
      lines.push(`- **URL:** ${n.url}`);
      lines.push(
        `- **Boxed region:** x=${Math.round(n.rect.x)}, y=${Math.round(n.rect.y)}, ` +
          `w=${Math.round(n.rect.w)}, h=${Math.round(n.rect.h)} (CSS px) · ` +
          `viewport ${n.rect.vw}×${n.rect.vh} · scrollY=${n.rect.scrollY}`
      );
      lines.push(`- **Screenshot:** ![note ${idx}](shots/note-${String(idx).padStart(2, "0")}.png)`);
      lines.push("");
      lines.push("> " + (n.text ? n.text.replace(/\n/g, "\n> ") : "_(no text — see screenshot)_"));
      lines.push("");
    });
    return lines.join("\n");
  }

  // ---------- small toast ----------
  function toast(msg) {
    const t = document.createElement("div");
    t.className = "ic-toast";
    t.textContent = msg;
    document.documentElement.appendChild(t);
    setTimeout(() => t.remove(), 5000);
  }

  // ---------- session toggle ----------
  async function toggleSession() {
    const active = await getActive();
    if (active) {
      await finish(); // Done if already running
    } else {
      await setActive(true);
      buildBar();
      await refreshCount();
    }
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === "TOGGLE_SESSION") toggleSession();
  });

  // On (re)load of any page, restore the bar if a session is live.
  getActive().then((active) => {
    if (active) {
      buildBar();
      refreshCount();
    }
  });
})();
