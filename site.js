const headerSearchToggle = document.querySelector("#header-search-toggle");
const headerSearch = document.querySelector("#header-search");

if (headerSearchToggle && headerSearch) {
  function closeHeaderSearch() {
    headerSearch.hidden = true;
    headerSearchToggle.setAttribute("aria-expanded", "false");
  }

  headerSearchToggle.addEventListener("click", () => {
    const isExpanded = headerSearchToggle.getAttribute("aria-expanded") === "true";
    headerSearch.hidden = isExpanded;
    headerSearchToggle.setAttribute("aria-expanded", String(!isExpanded));
    if (!isExpanded) headerSearch.querySelector("input").focus();
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !headerSearch.hidden) {
      closeHeaderSearch();
      headerSearchToggle.focus();
    }
  });
}

const CART_STORAGE_KEY = "wendell-wax-cart";

const NAV_LINK_DETAILS = {
  "inventory.html": ["Inventory", "Find your next favorite."],
  "merch.html": ["Merch", "Wear the wax."],
  "ziggy-recommends.html": ["Ziggy’s Picks", "Handpicked by Ziggy."],
  "ziggy-loves.html": ["Ziggy Loves", "Discover his favorites."],
  "parody-covers.html": ["Parody Covers", "A twist on classics."],
  "after-party.html": ["After Party", "Keep the music going."],
  "the-owners.html": ["The Owners", "Meet the faces behind the wax."],
  "index.html#visit": ["Visit", "Come dig with us."],
  "cart.html": ["Cart", "Make it yours."]
};

function addNavigationDescriptions() {
  document.querySelectorAll("#main-nav > a").forEach((link, index) => {
    const details = NAV_LINK_DETAILS[link.getAttribute("href")];
    if (!details || link.dataset.descriptionAdded) return;

    const count = link.querySelector("#header-cart-count");
    const main = document.createElement("span");
    main.className = "nav-link-main";
    const title = document.createElement("span");
    title.className = "nav-link-title";
    title.textContent = details[0];
    main.append(title);
    if (count) main.append(count);

    const description = document.createElement("span");
    description.className = "nav-link-description";
    description.id = `nav-link-description-${index}`;
    description.textContent = details[1];

    link.replaceChildren(main, description);
    link.setAttribute("aria-describedby", description.id);
    link.dataset.descriptionAdded = "true";
  });
}

addNavigationDescriptions();

const LOCATION_ADDRESS = "3 N Main Street, Wendell, NC 27591";
const GOOGLE_MAPS_URL = "https://maps.google.com/?daddr=3+N+Main+Street,+Wendell,+NC+27591";
const APPLE_MAPS_URL = "https://maps.apple.com/?daddr=3%20N%20Main%20Street,%20Wendell,%20NC%2027591";

function getPreferredMapsUrl() {
  const device = navigator.userAgent || navigator.platform || "";
  return /iPad|iPhone|iPod|Macintosh/.test(device) ? APPLE_MAPS_URL : GOOGLE_MAPS_URL;
}

function addLocationLinks() {
  document.querySelectorAll('a[href*="maps.google.com"], a[href*="maps.apple.com"]').forEach(link => {
    link.href = getPreferredMapsUrl();
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  });

  document.querySelectorAll('a[href="index.html#visit"]').forEach(link => {
    if (link.textContent.includes("GET DIRECTIONS")) {
      link.href = getPreferredMapsUrl();
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
  });

  const addressPattern = /3\s+N\s+Main\s+Street/i;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);

  textNodes.forEach(textNode => {
    if (!addressPattern.test(textNode.textContent) || textNode.parentElement?.closest("a")) return;
    const match = textNode.textContent.match(addressPattern);
    if (!match) return;

    const start = match.index;
    const end = start + match[0].length;
    const fragment = document.createDocumentFragment();
    if (start > 0) fragment.append(document.createTextNode(textNode.textContent.slice(0, start)));
    const link = document.createElement("a");
    link.className = "location-link";
    link.textContent = textNode.textContent.slice(start, end);
    link.href = getPreferredMapsUrl();
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    fragment.append(link);
    if (end < textNode.textContent.length) fragment.append(document.createTextNode(textNode.textContent.slice(end)));
    textNode.replaceWith(fragment);
  });
}

addLocationLinks();

function escapeCartText(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

const WendellCart = {
  getItems() {
    try {
      const items = JSON.parse(localStorage.getItem(CART_STORAGE_KEY) || "[]");
      return Array.isArray(items) ? items : [];
    } catch {
      return [];
    }
  },

  save(items) {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
    this.updateCount();
    window.dispatchEvent(new CustomEvent("wendell-cart-updated", { detail: { items } }));
  },

  add(item) {
    const quantity = Math.max(1, Number(item.quantity) || 1);
    const maxQuantity = Math.max(1, Number(item.maxQuantity) || 1);
    const items = this.getItems();
    const existing = items.find(entry => entry.id === item.id);
    if (existing) {
      existing.quantity = Math.min(maxQuantity, existing.quantity + quantity);
    } else {
      items.push({
        id: item.id,
        title: item.title || "Untitled record",
        artist: item.artist || "",
        price: Number(item.price) || 0,
        imageUrl: item.imageUrl || "",
        maxQuantity,
        quantity: Math.min(quantity, maxQuantity)
      });
    }
    this.save(items);
    this.open();
  },

  setQuantity(id, quantity) {
    const items = this.getItems();
    const item = items.find(entry => entry.id === id);
    if (!item) return;
    item.quantity = Math.min(Math.max(1, Number(quantity) || 1), item.maxQuantity);
    this.save(items);
  },

  remove(id) {
    this.save(this.getItems().filter(item => item.id !== id));
  },

  clear() {
    this.save([]);
  },

  subtotal() {
    return this.getItems().reduce((total, item) => total + item.price * item.quantity, 0);
  },

  count() {
    return this.getItems().reduce((total, item) => total + item.quantity, 0);
  },

  updateCount() {
    const count = document.querySelector("#header-cart-count");
    if (count) count.textContent = String(this.count());
  },

  open() {
    const drawer = document.querySelector("#cart-drawer");
    if (!drawer) return;
    drawer.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");
    document.body.classList.add("cart-drawer-open");
    this.renderDrawer();
  },

  close() {
    const drawer = document.querySelector("#cart-drawer");
    if (!drawer) return;
    drawer.classList.remove("open");
    drawer.setAttribute("aria-hidden", "true");
    document.body.classList.remove("cart-drawer-open");
  },

  renderDrawer() {
    const list = document.querySelector("#cart-drawer-list");
    const subtotal = document.querySelector("#cart-drawer-subtotal");
    if (!list || !subtotal) return;
    const items = this.getItems();
    list.replaceChildren();
    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "cart-empty";
      empty.textContent = "Your cart is empty.";
      list.append(empty);
    } else {
      items.forEach(item => {
        const row = document.createElement("article");
        row.className = "cart-drawer-item";
        row.innerHTML = `
          ${item.imageUrl ? `<img src="${item.imageUrl.replace(/"/g, "&quot;")}" alt="">` : '<div class="cart-drawer-item-placeholder"></div>'}
          <div class="cart-drawer-item-copy">
            <strong>${escapeCartText(item.title)}</strong>
            <span>${escapeCartText(item.artist)}</span>
            <div class="cart-drawer-quantity">
              <button type="button" data-cart-action="decrease" data-cart-id="${item.id}" aria-label="Decrease ${item.title} quantity">−</button>
              <span>${item.quantity}</span>
              <button type="button" data-cart-action="increase" data-cart-id="${item.id}" aria-label="Increase ${item.title} quantity">+</button>
            </div>
          </div>
          <div class="cart-drawer-item-end">
            <strong>$${(item.price * item.quantity).toFixed(2)}</strong>
            <button type="button" data-cart-action="remove" data-cart-id="${item.id}" aria-label="Remove ${item.title}">Remove</button>
          </div>`;
        list.append(row);
      });
    }
    subtotal.textContent = `$${this.subtotal().toFixed(2)}`;
  }
};

window.WendellCart = WendellCart;

function createCartUi() {
  if (document.querySelector("#cart-drawer")) return;
  const rightNav = document.querySelector(".main-nav-right");
  if (rightNav) {
    const button = document.createElement("button");
    button.id = "header-cart-button";
    button.className = "header-cart-button";
    button.type = "button";
    button.setAttribute("aria-label", "Open shopping cart");
    button.setAttribute("aria-controls", "cart-drawer");
    button.innerHTML = `Cart <span id="header-cart-count" aria-label="items">0</span>`;
    rightNav.append(button);
  }

  const drawer = document.createElement("aside");
  drawer.id = "cart-drawer";
  drawer.className = "cart-drawer";
  drawer.setAttribute("aria-hidden", "true");
  drawer.innerHTML = `
    <div class="cart-drawer-backdrop" data-cart-close></div>
    <div class="cart-drawer-panel" role="dialog" aria-modal="true" aria-labelledby="cart-drawer-title">
      <div class="cart-drawer-heading">
        <h2 id="cart-drawer-title">Your Cart</h2>
        <button type="button" data-cart-close aria-label="Close cart">×</button>
      </div>
      <div id="cart-drawer-list" class="cart-drawer-list"></div>
      <div class="cart-drawer-footer">
        <p><span>Subtotal</span><strong id="cart-drawer-subtotal">$0.00</strong></p>
        <a class="cart-checkout-link" href="cart.html">View cart &amp; checkout</a>
      </div>
    </div>`;
  document.body.append(drawer);

  document.querySelector("#header-cart-button")?.addEventListener("click", () => WendellCart.open());
  drawer.addEventListener("click", event => {
    const close = event.target.closest("[data-cart-close]");
    if (close) WendellCart.close();
    const actionButton = event.target.closest("[data-cart-action]");
    if (!actionButton) return;
    const id = actionButton.dataset.cartId;
    const item = WendellCart.getItems().find(entry => entry.id === id);
    if (!item) return;
    const action = actionButton.dataset.cartAction;
    if (action === "remove") WendellCart.remove(id);
    if (action === "increase") WendellCart.setQuantity(id, item.quantity + 1);
    if (action === "decrease") WendellCart.setQuantity(id, item.quantity - 1);
    WendellCart.renderDrawer();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") WendellCart.close();
  });
  window.addEventListener("wendell-cart-updated", () => WendellCart.renderDrawer());
  WendellCart.updateCount();
  WendellCart.renderDrawer();
}

createCartUi();
