const wishlistDb = window.supabaseClient;
const wishlistNode = id => document.getElementById(id);
const wishlistStatus = wishlistNode("wishlist-status");
const wishlistForm = wishlistNode("wishlist-form");
const wishlistResults = wishlistNode("wishlist-records");
const wishlistLabels = {
  in: "In Stock", out: "Out of Stock", missing: "Not Currently in Inventory",
  possible: "No confirmed stock", store: "In Store Only", unavailable: "Availability Unavailable"
};
const textFields = ["album_name", "song_title", "artist", "preferred_format", "preferred_condition", "notes"];
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
let wishlistSession;
let requestVersion = 0;
let entries = [];
let checkedAt = "";
let editing = null;
let restoredFocus;
let availabilityKnown = false;
let offset = 0;
let summary = null;
let searchTimer;
const pageSize = 12;

function node(tag, text = "") {
  const item = document.createElement(tag);
  item.textContent = text;
  return item;
}

function button(text, action) {
  const item = node("button", text);
  item.type = "button";
  item.className = "record-action";
  item.addEventListener("click", action);
  return item;
}

function statusOf(entry) {
  if (!availabilityKnown) return "unavailable";
  if (!entry.match_count) return "missing";
  if (entry.online) return "in";
  if (entry.in_store) return "store";
  return entry.confirmed_count ? "out" : "possible";
}

function showForm(entry, trigger) {
  restoredFocus = trigger;
  editing = entry?.id || null;
  wishlistForm.reset();
  for (const field of [...textFields, "max_price"]) {
    wishlistForm.elements.namedItem(field).value = entry?.[field] ?? "";
  }
  wishlistForm.elements.namedItem("notify").checked = entry?.notify === true;
  wishlistNode("wishlist-form-title").textContent = editing ? "Edit tracking request" : "Add a record";
  wishlistForm.hidden = false;
  wishlistForm.elements.namedItem("album_name").focus();
}

function hideForm() {
  wishlistForm.hidden = true;
  editing = null;
  if (restoredFocus?.isConnected) restoredFocus.focus();
  else wishlistNode("wishlist-add").focus();
}

function imageFor(product) {
  const fallback = new URL("assets/wwr-logo-small.webp", location.href).href;
  try {
    const url = new URL(product.image_url || fallback, location.href);
    if ((url.protocol !== "https:" && url.origin !== location.origin) || url.username || url.password) return null;
    const image = document.createElement("img");
    image.src = url.href;
    image.alt = "";
    image.width = 64;
    image.height = 64;
    image.loading = "lazy";
    image.addEventListener("error", () => { image.src = fallback; }, { once: true });
    return image;
  } catch {
    return null;
  }
}

function renderProduct(product) {
  const row = node("li");
  const info = node("div");
  const link = node("a", [product.title, product.artist].filter(Boolean).join(" · "));
  link.href = `product.html?id=${encodeURIComponent(product.id)}`;
  const state = product.available_quantity > 0
    ? (product.is_available_online && Number(product.price) >= .5 ? "In stock online" : "In store only") : "Out of stock";
  const details = [
    product.format, product.condition,
    product.price == null ? null : money.format(product.price),
    product.confirmed ? state : `Possible match · ${state}`
  ];
  info.append(link, node("p", details.filter(Boolean).join(" · ")));
  const image = imageFor(product);
  if (image) row.append(image);
  row.append(info);
  if (product.confirmed && product.available_quantity > 0 && product.is_available_online && Number(product.price) >= .5) {
    row.append(button("Add to cart", () => window.WendellCart.add({
      id: product.id, title: product.title, artist: product.artist, price: Number(product.price),
      imageUrl: product.image_url, maxQuantity: product.available_quantity, quantity: 1
    })));
  }
  return row;
}

function renderWishlist() {
  const count = summary?.total ?? entries.length;
  const headerLink = document.querySelector(".wishlist-nav-link");
  if (headerLink) headerLink.setAttribute("aria-label", `Wishlist, ${count} saved records`);
  const summaryText = summary ? `${count} records · ${summary.available} available matches` : `${count} records`;
  wishlistNode("wishlist-summary").textContent = summaryText;
  wishlistResults.replaceChildren();
  const empty = wishlistNode("wishlist-empty");
  empty.hidden = entries.length > 0;
  empty.textContent = count ? "No saved records match this view." : "No records to display. Add a record to start tracking.";
  const total = summary?.filtered_total ?? 0;
  wishlistNode("wishlist-page-number").textContent = total ? `Showing ${offset + 1}–${offset + entries.length} of ${total}` : "";
  wishlistNode("wishlist-previous").disabled = offset === 0;
  wishlistNode("wishlist-next").disabled = offset + pageSize >= total;

  for (const entry of entries) {
    const card = node("article");
    card.className = "wishlist-card";
    const title = entry.album_name || entry.song_title || entry.artist || "Saved record";
    card.append(node("h2", title));
    const detail = [entry.album_name && entry.song_title, entry.artist !== title && entry.artist,
      entry.preferred_format, entry.preferred_condition, entry.max_price == null ? null : `Up to ${money.format(entry.max_price)}`];
    if (detail.some(Boolean)) card.append(node("p", detail.filter(Boolean).join(" · ")));
    const status = node("p", wishlistLabels[statusOf(entry)]);
    status.className = "wishlist-availability";
    card.append(status);
    if (entry.match_count > 1) card.append(node("p", `${entry.match_count} matches · ${entry.confirmed_count} confirmed`));
    else if (entry.match_count === 1 && !entry.confirmed_count) card.append(node("p", "Possible match"));
    if (entry.created_at) card.append(node("p", `Added ${new Date(entry.created_at).toLocaleDateString()}`));
    if (entry.collected) card.append(node("p", "Collected"));
    if (checkedAt) card.append(node("p", `Last checked: ${new Date(checkedAt).toLocaleString()}`));
    if (entry.notes) card.append(node("p", entry.notes));
    if (entry.products.length) {
      const list = node("ul");
      list.className = "wishlist-matches";
      entry.products.forEach(product => list.append(renderProduct(product)));
      card.append(list);
      if (entry.match_count > entry.products.length) {
        let shown = entry.products.length;
        const more = button("Show more matches", async event => {
          const request = requestVersion;
          const control = event.currentTarget;
          control.disabled = true;
          try {
            const { data, error } = await wishlistDb.rpc("wishlist_product_page", { p_entry: entry.id, p_offset: shown });
            if (request !== requestVersion) return;
            if (error) throw error;
            const products = data?.products || [];
            products.forEach(product => list.append(renderProduct(product)));
            shown += products.length;
            if (!products.length || shown >= entry.match_count) control.remove();
            if (products.length) list.children[shown - products.length]?.querySelector("a")?.focus();
            else wishlistStatus.textContent = "No additional matches were returned. Refresh to check for changes.";
          } catch {
            if (request === requestVersion) wishlistStatus.textContent = "More matches could not be loaded. Please try again.";
          } finally {
            control.disabled = false;
          }
        });
        card.append(more);
      }
    }
    const actions = node("div");
    actions.className = "wishlist-tools";
    const edit = button("Edit", event => showForm(entry, event.currentTarget));
    edit.setAttribute("aria-label", `Edit ${title}`);
    const remove = button("Remove", event => {
      if (!confirm(`Remove ${title} from your wishlist?`)) return;
      mutate(event.currentTarget, () => wishlistDb.from("customer_wishlist").delete().eq("id", entry.id));
    });
    remove.setAttribute("aria-label", `Remove ${title} from wishlist`);
    const notify = button(entry.notify ? "Turn notifications off" : "Turn notifications on", event =>
      mutate(event.currentTarget, () => wishlistDb.from("customer_wishlist").update({ notify: !entry.notify }).eq("id", entry.id)));
    const collect = button(entry.collected ? "Mark as uncollected" : "Mark as collected", event =>
      mutate(event.currentTarget, () => wishlistDb.from("customer_wishlist").update({ collected: !entry.collected }).eq("id", entry.id)));
    actions.append(edit, remove, notify, collect);
    card.append(actions);
    wishlistResults.append(card);
  }
}

async function loadWishlist() {
  clearTimeout(searchTimer);
  const session = wishlistSession;
  const version = ++requestVersion;
  wishlistStatus.textContent = "Checking wishlist availability…";
  try {
    const { data, error } = await wishlistDb.rpc("refresh_wishlist_page", {
      p_offset: offset, p_search: wishlistNode("wishlist-search").value.trim(),
      p_filter: wishlistNode("wishlist-filter").value, p_sort: wishlistNode("wishlist-sort").value
    });
    if (version !== requestVersion || !session) return;
    if (error) throw error;
    if (offset > 0 && offset >= data.filtered_total) {
      offset = Math.max(0, Math.floor((data.filtered_total - 1) / pageSize) * pageSize);
      return loadWishlist();
    }
    summary = data;
    entries = data.entries;
    availabilityKnown = true;
    checkedAt = data.checked_at;
    wishlistStatus.textContent = "";
  } catch {
    if (version !== requestVersion) return;
    availabilityKnown = false;
    checkedAt = "";
    summary = null;
    if (!entries.length && session) {
      try {
        const { data, error } = await wishlistDb.from("customer_wishlist")
          .select("id,album_name,song_title,artist,preferred_format,preferred_condition,max_price,notes,notify")
          .eq("user_id", session.user.id).order("created_at", { ascending: false }).range(offset, offset + pageSize - 1);
        if (version !== requestVersion) return;
        if (!error && Array.isArray(data)) entries = data;
      } catch {
        if (version !== requestVersion) return;
      }
    }
    entries = entries.map(entry => ({ ...entry, products: [], match_count: 0 }));
    wishlistStatus.textContent = "Availability Unavailable. Refresh to try again.";
  }
  renderWishlist();
}

async function mutate(control, action, closeForm = false) {
  const session = wishlistSession;
  if (!session) return;
  control.disabled = true;
  try {
    const { error } = await action();
    if (session !== wishlistSession) return;
    if (error) throw error;
    if (closeForm) hideForm();
    window.dispatchEvent(new Event("wendell-wishlist-change"));
    await loadWishlist();
    if (!control.isConnected && session === wishlistSession) wishlistNode("wishlist-refresh").focus();
  } catch (error) {
    if (session === wishlistSession) wishlistStatus.textContent = error.code === "23505"
      ? "A request with these details already exists." : "The wishlist could not be updated. Please try again.";
  } finally {
    control.disabled = false;
  }
}

wishlistNode("wishlist-add").addEventListener("click", event => showForm(null, event.currentTarget));
wishlistNode("wishlist-cancel").addEventListener("click", hideForm);
wishlistNode("wishlist-refresh").addEventListener("click", loadWishlist);
for (const id of ["wishlist-filter", "wishlist-sort"]) {
  wishlistNode(id).addEventListener("change", () => { offset = 0; loadWishlist(); });
}
wishlistNode("wishlist-search").addEventListener("input", () => {
  offset = 0;
  requestVersion++;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadWishlist, 250);
});
wishlistNode("wishlist-previous").addEventListener("click", () => { offset = Math.max(0, offset - pageSize); loadWishlist(); });
wishlistNode("wishlist-next").addEventListener("click", () => { offset += pageSize; loadWishlist(); });
wishlistForm.addEventListener("submit", event => {
  event.preventDefault();
  if (!wishlistSession || !event.submitter) return;
  const values = Object.fromEntries(textFields.map(field => [field, wishlistForm.elements.namedItem(field).value.trim() || null]));
  if (!["album_name", "song_title", "artist"].some(field => /[\p{L}\p{N}]/u.test(values[field] || ""))) {
    wishlistStatus.textContent = "Enter at least an album, song, or artist.";
    wishlistForm.elements.namedItem("album_name").focus();
    return;
  }
  const maxPrice = wishlistForm.elements.namedItem("max_price").value;
  values.max_price = maxPrice === "" ? null : Number(maxPrice);
  values.notify = wishlistForm.elements.namedItem("notify").checked;
  mutate(event.submitter, () => editing
    ? wishlistDb.from("customer_wishlist").update(values).eq("id", editing)
    : wishlistDb.from("customer_wishlist").insert({ ...values, user_id: wishlistSession.user.id }),
  true);
});

if (!wishlistDb?.auth) {
  wishlistStatus.textContent = "Availability Unavailable. Wishlist accounts are being set up. Existing browser saves will be kept.";
} else {
  wishlistDb.auth.onAuthStateChange((_event, session) => {
    wishlistSession = session;
    document.querySelector(".wishlist-nav-link")?.setAttribute("aria-label", "Wishlist");
    requestVersion++;
    entries = [];
    offset = 0;
    summary = null;
    clearTimeout(searchTimer);
    checkedAt = "";
    availabilityKnown = false;
    wishlistResults.replaceChildren();
    wishlistForm.hidden = true;
    wishlistNode("wishlist-member").hidden = !session;
    wishlistNode("wishlist-signin").hidden = Boolean(session);
    wishlistStatus.textContent = "";
    if (session) setTimeout(async () => {
      if (wishlistSession !== session) return;
      const imported = await window.WendellRecords.importLegacy(session.user.id);
      if (wishlistSession !== session) return;
      await loadWishlist();
      if (wishlistSession !== session) return;
      if (imported.failed) wishlistStatus.textContent += " Earlier browser saves could not be synced. They are still on this device. Sign in again or retry from Account.";
    }, 0);
  });
}
