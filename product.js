const statusElement = document.querySelector("#product-status");
const detailElement = document.querySelector("#product-detail");
let loadedProduct = null;
const PRODUCT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PRODUCT_IMAGE_FALLBACK = new URL("assets/wwr-logo.webp", window.location.href).href;

function getProductImageUrl(value) {
  try {
    const imageUrl = typeof value === "string" && value.trim()
      ? value
      : PRODUCT_IMAGE_FALLBACK;
    const url = new URL(imageUrl, window.location.href);
    return !url.username && !url.password && (url.protocol === "https:" ||
      (url.protocol === "http:" && url.origin === window.location.origin))
      ? url.href
      : PRODUCT_IMAGE_FALLBACK;
  } catch {
    return PRODUCT_IMAGE_FALLBACK;
  }
}

function setMetadata(selector, attribute, value) {
  const element = document.querySelector(selector);
  if (element) element.setAttribute(attribute, value);
}

function updateProductMetadata(product) {
  const productName = `${product.title || "Record"}${product.artist ? ` by ${product.artist}` : ""}`;
  const availableQuantity = Number(product.quantity) - Number(product.reserved_quantity ?? 0);
  const title = `${productName} | Wendell Wax Records`;
  const description = [
    `Shop ${productName} at Wendell Wax Records.`,
    product.format ? `Format: ${product.format}.` : "",
    product.condition ? `Condition: ${product.condition}.` : "",
    availableQuantity > 0 ? "In stock." : "Currently unavailable.",
    product.description || ""
  ]
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
  const canonical = new URL(window.location.pathname, window.location.origin);
  canonical.searchParams.set("id", String(product.id));
  const canonicalUrl = canonical.href;
  const imageUrl = getProductImageUrl(product.image_url);

  document.title = title;
  setMetadata('meta[name="robots"]', "content", "index, follow");
  setMetadata('link[rel="canonical"]', "href", canonicalUrl);
  setMetadata('meta[name="description"]', "content", description);
  setMetadata('meta[property="og:title"]', "content", title);
  setMetadata('meta[property="og:description"]', "content", description);
  setMetadata('meta[property="og:url"]', "content", canonicalUrl);
  setMetadata('meta[property="og:image"]', "content", imageUrl);
  setMetadata('meta[property="og:image:alt"]', "content", product.image_url
    ? `Cover art for ${productName}`
    : "Wendell Wax Records logo");
  const imagePath = new URL(imageUrl, window.location.href).pathname.toLowerCase();
  const imageType = imagePath.endsWith(".webp")
    ? "image/webp"
    : imagePath.endsWith(".png")
    ? "image/png"
    : "image/jpeg";
  const imageTypeMeta = document.querySelector('meta[property="og:image:type"]');
  if (imageTypeMeta) imageTypeMeta.content = imageType;

  const numericPrice = Number(product.price);
  const hasPrice = product.price !== null &&
    product.price !== "" &&
    Number.isFinite(numericPrice) &&
    Math.round(numericPrice * 100) >= 50;
  setMetadata('meta[name="twitter:title"]', "content", title);
  setMetadata('meta[name="twitter:description"]', "content", description);
  setMetadata('meta[name="twitter:image"]', "content", imageUrl);

  const schema = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.title || "Record",
    description,
    image: [imageUrl],
    brand: { "@type": "Brand", name: "Wendell Wax Records" },
    url: canonicalUrl,
    offers: !hasPrice
      ? undefined
      : {
        "@type": "Offer",
        priceCurrency: "USD",
        price: numericPrice.toFixed(2),
        availability: availableQuantity > 0 && product.is_available_online === true
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
        url: canonicalUrl
      }
  };
  document.querySelector("#product-json-ld")?.remove();
  const schemaScript = document.createElement("script");
  schemaScript.id = "product-json-ld";
  schemaScript.type = "application/ld+json";
  schemaScript.textContent = JSON.stringify(schema);
  document.head.append(schemaScript);
}

function showRecentlyViewed(product) {
  const list = document.querySelector("#recent-records-list");
  const previous = window.WendellRecords.recent().filter(entry => entry.id !== product.id.toLowerCase());
  for (const entry of previous) {
    const row = document.createElement("li");
    const link = document.createElement("a");
    link.href = `product.html?id=${encodeURIComponent(entry.id)}`;
    link.textContent = entry.title;
    row.append(link);
    list.append(row);
  }
  document.querySelector("#recent-records").hidden = previous.length === 0;
  window.WendellRecords.remember(product);
}

async function loadProduct() {
  const productId = new URLSearchParams(window.location.search).get("id");
  if (!productId || !PRODUCT_ID_PATTERN.test(productId)) {
    statusElement.textContent = "No record was selected. Return to the inventory and choose a record.";
    return;
  }
  if (!window.supabaseClient) {
    statusElement.textContent = "Record details are unavailable right now. Please try again later or contact the shop.";
    return;
  }
  try {
    const { data, error } = await window.supabaseClient
      .from("inventory_items")
      .select("id, title, artist, description, price, quantity, reserved_quantity, condition, format, genre, image_url, additional_image_urls, is_available_online")
      .eq("id", productId)
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      statusElement.textContent = "This record could not be found. It may have been removed from the inventory.";
      return;
    }
    loadedProduct = data;
    showRecentlyViewed(data);
    document.querySelector("#product-wishlist-save").append(window.WendellRecords.button(data));

    updateProductMetadata(data);
    document.querySelector("#product-title").textContent = data.title || "Untitled record";
    document.querySelector("#product-artist").textContent = data.artist || "";
    const price = Number(data.price);
    const priceIsValid = data.price !== null && data.price !== "" &&
      Number.isFinite(price) && price >= 0.5;
    document.querySelector("#product-price").textContent = priceIsValid
      ? `$${price.toFixed(2)}`
      : "Price unavailable";
    document.querySelector("#product-condition").textContent = data.condition || "Not specified";
    document.querySelector("#product-genre").textContent = data.genre || "Not specified";
    document.querySelector("#product-format").textContent = data.format || "Not specified";
    const stockTotal = Number(data.quantity);
    const reservedQuantity = Number(data.reserved_quantity ?? 0);
    const stockIsValid = Number.isInteger(stockTotal) && stockTotal >= 0 &&
      Number.isInteger(reservedQuantity) && reservedQuantity >= 0 &&
      reservedQuantity <= stockTotal;
    const stock = stockIsValid ? stockTotal - reservedQuantity : 0;
    const isOnlineAvailable = data.is_available_online === true;
    document.querySelector("#product-stock").textContent = stockIsValid && stock > 0
      ? (isOnlineAvailable ? `${stock} in stock` : "In store only")
      : "Currently unavailable";
    document.querySelector("#product-description").textContent = data.description || "No description has been added for this record.";
    const image = document.querySelector("#product-image");
    image.alt = data.image_url
      ? `Cover art for ${data.title || "this record"}${data.artist ? ` by ${data.artist}` : ""}`
      : "Wendell Wax Records logo";
    const zoom = document.querySelector("#product-image-zoom");
    image.onload = () => { zoom.disabled = false; };
    image.onerror = () => {
      zoom.disabled = true;
      if (image.src !== PRODUCT_IMAGE_FALLBACK) {
        image.src = PRODUCT_IMAGE_FALLBACK;
        image.alt = "Wendell Wax Records logo";
      } else {
        image.hidden = true;
        image.parentElement.classList.add("product-detail-art-empty");
      }
    };
    const photos = [...new Set([data.image_url, ...(data.additional_image_urls || [])]
      .filter(Boolean).map(getProductImageUrl).filter(url => url !== PRODUCT_IMAGE_FALLBACK))];
    image.src = photos[0] || PRODUCT_IMAGE_FALLBACK;
    const options = document.querySelector("#product-image-options");
    options.hidden = photos.length < 2;
    if (photos.length >= 2) photos.forEach((src, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "record-action";
      button.textContent = `Photo ${index + 1}`;
      button.setAttribute("aria-pressed", String(index === 0));
      button.addEventListener("click", () => {
        options.querySelectorAll("button").forEach(option => option.setAttribute("aria-pressed", String(option === button)));
        zoom.disabled = true;
        image.hidden = false;
        image.parentElement.classList.remove("product-detail-art-empty");
        image.alt = `${data.title || "Record"} · photo ${index + 1}`;
        image.src = src;
      });
      options.append(button);
    });
    statusElement.hidden = true;
    detailElement.hidden = false;
    const share = document.querySelector("#product-copy-link");
    if (navigator.clipboard?.writeText) {
      share.hidden = false;
      share.addEventListener("click", async () => {
        const status = document.querySelector("#product-share-status");
        try {
          const link = new URL("product.html", window.location.href);
          link.searchParams.set("id", productId);
          await navigator.clipboard.writeText(link.href);
          status.textContent = "Record link copied.";
        } catch {
          status.textContent = "The link could not be copied. You can copy it from the address bar.";
        }
      });
    }
    const addButton = document.querySelector("#product-add-to-cart");
    const quantityInput = document.querySelector("#product-quantity");
    quantityInput.step = "1";
    quantityInput.max = String(Math.max(1, stockIsValid ? stock : 0));
    addButton.disabled = !stockIsValid || stock < 1 || !priceIsValid || !isOnlineAvailable;
    addButton.textContent = stockIsValid && stock > 0
      ? (isOnlineAvailable ? "Add to cart" : "In-store only")
      : "Currently unavailable";
    if (!isOnlineAvailable && stock > 0) {
      statusElement.textContent = "This record is available in store only.";
      statusElement.hidden = false;
    } else if (!priceIsValid) {
      statusElement.textContent = "Pricing for this record is unavailable. Please contact the store.";
      statusElement.hidden = false;
    }
    addButton.addEventListener("click", () => {
      const requestedQuantity = Number(quantityInput.value);
      if (!Number.isInteger(requestedQuantity) || requestedQuantity < 1) {
        statusElement.textContent = "Enter a whole-number quantity of at least one.";
        statusElement.hidden = false;
        quantityInput.focus();
        return;
      }
      const quantity = Math.min(stock, requestedQuantity);
      quantityInput.value = String(quantity);
      window.WendellCart.add({
        id: loadedProduct.id,
        title: loadedProduct.title,
        artist: loadedProduct.artist,
        price: loadedProduct.price,
        imageUrl: loadedProduct.image_url,
        maxQuantity: stock,
        quantity
      });
    });
  } catch (error) {
    console.error("Could not load product details:", error);
    statusElement.textContent = "Record details could not be loaded. Please try again later.";
  }
}

loadProduct();
