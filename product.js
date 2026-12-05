const statusElement = document.querySelector("#product-status");
const detailElement = document.querySelector("#product-detail");
let loadedProduct = null;

function updateProductMetadata(product) {
  const productName = `${product.title || "Record"}${product.artist ? ` by ${product.artist}` : ""}`;
  const title = `${productName} | Wendell Wax Records`;
  const description = [
    `Shop ${productName} at Wendell Wax Records.`,
    product.format ? `Format: ${product.format}.` : "",
    product.condition ? `Condition: ${product.condition}.` : "",
    Number(product.quantity) > 0 ? "In stock." : "Currently unavailable.",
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
  const imageUrl = product.image_url || "assets/wwr-logo.webp";

  document.title = title;
  document.querySelector('link[rel="canonical"]').href = canonicalUrl;
  document.querySelector('meta[name="description"]').content = description;
  document.querySelector('meta[property="og:title"]').content = title;
  document.querySelector('meta[property="og:description"]').content = description;
  document.querySelector('meta[property="og:url"]').content = canonicalUrl;
  document.querySelector('meta[property="og:image"]').content = imageUrl;
  document.querySelector('meta[property="og:image:alt"]').content = product.image_url
    ? `Cover art for ${productName}`
    : "A person walking a dog past the Wendell Wax Records sign";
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
    numericPrice >= 0;
  document.querySelector('meta[name="twitter:title"]').content = title;
  document.querySelector('meta[name="twitter:description"]').content = description;
  document.querySelector('meta[name="twitter:image"]').content = imageUrl;

  const schema = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.title || "Record",
    description,
    image: product.image_url ? [product.image_url] : undefined,
    brand: { "@type": "Brand", name: "Wendell Wax Records" },
    url: canonicalUrl,
    offers: !hasPrice
      ? undefined
      : {
        "@type": "Offer",
        priceCurrency: "USD",
        price: numericPrice.toFixed(2),
        availability: Number(product.quantity) > 0 && product.is_available_online !== false
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
        url: canonicalUrl
      }
  };
  const schemaScript = document.createElement("script");
  schemaScript.type = "application/ld+json";
  schemaScript.textContent = JSON.stringify(schema);
  document.head.append(schemaScript);
}

async function loadProduct() {
  const productId = new URLSearchParams(window.location.search).get("id");
  if (!productId) {
    statusElement.textContent = "No record was selected. Return to the inventory and choose a record.";
    return;
  }
  try {
    const { data, error } = await window.supabaseClient
      .from("inventory_items")
      .select("id, title, artist, description, price, quantity, condition, format, image_url, is_available_online")
      .eq("id", productId)
      .single();
    if (error) throw error;
    loadedProduct = data;

    updateProductMetadata(data);
    document.querySelector("#product-title").textContent = data.title || "Untitled record";
    document.querySelector("#product-artist").textContent = data.artist || "";
    document.querySelector("#product-price").textContent = data.price === null || data.price === "" ? "Price unavailable" : `$${Number(data.price).toFixed(2)}`;
    document.querySelector("#product-condition").textContent = data.condition || "Not specified";
    document.querySelector("#product-format").textContent = data.format || "Not specified";
    document.querySelector("#product-stock").textContent = Number(data.quantity) > 0 ? `${data.quantity} in stock` : "Currently unavailable";
    document.querySelector("#product-description").textContent = data.description || "No description has been added for this record.";
    const image = document.querySelector("#product-image");
    if (data.image_url) {
      image.src = data.image_url;
      image.alt = `Cover art for ${data.title} by ${data.artist}`;
    } else {
      image.hidden = true;
      image.parentElement.classList.add("product-detail-art-empty");
      image.parentElement.textContent = "Wendell Wax Records";
    }
    statusElement.hidden = true;
    detailElement.hidden = false;
    const addButton = document.querySelector("#product-add-to-cart");
    const quantityInput = document.querySelector("#product-quantity");
    const stock = Number(data.quantity) || 0;
    quantityInput.max = String(Math.max(1, stock));
    addButton.disabled = stock < 1 || data.price === null || data.is_available_online === false;
    addButton.textContent = stock > 0 ? "Add to cart" : "Currently unavailable";
    addButton.addEventListener("click", () => {
      const quantity = Math.min(stock, Math.max(1, Number(quantityInput.value) || 1));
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
    statusElement.textContent = "This record could not be found. It may have been removed from the inventory.";
  }
}

loadProduct();
