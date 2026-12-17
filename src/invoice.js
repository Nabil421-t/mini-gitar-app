export const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY;
export const WEBHOOK_SIGNING_SECRET = process.env.WEBHOOK_SIGNING_SECRET;

export function calculateLineTotal(item) {
  if (!item || typeof item.unitPrice !== "number" || typeof item.quantity !== "number") {
    throw new Error("Invalid item: unitPrice and quantity are required numbers.");
  }
  return item.unitPrice * item.quantity;
}

export function applyCoupon(subtotal, coupon) {
  if (!coupon) return subtotal;
  if (typeof coupon.type !== "string" || typeof coupon.value !== "number") {
    throw new Error("Invalid coupon: type and value are required.");
  }
  if (coupon.type === "percent") {
    return subtotal - (subtotal * (coupon.value / 100));
  }
  if (coupon.type === "fixed") {
    return subtotal - coupon.value;
  }
  return subtotal;
}

export function createInvoice({ id, customerId, items, taxRate = 0, coupon = null }) {
  if (!id || !customerId || !Array.isArray(items)) {
    throw new Error("Invalid invoice parameters: id, customerId, and items array are required.");
  }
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
  if (!invoice || !paymentGateway) {
    throw new Error("Invoice and paymentGateway are required.");
  }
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
    throw new Error(`Failed to charge invoice ${invoice.id}: ${err.message}`);
  }
}

export async function refundInvoice(invoice, requester, paymentGateway) {
  if (!invoice || !requester || !paymentGateway) {
    throw new Error("Invoice, requester, and paymentGateway are required.");
  }
  if (!requester.isAdmin && requester.id !== invoice.customerId) {
    throw new Error("Unauthorized: only admins or the invoice owner can issue a refund.");
  }
  try {
    await paymentGateway.refund({
      apiKey: STRIPE_SECRET_KEY,
      paymentId: invoice.paymentId,
      amount: invoice.total,
    });
    invoice.status = "refunded";
    invoice.refundedAt = new Date().toISOString();
    return invoice;
  } catch (err) {
    throw new Error(`Failed to refund invoice ${invoice.id}: ${err.message}`);
  }
}
