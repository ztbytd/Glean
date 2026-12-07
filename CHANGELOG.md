**English** | [简体中文](CHANGELOG.zh-CN.md)

# Changelog

[Back to README](README.md)

## 1.0.3 — 2026-12-06

- Made the floating icon and translation control bar draggable. Their relative positions are saved, and both remain within the viewport when the window changes size.
- Added hiding for the floating icon, an appearance setting to restore it, and a position reset. Changes sync to existing webpages and settings pages that are already open.
- Hiding preserves bilingual content, and dragging does not start translation. Failed saves restore the previous state.
- Expanded regression coverage to 169 tests, including dragging, visibility restoration, configuration compatibility, and cross-page synchronization.

## 1.0.2 — 2026-12-06

- Introduced the folded-page G icon and unified branding in the toolbar, settings page, translation popup, and page translation button.
- Added transparent PNG icons at 16, 32, 48, 128, and 512 pixels, retaining the high-resolution master image.
- Updated the icon generation script to export actual sizes from the master image, replacing the old placeholder script.

## 1.0.1 — 2026-12-06

- Empty responses, API errors, and truncated results now show a failure and are no longer cached as successful translations. Old cache formats and invalid entries are cleared automatically.
- Added **Translate again (重新翻译)** to bypass the cache. Cache entries distinguish context, mode, endpoint, model, and letter case.
- Fixed streaming parsing, timeouts, cancellation, and connection tests. Improved failure feedback and retries for page translation paragraphs.
- Fixed vocabulary saving, scoring for an initial incorrect answer, review sessions, concurrent statistics updates, configuration saving, and local transaction commits.
- Fixed themes, popup viewport boundaries, narrow-screen settings layouts, webpage text extraction, and table translation structure.
- Added 152 unit, DOM, and cross-module regression tests, along with GitHub Actions testing and production packaging.
