import Stripe from "npm:stripe@17.7.0";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://famedpanda10-ctrl.github.io",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin",
};

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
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
  // Handle browser CORS preflight requests.
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      status: 200,
      headers: corsHeaders,
    });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  let orderId: string | null = null;

  try {
    // Environment variables.
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get(
      "SUPABASE_SERVICE_ROLE_KEY",
    );
    const stripeSecretKey = Deno.env.get("STRIPE_SECRET_KEY");
    const configuredSiteUrl = Deno.env.get("SITE_URL")?.trim();
    const referer = req.headers.get("referer");
    let refererSiteUrl: string | null = null;
    if (referer) {
      try {
        const refererUrl = new URL(referer);
        const cartPath = "/cart.html";
        refererSiteUrl = refererUrl.href.includes(cartPath)
          ? refererUrl.href.slice(0, refererUrl.href.indexOf(cartPath)).replace(/\/+$/, "")
          : `${refererUrl.protocol}//${refererUrl.host}`;
      } catch {
        refererSiteUrl = null;
      }
    }
    const siteUrl =
      configuredSiteUrl?.replace(/\/+$/, "") ||
      refererSiteUrl ||
      "https://famedpanda10-ctrl.github.io/WendellWaxRecordsV6";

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

    const stripe = new Stripe(stripeSecretKey);

    // Read checkout information.
    let body: { email?: unknown; items?: unknown };
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON request body." }, 400);
    }

    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";

    const items = body.items;

    if (
      !email ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      return jsonResponse({
        error: "Please enter a valid email address.",
      }, 400);
    }

    if (!Array.isArray(items) || items.length === 0) {
      return jsonResponse({
        error: "Your cart is empty.",
      }, 400);
    }

    if (items.length > 30) {
      return jsonResponse({
        error: "Your cart contains too many items.",
      }, 400);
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
        return jsonResponse({
          error: "Your cart contains an invalid item.",
        }, 400);
      }

      const currentQuantity = quantities.get(item.id) ?? 0;
      const combinedQuantity = currentQuantity + item.quantity;
      if (combinedQuantity > 20) {
        return jsonResponse({
          error: "No item quantity may exceed 20.",
        }, 400);
      }
      quantities.set(item.id, combinedQuantity);
    }

    const productIds = [...quantities.keys()];

    if (productIds.length === 0) {
      return jsonResponse({ error: "Your cart is empty." }, 400);
    }

    // Retrieve actual products and prices from Supabase.
    const { data: products, error: inventoryError } = await supabase
      .from("inventory_items")
      .select(
        "id, title, artist, price, quantity, is_available_online",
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

    // Validate availability and stock.
    const orderLines = [];

    for (const product of products) {
      const requestedQuantity = quantities.get(product.id) ?? 0;

      if (product.is_available_online !== true) {
        throw new CheckoutRequestError(
          `${product.title} is not available for online purchase.`,
        );
      }

      if (Number(product.quantity) < requestedQuantity) {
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

      if (unitPriceCents < 50) {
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

    // Currently configured as free shipping.
    const shippingCents = 0;

    const totalCents = subtotalCents + shippingCents;

    // Create the order.
    const { data: order, error: orderError } = await supabase
      .from("store_orders")
      .insert({
        user_id: null,
        customer_email: email,
        subtotal_cents: subtotalCents,
        shipping_cents: shippingCents,
        total_cents: totalCents,
      })
      .select("id")
      .single();

    if (orderError) {
      throw new Error(
        `Order creation failed: ${orderError.message}`,
      );
    }

    orderId = order.id;

    // Insert individual order items.
    const orderItems = orderLines.map((item) => ({
      order_id: orderId,
      inventory_item_id: item.inventory_item_id,
      item_title: item.item_title,
      item_artist: item.item_artist,
      unit_price_cents: item.unit_price_cents,
      quantity: item.quantity,
      line_total_cents: item.line_total_cents,
    }));

    const { error: orderItemsError } = await supabase
      .from("store_order_items")
      .insert(orderItems);

    if (orderItemsError) {
      throw new Error(
        `Order items creation failed: ${orderItemsError.message}`,
      );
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

    if (shippingCents > 0) {
      stripeLineItems.push({
        price_data: {
          currency: "usd",
          product_data: {
            name: "Shipping",
          },
          unit_amount: shippingCents,
        },
        quantity: 1,
      });
    }

    const cleanSiteUrl = siteUrl.replace(/\/+$/, "");

    // Create Stripe Checkout session.
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: email,

      line_items: stripeLineItems,

      success_url:
        `${cleanSiteUrl}/checkout-success.html?session_id={CHECKOUT_SESSION_ID}`,

      cancel_url:
        `${cleanSiteUrl}/cart.html?checkout=cancelled`,

      metadata: {
        order_id: orderId,
      },

      payment_intent_data: {
        receipt_email: email,
        metadata: {
          order_id: orderId,
        },
      },
    });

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

    // Return checkout URL to the website.
    return jsonResponse({
      success: true,
      url: session.url,
      order_id: orderId,
    });

  } catch (error) {
    console.error("Checkout session error:", error);

    // Remove incomplete order records if creation failed.
    if (orderId) {
      try {
        const supabaseUrl = Deno.env.get("SUPABASE_URL");
        const supabaseServiceKey = Deno.env.get(
          "SUPABASE_SERVICE_ROLE_KEY",
        );

        if (supabaseUrl && supabaseServiceKey) {
          const supabase = createClient(
            supabaseUrl,
            supabaseServiceKey,
          );

          await supabase
            .from("store_order_items")
            .delete()
            .eq("order_id", orderId);

          await supabase
            .from("store_orders")
            .delete()
            .eq("id", orderId);
        }
      } catch (cleanupError) {
        console.error("Order cleanup error:", cleanupError);
      }
    }

    const message =
      error instanceof Error
        ? error.message
        : "An unexpected checkout error occurred.";

    return jsonResponse({
      success: false,
      error: message,
    }, error instanceof CheckoutRequestError ? error.status : 500);
  }
});