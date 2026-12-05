import Stripe from "npm:stripe@17.7.0";
import { createClient } from "npm:@supabase/supabase-js@2";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!);
const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET")!;
const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const signature = req.headers.get("stripe-signature");
  if (!signature) return new Response("Missing Stripe signature", { status: 400 });

  let event: Stripe.Event;
  try {
    const rawBody = await req.text();
    event = await stripe.webhooks.constructEventAsync(rawBody, signature, webhookSecret);
  } catch (error) {
    console.error("Invalid Stripe webhook signature:", error instanceof Error ? error.message : "Unknown error");
    return new Response("Invalid signature", { status: 400 });
  }

  try {
    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status !== "paid") return new Response("Payment not completed", { status: 200 });
      if (session.mode !== "payment" ||
          typeof session.amount_total !== "number" ||
          typeof session.currency !== "string") {
        throw new Error("Paid checkout session is missing required payment details.");
      }
      const orderId = session.metadata?.order_id;
      if (!orderId) throw new Error("Checkout session is missing order_id metadata.");

      const shipping = session.shipping_details;
      const { error } = await db.rpc("complete_paid_store_order_v2", {
        p_order_id: orderId,
        p_checkout_session_id: session.id,
        p_payment_intent_id: typeof session.payment_intent === "string" ? session.payment_intent : null,
        p_amount_total_cents: session.amount_total,
        p_currency: session.currency,
        p_shipping_name: shipping?.name ?? null,
        p_shipping_address: shipping?.address ?? null,
      });
      if (error) throw error;
    }

    if (event.type === "checkout.session.expired" || event.type === "checkout.session.async_payment_failed") {
      const session = event.data.object as Stripe.Checkout.Session;
      const orderId = session.metadata?.order_id;
      if (orderId) {
        const { error } = await db.rpc("release_store_order_reservation", {
          p_order_id: orderId,
          p_checkout_session_id: session.id,
          p_new_status: "payment_failed",
        });
        if (error) throw error;
      }
    }

    return new Response(JSON.stringify({ received: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Stripe webhook processing failed:", {
      eventId: event.id,
      eventType: event.type,
      message: error instanceof Error ? error.message : "Unknown error",
    });
    return new Response("Webhook processing failed", { status: 500 });
  }
});
