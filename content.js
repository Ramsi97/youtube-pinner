// YouTube Pinner — content script.
// 1) Adds a pin button to every video thumbnail and to the watch page.
// 2) Renders a "Pinned" shelf at the top of the YouTube home page.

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

  // ---------- Pin buttons on thumbnails ----------

  function makePinButton(getVideo, extraClass = "") {
    const btn = document.createElement("button");
    btn.className = `ytp-pin-btn ${extraClass}`.trim();
    btn.type = "button";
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
    for (const item of document.querySelectorAll(ITEM_SELECTOR)) {
      if (item.closest("#ytp-shelf")) continue;
      // Nested lockups inside a rich item would get two buttons; skip inner one.
      if (item.matches("yt-lockup-view-model") && item.parentElement?.closest(ITEM_SELECTOR)) continue;

      const link = item.querySelector('a[href*="/watch?v="]');
      const id = link && YTP.videoIdFromUrl(link.href);
      if (!id) continue;

      // Thumbnail element to anchor the button on.
      const thumb =
        item.querySelector("ytd-thumbnail, a#thumbnail, yt-thumbnail-view-model, a[class*='content-image']") ||
        link;

      let btn = thumb.querySelector(":scope > .ytp-pin-btn");
      // YouTube recycles item elements, so the id can change under us.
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

  // ---------- Pin button on watch page ----------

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

  // ---------- Pinned shelf on the home page ----------

  let shelfRender = null;
  function renderShelf() {
    // Serialize renders so concurrent calls can't insert two shelves.
    shelfRender = (shelfRender || Promise.resolve()).then(doRenderShelf, doRenderShelf);
    return shelfRender;
  }

  async function doRenderShelf() {
    const isHome = location.pathname === "/";
    let shelf = document.getElementById("ytp-shelf");

    if (!isHome) {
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
        <button type="button" class="ytp-toggle">${ytpCollapsed ? "Show" : "Hide"}</button>
      </div>
      <div class="ytp-grid"></div>`;

    shelf.querySelector(".ytp-toggle").addEventListener("click", async () => {
      await chrome.storage.local.set({ ytpCollapsed: !ytpCollapsed });
    });

    const gridEl = shelf.querySelector(".ytp-grid");
    for (const p of pins) {
      const card = document.createElement("div");
      card.className = "ytp-card";
      card.innerHTML = `
        <a class="ytp-card-thumb" href="/watch?v=${encodeURIComponent(p.id)}">
          <img loading="lazy" alt="">
        </a>
        <div class="ytp-card-body">
          <a class="ytp-card-title" href="/watch?v=${encodeURIComponent(p.id)}"></a>
          <div class="ytp-card-channel"></div>
        </div>`;
      card.querySelector("img").src = p.thumb || YTP.thumb(p.id);
      const title = card.querySelector(".ytp-card-title");
      title.textContent = p.title;
      title.title = p.title;
      card.querySelector(".ytp-card-channel").textContent = p.channel || "";

      const unpin = makePinButton(() => p);
      updateButtonState(unpin, p.id);
      card.querySelector(".ytp-card-thumb").appendChild(unpin);
      gridEl.appendChild(card);
    }
  }

  // ---------- Wiring ----------

  async function refreshAll() {
    pinnedIds = new Set((await YTP.getPins()).map((p) => p.id));
    decorateThumbnails();
    decorateWatchPage();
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
      if (location.pathname === "/" && !document.getElementById("ytp-shelf") && pinnedIds.size) renderShelf();
    }, 300);
  }

  new MutationObserver(scheduleDecorate).observe(document.body, { childList: true, subtree: true });
  document.addEventListener("yt-navigate-finish", refreshAll); // YouTube SPA navigation
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && (changes.pins || changes.ytpCollapsed)) refreshAll();
  });

  refreshAll();
})();
