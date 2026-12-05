import { TranslationQueue, type TextBlock, type QueueState, type TranslationProgress } from './TranslationQueue';
import { IMMERSIVE_STYLES } from './styles';

/** Tags to skip when traversing DOM */
const SKIP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'IFRAME', 'SVG', 'CANVAS',
  'CODE', 'PRE', 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON',
  'VIDEO', 'AUDIO', 'IMG', 'BR', 'HR',
]);

/** Block-level text container tags */
const BLOCK_TEXT_TAGS = new Set([
  'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'LI', 'TD', 'TH', 'BLOCKQUOTE', 'FIGCAPTION',
  'DT', 'DD', 'CAPTION', 'SUMMARY',
]);

/** Tags that are block-level elements (used to check if a div has block children) */
const BLOCK_LEVEL_TAGS = new Set([
  ...BLOCK_TEXT_TAGS,
  'DIV', 'SECTION', 'ARTICLE', 'ASIDE', 'NAV', 'MAIN',
  'HEADER', 'FOOTER', 'UL', 'OL', 'TABLE', 'FORM',
  'DETAILS', 'FIGURE',
]);

const STYLE_TAG_ID = 'glean-immersive-style';

export class PageTranslator {
  private queue: TranslationQueue;
  private styleInjected = false;

  constructor() {
    this.queue = new TranslationQueue();

    this.queue.onTranslated = (block, translation) => {
      return this.injectTranslation(block, translation);
    };
  }

  set onProgress(cb: ((current: number, total: number) => void) | null) {
    this.queue.onProgress = cb;
  }

  set onStateChange(cb: ((state: QueueState) => void) | null) {
    this.queue.onStateChange = cb;
  }

  getState(): QueueState {
    return this.queue.getState();
  }

  getProgress(): TranslationProgress {
    return this.queue.getProgress();
  }

  async start(targetLang: string): Promise<void> {
    this.injectStyles();
    const blocks = this.extractTextBlocks();
    this.queue.setBlocks(blocks);
    await this.queue.start(targetLang);
  }

  async retryFailed(targetLang: string): Promise<void> {
    await this.queue.retryFailed(targetLang);
  }

  pause(): void {
    this.queue.pause();
  }

  resume(): void {
    this.queue.resume();
  }

  cancel(): void {
    this.queue.cancel();
    this.removeAllTranslations();
  }

  /** Extract translatable text blocks from the page */
  private extractTextBlocks(): TextBlock[] {
    const blocks: TextBlock[] = [];
    const visited = new Set<HTMLElement>();

    const walk = (node: HTMLElement) => {
      if (visited.has(node)) return;

      const tag = node.tagName.toUpperCase();
      if (SKIP_TAGS.has(tag)) return;
      if (this.isEditable(node)) return;
      if (node.getAttribute('data-glean-translated') === 'true') return;
      if (node.closest('glean-popup-host, glean-immersive-host')) return;

      // Skip hidden elements
      if (this.isHidden(node)) return;

      // Check if this is a text container
      if (this.isTextContainer(node)) {
        const text = this.extractText(node).trim();
        if (this.isValidText(text)) {
          blocks.push({ element: node, text, translationNode: null });
          visited.add(node);
          return; // Don't recurse into children
        }
      }

      // Collect orphan text nodes (text between block elements not wrapped in <p> etc.)
      this.collectOrphanTextBlocks(node, blocks, visited);

      // Recurse into children
      for (const child of Array.from(node.children)) {
        if (child instanceof HTMLElement) {
          walk(child);
        }
      }
    };

    walk(document.body);
    return blocks;
  }

  /** Check if an element is hidden and should be skipped */
  private isHidden(el: HTMLElement): boolean {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return true;
    if (style.opacity === '0') return true;
    if (el.getAttribute('aria-hidden') === 'true') return true;
    if (style.display !== 'contents' && el.offsetHeight === 0 && el.offsetWidth === 0) return true;
    return false;
  }

  private isEditable(el: HTMLElement): boolean {
    return el.isContentEditable || !!el.closest('[contenteditable]:not([contenteditable="false"])');
  }

  /** Check if an element is a block-level text container */
  private isTextContainer(el: HTMLElement): boolean {
    const tag = el.tagName;
    const children = Array.from(el.children).filter(
      (c): c is HTMLElement => c instanceof HTMLElement && !this.isHidden(c),
    );

    // If element has block-level children (e.g. <li> with nested <ul>), recurse instead
    const hasBlockChild = children.some((child) => BLOCK_LEVEL_TAGS.has(child.tagName));
    if (hasBlockChild) return false;
    if (children.some((child) => SKIP_TAGS.has(child.tagName) || this.isEditable(child))) return false;

    // If element has multiple <a> children, each link should be translated separately
    const linkCount = children.filter(
      (child) => child.tagName === 'A' && (child.textContent || '').trim().length > 0,
    ).length;
    if (linkCount > 1) return false;

    // Standard block text tags (P, H1-H6, LI, TD, etc.)
    if (BLOCK_TEXT_TAGS.has(tag)) return true;

    // For DIV/SECTION/ARTICLE/SPAN/A: treat as text container only if has text content
    if (tag === 'DIV' || tag === 'SECTION' || tag === 'ARTICLE' || tag === 'SPAN' || tag === 'A') {
      if ((el.textContent || '').trim().length > 0) {
        return true;
      }
    }

    return false;
  }

  /** Validate text is worth translating */
  private isValidText(text: string): boolean {
    if (text.length < 5) return false;
    // Skip pure numbers/punctuation
    if (/^[\d\s\p{P}]+$/u.test(text)) return false;
    // Skip URLs
    if (/^https?:\/\/\S+$/.test(text)) return false;
    return true;
  }

  /**
   * Collect orphan text runs — text nodes and inline elements sitting directly
   * inside a block container (not wrapped in <p> or other block tags).
   * Each run between block-level siblings is wrapped in a <span> so it can
   * be treated as a normal translatable text block.
   */
  private collectOrphanTextBlocks(
    parent: HTMLElement,
    blocks: TextBlock[],
    visited: Set<HTMLElement>,
  ): void {
    const childNodes = Array.from(parent.childNodes);
    let runNodes: Node[] = [];

    const flushRun = () => {
      if (runNodes.length === 0) return;

      // Only wrap runs that have meaningful direct text nodes.
      // Runs with only inline elements separated by whitespace (e.g. multiple <a> links)
      // should be left for the walker to handle each element individually.
      const hasDirectText = runNodes.some(
        (n) => n.nodeType === Node.TEXT_NODE && (n.textContent || '').trim().length > 0,
      );
      if (!hasDirectText) {
        runNodes = [];
        return;
      }

      let text = '';
      for (const node of runNodes) {
        if (node.nodeType === Node.TEXT_NODE) {
          text += node.textContent || '';
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          text += this.extractText(node as HTMLElement);
        }
      }
      text = text.trim();

      if (this.isValidText(text)) {
        const wrapper = document.createElement('span');
        wrapper.setAttribute('data-glean-orphan-wrap', 'true');
        parent.insertBefore(wrapper, runNodes[0]);
        for (const node of runNodes) {
          wrapper.appendChild(node);
        }
        blocks.push({ element: wrapper, text, translationNode: null });
        visited.add(wrapper);
      }
      runNodes = [];
    };

    for (const node of childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        runNodes.push(node);
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        if (BLOCK_LEVEL_TAGS.has(el.tagName) || BLOCK_TEXT_TAGS.has(el.tagName)) {
          flushRun();
        } else if (SKIP_TAGS.has(el.tagName) || this.isEditable(el) || this.isHidden(el)) {
          flushRun();
        } else {
          // Inline element (<a>, <em>, <strong>, etc.) is part of the text run
          runNodes.push(node);
        }
      }
    }
    flushRun();
  }

  /**
   * Extract text from an element, converting <br> tags to newlines
   * to preserve the original paragraph layout.
   */
  private extractText(el: HTMLElement): string {
    let result = '';
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        result += child.textContent || '';
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const childEl = child as HTMLElement;
        const tag = childEl.tagName.toUpperCase();
        if (tag === 'BR') {
          result += '\n';
        } else if (SKIP_TAGS.has(tag) || this.isEditable(childEl)) {
          continue;
        } else if (this.isHidden(childEl)) {
          continue;
        } else {
          result += this.extractText(childEl);
        }
      }
    }
    return result;
  }

  /** Inject translation next to the original element */
  private injectTranslation(block: TextBlock, translation: string): boolean {
    if (!block.element.isConnected || this.isEditable(block.element) ||
        this.extractText(block.element).trim() !== block.text) return false;
    block.element.setAttribute('data-glean-translated', 'true');

    if (this.shouldInline(block.element)) {
      // Inline append: <span> inside the innermost text-bearing element
      const target = this.findInnermostTextNode(block.element) ?? block.element;
      const span = document.createElement('span');
      span.className = 'glean-immersive-translation glean-immersive-inline';
      span.textContent = translation;
      target.appendChild(span);
      block.translationNode = span;
    } else {
      // Block insert: <div> after the element
      const div = document.createElement('div');
      div.className = 'glean-immersive-translation';

      // Preserve paragraph structure: convert \n to <br>
      const parts = translation.split('\n');
      parts.forEach((part, i) => {
        div.appendChild(document.createTextNode(part));
        if (i < parts.length - 1) {
          div.appendChild(document.createElement('br'));
        }
      });

      if (['TD', 'TH', 'LI', 'DT', 'DD', 'CAPTION'].includes(block.element.tagName)) {
        block.element.appendChild(div);
      } else if (['A', 'SPAN', 'SUMMARY'].includes(block.element.tagName)) {
        const span = document.createElement('span');
        span.className = div.className;
        span.style.display = 'block';
        span.append(...Array.from(div.childNodes));
        block.element.appendChild(span);
        block.translationNode = span;
        return true;
      } else {
        block.element.insertAdjacentElement('afterend', div);
      }
      block.translationNode = div;
    }
    return true;
  }

  /**
   * Determine if translation should be appended inline (same line)
   * rather than inserted as a block (new line below).
   *
   * Inline for: nav areas, aside areas, header/footer links, short <a> links
   */
  private shouldInline(el: HTMLElement): boolean {
    // Inside <nav> or <aside> → always inline
    if (el.closest('nav, aside')) return true;

    // Inside <header> or <footer> → inline if it's a link or short text
    if (el.closest('header, footer')) {
      if (el.tagName === 'A' || el.closest('a')) return true;
      if ((el.textContent || '').trim().length < 50) return true;
    }

    // Standalone short <a> link (likely navigation) → inline
    const anchor = el.tagName === 'A' ? el : el.querySelector('a');
    if (anchor && (el.textContent || '').trim().length < 50) {
      // But not if it's inside main content (a link within a paragraph)
      if (!el.closest('p, blockquote, article, main, [role="main"]')) {
        return true;
      }
    }

    return false;
  }

  /**
   * Find the innermost element that directly contains text.
   * e.g. for <li><a>Documentation</a></li>, returns the <a>.
   */
  private findInnermostTextNode(el: HTMLElement): HTMLElement | null {
    // If element has a single child element that contains all the text, go deeper
    const children = Array.from(el.children).filter(
      (c) => c instanceof HTMLElement && !SKIP_TAGS.has(c.tagName) && !this.isHidden(c),
    ) as HTMLElement[];

    if (children.length === 1) {
      const child = children[0];
      const childText = this.extractText(child);
      const elText = this.extractText(el);
      if (childText === elText) {
        return this.findInnermostTextNode(child) ?? child;
      }
    }

    return el;
  }

  /** Inject page-level styles */
  private injectStyles(): void {
    if (this.styleInjected) return;
    if (document.getElementById(STYLE_TAG_ID)) return;

    const style = document.createElement('style');
    style.id = STYLE_TAG_ID;
    style.textContent = IMMERSIVE_STYLES;
    document.head.appendChild(style);
    this.styleInjected = true;
  }

  /** Remove all injected translations and styles */
  removeAllTranslations(): void {
    // Remove translation nodes
    document.querySelectorAll('.glean-immersive-translation').forEach((el) => el.remove());

    // Unwrap orphan text wrappers (restore original DOM structure)
    document.querySelectorAll('[data-glean-orphan-wrap]').forEach((wrapper) => {
      const parent = wrapper.parentNode;
      if (parent) {
        while (wrapper.firstChild) {
          parent.insertBefore(wrapper.firstChild, wrapper);
        }
        wrapper.remove();
      }
    });

    // Clear translated markers
    document.querySelectorAll('[data-glean-translated]').forEach((el) => {
      el.removeAttribute('data-glean-translated');
    });

    // Remove injected style
    const styleEl = document.getElementById(STYLE_TAG_ID);
    if (styleEl) {
      styleEl.remove();
      this.styleInjected = false;
    }
  }
}
