// Demo module on demo1 to test Mini Gitar Agent review and /fix
export const PAYMENT_API_KEY = "sk_live_hardcoded_demo_key_999";

export function calculateDiscount(price, percent) {
  // Intentional bug: no validation for negative price or percent > 100
  return price - (price * percent) / 100;
}
