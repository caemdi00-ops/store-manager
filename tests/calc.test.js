// 실행: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/calc.js');

test('workHours subtracts break and handles past midnight', () => {
  assert.equal(C.workHours('10:00', '22:00', 2.5), 9.5);
  assert.equal(C.workHours('18:00', '02:00', 0), 8);
  assert.equal(C.workHours('09:15', '13:45', 0.5), 4);
  assert.equal(C.workHours('bad', '13:00', 0), null);
  assert.equal(C.workHours('10:00', '11:00', 3), 0);
});

test('mondayOf returns Monday for every weekday (local time, no UTC shift)', () => {
  assert.equal(C.mondayOf('2026-11-27'), '2026-11-23'); // 금
  assert.equal(C.mondayOf('2026-11-23'), '2026-11-23'); // 월
  assert.equal(C.mondayOf('2026-11-29'), '2026-11-23'); // 일
});

test('weeksEndingInMonth lists Mon-Sun weeks whose Sunday is in the month', () => {
  const w = C.weeksEndingInMonth(2026, 11); // 2026-11-01 은 일요일
  assert.equal(w.length, 5);
  assert.deepEqual(w[0], { start: '2026-10-26', end: '2026-11-01' });
  assert.deepEqual(w[4], { start: '2026-11-23', end: '2026-11-29' });
});

test('weeklyHolidayPay: under 15h none, 15h+ proportional, capped at 40h', () => {
  assert.equal(C.weeklyHolidayPay(14.9, 10000), 0);
  assert.equal(C.weeklyHolidayPay(20, 10000), 40000);
  assert.equal(C.weeklyHolidayPay(50, 10000), 80000);
});

test('summarizeEmployee counts cross-month week hours for holiday pay but only month days for base pay', () => {
  const emp = { id: 'a', payType: 'hourly', pay: 10000 };
  const recs = [
    { empId: 'a', date: '2026-10-28', hours: 8 }, // 10월 날짜지만 11/1 이 끝인 주
    { empId: 'a', date: '2026-10-29', hours: 8 },
    { empId: 'a', date: '2026-11-01', hours: 4 },
    { empId: 'a', date: '2026-11-02', hours: 5 },
    { empId: 'b', date: '2026-11-02', hours: 9 },
  ];
  const r = C.summarizeEmployee(emp, recs, 2026, 11);
  assert.equal(r.monthHours, 9);
  assert.equal(r.workDays, 2);
  assert.equal(r.weeks[0].hours, 20);
  assert.equal(r.weeks[0].crossesMonth, true);
  assert.equal(r.weeks[0].holidayPay, 40000);
  assert.equal(r.weeks[1].holidayPay, 0);
  assert.equal(r.basePay, 90000);
  assert.equal(r.total, 130000);
});

test('monthly-salary employee gets salary as base and no holiday pay', () => {
  const emp = { id: 'f', payType: 'monthly', pay: 3000000 };
  const recs = [{ empId: 'f', date: '2026-11-03', hours: 9 }, { empId: 'f', date: '2026-11-04', hours: 9 },
    { empId: 'f', date: '2026-11-05', hours: 9 }];
  const r = C.summarizeEmployee(emp, recs, 2026, 11);
  assert.equal(r.holidayPay, 0);
  assert.equal(r.total, 3000000);
  assert.equal(r.monthHours, 27);
});

test('effectivePrice uses latest price on or before the week', () => {
  const prices = [{ ingId: 'x', week: '2026-11-02', price: 10 }, { ingId: 'x', week: '2026-11-16', price: 12 }];
  assert.equal(C.effectivePrice(prices, 'x', '2026-11-09').price, 10);
  assert.equal(C.effectivePrice(prices, 'x', '2026-11-23').price, 12);
  assert.equal(C.effectivePrice(prices, 'x', '2026-10-26'), null);
});

test('menuCost converts kg price to gram usage and reports missing prices', () => {
  const ings = { m: { id: 'm', name: '삼겹살', unit: 'kg' }, e: { id: 'e', name: '계란', unit: '개' } };
  const prices = [{ ingId: 'm', week: '2026-11-23', price: 20000 }];
  const menu = { salePrice: 15000, items: [{ ingId: 'm', qty: 200 }, { ingId: 'e', qty: 1 }] };
  const r = C.menuCost(menu, ings, prices, '2026-11-23');
  assert.equal(r.cost, 4000);
  assert.equal(r.rate, 26.7);
  assert.deepEqual(r.missing, ['계란']);
});
