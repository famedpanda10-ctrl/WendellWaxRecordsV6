const sampleRecords = ["#c36c4c", "#5d7893", "#bba34d", "#7d9a72"];
let inventoryItems = [];
let inventoryPage = 1;
let inventoryTotalCount = 0;
let inventoryRequestId = 0;
let inventoryLoadState = "loading";
let inventorySortDirection = "asc";
const inventoryPageSize = 8;
let inventorySearchTimer;
const inventorySearch = document.querySelector("#inventory-search");
const inventoryFilter = document.querySelector("#inventory-filter");
const inventorySort = document.querySelector("#inventory-sort");
const sortAscendingButton = document.querySelector("#sort-ascending");
const sortDescendingButton = document.querySelector("#sort-descending");
const sortDirectionLabel = document.querySelector("#sort-direction-label");
const inventoryGrid = document.querySelector("#inventory-grid");
const inventoryResultsCount = document.querySelector("#inventory-results-count");
const inventoryEmptyState = document.querySelector("#inventory-empty-state");
const inventoryImageBridgeStatus = document.querySelector("#inventory-image-bridge-status");
const inventoryPageStatus = document.querySelector("#inventory-page-status");
const previousInventoryPage = document.querySelector("#inventory-page-previous");
const nextInventoryPage = document.querySelector("#inventory-page-next");
const refreshInventoryButton = document.querySelector("#refresh-inventory");
const headerSearchInput = document.querySelector("#header-search-input");

function getInventoryImageUrl(value) {
  if (typeof value !== "string" || !value.trim() || value.length > 2048) return "";
  try {
    const url = new URL(value, window.location.href);
    return url.protocol === "https:" ||
      (url.protocol === "http:" && url.origin === window.location.origin)
      ? url.href
      : "";
  } catch {
    return "";
  }
}

function updateSortDirectionControls() {
  const labels = {
    title: ["A to Z", "Z to A"], artist: ["A to Z", "Z to A"],
    price: ["Lowest price", "Highest price"], "recently-added": ["Oldest first", "Newest first"]
  }[inventorySort.value];
  const ascending = inventorySortDirection === "asc";
  sortAscendingButton.classList.toggle("active", ascending);
  sortAscendingButton.setAttribute("aria-pressed", String(ascending));
  sortDescendingButton.classList.toggle("active", !ascending);
  sortDescendingButton.setAttribute("aria-pressed", String(!ascending));
  sortDirectionLabel.textContent = labels[ascending ? 0 : 1];
  sortAscendingButton.setAttribute("aria-label", labels[0]);
  sortDescendingButton.setAttribute("aria-label", labels[1]);
}

function renderInventory() {
  const query = inventorySearch.value.trim().toLocaleLowerCase();
  updateSortDirectionControls();
  const pageCount = Math.max(1, Math.ceil(inventoryTotalCount / inventoryPageSize));
  const start = (inventoryPage - 1) * inventoryPageSize;
  const pageItems = inventoryItems;
  inventoryGrid.replaceChildren();
  pageItems.forEach((item, index) => {
    const cardWrap = document.createElement("div");
    cardWrap.className = "inventory-card-wrap";
    const card = document.createElement("a");
    card.className = "inventory-card inventory-card-link";
    card.href = `product.html?id=${encodeURIComponent(item.id)}`;
    card.setAttribute("aria-label", `View details for ${item.title} by ${item.artist}`);
    card.style.setProperty("--record-accent", item.coverColor || sampleRecords[index % 4]);
    if (item.imageUrl) {
      card.classList.add("has-image");
      const image = document.createElement("img");
      image.className = "inventory-card-image";
      image.src = item.imageUrl;
      image.alt = `Cover art for ${item.title} by ${item.artist}`;
      image.loading = "lazy";
      card.append(image);
    }
    const copy = document.createElement("div");
    copy.className = "inventory-card-copy";
    const label = document.createElement("span");
    label.className = "inventory-card-label";
    label.textContent = item.featured ? "Featured spin" : "In-store record";
    const title = document.createElement("h3");
    title.textContent = item.title;
    const artist = document.createElement("p");
    artist.className = "inventory-card-artist";
    artist.textContent = item.artist;
    copy.append(label, title, artist);
    if (item.format || item.condition) {
      const detail = document.createElement("p");
      detail.className = "inventory-card-artist";
      detail.textContent = [item.format, item.condition].filter(Boolean).join(" · ");
      copy.append(detail);
    }
    if (item.price !== null && item.price !== undefined && item.price !== "") {
      const price = document.createElement("p");
      price.className = "inventory-card-artist";
      price.textContent = `$${Number(item.price).toFixed(2)}`;
      copy.append(price);
    }
    const stock = document.createElement("p");
    stock.className = "inventory-card-artist";
    stock.textContent = Number(item.quantity) > 0 ? `${item.quantity} in stock` : "Currently unavailable";
    copy.append(stock);
    card.append(copy);
    cardWrap.append(card);
    if (Number.isInteger(Number(item.quantity)) && Number(item.quantity) > 0 &&
        Number.isFinite(Number(item.price)) && Number(item.price) >= 0.5 &&
        item.isAvailableOnline === true) {
      const addButton = document.createElement("button");
      addButton.type = "button";
      addButton.className = "inventory-add-button";
      addButton.textContent = "Add to cart";
      addButton.addEventListener("click", () => window.WendellCart.add({
        id: item.id,
        title: item.title,
        artist: item.artist,
        price: item.price,
        imageUrl: item.imageUrl,
        maxQuantity: Number(item.quantity),
        quantity: 1
      }));
      cardWrap.append(addButton);
    }
    cardWrap.append(window.WendellRecords.button(item));
    inventoryGrid.append(cardWrap);
  });
  let emptyMessage = "";
  if (inventoryLoadState === "loading") inventoryResultsCount.textContent = "Loading inventory…";
  else if (inventoryLoadState === "unavailable" || inventoryLoadState === "error") {
    inventoryResultsCount.textContent = "Online inventory is unavailable.";
    emptyMessage = "Please try again later or contact the shop to check whether a record is in stock.";
  }
  else if (!inventoryTotalCount) {
    inventoryResultsCount.textContent = query || inventoryFilter.value !== "all" ? "0 records found" : "0 records";
    emptyMessage = query
      ? `No records match “${inventorySearch.value.trim()}”.`
      : inventoryFilter.value !== "all"
      ? "No records match this filter."
      : "No inventory has been added yet.";
  }
  else inventoryResultsCount.textContent = `Showing ${start + 1}-${Math.min(start + pageItems.length, inventoryTotalCount)} of ${inventoryTotalCount} records`;
  inventoryEmptyState.textContent = emptyMessage;
  inventoryEmptyState.hidden = !emptyMessage;
  inventoryPageStatus.textContent = `Page ${inventoryPage} of ${pageCount}`;
  previousInventoryPage.disabled = inventoryPage === 1 || !inventoryTotalCount;
  nextInventoryPage.disabled = inventoryPage === pageCount || !inventoryTotalCount;
}

function setInventorySearch(query) {
  inventorySearch.value = query;
  if (headerSearchInput) headerSearchInput.value = query;
  inventoryPage = 1;
  inventoryRequestId++;
  inventoryLoadState = "loading";
  renderInventory();
  clearTimeout(inventorySearchTimer);
  inventorySearchTimer = setTimeout(loadInventory, 250);
}
inventorySearch.value = new URLSearchParams(window.location.search).get("q") || "";
if (headerSearchInput) headerSearchInput.value = inventorySearch.value;
inventorySearch.addEventListener("input", () => setInventorySearch(inventorySearch.value));
headerSearchInput?.addEventListener("input", () => setInventorySearch(headerSearchInput.value));
inventoryFilter.addEventListener("change", () => { inventoryPage = 1; loadInventory(); });
inventorySort.addEventListener("change", () => { inventorySortDirection = inventorySort.value === "recently-added" ? "desc" : "asc"; inventoryPage = 1; loadInventory(); });
sortAscendingButton.addEventListener("click", () => { inventorySortDirection = "asc"; inventoryPage = 1; loadInventory(); });
sortDescendingButton.addEventListener("click", () => { inventorySortDirection = "desc"; inventoryPage = 1; loadInventory(); });
previousInventoryPage.addEventListener("click", () => { inventoryPage--; loadInventory(); });
nextInventoryPage.addEventListener("click", () => { inventoryPage++; loadInventory(); });
refreshInventoryButton.addEventListener("click", loadInventory);
document.querySelector("#reset-inventory").addEventListener("click", () => {
  inventorySearch.value = "";
  if (headerSearchInput) headerSearchInput.value = "";
  inventoryFilter.value = "all";
  inventorySort.value = "title";
  inventorySortDirection = "asc";
  inventoryPage = 1;
  loadInventory();
});

async function loadInventory() {
  clearTimeout(inventorySearchTimer);
  if (!window.supabaseClient) {
    inventoryLoadState = "unavailable";
    inventoryImageBridgeStatus.hidden = true;
    refreshInventoryButton.disabled = true;
    renderInventory();
    return;
  }
  const requestId = ++inventoryRequestId;
  refreshInventoryButton.disabled = true;
  refreshInventoryButton.textContent = "Refreshing…";
  inventoryLoadState = "loading";
  renderInventory();
  try {
    const searchTerm = inventorySearch.value.trim().replace(/[%_*(),.\\"]/g, " ").replace(/\s+/g, " ").slice(0, 100);
    let request = window.supabaseClient.from("inventory_items")
      .select("id,title,artist,image_url,cover_color,featured,date_added,created_at,row_order,price,quantity,reserved_quantity,format,condition,is_available_online", { count: "exact" });
    if (searchTerm) {
      request = request.or(`title.ilike.%${searchTerm}%,artist.ilike.%${searchTerm}%`);
    }
    if (inventoryFilter.value === "featured") request = request.eq("featured", true);
    if (inventoryFilter.value === "online") request = request.eq("is_available_online", true);
    if (inventoryFilter.value === "new") {
      request = request.gte("date_added", new Date(Date.now() - 30 * 86400000).toISOString());
    }
    const sortColumn = inventorySort.value === "recently-added" ? "date_added" : inventorySort.value;
    request = request
      .order(sortColumn, { ascending: inventorySortDirection === "asc", nullsFirst: false })
      .order("row_order", { ascending: true })
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range((inventoryPage - 1) * inventoryPageSize, inventoryPage * inventoryPageSize - 1);
    const { data, error, count } = await request;
    if (error) throw error;
    if (requestId !== inventoryRequestId) return;
    inventoryTotalCount = count ?? data?.length ?? 0;
    const lastPage = Math.max(1, Math.ceil(inventoryTotalCount / inventoryPageSize));
    if (inventoryPage > lastPage) {
      inventoryPage = lastPage;
      return loadInventory();
    }
    inventoryItems = (data || []).map((row, index) => ({
      id: row.id,
      title: row.title, artist: row.artist, imageUrl: getInventoryImageUrl(row.image_url), coverColor: row.cover_color || sampleRecords[index % 4],
      featured: !!row.featured,
      price: row.price,
      quantity: Math.max(0, Number(row.quantity ?? 0) - Number(row.reserved_quantity ?? 0)),
      format: row.format || "", condition: row.condition || "",
      isAvailableOnline: row.is_available_online === true
    }));
    inventoryLoadState = "loaded";
  } catch (error) {
    if (requestId !== inventoryRequestId) return;
    console.error("Could not load Supabase inventory:", error);
    inventoryItems = [];
    inventoryTotalCount = 0;
    inventoryLoadState = "error";
  } finally {
    if (requestId !== inventoryRequestId) return;
    inventoryImageBridgeStatus.hidden = true;
    refreshInventoryButton.disabled = false;
    refreshInventoryButton.textContent = "Refresh inventory";
    renderInventory();
  }
}
renderInventory();
loadInventory();
