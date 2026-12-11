// ==UserScript==
// @name         Lestrade's Quick Wishlist
// @namespace    https://lestrades.com/
// @version      1.1.0
// @description  Add games from another user's wishlist to your wishlist or tradables.
// @author       Zenny
// @match        https://lestrades.com/@*/wishlist/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=lestrades.com
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';

  const WISHLIST_BUTTON_CLASS = 'lt-quick-wishlist';
  const TRADABLE_BUTTON_CLASS = 'lt-quick-tradable';
  const GAME_LINK_SELECTOR = 'tr.img a[href^="/game/"]';
  const GAME_PATH_PATTERN = /^\/game\/(\d+)\/$/;
  const WISHLIST_EDIT_PATTERN = /^\/wishlist\/edit\/(\d+)\/?$/;

  const style = document.createElement('style');
  style.textContent = `
    .${WISHLIST_BUTTON_CLASS},
    .${TRADABLE_BUTTON_CLASS} {
      margin-left: 6px;
      padding: 2px 6px 3px;
      border: 0;
      border-radius: 6px;
      background: #3f4553;
      color: #fff;
      font: 600 12px/16px Inter, Arial, system-ui, sans-serif;
      vertical-align: 1px;
      cursor: pointer;
      transition: background-color 140ms ease, color 140ms ease;
    }

    .${WISHLIST_BUTTON_CLASS}:hover:not(:disabled) {
      background: #555d70;
    }

    .${TRADABLE_BUTTON_CLASS} {
      background: #385c50;
    }

    .${TRADABLE_BUTTON_CLASS}:hover:not(:disabled) {
      background: #4c7868;
    }

    .${WISHLIST_BUTTON_CLASS}:focus-visible,
    .${TRADABLE_BUTTON_CLASS}:focus-visible {
      outline: 2px solid #abc7f2;
      outline-offset: 2px;
    }

    .${WISHLIST_BUTTON_CLASS}:disabled,
    .${TRADABLE_BUTTON_CLASS}:disabled {
      cursor: default;
      opacity: 0.72;
    }

    .${WISHLIST_BUTTON_CLASS}[data-state="done"],
    .${TRADABLE_BUTTON_CLASS}[data-state="done"] {
      background: #4d672f;
      opacity: 1;
    }

    .${WISHLIST_BUTTON_CLASS}[data-state="error"],
    .${TRADABLE_BUTTON_CLASS}[data-state="error"] {
      background: #7b4141;
      opacity: 1;
    }
  `;
  document.head.append(style);

  function parseHtml(html) {
    return new DOMParser().parseFromString(html, 'text/html');
  }

  async function fetchGameDocument(gameId) {
    const response = await fetch(`/game/${gameId}/`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'text/html' },
    });

    if (!response.ok) {
      throw new Error(`Could not open the game page (HTTP ${response.status}).`);
    }

    return parseHtml(await response.text());
  }

  function findAddForm(gameDocument, listName) {
    return [...gameDocument.querySelectorAll('form.addrem')].find((form) => {
      const action = new URL(form.getAttribute('action') || '', location.origin);
      return action.origin === location.origin
        && action.pathname === '/edit/'
        && form.querySelector('input[name="act"][value="add"]')
        && form.querySelector('input[name="list"][value="' + listName + '"]');
    });
  }

  function createAddBody(addForm) {
    const body = new URLSearchParams();
    for (const input of addForm.querySelectorAll('input[name]')) {
      if ((input.type === 'checkbox' || input.type === 'radio') && !input.checked) continue;
      body.append(input.name, input.value);
    }
    if (!body.has('disa')) body.set('disa', '');
    return body;
  }

  async function submitAddForm(addForm, listName) {
    const addUrl = new URL(addForm.getAttribute('action'), location.origin);
    if (addUrl.origin !== location.origin) {
      throw new Error('Refused an unexpected off-site ' + listName + ' form.');
    }

    const response = await fetch(addUrl, {
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'follow',
      headers: {
        Accept: 'text/html',
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      },
      body: createAddBody(addForm),
    });

    if (!response.ok) {
      throw new Error('LesTrades rejected the ' + listName + ' request (HTTP ' + response.status + ').');
    }

    return response;
  }

  function findWishlistItemId(gameDocument) {
    for (const form of gameDocument.querySelectorAll('form[action*="/wishlist/edit/"]')) {
      const action = new URL(form.getAttribute('action'), location.origin);
      const match = action.pathname.match(WISHLIST_EDIT_PATTERN);
      if (match) return match[1];
    }
    return null;
  }

  async function addToWishlist(gameId) {
    const initialDocument = await fetchGameDocument(gameId);
    const existingItemId = findWishlistItemId(initialDocument);

    if (existingItemId) {
      return setUnlimited(existingItemId);
    }

    const addForm = findAddForm(initialDocument, 'wishlist');
    if (!addForm) {
      throw new Error('The add-to-wishlist form was not found. Try refreshing the page.');
    }

    const addResponse = await submitAddForm(addForm, 'wishlist');

    let resultDocument = parseHtml(await addResponse.text());
    let wishlistItemId = findWishlistItemId(resultDocument);

    // Some server responses contain only a confirmation, so refresh the game data once.
    if (!wishlistItemId) {
      resultDocument = await fetchGameDocument(gameId);
      wishlistItemId = findWishlistItemId(resultDocument);
    }

    if (!wishlistItemId) {
      throw new Error('The game was added, but its wishlist item ID could not be found.');
    }

    return setUnlimited(wishlistItemId);
  }

  async function addToTradables(gameId) {
    const gameDocument = await fetchGameDocument(gameId);
    const addForm = findAddForm(gameDocument, 'tradables');
    if (!addForm) {
      throw new Error('The add-to-tradables form was not found. Try refreshing the page.');
    }

    await submitAddForm(addForm, 'tradables');
  }

  async function setUnlimited(wishlistItemId) {
    const response = await fetch(`/wishlist/edit/${wishlistItemId}/quantity/99`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        Accept: '*/*',
        'X-Requested-With': 'XMLHttpRequest',
      },
    });

    if (!response.ok) {
      throw new Error(`The game was added, but unlimited quantity failed (HTTP ${response.status}).`);
    }

    return wishlistItemId;
  }

  function markRowWithListMarker(gameLink, button, markerClass, markerText, markerTitle, addedText, addedTitle) {
    if (!gameLink.parentElement.querySelector(':scope > .' + markerClass)) {
      const marker = document.createElement('span');
      marker.className = markerClass;
      marker.textContent = markerText;
      marker.title = markerTitle;
      gameLink.before(marker, document.createTextNode('\u00a0'));
    }

    button.dataset.state = 'done';
    button.textContent = addedText;
    button.title = addedTitle;
    button.disabled = true;
  }

  function createActionButton(gameLink, gameId, config) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = config.buttonClass;
    button.textContent = config.buttonText;
    button.title = config.title;
    button.setAttribute('aria-label', config.ariaLabel(gameLink.textContent.trim()));

    // Rows are wrapped in labels; prevent a button press from activating the row.
    button.addEventListener('mousedown', (event) => event.stopPropagation());
    button.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();

      button.disabled = true;
      button.dataset.state = 'loading';
      button.textContent = config.loadingText;

      try {
        await config.add(gameId);
        config.mark(gameLink, button);
      } catch (error) {
        console.error('[LesTrades Quick ' + config.logName + ']', error);
        button.disabled = false;
        button.dataset.state = 'error';
        button.textContent = 'Retry';
        button.title = error instanceof Error ? error.message : config.errorMessage;
      }
    });

    return button;
  }

  function createWishlistButton(gameLink, gameId) {
    return createActionButton(gameLink, gameId, {
      buttonClass: WISHLIST_BUTTON_CLASS,
      buttonText: '+ Wishlist',
      loadingText: 'Adding…',
      title: 'Add to my wishlist with unlimited quantity',
      ariaLabel: (gameName) => 'Add ' + gameName + ' to my wishlist with unlimited quantity',
      add: addToWishlist,
      mark: (link, button) => markRowWithListMarker(
        link,
        button,
        'twl',
        '★',
        'In my wishlist',
        'Added ∞',
        'Added to your wishlist with unlimited quantity',
      ),
      logName: 'Wishlist',
      errorMessage: 'Wishlist request failed.',
    });
  }

  function createTradableButton(gameLink, gameId) {
    return createActionButton(gameLink, gameId, {
      buttonClass: TRADABLE_BUTTON_CLASS,
      buttonText: '+ Tradable',
      loadingText: 'Adding…',
      title: 'Add to my tradables',
      ariaLabel: (gameName) => 'Add ' + gameName + ' to my tradables',
      add: addToTradables,
      mark: (link, button) => markRowWithListMarker(
        link,
        button,
        'ttd',
        '⇄',
        'In my tradables',
        'Added ⇄',
        'Added to your tradables',
      ),
      logName: 'Tradables',
      errorMessage: 'Tradables request failed.',
    });
  }

  function addButtons() {
    for (const gameLink of document.querySelectorAll(GAME_LINK_SELECTOR)) {
      if (gameLink.dataset.quickActionsProcessed === 'true') continue;
      gameLink.dataset.quickActionsProcessed = 'true';

      const match = gameLink.getAttribute('href')?.match(GAME_PATH_PATTERN);
      const gameRow = gameLink.closest('tr');
      const isAlreadyWishlisted = Boolean(gameLink.parentElement.querySelector(':scope > .twl'));
      const isAlreadyTradable = Boolean(gameLink.parentElement.querySelector(':scope > .ttd'));

      if (!match || !gameRow) continue;

      let lastButton = gameLink;
      if (!isAlreadyWishlisted) {
        const wishlistButton = createWishlistButton(gameLink, match[1]);
        lastButton.after(wishlistButton);
        lastButton = wishlistButton;
      }
      if (!isAlreadyTradable) {
        lastButton.after(createTradableButton(gameLink, match[1]));
      }
    }
  }

  let scanQueued = false;
  const observer = new MutationObserver(() => {
    if (scanQueued) return;
    scanQueued = true;
    requestAnimationFrame(() => {
      scanQueued = false;
      addButtons();
    });
  });

  addButtons();
  observer.observe(document.body, { childList: true, subtree: true });
})();
