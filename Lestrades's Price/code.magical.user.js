// ==UserScript==
// @name         Lestrade's Prices - Magical Version
// @namespace    https://lestrades.com
// @version      1.0
// @description  Fetches Steam app prices from the pricing API and updates Lestrades.
// @match        https://lestrades.com/*
// @connect      magical.zenny.moe
// @author       Zenny
// @icon         https://www.google.com/s2/favicons?sz=64&domain=lestrades.com
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @run-at       document-end
// @homepageURL  https://github.com/ZennyFZ/Lestrades-Prices-Experiment
// @downloadURL  https://github.com/ZennyFZ/Lestrades-Prices-Experiment/raw/refs/heads/main/Lestrades-Prices-Magical.user.js
// @updateURL    https://github.com/ZennyFZ/Lestrades-Prices-Experiment/raw/refs/heads/main/Lestrades-Prices-Magical.user.js
// ==/UserScript==

(function () {
  "use strict";

  const PRICE_API_ORIGIN = "https://magical.zenny.moe";
  const PRICE_API_REGION = "us";
  const GAME_LINK_SELECTOR = "a[data-appid], a[data-ggu]";

  const REQUEST_INTERVAL_MS = 6000;
  const REQUEST_TIMEOUT_MS = 30000;
  const CACHE_DURATION = 7 * 24 * 60 * 60 * 1000; // one week
  const ITEMS_PER_PAGE = 50; // items per page in the cache view
  const MONTH_MS = 30 * 24 * 60 * 60 * 1000;
  const GAME_NAME_WIDTH = 70; // width of game names for making cache view look nicer
  const ICON_URL =
    "R0lGODlhEAAQALMAAAAQGACU3hBS/2tze3N7e4R71pScnL3GxsZznNbe3t7e3u8YMe/v7////////wCS2yH5BAEAAA8ALAAAAAAQABAAAARM8MlJq704W8ApBxUwKAP4iKR5Kg2jgADrmkDTGF3N4N3ZHBzeL5gb1hoLBPBY0uImjYLgBoC+TglbI8Fh2bgTVEkiVPf7Z7NmzW4/IgA7";
  if (location.hostname !== "lestrades.com") return;

  // ---------------------------------------------------------------------------
  // Lestrades.com Entrypoint
  // ---------------------------------------------------------------------------
  let cachedPrices = GM_getValue("cachedPrices", {});
  if (!cachedPrices || typeof cachedPrices !== "object" || Array.isArray(cachedPrices)) {
    cachedPrices = {};
  }

  const requestQueue = [];
  let appItems = [];
  let requestTimer;
  let nextRequestAt = 0;

  pruneOldEntries();

  if (typeof GM_registerMenuCommand === "function") {
    GM_registerMenuCommand("View Cached Prices", viewCachedPrices);
    GM_registerMenuCommand("Clear Cached Prices", clearCachedPrices);
    GM_registerMenuCommand("Soft load (only missing)", softLoad);
    GM_registerMenuCommand("Hard load (refresh all)", hardLoad);
  }

  if (document.readyState === "complete") {
    init();
  } else {
    window.addEventListener("load", init, { once: true });
  }

  function init() {
    document.querySelectorAll(GAME_LINK_SELECTOR).forEach(addPriceButton);

    new MutationObserver((changes) => {
      for (const change of changes) {
        for (const node of change.addedNodes) {
          if (!(node instanceof Element) || !node.isConnected) continue;
          if (node.matches(GAME_LINK_SELECTOR)) addPriceButton(node);
          node.querySelectorAll(GAME_LINK_SELECTOR).forEach(addPriceButton);
        }
      }
    }).observe(document.body, { childList: true, subtree: true });

    // Lestrades can request one priority price when the page loads.
    const priorityLink = document.querySelector("#gg-priority");
    const priorityApp = priorityLink && readApp(priorityLink);
    if (priorityApp) setTimeout(() => fetchItemPrice(priorityApp), 5000);
  }

  // ---------------------------------------------------------------------------
  // Price API request queue
  // ---------------------------------------------------------------------------
  function scheduleRequest() {
    if (requestTimer !== undefined || !requestQueue.length) return;

    requestTimer = setTimeout(() => {
      requestTimer = undefined;
      const request = requestQueue.shift();
      nextRequestAt = Date.now() + REQUEST_INTERVAL_MS;
      try {
        GM_xmlhttpRequest(request);
      } catch (error) {
        request.onerror(error);
      }
      scheduleRequest();
    }, Math.max(0, nextRequestAt - Date.now()));
  }

  // ---------------------------------------------------------------------------
  // Steam app links
  // ---------------------------------------------------------------------------
  function readApp(link) {
    const store = link.getAttribute("data-store");
    if (store && store.split("|", 1)[0].toLowerCase() !== "steam") return null;

    const nativeAppId = link.getAttribute("data-appid");
    const ggu = link.getAttribute("data-ggu") || "";
    if (!nativeAppId && (link.hasAttribute("data-subid") || /^\/?(?:steam\/)?sub\//.test(ggu))) {
      return null;
    }
    const steamAppId = nativeAppId ||
      ggu.match(/^\/?(?:steam\/)?app\/([1-9]\d{0,9})\/?$/)?.[1] ||
      steamStoreAppId(link) ||
      greyMarketSteamAppId(link);
    if (!steamAppId || !/^[1-9]\d{0,9}$/.test(steamAppId)) return null;

    // The site may store a game slug and a Lestrades ID in its price key.
    let priceKey = "app/" + steamAppId;
    if (!nativeAppId && ggu) priceKey = ggu.includes("/") ? ggu : "game/" + ggu;
    return {
      steamAppId,
      appId: store ? priceKey + "|" + store : priceKey,
      gameName: link.textContent.trim() || document.title,
    };
  }

  function steamStoreAppId(link) {
    return link.href?.match(/^https:\/\/store\.steampowered\.com\/app\/([1-9]\d{0,9})(?:[/?#]|$)/i)?.[1];
  }

  function greyMarketSteamAppId(link) {
    const row = link.closest("tr");
    if (row?.querySelector("th")?.textContent.trim() !== "Grey Market") return;

    const table = row.closest("table");
    const redeemRow = Array.from(table?.rows || []).find(
      (entry) => entry.querySelector("th")?.textContent.trim() === "Redeem On",
    );
    if (!redeemRow) return;

    const ids = new Set(
      Array.from(redeemRow.querySelectorAll("a[href]"), steamStoreAppId).filter(Boolean),
    );
    if (ids.size === 1) return ids.values().next().value;
  }

  function addPriceButton(link) {
    if (link.id === "gg-priority" || !link.matches(GAME_LINK_SELECTOR)) return;
    const app = readApp(link);
    if (!app) return;

    // Claim the same price attributes as v1 so it can be replaced by v2.
    link.removeAttribute("data-appid");
    link.removeAttribute("data-subid");
    link.removeAttribute("data-ggu");

    const btnId = `ggdeals_btn_${Math.random().toString(36).slice(2, 11)}`;
    const container = document.createElement("span");
    container.classList.add("ggdeals-price-container");
    container.innerHTML = `
                <a id="${btnId}" class="gg-btn">
                    <img src="data:image/gif;base64,${ICON_URL}" title="GG.Deals: Click to load/update price info!">
                </a>
                <small id="${btnId}_after"></small>`;
    link.insertAdjacentElement("afterend", container);

    const priceLabel = container.querySelector("small");
    const item = { ...app, priceLabel };
    appItems.push(item);
    container.querySelector(".gg-btn").addEventListener("click", () => {
      const pageWindow = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
      pageWindow._ignor_clic = true;
      fetchItemPrice(item);
    });

    const cached = cachedPrices[app.appId];
    if (isCacheFresh(cached)) showPrice(priceLabel, formatPrice(cached.price));
  }

  // ---------------------------------------------------------------------------
  // Cache View & Actions
  // ---------------------------------------------------------------------------
  function showPrice(priceLabel, text) {
    if (priceLabel) priceLabel.textContent = ` (${text})`;
  }

  function formatPrice(price) {
    return `USD ${(Number(price.slice(4)) / 100).toFixed(2)}`;
  }

  function viewCachedPrices() {
    const now = Date.now();
    const allEntries = Object.entries(cachedPrices).map(([key, data]) => {
      return {
        gameName: data.name || key,
        price: formatPrice(data.price),
        ageStr: formatAge(now - data.timestamp),
        appid: data.appid || key,
      };
    });

    // Sort by gameName alphabetically
    allEntries.sort((a, b) => a.gameName.localeCompare(b.gameName));
    showPagedPopup(allEntries);
  }

  function showPagedPopup(allEntries) {
    let currentPage = 0;
    let filteredEntries = [...allEntries];
    const totalPages = () => Math.ceil(filteredEntries.length / ITEMS_PER_PAGE);

    const overlay = document.createElement("div");
    overlay.style = `
        position: fixed; top:0; left:0; width:100%; height:100%;
        background-color: rgba(0,0,0,0.7); z-index:999999; display:flex;
        align-items:center; justify-content:center;
    `;

    const popup = document.createElement("div");
    popup.style = `
        background:#333; color:#fff; padding:20px; border-radius:8px; width:80%;
        max-height:80%; overflow-y:auto; box-sizing:border-box; position:relative;
        font-family: monospace;
    `;

    const closeXButton = document.createElement("button");
    closeXButton.textContent = "✖";
    closeXButton.style = `
        position:absolute; top:10px; right:10px; background:transparent; color:#fff;
        border:none; font-size:20px; cursor:pointer;
    `;
    closeXButton.addEventListener("click", () =>
      document.body.removeChild(overlay),
    );
    popup.appendChild(closeXButton);

    const h1 = document.createElement("h1");
    h1.textContent = `Cached Prices (${filteredEntries.length} cached items)`;
    h1.style.marginTop = "0";
    h1.style.paddingRight = "30px";
    popup.appendChild(h1);

    // Search bar
    const searchDiv = document.createElement("div");
    searchDiv.style.marginBottom = "10px";
    const searchInput = document.createElement("input");
    searchInput.type = "text";
    searchInput.placeholder = "Search game name or appid...";
    searchInput.style.marginRight = "5px";

    const searchButton = document.createElement("button");
    searchButton.textContent = "Search";
    searchButton.style.marginRight = "5px";

    const clearButton = document.createElement("button");
    clearButton.textContent = "Reset";

    searchButton.addEventListener("click", () => {
      const query = searchInput.value.trim().toLowerCase();
      if (query) {
        filteredEntries = allEntries.filter(
          (e) =>
            e.gameName.toLowerCase().includes(query) ||
            (e.appid && e.appid.toString().includes(query)),
        );
      } else {
        filteredEntries = [...allEntries];
      }
      currentPage = 0;
      renderPage();
      h1.textContent = `Cached Prices (${filteredEntries.length} cached items)`;
    });

    clearButton.addEventListener("click", () => {
      searchInput.value = "";
      filteredEntries = [...allEntries];
      currentPage = 0;
      renderPage();
      h1.textContent = `Cached Prices (${filteredEntries.length} cached items)`;
    });

    searchDiv.appendChild(searchInput);
    searchDiv.appendChild(searchButton);
    searchDiv.appendChild(clearButton);
    popup.appendChild(searchDiv);

    const resultsDiv = document.createElement("div");
    popup.appendChild(resultsDiv);

    const paginationDiv = document.createElement("div");
    paginationDiv.style.marginTop = "10px";

    const prevButton = document.createElement("button");
    prevButton.textContent = "Previous";
    prevButton.style.marginRight = "5px";

    const nextButton = document.createElement("button");
    nextButton.textContent = "Next";

    prevButton.addEventListener("click", () => {
      if (currentPage > 0) {
        currentPage--;
        renderPage();
      }
    });
    nextButton.addEventListener("click", () => {
      if (currentPage < totalPages() - 1) {
        currentPage++;
        renderPage();
      }
    });

    paginationDiv.appendChild(prevButton);
    paginationDiv.appendChild(nextButton);
    popup.appendChild(paginationDiv);

    const closeButton = document.createElement("button");
    closeButton.textContent = "Close";
    closeButton.style = `
        margin-top:10px; background:#555; color:#fff; border:none;
        padding:5px 10px; cursor:pointer;
    `;
    closeButton.addEventListener("click", () => {
      document.body.removeChild(overlay);
    });
    popup.appendChild(closeButton);

    overlay.appendChild(popup);
    document.body.appendChild(overlay);

    function renderPage() {
      resultsDiv.textContent = "";
      const start = currentPage * ITEMS_PER_PAGE;
      const end = start + ITEMS_PER_PAGE;
      const pageItems = filteredEntries.slice(start, end);
      if (!pageItems.length) {
        resultsDiv.textContent = "No results.";
        return;
      }
      const results = document.createElement("pre");
      results.textContent = pageItems.map((entry) =>
        `${entry.gameName.padEnd(GAME_NAME_WIDTH)} [${entry.appid}] ${entry.price} (Age: ${entry.ageStr})`,
      ).join("\n");
      resultsDiv.appendChild(results);
    }

    renderPage();
  }

  function clearCachedPrices() {
    if (confirm("Are you sure you want to clear the price cache?")) {
      cachedPrices = {};
      GM_setValue("cachedPrices", cachedPrices);
      alert("Price cache cleared.");
    }
  }

  function softLoad() {
    loadPrices(false);
  }

  function hardLoad() {
    loadPrices(true);
  }

  function loadPrices(refreshAll) {
    appItems = appItems.filter(({ priceLabel }) => priceLabel.isConnected);
    for (const item of appItems) {
      if (refreshAll || !isCacheFresh(cachedPrices[item.appId])) {
        fetchItemPrice(item);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Storing in cache & syncing back to Lestrades
  // ---------------------------------------------------------------------------
  function updatePrice({ appId, gameName, priceLabel }, priceInfo) {
    cachedPrices[appId] = {
      price: priceInfo,
      name: gameName || appId,
      appid: appId,
      timestamp: Date.now(),
    };
    GM_setValue("cachedPrices", cachedPrices);
    showPrice(priceLabel, formatPrice(priceInfo));

    if (!document.querySelector("#wedge")) return;

    const pageWin = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
    const body = new URLSearchParams({ gg: priceInfo, app: appId });
    if (pageWin.we_sessvar && pageWin.we_sessid) {
      body.set(pageWin.we_sessvar, pageWin.we_sessid);
    }

    fetch("/?action=ajax;sa=gg", {
      method: "POST",
      credentials: "same-origin",
      body,
    }).then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    }).catch((error) => console.error("Lestrades price sync failed:", error));
  }

  // ---------------------------------------------------------------------------
  // Fetch logic (always fresh on manual click)
  // ---------------------------------------------------------------------------
  function fetchItemPrice(item) {
    const { steamAppId, priceLabel } = item;
    showPrice(priceLabel, "…");

    requestQueue.push({
      method: "GET",
      url: `${PRICE_API_ORIGIN}/api/v1/prices/${steamAppId}?region=${PRICE_API_REGION}`,
      timeout: REQUEST_TIMEOUT_MS,
      anonymous: true,
      onload: (response) => {
        if (response.status < 200 || response.status >= 300) {
          showPrice(priceLabel, response.status === 404 ? "No price" : "Error");
          return;
        }

        let price;
        try {
          price = JSON.parse(response.responseText)?.price;
        } catch {
          showPrice(priceLabel, "Error");
          return;
        }

        const cents = Number.isFinite(price) ? Math.round(price * 100) : NaN;
        if (!Number.isSafeInteger(cents) || price < 0) {
          showPrice(priceLabel, "Error");
          return;
        }

        updatePrice(item, `USD|${cents}`);
      },
      onerror: () => showPrice(priceLabel, "Error"),
      ontimeout: () => showPrice(priceLabel, "Timeout"),
    });
    scheduleRequest();
  }

  // ---------------------------------------------------------------------------
  // Freshness / pruning
  // ---------------------------------------------------------------------------
  function isCacheFresh(entry) {
    return entry && Date.now() - entry.timestamp < CACHE_DURATION;
  }

  function pruneOldEntries() {
    const now = Date.now();
    let changed = false;
    for (const [key, data] of Object.entries(cachedPrices)) {
      if (!/^USD\|\d+$/.test(data?.price) || !Number.isFinite(data.timestamp) ||
          now - data.timestamp > MONTH_MS) {
        delete cachedPrices[key];
        changed = true;
      }
    }
    if (changed) {
      GM_setValue("cachedPrices", cachedPrices);
    }
  }

  function formatAge(ms) {
    const ageInDays = ms / (1000 * 60 * 60 * 24);
    const ageInHours = ageInDays * 24;
    const ageInMinutes = ageInHours * 60;

    if (ageInHours < 1) {
      return `${ageInMinutes.toFixed(2)} minutes`;
    } else if (ageInHours < 24) {
      return `${ageInHours.toFixed(2)} hours`;
    }
    return `${ageInDays.toFixed(2)} days`;
  }
})();
