const list = document.querySelector("#cart-page-list");
const subtotal = document.querySelector("#cart-page-subtotal");
const checkoutForm = document.querySelector("#cart-checkout-form");
const checkoutButton = document.querySelector("#cart-checkout-button");
const checkoutStatus = document.querySelector("#cart-checkout-status");
const emailInput = document.querySelector("#cart-email");

let checkoutInProgress = false;

function renderCartPage() {
  const items = window.WendellCart.getItems();

  list.replaceChildren();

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

      const actions = document.createElement("div");
      actions.className = "cart-page-item-actions";

      const label = document.createElement("label");
      label.textContent = "Qty ";

      const quantity = document.createElement("input");
      quantity.type = "number";
      quantity.min = "1";
      quantity.max = String(item.maxQuantity);
      quantity.value = String(item.quantity);
      quantity.dataset.cartPageQuantity = item.id;

      label.append(quantity);

      const total = document.createElement("strong");
      total.textContent = `$${(item.price * item.quantity).toFixed(2)}`;

      const remove = document.createElement("button");
      remove.type = "button";
      remove.dataset.cartPageRemove = item.id;
      remove.textContent = "Remove";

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
    items.length === 0 || checkoutInProgress;
}

list.addEventListener("change", event => {
  const input = event.target.closest("[data-cart-page-quantity]");

  if (input) {
    window.WendellCart.setQuantity(
      input.dataset.cartPageQuantity,
      Number(input.value)
    );
  }
});

list.addEventListener("click", event => {
  const remove = event.target.closest("[data-cart-page-remove]");

  if (remove) {
    window.WendellCart.remove(remove.dataset.cartPageRemove);
  }
});

window.addEventListener("wendell-cart-updated", renderCartPage);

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
      const message = await getCheckoutError(error);

      throw new Error(
        message || "The checkout service returned an error."
      );
    }

    if (!data?.url) {
      throw new Error("Checkout did not return a redirect URL.");
    }

    console.info(
      `Total checkout preparation: ${
        (performance.now() - startedAt).toFixed(0)
      } ms`
    );

    checkoutStatus.textContent = "Redirecting to secure payment...";

    window.location.replace(data.url);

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

    checkoutButton.disabled = false;
    checkoutButton.textContent = "Continue to checkout";

  } finally {
    clearTimeout(timeout);
  }
});

renderCartPage();