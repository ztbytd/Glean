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

.glean-floating-widget {
  position: fixed;
  z-index: 2147483646;
  display: flex;
  max-width: calc(100vw - 16px);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}

.glean-fab {
  width: 48px;
  height: 48px;
  box-sizing: border-box;
  border-radius: 50%;
  background: #ffffff;
  border: 1px solid rgba(15, 23, 42, 0.12);
  padding: 0;
  cursor: grab;
  touch-action: none;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.12);
  transition: transform 0.16s, box-shadow 0.16s, background 0.16s;
  user-select: none;
}

.glean-fab:hover {
  background: #f8fafc;
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.16);
}

.is-dragging .glean-fab, .is-dragging .glean-drag-handle { cursor: grabbing; }
.glean-fab-hide {
  position: absolute; top: -5px; right: -5px;
  width: 20px; height: 20px; padding: 0;
  display: flex; align-items: center; justify-content: center;
  border: 1px solid #d1d5db; border-radius: 50%;
  background: #fff; color: #64748b; cursor: pointer;
  font: 16px/1 system-ui; opacity: 0; pointer-events: none;
  transition: opacity 0.15s;
}
.glean-fab-hide[hidden], .glean-floating-status[hidden] { display: none; }
.glean-floating-widget:hover .glean-fab-hide, .glean-floating-widget:focus-within .glean-fab-hide {
  opacity: 1; pointer-events: auto;
}
@media (hover: none) { .glean-fab-hide { opacity: 1; pointer-events: auto; } }
.glean-floating-status {
  position: absolute; width: max-content; max-width: min(260px, calc(100vw - 16px));
  box-sizing: border-box; padding: 7px 10px; border-radius: 8px;
  background: #fff; color: #b91c1c; border: 1px solid #fecaca;
  box-shadow: 0 2px 10px rgba(0,0,0,.12); font-size: 12px;
}

.glean-fab-icon {
  width: 40px;
  height: 40px;
  display: block;
  object-fit: contain;
  pointer-events: none;
}

@media (prefers-color-scheme: dark) {
  .glean-fab-hide { background: #25252b; color: #d1d5db; border-color: #4b5563; }
  .glean-floating-status { background: #25252b; color: #fca5a5; border-color: #7f1d1d; }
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
  user-select: none;
  box-sizing: border-box;
  max-width: calc(100vw - 16px);
}

.glean-drag-handle {
  padding: 0; border: 0; background: none; color: rgba(255,255,255,.8);
  font: 18px/1 system-ui; cursor: grab; touch-action: none; flex-shrink: 0;
}

.glean-progress-text {
  white-space: nowrap;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.glean-progress-bar-bg {
  width: 80px;
  height: 4px;
  background: rgba(255, 255, 255, 0.3);
  border-radius: 2px;
  overflow: hidden;
  flex-shrink: 1;
}

.glean-progress-bar-fill {
  height: 100%;
  background: #fff;
  border-radius: 2px;
  transition: width 0.3s;
}

.glean-ctrl-btn {
  flex-shrink: 0;
  padding: 0;
  white-space: nowrap;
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
