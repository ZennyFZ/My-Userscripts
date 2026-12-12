import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(new URL("./code.user.js", import.meta.url));
const scriptSource = readFileSync(scriptPath, "utf8");

class FixtureElement {
  constructor(tagName, attributes = {}) {
    this.tagName = tagName.toUpperCase();
    this.attributes = new Map(Object.entries(attributes));
    this.children = [];
    this.parentElement = null;
    this.dataset = {};
    this.textContent = attributes.textContent || "";
    this.listeners = new Map();
    this.querySelectorAllHandler = null;
    this.querySelectorHandler = null;
  }

  get className() {
    return this.getAttribute("class") || "";
  }

  set className(value) {
    this.setAttribute("class", value);
  }

  get classList() {
    return {
      contains: (name) => this.className.split(/\s+/).includes(name),
      add: (name) => {
        if (!this.classList.contains(name)) this.className = `${this.className} ${name}`.trim();
      },
    };
  }

  get href() {
    return this.getAttribute("href") || "";
  }

  set href(value) {
    this.setAttribute("href", value);
  }

  get value() {
    return this.getAttribute("value") || "";
  }

  set value(value) {
    this.setAttribute("value", value);
  }

  get name() {
    return this.getAttribute("name") || "";
  }

  get type() {
    return this.getAttribute("type") || "";
  }

  set type(value) {
    this.setAttribute("type", value);
  }

  get checked() {
    return this.attributes.has("checked");
  }

  set checked(value) {
    if (value) this.setAttribute("checked", "");
    else this.attributes.delete("checked");
  }

  get id() {
    return this.getAttribute("id") || "";
  }

  set id(value) {
    this.setAttribute("id", value);
  }

  get target() {
    return this.getAttribute("target") || "";
  }

  set target(value) {
    this.setAttribute("target", value);
  }

  get rel() {
    return this.getAttribute("rel") || "";
  }

  set rel(value) {
    this.setAttribute("rel", value);
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }

  setAttributeListener(name, listener) {
    if (!this.listeners.has(name)) this.listeners.set(name, []);
    this.listeners.get(name).push(listener);
  }

  addEventListener(name, listener) {
    this.setAttributeListener(name, listener);
  }

  after(node) {
    const parent = this.parentElement;
    if (!parent) throw new Error("Fixture element has no parent.");
    const index = parent.children.indexOf(this);
    parent.children.splice(index + 1, 0, node);
    node.parentElement = parent;
  }

  before(node) {
    const parent = this.parentElement;
    if (!parent) throw new Error("Fixture element has no parent.");
    const index = parent.children.indexOf(this);
    parent.children.splice(index, 0, node);
    node.parentElement = parent;
  }

  append(...nodes) {
    for (const node of nodes) {
      this.children.push(node);
      node.parentElement = this;
    }
  }

  prepend(...nodes) {
    this.children.unshift(...nodes);
    for (const node of nodes) node.parentElement = this;
  }

  appendChild(node) {
    this.append(node);
    return node;
  }

  insertAdjacentElement(position, node) {
    if (position !== "afterend") throw new Error(`Unsupported position: ${position}`);
    this.after(node);
    return node;
  }

  querySelectorAll(selector) {
    return this.querySelectorAllHandler?.(selector) || [];
  }

  querySelector(selector) {
    return this.querySelectorHandler?.(selector) || null;
  }

  matches(selector) {
    if (selector.includes("header.cat") && this.tagName === "HEADER" && this.classList.contains("cat")) return true;
    return false;
  }

  closest(selector) {
    return this.closestHandler?.(selector) || null;
  }

  remove() {
    if (!this.parentElement) return;
    const siblings = this.parentElement.children;
    siblings.splice(siblings.indexOf(this), 1);
    this.parentElement = null;
  }

  async click() {
    if (this.disabled) return;
    const event = {
      target: this,
      preventDefault() {},
      stopPropagation() {},
    };
    const handlers = this.listeners.get("click") || [];
    return Promise.all(handlers.map((handler) => handler(event)));
  }

  async change() {
    const event = { target: this };
    const handlers = this.listeners.get("change") || [];
    return Promise.all(handlers.map((handler) => handler(event)));
  }

  get nextElementSibling() {
    if (!this.parentElement) return null;
    const siblings = this.parentElement.children;
    return siblings[siblings.indexOf(this) + 1] || null;
  }

  get isConnected() {
    return Boolean(this.parentElement);
  }
}

class PrintFixtureDocument {
  constructor(topicHrefs = []) {
    this.createdElements = [];
    this.head = new FixtureElement("head");
    this.topicContainer = new FixtureElement("td");
    this.topicLinks = topicHrefs.map((href) => {
      const link = new FixtureElement("a", { href: new URL(href, "https://lestrades.com/").href });
      this.topicContainer.append(link);
      return link;
    });
  }

  createElement(tagName) {
    const element = new FixtureElement(tagName);
    this.createdElements.push(element);
    return element;
  }

  querySelectorAll(selector) {
    if (selector.startsWith("section.homehold table.homeposts")) return this.topicLinks;
    return [];
  }

  querySelector(selector) {
    if (selector === "#lt-recent-print-style") {
      return this.head.children.find((element) => element.getAttribute("id") === "lt-recent-print-style") || null;
    }
    return null;
  }

  getPrintLinks() {
    return this.createdElements.filter((element) => element.classList.contains("lt-recent-print"));
  }
}

class CountryFixtureDocument {
  constructor(profileHrefs = []) {
    this.head = new FixtureElement("head");
    this.observers = [];
    this.gameRoot = new FixtureElement("div", { id: "game" });
    this.heading = new FixtureElement("header", { class: "cat", textContent: "Trading Data" });
    this.content = new FixtureElement("div");
    this.profileLinks = [];
    this.content.querySelectorAllHandler = (selector) => {
      if (selector.startsWith('a[href^="/@"]')) {
        return this.content.children.flatMap((row) => row.children.filter((child) => child.tagName === "A"));
      }
      return [];
    };
    this.content.querySelectorHandler = (selector) => {
      if (selector.includes("tm-lt-country-badge")) {
        return this.content.children.flatMap((row) => row.children).find((child) =>
          child.classList.contains("tm-lt-country-badge"),
        ) || null;
      }
      return null;
    };
    this.gameRoot.querySelectorAllHandler = (selector) => {
      if (selector.includes("header.cat")) return [this.heading];
      if (selector.startsWith('a[href^="/@"]')) return this.content.querySelectorAll(selector);
      if (selector.includes("tm-lt-country-badge")) {
        return this.content.children.flatMap((row) => row.children).filter((child) =>
          child.classList.contains("tm-lt-country-badge"),
        );
      }
      return [];
    };
    this.gameRoot.append(this.heading);
    this.gameRoot.append(this.content);

    for (const href of profileHrefs) this.addProfile(href);
  }

  addProfile(href) {
    const link = new FixtureElement("a", {
      href: new URL(href, "https://lestrades.com/").href,
      textContent: href.split("/").filter(Boolean).at(-1),
    });
    this.profileLinks.push(link);
    const row = new FixtureElement("div");
    row.append(link);
    this.content.append(row);
    return link;
  }

  createElement(tagName) {
    return new FixtureElement(tagName);
  }

  getElementById(id) {
    return id === "game" ? this.gameRoot : null;
  }

  querySelector(selector) {
    return selector === "#game" ? this.gameRoot : null;
  }

  querySelectorAll() {
    return [];
  }

  addEventListener() {}
}

class FixtureMutationObserver {
  constructor(callback, document) {
    this.callback = callback;
    this.document = document;
    this.target = null;
    document.observers.push(this);
  }

  observe(target) {
    this.target = target;
  }

  disconnect() {
    this.target = null;
  }

  trigger() {
    this.callback([{ type: "childList", addedNodes: [{}], removedNodes: [] }]);
  }
}

class FixtureStorage {
  constructor(entries = {}) {
    this.entries = new Map(Object.entries(entries));
  }

  getItem(key) {
    return this.entries.get(key) ?? null;
  }

  setItem(key, value) {
    this.entries.set(key, String(value));
  }
}

class CountryFixtureParser {
  parseFromString(html) {
    const wrapper = new FixtureElement("dl");
    const locationMatch = html.match(/<dt[^>]*>\s*Location\s*:?\s*<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/i);
    if (!locationMatch) return { querySelectorAll: () => [] };

    const dt = new FixtureElement("dt", { textContent: "Location" });
    const body = locationMatch[1];
    const countryName = body.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    const dd = new FixtureElement("dd", { textContent: countryName });
    const flagMatch = body.match(/<img[^>]+src=["']([^"']*\/assets\/flags\/[^"']+)["'][^>]*>/i);
    if (flagMatch) {
      const flag = new FixtureElement("img", { src: flagMatch[1] });
      dd.querySelectorHandler = (selector) => selector.includes("/assets/flags/") ? flag : null;
    }
    wrapper.append(dt);
    wrapper.append(dd);

    return {
      querySelectorAll: (selector) => selector.includes("dt") ? [dt] : [],
    };
  }
}

function parseHtmlAttributes(source) {
  const attributes = {};
  const pattern = /([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  for (const match of source.matchAll(pattern)) {
    attributes[match[1]] = match[2] ?? match[3] ?? match[4] ?? "";
  }
  return attributes;
}

class FixtureForm extends FixtureElement {
  constructor(attributes, inputs, selects = []) {
    super("form", attributes);
    this.inputs = inputs;
    this.selects = selects;
  }

  querySelectorAll(selector) {
    if (selector === "input[name]") return this.inputs;
    if (selector.includes("input[name]") && selector.includes("select[name]")) {
      return [...this.inputs, ...this.selects];
    }
    if (selector === "select[name]") return this.selects;
    return [];
  }

  querySelector(selector) {
    const name = selector.match(/name=["']([^"']+)["']/)?.[1];
    const value = selector.match(/value=["']([^"']+)["']/)?.[1];
    return [...this.inputs, ...this.selects].find((input) =>
      (!name || input.getAttribute("name") === name) &&
      (value === undefined || input.value === value),
    ) || null;
  }
}

class FixtureSelect extends FixtureElement {
  constructor(attributes, options) {
    super("select", attributes);
    this.options = options;
    this.multiple = Object.hasOwn(attributes, "multiple");
  }

  get value() {
    return this.options.find((option) => option.selected)?.value || this.options[0]?.value || "";
  }

  set value(value) {
    let selected = false;
    for (const option of this.options) {
      const matches = !selected && option.value === String(value);
      if (matches) selected = true;
      if (matches) option.setAttribute("selected", "");
      else option.attributes.delete("selected");
    }
  }

  get selectedOptions() {
    return this.options.filter((option) => option.selected);
  }
}

class FixtureOption extends FixtureElement {
  get selected() {
    return this.attributes.has("selected");
  }
}

class GamePageFixtureParser {
  parseFromString(html) {
    const forms = [];
    for (const match of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
      const inputs = Array.from(match[2].matchAll(/<input\b([^>]*)>/gi), (input) =>
        new FixtureElement("input", parseHtmlAttributes(input[1])),
      );
      const selects = Array.from(match[2].matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/gi), (select) => {
        const options = Array.from(select[2].matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi), (option) => {
          const element = new FixtureOption("option", parseHtmlAttributes(option[1]));
          element.textContent = option[2].replace(/<[^>]*>/g, "").trim();
          return element;
        });
        return new FixtureSelect(parseHtmlAttributes(select[1]), options);
      });
      forms.push(new FixtureForm(parseHtmlAttributes(match[1]), inputs, selects));
    }
    return {
      querySelectorAll(selector) {
        if (selector === "form") return forms;
        if (selector === "form.addrem") return forms.filter((form) => form.classList.contains("addrem"));
        if (selector.includes("/wishlist/edit/")) {
          return forms.filter((form) => (form.getAttribute("action") || "").includes("/wishlist/edit/"));
        }
        if (selector.includes("/tradables/edit/")) {
          return forms.filter((form) => (form.getAttribute("action") || "").includes("/tradables/edit/"));
        }
        return [];
      },
      querySelector() {
        return null;
      },
    };
  }
}

class QuickWishlistFixtureDocument {
  constructor({ loggedIn = true, profilePath = "/@My_User/" } = {}) {
    this.head = new FixtureElement("head");
    this.body = new FixtureElement("body");
    this.main = new FixtureElement("main", { id: "main" });
    this.body.append(this.main);
    this.observers = [];
    this.gameLinks = [];
    this.currentProfile = loggedIn
      ? new FixtureElement("a", { href: profilePath })
      : null;
    this.querySelectorHandler = (selector) => {
      if (selector === '#top_section a[href^="/@"]') return this.currentProfile;
      if (selector === "#lt-quick-actions-style") {
        return this.head.children.find((element) => element.id === "lt-quick-actions-style") || null;
      }
      return null;
    };
    this.querySelectorAllHandler = (selector) =>
      selector.startsWith("tr.img a[href^=\"/game/") ? this.gameLinks : [];
  }

  addGame(gameId, { wishlisted = false, tradable = false } = {}) {
    const row = new FixtureElement("tr", { class: "img" });
    const cell = new FixtureElement("td");
    cell.querySelectorHandler = (selector) => {
      const markerClass = selector.match(/\.([\w-]+)/)?.[1];
      return cell.children.find((child) => child.classList.contains(markerClass)) || null;
    };
    if (wishlisted) cell.append(new FixtureElement("span", { class: "twl" }));
    if (tradable) cell.append(new FixtureElement("span", { class: "ttd" }));
    const link = new FixtureElement("a", {
      href: `/game/${gameId}/`,
      textContent: `Game ${gameId}`,
    });
    link.closestHandler = (selector) => selector === "tr" ? row : null;
    cell.append(link);
    row.append(cell);
    this.main.append(row);
    this.gameLinks.push(link);
    return { row, cell, link };
  }

  createElement(tagName) {
    return new FixtureElement(tagName);
  }

  createTextNode(text) {
    return new FixtureElement("#text", { textContent: text });
  }

  getElementById(id) {
    if (id === "main") return this.main;
    if (id !== "lt-quick-actions-style") return null;
    return this.head.children.find((element) => element.id === id) || null;
  }

  querySelector(selector) {
    return this.querySelectorHandler(selector);
  }

  querySelectorAll(selector) {
    return this.querySelectorAllHandler(selector);
  }
}

function createQuickWishlistController(document, { location, fetch } = {}) {
  const MutationObserver = class extends FixtureMutationObserver {
    constructor(callback) {
      super(callback, document);
    }
  };
  const window = {
    requestAnimationFrame(callback) {
      callback();
    },
  };
  return assertAddonApi(loadAddonApi()).setupQuickWishlist({
    document,
    location,
    fetch,
    DOMParser: GamePageFixtureParser,
    MutationObserver,
    window,
  });
}

function quickButtons(link) {
  return link.parentElement.children.filter((element) =>
    element.className.startsWith("lt-quick-"),
  );
}

function makeResponse(body, { ok = true, status = 200 } = {}) {
  return { ok, status, text: async () => body };
}

function addFormHtml(gameId, listName) {
  return `<form class="addrem" action="/edit/" method="post"><input type="hidden" name="act" value="add"><input type="hidden" name="list" value="${listName}"><input type="hidden" name="game" value="${gameId}"><input type="hidden" name="csrf" value="keep-this-token"></form>`;
}

function existingItemHtml(listName, itemId) {
  return `<form action="/${listName}/edit/${itemId}/" method="post"><input type="hidden" name="store" value="steam"><select name="quantity"><option value="1" selected>1</option><option value="5">5</option><option value="10">10</option><option value="99">∞</option></select><input type="text" name="cval" value="2"></form>`;
}

function createCountryController(document, { fetch, storage, now = Date.now } = {}) {
  const MutationObserver = class extends FixtureMutationObserver {
    constructor(callback) {
      super(callback, document);
    }
  };
  const window = {
    setTimeout(callback) {
      callback();
      return 1;
    },
    clearTimeout() {},
    requestAnimationFrame: (callback) => setTimeout(callback, 0),
  };
  const api = assertAddonApi(loadAddonApi()).setupTradingDataCountryBadges({
    document,
    location: new URL("https://lestrades.com/game/123/"),
    MutationObserver,
    DOMParser: CountryFixtureParser,
    fetch,
    storage,
    now,
    window,
  });
  return api;
}

function loadAddonApi(options = {}) {
  const module = { exports: {} };
  let error;

  try {
    runInNewContext(scriptSource, {
      ...options,
      module,
      exports: module.exports,
      URL,
      URLSearchParams,
      AbortController,
      console: { error() {} },
    });
  } catch (caught) {
    error = caught;
  }

  return { api: module.exports, error };
}

function assertAddonApi(loaded) {
  assert.equal(loaded.error, undefined, loaded.error?.message);
  return loaded.api;
}

test("adds spacing above another user's offers navigation", () => {
  const offersRule = scriptSource.match(
    /html\.\$\{ROOT_CLASS\} body\.lt-offers-page #more-lists \{([\s\S]*?)\n    \}/,
  )?.[1];

  assert.match(
    offersRule || "",
    /margin-top:\s*22px\s*!important;/,
    "the other-user offers navigation must sit below the fixed header",
  );
});

test("keeps the Zen Theme install identity and synchronized release version", () => {
  assert.match(scriptSource, /^\/\/ @name\s+Lestrade's - Zen Theme$/m);
  assert.match(scriptSource, /^\/\/ @namespace\s+https:\/\/lestrades\.com\/$/m);
  assert.match(scriptSource, /^\/\/ @updateURL\s+https:\/\/raw\.githubusercontent\.com\/ZennyFZ\/My-Userscripts\/main\/Lestrade%27s%20-%20Zen%20Theme\/code\.user\.js$/m);
  assert.match(scriptSource, /^\/\/ @downloadURL\s+https:\/\/raw\.githubusercontent\.com\/ZennyFZ\/My-Userscripts\/main\/Lestrade%27s%20-%20Zen%20Theme\/code\.user\.js$/m);
  assert.match(scriptSource, /^\/\/ @version\s+1\.50\.2$/m);
  assert.match(scriptSource, /existing\?\.dataset\.ltVersion === "1\.50\.2"/);
  assert.match(scriptSource, /style\.dataset\.ltVersion = "1\.50\.2"/);
});

test("reveals offer keys sequentially with a delay between requests", async () => {
  const api = assertAddonApi(loadAddonApi());
  const events = [];
  const revealControls = [1, 2, 3].map((number) => ({
    click() {
      events.push(`click:${number}`);
    },
  }));

  await api.revealOfferKeysSequentially(revealControls, (delayMs) => {
    events.push(`wait:${delayMs}`);
    return Promise.resolve();
  });

  assert.deepEqual(events, [
    "click:1",
    "wait:500",
    "click:2",
    "wait:500",
    "click:3",
  ]);
});

test("copies keyed comments from other traders and excludes my comments", () => {
  const api = assertAddonApi(loadAddonApi());
  const row = (authorHref, textContent) => ({
    textContent,
    getElementsByTagName(tagName) {
      return tagName === "a" ? [{ href: authorHref }] : [];
    },
  });
  const comments = [
    row("https://lestrades.com/@My_User/", "AAAAA-BBBBB-CCCCC"),
    row("https://lestrades.com/@Trader/", "DDDDD-EEEEE-FFFFF"),
    row("https://lestrades.com/@Trader/", "No key here"),
    row("https://example.com/@Other/", "GGGGG-HHHHH-IIIII"),
  ];

  const copied = Array.from(api.filterKeyCommentsFromOtherTrader(
    comments,
    "https://lestrades.com/@my_user",
    "https://lestrades.com",
  ));

  assert.deepEqual(copied, [comments[1]]);
  assert.deepEqual(Array.from(api.filterKeyCommentsFromOtherTrader(
    comments,
    null,
    "https://lestrades.com",
  )), []);
});

test("copies all four visible key formats from the offer screenshot", () => {
  const api = assertAddonApi(loadAddonApi());
  const row = (authorHref, textContent) => ({
    textContent,
    getElementsByTagName(tagName) {
      return tagName === "a" ? [{ href: authorHref }] : [];
    },
  });
  const comments = [
    row(
      "https://lestrades.com/@HACKED/",
      "Shared Screen Time: Family Game Night WBBWXX-B5HPW-7EBRQ Redeem",
    ),
    row(
      "https://lestrades.com/@HACKED/",
      "TRANSFORMERS: BATTLEGROUNDS RCNET\u2011YXMK9\u2011AAYYC Redeem",
    ),
    row(
      "https://lestrades.com/@HACKED/",
      "Steelrising EILH7-5JP2N-E7L0B Redeem",
    ),
    row(
      "https://lestrades.com/@HACKED/",
      "One Finger Death Punch 5YJ2W-5B38R-N72NA Redeem",
    ),
  ];

  assert.deepEqual(
    Array.from(api.filterKeyCommentsFromOtherTrader(
      comments,
      "https://lestrades.com/@Zenny/",
      "https://lestrades.com",
    )),
    comments,
  );
});

test("selects the other trader instead of the current offer participant", () => {
  const api = assertAddonApi(loadAddonApi());
  const participants = [
    { href: "https://lestrades.com/@Zenny_FZ/" },
    { href: "https://lestrades.com/@76561198828613892/" },
  ];

  const otherTrader = api.getOtherTraderProfileLink(
    participants,
    "https://lestrades.com/@Zenny_FZ/",
    "https://lestrades.com",
  );

  assert.equal(otherTrader?.href, participants[1].href);
});

test("adds only the plain other trader URL to copied comments", () => {
  const api = assertAddonApi(loadAddonApi());

  assert.equal(
    api.formatOfferCommentClipboardText(
      ["Steelrising\nEILH7-5JP2N-E7L0B", "One Finger Death Punch\n5YJ2W-5B38R-N72NA"],
      "https://lestrades.com/@nwinch/",
    ),
    "Steelrising\nEILH7-5JP2N-E7L0B\n\nOne Finger Death Punch\n5YJ2W-5B38R-N72NA\n\nhttps://lestrades.com/@nwinch/",
  );
});

test("does not start automatic PM conversation polling", () => {
  assert.doesNotMatch(scriptSource, /function startPmLivePolling/);
  assert.doesNotMatch(scriptSource, /startPmLivePolling\(threadPane, replyHref\)/);
});

test("lets the native PM send submit reload the page", () => {
  assert.match(
    scriptSource,
    /function bindInlinePmSubmit\([\s\S]*?if \(submitter\?\.name === "post_button"\) return;/,
    "the send action must use the browser's native form submission",
  );
});

test("recreates a missing SteamTrades profile link from the Steam profile", () => {
  assert.match(
    scriptSource,
    /function ensureSteamTradesProfileLink\(definition\) \{/,
    "the fallback must derive the SteamTrades profile from the native Steam profile link",
  );
  assert.ok(
    scriptSource.includes("steamcommunity\\.com"),
    "the fallback must inspect the native Steam profile link",
  );
  assert.ok(
    scriptSource.includes("steamtrades\\.com\\/user\\/"),
    "the fallback must build the SteamTrades profile URL",
  );
  assert.match(
    scriptSource,
    /function parseSteamTradesReputation\(html\) \{/,
    "the fallback must parse the live SteamTrades profile response",
  );
  assert.match(scriptSource, /@grant\s+GM_xmlhttpRequest/, "the userscript must be allowed to read SteamTrades cross-origin");
  assert.match(scriptSource, /GM_xmlhttpRequest\(/, "the reputation request must use the userscript cross-origin API");
  assert.match(scriptSource, /findRatingLink\("positive"\)/, "the parser must read the positive count from SteamTrades");
  assert.match(scriptSource, /findRatingLink\("negative"\)/, "the parser must read the negative count from SteamTrades");
  assert.doesNotMatch(
    scriptSource,
    /STEAMTRADES_REPUTATION_FALLBACKS|76561198425513259.*positive: "300"/s,
    "the reputation must not be hard-coded to one profile",
  );
  assert.match(
    scriptSource,
    /ensureSteamTradesProfileLink\(profileLinksDefinition\)/,
    "the grouped Profile Links definition must receive the SteamTrades fallback",
  );
  assert.match(scriptSource, /Reputation:/, "the fallback must preserve the reputation label");
});

test("groups profile definition fields by label when a profile omits fields", () => {
  const api = assertAddonApi(loadAddonApi());
  const definition = (label, value, hrefs = []) => {
    const list = new FixtureElement("dl");
    const term = new FixtureElement("dt", { textContent: label });
    const detail = new FixtureElement("dd", { textContent: value });
    detail.querySelectorAllHandler = (selector) =>
      selector === "a[href]"
        ? hrefs.map((href) => new FixtureElement("a", { href }))
        : [];
    list.append(term, detail);
    list.querySelectorAllHandler = (selector) =>
      selector === ":scope > dt" ? [term] : [];
    return list;
  };
  const definitions = [
    definition("Status:", "Active"),
    definition("Steam level:", "28"),
    definition("Location:", "Mexico"),
    definition("Likes:", "6 received, 9 given"),
    definition("Local Time:", "Today"),
    definition("SteamTrades", "", ["https://www.steamtrades.com/user/123"]),
    definition("Steam Profile", "", ["https://steamcommunity.com/profiles/123"]),
    definition("First Login:", "May 15th"),
  ];

  const groups = api.groupProfileDefinitionFields(definitions);
  const labels = (fields) => Array.from(fields, (field) => field.label);

  assert.deepEqual(labels(groups.primary), ["Status:"]);
  assert.deepEqual(labels(groups.profileLinks), ["SteamTrades", "Steam Profile"]);
  assert.deepEqual(labels(groups.accountDetails), [
    "Steam level:",
    "Location:",
    "Likes:",
  ]);
  assert.deepEqual(labels(groups.timeAndActivity), ["Local Time:", "First Login:"]);
});

test("collects loose SteamRep and Barter.vg profile links", () => {
  const api = assertAddonApi(loadAddonApi());
  const details = new FixtureElement("div");
  const offerDetails = new FixtureElement("dl");
  const hardSkipsTerm = new FixtureElement("dt", {
    textContent: "Hard skips:",
  });
  const hardSkipsValue = new FixtureElement("dd", {
    textContent: "Blocked user list followed by SteamRep status: Clear",
  });
  const steamRep = new FixtureElement("div", {
    textContent: "SteamRep status: Clear",
  });
  hardSkipsValue.append(steamRep);
  offerDetails.append(hardSkipsTerm, hardSkipsValue);
  const barter = new FixtureElement("div");
  const barterLink = new FixtureElement("a", {
    href: "https://bartervg.com/u/aeec/",
  });
  barter.querySelectorAllHandler = (selector) =>
    selector === "a[href]" ? [barterLink] : [];
  const hardSkips = new FixtureElement("div", {
    textContent: "Hard skips",
  });
  details.append(offerDetails, barter, hardSkips);
  details.querySelectorAllHandler = (selector) =>
    selector === "*" ? [hardSkipsTerm, hardSkipsValue, steamRep] : [];

  assert.deepEqual(
    Array.from(api.getLooseProfileLinkNodes(details)),
    [barter, steamRep],
  );
});

test("keeps the Lest amount field visible in the Zen profile", () => {
  assert.match(
    scriptSource,
    /definitions\.forEach\(\(definition\)\s*=>\s*\{[\s\S]*?markProfileFieldsHidden\(definition,[\s\S]*?\^Username:/,
    "the Zen profile must hide the Username summary field regardless of its position",
  );
});

test("Recent Posts Print adds one safe print link per valid same-origin topic", () => {
  const document = new PrintFixtureDocument([
    "/discussion/123/",
    "/trading/456/some-topic/",
    "https://other.example/discussion/789/",
    "/game/99/a-game/",
    "/@someone/",
    "/offer/23/",
  ]);
  const api = assertAddonApi(loadAddonApi({ document }));

  assert.equal(api.enhanceRecentPosts(document, new URL("https://lestrades.com/")), 2);
  assert.equal(document.getPrintLinks().length, 2);
  assert.equal(document.getPrintLinks()[0].href, "https://lestrades.com/?action=printpage;topic=123.0");
  assert.equal(document.getPrintLinks()[0].textContent, "Print");
  assert.equal(document.getPrintLinks()[0].target, "_blank");
  assert.equal(document.getPrintLinks()[0].rel, "noopener noreferrer");
  assert.equal(api.enhanceRecentPosts(document, new URL("https://lestrades.com/")), 0);
  assert.equal(document.getPrintLinks().length, 2);
});

test("does not add Recent Posts Print links on either printpage query format", () => {
  for (const search of ["?action=printpage;topic=123.0", "?action=printpage&topic=123.0"]) {
    const document = new PrintFixtureDocument(["/discussion/123/"]);
    const location = new URL(`https://lestrades.com/${search}`);
    const api = assertAddonApi(loadAddonApi({ document, location }));

    api.setupLestradesAddons();
    assert.equal(document.getPrintLinks().length, 0);
  }
});

test("boot initializes Lestrades add-ons before the Classic early return", () => {
  const bootSource = scriptSource.match(/function boot\(forceStyle = false\) \{[\s\S]*?\n  \}/)?.[0] || "";
  const setupIndex = bootSource.indexOf("setupLestradesAddons();");
  const classicReturnIndex = bootSource.indexOf("if (theme !== ZEN)");

  assert.ok(setupIndex >= 0 && setupIndex < classicReturnIndex);
});

function profileBadges(document, link) {
  return link.parentElement.children.filter((element) =>
    element.classList.contains("tm-lt-country-badge"),
  );
}

function countryHtml(name, code = "us") {
  return `<dl><dt>Location:</dt><dd><img src="/assets/flags/${code}.svg">${name}</dd></dl>`;
}

function countryResponse(html) {
  return { ok: true, text: async () => html };
}

test("country badges stay off by default, reuse fresh cache, and skip missing locations", async () => {
  const now = 1_800_000_000_000;
  const freshUrl = "https://lestrades.com/@fresh/";
  const expiredUrl = "https://lestrades.com/@expired/";
  const missingUrl = "https://lestrades.com/@missing/";
  const storage = new FixtureStorage({
    lt_country_cache_v1: JSON.stringify({
      [freshUrl]: { countryName: "Japan", flagUrl: "https://lestrades.com/assets/flags/jp.svg", expiresAt: now + 1000 },
      [expiredUrl]: { countryName: "Old country", flagUrl: "https://lestrades.com/assets/flags/old.svg", expiresAt: now - 1 },
    }),
  });
  const document = new CountryFixtureDocument([freshUrl, expiredUrl, missingUrl]);
  const requests = [];
  const controller = createCountryController(document, {
    storage,
    now: () => now,
    fetch: async (url) => {
      requests.push(String(url));
      return countryResponse(String(url) === expiredUrl
        ? countryHtml("Canada", "ca")
        : "<dl><dt>Website:</dt><dd>example.org</dd></dl>");
    },
  });

  assert.equal(controller.button.textContent, "Show countries");
  assert.equal(requests.length, 0);
  await controller.button.click();

  assert.equal(requests.length, 2);
  assert.deepEqual(requests.sort(), [expiredUrl, missingUrl].sort());
  assert.equal(profileBadges(document, document.profileLinks[0]).length, 1);
  assert.equal(profileBadges(document, document.profileLinks[1]).length, 1);
  assert.equal(profileBadges(document, document.profileLinks[2]).length, 0);
  assert.equal(controller.button.textContent, "Hide countries");
});

test("country badges share profile requests but decorate every link, including Show more rows", async () => {
  const document = new CountryFixtureDocument(["/@same/", "/@same/"]);
  const requests = [];
  const controller = createCountryController(document, {
    storage: new FixtureStorage(),
    fetch: async (url) => {
      requests.push(String(url));
      return countryResponse(countryHtml("United States"));
    },
  });

  await controller.button.click();
  assert.equal(requests.length, 1);
  assert.equal(profileBadges(document, document.profileLinks[0]).length, 1);
  assert.equal(profileBadges(document, document.profileLinks[1]).length, 1);

  const addedLink = document.addProfile("/@shown-after-more/");
  const gameObserver = document.observers.find((observer) => observer.target === document.gameRoot);
  assert.ok(gameObserver);
  gameObserver.trigger();
  await controller.lastScan;

  assert.equal(requests.length, 2);
  assert.equal(profileBadges(document, addedLink).length, 1);
});

test("country badges discard an old response when toggled off and back on", async () => {
  const document = new CountryFixtureDocument(["/@racing/"]);
  const pending = [];
  const controller = createCountryController(document, {
    storage: new FixtureStorage(),
    fetch: (url, options) => new Promise((resolve) => pending.push({ url: String(url), options, resolve })),
  });

  const firstRun = controller.button.click();
  await Promise.resolve();
  assert.equal(pending.length, 1);
  const oldRequest = pending[0];
  await controller.button.click();
  assert.equal(oldRequest.options.signal.aborted, true);
  assert.equal(profileBadges(document, document.profileLinks[0]).length, 0);

  const secondRun = controller.button.click();
  oldRequest.resolve(countryResponse(countryHtml("Stale country", "stale")));
  await firstRun;
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(profileBadges(document, document.profileLinks[0]).length, 0);
  assert.equal(pending.length, 2);

  pending[1].resolve(countryResponse(countryHtml("Current country", "current")));
  await secondRun;
  assert.equal(profileBadges(document, document.profileLinks[0]).length, 1);
  assert.equal(profileBadges(document, document.profileLinks[0])[0].title, "Current country");
});

test("country profile requests never exceed six concurrent fetches", async () => {
  const document = new CountryFixtureDocument(Array.from({ length: 8 }, (_, index) => `/@user${index}/`));
  const pending = [];
  let active = 0;
  let maxActive = 0;
  const controller = createCountryController(document, {
    storage: new FixtureStorage(),
    fetch: (url) => new Promise((resolve) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      pending.push({
        url: String(url),
        resolve(html) {
          active -= 1;
          resolve(countryResponse(html));
        },
      });
    }),
  });

  const scan = controller.button.click();
  await Promise.resolve();
  assert.equal(pending.length, 6);
  assert.equal(maxActive, 6);
  for (const request of pending.slice(0, 6)) request.resolve(countryHtml("Country"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(pending.length, 8);
  for (const request of pending.slice(6)) request.resolve(countryHtml("Country"));
  await scan;
  assert.equal(maxActive, 6);
});

test("Quick Wishlist adds only missing actions on another user's wishlist", () => {
  const document = new QuickWishlistFixtureDocument();
  const missingBoth = document.addGame(101);
  const hasWishlist = document.addGame(102, { wishlisted: true });
  const hasTradable = document.addGame(103, { tradable: true });
  const ownPage = createQuickWishlistController(document, {
    location: new URL("https://lestrades.com/@Other_User/wishlist"),
    fetch: async () => { throw new Error("No click should make a request."); },
  });

  assert.ok(ownPage);
  assert.deepEqual(quickButtons(missingBoth.link).map((button) => button.textContent), ["+ Wishlist", "+ Tradable"]);
  assert.deepEqual(quickButtons(hasWishlist.link).map((button) => button.textContent), ["+ Tradable"]);
  assert.deepEqual(quickButtons(hasTradable.link).map((button) => button.textContent), ["+ Wishlist"]);

  const addedByShowMore = document.addGame(106);
  const bodyObserver = document.observers.find((observer) => observer.target === document.body);
  assert.ok(bodyObserver);
  bodyObserver.trigger();
  assert.deepEqual(quickButtons(addedByShowMore.link).map((button) => button.textContent), ["+ Wishlist", "+ Tradable"]);

  const selfDocument = new QuickWishlistFixtureDocument({ profilePath: "/@Other_User/" });
  selfDocument.addGame(104);
  assert.equal(createQuickWishlistController(selfDocument, {
    location: new URL("https://lestrades.com/@Other_User/wishlist/"),
    fetch: async () => { throw new Error("Self wishlist should not be enhanced."); },
  }), null);
  assert.equal(quickButtons(selfDocument.gameLinks[0]).length, 0);

  const anonymousDocument = new QuickWishlistFixtureDocument({ loggedIn: false });
  anonymousDocument.addGame(105);
  assert.equal(createQuickWishlistController(anonymousDocument, {
    location: new URL("https://lestrades.com/@Other_User/wishlist"),
    fetch: async () => { throw new Error("Anonymous page should not be enhanced."); },
  }), null);
});

test("Quick Add quantity defaults to Unlimited and bounds typed amounts to 1 through 10", async () => {
  const document = new QuickWishlistFixtureDocument();
  document.addGame(107);
  const controller = createQuickWishlistController(document, {
    location: new URL("https://lestrades.com/@Other_User/wishlist"),
    fetch: async () => { throw new Error("No click should make a request."); },
  });

  assert.equal(controller.unlimitedCheckbox.checked, true);
  assert.equal(controller.quantityInput.value, "1");
  assert.equal(controller.quantityInput.getAttribute("min"), "1");
  assert.equal(controller.quantityInput.getAttribute("max"), "10");
  assert.equal(controller.quantityInput.getAttribute("step"), "1");
  assert.equal(controller.quantityInput.disabled, true);
  const quickStyles = document.head.children.find((element) => element.id === "lt-quick-actions-style");
  assert.match(quickStyles.textContent, /position:\s*sticky/);
  assert.match(quickStyles.textContent, /top:\s*72px/);
  assert.match(
    quickStyles.textContent,
    /@media \(max-width: 760px\)\s*\{\s*\.lt-quick-quantity-control\s*\{[^}]*position:\s*static;[^}]*z-index:\s*auto;/,
    "the quantity control must not overlay wishlist filters on mobile",
  );
  assert.match(quickStyles.textContent, /color:\s*var\(--lt-rose-text,\s*#1f2937\)/);

  controller.unlimitedCheckbox.checked = false;
  await controller.unlimitedCheckbox.change();
  assert.equal(controller.quantityInput.disabled, false);
});

test("Quick Add rejects an invalid typed quantity before sending a request", async () => {
  const document = new QuickWishlistFixtureDocument();
  const { link } = document.addGame(108);
  const calls = [];
  const controller = createQuickWishlistController(document, {
    location: new URL("https://lestrades.com/@Other_User/wishlist"),
    fetch: async (...args) => {
      calls.push(args);
      throw new Error("Invalid quantity must not send a request.");
    },
  });
  controller.unlimitedCheckbox.checked = false;
  controller.quantityInput.value = "11";
  await controller.unlimitedCheckbox.change();

  const button = quickButtons(link).find((item) => item.textContent === "+ Wishlist");
  await button.click();

  assert.equal(calls.length, 0);
  assert.equal(button.textContent, "Retry");
  assert.match(button.title, /quantity from 1 to 10/i);
});

test("Quick Wishlist locks rapid clicks, keeps quantity 99, and retries without another add", async () => {
  const document = new QuickWishlistFixtureDocument();
  const { link } = document.addGame(201);
  const calls = [];
  let gameReads = 0;
  let quantityAttempts = 0;
  const controller = createQuickWishlistController(document, {
    location: new URL("https://lestrades.com/@Other_User/wishlist"),
    fetch: async (url, options = {}) => {
      calls.push({ url: String(url), options });
      if (String(url) === "/game/201/") {
        gameReads += 1;
        return makeResponse(gameReads === 1
          ? addFormHtml(201, "wishlist")
          : existingItemHtml("wishlist", 777));
      }
      if (String(url) === "/edit/") {
        return makeResponse(existingItemHtml("wishlist", 777));
      }
      if (String(url) === "/wishlist/edit/777/quantity/99") {
        quantityAttempts += 1;
        return makeResponse("", { ok: quantityAttempts > 1, status: quantityAttempts > 1 ? 200 : 500 });
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  });

  assert.ok(controller);
  const wishlistButton = quickButtons(link).find((button) => button.textContent === "+ Wishlist");
  const firstClick = wishlistButton.click();
  const repeatedClick = wishlistButton.click();
  await Promise.all([firstClick, repeatedClick]);

  assert.equal(calls.filter(({ url, options }) => url === "/edit/" && options.method === "POST").length, 1);
  const addBody = calls.find(({ url }) => url === "/edit/").options.body;
  assert.equal(addBody.get("csrf"), "keep-this-token");
  assert.equal(calls.some(({ url }) => url === "/wishlist/edit/777/quantity/99"), true);
  assert.equal(wishlistButton.textContent, "Retry");
  assert.equal(wishlistButton.disabled, false);

  await wishlistButton.click();
  assert.equal(calls.filter(({ url, options }) => url === "/edit/" && options.method === "POST").length, 1);
  assert.equal(quantityAttempts, 2);
  assert.equal(wishlistButton.textContent, "Added ∞");
  assert.equal(link.parentElement.children.some((node) => node.classList.contains("twl")), true);
});

test("Quick Wishlist uses the selected quantity", async () => {
  const document = new QuickWishlistFixtureDocument();
  const { link } = document.addGame(202);
  const calls = [];
  const controller = createQuickWishlistController(document, {
    location: new URL("https://lestrades.com/@Other_User/wishlist"),
    fetch: async (url, options = {}) => {
      calls.push({ url: String(url), options });
      if (String(url) === "/game/202/") return makeResponse(addFormHtml(202, "wishlist"));
      if (String(url) === "/edit/") return makeResponse(existingItemHtml("wishlist", 782));
      if (String(url) === "/wishlist/edit/782/quantity/7") return makeResponse("");
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  controller.unlimitedCheckbox.checked = false;
  controller.quantityInput.value = "7";
  await controller.unlimitedCheckbox.change();

  await quickButtons(link).find((button) => button.textContent === "+ Wishlist").click();

  assert.equal(calls.some(({ url }) => url === "/wishlist/edit/782/quantity/7"), true);
  assert.equal(calls.some(({ url }) => url === "/wishlist/edit/782/quantity/99"), false);
  assert.equal(quickButtons(link).find((button) => button.className.includes("wishlist")).textContent, "Added ×7");
});

test("Quick Wishlist refuses an HTTP 200 login page without posting", async () => {
  const document = new QuickWishlistFixtureDocument();
  const { link } = document.addGame(301);
  const calls = [];
  createQuickWishlistController(document, {
    location: new URL("https://lestrades.com/@Other_User/wishlist"),
    fetch: async (url, options = {}) => {
      calls.push({ url: String(url), options });
      return makeResponse("<html><form action='/login/'></form></html>");
    },
  });

  const button = quickButtons(link).find((item) => item.textContent === "+ Wishlist");
  await button.click();
  assert.equal(calls.filter(({ options }) => options.method === "POST").length, 0);
  assert.equal(button.textContent, "Retry");
  assert.equal(button.disabled, false);
});

test("Quick Wishlist retries an interrupted POST by reading existing state first", async () => {
  const document = new QuickWishlistFixtureDocument();
  const { link } = document.addGame(302);
  const calls = [];
  let serverHasWishlist = false;
  createQuickWishlistController(document, {
    location: new URL("https://lestrades.com/@Other_User/wishlist"),
    fetch: async (url, options = {}) => {
      calls.push({ url: String(url), options });
      if (String(url) === "/game/302/") {
        return makeResponse(serverHasWishlist
          ? existingItemHtml("wishlist", 779)
          : addFormHtml(302, "wishlist"));
      }
      if (String(url) === "/edit/") {
        serverHasWishlist = true;
        throw new Error("Connection closed after the server stored the add.");
      }
      if (String(url) === "/wishlist/edit/779/quantity/99") return makeResponse("");
      throw new Error(`Unexpected URL ${url}`);
    },
  });

  const button = quickButtons(link).find((item) => item.textContent === "+ Wishlist");
  await button.click();
  assert.equal(button.textContent, "Retry");
  await button.click();

  assert.equal(calls.filter(({ url, options }) => url === "/edit/" && options.method === "POST").length, 1);
  assert.equal(calls.filter(({ url }) => url === "/wishlist/edit/779/quantity/99").length, 1);
  assert.equal(button.textContent, "Added ∞");
});

test("Quick Tradable sets the selected quantity and retries without adding twice", async () => {
  const document = new QuickWishlistFixtureDocument();
  const { link } = document.addGame(401);
  const calls = [];
  let serverHasTradable = false;
  let serverQuantity = "1";
  let quantityWrites = 0;
  const controller = createQuickWishlistController(document, {
    location: new URL("https://lestrades.com/@Other_User/wishlist"),
    fetch: async (url, options = {}) => {
      calls.push({ url: String(url), options });
      if (String(url) === "/game/401/") {
        return makeResponse(serverHasTradable
          ? existingItemHtml("tradables", 888).replace('<option value="1" selected>1</option>', `<option value="1"${serverQuantity === "1" ? " selected" : ""}>1</option><option value="4"${serverQuantity === "4" ? " selected" : ""}>4</option>`)
          : addFormHtml(401, "tradables"));
      }
      if (String(url) === "/edit/") {
        serverHasTradable = true;
        throw new Error("Connection closed after the server stored the add.");
      }
      if (String(url) === "/tradables/edit/888/quantity/4") {
        quantityWrites += 1;
        if (quantityWrites === 1) throw new Error("The quantity update response was interrupted.");
        serverQuantity = String(url).split("/").at(-1);
        return makeResponse("<tr></tr>");
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  controller.unlimitedCheckbox.checked = false;
  controller.quantityInput.value = "4";
  await controller.unlimitedCheckbox.change();

  const button = quickButtons(link).find((item) => item.textContent === "+ Tradable");
  const firstClick = button.click();
  const overlappingClick = button.click();
  await Promise.all([firstClick, overlappingClick]);
  assert.equal(button.textContent, "Retry");
  await button.click();

  assert.equal(calls.filter(({ url }) => url === "/game/401/").length, 5);
  assert.equal(calls.filter(({ url, options }) => url === "/edit/" && options.method === "POST").length, 1);
  const quantityRequests = calls.filter(({ url }) => url === "/tradables/edit/888/quantity/4");
  assert.equal(quantityRequests.length, 2);
  assert.equal(quantityRequests[0].options.method, undefined);
  assert.equal(quantityRequests[1].options.method, undefined);
  assert.equal(quantityRequests[1].options.headers["X-Requested-With"], "XMLHttpRequest");
  assert.equal(button.textContent, "Added ⇄ ×4");
  assert.equal(link.parentElement.children.some((node) => node.classList.contains("ttd")), true);
});
