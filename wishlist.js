const wishlistDb = window.supabaseClient;
const wishlistNode = id => document.getElementById(id);
const wishlistStatus = wishlistNode("wishlist-status");
const wishlistForm = wishlistNode("wishlist-form");
const wishlistResults = wishlistNode("wishlist-records");
const wishlistLabels = {
  in: "In Stock", out: "Out of Stock", missing: "Not Currently in Inventory",
  possible: "Possible Match", multiple: "Multiple Matches Found", unavailable: "Availability Unavailable"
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
  if (entry.match_count > 1) return "multiple";
  const [product] = entry.products;
  if (!product?.confirmed) return "possible";
  return product.available_quantity > 0 ? "in" : "out";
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
  if (!product.image_url) return null;
  try {
    const url = new URL(product.image_url, location.href);
    if (url.protocol !== "https:" && url.origin !== location.origin) return null;
    const image = document.createElement("img");
    image.src = url.href;
    image.alt = "";
    image.width = 64;
    image.height = 64;
    image.loading = "lazy";
    image.addEventListener("error", () => image.remove(), { once: true });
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
    ? (product.is_available_online ? "In stock online" : "In store only") : "Out of stock";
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
  const filter = wishlistNode("wishlist-filter").value;
  const sort = wishlistNode("wishlist-sort").value;
  const matches = entries.filter(entry => filter === "all" || statusOf(entry) === filter);
  const price = entry => Math.min(...entry.products.filter(p => p.price != null).map(p => Number(p.price)));
  if (sort === "album" || sort === "artist") {
    const field = sort === "album" ? "album_name" : "artist";
    matches.sort((a, b) => (a[field] || "").localeCompare(b[field] || ""));
  }
  if (sort === "availability") matches.sort((a, b) => wishlistLabels[statusOf(a)].localeCompare(wishlistLabels[statusOf(b)]));
  if (sort === "price") matches.sort((a, b) => price(a) === price(b) ? 0 : price(a) < price(b) ? -1 : 1);

  const available = availabilityKnown
    ? entries.filter(entry => entry.products.some(product => product.confirmed && product.available_quantity > 0)).length
    : null;
  const headerLink = document.querySelector(".wishlist-nav-link");
  if (headerLink) headerLink.setAttribute("aria-label", `Wishlist, ${entries.length} saved records`);
  wishlistNode("wishlist-summary").textContent =
    `${entries.length} records${available === null ? "" : ` · ${available} with available matches`}`;
  wishlistResults.replaceChildren();
  const empty = wishlistNode("wishlist-empty");
  empty.hidden = matches.length > 0;
  empty.textContent = entries.length ? "No saved records match this filter." : "No records to display. Add a record to start tracking.";

  for (const entry of matches) {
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
    if (checkedAt) card.append(node("p", `Last checked: ${new Date(checkedAt).toLocaleString()}`));
    if (entry.notes) card.append(node("p", entry.notes));
    if (entry.products.length) {
      const list = node("ul");
      list.className = "wishlist-matches";
      entry.products.forEach(product => list.append(renderProduct(product)));
      card.append(list);
      if (entry.match_count > entry.products.length) card.append(node("p", `Showing ${entry.products.length} of ${entry.match_count} matches.`));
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
    actions.append(edit, remove, notify);
    card.append(actions);
    wishlistResults.append(card);
  }
}

async function loadWishlist() {
  const session = wishlistSession;
  const version = ++requestVersion;
  wishlistStatus.textContent = "Checking wishlist availability…";
  try {
    const { data, error } = await wishlistDb.rpc("refresh_wishlist_matches");
    if (version !== requestVersion || !session) return;
    if (error) throw error;
    entries = data.entries;
    availabilityKnown = true;
    checkedAt = data.checked_at;
    wishlistStatus.textContent = "";
  } catch {
    if (version !== requestVersion) return;
    availabilityKnown = false;
    checkedAt = "";
    if (!entries.length && session) {
      try {
        const { data, error } = await wishlistDb.from("customer_wishlist")
          .select("id,album_name,song_title,artist,preferred_format,preferred_condition,max_price,notes,notify")
          .eq("user_id", session.user.id).order("created_at", { ascending: false }).limit(100);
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
wishlistNode("wishlist-filter").addEventListener("change", renderWishlist);
wishlistNode("wishlist-sort").addEventListener("change", renderWishlist);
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
