// Shared storage helpers (used by content script and popup).
//
// Pins and settings live in chrome.storage.sync so they follow the user's
// Google account across devices. sync has an ~8 KB per-item limit, so each pin
// is stored under its own key ("pin_<id>") and "pinOrder" keeps the order.
//
// Watch progress and UI state change often, so they stay in chrome.storage.local
// (sync has strict write-rate limits).

const YTP = {
  ORDER_KEY: "pinOrder",
  PIN_PREFIX: "pin_",
  SETTINGS_KEY: "settings",
  PROGRESS_KEY: "progress",
  DEFAULT_SETTINGS: { autoUnpin: false, hideInFeed: false },
  WATCHED_AT: 0.9, // fraction of a video that counts as "watched"

  // ---------- Pins ----------

  async getPins() {
    await YTP.migrate();
    const all = await chrome.storage.sync.get(null);
    const order = all[YTP.ORDER_KEY] || [];
    const pins = order.map((id) => all[YTP.PIN_PREFIX + id]).filter(Boolean);
    // Recover pins whose id is missing from the order list (e.g. sync conflict).
    for (const [key, val] of Object.entries(all)) {
      if (key.startsWith(YTP.PIN_PREFIX) && !order.includes(val.id)) pins.push(val);
    }
    return pins;
  },

  // Replace the whole pin list (order + contents).
  async setPins(pins) {
    const all = await chrome.storage.sync.get(null);
    const keep = new Set(pins.map((p) => YTP.PIN_PREFIX + p.id));
    const stale = Object.keys(all).filter((k) => k.startsWith(YTP.PIN_PREFIX) && !keep.has(k));
    const data = { [YTP.ORDER_KEY]: pins.map((p) => p.id) };
    for (const p of pins) data[YTP.PIN_PREFIX + p.id] = YTP.clean(p);
    await chrome.storage.sync.set(data);
    if (stale.length) await chrome.storage.sync.remove(stale);
  },

  async getOrder() {
    return (await YTP.getPins()).map((p) => p.id);
  },

  async isPinned(id) {
    const key = YTP.PIN_PREFIX + id;
    return key in (await chrome.storage.sync.get(key));
  },

  async addPin(video) {
    if (await YTP.isPinned(video.id)) return;
    const order = await YTP.getOrder();
    await chrome.storage.sync.set({
      [YTP.PIN_PREFIX + video.id]: YTP.clean({ ...video, pinnedAt: Date.now() }),
      [YTP.ORDER_KEY]: [video.id, ...order],
    });
  },

  async removePin(id) {
    const order = (await YTP.getOrder()).filter((x) => x !== id);
    await chrome.storage.sync.set({ [YTP.ORDER_KEY]: order });
    await chrome.storage.sync.remove(YTP.PIN_PREFIX + id);
  },

  async togglePin(video) {
    if (await YTP.isPinned(video.id)) {
      await YTP.removePin(video.id);
      return false;
    }
    await YTP.addPin(video);
    return true;
  },

  // Save a new order (array of ids). Only the order key is written.
  async reorder(ids) {
    await chrome.storage.sync.set({ [YTP.ORDER_KEY]: ids });
  },

  async movePin(id, delta) {
    const order = await YTP.getOrder();
    const i = order.indexOf(id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    await YTP.reorder(order);
  },

  // Keep stored pins small and well-formed.
  clean(p) {
    return {
      id: String(p.id),
      title: String(p.title || "Untitled video").slice(0, 200),
      channel: String(p.channel || "").slice(0, 100),
      thumb: YTP.thumb(p.id),
      pinnedAt: Number(p.pinnedAt) || Date.now(),
    };
  },

  // One-time move of pins saved by v1.0 (chrome.storage.local "pins" array).
  _migrated: null,
  migrate() {
    YTP._migrated ||= (async () => {
      const { pins } = await chrome.storage.local.get("pins");
      if (!Array.isArray(pins)) return;
      const existing = await chrome.storage.sync.get(YTP.ORDER_KEY);
      const order = existing[YTP.ORDER_KEY] || [];
      const data = {};
      const newIds = [];
      for (const p of pins) {
        if (!YTP.isValidId(p?.id) || order.includes(p.id)) continue;
        data[YTP.PIN_PREFIX + p.id] = YTP.clean(p);
        newIds.push(p.id);
      }
      data[YTP.ORDER_KEY] = [...order, ...newIds];
      await chrome.storage.sync.set(data);
      await chrome.storage.local.remove("pins");
    })();
    return YTP._migrated;
  },

  // ---------- Export / import ----------

  async exportJson() {
    const pins = await YTP.getPins();
    return JSON.stringify({ app: "youtube-pinner", version: 1, exportedAt: new Date().toISOString(), pins }, null, 2);
  },

  // Merge pins from an exported file. Returns how many were added.
  async importJson(text) {
    const data = JSON.parse(text);
    const incoming = Array.isArray(data) ? data : data?.pins;
    if (!Array.isArray(incoming)) throw new Error("No pins found in this file.");
    const pins = await YTP.getPins();
    const have = new Set(pins.map((p) => p.id));
    let added = 0;
    for (const p of incoming) {
      if (!YTP.isValidId(p?.id) || have.has(p.id)) continue;
      pins.push(YTP.clean(p));
      have.add(p.id);
      added++;
    }
    if (added) await YTP.setPins(pins);
    return added;
  },

  // ---------- Settings ----------

  async getSettings() {
    const { [YTP.SETTINGS_KEY]: s } = await chrome.storage.sync.get(YTP.SETTINGS_KEY);
    return { ...YTP.DEFAULT_SETTINGS, ...s };
  },

  async setSetting(key, value) {
    const s = await YTP.getSettings();
    await chrome.storage.sync.set({ [YTP.SETTINGS_KEY]: { ...s, [key]: value } });
  },

  // ---------- Watch progress (local only) ----------

  async getProgress() {
    const { [YTP.PROGRESS_KEY]: p } = await chrome.storage.local.get(YTP.PROGRESS_KEY);
    return p || {};
  },

  async setProgress(id, fraction) {
    const p = await YTP.getProgress();
    // Never go backwards once a video is watched (rewatching shouldn't reset it).
    if ((p[id] || 0) >= YTP.WATCHED_AT && fraction < YTP.WATCHED_AT) return;
    p[id] = Math.round(Math.min(1, Math.max(0, fraction)) * 1000) / 1000;
    await chrome.storage.local.set({ [YTP.PROGRESS_KEY]: p });
  },

  // ---------- Utils ----------

  isValidId(id) {
    return typeof id === "string" && /^[\w-]{11}$/.test(id);
  },

  // Extract an 11-char video id from any YouTube URL form.
  videoIdFromUrl(url) {
    try {
      const u = new URL(url, "https://www.youtube.com");
      let id = null;
      if (u.hostname === "youtu.be") id = u.pathname.slice(1, 12);
      else if (u.searchParams.get("v")) id = u.searchParams.get("v");
      else id = u.pathname.match(/\/(?:shorts|embed|live)\/([\w-]{11})/)?.[1];
      return YTP.isValidId(id) ? id : null;
    } catch {
      return null;
    }
  },

  thumb(id) {
    return `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
  },
};
