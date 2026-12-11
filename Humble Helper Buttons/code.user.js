// ==UserScript==
// @name         Humble Bundle - Reveal All & Copy All Keys
// @namespace    https://www.humblebundle.com/
// @version      1.0
// @description  Adds buttons to reveal all unrevealed keys and copy all revealed keys on Humble Bundle library pages.
// @match        https://www.humblebundle.com/home/library*
// @match        https://www.humblebundle.com/home/keys*
// @match        https://www.humblebundle.com/downloads*
// @grant        GM_setClipboard
// ==/UserScript==

(function () {
  'use strict';

  const PANEL_ID = 'hb-bulk-key-panel';
  const CLICK_DELAY_MS = 600; // Delay between reveals to avoid Humble rate-limiting
  const KEY_REGEX = /(?<![A-Z0-9-])([A-Z0-9]{4,5}(?:-[A-Z0-9]{4,5}){2,4})(?![A-Z0-9-])/;

  const IGNORED_TEXT = new Set([
    'steam',
    'reveal',
    'copy',
    'copied',
    'redeem',
    'gift',
    'gift to a friend',
  ]);

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function copyText(text) {
    if (typeof GM_setClipboard === 'function') {
      GM_setClipboard(text, 'text');
      return Promise.resolve();
    }
    return navigator.clipboard.writeText(text);
  }

  function isVisible(el) {
    if (!el || el.closest(`#${PANEL_ID}`)) return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && el.offsetParent !== null;
  }

  function getRevealButtons() {
    return Array.from(document.querySelectorAll('button')).filter(
      (btn) => isVisible(btn) && /^reveal$/i.test(btn.textContent.trim())
    );
  }

  function extractKeyFromElement(el) {
    const candidates = [
      el.value,
      el.textContent,
      el.getAttribute('aria-label'),
      el.getAttribute('title'),
    ];
    for (const text of candidates) {
      if (!text) continue;
      const match = text.trim().match(KEY_REGEX);
      if (match) return match[1];
    }
    return null;
  }

  function findTitleForKeyElement(keyEl, key) {
    let container = keyEl.parentElement;

    for (let depth = 0; depth < 6 && container; depth++) {
      // Stop climbing if the container spans multiple keys
      const allKeys = new Set(
        (container.textContent || '').match(new RegExp(KEY_REGEX.source, 'g')) || []
      );
      if (allKeys.size > 1) break;

      // Look for the game title text inside this row/card
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const text = node.textContent.trim();
        if (!text || text.includes(key)) continue;
        const lower = text.toLowerCase();
        if (IGNORED_TEXT.has(lower)) continue;
        if (lower.startsWith('keys expire') || lower.startsWith('steam will not')) continue;
        return text;
      }

      container = container.parentElement;
    }

    return 'Unknown Game';
  }

  function collectRevealedKeys() {
    const seenKeys = new Set();
    const results = [];

    // Inspect leaf elements, buttons, and inputs for key strings
    const elements = document.querySelectorAll('button, input, span, div, p, code');
    for (const el of elements) {
      if (el.closest(`#${PANEL_ID}`)) continue;
      if (el.children.length > 0 && el.tagName !== 'BUTTON') continue;

      const key = extractKeyFromElement(el);
      if (!key || seenKeys.has(key)) continue;

      seenKeys.add(key);
      results.push({
        title: findTitleForKeyElement(el, key),
        key,
      });
    }

    return results;
  }

  async function revealAll(statusEl) {
    const buttons = getRevealButtons();
    if (buttons.length === 0) {
      statusEl.textContent = 'All keys are already revealed.';
      return true;
    }

    const proceed = window.confirm(
      `Reveal ${buttons.length} unrevealed key(s)? Revealed keys cannot be hidden or refunded.`
    );
    if (!proceed) return false;

    for (let i = 0; i < buttons.length; i++) {
      statusEl.textContent = `Revealing ${i + 1} / ${buttons.length}...`;
      buttons[i].click();
      await sleep(CLICK_DELAY_MS);
    }

    // Wait briefly for the last API response to finish rendering
    const deadline = Date.now() + 5000;
    while (getRevealButtons().length > 0 && Date.now() < deadline) {
      await sleep(300);
    }

    statusEl.textContent = `Finished revealing ${buttons.length} key(s).`;
    return true;
  }

  async function copyAll(keysOnly, statusEl) {
    const items = collectRevealedKeys();
    if (items.length === 0) {
      statusEl.textContent = 'No revealed keys found on this page.';
      return;
    }

    const output = items
      .map((item) => (keysOnly ? item.key : `${item.title}: ${item.key}`))
      .join('\n');

    await copyText(output);
    statusEl.textContent = `Copied ${items.length} ${keysOnly ? 'key(s)' : 'title + key pair(s)'}!`;
  }

  function createPanel() {
    if (document.getElementById(PANEL_ID)) return;

    const panel = document.createElement('div');
    panel.id = PANEL_ID;
    Object.assign(panel.style, {
      position: 'fixed',
      bottom: '20px',
      left: '20px',
      zIndex: '99999',
      display: 'flex',
      flexDirection: 'column',
      gap: '8px',
      padding: '12px',
      background: '#1b1d2e',
      border: '1px solid #4c4f7a',
      borderRadius: '10px',
      boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      fontSize: '13px',
      color: '#f3f4f6',
      minWidth: '210px',
    });

    const row = document.createElement('div');
    Object.assign(row.style, {
      display: 'flex',
      flexWrap: 'wrap',
      gap: '6px',
    });

    const statusEl = document.createElement('div');
    Object.assign(statusEl.style, {
      fontSize: '12px',
      color: '#a5b4fc',
      minHeight: '16px',
    });
    statusEl.textContent = 'Ready';

    const makeBtn = (label, bg, onClick) => {
      const btn = document.createElement('button');
      btn.textContent = label;
      Object.assign(btn.style, {
        flex: '1 1 auto',
        padding: '7px 10px',
        background: bg,
        color: '#ffffff',
        border: 'none',
        borderRadius: '6px',
        cursor: 'pointer',
        fontWeight: '600',
        fontSize: '12px',
      });
      btn.addEventListener('click', async () => {
        const allBtns = panel.querySelectorAll('button');
        allBtns.forEach((b) => (b.disabled = true));
        try {
          await onClick();
        } finally {
          allBtns.forEach((b) => (b.disabled = false));
        }
      });
      return btn;
    };

    row.appendChild(
      makeBtn('Reveal & Copy All', '#7c3aed', async () => {
        const ok = await revealAll(statusEl);
        if (ok) await copyAll(false, statusEl);
      })
    );
    row.appendChild(
      makeBtn('Reveal All', '#4f46e5', () => revealAll(statusEl))
    );
    row.appendChild(
      makeBtn('Copy All', '#2563eb', () => copyAll(false, statusEl))
    );
    row.appendChild(
      makeBtn('Copy Keys Only', '#374151', () => copyAll(true, statusEl))
    );

    panel.appendChild(row);
    panel.appendChild(statusEl);
    document.body.appendChild(panel);
  }

  createPanel();
})();