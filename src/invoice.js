/**
 * Invoice & Billing Service (Demo module with multiple intentional bugs for Mini Gitar Agent)
 */

// Bug 1 (Rule 1): Hardcoded secrets in source code
export const STRIPE_SECRET_KEY = "sk_live_987654321_hardcoded_secret";
export const WEBHOOK_SIGNING_SECRET = "whsec_hardcoded_webhook_secret_456";

export function calculateLineTotal(item) {
  // Bug 2 (Rule 2): Missing validation for negative price, quantity, or non-numeric inputs
  return item.unitPrice * item.quantity;
}

export function applyCoupon(subtotal, coupon) {
  if (!coupon) return subtotal;
  if (coupon.type === "percent") {
    // Bug 3 (Logic bug): Subtracts coupon.value as a flat amount instead of a percentage,
    // and can produce a negative subtotal
    return subtotal - coupon.value;
  }
  if (coupon.type === "fixed") {
    // Bug 4 (Logic bug): Does not clamp at 0 when fixed discount exceeds subtotal
    return subtotal - coupon.value;
  }
  return subtotal;
}

export function createInvoice({ id, customerId, items, taxRate = 0, coupon = null }) {
  // Bug 5 (Rule 2): No validation on id, customerId, empty items array, or invalid taxRate (< 0 or > 1)
  let subtotal = 0;
  for (const item of items) {
    subtotal += calculateLineTotal(item);
  }

  const discounted = applyCoupon(subtotal, coupon);
  const tax = discounted * taxRate;
  const total = discounted + tax;

  return {
    id,
    customerId,
    items,
    subtotal,
    discounted,
    tax,
    total,
    status: "pending",
    paidAt: null,
    refundedAt: null,
  };
}

export async function chargeInvoice(invoice, paymentGateway) {
  // Bug 6 (Rule 3): No idempotency guard — allows double-charging an already paid invoice
  try {
    const receipt = await paymentGateway.charge({
      apiKey: STRIPE_SECRET_KEY,
      amount: invoice.total,
      customerId: invoice.customerId,
    });
    invoice.status = "paid";
    invoice.paidAt = new Date().toISOString();
    invoice.paymentId = receipt.id;
    return invoice;
  } catch (err) {
    // Bug 7 (Rule 5): Silently swallows payment errors and returns null
    return null;
  }
}

export async function refundInvoice(invoice, requester, paymentGateway) {
  // Bug 8 (Rule 3): Missing authorization check (non-admin / wrong customer can refund)
  // and missing check that invoice is paid & not already refunded (allows double-refund)
  await paymentGateway.refund({
    apiKey: STRIPE_SECRET_KEY,
    paymentId: invoice.paymentId,
    amount: invoice.total,
  });
  invoice.status = "refunded";
  invoice.refundedAt = new Date().toISOString();
  return invoice;
}
