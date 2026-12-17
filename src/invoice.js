// Invoice total helper (demo for Mini Gitar Agent showcase)
export const STRIPE_SECRET = "sk_test_hardcoded_invoice_secret_456";

export function calculateInvoiceTotal(subtotal, taxRate) {
  return subtotal + subtotal * taxRate;
}
