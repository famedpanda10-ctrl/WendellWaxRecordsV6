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

function markCurrentNavigationLink() {
  const currentUrl = new URL(window.location.href);
  const currentPath = currentUrl.pathname.endsWith("/product.html")
    ? new URL("inventory.html", currentUrl).pathname
    : currentUrl.pathname.endsWith("/checkout-success.html")
      ? new URL("cart.html", currentUrl).pathname
      : currentUrl.pathname;

  document.querySelectorAll(".main-nav > a").forEach(link => {
    const linkUrl = new URL(link.href, currentUrl);
    const isCurrentPage = linkUrl.pathname === currentPath &&
      (!linkUrl.hash || linkUrl.hash === currentUrl.hash);
    if (isCurrentPage) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}

markCurrentNavigationLink();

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

const CART_PRODUCT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function reportCartIssue(message, error) {
  console.error(message, error || "");
  window.dispatchEvent(new CustomEvent("wendell-cart-error", {
    detail: { message }
  }));
}

function normalizeCartItem(item) {
  if (!item || typeof item !== "object" ||
      typeof item.id !== "string" || !CART_PRODUCT_ID_PATTERN.test(item.id)) {
    return null;
  }

  const price = Number(item.price);
  const quantity = Number(item.quantity);
  const maxQuantity = Math.min(20, Number(item.maxQuantity));
  if (!Number.isFinite(price) || price < 0.5 || price > 999999.99 ||
      !Number.isInteger(quantity) || quantity < 1 ||
      !Number.isInteger(maxQuantity) || maxQuantity < 1 ||
      quantity > maxQuantity) {
    return null;
  }

  let imageUrl = "";
  if (typeof item.imageUrl === "string" && item.imageUrl.trim() && item.imageUrl.length <= 2048) {
    try {
      const parsedUrl = new URL(item.imageUrl, window.location.href);
      if (parsedUrl.protocol === "https:" ||
          (parsedUrl.protocol === "http:" && parsedUrl.origin === window.location.origin)) {
        imageUrl = parsedUrl.href;
      }
    } catch {
      imageUrl = "";
    }
  }

  return {
    id: item.id,
    title: typeof item.title === "string" ? item.title.slice(0, 200) : "Untitled record",
    artist: typeof item.artist === "string" ? item.artist.slice(0, 200) : "",
    price,
    imageUrl,
    maxQuantity,
    quantity,
    isAvailableOnline: item.isAvailableOnline !== false,
    availabilityMessage: typeof item.availabilityMessage === "string"
      ? item.availabilityMessage.slice(0, 240)
      : ""
  };
}

const WendellCart = {
  getItems() {
    let items;
    try {
      items = JSON.parse(localStorage.getItem(CART_STORAGE_KEY) || "[]");
    } catch (error) {
      reportCartIssue("Saved cart data could not be read.", error);
      try {
        localStorage.removeItem(CART_STORAGE_KEY);
      } catch (storageError) {
        reportCartIssue("Saved cart data could not be cleared.", storageError);
      }
      return [];
    }

    if (!Array.isArray(items)) {
      reportCartIssue("Saved cart data was invalid and has been cleared.");
      items = [];
    }

    const validItems = items.map(normalizeCartItem).filter(Boolean);
    if (validItems.length !== items.length) {
      reportCartIssue("Invalid cart items were removed.");
      try {
        localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(validItems));
      } catch (error) {
        reportCartIssue("Invalid cart items could not be removed from storage.", error);
      }
    }
    return validItems;
  },

  save(items) {
    const normalizedItems = items.map(normalizeCartItem);
    if (normalizedItems.some(item => !item)) {
      reportCartIssue("Some invalid cart items could not be saved.");
    }
    const safeItems = normalizedItems.filter(Boolean);
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(safeItems));
    } catch (error) {
      reportCartIssue("Your cart could not be saved in this browser.", error);
      return false;
    }
    this.updateCount();
    window.dispatchEvent(new CustomEvent("wendell-cart-updated", {
      detail: { items: safeItems }
    }));
    return true;
  },

  add(item) {
    if (item?.isAvailableOnline === false) {
      reportCartIssue("This item is not available for online purchase.");
      return false;
    }
    const requestedQuantity = Number(item?.quantity ?? 1);
    const availableQuantity = Number(item?.maxQuantity);
    if (!Number.isInteger(requestedQuantity) || requestedQuantity < 1 ||
        !Number.isInteger(availableQuantity) || availableQuantity < 1) {
      reportCartIssue("This item could not be added because its quantity is invalid.");
      return false;
    }
    const maxQuantity = Math.min(20, availableQuantity);
    const quantity = Math.min(requestedQuantity, maxQuantity);
    const newItem = normalizeCartItem({ ...item, maxQuantity, quantity });
    if (!newItem) {
      reportCartIssue("This item could not be added because its details are invalid.");
      return false;
    }
    const items = this.getItems();
    const existing = items.find(entry => entry.id === newItem.id);
    if (existing) {
      existing.title = newItem.title;
      existing.artist = newItem.artist;
      existing.price = newItem.price;
      existing.imageUrl = newItem.imageUrl;
      existing.maxQuantity = maxQuantity;
      existing.quantity = Math.min(maxQuantity, existing.quantity + quantity);
      existing.isAvailableOnline = true;
      existing.availabilityMessage = "";
    } else {
      items.push(newItem);
    }
    if (!this.save(items)) return false;
    this.open();
    return true;
  },

  setQuantity(id, quantity) {
    if (!Number.isInteger(quantity) || quantity < 1) return false;
    const items = this.getItems();
    const item = items.find(entry => entry.id === id);
    if (!item) return false;
    item.quantity = Math.min(Math.max(1, Number(quantity) || 1), item.maxQuantity);
    return this.save(items);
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

  async revalidate() {
    const items = this.getItems();
    if (!items.length) return true;
    if (!window.supabaseClient) {
      throw new Error("Inventory could not be checked. Please try again later.");
    }

    const notice = document.querySelector("#cart-drawer-notice");
    if (notice) notice.textContent = "Checking current availability…";
    const { data, error } = await window.supabaseClient
      .from("inventory_items")
      .select("id,title,artist,price,quantity,reserved_quantity,image_url,is_available_online")
      .in("id", items.map(item => item.id));
    if (error) throw error;

    const products = new Map((data || []).map(product => [product.id, product]));
    const notices = [];
    const refreshedItems = items.map(item => {
      const product = products.get(item.id);
      if (!product) {
        notices.push(`${item.title} is no longer in inventory.`);
        return {
          ...item,
          isAvailableOnline: false,
          availabilityMessage: "No longer in inventory"
        };
      }

      const stock = Number(product.quantity) - Number(product.reserved_quantity ?? 0);
      const price = Number(product.price);
      const priceIsValid = product.price !== null && product.price !== "" &&
        Number.isFinite(price) && Math.round(price * 100) >= 50;
      const canPurchase = product.is_available_online === true &&
        Number.isInteger(stock) && stock > 0 && priceIsValid;
      const updated = { ...item, title: product.title || item.title, artist: product.artist || "" };

      if (priceIsValid && price !== item.price) {
        updated.price = price;
        notices.push(`${updated.title}'s price has changed.`);
      }
      if (typeof product.image_url === "string") updated.imageUrl = product.image_url;

      if (!canPurchase) {
        const reason = product.is_available_online !== true
          ? "Available in store only"
          : !Number.isInteger(stock) || stock <= 0
            ? "Currently unavailable"
            : "Price unavailable";
        updated.isAvailableOnline = false;
        updated.availabilityMessage = reason;
        notices.push(`${updated.title}: ${reason.toLowerCase()}.`);
        return updated;
      }

      const availableQuantity = Math.min(20, stock);
      updated.maxQuantity = availableQuantity;
      if (updated.quantity > availableQuantity) {
        updated.quantity = availableQuantity;
        notices.push(`${updated.title}'s quantity was adjusted to current stock.`);
      }
      updated.isAvailableOnline = true;
      updated.availabilityMessage = "";
      return updated;
    });

    if (!this.save(refreshedItems)) {
      throw new Error("Updated cart availability could not be saved.");
    }
    if (notice) notice.textContent = notices.join(" ");
    return refreshedItems.every(item => item.isAvailableOnline);
  },

  updateCount() {
    const count = document.querySelector("#header-cart-count");
    if (count) count.textContent = String(this.count());
  },

  open() {
    const drawer = document.querySelector("#cart-drawer");
    if (!drawer) return;
    const wasOpen = drawer.getAttribute("aria-hidden") === "false";
    if (!wasOpen) {
      this.lastFocusTarget = document.activeElement;
      this.backgroundInertStates = Array.from(document.body.children)
        .filter(element => element !== drawer)
        .map(element => ({ element, inert: element.inert }));
      this.backgroundInertStates.forEach(({ element }) => { element.inert = true; });
    }
    drawer.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");
    document.body.classList.add("cart-drawer-open");
    this.renderDrawer();
    if (!wasOpen) drawer.querySelector('button[data-cart-close]')?.focus();
    this.revalidate().catch(error => {
      reportCartIssue("Current cart availability could not be verified.", error);
    });
  },

  close() {
    const drawer = document.querySelector("#cart-drawer");
    if (!drawer || drawer.getAttribute("aria-hidden") === "true") return;
    drawer.classList.remove("open");
    drawer.setAttribute("aria-hidden", "true");
    document.body.classList.remove("cart-drawer-open");
    this.backgroundInertStates?.forEach(({ element, inert }) => { element.inert = inert; });
    this.lastFocusTarget?.focus?.();
  },

  renderDrawer() {
    const list = document.querySelector("#cart-drawer-list");
    const subtotal = document.querySelector("#cart-drawer-subtotal");
    if (!list || !subtotal) return;
    const items = this.getItems();
    list.replaceChildren();
    list.setAttribute("aria-live", "polite");
    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "cart-empty";
      empty.textContent = "Your cart is empty.";
      list.append(empty);
    } else {
      items.forEach(item => {
        const row = document.createElement("article");
        row.className = "cart-drawer-item";
        if (item.imageUrl) {
          const image = document.createElement("img");
          image.src = item.imageUrl;
          image.alt = "";
          image.loading = "lazy";
          row.append(image);
        } else {
          const placeholder = document.createElement("div");
          placeholder.className = "cart-drawer-item-placeholder";
          row.append(placeholder);
        }

        const copy = document.createElement("div");
        copy.className = "cart-drawer-item-copy";
        const title = document.createElement("strong");
        title.textContent = item.title;
        const artist = document.createElement("span");
        artist.textContent = item.artist;
        const quantity = document.createElement("div");
        quantity.className = "cart-drawer-quantity";
        const decrease = document.createElement("button");
        decrease.type = "button";
        decrease.dataset.cartAction = "decrease";
        decrease.dataset.cartId = item.id;
        decrease.setAttribute("aria-label", `Decrease ${item.title} quantity`);
        decrease.textContent = "−";
        const quantityValue = document.createElement("span");
        quantityValue.textContent = String(item.quantity);
        const increase = document.createElement("button");
        increase.type = "button";
        increase.dataset.cartAction = "increase";
        increase.dataset.cartId = item.id;
        increase.setAttribute("aria-label", `Increase ${item.title} quantity`);
        increase.textContent = "+";
        increase.disabled = !item.isAvailableOnline ||
          item.quantity >= item.maxQuantity;
        quantity.append(decrease, quantityValue, increase);
        copy.append(title, artist, quantity);
        if (item.availabilityMessage) {
          const availability = document.createElement("span");
          availability.className = "cart-item-availability";
          availability.textContent = item.availabilityMessage;
          copy.append(availability);
        }

        const end = document.createElement("div");
        end.className = "cart-drawer-item-end";
        const total = document.createElement("strong");
        total.textContent = `$${(item.price * item.quantity).toFixed(2)}`;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.dataset.cartAction = "remove";
        remove.dataset.cartId = item.id;
        remove.setAttribute("aria-label", `Remove ${item.title}`);
        remove.textContent = "Remove";
        end.append(total, remove);
        row.append(copy, end);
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
      <p id="cart-drawer-notice" class="cart-drawer-notice" role="status" aria-live="polite"></p>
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
    if (drawer.getAttribute("aria-hidden") !== "false") return;
    if (event.key === "Escape") {
      WendellCart.close();
      return;
    }
    if (event.key !== "Tab") return;

    const focusable = Array.from(drawer.querySelectorAll(
      'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
    )).filter(element => element.getClientRects().length);
    if (!focusable.length) {
      event.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
  window.addEventListener("storage", event => {
    if (event.key !== CART_STORAGE_KEY && event.key !== null) return;
    WendellCart.updateCount();
    WendellCart.renderDrawer();
    window.dispatchEvent(new CustomEvent("wendell-cart-updated", {
      detail: { items: WendellCart.getItems() }
    }));
  });
  window.addEventListener("wendell-cart-error", event => {
    const notice = document.querySelector("#cart-drawer-notice");
    if (notice) notice.textContent = event.detail.message;
  });
  window.addEventListener("wendell-cart-updated", () => WendellCart.renderDrawer());
  WendellCart.updateCount();
  WendellCart.renderDrawer();
}

createCartUi();

const printifyShopLink = document.querySelector("#printify-shop-link");
const printifyShopUrl = window.wendellShopConfig?.printifyShopUrl;
if (printifyShopLink && printifyShopUrl) {
  try {
    const url = new URL(printifyShopUrl);
    if (url.protocol === "https:" && !url.username && !url.password) {
      printifyShopLink.href = url.href;
      printifyShopLink.hidden = false;
      document.querySelector("#printify-placeholder").hidden = true;
    }
  } catch {
    // Keep the setup message visible until a valid published shop URL is supplied.
  }
}

async function configureAccountLink() {
  const link = document.querySelector(".account-nav-link");
  if (!link) return;

  const label = link.querySelector(".account-nav-label");
  const setDestination = isOwner => {
    const name = isOwner ? "Store Manager" : "Record account";
    link.href = isOwner ? "admin.html" : "account.html";
    link.classList.toggle("is-owner", isOwner);
    link.setAttribute("aria-label", name);
    link.title = name;
    label.textContent = isOwner ? name : "Account";
    if (new URL(link.href).pathname === location.pathname) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  };
  setDestination(false);

  try {
    let client = window.supabaseClient;
    if (!client && window.initializeSupabaseClient) {
      if (!window.supabase?.createClient) {
        await new Promise((resolve, reject) => {
          const sdk = document.createElement("script");
          sdk.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
          sdk.onload = resolve;
          sdk.onerror = reject;
          document.head.append(sdk);
        });
      }
      client = window.initializeSupabaseClient();
    }
    if (typeof client?.rpc !== "function") return;
    window.WendellContent?.load(client);
    if (!client.auth) return;

    let revision = 0;
    let countRevision = 0;
    let activeUserId = null;
    const wishlistLink = document.querySelector(".wishlist-nav-link");
    const updateCount = async () => {
      const request = ++countRevision;
      const userId = activeUserId;
      if (!wishlistLink) return;
      if (!userId) {
        wishlistLink.setAttribute("aria-label", "Wishlist");
        wishlistLink.title = "Wishlist";
        return;
      }
      try {
        const { count, error } = await client.from("customer_wishlist").select("id", { count: "exact", head: true })
          .eq("user_id", userId);
        if (request !== countRevision || error || !Number.isInteger(count)) return;
        const label = `Wishlist, ${count} saved records`;
        wishlistLink.setAttribute("aria-label", label);
        wishlistLink.title = label;
      } catch {
        // Navigation remains usable if the count is temporarily unavailable.
      }
    };
    window.addEventListener("wendell-wishlist-change", updateCount);
    client.auth.onAuthStateChange((_event, session) => {
      const current = ++revision;
      countRevision++;
      setDestination(false);
      activeUserId = session?.user?.id || null;
      wishlistLink?.setAttribute("aria-label", "Wishlist");
      if (wishlistLink) wishlistLink.title = "Wishlist";
      if (!activeUserId) {
        updateCount();
        return;
      }
      // Run the RPC after the SDK releases its auth callback lock.
      setTimeout(async () => {
        if (current !== revision) return;
        updateCount();
        try {
          const { data, error } = await client.rpc("is_store_manager");
          if (current === revision) setDestination(!error && data === true);
        } catch {
          if (current === revision) setDestination(false);
        }
      }, 0);
    });
  } catch {
    // The normal account route remains usable while configuration or networking is unavailable.
  }
}

configureAccountLink();
