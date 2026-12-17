import { describe, it, expect, vi } from 'vitest';
import { calculateLineTotal, applyCoupon, createInvoice, chargeInvoice, refundInvoice } from './invoice.js';

describe('invoice module', () => {
  describe('calculateLineTotal', () => {
    it('calculates correct total for valid item', () => {
      expect(calculateLineTotal({ unitPrice: 10, quantity: 3 })).toBe(30);
    });

    it('throws error for invalid item', () => {
      expect(() => calculateLineTotal(null)).toThrow();
      expect(() => calculateLineTotal({ unitPrice: '10', quantity: 3 })).toThrow();
    });
  });

  describe('applyCoupon', () => {
    it('returns subtotal if no coupon', () => {
      expect(applyCoupon(100, null)).toBe(100);
    });

    it('applies percent discount correctly', () => {
      expect(applyCoupon(100, { type: 'percent', value: 20 })).toBe(80);
    });

    it('applies fixed discount correctly', () => {
      expect(applyCoupon(100, { type: 'fixed', value: 15 })).toBe(85);
    });

    it('throws error for invalid coupon', () => {
      expect(() => applyCoupon(100, { type: 'percent', value: '20' })).toThrow();
    });

    it('throws error for unsupported coupon type', () => {
      expect(() => applyCoupon(100, { type: 'unknown', value: 10 })).toThrow();
    });
  });

  describe('createInvoice', () => {
    it('creates an invoice correctly with tax and coupons', () => {
      const invoice = createInvoice({
        id: 'inv_1',
        customerId: 'cust_1',
        items: [{ unitPrice: 50, quantity: 2 }],
        taxRate: 0.1,
        coupon: { type: 'fixed', value: 10 },
      });

      expect(invoice.subtotal).toBe(100);
      expect(invoice.discounted).toBe(90);
      expect(invoice.tax).toBe(9);
      expect(invoice.total).toBe(99);
      expect(invoice.status).toBe('pending');
    });

    it('throws error for missing parameters', () => {
      expect(() => createInvoice({ customerId: 'cust_1', items: [] })).toThrow();
    });
  });

  describe('chargeInvoice', () => {
    it('successfully charges an invoice', async () => {
      const invoice = createInvoice({
        id: 'inv_1',
        customerId: 'cust_1',
        items: [{ unitPrice: 10, quantity: 1 }],
      });
      const gateway = {
        charge: vi.fn().mockResolvedValue({ id: 'ch_123' }),
      };

      const charged = await chargeInvoice(invoice, gateway);
      expect(charged.status).toBe('paid');
      expect(charged.paymentId).toBe('ch_123');
      expect(gateway.charge).toHaveBeenCalledTimes(1);
    });

    it('handles gateway failure', async () => {
      const invoice = createInvoice({
        id: 'inv_1',
        customerId: 'cust_1',
        items: [{ unitPrice: 10, quantity: 1 }],
      });
      const gateway = {
        charge: vi.fn().mockRejectedValue(new Error('Card declined')),
      };

      await expect(chargeInvoice(invoice, gateway)).rejects.toThrow('Failed to charge invoice inv_1: Card declined');
    });
  });

  describe('refundInvoice', () => {
    it('allows admin to refund', async () => {
      const invoice = createInvoice({
        id: 'inv_1',
        customerId: 'cust_1',
        items: [{ unitPrice: 10, quantity: 1 }],
      });
      invoice.paymentId = 'ch_123';
      invoice.status = 'paid';

      const gateway = {
        refund: vi.fn().mockResolvedValue({ id: 're_123' }),
      };

      const refunded = await refundInvoice(invoice, { id: 'admin_1', isAdmin: true }, gateway);
      expect(refunded.status).toBe('refunded');
      expect(gateway.refund).toHaveBeenCalledTimes(1);
    });

    it('denies non-admin non-owner from refunding', async () => {
      const invoice = createInvoice({
        id: 'inv_1',
        customerId: 'cust_1',
        items: [{ unitPrice: 10, quantity: 1 }],
      });
      const gateway = { refund: vi.fn() };

      await expect(refundInvoice(invoice, { id: 'cust_2', isAdmin: false }, gateway)).rejects.toThrow('Unauthorized');
    });
  });
});
