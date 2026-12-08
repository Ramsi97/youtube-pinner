const list = document.getElementById("list");
const form = document.getElementById("add");
const input = document.getElementById("url");
const error = document.getElementById("error");

async function render() {
  const pins = await YTP.getPins();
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

    const img = document.createElement("img");
    img.src = p.thumb || YTP.thumb(p.id);
    img.alt = "";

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

    li.append(img, info, actions);
    list.appendChild(li);
  });
}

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
  await YTP.addPin({
    id,
    title: meta.title || "Untitled video",
    channel: meta.channel || "",
    thumb: YTP.thumb(id),
  });
  input.value = "";
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.pins) render();
});

render();
