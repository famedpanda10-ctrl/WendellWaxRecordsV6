const sampleRecords = ["#c36c4c", "#5d7893", "#bba34d", "#7d9a72"];
let inventoryItems = [];
let inventoryPage = 1;
let inventoryLoadState = "loading";
let inventorySortDirection = "asc";
const inventoryPageSize = 8;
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

function updateSortDirectionControls() {
  const alphabeticalSort = inventorySort.value === "title";
  const ascending = inventorySortDirection === "asc";
  sortAscendingButton.classList.toggle("active", ascending);
  sortAscendingButton.setAttribute("aria-pressed", String(ascending));
  sortDescendingButton.classList.toggle("active", !ascending);
  sortDescendingButton.setAttribute("aria-pressed", String(!ascending));
  sortDirectionLabel.textContent = ascending ? (alphabeticalSort ? "A to Z" : "Oldest first") : (alphabeticalSort ? "Z to A" : "Newest first");
}

function renderInventory() {
  const query = inventorySearch.value.trim().toLocaleLowerCase();
  const filter = inventoryFilter.value;
  const filteredItems = inventoryItems.filter(item => `${item.title} ${item.artist}`.toLocaleLowerCase().includes(query) && (filter === "all" || item.featured));
  filteredItems.sort((a, b) => {
    let result = inventorySort.value === "title"
      ? a.title.localeCompare(b.title, undefined, { sensitivity: "base" })
      : new Date(a.dateAdded || 0) - new Date(b.dateAdded || 0);
    if (!result) result = (a.rowOrder || 0) - (b.rowOrder || 0);
    return inventorySortDirection === "asc" ? result : -result;
  });
  updateSortDirectionControls();
  const pageCount = Math.max(1, Math.ceil(filteredItems.length / inventoryPageSize));
  inventoryPage = Math.min(Math.max(1, inventoryPage), pageCount);
  const start = (inventoryPage - 1) * inventoryPageSize;
  const pageItems = filteredItems.slice(start, start + inventoryPageSize);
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
    if (Number(item.quantity) > 0 && item.price !== null && item.price !== undefined && item.price !== "" && item.isAvailableOnline !== false) {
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
    inventoryGrid.append(cardWrap);
  });
  let emptyMessage = "";
  if (inventoryLoadState === "loading") inventoryResultsCount.textContent = "Loading inventory…";
  else if (inventoryLoadState === "error") { inventoryResultsCount.textContent = "Inventory could not be loaded."; emptyMessage = "Check the Supabase connection and database permissions."; }
  else if (!inventoryItems.length) { inventoryResultsCount.textContent = "0 records"; emptyMessage = "No inventory has been added yet."; }
  else if (!filteredItems.length) { inventoryResultsCount.textContent = "0 records found"; emptyMessage = query ? `No records match “${inventorySearch.value.trim()}”.` : "No records match this filter."; }
  else inventoryResultsCount.textContent = `Showing ${start + 1}-${Math.min(start + inventoryPageSize, filteredItems.length)} of ${filteredItems.length} records`;
  inventoryEmptyState.textContent = emptyMessage;
  inventoryEmptyState.hidden = !emptyMessage;
  inventoryPageStatus.textContent = `Page ${inventoryPage} of ${pageCount}`;
  previousInventoryPage.disabled = inventoryPage === 1 || !filteredItems.length;
  nextInventoryPage.disabled = inventoryPage === pageCount || !filteredItems.length;
}

function setInventorySearch(query) { inventorySearch.value = query; headerSearchInput.value = query; inventoryPage = 1; renderInventory(); }
inventorySearch.value = new URLSearchParams(window.location.search).get("q") || "";
headerSearchInput.value = inventorySearch.value;
inventorySearch.addEventListener("input", () => setInventorySearch(inventorySearch.value));
headerSearchInput.addEventListener("input", () => setInventorySearch(headerSearchInput.value));
inventoryFilter.addEventListener("change", () => { inventoryPage = 1; renderInventory(); });
inventorySort.addEventListener("change", () => { inventorySortDirection = inventorySort.value === "title" ? "asc" : "desc"; inventoryPage = 1; renderInventory(); });
sortAscendingButton.addEventListener("click", () => { inventorySortDirection = "asc"; inventoryPage = 1; renderInventory(); });
sortDescendingButton.addEventListener("click", () => { inventorySortDirection = "desc"; inventoryPage = 1; renderInventory(); });
previousInventoryPage.addEventListener("click", () => { inventoryPage--; renderInventory(); });
nextInventoryPage.addEventListener("click", () => { inventoryPage++; renderInventory(); });
refreshInventoryButton.addEventListener("click", loadInventory);

async function loadInventory() {
  refreshInventoryButton.disabled = true;
  refreshInventoryButton.textContent = "Refreshing…";
  inventoryLoadState = "loading";
  renderInventory();
  try {
    const { data, error } = await window.supabaseClient.from("inventory_items").select("*").order("row_order", { ascending: true }).order("created_at", { ascending: false });
    if (error) throw error;
    inventoryItems = (data || []).map((row, index) => ({
      id: row.id, description: row.description || "",
      title: row.title, artist: row.artist, imageUrl: row.image_url || "", coverColor: row.cover_color || sampleRecords[index % 4],
      featured: !!row.featured, dateAdded: row.date_added || row.created_at, rowOrder: row.row_order ?? index,
      price: row.price, quantity: row.quantity ?? 0, format: row.format || "", condition: row.condition || "",
      isAvailableOnline: row.is_available_online !== false
    }));
    inventoryLoadState = "loaded";
    inventoryPage = 1;
  } catch (error) {
    console.error("Could not load Supabase inventory:", error);
    inventoryItems = [];
    inventoryLoadState = "error";
  } finally {
    inventoryImageBridgeStatus.hidden = true;
    refreshInventoryButton.disabled = false;
    refreshInventoryButton.textContent = "Refresh inventory";
    renderInventory();
  }
}
renderInventory();
loadInventory();
