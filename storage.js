// Shared storage helpers (used by content script and popup).
const YTP = {
  KEY: "pins",

  async getPins() {
    const data = await chrome.storage.local.get(YTP.KEY);
    return data[YTP.KEY] || [];
  },

  async setPins(pins) {
    await chrome.storage.local.set({ [YTP.KEY]: pins });
  },

  async isPinned(id) {
    return (await YTP.getPins()).some((p) => p.id === id);
  },

  async addPin(video) {
    const pins = await YTP.getPins();
    if (pins.some((p) => p.id === video.id)) return;
    pins.unshift({ ...video, pinnedAt: Date.now() });
    await YTP.setPins(pins);
  },

  async removePin(id) {
    await YTP.setPins((await YTP.getPins()).filter((p) => p.id !== id));
  },

  async togglePin(video) {
    if (await YTP.isPinned(video.id)) {
      await YTP.removePin(video.id);
      return false;
    }
    await YTP.addPin(video);
    return true;
  },

  async movePin(id, delta) {
    const pins = await YTP.getPins();
    const i = pins.findIndex((p) => p.id === id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= pins.length) return;
    [pins[i], pins[j]] = [pins[j], pins[i]];
    await YTP.setPins(pins);
  },

  // Extract an 11-char video id from any YouTube URL form.
  videoIdFromUrl(url) {
    try {
      const u = new URL(url, "https://www.youtube.com");
      if (u.hostname === "youtu.be") return u.pathname.slice(1, 12) || null;
      if (u.searchParams.get("v")) return u.searchParams.get("v");
      const m = u.pathname.match(/\/(?:shorts|embed|live)\/([\w-]{11})/);
      return m ? m[1] : null;
    } catch {
      return null;
    }
  },

  thumb(id) {
    return `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
  },
};
