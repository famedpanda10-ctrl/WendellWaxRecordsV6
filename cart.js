const list = document.querySelector("#cart-page-list");
const subtotal = document.querySelector("#cart-page-subtotal");
const checkoutForm = document.querySelector("#cart-checkout-form");
const checkoutButton = document.querySelector("#cart-checkout-button");
const checkoutStatus = document.querySelector("#cart-checkout-status");
const emailInput = document.querySelector("#cart-email");
const stripeEnabled = window.wendellShopConfig?.stripeCheckoutEnabled === true;
const checkoutAvailable = stripeEnabled && Boolean(window.supabaseClient);
const checkoutUnavailableMessage = stripeEnabled
  ? "Online checkout is unavailable right now. Please try again later."
  : "Stripe checkout is being set up. Contact the shop to ask about a record.";

document.querySelector("#cart-email-field").hidden = !checkoutAvailable;
document.querySelector("#cart-payment-note").hidden = !checkoutAvailable;
emailInput.disabled = !checkoutAvailable;
checkoutStatus.textContent = checkoutAvailable ? "" : checkoutUnavailableMessage;


let checkoutInProgress = false;
let checkoutFingerprint = "";
let checkoutIdempotencyKey = "";

function createCheckoutIdempotencyKey() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${
    (8 + (parseInt(hex[16], 16) % 4)).toString(16)
  }${hex.slice(17, 20)}-${hex.slice(20)}`;
}

function getCheckoutIdempotencyKey(items, email) {
  const fingerprint = JSON.stringify({
    email: email.trim().toLowerCase(),
    items: items.map(item => ({ id: item.id, quantity: item.quantity }))
  });
  if (fingerprint === checkoutFingerprint && checkoutIdempotencyKey) {
    return checkoutIdempotencyKey;
  }

  checkoutFingerprint = fingerprint;
  try {
    const stored = JSON.parse(sessionStorage.getItem("wendell-checkout-request") || "null");
    if (stored?.fingerprint === fingerprint && /^[0-9a-f-]{36}$/i.test(stored.key)) {
      checkoutIdempotencyKey = stored.key;
      return checkoutIdempotencyKey;
    }
  } catch (error) {
    console.warn("Could not read the saved checkout request key:", error);
  }

  checkoutIdempotencyKey = createCheckoutIdempotencyKey();
  try {
    sessionStorage.setItem("wendell-checkout-request", JSON.stringify({
      fingerprint,
      key: checkoutIdempotencyKey
    }));
  } catch (error) {
    console.warn("Could not save the checkout request key:", error);
  }
  return checkoutIdempotencyKey;
}

function clearCheckoutAttempt() {
  checkoutFingerprint = "";
  checkoutIdempotencyKey = "";
  try {
    sessionStorage.removeItem("wendell-checkout-request");
  } catch (error) {
    console.warn("Could not clear the saved checkout request key:", error);
  }
}

function renderCartPage() {
  const items = window.WendellCart.getItems();

  list.replaceChildren();
  list.setAttribute("aria-live", "polite");

  if (!items.length) {
    list.innerHTML = `
      <div class="cart-page-empty">
        <p>Your cart is empty.</p>
        <a class="cart-checkout-link" href="inventory.html">
          Browse inventory
        </a>
      </div>`;
  } else {
    items.forEach(item => {
      const row = document.createElement("article");
      row.className = "cart-page-item";

      const image = document.createElement("img");
      if (item.imageUrl) {
        image.src = item.imageUrl;
        image.alt = "";
        image.loading = "lazy";
        image.decoding = "async";
      }

      const copy = document.createElement("div");
      copy.className = "cart-page-item-copy";

      const title = document.createElement("strong");
      title.textContent = item.title;

      const artist = document.createElement("span");
      artist.textContent = item.artist || "";

      const price = document.createElement("span");
      price.textContent = `$${item.price.toFixed(2)} each`;

      copy.append(title, artist, price);
      if (item.availabilityMessage) {
        const availability = document.createElement("span");
        availability.className = "cart-item-availability";
        availability.textContent = item.availabilityMessage;
        copy.append(availability);
      }

      const actions = document.createElement("div");
      actions.className = "cart-page-item-actions";

      const label = document.createElement("label");
      label.textContent = "Qty ";

      const quantity = document.createElement("input");
      quantity.type = "number";
      quantity.min = "1";
      quantity.step = "1";
      quantity.max = String(item.maxQuantity);
      quantity.value = String(item.quantity);
      quantity.dataset.cartPageQuantity = item.id;
      quantity.setAttribute("aria-label", `Quantity for ${item.title}`);

      label.append(quantity);

      const total = document.createElement("strong");
      total.textContent = `$${(item.price * item.quantity).toFixed(2)}`;

      const remove = document.createElement("button");
      remove.type = "button";
      remove.dataset.cartPageRemove = item.id;
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", `Remove ${item.title} from cart`);

      actions.append(label, total, remove);

      if (item.imageUrl) {
        row.append(image);
      } else {
        const placeholder = document.createElement("div");
        placeholder.className = "cart-page-item-placeholder";
        row.append(placeholder);
      }

      row.append(copy, actions);
      list.append(row);
    });
  }

  subtotal.textContent =
    `$${window.WendellCart.subtotal().toFixed(2)}`;

  checkoutButton.disabled =
    items.length === 0 ||
    !checkoutAvailable ||
    checkoutInProgress;
  if (!checkoutAvailable) {
    checkoutStatus.textContent = checkoutUnavailableMessage;
  }
}

list.addEventListener("change", event => {
  const input = event.target.closest("[data-cart-page-quantity]");

  if (input) {
    const updated = window.WendellCart.setQuantity(
      input.dataset.cartPageQuantity,
      Number(input.value)
    );
    if (!updated) renderCartPage();
  }
});

list.addEventListener("click", event => {
  const remove = event.target.closest("[data-cart-page-remove]");

  if (remove) {
    window.WendellCart.remove(remove.dataset.cartPageRemove);
  }
});

window.addEventListener("wendell-cart-updated", renderCartPage);
window.addEventListener("wendell-cart-error", event => {
  if (checkoutAvailable) checkoutStatus.textContent = event.detail.message;
});

async function getCheckoutError(error) {
  if (error?.context && typeof error.context.clone === "function") {
    try {
      const response = error.context.clone();
      const body = await response.json();

      if (body?.error) return body.error;
    } catch {}
  }

  if (
    typeof error?.message === "string" &&
    error.message !== "Edge Function returned a non-2xx status code"
  ) {
    return error.message;
  }

  return "";
}

checkoutForm.addEventListener("submit", async event => {
  event.preventDefault();

  if (checkoutInProgress) return;

  const items = window.WendellCart.getItems();

  if (!items.length) return;

  if (!checkoutForm.reportValidity()) return;

  if (!checkoutAvailable) {
    checkoutStatus.textContent = checkoutUnavailableMessage;
    return;
  }

  checkoutInProgress = true;

  checkoutButton.disabled = true;
  checkoutButton.textContent = "Preparing Checkout...";
  checkoutStatus.textContent = "Connecting securely to Stripe...";

  const startedAt = performance.now();
  const controller = new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, 30000);

  try {
    const requestStartedAt = performance.now();

    const { data, error } =
      await window.supabaseClient.functions.invoke(
        "create-checkout-session",
        {
          body: {
            email: emailInput.value.trim(),
            idempotency_key: getCheckoutIdempotencyKey(items, emailInput.value),
            items: items.map(item => ({
              id: item.id,
              quantity: item.quantity
            }))
          },
          signal: controller.signal
        }
      );

    const requestFinishedAt = performance.now();

    console.info(
      `Checkout API response: ${
        (requestFinishedAt - requestStartedAt).toFixed(0)
      } ms`
    );

    if (error) {
      if (error.context?.status === 410) clearCheckoutAttempt();
      const message = await getCheckoutError(error);

      throw new Error(
        message || "The checkout service returned an error."
      );
    }

    if (!data?.url) {
      throw new Error("Checkout did not return a redirect URL.");
    }
    const checkoutUrl = new URL(data.url);
    if (checkoutUrl.protocol !== "https:" ||
        !["checkout.stripe.com", "buy.stripe.com"].includes(checkoutUrl.hostname)) {
      throw new Error("Checkout returned an untrusted payment URL.");
    }

    console.info(
      `Total checkout preparation: ${
        (performance.now() - startedAt).toFixed(0)
      } ms`
    );

    checkoutStatus.textContent = "Redirecting to secure payment...";

    window.location.replace(checkoutUrl.href);

  } catch (error) {
    console.error("Could not start checkout:", error);

    if (error.name === "AbortError") {
      checkoutStatus.textContent =
        "Checkout is taking too long. Please try again.";
    } else {
      checkoutStatus.textContent =
        error.message ||
        "Checkout could not be started. Please try again.";
    }

    checkoutInProgress = false;

    renderCartPage();
    checkoutButton.textContent = "Continue to checkout";

  } finally {
    clearTimeout(timeout);
  }
});

renderCartPage();
if (new URLSearchParams(window.location.search).get("checkout") === "cancelled") {
  checkoutStatus.textContent = checkoutAvailable
    ? "You returned from checkout. Your cart is still saved, and you can continue when you’re ready."
    : `Your cart is still saved. ${checkoutUnavailableMessage}`;
}
