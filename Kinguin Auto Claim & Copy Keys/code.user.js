// ==UserScript==
// @name         Kinguin Auto Claim & Copy Keys
// @namespace    http://tampermonkey.net/
// @version      1.2
// @author       Zenny
// @icon         https://www.google.com/s2/favicons?sz=64&domain=Kinguin.net
// @description  Automatically runs View Key -> (Claim Product if needed) -> Copy Key and formats output as game:key
// @match        https://www.kinguin.net/new-checkout/success/*
// @match        https://www.kinguin.net/app/dashboard/inventory*
// @match        https://www.kinguin.net/order/*?success=1*
// @grant        GM_setClipboard
// @grant        unsafeWindow
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    const CONFIG = {
        stepDelayMs: 500,        // Delay between items (ms)
        waitTimeoutMs: 12000,    // Max wait time for modal / claim / key (ms)
        pollIntervalMs: 250,     // DOM polling interval (ms)
        defaultPrefixDash: false // true => "- game:key", false => "game:key"
    };

    let isRunning = false;
    let shouldStop = false;
    let lastCapturedKey = null;
    const results = []; // { game, key }

    // =========================================================
    // 1. CLIPBOARD HOOKS (FALLBACK FOR ICON-ONLY / NON-STANDARD KEYS)
    // =========================================================
    function installClipboardHooks() {
        const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

        try {
            const clip = win.navigator?.clipboard;
            if (clip && typeof clip.writeText === 'function') {
                const origWriteText = clip.writeText.bind(clip);
                try {
                    clip.writeText = function (text) {
                        if (typeof text === 'string' && text.trim()) {
                            lastCapturedKey = text.trim();
                        }
                        return origWriteText(text);
                    };
                } catch {
                    const proto = win.Clipboard?.prototype;
                    if (proto && proto.writeText) {
                        const protoOrig = proto.writeText;
                        proto.writeText = function (text) {
                            if (typeof text === 'string' && text.trim()) {
                                lastCapturedKey = text.trim();
                            }
                            return protoOrig.apply(this, arguments);
                        };
                    }
                }
            }
        } catch (e) {
            console.warn('[KinguinScript] Failed to hook clipboard.writeText:', e);
        }

        try {
            const origExec = win.document.execCommand;
            if (typeof origExec === 'function') {
                win.document.execCommand = function (cmd) {
                    if (String(cmd).toLowerCase() === 'copy') {
                        const sel = win.getSelection?.()?.toString()?.trim();
                        const val = win.document.activeElement?.value?.trim();
                        if (sel || val) lastCapturedKey = sel || val;
                    }
                    return origExec.apply(this, arguments);
                };
            }
        } catch (_) {}

        win.document.addEventListener('copy', () => {
            const sel = win.getSelection?.()?.toString()?.trim();
            const val = win.document.activeElement?.value?.trim();
            if (sel || val) lastCapturedKey = sel || val;
        }, true);
    }

    // =========================================================
    // 2. DOM UTILITIES & TITLE CLEANING
    // =========================================================
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    function getText(el) {
        return (el?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim();
    }

    function cleanTitle(title) {
        return title
            .replace(/\s+(?:PC\s+)?(?:Steam|Epic(?:\s+Games)?|GOG|Origin|EA(?:\s+App)?|Ubisoft(?:\s+Connect)?|Uplay|Rockstar|Battle\.net|Microsoft\s+Store)\s+(?:CD[\s-]+)?Key\b.*$/i, '')
            .trim();
    }

    function isVisible(el) {
        if (!el || !el.isConnected) return false;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return false;
        const style = window.getComputedStyle(el);
        return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
    }

    function safeClick(el) {
        if (!el) return;
        if (typeof el.click === 'function') {
            el.click();
        } else {
            el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
        }
    }

    function findButtons(regex, scope = document, excludeSet = null) {
        const els = Array.from(scope.querySelectorAll('button, a, [role="button"]'));
        return els.filter((el) => {
            if (el.closest('#kinguin-auto-panel')) return false;
            if (excludeSet && excludeSet.has(el)) return false;
            return isVisible(el) && regex.test(getText(el));
        });
    }

    function containsViewKeyButton(el) {
        return findButtons(/^view key$/i, el).length > 0;
    }

    function isFullViewport(el) {
        const r = el.getBoundingClientRect();
        return r.width >= window.innerWidth * 0.95 && r.height >= window.innerHeight * 0.95;
    }

    function getActiveModal() {
        // 1. Standard ARIA / modal selectors
        const dialogCandidates = Array.from(
            document.querySelectorAll('[role="dialog"], [aria-modal="true"], [class*="modal" i], [class*="dialog" i]')
        ).filter((el) => {
            if (el.closest('#kinguin-auto-panel')) return false;
            if (el.querySelector('#kinguin-auto-panel')) return false;
            if (!isVisible(el)) return false;
            if (containsViewKeyButton(el)) return false;
            const r = el.getBoundingClientRect();
            return r.width > 220 && r.height > 120 && !isFullViewport(el);
        });
        if (dialogCandidates.length) {
            return dialogCandidates[dialogCandidates.length - 1];
        }

        // 2. Fallback: locate modal by its heading ("VIEW YOUR PRODUCT", etc.)
        const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, div, span')).filter((el) => {
            if (el.closest('#kinguin-auto-panel')) return false;
            if (!isVisible(el)) return false;
            return /^(view your product|claim your product|claim product|your key)$/i.test(getText(el));
        });

        if (headings.length) {
            let cur = headings[headings.length - 1];
            let best = cur;
            while (cur.parentElement && cur.parentElement !== document.body) {
                const parent = cur.parentElement;
                if (parent.querySelector('#kinguin-auto-panel')) break;
                if (containsViewKeyButton(parent)) break;
                if (isFullViewport(parent)) break;
                best = parent;
                cur = parent;
            }
            const r = best.getBoundingClientRect();
            if (r.width > 220 && r.height > 120) return best;
        }

        return null;
    }

    function findGameItems() {
        const viewKeyButtons = findButtons(/^view key$/i, document);
        const items = [];

        for (const btn of viewKeyButtons) {
            let card = btn.parentElement;
            while (card && card.parentElement && card.parentElement !== document.body) {
                const btnsInParent = findButtons(/^view key$/i, card.parentElement);
                if (btnsInParent.length > 1) break;
                card = card.parentElement;
            }

            let gameName = 'Unknown Game';
            if (card) {
                const links = Array.from(card.querySelectorAll('a[href]'));
                const titleLink = links.find((a) => {
                    const t = getText(a);
                    return t.length > 1 && !/^(view key|show more|show less)$/i.test(t);
                });
                if (titleLink) {
                    gameName = cleanTitle(getText(titleLink));
                }
            }

            items.push({ gameName, card, viewKeyBtn: btn });
        }

        return items;
    }

    function extractKeyFromDOM(scope) {
        if (!scope) return null;

        const keyExactRegex = /^[A-Z0-9]{4,6}(?:-[A-Z0-9]{4,6}){2,4}$/;

        // Pass 1: check inputs / leaf elements whose own text is strictly the key
        const elements = Array.from(scope.querySelectorAll('input, textarea, code, pre, span, p, div, strong, b'));
        for (const el of elements) {
            if (!isVisible(el)) continue;
            if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
                const val = (el.value || '').trim();
                if (keyExactRegex.test(val)) return val;
            } else if (el.children.length === 0) {
                const txt = getText(el);
                if (keyExactRegex.test(txt)) return txt;
            }
        }

        // Pass 2: fallback uppercase pattern scan across modal text
        const text = getText(scope);
        const steamMatch = text.match(/\b[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}(?:-[A-Z0-9]{5}){0,2}\b/);
        if (steamMatch) return steamMatch[0];

        const genericMatch = text.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}(?:-[A-Z0-9]{4}){1,2}\b/);
        if (genericMatch) return genericMatch[0];

        return null;
    }

    function findCopyButton(scope, excludeSet = null) {
        if (!scope) return null;

        // 1. Explicit text button ("Copy", "Copy Key")
        const textBtn = findButtons(/copy(\s+key)?/i, scope, excludeSet)[0];
        if (textBtn) return textBtn;

        // 2. Attribute-labeled copy button (aria-label, title, data-testid)
        const attrBtn = Array.from(
            scope.querySelectorAll('button, [role="button"], [aria-label*="copy" i], [title*="copy" i], [data-testid*="copy" i]')
        ).find((el) => {
            if (el.closest('#kinguin-auto-panel')) return false;
            if (excludeSet && excludeSet.has(el)) return false;
            if (!isVisible(el)) return false;
            const label = `${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''} ${el.getAttribute('data-testid') || ''}`;
            return /copy/i.test(label);
        });
        if (attrBtn) return attrBtn;

        // 3. Icon-only copy button inside modal body (excluding top-right close X)
        const scopeRect = scope.getBoundingClientRect();
        const iconCandidates = Array.from(scope.querySelectorAll('button, [role="button"], svg')).filter((el) => {
            if (!isVisible(el)) return false;
            if (el.tagName.toLowerCase() === 'svg' && el.closest('button, [role="button"]')) return false;
            const r = el.getBoundingClientRect();
            const isTopRightClose = (r.top - scopeRect.top < 100) && (scopeRect.right - r.right < 100);
            if (isTopRightClose) return false;
            return getText(el) === '' && (el.tagName.toLowerCase() === 'svg' || el.querySelector('svg'));
        });

        return iconCandidates.length ? iconCandidates[0] : null;
    }

    async function waitForCondition(fn, timeoutMs = CONFIG.waitTimeoutMs) {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
            if (shouldStop) return null;
            const res = fn();
            if (res) return res;
            await sleep(CONFIG.pollIntervalMs);
        }
        return null;
    }

    async function closeModalIfOpen() {
        const modal = getActiveModal();
        if (!modal) return;

        // 1. Explicit close button
        let closeEl =
            modal.querySelector('[aria-label*="close" i], [title*="close" i], [data-testid*="close" i]') ||
            findButtons(/^(×|✕|x|close|done)$/i, modal)[0];

        // 2. Top-right icon button / clickable SVG inside modal
        if (!closeEl) {
            const modalRect = modal.getBoundingClientRect();
            const candidates = Array.from(modal.querySelectorAll('button, [role="button"], svg')).filter((el) => {
                if (!isVisible(el)) return false;
                if (el.tagName.toLowerCase() === 'svg' && el.closest('button, [role="button"]')) return false;
                const r = el.getBoundingClientRect();
                const nearTop = r.top - modalRect.top < 100;
                const nearRight = modalRect.right - r.right < 100;
                return nearTop && nearRight && getText(el) === '';
            });
            if (candidates.length) closeEl = candidates[0];
        }

        if (closeEl) {
            safeClick(closeEl.closest('button, [role="button"]') || closeEl);
            const closed = await waitForCondition(() => !getActiveModal(), 2000);
            if (closed) return;
        }

        // 3. Fallback: Escape key
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
        await waitForCondition(() => !getActiveModal(), 1500);
    }

    // =========================================================
    // 3. MAIN WORKFLOW: VIEW KEY -> (CLAIM PRODUCT) -> COPY KEY
    // =========================================================
    async function processSingleItem(item, index, total) {
        const { gameName, card, viewKeyBtn } = item;
        setStatus(`[${index + 1}/${total}] Opening: ${gameName}`);

        await closeModalIfOpen();

        const existingClaimBtns = new Set(findButtons(/claim/i, document));
        const existingCopyBtns = new Set(findButtons(/copy/i, document));

        card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        await sleep(250);

        lastCapturedKey = null;
        safeClick(viewKeyBtn);

        // Wait for either: Claim button, direct key in modal, or Copy button
        const stage1 = await waitForCondition(() => {
            const modal = getActiveModal();
            const scope = modal || card || document;
            const excludeClaim = scope === document ? existingClaimBtns : null;
            const excludeCopy = scope === document ? existingCopyBtns : null;

            const claimBtn = findButtons(/claim(\s+product|\s+key)?/i, scope, excludeClaim)[0];
            if (claimBtn) return { type: 'claim', btn: claimBtn, scope };

            if (modal) {
                const domKey = extractKeyFromDOM(modal);
                if (domKey) return { type: 'key', key: domKey, scope: modal };

                const copyBtn = findCopyButton(modal);
                if (copyBtn) return { type: 'copy', btn: copyBtn, scope: modal };
            } else {
                const copyBtn = findButtons(/copy(\s+key)?/i, scope, excludeCopy)[0];
                if (copyBtn) return { type: 'copy', btn: copyBtn, scope };
            }

            return null;
        });

        if (!stage1) {
            await closeModalIfOpen();
            return { game: gameName, key: 'TIMEOUT_VIEW_KEY' };
        }

        let foundKey = stage1.type === 'key' ? stage1.key : null;
        let copyBtn = stage1.type === 'copy' ? stage1.btn : null;
        let activeScope = stage1.scope;

        // Branch A: Key is already visible right after VIEW KEY
        if (foundKey) {
            setStatus(`[${index + 1}/${total}] Captured key: ${gameName}`);
        }

        // Branch B: Needs CLAIM PRODUCT first
        if (stage1.type === 'claim') {
            setStatus(`[${index + 1}/${total}] Claiming: ${gameName}`);

            const checkboxes = Array.from(activeScope.querySelectorAll('input[type="checkbox"]'))
                .filter((cb) => !cb.checked && isVisible(cb));
            for (const cb of checkboxes) {
                safeClick(cb);
                await sleep(150);
            }

            safeClick(stage1.btn);

            const stage2 = await waitForCondition(() => {
                const modal = getActiveModal();
                const scope = modal || card || document;

                const domKey = extractKeyFromDOM(scope);
                if (domKey) return { key: domKey, btn: null, scope };

                const btn = modal
                    ? findCopyButton(modal)
                    : findButtons(/copy(\s+key)?/i, scope, existingCopyBtns)[0];
                if (btn) return { key: null, btn, scope };

                return null;
            });

            if (stage2) {
                foundKey = stage2.key;
                copyBtn = stage2.btn;
                activeScope = stage2.scope;
            }
        }

        // Branch C: Use Copy button if key wasn't read directly from DOM
        if (!foundKey && copyBtn) {
            setStatus(`[${index + 1}/${total}] Copying key: ${gameName}`);
            lastCapturedKey = null;
            safeClick(copyBtn);
            await sleep(350);
            foundKey = lastCapturedKey || extractKeyFromDOM(getActiveModal() || activeScope || card);
        }

        await sleep(200);
        await closeModalIfOpen();

        return { game: gameName, key: foundKey || 'NOT_FOUND' };
    }

    async function runAll() {
        if (isRunning) return;

        await closeModalIfOpen();
        const items = findGameItems();
        if (!items.length) {
            setStatus('No VIEW KEY buttons found on this page.');
            return;
        }

        isRunning = true;
        shouldStop = false;
        results.length = 0;
        updateOutputUI();
        toggleButtons(true);

        for (let i = 0; i < items.length; i++) {
            if (shouldStop) break;
            const res = await processSingleItem(items[i], i, items.length);
            results.push(res);
            updateOutputUI();
            await sleep(CONFIG.stepDelayMs);
        }

        isRunning = false;
        toggleButtons(false);

        const text = buildFormattedText();
        if (text) {
            GM_setClipboard(text, 'text');
            setStatus(
                shouldStop
                    ? `Stopped (${results.length}/${items.length}). Copied partial results.`
                    : `Done (${results.length}/${items.length})! Copied to clipboard.`
            );
        } else {
            setStatus('Finished, but no keys were captured.');
        }
    }

    // =========================================================
    // 4. FORMATTING & FLOATING PANEL UI
    // =========================================================
    function buildFormattedText() {
        const useDash = document.getElementById('kg-opt-dash')?.checked ?? CONFIG.defaultPrefixDash;
        const prefix = useDash ? '- ' : '';

        return results
            .map(({ game, key }) => `${prefix}${game}:${key}`)
            .join('\n');
    }

    function updateOutputUI() {
        const ta = document.getElementById('kg-output');
        if (ta) ta.value = buildFormattedText();
    }

    function setStatus(msg) {
        const el = document.getElementById('kg-status');
        if (el) el.textContent = msg;
    }

    function toggleButtons(running) {
        const runBtn = document.getElementById('kg-btn-run');
        const stopBtn = document.getElementById('kg-btn-stop');
        if (runBtn) runBtn.disabled = running;
        if (stopBtn) stopBtn.disabled = !running;
    }

    function createPanel() {
        if (document.getElementById('kinguin-auto-panel')) return;

        const panel = document.createElement('div');
        panel.id = 'kinguin-auto-panel';
        panel.style.cssText = `
            position: fixed;
            bottom: 16px;
            right: 16px;
            width: 340px;
            background: #181a1f;
            color: #e6e6e6;
            border: 1px solid #353945;
            border-radius: 10px;
            padding: 12px;
            z-index: 999999;
            font-family: system-ui, -apple-system, sans-serif;
            font-size: 13px;
            box-shadow: 0 8px 24px rgba(0,0,0,0.45);
        `;

        panel.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                <strong style="color:#4ade80;">Kinguin Key Copier</strong>
                <button id="kg-btn-toggle" style="background:none;border:none;color:#9ca3af;cursor:pointer;font-size:14px;">—</button>
            </div>
            <div id="kg-body">
                <div style="display:flex;gap:6px;margin-bottom:8px;">
                    <button id="kg-btn-run" style="flex:1;padding:7px;background:#22c55e;color:#052e16;font-weight:700;border:none;border-radius:6px;cursor:pointer;">Run Auto</button>
                    <button id="kg-btn-stop" disabled style="padding:7px 10px;background:#ef4444;color:#fff;font-weight:600;border:none;border-radius:6px;cursor:pointer;">Stop</button>
                    <button id="kg-btn-copy" style="padding:7px 10px;background:#3b82f6;color:#fff;font-weight:600;border:none;border-radius:6px;cursor:pointer;">Copy</button>
                </div>
                <div style="display:flex;gap:12px;margin-bottom:8px;font-size:12px;color:#cbd5e1;">
                    <label style="cursor:pointer;"><input type="checkbox" id="kg-opt-dash" ${CONFIG.defaultPrefixDash ? 'checked' : ''}> Prefix with "- "</label>
                </div>
                <textarea id="kg-output" rows="6" placeholder="game:key will appear here..." style="width:100%;box-sizing:border-box;background:#0f1115;color:#f8fafc;border:1px solid #2e323d;border-radius:6px;padding:6px;font-family:monospace;font-size:12px;resize:vertical;"></textarea>
                <div id="kg-status" style="margin-top:6px;font-size:11px;color:#94a3b8;">Ready. Click "Run Auto" to start.</div>
            </div>
        `;

        document.body.appendChild(panel);

        document.getElementById('kg-btn-run').addEventListener('click', runAll);
        document.getElementById('kg-btn-stop').addEventListener('click', () => {
            shouldStop = true;
            setStatus('Stopping after current item...');
        });
        document.getElementById('kg-btn-copy').addEventListener('click', () => {
            const text = buildFormattedText();
            if (!text) return setStatus('Nothing to copy yet.');
            GM_setClipboard(text, 'text');
            setStatus(`Copied ${results.length} line(s) to clipboard.`);
        });
        document.getElementById('kg-opt-dash').addEventListener('change', updateOutputUI);

        document.getElementById('kg-btn-toggle').addEventListener('click', (e) => {
            const body = document.getElementById('kg-body');
            const hidden = body.style.display === 'none';
            body.style.display = hidden ? 'block' : 'none';
            e.target.textContent = hidden ? '—' : '+';
        });
    }
    // =========================================================
    // 5. SPA ROUTE WATCHER & AUTO-MOUNT PANEL
    // =========================================================
    function isTargetPage() {
        const path = location.pathname;
        return (
            path.startsWith('/new-checkout/success') ||
            path.startsWith('/app/dashboard/inventory') ||
            path.startsWith('/order/')
        );
    }

    function syncPanel() {
        const existing = document.getElementById('kinguin-auto-panel');
        if (isTargetPage()) {
            if (!existing && document.body) createPanel();
        } else if (existing) {
            existing.remove();
        }
    }

    // Initialize
    installClipboardHooks();
    syncPanel();

    // Theo dõi chuyển trang SPA & trường hợp React re-render làm mất panel
    let lastUrl = location.href;
    const observer = new MutationObserver(() => {
        if (location.href !== lastUrl) {
            lastUrl = location.href;
        }
        syncPanel();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
})();