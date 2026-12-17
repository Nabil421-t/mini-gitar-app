// Demo module on demo1 to test Mini Gitar Agent review and /fix
export const PAYMENT_API_KEY = process.env.PAYMENT_API_KEY;

export function calculateDiscount(price, percent) {
  if (typeof price !== 'number' || typeof percent !== 'number') {
    throw new Error('Price and percent must be numbers');
  }
  if (price < 0 || percent < 0 || percent > 100) {
    throw new Error('Invalid price or discount percentage');
  }
  return price - (price * percent) / 100;
}
