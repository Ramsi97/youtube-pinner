# YouTube Pinner 📌

A Chrome extension that lets you pin YouTube videos so they always show at the **top of your YouTube home page**.

## Features

- **Pin from any thumbnail**: hover a video on the home page, search results, sidebar or a channel page and click the pin button.
- **Pin from the watch page**: a "Pin" button next to Like / Share.
- **Pinned shelf**: your pinned videos appear in a "Pinned" row above the recommendations. You can collapse it.
- **Manage pins from the popup**: reorder pins, unpin them, or paste a YouTube link to pin it directly.
- **Private**: pins are stored locally in your browser (`chrome.storage.local`). Nothing is sent anywhere.
- Works with YouTube's light and dark themes.

## Install (developer mode)

1. Clone this repo:
   ```bash
   git clone https://github.com/Ramsi97/youtube-pinner.git
   ```
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the `youtube-pinner` folder.
5. Open [youtube.com](https://www.youtube.com), hover a thumbnail and click 📌.

## Project structure

```
youtube-pinner/
├── manifest.json   # Extension config (Manifest V3)
├── storage.js      # Pin storage helpers (shared)
├── content.js      # Pin buttons + home page "Pinned" shelf
├── content.css     # Styles injected into YouTube
├── popup.html      # Toolbar popup UI
└── popup.js        # Popup logic (list, reorder, add by link)
```

## Ideas / roadmap

- Sync pins across devices (`chrome.storage.sync`)
- Pin folders / tags
- Drag-and-drop reordering
- Option to hide pinned videos from the normal feed to avoid duplicates

## License

MIT
