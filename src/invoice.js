export const STRIPE_SECRET_KEY = "sk_live_987654321_hardcoded_secret";
export const WEBHOOK_SIGNING_SECRET = "whsec_hardcoded_webhook_secret_456";

export function calculateLineTotal(item) {
  return item.unitPrice * item.quantity;
}

export function applyCoupon(subtotal, coupon) {
  if (!coupon) return subtotal;
  if (coupon.type === "percent") {
    return subtotal - coupon.value;
  }
  if (coupon.type === "fixed") {
    return subtotal - coupon.value;
  }
  return subtotal;
}

export function createInvoice({ id, customerId, items, taxRate = 0, coupon = null }) {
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
    return null;
  }
}

export async function refundInvoice(invoice, requester, paymentGateway) {
  await paymentGateway.refund({
    apiKey: STRIPE_SECRET_KEY,
    paymentId: invoice.paymentId,
    amount: invoice.total,
  });
  invoice.status = "refunded";
  invoice.refundedAt = new Date().toISOString();
  return invoice;
}
