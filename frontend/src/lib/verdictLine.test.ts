import { describe, expect, it } from 'vitest';
import { verdictLine } from './verdictLine';

const plan = { long: false, entryPx: 100, stop: 110, t1: { price: 70 } };
const gates = { call: 'SHORT', headline: 'SHORT — OI wall entry at 123000' };

describe('verdict line', () => {
  it('says the side and no price', () => {
    expect(verdictLine({ gates, plan, voting: 4 })).toEqual({ act: 'SHORT', text: 'SHORT' });
  });
  it('is no trade on a poor plan or too few signal groups', () => {
    expect(verdictLine({ gates, plan: { ...plan, t1: { price: 95 } }, voting: 4 })?.act).toBe('NO TRADE');
    expect(verdictLine({ gates, plan, voting: 1 })?.text).toBe('NO TRADE · only 1 signal group with data');
    expect(verdictLine({ gates, plan: null, voting: 4 })?.act).toBe('NO TRADE');
  });
  it('waits when the gates wait or point the other way', () => {
    expect(verdictLine({ gates: { call: 'WAIT', headline: 'WAIT — SHORT signals, but price is moving against it' }, plan, voting: 4 })?.act).toBe('WAIT');
    expect(verdictLine({ gates: { call: 'LONG', headline: 'LONG — OI wall entry at 1' }, plan, voting: 4 })?.text).toBe('WAIT · signals disagree');
  });
});
