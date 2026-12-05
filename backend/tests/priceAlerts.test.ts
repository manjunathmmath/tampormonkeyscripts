import { describe, expect, it } from 'vitest';
import { PriceAlertService } from '../src/marketdata/priceAlerts.js';
import type { KeyValueStore } from '../src/store/fileStore.js';

const mem = (): KeyValueStore => {
  const m = new Map<string, unknown>();
  return { get: <T,>(k: string) => m.get(k) as T | undefined, set: (k, v) => void m.set(k, v), delete: (k) => void m.delete(k) };
};

describe('price alerts', () => {
  const make = () => {
    const s = { price: 100 as number | null, open: true, raised: [] as string[] };
    const svc = new PriceAlertService({ store: mem(), names: () => ['ABC'], ltp: () => s.price, open: () => s.open, follow: () => undefined, raise: (a) => void s.raised.push(a.title) });
    return { s, svc };
  };

  it('fires once when the level is reached, and only in market hours', () => {
    const { s, svc } = make();
    svc.add({ name: 'abc', op: 'above', price: 105 });
    expect(svc.tick()).toBe(0);
    s.price = 106;
    s.open = false;
    expect(svc.tick()).toBe(0);
    s.open = true;
    expect(svc.tick()).toBe(1);
    expect(svc.tick()).toBe(0);
    expect(s.raised).toEqual(['PRICE ALERT: ABC above 105']);
  });

  it('does not fire without a live price', () => {
    const { s, svc } = make();
    svc.add({ name: 'ABC', op: 'below', price: 90 });
    s.price = null;
    expect(svc.tick()).toBe(0);
  });

  it('refuses a level already passed, an unknown name or a bad price', () => {
    const { svc } = make();
    expect(() => svc.add({ name: 'ABC', op: 'above', price: 90 })).toThrow('already');
    expect(() => svc.add({ name: 'ZZZ', op: 'above', price: 200 })).toThrow('no live price');
    expect(() => svc.add({ name: 'ABC', op: 'above', price: 'x' })).toThrow('number');
  });
});
