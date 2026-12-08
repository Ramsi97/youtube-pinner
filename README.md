# YouTube Pinner 📌

A Chrome extension that lets you pin YouTube videos so they always show at the **top of your YouTube home page**.

## Features

- **Pin from any thumbnail**: hover a video on the home page, search results, sidebar or a channel page and click the pin button.
- **Pin from the watch page**: a "Pin" button next to Like / Share.
- **Pinned shelf**: your pinned videos appear in a "Pinned" row above the recommendations. You can collapse it.
- **Drag-and-drop reordering**: drag cards in the Pinned row to change their order.
- **Sync across devices**: pins and settings sync through your Google account (`chrome.storage.sync`), with no server involved.
- **Watch progress**: pinned cards show a progress bar and a "Watched" badge once you've seen 90% of a video.
- **Auto-unpin (optional)**: automatically removes a pin when you finish watching it.
- **Hide from feed (optional)**: hides pinned videos from the regular home feed so they don't show up twice.
- **Export / import**: back up your pins to a JSON file or restore them on another browser.
- **Manage pins from the popup**: reorder pins, unpin them, or paste a YouTube link to pin it directly.
- **Private**: no external servers. Pins live in your browser's storage (synced by Chrome if you're signed in).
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
├── storage.js      # Pin storage (sync), settings, progress, export/import
├── content.js      # Pin buttons, home page shelf, drag & drop, progress tracking
├── content.css     # Styles injected into YouTube
├── popup.html      # Toolbar popup UI
└── popup.js        # Popup logic (list, reorder, add by link, settings, backup)
```

## Ideas / roadmap

- Pin folders / tags
- Keyboard shortcut to pin the current video

## License

MIT
