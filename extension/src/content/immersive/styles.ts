/** Styles injected into the page <head> for translation blocks */
export const IMMERSIVE_STYLES = `
.glean-immersive-translation {
  border-left: 3px solid #8b5cf6;
  background: rgba(139, 92, 246, 0.06);
  font-style: italic;
  padding: 4px 8px;
  margin: 4px 0;
  font-size: inherit;
  line-height: 1.6;
  color: inherit;
}

/* Inline mode for nav items — no border/background, just appended text */
.glean-immersive-inline {
  border-left: none !important;
  background: none !important;
  padding: 0 !important;
  margin: 0 0 0 0.4em !important;
  font-size: 0.9em !important;
  opacity: 0.8;
  display: inline !important;
  width: auto !important;
  flex: none !important;
}

@media (prefers-color-scheme: dark) {
  .glean-immersive-translation {
    background: rgba(139, 92, 246, 0.12);
    border-left-color: #a78bfa;
  }
}
`;

/** Styles for the floating button Shadow DOM */
export const FLOATING_BUTTON_CSS = `
:host {
  all: initial;
}

.glean-fab {
  position: fixed;
  bottom: 32px;
  right: 32px;
  width: 48px;
  height: 48px;
  box-sizing: border-box;
  border-radius: 50%;
  background: #ffffff;
  border: 1px solid rgba(15, 23, 42, 0.12);
  padding: 0;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.12);
  z-index: 2147483646;
  transition: transform 0.16s, box-shadow 0.16s, background 0.16s;
  user-select: none;
}

.glean-fab:hover {
  transform: translateY(-1px);
  background: #f8fafc;
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.16);
}

.glean-fab-icon {
  width: 40px;
  height: 40px;
  display: block;
  object-fit: contain;
  pointer-events: none;
}

@media (prefers-color-scheme: dark) {
  .glean-fab {
    background: #25252b;
    border-color: rgba(255, 255, 255, 0.14);
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.25);
  }

  .glean-fab:hover {
    background: #303037;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.3);
  }
}

.glean-control-bar {
  position: fixed;
  bottom: 32px;
  right: 32px;
  display: flex;
  align-items: center;
  gap: 10px;
  background: linear-gradient(135deg, #8b5cf6, #6d28d9);
  color: #fff;
  padding: 8px 16px;
  border-radius: 24px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  font-size: 13px;
  box-shadow: 0 4px 12px rgba(139, 92, 246, 0.4);
  z-index: 2147483646;
  user-select: none;
}

.glean-progress-text {
  white-space: nowrap;
  min-width: 80px;
}

.glean-progress-bar-bg {
  width: 80px;
  height: 4px;
  background: rgba(255, 255, 255, 0.3);
  border-radius: 2px;
  overflow: hidden;
}

.glean-progress-bar-fill {
  height: 100%;
  background: #fff;
  border-radius: 2px;
  transition: width 0.3s;
}

.glean-ctrl-btn {
  background: rgba(255, 255, 255, 0.2);
  border: none;
  color: #fff;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  transition: background 0.2s;
}

.glean-ctrl-btn:hover {
  background: rgba(255, 255, 255, 0.35);
}
`;
