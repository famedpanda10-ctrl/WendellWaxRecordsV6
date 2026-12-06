import Stripe from "npm:stripe@17.7.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import { readCheckoutBody } from "../_shared/checkout-body.mjs";

function configuredSiteUrl() {
  const rawUrl = Deno.env.get("SITE_URL")?.trim();
  if (!rawUrl) throw new Error("SITE_URL must be configured.");

  const url = new URL(rawUrl);
  const isLocalDevelopment = ["localhost", "127.0.0.1"].includes(url.hostname);
  if ((url.protocol !== "https:" && !isLocalDevelopment) ||
      url.username || url.password || url.search || url.hash) {
    throw new Error("SITE_URL must be a trusted HTTPS site URL.");
  }
  return url.toString().replace(/\/+$/, "");
}

function getAllowedOrigins() {
  const values = [
    Deno.env.get("SITE_URL") || "",
    ...(Deno.env.get("ALLOWED_ORIGINS") || "").split(","),
  ];
  return new Set(values.flatMap(value => {
    try {
      const url = new URL(value.trim());
      const isLocalDevelopment = ["localhost", "127.0.0.1"].includes(url.hostname);
      if ((url.protocol !== "https:" && !isLocalDevelopment) ||
          url.username || url.password) return [];
      return [url.origin];
    } catch {
      return [];
    }
  }));
}

function corsHeaders(origin?: string) {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, idempotency-key",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (origin) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function jsonResponse(data: unknown, status = 200, origin?: string) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders(origin),
      "Content-Type": "application/json",
    },
  });
}

class CheckoutRequestError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
  }
}

Deno.serve(async (req: Request) => {
  const requestOrigin = req.headers.get("origin") || undefined;
  const allowedOrigins = getAllowedOrigins();
  const corsOrigin = requestOrigin && allowedOrigins.has(requestOrigin)
    ? requestOrigin
    : undefined;

  if (requestOrigin && !corsOrigin) {
    return new Response("Origin not allowed.", {
      status: 403,
      headers: { "Vary": "Origin" },
    });
  }

  // Handle browser CORS preflight requests.
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      status: 200,
      headers: corsHeaders(corsOrigin),
    });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405, corsOrigin);
  }
  const respond = (data: unknown, status = 200) =>
    jsonResponse(data, status, corsOrigin);

  const parsed = await readCheckoutBody(req);
  if ("error" in parsed) {
    return respond({ error: parsed.error }, parsed.status);
  }
  const body: { email?: unknown; items?: unknown; idempotency_key?: unknown } = parsed.body;
  let orderId: string | null = null;

  try {
    // Environment variables.
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get(
      "SUPABASE_SERVICE_ROLE_KEY",
    );
    const stripeSecretKey = Deno.env.get("STRIPE_SECRET_KEY");
    const siteUrl = configuredSiteUrl();

    if (
      !supabaseUrl ||
      !supabaseServiceKey ||
      !stripeSecretKey
    ) {
      throw new Error(
        "Missing required environment variables. Check Supabase secrets.",
      );
    }

    // Initialize Supabase and Stripe.
    const supabase = createClient(
      supabaseUrl,
      supabaseServiceKey,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      },
    );

    const stripe = new Stripe(stripeSecretKey, { httpClient: Stripe.createFetchHttpClient() });

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return respond({ error: "Invalid JSON request body." }, 400);
    }

    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";

    const items = body.items;

    if (
      !email ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      return respond({
        error: "Please enter a valid email address.",
      }, 400);
    }

    if (!Array.isArray(items) || items.length === 0) {
      return respond({
        error: "Your cart is empty.",
      }, 400);
    }

    if (items.length > 30) {
      return respond({
        error: "Your cart contains too many items.",
      }, 400);
    }

    const idempotencyKey = body.idempotency_key;
    if (typeof idempotencyKey !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
      return respond({ error: "Please refresh your cart and try again." }, 400);
    }

    // Validate cart items.
    const quantities = new Map<string, number>();

    for (const item of items) {
      if (
        !item ||
        typeof item.id !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.id) ||
        !Number.isInteger(item.quantity) ||
        item.quantity < 1 ||
        item.quantity > 20
      ) {
        return respond({
          error: "Your cart contains an invalid item.",
        }, 400);
      }

      const itemId = item.id.toLowerCase();
      const currentQuantity = quantities.get(itemId) ?? 0;
      const combinedQuantity = currentQuantity + item.quantity;
      if (combinedQuantity > 20) {
        return respond({
          error: "No item quantity may exceed 20.",
        }, 400);
      }
      quantities.set(itemId, combinedQuantity);
    }

    const productIds = [...quantities.keys()].sort();

    if (productIds.length === 0) {
      return respond({ error: "Your cart is empty." }, 400);
    }

    const { data: existingOrder, error: existingOrderError } = await supabase
      .from("store_orders")
      .select("id,status,customer_email,stripe_checkout_session_id,reservation_expires_at")
      .eq("checkout_idempotency_key", idempotencyKey.toLowerCase())
      .maybeSingle();
    if (existingOrderError) {
      throw new Error(`Checkout request lookup failed: ${existingOrderError.message}`);
    }
    if (existingOrder?.status === "payment_failed" || existingOrder?.status === "cancelled") {
      throw new CheckoutRequestError("This checkout attempt has ended. Try again to start a new checkout.", 410);
    }
    if (existingOrder && existingOrder.status !== "pending") {
      throw new CheckoutRequestError(
        "This checkout attempt has ended. Refresh your cart to start again.",
      );
    }

    let orderLines;
    let reservationExpiresAt = new Date(Date.now() + 35 * 60 * 1000);

    if (existingOrder) {
      if (existingOrder.customer_email !== email) {
        throw new CheckoutRequestError("This checkout request does not match your current cart.");
      }
      orderId = existingOrder.id;
      const { data: existingItems, error: existingItemsError } = await supabase
        .from("store_order_items")
        .select("inventory_item_id,item_title,item_artist,unit_price_cents,quantity,line_total_cents")
        .eq("order_id", orderId)
        .order("inventory_item_id");
      if (existingItemsError) {
        throw new Error(`Checkout items lookup failed: ${existingItemsError.message}`);
      }
      if (existingItems?.length !== quantities.size ||
          !existingItems.every(item => quantities.get(item.inventory_item_id) === item.quantity)) {
        throw new CheckoutRequestError("This checkout request does not match your current cart.");
      }
      orderLines = existingItems;
      if (existingOrder.stripe_checkout_session_id) {
        const session = await stripe.checkout.sessions.retrieve(existingOrder.stripe_checkout_session_id);
        if (session.status === "open" && session.url) {
          return respond({ success: true, url: session.url, order_id: orderId });
        }
        throw new CheckoutRequestError(
          "This checkout session is no longer available.",
          session.status === "expired" ? 410 : 409,
        );
      }

      reservationExpiresAt = new Date(existingOrder.reservation_expires_at);
      if (!Number.isFinite(reservationExpiresAt.getTime()) ||
          reservationExpiresAt.getTime() <= Date.now()) {
        throw new CheckoutRequestError("This checkout attempt has expired. Try again to start a new checkout.", 410);
      }
    } else {
      // Retrieve actual products and prices from Supabase.
      const { data: products, error: inventoryError } = await supabase
        .from("inventory_items")
        .select(
          "id, title, artist, price, quantity, reserved_quantity, is_available_online",
        )
        .in("id", productIds);

      if (inventoryError) {
        throw new Error(
          `Inventory lookup failed: ${inventoryError.message}`,
        );
      }

      if (!products || products.length !== productIds.length) {
        throw new CheckoutRequestError(
          "One or more products in your cart no longer exist.",
        );
      }
      products.sort((left, right) =>
        productIds.indexOf(left.id) - productIds.indexOf(right.id)
      );

      // Validate availability and stock.
      orderLines = [];

      for (const product of products) {
        const requestedQuantity = quantities.get(product.id) ?? 0;

        if (product.is_available_online !== true) {
          throw new CheckoutRequestError(
            `${product.title} is not available for online purchase.`,
          );
        }

        const stock = Number(product.quantity);
        const reservedQuantity = Number(product.reserved_quantity);
        if (!Number.isInteger(stock) || stock < 0 ||
            !Number.isInteger(reservedQuantity) || reservedQuantity < 0 ||
            stock - reservedQuantity < requestedQuantity) {
          throw new CheckoutRequestError(
            `Insufficient stock for ${product.title}.`,
          );
        }

        const price = Number(product.price);

        if (!Number.isFinite(price) || price <= 0) {
          throw new CheckoutRequestError(
            `Invalid price for ${product.title}.`,
          );
        }

        const unitPriceCents = Math.round(price * 100);

        if (unitPriceCents < 50 || unitPriceCents > 99_999_999) {
          throw new CheckoutRequestError(
            `Invalid price for ${product.title}.`,
          );
        }

        orderLines.push({
          inventory_item_id: product.id,
          item_title: product.title,
          item_artist: product.artist ?? "",
          unit_price_cents: unitPriceCents,
          quantity: requestedQuantity,
          line_total_cents: unitPriceCents * requestedQuantity,
        });
      }

      // Calculate order totals.
      const subtotalCents = orderLines.reduce(
        (total, item) => total + item.line_total_cents,
        0,
      );
      if (!Number.isSafeInteger(subtotalCents) || subtotalCents > 99_999_999) {
        throw new CheckoutRequestError("Your cart total exceeds the checkout limit.", 400);
      }

      const { data: newOrderId, error: orderError } = await supabase.rpc(
        "create_reserved_store_order",
        {
          p_email: email,
          p_idempotency_key: idempotencyKey.toLowerCase(),
          p_subtotal_cents: subtotalCents,
          p_expires_at: reservationExpiresAt.toISOString(),
          p_items: orderLines,
        },
      );
      if (orderError) {
        if (orderError.code === "23505") {
          throw new CheckoutRequestError("Your checkout request is already being prepared. Please wait a moment and try again.");
        }
        if (orderError.message.includes("Insufficient inventory")) {
          throw new CheckoutRequestError("Some items are no longer available in the requested quantity.");
        }
        if (orderError.message.includes("not available online")) {
          throw new CheckoutRequestError("One or more items are no longer available for online purchase.");
        }
        throw new Error(`Order creation failed: ${orderError.message}`);
      }
      orderId = newOrderId;
    }

    // Build Stripe checkout line items.
    const stripeLineItems: Stripe.Checkout.SessionCreateParams.LineItem[] =
      orderLines.map((item) => ({
        price_data: {
          currency: "usd",
          product_data: {
            name: item.item_title,
            description: item.item_artist || undefined,
          },
          unit_amount: item.unit_price_cents,
        },
        quantity: item.quantity,
      }));

    const cleanSiteUrl = siteUrl.replace(/\/+$/, "");
    const successUrl =
      `${cleanSiteUrl}/checkout-success.html?session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${cleanSiteUrl}/cart.html?checkout=cancelled`;
    if (![successUrl, cancelUrl].every(url =>
      allowedOrigins.has(new URL(url.replace("{CHECKOUT_SESSION_ID}", "session")).origin)
    )) {
      throw new Error("Checkout redirect URLs are not in the configured origin allowlist.");
    }

    // Create Stripe Checkout session.
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: email,

      line_items: stripeLineItems,

      success_url: successUrl,
      cancel_url: cancelUrl,
      expires_at: Math.floor(reservationExpiresAt.getTime() / 1000),

      metadata: {
        order_id: orderId,
      },

      payment_intent_data: {
        receipt_email: email,
        metadata: {
          order_id: orderId,
        },
      },
    }, { idempotencyKey: idempotencyKey.toLowerCase() });

    if (!session.url) {
      throw new Error(
        "Stripe did not return a checkout URL.",
      );
    }
    // Save Stripe session ID.
    const { error: updateError } = await supabase
      .from("store_orders")
      .update({
        stripe_checkout_session_id: session.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", orderId);

    if (updateError) {
      throw new Error(
        `Order update failed: ${updateError.message}`,
      );
    }

    const { error: reservationSessionError } = await supabase
      .from("store_order_reservations")
      .update({ stripe_checkout_session_id: session.id, updated_at: new Date().toISOString() })
      .eq("order_id", orderId)
      .eq("status", "reserved");
    if (reservationSessionError) {
      throw new Error(
        `Reservation session update failed: ${reservationSessionError.message}`,
      );
    }

    // Return checkout URL to the website.
    return respond({
      success: true,
      url: session.url,
      order_id: orderId,
    });

  } catch (error) {
    console.error("Checkout session failed:", {
      orderId,
      message: error instanceof Error ? error.message : "Unknown error",
    });

    const message = error instanceof CheckoutRequestError
      ? error.message
      : "Checkout could not be started. Please try again.";
    return respond({
      success: false,
      error: message,
    }, error instanceof CheckoutRequestError ? error.status : 500);
  }
});
