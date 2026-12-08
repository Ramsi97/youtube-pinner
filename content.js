// YouTube Pinner — content script.
// 1) Adds a pin button to every video thumbnail and to the watch page.
// 2) Renders a draggable "Pinned" shelf at the top of the YouTube home page.
// 3) Tracks watch progress of pinned videos (optionally auto-unpins when done).
// 4) Optionally hides pinned videos from the regular home feed.

(() => {
  const PIN_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M16 9V4h1a1 1 0 0 0 0-2H7a1 1 0 0 0 0 2h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z"/></svg>`;

  // Containers YouTube uses for a single video item (old + new layouts).
  const ITEM_SELECTOR = [
    "ytd-rich-item-renderer",
    "ytd-video-renderer",
    "ytd-grid-video-renderer",
    "ytd-compact-video-renderer",
    "ytd-playlist-video-renderer",
    "yt-lockup-view-model",
  ].join(",");

  let pinnedIds = new Set();
  let settings = { ...YTP.DEFAULT_SETTINGS };
  let progress = {};

  const isHome = () => location.pathname === "/";

  // ---------- Metadata extraction ----------

  function textOf(el) {
    return (el?.getAttribute?.("title") || el?.textContent || "").trim();
  }

  function metaFromItem(item, id) {
    const title =
      textOf(item.querySelector("#video-title")) ||
      textOf(item.querySelector("h3 a, h3")) ||
      textOf(item.querySelector("a[title]")) ||
      "Untitled video";
    const channel =
      textOf(item.querySelector("ytd-channel-name a, ytd-channel-name #text")) ||
      textOf(item.querySelector('a[href^="/@"], a[href^="/channel/"]')) ||
      "";
    return { id, title, channel, thumb: YTP.thumb(id) };
  }

  function metaFromWatchPage(id) {
    const root = document.querySelector("ytd-watch-metadata") || document;
    return {
      id,
      title:
        textOf(root.querySelector("h1 yt-formatted-string, h1")) ||
        document.title.replace(/ - YouTube$/, ""),
      channel: textOf(root.querySelector("ytd-channel-name a")),
      thumb: YTP.thumb(id),
    };
  }

  // ---------- Pin buttons ----------

  function makePinButton(getVideo, extraClass = "") {
    const btn = document.createElement("button");
    btn.className = `ytp-pin-btn ${extraClass}`.trim();
    btn.type = "button";
    btn.draggable = false;
    btn.innerHTML = PIN_ICON;
    btn.addEventListener(
      "click",
      async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const video = getVideo();
        if (!video) return;
        await YTP.togglePin(video); // storage listener refreshes the UI
      },
      true
    );
    return btn;
  }

  function updateButtonState(btn, id) {
    const on = pinnedIds.has(id);
    btn.classList.toggle("ytp-pinned", on);
    btn.title = on ? "Unpin video" : "Pin to top of home page";
    btn.setAttribute("aria-pressed", String(on));
  }

  function decorateThumbnails() {
    const hide = settings.hideInFeed && isHome();

    for (const item of document.querySelectorAll(ITEM_SELECTOR)) {
      if (item.closest("#ytp-shelf")) continue;
      // Nested lockups inside a rich item would get two buttons; skip inner one.
      if (item.matches("yt-lockup-view-model") && item.parentElement?.closest(ITEM_SELECTOR)) continue;

      const link = item.querySelector('a[href*="/watch?v="]');
      const id = link && YTP.videoIdFromUrl(link.href);
      if (!id) {
        item.classList.remove("ytp-hidden");
        continue;
      }

      // Hide pinned videos from the regular home feed (they're already in the shelf).
      item.classList.toggle("ytp-hidden", hide && pinnedIds.has(id));

      // Thumbnail element to anchor the button on.
      const thumb =
        item.querySelector("ytd-thumbnail, a#thumbnail, yt-thumbnail-view-model, a[class*='content-image']") ||
        link;

      let btn = thumb.querySelector(":scope > .ytp-pin-btn");
      // YouTube recycles item elements, so the id can change under us —
      // the button resolves the video at click time.
      if (!btn) {
        thumb.classList.add("ytp-thumb-host");
        btn = makePinButton(() => {
          const l = item.querySelector('a[href*="/watch?v="]');
          const vid = l && YTP.videoIdFromUrl(l.href);
          return vid ? metaFromItem(item, vid) : null;
        });
        thumb.appendChild(btn);
      }
      btn.dataset.videoId = id;
      updateButtonState(btn, id);
    }
  }

  function decorateWatchPage() {
    if (location.pathname !== "/watch") return;
    const id = YTP.videoIdFromUrl(location.href);
    const actions =
      document.querySelector("ytd-watch-metadata #top-level-buttons-computed") ||
      document.querySelector("ytd-watch-metadata #actions");
    if (!id || !actions) return;

    let btn = document.getElementById("ytp-watch-pin");
    if (!btn) {
      btn = makePinButton(() => metaFromWatchPage(YTP.videoIdFromUrl(location.href)), "ytp-watch-btn");
      btn.id = "ytp-watch-pin";
      btn.insertAdjacentHTML("beforeend", "<span class='ytp-watch-label'></span>");
    }
    if (btn.parentElement !== actions) actions.prepend(btn);
    updateButtonState(btn, id);
    const label = btn.querySelector(".ytp-watch-label");
    const text = pinnedIds.has(id) ? "Pinned" : "Pin";
    if (label.textContent !== text) label.textContent = text;
  }

  // ---------- Watch progress tracking ----------

  const trackedVideos = new WeakSet();
  const lastFraction = {}; // per video id, this page session only
  let lastSaveAt = 0;

  function trackPlayer() {
    if (location.pathname !== "/watch") return;
    const video = document.querySelector("#movie_player video.html5-main-video, #movie_player video");
    if (!video || trackedVideos.has(video)) return;
    trackedVideos.add(video);

    const onTick = async (ended) => {
      const id = YTP.videoIdFromUrl(location.href);
      const player = document.getElementById("movie_player");
      if (!id || !video.duration || player?.classList.contains("ad-showing")) return;

      const fraction = ended ? 1 : video.currentTime / video.duration;
      const prev = lastFraction[id] ?? 0;
      lastFraction[id] = fraction;
      if (!pinnedIds.has(id)) return;

      const crossed = prev < YTP.WATCHED_AT && fraction >= YTP.WATCHED_AT;
      const now = Date.now();
      if (!crossed && now - lastSaveAt < 10000) return; // throttle writes
      lastSaveAt = now;
      await YTP.setProgress(id, fraction);

      // Only auto-unpin when the user actually finishes it in this session,
      // not when they pin a video that's already near the end.
      if (crossed && settings.autoUnpin) await YTP.removePin(id);
    };

    video.addEventListener("timeupdate", () => onTick(false));
    video.addEventListener("ended", () => onTick(true));
    video.addEventListener("pause", () => {
      lastSaveAt = 0; // save on pause so progress isn't lost
      onTick(false);
    });
  }

  // ---------- Pinned shelf on the home page ----------

  let shelfRender = null;
  function renderShelf() {
    // Serialize renders so concurrent calls can't insert two shelves.
    shelfRender = (shelfRender || Promise.resolve()).then(doRenderShelf, doRenderShelf);
    return shelfRender;
  }

  async function doRenderShelf() {
    let shelf = document.getElementById("ytp-shelf");

    if (!isHome()) {
      shelf?.remove();
      return;
    }

    const grid = document.querySelector('ytd-browse[page-subtype="home"] ytd-rich-grid-renderer');
    const contents = grid?.querySelector("#contents");
    if (!contents) return;

    const pins = await YTP.getPins();
    if (!pins.length) {
      shelf?.remove();
      return;
    }

    if (!shelf) {
      shelf = document.createElement("section");
      shelf.id = "ytp-shelf";
    }
    if (shelf.nextElementSibling !== contents) contents.before(shelf);

    const { ytpCollapsed } = await chrome.storage.local.get("ytpCollapsed");
    shelf.classList.toggle("ytp-collapsed", !!ytpCollapsed);

    shelf.innerHTML = `
      <div class="ytp-shelf-header">
        <h2>${PIN_ICON}<span>Pinned</span><span class="ytp-count">${pins.length}</span></h2>
        <span class="ytp-hint">Drag to reorder</span>
        <button type="button" class="ytp-toggle">${ytpCollapsed ? "Show" : "Hide"}</button>
      </div>
      <div class="ytp-grid"></div>`;

    shelf.querySelector(".ytp-toggle").addEventListener("click", async () => {
      await chrome.storage.local.set({ ytpCollapsed: !ytpCollapsed });
    });

    const gridEl = shelf.querySelector(".ytp-grid");
    for (const p of pins) gridEl.appendChild(makeCard(p));
    enableDragReorder(gridEl);
  }

  function makeCard(p) {
    const href = `/watch?v=${encodeURIComponent(p.id)}`;
    const card = document.createElement("div");
    card.className = "ytp-card";
    card.draggable = true;
    card.dataset.videoId = p.id;
    card.innerHTML = `
      <a class="ytp-card-thumb" href="${href}" draggable="false">
        <img loading="lazy" alt="" draggable="false">
      </a>
      <div class="ytp-card-body">
        <a class="ytp-card-title" href="${href}" draggable="false"></a>
        <div class="ytp-card-channel"></div>
      </div>`;
    card.querySelector("img").src = p.thumb || YTP.thumb(p.id);
    const title = card.querySelector(".ytp-card-title");
    title.textContent = p.title;
    title.title = p.title;
    card.querySelector(".ytp-card-channel").textContent = p.channel || "";

    const thumb = card.querySelector(".ytp-card-thumb");
    const frac = progress[p.id] || 0;
    if (frac >= YTP.WATCHED_AT) {
      card.classList.add("ytp-watched");
      thumb.insertAdjacentHTML("beforeend", `<span class="ytp-badge">Watched</span>`);
    }
    if (frac > 0.01) {
      const bar = document.createElement("div");
      bar.className = "ytp-progress";
      bar.innerHTML = `<div style="width:${Math.min(100, frac * 100).toFixed(1)}%"></div>`;
      thumb.appendChild(bar);
    }

    const unpin = makePinButton(() => p);
    updateButtonState(unpin, p.id);
    thumb.appendChild(unpin);
    return card;
  }

  function enableDragReorder(gridEl) {
    let dragged = null;

    const clearMarkers = () =>
      gridEl.querySelectorAll(".ytp-drop-before, .ytp-drop-after").forEach((el) =>
        el.classList.remove("ytp-drop-before", "ytp-drop-after")
      );

    gridEl.addEventListener("dragstart", (e) => {
      dragged = e.target.closest?.(".ytp-card");
      if (!dragged) return;
      dragged.classList.add("ytp-dragging");
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", dragged.dataset.videoId);
    });

    gridEl.addEventListener("dragover", (e) => {
      const target = e.target.closest?.(".ytp-card");
      if (!dragged || !target || target === dragged) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      const r = target.getBoundingClientRect();
      const after = e.clientX > r.left + r.width / 2;
      clearMarkers();
      target.classList.add(after ? "ytp-drop-after" : "ytp-drop-before");
    });

    gridEl.addEventListener("drop", async (e) => {
      const target = e.target.closest?.(".ytp-card");
      if (!dragged || !target || target === dragged) return;
      e.preventDefault();
      const after = target.classList.contains("ytp-drop-after");
      clearMarkers();
      target[after ? "after" : "before"](dragged);
      const ids = [...gridEl.querySelectorAll(".ytp-card")].map((c) => c.dataset.videoId);
      await YTP.reorder(ids);
    });

    gridEl.addEventListener("dragend", () => {
      dragged?.classList.remove("ytp-dragging");
      dragged = null;
      clearMarkers();
    });
  }

  // ---------- Wiring ----------

  async function refreshAll() {
    const [pins, s, prog] = await Promise.all([YTP.getPins(), YTP.getSettings(), YTP.getProgress()]);
    pinnedIds = new Set(pins.map((p) => p.id));
    settings = s;
    progress = prog;
    decorateThumbnails();
    decorateWatchPage();
    trackPlayer();
    await renderShelf();
  }

  let scheduled = false;
  function scheduleDecorate() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      decorateThumbnails();
      decorateWatchPage();
      trackPlayer();
      if (isHome() && !document.getElementById("ytp-shelf") && pinnedIds.size) renderShelf();
    }, 300);
  }

  new MutationObserver(scheduleDecorate).observe(document.body, { childList: true, subtree: true });
  document.addEventListener("yt-navigate-finish", refreshAll); // YouTube SPA navigation

  chrome.storage.onChanged.addListener((changes, area) => {
    const keys = Object.keys(changes);
    const relevant =
      area === "sync"
        ? keys.some((k) => k === YTP.ORDER_KEY || k === YTP.SETTINGS_KEY || k.startsWith(YTP.PIN_PREFIX))
        : keys.includes("ytpCollapsed") || (keys.includes(YTP.PROGRESS_KEY) && isHome());
    if (relevant) refreshAll();
  });

  refreshAll();
})();
