import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Recorder, inWindow, slotOf, toCsv, type Entity } from '../src/marketdata/recorder.js';

const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });
const store = () => { const m = new Map<string, unknown>(); return { get: <T,>(k: string) => m.get(k) as T | undefined, set: <T,>(k: string, v: T) => void m.set(k, v), delete: (k: string) => void m.delete(k) }; };
const mk = (clock: { open: boolean; day: string; time: string; nowMs: number }, ents: Entity[]) => {
  const dir = mkdtempSync(join(tmpdir(), 'rec-')); dirs.push(dir);
  return { dir, rec: new Recorder({ dir, version: 't', store: store(), clock: () => clock, entities: () => ents }) };
};
// 2026-12-10 10:05:20 IST as a UTC ms (10:05:20 IST = 04:35:20 UTC)
const at = Date.UTC(2026, 11, 10, 4, 35, 20);
const ents = (): Entity[] => [
  { kind: 'index', name: 'NIFTY 50', parts: { score: async () => ({ total: 3, parts: { a: 1 } }), bad: async () => { throw new Error('boom'); } } },
  { kind: 'market', name: 'MARKET', parts: { market: async () => ({ score: 5 }) } },
];

describe('recorder', () => {
  it('slots and window', () => {
    expect(slotOf('10:07')).toBe('10:05');
    expect(inWindow('09:15')).toBe(false);
    expect(inWindow('09:20')).toBe(true);
    expect(inWindow('15:35')).toBe(false);
  });
  it('saves a slot once, with the failed part listed', async () => {
    const { rec, dir } = mk({ open: true, day: '2026-12-10', time: '10:05', nowMs: at }, ents());
    await rec.tick();
    await rec.tick();
    const lines = readFileSync(join(dir, '2026-12-10.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(lines).toHaveLength(2);
    expect(lines[0].errors[0]).toMatch(/^bad: boom/);
    expect(lines[0].score.total).toBe(3);
    expect(rec.status().today?.slots).toBe(1);
    expect((await rec.record('2026-12-10', '10:05')).saved).toBe(false);
  });
  it('does nothing when closed, disabled or too early in the slot', async () => {
    const closed = mk({ open: false, day: '2026-12-10', time: '10:05', nowMs: at }, ents());
    await closed.rec.tick();
    expect(closed.rec.days()).toHaveLength(0);
    const early = mk({ open: true, day: '2026-12-10', time: '10:05', nowMs: at - 18000 }, ents());
    await early.rec.tick();
    expect(early.rec.days()).toHaveLength(0);
    const off = mk({ open: true, day: '2026-12-10', time: '10:05', nowMs: at }, ents());
    off.rec.setEnabled(false);
    await off.rec.tick();
    expect(off.rec.days()).toHaveLength(0);
  });
  it('does not save when every part fails', async () => {
    const { rec } = mk({ open: true, day: '2026-12-10', time: '10:05', nowMs: at }, [{ kind: 'market', name: 'MARKET', parts: { x: async () => { throw new Error('no'); } } }]);
    const r = await rec.record('2026-12-10', '10:05');
    expect(r.saved).toBe(false);
    expect(rec.status().lastError).toMatch(/nothing could be read/);
  });
  it('csv keeps numbers and words, leaves lists of objects out', () => {
    const csv = toCsv(JSON.stringify({ day: 'd', t: '10:05', kind: 'index', name: 'N', score: { total: 3 }, chain: [{ k: 1 }], tags: [1, 2] }) + '\n');
    const [head, row] = csv.trim().split('\r\n');
    expect(head).toBe('day,t,kind,name,score.total,tags');
    expect(row).toBe('d,10:05,index,N,3,1|2');
  });
});

describe('commodity recorder', () => {
  it('uses its own window and slot count, and finds its saved slots', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'recm-')); dirs.push(dir);
    const nowMs = Date.UTC(2026, 11, 10, 16, 35, 20); // 22:05:20 IST
    const rec = new Recorder({
      dir, version: 't', store: store(), window: [9 * 60 + 5, 23 * 60 + 55], expected: 179, switchKey: 'recorder.mcx.on',
      clock: () => ({ open: true, day: '2026-12-10', time: '22:05', nowMs }),
      entities: (): Entity[] => [{ kind: 'market', name: 'MARKET', parts: { session: async () => ({ mcx: true }) } }, { kind: 'index', name: 'GOLDM', parts: { score: async () => ({ total: 2 }) } }],
    });
    expect(rec.inWin('22:05')).toBe(true);
    expect(rec.inWin('09:00')).toBe(false);
    expect(rec.inWin('23:55')).toBe(true);
    await rec.tick();
    await rec.tick();
    const st = rec.status();
    expect(st.expected).toBe(179);
    expect(st.today?.slots).toBe(1);
    expect(st.today?.lines).toBe(2);
    expect(st.today?.missing).toBe(178);
    rec.setEnabled(false);
    expect(rec.enabled()).toBe(false);
  });
});
