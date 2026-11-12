# ScrollShot

A Chrome extension (Manifest V3) that saves an entire scrolling web page as a single PNG image.

## Installation

1. Download or clone this repository (folder).
2. Open `chrome://extensions` in Chrome.
3. Turn on "Developer mode" in the top right.
4. Click "Load unpacked" and select this folder.

## Usage

1. Open the page you want to capture.
2. Click the ScrollShot icon in the toolbar.
3. Press the save button ("Save full page as image").

The image is saved to your Downloads folder as `scrollshot_<page title>_<timestamp>.png`.

## How it works

- Scrolls the page one screen at a time, captures each screen with `chrome.tabs.captureVisibleTab`, and stitches the captures vertically with `OffscreenCanvas`.
- If the `window` scrolls, the whole page is captured. If only an inner element scrolls, the contents of the largest scroll container are captured.
- When capturing the whole page, `fixed` / `sticky` elements are temporarily hidden from the second screen onward to avoid repeated headers.
- Scrollbars are hidden during capture, and everything is restored afterwards.
- To stay within Chrome's capture rate limit (about 2 per second), the extension waits between captures, so long pages take some time.

## Localization

The UI (button, progress and error messages) is shown in Japanese when Chrome's display language is Japanese, and in English otherwise. Messages live in `_locales/<lang>/messages.json`; to add a language, create a new folder there with a translated `messages.json`.

## Permissions

| Permission | Purpose |
| --- | --- |
| `activeTab` | Capture the current tab |
| `scripting` | Control the scroll position |
| `downloads` | Save the PNG file |

## Limitations

- Pages taller than about 16,384 px after stitching are rejected with an error.
- Scroll containers inside iframes or Shadow DOM are not detected.
- If there are several scroll containers, only the largest one is captured. For inner-scroll pages, content outside the container (such as headers) is not included.
- Does not work on `chrome://` pages, the Chrome Web Store, or the built-in PDF viewer.
- Lazy-loaded images may appear blank if they do not finish loading in time.

## License

[MIT License](LICENSE)
