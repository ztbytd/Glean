<img src="extension/src/assets/icons/icon-128.png" width="64" height="64" alt="Glean" />

# Glean Translation

**English** | [简体中文](README.zh-CN.md)

Glean is a Chrome Manifest V3 extension for webpage translation, word explanations, and vocabulary review. The current version is **1.0.3**.

[Changelog](CHANGELOG.md) · [MIT license](LICENSE) · [许可证中文译文](LICENSE.zh-CN.md)

## Install and update

[Download the latest extension](https://github.com/ztbytd/Glean/releases/latest) · [Browse releases](https://github.com/ztbytd/Glean/releases)

1. Extract `glean-translate-v1.0.3.zip` to a permanent folder.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted folder containing `manifest.json`.
4. Click the extension icon to open settings, then add and test an AI service.

To update an unpacked installation, replace the files in its original folder and click **Reload** on the extension management page. Refresh the webpages you want to translate. Updating the same extension installation preserves local settings, vocabulary, and review history.

## Configure an AI service

Open **AI services (AI 接口)** and enter a name, endpoint, and model ID. Enter an API key if the service requires authentication; leave it empty for a local service without authentication. Click **Test connection (测试连接)** to check the connection and streaming response, then **Save (保存)** to store the configuration.

The endpoint can be the service's API root, an address ending in `/v1`, or the full `/chat/completions` URL. For example:

| Field | Example |
| --- | --- |
| Name (名称) | My translation service |
| Base URL | `https://api.example.com/v1` |
| Model (模型) | A model ID supplied by the service |
| API Key | The service's key; leave empty for a local service without authentication |

The extension sends requests directly to the configured OpenAI-compatible Chat Completions service. Translation text and the necessary context are sent to that service. Service settings are stored in `chrome.storage.local`; vocabulary and translation caches are stored locally in IndexedDB.

## Translate webpages

- **Translate a selection:** select text, right-click, and choose **Translate with Glean (用 Glean 翻译)**. For words, the popup shows the translation, explanation, and examples. For sentences, it shows the complete translation and grammar analysis.
- **Translate again:** click **Translate again (重新翻译)** in the popup to bypass the cache and send a new request. Empty responses, errors, and truncated results are not stored as successful translations.
- **Save vocabulary:** after translation completes, click the star. Once saving succeeds, the entry is available in the vocabulary list.
- **Translate a page:** click the floating translation button to add bilingual paragraphs. You can pause, resume, close the translation, and retry failed paragraphs.
- **Shortcuts:** `Alt+G` opens Glean settings; `Esc` closes the selection popup.

Translation caches distinguish context, target language, translation mode, service, and model, and preserve the source text's letter case. An upgrade clears old cache formats while retaining vocabulary and review history.

## Move, hide, and restore the floating icon

Drag the G icon on a webpage and release it to save its position. Use the handle on the left of the translation control bar to move it. Both stay within the viewport when the window becomes smaller.

Hover over the icon and click **×** in its upper-right corner to hide it. To show it again, click the Glean icon in the browser toolbar, open **Appearance (外观)**, and enable **Show webpage floating icon (显示网页悬浮图标)**. **Reset position (重置位置)** on the same row restores the lower-right position. Changes also apply to webpages that are already open.

Hiding the floating icon preserves the page's bilingual content. Selection translation remains available from the right-click menu.

## Vocabulary and review

The vocabulary list supports search, deletion, and filtering for weak words. Each review session selects up to 15 due words and uses meaning selection, word selection, cloze, or spelling questions according to the available entries.

The first answer for each word updates its learning record. An incorrect answer resets the review interval; subsequent attempts reinforce learning without repeatedly increasing long-term proficiency. The results page counts only words actually practiced in that session. If saving fails, the current state is retained and a retry is offered.

Vocabulary can be exported as JSON, CSV, or Anki text. The Anki export handles embedded newlines, tabs, and quotation marks. Select a tab separator when importing it into Anki.

## Settings and statistics

**Translation settings (翻译设置)** lets you choose the target language, enable or disable caching, and set a cache lifetime of 1–720 hours. **Appearance (外观)** supports light, dark, and system themes, plus an animation toggle. Statistics use local dates to count translations, cache hits, and cache misses. Successful translations served from the cache also count toward the translation total.

## Build from source

Use Node.js 24 LTS and pnpm 11.25.0, the versions used by CI. Clone the repository and run:

```powershell
git clone https://github.com/ztbytd/Glean.git
cd Glean/extension
pnpm install --frozen-lockfile
pnpm test
pnpm build
```

The build is written to `extension/dist`. Load that folder on the extension management page.

```powershell
pnpm icons             # Export icon sizes from the transparent master image
pnpm dev               # Development build and hot updates
pnpm test              # All unit, DOM, and integration regression tests
pnpm test:integration  # Translation and error-recovery flows across modules
pnpm test:watch        # Watch tests
pnpm build             # Type checking and production build
pnpm zip               # Build production files and a ZIP matching the version
```

## Architecture

Content scripts manage text selection, the Shadow DOM popup, and bilingual paragraphs. The background Service Worker handles API requests, streaming response parsing, caches, vocabulary, and statistics. The settings page manages AI services, vocabulary review, and local data. These three environments communicate through Chrome messages and Ports.

Technology stack: TypeScript, Vite, CRXJS, IndexedDB, Vitest, and jsdom.

GitHub Actions runs the full regression suite and production packaging on every push to `main` and every pull request. The current version has 169 automated tests.

## License

[MIT license (English)](LICENSE) · [中文译文](LICENSE.zh-CN.md)
