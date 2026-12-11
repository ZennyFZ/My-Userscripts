// ==UserScript==
// @name         Eneba Key Gatherer
// @namespace    http://tampermonkey.net/
// @version      3.0
// @description  Automate Eneba redemption, gather keys, handle React Select dropdown
// @author       Zenny
// @icon         https://www.google.com/s2/favicons?sz=64&domain=eneba.com
// @match        https://www.eneba.com/redeem-keys*
// @match        https://eneba.com/redeem-keys*
// @grant        GM_setClipboard
// @grant        GM_addStyle
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const PANEL_ID = 'eneba-ke-panel';
  if (document.getElementById(PANEL_ID)) return;

  const KEY_REGEX = /\b[A-Z0-9]{4,5}(?:-[A-Z0-9]{4,5}){2,4}\b/;

  const state = {
    running: false,
    stopRequested: false,
    minimized: false,
    resultsMap: new Map(), // index -> { index, game, key, itemId, status }
  };

  // ==================== UTILITIES ====================
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const jitter = (base) => sleep(base + Math.floor(Math.random() * 300));

  function inOwnPanel(el) {
    return Boolean(el && el.closest && el.closest(`#${PANEL_ID}`));
  }

  function isElementVisible(el) {
    if (!el || inOwnPanel(el)) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;

    let cur = el;
    while (cur && cur !== document.body) {
      const cs = window.getComputedStyle(cur);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) {
        return false;
      }
      if ((cs.overflow === 'hidden' || cs.overflowY === 'hidden') && cur.getBoundingClientRect().height < 4) {
        return false;
      }
      cur = cur.parentElement;
    }
    return true;
  }

  // Sandbox-safe synthetic mouse events (no `view: window` to avoid Tampermonkey Proxy TypeError)
  function mouseClick(el) {
    if (!el) return;
    const opts = { bubbles: true, cancelable: true, button: 0, buttons: 1 };
    el.dispatchEvent(new MouseEvent('mouseenter', opts));
    el.dispatchEvent(new MouseEvent('mouseover', opts));
    el.dispatchEvent(new MouseEvent('mousemove', opts));
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.dispatchEvent(new MouseEvent('mouseup', opts));
    el.dispatchEvent(new MouseEvent('click', opts));
  }

  function nativeClick(el) {
    if (!el) return;
    if (typeof el.click === 'function') {
      el.click();
    } else {
      mouseClick(el);
    }
  }

  function pressKey(el, key, keyCode) {
    if (!el) return;
    const opts = { key, code: key, keyCode, which: keyCode, bubbles: true, cancelable: true };
    el.dispatchEvent(new KeyboardEvent('keydown', opts));
    el.dispatchEvent(new KeyboardEvent('keyup', opts));
  }

  function getItemId() {
    const parts = (location.hash || '').split('/');
    return parts[1] || location.hash || '';
  }

  function getSidebarContainer() {
    const imgs = Array.from(document.querySelectorAll('img')).filter((img) => {
      if (inOwnPanel(img) || img.closest('header, nav, footer')) return false;
      const alt = (img.alt || '').toLowerCase();
      if (alt.includes('eneba') || alt.includes('steam') || alt.includes('global')) return false;
      const r = img.getBoundingClientRect();
      return r.left >= 0 && r.left < 180 && r.width >= 36 && r.width <= 180 && r.height >= 36;
    });

    if (imgs.length === 0) return null;

    let sidebar = imgs[0].parentElement;
    while (sidebar && sidebar.parentElement && sidebar.parentElement !== document.body) {
      const pr = sidebar.parentElement.getBoundingClientRect();
      if (pr.width > 260) break;
      sidebar = sidebar.parentElement;
    }
    return sidebar;
  }

  function getMainMinLeft() {
    const sidebar = getSidebarContainer();
    if (sidebar) {
      const right = sidebar.getBoundingClientRect().right;
      if (right > 40 && right < 300) return right - 5;
    }
    return 100;
  }

  function getGameTitle() {
    const minLeft = getMainMinLeft();
    const headings = Array.from(document.querySelectorAll('h3, h2')).filter((h) => !inOwnPanel(h));
    const el = headings.find((h) => {
      if (!isElementVisible(h)) return false;
      const r = h.getBoundingClientRect();
      const txt = (h.innerText || '').trim();
      return (
        r.left >= minLeft &&
        txt.length > 3 &&
        !/get your product|choose activation|manual activation|instant steam|activate with our browser|you may also like/i.test(txt)
      );
    });
    return el ? el.innerText.trim() : 'Unknown Game';
  }

  // ==================== ENEBA DOM HELPERS ====================
  function getSidebarCards() {
    const sidebar = getSidebarContainer();
    if (!sidebar) return [];

    const sidebarImgs = Array.from(sidebar.querySelectorAll('img')).filter((img) => {
      const r = img.getBoundingClientRect();
      return r.width >= 36 && r.height >= 36;
    });

    const cards = [];
    const seen = new Set();
    for (const img of sidebarImgs) {
      const card = img.closest('a, button, li, [role="button"], [role="tab"]') || img.parentElement;
      if (card && !seen.has(card)) {
        seen.add(card);
        cards.push(card);
      }
    }
    return cards;
  }

  function extractDisplayedKey() {
    const minLeft = getMainMinLeft();
    const label = Array.from(document.querySelectorAll('p, div, span, label, h4')).find((el) => {
      if (inOwnPanel(el) || el.children.length > 1 || !isElementVisible(el)) return false;
      const r = el.getBoundingClientRect();
      return r.left >= minLeft && /^digital product key:?$/i.test((el.innerText || '').trim());
    });

    if (label) {
      for (const box of [label.nextElementSibling, label.parentElement]) {
        const m = (box?.innerText || '').match(KEY_REGEX);
        if (m) return m[0];
      }
    }

    const anchor = Array.from(document.querySelectorAll('a, button')).find(
      (el) => !inOwnPanel(el) && isElementVisible(el) && /activate on steam|print as a gift/i.test((el.innerText || '').trim())
    );
    if (anchor) {
      let box = anchor.parentElement;
      for (let i = 0; i < 4 && box; i++) {
        const m = (box.innerText || '').match(KEY_REGEX);
        if (m) return m[0];
        box = box.parentElement;
      }
    }
    return null;
  }

  function findManualActivationTrigger() {
    const minLeft = getMainMinLeft();

    const directBtn = Array.from(document.querySelectorAll('button, [role="button"], a')).find((el) => {
      if (inOwnPanel(el) || !isElementVisible(el)) return false;
      return el.getBoundingClientRect().left >= minLeft && /^manual activation$/i.test((el.innerText || '').trim());
    });
    if (directBtn) return directBtn;

    const leaf = Array.from(document.querySelectorAll('span, div, h2, h3')).find((el) => {
      if (inOwnPanel(el) || el.children.length > 0 || !isElementVisible(el)) return false;
      return el.getBoundingClientRect().left >= minLeft && /^manual activation$/i.test((el.innerText || '').trim());
    });
    if (!leaf) return null;
    return leaf.closest('button, [role="button"], a') || leaf.parentElement || leaf;
  }

  function detectPageState() {
    if (extractDisplayedKey()) return 'REVEALED';

    const reasonBox = document.querySelector('#manual-activation-reason');
    if (reasonBox && isElementVisible(reasonBox)) return 'MANUAL_FORM';

    const displayBtn = Array.from(document.querySelectorAll('button')).find(
      (b) => !inOwnPanel(b) && isElementVisible(b) && /^display the key$/i.test((b.innerText || '').trim())
    );
    if (displayBtn) return 'MANUAL_FORM';

    if (findManualActivationTrigger()) return 'CHOOSE_METHOD';
    return 'LOADING';
  }

  function isValidReasonText(text) {
    const clean = (text || '').replace(/\s+/g, ' ').trim();
    return clean.length > 3 && !/^(select one|choose)/i.test(clean) && !/\bother\b/i.test(clean);
  }

  async function selectManualReason() {
    const container = document.querySelector('#manual-activation-reason');
    if (!container || !isElementVisible(container)) return false;

    const isSelected = () => {
      const sv = container.querySelector('.react-select__single-value');
      return Boolean(sv && isValidReasonText(sv.textContent));
    };

    if (isSelected()) return true;

    const control = container.querySelector('.react-select__control');
    const indicator = container.querySelector('.react-select__dropdown-indicator');
    const combobox = container.querySelector('input[role="combobox"]');

    const getVisibleOptions = () =>
      Array.from(document.querySelectorAll('.react-select__option, [role="option"], [id^="react-select-"][id*="-option-"]'))
        .filter((el) => !inOwnPanel(el) && isElementVisible(el));

    const openMenu = async () => {
      if (getVisibleOptions().length > 0) return true;
      container.scrollIntoView({ behavior: 'instant', block: 'center' });

      mouseClick(indicator || control);
      await sleep(250);
      if (getVisibleOptions().length > 0) return true;

      if (control) {
        mouseClick(control);
        await sleep(250);
      }
      if (getVisibleOptions().length > 0) return true;

      if (combobox) {
        combobox.focus();
        pressKey(combobox, 'ArrowDown', 40);
        await sleep(250);
      }
      return getVisibleOptions().length > 0;
    };

    const opened = await openMenu();
    if (!opened) return false;

    // Filter out the blank first option and any "Other" option
    const validOptions = getVisibleOptions().filter((opt) => isValidReasonText(opt.textContent));

    if (validOptions.length > 0) {
      const pick =
        validOptions.find((opt) => /buying a key|extra software|issues with automatic/i.test(opt.textContent || '')) ||
        validOptions[0];

      pick.scrollIntoView({ behavior: 'instant', block: 'nearest' });
      mouseClick(pick);
      await sleep(250);

      if (!isSelected()) {
        nativeClick(pick);
        await sleep(250);
      }
    }

    // Keyboard fallback: step down past the blank first option until a valid option is active
    if (!isSelected() && combobox) {
      await openMenu();
      combobox.focus();
      for (let step = 0; step < 6; step++) {
        pressKey(combobox, 'ArrowDown', 40);
        await sleep(140);
        const activeId = combobox.getAttribute('aria-activedescendant');
        const activeEl = activeId ? document.getElementById(activeId) : null;
        if (activeEl && isValidReasonText(activeEl.textContent)) {
          pressKey(combobox, 'Enter', 13);
          await sleep(250);
          break;
        }
      }
    }

    return isSelected();
  }

  async function checkConfirmBoxes() {
    const minLeft = getMainMinLeft();
    const boxes = Array.from(document.querySelectorAll('input[type="checkbox"], [role="checkbox"]')).filter((el) => {
      if (inOwnPanel(el)) return false;
      const target = el.closest('label') || el.parentElement || el;
      return isElementVisible(target) && target.getBoundingClientRect().left >= minLeft;
    });

    for (const box of boxes) {
      const checked = () => box.checked === true || box.getAttribute('aria-checked') === 'true';
      if (checked()) continue;

      const label = box.closest('label') || box.parentElement;
      (label || box).scrollIntoView({ behavior: 'instant', block: 'center' });
      nativeClick(box);
      await sleep(180);

      if (!checked() && label) {
        nativeClick(label);
        await sleep(180);
      }
      if (!checked() && label) {
        mouseClick(label);
        await sleep(180);
      }
    }
  }

  async function clickDisplayKey() {
    const start = Date.now();
    while (Date.now() - start < 4000) {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => {
        if (inOwnPanel(b) || !isElementVisible(b)) return false;
        const txt = (b.innerText || '').trim().toLowerCase();
        return txt === 'display the key' && !txt.includes('refund') && !txt.includes('report');
      });

      if (btn && !btn.disabled && btn.getAttribute('aria-disabled') !== 'true') {
        btn.scrollIntoView({ behavior: 'instant', block: 'center' });
        nativeClick(btn);
        return true;
      }
      await sleep(200);
    }
    return false;
  }

  // ==================== EXPORT HELPERS ====================
  function getSortedResults() {
    return Array.from(state.resultsMap.values()).sort((a, b) => a.index - b.index);
  }

  function getValidResults() {
    return getSortedResults().filter((r) => r.status === 'OK' && KEY_REGEX.test(r.key));
  }

  function buildGroupedTxt(valid) {
    const grouped = valid.reduce((acc, cur) => {
      (acc[cur.game] ||= []).push(cur.key);
      return acc;
    }, {});
    return Object.entries(grouped)
      .map(([game, keys]) => `=== ${game} (${keys.length}) ===\n${keys.join('\n')}`)
      .join('\n\n');
  }

  function buildTsv(valid) {
    return valid.map((r) => `${r.game}\t${r.key}`).join('\n');
  }

  function buildCsv(valid) {
    return [
      'Index,Game,Key,ItemId',
      ...valid.map((r) => `${r.index},"${r.game.replace(/"/g, '""')}",${r.key},${r.itemId}`),
    ].join('\n');
  }

  function copyText(text, successMsg) {
    if (!text) {
      setLog('No valid keys available to copy.');
      return;
    }
    if (typeof GM_setClipboard === 'function') {
      GM_setClipboard(text, 'text');
      setLog(successMsg);
    } else if (navigator.clipboard) {
      navigator.clipboard
        .writeText(text)
        .then(() => setLog(successMsg))
        .catch(() => setLog('Failed to copy to clipboard.'));
    }
  }

  function downloadFile(filename, content, mime) {
    if (!content) {
      setLog('No valid keys available to download.');
      return;
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // ==================== FLOATING PANEL UI ====================
  GM_addStyle(`
    #${PANEL_ID} {
      position: fixed;
      top: 76px;
      right: 16px;
      width: 300px;
      background: #ffffff;
      color: #111827;
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.14);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 13px;
      z-index: 999999;
      overflow: hidden;
      line-height: 1.4;
    }
    #${PANEL_ID} * { box-sizing: border-box; }
    #${PANEL_ID} .eke-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 12px;
      background: #f9fafb;
      border-bottom: 1px solid #e5e7eb;
    }
    #${PANEL_ID} .eke-title {
      font-weight: 700;
      font-size: 13px;
      color: #111827;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    #${PANEL_ID} .eke-badge {
      background: #eef2ff;
      color: #4338ca;
      font-size: 11px;
      font-weight: 600;
      padding: 2px 6px;
      border-radius: 999px;
    }
    #${PANEL_ID} .eke-icon-btn {
      border: none;
      background: transparent;
      color: #6b7280;
      cursor: pointer;
      font-size: 16px;
      line-height: 1;
      padding: 2px 6px;
      border-radius: 6px;
    }
    #${PANEL_ID} .eke-icon-btn:hover { background: #e5e7eb; color: #111827; }
    #${PANEL_ID} .eke-body { padding: 12px; display: flex; flex-direction: column; gap: 10px; }
    #${PANEL_ID}.minimized .eke-body { display: none; }
    #${PANEL_ID} .eke-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    #${PANEL_ID} .eke-check {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      color: #374151;
      cursor: pointer;
      user-select: none;
    }
    #${PANEL_ID} input[type="checkbox"] {
      appearance: auto !important;
      -webkit-appearance: checkbox !important;
      position: static !important;
      opacity: 1 !important;
      width: 15px !important;
      height: 15px !important;
      margin: 0 !important;
      accent-color: #111827;
      cursor: pointer;
      flex-shrink: 0;
    }
    #${PANEL_ID} .eke-input-group { display: flex; align-items: center; gap: 6px; font-size: 12px; color: #4b5563; }
    #${PANEL_ID} .eke-input {
      width: 64px;
      padding: 4px 6px;
      border: 1px solid #d1d5db;
      border-radius: 6px;
      font-size: 12px;
      color: #111827;
      background: #ffffff;
    }
    #${PANEL_ID} .eke-btn-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    #${PANEL_ID} .eke-btn {
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px solid #d1d5db;
      background: #ffffff;
      color: #111827;
      font-weight: 600;
      font-size: 12px;
      cursor: pointer;
      transition: background 0.15s, opacity 0.15s;
    }
    #${PANEL_ID} .eke-btn:hover:not(:disabled) { background: #f3f4f6; }
    #${PANEL_ID} .eke-btn:disabled { opacity: 0.45; cursor: not-allowed; }
    #${PANEL_ID} .eke-btn-primary { background: #111827; color: #ffffff; border-color: #111827; }
    #${PANEL_ID} .eke-btn-primary:hover:not(:disabled) { background: #1f2937; }
    #${PANEL_ID} .eke-btn-danger { background: #dc2626; color: #ffffff; border-color: #dc2626; }
    #${PANEL_ID} .eke-btn-danger:hover:not(:disabled) { background: #b91c1c; }
    #${PANEL_ID} .eke-progress-wrap {
      width: 100%;
      height: 6px;
      background: #f3f4f6;
      border-radius: 999px;
      overflow: hidden;
    }
    #${PANEL_ID} .eke-progress-bar {
      height: 100%;
      width: 0%;
      background: #2563eb;
      transition: width 0.2s ease;
    }
    #${PANEL_ID} .eke-stats {
      display: flex;
      justify-content: space-between;
      font-size: 11.5px;
      color: #4b5563;
    }
    #${PANEL_ID} .eke-log {
      background: #f9fafb;
      border: 1px solid #e5e7eb;
      border-radius: 8px;
      padding: 7px 8px;
      font-size: 11.5px;
      color: #374151;
      min-height: 36px;
      max-height: 72px;
      overflow-y: auto;
      word-break: break-word;
    }
    #${PANEL_ID} .eke-divider { height: 1px; background: #f3f4f6; margin: 2px 0; }
  `);

  const panel = document.createElement('div');
  panel.id = PANEL_ID;
  panel.innerHTML = `
    <div class="eke-header">
      <div class="eke-title">
        <span>Eneba Keys</span>
        <span class="eke-badge" id="eke-count-badge">0 items</span>
      </div>
      <div>
        <button class="eke-icon-btn" id="eke-refresh-btn" title="Rescan sidebar items">↻</button>
        <button class="eke-icon-btn" id="eke-min-btn" title="Minimize">−</button>
      </div>
    </div>
    <div class="eke-body">
      <label class="eke-check">
        <input type="checkbox" id="eke-auto-reveal" checked />
        <span>Auto-reveal keys (Manual Activation)</span>
      </label>

      <div class="eke-row">
        <label class="eke-input-group" title="Set 0 to process all items">
          <span>Limit:</span>
          <input type="number" class="eke-input" id="eke-limit" value="0" min="0" />
        </label>
        <label class="eke-input-group" title="Delay between steps (ms)">
          <span>Delay (ms):</span>
          <input type="number" class="eke-input" id="eke-delay" value="600" min="200" step="100" />
        </label>
      </div>

      <div class="eke-btn-grid">
        <button class="eke-btn eke-btn-primary" id="eke-start-btn">Start</button>
        <button class="eke-btn eke-btn-danger" id="eke-stop-btn" disabled>Stop</button>
      </div>

      <button class="eke-btn" id="eke-retry-btn" style="display:none;">Retry failed items</button>

      <div class="eke-progress-wrap">
        <div class="eke-progress-bar" id="eke-progress-bar"></div>
      </div>

      <div class="eke-stats">
        <span id="eke-stat-progress">Progress: 0/0</span>
        <span id="eke-stat-ok">OK: 0 | Failed: 0</span>
      </div>

      <div class="eke-log" id="eke-log">Ready. Tip: set Limit = 2 to test before running the full order.</div>

      <div class="eke-divider"></div>

      <div class="eke-btn-grid">
        <button class="eke-btn" id="eke-copy-tsv" disabled>Copy TSV (Sheets)</button>
        <button class="eke-btn" id="eke-copy-txt" disabled>Copy Grouped TXT</button>
        <button class="eke-btn" id="eke-dl-csv" disabled>Download CSV</button>
        <button class="eke-btn" id="eke-dl-txt" disabled>Download TXT</button>
      </div>
    </div>
  `;
  document.body.appendChild(panel);

  const ui = {
    badge: panel.querySelector('#eke-count-badge'),
    refreshBtn: panel.querySelector('#eke-refresh-btn'),
    minBtn: panel.querySelector('#eke-min-btn'),
    autoReveal: panel.querySelector('#eke-auto-reveal'),
    limit: panel.querySelector('#eke-limit'),
    delay: panel.querySelector('#eke-delay'),
    startBtn: panel.querySelector('#eke-start-btn'),
    stopBtn: panel.querySelector('#eke-stop-btn'),
    retryBtn: panel.querySelector('#eke-retry-btn'),
    progressBar: panel.querySelector('#eke-progress-bar'),
    statProgress: panel.querySelector('#eke-stat-progress'),
    statOk: panel.querySelector('#eke-stat-ok'),
    log: panel.querySelector('#eke-log'),
    copyTsv: panel.querySelector('#eke-copy-tsv'),
    copyTxt: panel.querySelector('#eke-copy-txt'),
    dlCsv: panel.querySelector('#eke-dl-csv'),
    dlTxt: panel.querySelector('#eke-dl-txt'),
  };

  function setLog(msg) {
    ui.log.textContent = msg;
    console.log(`[Eneba Keys] ${msg}`);
  }

  function updateCardCount() {
    const count = getSidebarCards().length;
    ui.badge.textContent = `${count} ${count === 1 ? 'item' : 'items'}`;
    return count;
  }

  function updateStats(done = 0, total = 0) {
    const all = getSortedResults();
    const okCount = all.filter((r) => r.status === 'OK').length;
    const failCount = all.filter((r) => r.status === 'FAILED').length;

    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    ui.progressBar.style.width = `${pct}%`;
    ui.statProgress.textContent = `Progress: ${done}/${total}`;
    ui.statOk.textContent = `OK: ${okCount} | Failed: ${failCount}`;

    const hasValid = okCount > 0;
    ui.copyTsv.disabled = !hasValid;
    ui.copyTxt.disabled = !hasValid;
    ui.dlCsv.disabled = !hasValid;
    ui.dlTxt.disabled = !hasValid;

    ui.retryBtn.style.display = !state.running && failCount > 0 ? 'block' : 'none';
    if (failCount > 0) ui.retryBtn.textContent = `Retry ${failCount} failed item(s)`;
  }

  function setRunningUI(running) {
    state.running = running;
    ui.startBtn.disabled = running;
    ui.stopBtn.disabled = !running;
    ui.autoReveal.disabled = running;
    ui.limit.disabled = running;
    ui.delay.disabled = running;
    if (running) ui.retryBtn.style.display = 'none';
  }

  // ==================== MAIN EXTRACTION FLOW ====================
  async function runExtraction(onlyIndices = null) {
    const initialCards = getSidebarCards();
    updateCardCount();

    if (initialCards.length === 0) {
      setLog('No sidebar items found. Wait for the page to finish loading and click ↻.');
      return;
    }

    const autoReveal = ui.autoReveal.checked;
    const stepDelay = Math.max(200, parseInt(ui.delay.value, 10) || 600);
    const limitVal = parseInt(ui.limit.value, 10) || 0;

    let indices;
    if (Array.isArray(onlyIndices) && onlyIndices.length > 0) {
      indices = onlyIndices.filter((idx) => idx >= 0 && idx < initialCards.length);
    } else {
      const count = limitVal > 0 ? Math.min(limitVal, initialCards.length) : initialCards.length;
      indices = Array.from({ length: count }, (_, i) => i);
      state.resultsMap.clear();
    }

    state.stopRequested = false;
    setRunningUI(true);
    updateStats(0, indices.length);

    const seenKeys = new Set(getValidResults().map((r) => r.key));
    let processed = 0;

    try {
      for (let pos = 0; pos < indices.length; pos++) {
        if (state.stopRequested) {
          setLog('Stopped by user. You can still copy or download extracted keys.');
          break;
        }

        const i = indices[pos];
        const cards = getSidebarCards();
        const card = cards[i];
        if (!card) {
          state.resultsMap.set(i, { index: i + 1, game: 'Unknown Game', key: 'FAILED', itemId: '', status: 'FAILED' });
          processed++;
          updateStats(processed, indices.length);
          continue;
        }

        const prevKey = extractDisplayedKey();
        const prevHash = getItemId();

        setLog(`[${pos + 1}/${indices.length}] Opening item #${i + 1}...`);
        card.scrollIntoView({ behavior: 'instant', block: 'center' });
        nativeClick(card);

        if (pos > 0 && prevKey) {
          const tSwitch = Date.now();
          while (extractDisplayedKey() === prevKey && Date.now() - tSwitch < 2500) {
            await sleep(100);
          }
        } else if (pos > 0) {
          const tHash = Date.now();
          while (getItemId() === prevHash && Date.now() - tHash < 500) {
            await sleep(100);
          }
        }

        await jitter(stepDelay);

        const itemId = getItemId();
        const game = getGameTitle();
        let pageState = detectPageState();

        if (pageState === 'LOADING') {
          const tLoad = Date.now();
          while (pageState === 'LOADING' && Date.now() - tLoad < 4500) {
            await sleep(200);
            pageState = detectPageState();
          }
        }

        if (pageState === 'CHOOSE_METHOD' && autoReveal) {
          const trigger = findManualActivationTrigger();
          if (trigger) {
            setLog(`[${pos + 1}/${indices.length}] Clicking Manual Activation...`);
            trigger.scrollIntoView({ behavior: 'instant', block: 'center' });
            nativeClick(trigger);

            const tForm = Date.now();
            while (detectPageState() !== 'MANUAL_FORM' && Date.now() - tForm < 3500) {
              await sleep(150);
            }
            pageState = detectPageState();
          }
        }

        if (pageState === 'MANUAL_FORM' && autoReveal) {
          setLog(`[${pos + 1}/${indices.length}] ${game} — Selecting reason...`);
          const reasonOk = await selectManualReason();
          await sleep(200);
          await checkConfirmBoxes();
          await sleep(250);

          setLog(`[${pos + 1}/${indices.length}] Clicking Display the key...`);
          const clicked = await clickDisplayKey();
          if (clicked) {
            const tKey = Date.now();
            while (Date.now() - tKey < 10000) {
              const k = extractDisplayedKey();
              if (k && !seenKeys.has(k)) break;
              await sleep(300);
            }
          } else {
            console.warn(`[Eneba Keys] Display button stayed disabled (reasonOk=${reasonOk}).`);
          }
        }

        const finalKey = extractDisplayedKey();
        const existing = state.resultsMap.get(i);
        const isSameRetryKey = existing && existing.key === finalKey;

        if (finalKey && (!seenKeys.has(finalKey) || isSameRetryKey)) {
          seenKeys.add(finalKey);
          state.resultsMap.set(i, { index: i + 1, game, key: finalKey, itemId, status: 'OK' });
          setLog(`[${pos + 1}/${indices.length}] OK: ${finalKey}`);
        } else {
          const status = autoReveal ? 'FAILED' : 'SKIPPED';
          state.resultsMap.set(i, { index: i + 1, game, key: status, itemId, status });
          setLog(`[${pos + 1}/${indices.length}] ${status} (${game})`);
        }

        processed++;
        updateStats(processed, indices.length);
        await jitter(400);
      }
    } catch (err) {
      console.error('[Eneba Keys] Runtime error:', err);
      setLog(`Error: ${err?.message || err}`);
    } finally {
      setRunningUI(false);
      updateStats(processed, indices.length);
    }

    const valid = getValidResults();
    if (!state.stopRequested && !ui.log.textContent.startsWith('Error:')) {
      setLog(`Done! Extracted ${valid.length}/${initialCards.length} keys.`);
    }
    console.table(getSortedResults());
  }

  // ==================== UI EVENTS ====================
  ui.minBtn.addEventListener('click', () => {
    state.minimized = !state.minimized;
    panel.classList.toggle('minimized', state.minimized);
    ui.minBtn.textContent = state.minimized ? '+' : '−';
  });

  ui.refreshBtn.addEventListener('click', () => {
    const count = updateCardCount();
    setLog(`Detected ${count} sidebar ${count === 1 ? 'item' : 'items'}.`);
  });

  ui.startBtn.addEventListener('click', () => runExtraction(null));

  ui.stopBtn.addEventListener('click', () => {
    state.stopRequested = true;
    setLog('Stopping after current item...');
  });

  ui.retryBtn.addEventListener('click', () => {
    const failedIndices = getSortedResults()
      .filter((r) => r.status === 'FAILED')
      .map((r) => r.index - 1);
    runExtraction(failedIndices);
  });

  ui.copyTsv.addEventListener('click', () => {
    const valid = getValidResults();
    copyText(buildTsv(valid), `Copied ${valid.length} TSV rows (ready to paste into Google Sheets).`);
  });

  ui.copyTxt.addEventListener('click', () => {
    const valid = getValidResults();
    copyText(buildGroupedTxt(valid), `Copied ${valid.length} keys (grouped by game).`);
  });

  ui.dlCsv.addEventListener('click', () => {
    const valid = getValidResults();
    downloadFile(`eneba_keys_${Date.now()}.csv`, buildCsv(valid), 'text/csv;charset=utf-8');
    setLog(`Downloaded CSV (${valid.length} keys).`);
  });

  ui.dlTxt.addEventListener('click', () => {
    const valid = getValidResults();
    downloadFile(`eneba_keys_${Date.now()}.txt`, buildGroupedTxt(valid), 'text/plain;charset=utf-8');
    setLog(`Downloaded TXT (${valid.length} keys).`);
  });

  // Wait for SPA sidebar to render, then auto-count items
  const initTimer = setInterval(() => {
    if (updateCardCount() > 0) clearInterval(initTimer);
  }, 800);
  setTimeout(() => clearInterval(initTimer), 15000);
})();