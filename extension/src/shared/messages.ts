import type { MessageResponse, MessageType } from './types';

export async function sendMessage<T>(type: MessageType, payload?: unknown): Promise<T> {
  const response = await chrome.runtime.sendMessage({ type, payload }) as MessageResponse<T> | undefined;
  if (!response?.success) throw new Error(response?.error || '操作失败，请重试');
  return response.data as T;
}

export function showError(container: HTMLElement, error: unknown) {
  let element = container.querySelector<HTMLElement>(':scope > .page-error');
  if (!element) {
    element = document.createElement('div'); element.className = 'page-error'; element.setAttribute('role', 'alert');
    container.prepend(element);
  }
  element.textContent = error instanceof Error ? error.message : String(error);
}

export function clearError(container: HTMLElement) { container.querySelector(':scope > .page-error')?.remove(); }
