// Apps Script(Code.gs)를 가짜 구글 시트 위에서 돌려 보는 시험. 실행: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGas } = require('./gas-mock.js');

test('rejects wrong password', () => {
  const { call } = loadGas();
  const r = call('loadBase', {}, 'nope');
  assert.equal(r.ok, false);
  assert.match(r.error, /비밀번호/);
});

test('full flow: employees, attendance, month sheet, prices, menu, cost sheet', () => {
  const { call, sheets } = loadGas();
  const ok = r => { assert.equal(r.ok, true, r.error); return r.data; };

  const a = ok(call('saveEmployee', { emp: { name: '김알바', type: 'part', payType: 'hourly', pay: 10030 } }));
  const f = ok(call('saveEmployee', { emp: { name: '이정직', type: 'full', payType: 'monthly', pay: 3000000 } }));
  assert.ok(a.id && f.id);

  const recs = ['2026-10-29', '2026-10-30', '2026-11-01', '2026-11-03', '2026-11-04', '2026-11-05']
    .map(d => ({ date: d, empId: a.id, start: '10:00', end: '17:30', breakH: 1 }));
  recs.push({ date: '2026-11-03', empId: f.id, start: '09:00', end: '21:00', breakH: 2.5, note: '마감' });
  const saved = ok(call('saveAttendance', { records: recs }));
  assert.equal(saved.length, 7);
  assert.equal(saved[0].hours, 6.5);

  // 같은 날 다시 저장하면 덮어쓰기
  ok(call('saveAttendance', { records: [{ date: '2026-11-03', empId: a.id, start: '10:00', end: '18:00', breakH: 1 }] }));
  const att = ok(call('loadAttendance', { from: '2026-10-26', to: '2026-11-30' }));
  assert.equal(att.length, 7);
  assert.equal(att.find(r => r.date === '2026-11-03' && r.empId === a.id).hours, 7);

  const month = sheets.find(s => s.name === '근무_2026-11');
  assert.ok(month, '근무_2026-11 시트가 자동으로 생겨야 함');
  const oct = sheets.find(s => s.name === '근무_2026-10');
  assert.ok(oct, '10월 기록이 있으므로 10월 시트도 생겨야 함');
  const header = month.data[3];
  assert.equal(header[0], '이름');
  const nameRows = month.data.filter(r => r && r[0] === '김알바');
  const main = nameRows[0];
  const col = h => header.indexOf(h);
  assert.equal(main[col('월 근무시간')], 6.5 + 7 + 6.5 + 6.5);   // 11/1, 11/3, 11/4, 11/5
  // 1주(10/26~11/1): 6.5×3 = 19.5h → 주휴 19.5/40*8*10030 = 39117
  // 2주(11/2~11/8): 7+6.5+6.5 = 20h → 주휴 20/40*8*10030 = 40120
  assert.equal(main[col('주휴수당')], 39117 + 40120);
  assert.equal(main[col('지급 합계')], Math.round(10030 * 26.5) + 39117 + 40120);
  const weekRows = month.data.filter(r => r && r[0] === '김알바' && /^\d주$/.test(r[1]));
  assert.equal(weekRows[0][6], '지난달 날짜 포함');
  const full = month.data.find(r => r && r[0] === '이정직');
  assert.equal(full[col('주휴수당')], '-');
  assert.equal(full[col('지급 합계')], 3000000);
  assert.ok(month.data.some(r => r && r[0] === '일별 상세 기록'));

  ok(call('deleteAttendance', { date: '2026-11-05', empId: a.id }));
  assert.equal(ok(call('loadAttendance', { from: '2026-11-01', to: '2026-11-30' })).length, 4);

  const g1 = ok(call('saveIngredient', { ing: { name: '삼겹살', unit: 'kg' } }));
  const g2 = ok(call('saveIngredient', { ing: { name: '쌈채소', unit: '봉' } }));
  assert.equal(call('saveIngredient', { ing: { name: '삼겹살', unit: 'kg' } }).ok, false, '같은 이름 재료는 막아야 함');
  assert.equal(call('savePrices', { week: '2026-11-25', prices: [] }).ok, false, '월요일이 아니면 막아야 함');
  ok(call('savePrices', { week: '2026-11-16', prices: [{ ingId: g1.id, price: 18000 }, { ingId: g2.id, price: 1500 }] }));
  const prices = ok(call('savePrices', { week: '2026-11-23', prices: [{ ingId: g1.id, price: 20000 }] }));
  assert.equal(prices.length, 3);

  const menu = ok(call('saveMenu', { menu: { name: '삼겹살 1인분', salePrice: 16000, items: [{ ingId: g1.id, qty: 200 }, { ingId: g2.id, qty: 0.5 }] } }));
  const base = ok(call('loadBase', {}));
  assert.equal(base.menus[0].items.length, 2);
  assert.equal(base.employees.length, 2);

  const cost = ok(call('buildCost', { week: '2026-11-23' }));
  assert.equal(cost.name, '원가_주별');
  const cs = sheets.find(s => s.name === '원가_주별');
  const mrow = cs.data.find(r => r && r[0] === '삼겹살 1인분');
  // 200g × 20000원/kg = 4000, 0.5봉 × 1500 = 750 → 4750, 전주 3600+750 = 4350
  assert.equal(mrow[2], 4750);
  assert.equal(mrow[4], 4350);
  assert.equal(mrow[5], 400);

  // 메뉴 재저장 시 구성은 교체
  ok(call('saveMenu', { menu: { id: menu.id, name: '삼겹살 1인분', salePrice: 17000, items: [{ ingId: g1.id, qty: 180 }] } }));
  assert.equal(ok(call('loadBase', {})).menus[0].items.length, 1);
});

test('importLegacy adds once and skips duplicates', () => {
  const { call } = loadGas();
  const payload = {
    employees: [{ id: 'e1', name: '옛직원', type: 'part', position: '', payType: 'hourly', pay: 10000, phone: '', startDate: '', active: true }],
    attendance: [{ id: 'x', date: '2026-06-02', empId: 'e1', name: '옛직원', start: '10:00', end: '20:00', breakH: 2.5, hours: 7.5, note: '', updated: '예전 앱' }],
    ingredients: [], prices: [], menus: [], menuItems: [],
  };
  const r1 = call('importLegacy', payload);
  assert.equal(r1.ok, true, r1.error);
  assert.equal(r1.data.employees, 1);
  const r2 = call('importLegacy', payload);
  assert.equal(r2.data.employees, 0);
  assert.equal(r2.data.attendance, 0);
});

test('editing a late-October date also rebuilds November (week ends 11/1)', () => {
  const { call, sheets } = loadGas();
  const a = call('saveEmployee', { emp: { name: '알바', type: 'part', payType: 'hourly', pay: 10000 } }).data;
  const save = (date, end) => call('saveAttendance', { records: [{ date, empId: a.id, start: '10:00', end, breakH: 0 }] });
  save('2026-10-27', '18:00'); save('2026-10-28', '18:00');            // 16h → 주휴 대상
  const holiday = () => {
    const s = sheets.find(x => x.name === '근무_2026-11');
    const header = s.data[3];
    return s.data.find(r => r && r[0] === '알바')[header.indexOf('주휴수당')];
  };
  assert.equal(holiday(), 32000);
  call('deleteAttendance', { date: '2026-10-28', empId: a.id });       // 8h → 주휴 없음
  assert.equal(holiday(), 0);
});

test('PIN lockout after repeated wrong attempts', () => {
  const { call } = loadGas();
  for (let i = 0; i < 10; i++) call('loadBase', {}, 'wrong');
  const r = call('loadBase', {}, '1234');
  assert.equal(r.ok, false);
  assert.match(r.error, /너무 많이/);
});

test('hand-typed time cells that Sheets turned into Dates read back as HH:mm', () => {
  const { ctx } = loadGas();
  assert.equal(ctx.cellText_(new Date(1899, 11, 30, 9, 5)), '09:05');
  assert.equal(ctx.cellText_(new Date(2026, 10, 3)), '2026-11-03');
});

test('month sheet works for an empty month and a 6-week-spanning month', () => {
  const { call } = loadGas();
  assert.equal(call('buildMonth', { ym: '2026-12' }).ok, true);
  assert.equal(call('buildMonth', { ym: '2026-08' }).ok, true); // 8/1 토요일 → 8/31 월요일
});
