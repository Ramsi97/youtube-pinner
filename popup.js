const list = document.getElementById("list");
const form = document.getElementById("add");
const input = document.getElementById("url");
const error = document.getElementById("error");
const status = document.getElementById("status");

// ---------- Pin list ----------

async function render() {
  const [pins, progress] = await Promise.all([YTP.getPins(), YTP.getProgress()]);
  list.replaceChildren();

  if (!pins.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "No pinned videos yet. Hover a thumbnail on YouTube and click the pin.";
    list.appendChild(li);
    return;
  }

  pins.forEach((p, i) => {
    const li = document.createElement("li");
    const url = `https://www.youtube.com/watch?v=${encodeURIComponent(p.id)}`;
    const frac = progress[p.id] || 0;
    const watched = frac >= YTP.WATCHED_AT;
    li.classList.toggle("watched", watched);

    const thumb = document.createElement("div");
    thumb.className = "thumb";
    const img = document.createElement("img");
    img.src = p.thumb || YTP.thumb(p.id);
    img.alt = "";
    thumb.appendChild(img);
    if (frac > 0.01) {
      const bar = document.createElement("div");
      bar.className = "bar";
      const fill = document.createElement("div");
      fill.style.width = `${Math.min(100, frac * 100).toFixed(1)}%`;
      bar.appendChild(fill);
      thumb.appendChild(bar);
    }

    const info = document.createElement("div");
    info.className = "info";
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.textContent = p.title;
    a.title = p.title;
    const ch = document.createElement("div");
    ch.className = "channel";
    ch.textContent = p.channel || "";
    if (watched) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = "Watched";
      ch.appendChild(tag);
    }
    info.append(a, ch);

    const actions = document.createElement("div");
    actions.className = "actions";
    const btn = (label, title, onClick, disabled = false) => {
      const b = document.createElement("button");
      b.textContent = label;
      b.title = title;
      b.disabled = disabled;
      b.addEventListener("click", onClick);
      return b;
    };
    actions.append(
      btn("▲", "Move up", () => YTP.movePin(p.id, -1), i === 0),
      btn("▼", "Move down", () => YTP.movePin(p.id, 1), i === pins.length - 1),
      btn("✕", "Unpin", () => YTP.removePin(p.id))
    );

    li.append(thumb, info, actions);
    list.appendChild(li);
  });
}

// ---------- Add by link ----------

// Fetch the real title/channel via YouTube's public oEmbed endpoint.
async function fetchMeta(id) {
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`
    );
    if (!res.ok) return {};
    const data = await res.json();
    return { title: data.title, channel: data.author_name };
  } catch {
    return {};
  }
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  error.textContent = "";
  const id = YTP.videoIdFromUrl(input.value.trim());
  if (!id) {
    error.textContent = "That doesn't look like a YouTube video link.";
    return;
  }
  if (await YTP.isPinned(id)) {
    error.textContent = "That video is already pinned.";
    return;
  }
  const meta = await fetchMeta(id);
  await YTP.addPin({ id, title: meta.title || "Untitled video", channel: meta.channel || "" });
  input.value = "";
});

// ---------- Settings ----------

async function loadSettings() {
  const s = await YTP.getSettings();
  for (const key of Object.keys(YTP.DEFAULT_SETTINGS)) {
    document.getElementById(key).checked = !!s[key];
  }
}

for (const key of Object.keys(YTP.DEFAULT_SETTINGS)) {
  document.getElementById(key).addEventListener("change", (e) => YTP.setSetting(key, e.target.checked));
}

// ---------- Export / import ----------

document.getElementById("export").addEventListener("click", async () => {
  const blob = new Blob([await YTP.exportJson()], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `youtube-pins-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  status.textContent = "Exported.";
});

// Extension popups close as soon as a file picker opens (notably on Linux),
// so the import runs from the same page opened in a full tab.
const inTab = new URLSearchParams(location.search).has("tab");
if (inTab) {
  document.body.classList.add("tab");
  status.textContent = "Click “Import pins” and choose a youtube-pins JSON file.";
}

const importFile = document.getElementById("importFile");
document.getElementById("import").addEventListener("click", () => {
  if (inTab) {
    importFile.click();
  } else {
    chrome.tabs.create({ url: chrome.runtime.getURL("popup.html?tab=1") });
    window.close();
  }
});
importFile.addEventListener("change", async () => {
  const file = importFile.files[0];
  importFile.value = "";
  if (!file) return;
  try {
    const added = await YTP.importJson(await file.text());
    status.textContent = added ? `Imported ${added} pin${added === 1 ? "" : "s"}.` : "Nothing new to import.";
  } catch (err) {
    status.textContent = `Import failed: ${err.message}`;
  }
});

// ---------- Live updates ----------

chrome.storage.onChanged.addListener((changes, area) => {
  const keys = Object.keys(changes);
  if (area === "sync" && keys.includes(YTP.SETTINGS_KEY)) loadSettings();
  if (
    (area === "sync" && keys.some((k) => k === YTP.ORDER_KEY || k.startsWith(YTP.PIN_PREFIX))) ||
    (area === "local" && keys.includes(YTP.PROGRESS_KEY))
  ) {
    render();
  }
});

loadSettings();
render();
