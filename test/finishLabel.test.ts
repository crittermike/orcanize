import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finishCellText, fmtDay, mondayOf, parseDay, weekOf, weekRange } from '../src/finishLabel.ts';
import type { FinishForecast, Projection } from '../src/scope.ts';

const p = (date: string | null, weeks = 4): Projection => ({ weeks, date });
const range = (fastest: Projection | null, slowest: Projection | null): FinishForecast => ({
  central: fastest,
  fastest,
  slowest,
  isRange: true,
});

test('a range across months keeps both months', () => {
  assert.equal(finishCellText(range(p('2026-04-01'), p('2026-04-15'))), 'Mar 30–Apr 13');
});

test('a range within one month drops the repeated month', () => {
  assert.equal(finishCellText(range(p('2026-03-03'), p('2026-03-18'))), 'Mar 2–16');
});

test('a range within one week shows that week once', () => {
  assert.equal(finishCellText(range(p('2026-03-31'), p('2026-04-03'))), 'Mar 30');
});

test('a fastest finish more than a year out reads "1 year+", not "Not finishing"', () => {
  assert.equal(finishCellText(range(p(null, 80), null)), '1 year+');
});

test('a range where some scenario never finishes is marked with "+"', () => {
  assert.equal(finishCellText(range(p('2026-04-01'), null)), 'Mar 30+');
});

test('a range with no finishing scenario reads "Not finishing"', () => {
  assert.equal(finishCellText(range(null, null)), 'Not finishing');
});

test('a single forecast shows its week, "1 year+" or "Not finishing"', () => {
  const single = (central: Projection | null): FinishForecast => ({ central, fastest: central, slowest: central, isRange: false });
  assert.equal(finishCellText(single(p('2026-04-01'))), 'Mar 30');
  assert.equal(finishCellText(single(p(null, 80))), '1 year+');
  assert.equal(finishCellText(single(null)), 'Not finishing');
});

const ZONES = ['UTC', 'America/New_York', 'Europe/Berlin', 'Australia/Sydney', 'Pacific/Kiritimati', 'Africa/Cairo', 'America/Santiago'];
function inZones(fn: (zone: string) => void) {
  const tz = process.env.TZ;
  try {
    for (const zone of ZONES) {
      process.env.TZ = zone;
      fn(zone);
    }
  } finally {
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
  }
}
const localDay = (ms: number) => {
  const d = new Date(ms);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()];
};

test('parseDay is local midnight on that day', () => {
  inZones((zone) => {
    assert.deepEqual(localDay(parseDay('2026-02-28')), [2026, 2, 28, 0, 0, 0, 0], zone);
    assert.deepEqual(localDay(parseDay('2026-12-31')), [2026, 12, 31, 0, 0, 0, 0], zone);
  });
});

test('weekOf names the Monday of the week, a Sunday ending the week before', () => {
  inZones((zone) => {
    assert.equal(weekOf('2026-03-30'), 'Mar 30', zone);
    assert.equal(weekOf('2026-04-05'), 'Mar 30', zone);
    assert.equal(weekOf('2026-04-06'), 'Apr 6', zone);
  });
});

test('weekOf crosses month and year boundaries', () => {
  inZones((zone) => {
    assert.equal(weekOf('2027-01-01'), 'Dec 28', zone);
    assert.equal(weekOf('2027-01-03'), 'Dec 28', zone);
    assert.equal(weekOf('2026-05-01'), 'Apr 27', zone);
    assert.equal(weekOf('2024-03-01'), 'Feb 26', zone);
  });
});

test('mondayOf returns local midnight on the Monday across DST changes', () => {
  inZones((zone) => {
    const cases: [string, [number, number, number]][] = [
      ['2026-03-08', [2026, 3, 2]],
      ['2026-03-09', [2026, 3, 9]],
      ['2026-03-11', [2026, 3, 9]],
      ['2026-03-29', [2026, 3, 23]],
      ['2026-04-05', [2026, 3, 30]],
      ['2026-10-25', [2026, 10, 19]],
      ['2026-11-01', [2026, 10, 26]],
      ['2026-11-04', [2026, 11, 2]],
      ['2026-04-24', [2026, 4, 20]],
      ['2026-09-06', [2026, 8, 31]],
      ['2026-09-08', [2026, 9, 7]],
    ];
    for (const [day, [y, m, d]] of cases) {
      const [dy, dm, dd] = day.split('-').map(Number);
      for (const hours of [0, 12, 23]) {
        assert.deepEqual(localDay(mondayOf(new Date(dy, dm - 1, dd, hours, 30).getTime())), [y, m, d, 0, 0, 0, 0], `${zone} ${day} +${hours}h`);
      }
    }
  });
});

test('parseDay, mondayOf and weekOf keep years 0001–0099', () => {
  inZones((zone) => {
    assert.deepEqual(localDay(parseDay('0099-01-05')), [99, 1, 5, 0, 0, 0, 0], zone);
    assert.deepEqual(localDay(parseDay('0001-12-31')), [1, 12, 31, 0, 0, 0, 0], zone);
    // Jan 5, 99 is a Monday (Jan 4, 1999 was).
    assert.deepEqual(localDay(mondayOf(parseDay('0099-01-07'))), [99, 1, 5, 0, 0, 0, 0], zone);
    assert.equal(weekOf('0099-01-07'), 'Jan 5', zone);
    assert.equal(weekOf('0099-01-04'), 'Dec 29', zone);
  });
});

test('parseDay keeps the day when the end of the previous day falls in a DST gap', () => {
  const tz = process.env.TZ;
  try {
    // Azores skipped 23:00–24:00 on June 17, 1916, and new Date(0) is 23:00 local there.
    process.env.TZ = 'Atlantic/Azores';
    assert.deepEqual(localDay(parseDay('1916-06-17')).slice(0, 3), [1916, 6, 17]);
    assert.equal(fmtDay(parseDay('1916-06-17')), 'Jun 17');
  } finally {
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
  }
});

test('fmtDay formats a short month and day', () => {
  inZones((zone) => {
    assert.equal(fmtDay(parseDay('2026-11-02')), 'Nov 2', zone);
  });
});

test('a range within one week reads as that week where DST skips a midnight', () => {
  inZones((zone) => {
    assert.equal(finishCellText(range(p('2026-04-20'), p('2026-04-24'))), 'Apr 20', zone);
  });
});

test('a not-started week range says one week in the singular', () => {
  assert.equal(weekRange(range(p(null, 1), p(null, 1.2)), 'wk'), '1 wk');
  assert.equal(weekRange(range(p(null, 0.3), p(null, 0.4)), 'week'), '1 week');
});

test('a not-started week range keeps ranges, open ends and larger values plural', () => {
  assert.equal(weekRange(range(p(null, 1), p(null, 2)), 'wk'), '1–2 wks');
  assert.equal(weekRange(range(p(null, 1), p(null, 2)), 'week'), '1–2 weeks');
  assert.equal(weekRange(range(p(null, 1), null), 'wk'), '1+ wks');
  assert.equal(weekRange(range(p(null, 1), null), 'week'), '1+ weeks');
  assert.equal(weekRange(range(p(null, 3), p(null, 3)), 'week'), '3 weeks');
  assert.equal(weekRange(range(null, null), 'wk'), '—');
});
