import type { ThemeMode } from './types';

export function applyTheme(theme: ThemeMode, root: HTMLElement = document.documentElement) { root.dataset.theme = theme; }
