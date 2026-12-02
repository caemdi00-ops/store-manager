// 우진정육상회 매장관리 — 구글 시트 서버 (Apps Script)
// 이 파일과 Calc.gs(= 앱의 js/calc.js 와 같은 내용) 두 개를 함께 넣는다.
// 앱은 이 스크립트를 '웹 앱'으로 배포한 주소로 데이터를 주고받는다.

const TZ = 'Asia/Seoul';
const MIN_PIN_LENGTH = 6;
const MAX_PIN_FAILS = 10;        // 10분 안에 10번 틀리면 잠시 막는다
const PIN_LOCK_SECONDS = 600;

const TABLES = {
  employees: {
    name: '직원', headers: ['id', '이름', '구분', '직책', '급여유형', '금액', '연락처', '입사일', '재직'], text: [1, 2, 3, 4, 5, 7, 8, 9],
    toObj: r => ({ id: r[0], name: r[1], type: r[2] === '정직원' ? 'full' : 'part', position: r[3],
      payType: r[4] === '월급' ? 'monthly' : 'hourly', pay: num_(r[5]), phone: r[6], startDate: r[7], active: r[8] !== 'N' }),
    toRow: o => [o.id, o.name, o.type === 'full' ? '정직원' : '아르바이트', o.position || '', o.payType === 'monthly' ? '월급' : '시급',
      o.pay, o.phone || '', o.startDate || '', o.active === false ? 'N' : 'Y'],
  },
  attendance: {
    name: '근무기록', headers: ['id', '날짜', '직원id', '이름', '출근', '퇴근', '휴게(시간)', '근무시간', '메모', '수정시각'], text: [1, 2, 3, 4, 5, 6, 9, 10],
    toObj: r => ({ id: r[0], date: r[1], empId: r[2], name: r[3], start: r[4], end: r[5], breakH: num_(r[6]), hours: num_(r[7]), note: r[8], updated: r[9] }),
    toRow: o => [o.id, o.date, o.empId, o.name, o.start, o.end, o.breakH, o.hours, o.note || '', o.updated || ''],
  },
  ingredients: {
    name: '재료', headers: ['id', '재료명', '단위', '메모', '사용'], text: [1, 2, 3, 4, 5],
    toObj: r => ({ id: r[0], name: r[1], unit: r[2], note: r[3], active: r[4] !== 'N' }),
    toRow: o => [o.id, o.name, o.unit, o.note || '', o.active === false ? 'N' : 'Y'],
  },
  prices: {
    name: '단가', headers: ['주시작(월)', '재료id', '재료명', '단가', '수정시각'], text: [1, 2, 3, 5],
    toObj: r => ({ week: r[0], ingId: r[1], name: r[2], price: num_(r[3]), updated: r[4] }),
    toRow: o => [o.week, o.ingId, o.name, o.price, o.updated || ''],
  },
  menus: {
    name: '메뉴', headers: ['id', '메뉴명', '판매가', '사용'], text: [1, 2, 4],
    toObj: r => ({ id: r[0], name: r[1], salePrice: num_(r[2]), active: r[3] !== 'N' }),
    toRow: o => [o.id, o.name, o.salePrice, o.active === false ? 'N' : 'Y'],
  },
  menuItems: {
    name: '메뉴구성', headers: ['메뉴id', '메뉴명', '재료id', '재료명', '사용량'], text: [1, 2, 3, 4],
    toObj: r => ({ menuId: r[0], menuName: r[1], ingId: r[2], ingName: r[3], qty: num_(r[4]) }),
    toRow: o => [o.menuId, o.menuName, o.ingId, o.ingName, o.qty],
  },
  settings: {
    name: '설정', headers: ['항목', '값'], text: [1, 2],
    toObj: r => ({ key: r[0], value: r[1] }),
    toRow: o => [o.key, o.value],
  },
};

// ─── 공통 ───────────────────────────────────────────────
function num_(v) { const n = Number(String(v).replace(/,/g, '')); return isFinite(n) ? n : 0; }
function now_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'); }
function today_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function newId_() { return Utilities.getUuid().slice(0, 8); }
function fail_(msg) { throw new Error(msg); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function sheet_(key) {
  const def = TABLES[key];
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let s = ss.getSheetByName(def.name);
  if (!s) {
    s = ss.insertSheet(def.name);
    s.getRange(1, 1, 1, def.headers.length).setValues([def.headers]).setFontWeight('bold').setBackground('#f1e7df');
    s.setFrozenRows(1);
  }
  return s;
}

function readTable_(key) {
  const def = TABLES[key], s = sheet_(key), last = s.getLastRow();
  if (last < 2) return [];
  return s.getRange(2, 1, last - 1, def.headers.length).getValues()
    .filter(r => String(r[0]).trim() !== '')
    .map(r => def.toObj(r.map(cellText_)));
}

// 손으로 입력한 칸은 시트가 날짜·시간으로 바꿔 버릴 수 있어 글자로 되돌린다
function cellText_(v) {
  if (Object.prototype.toString.call(v) !== '[object Date]') return v;
  return v.getFullYear() < 1901 ? Utilities.formatDate(v, TZ, 'HH:mm') : Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
}

// 이 날짜가 바뀌면 다시 만들 달: 그 날짜의 달 + 그 주 일요일이 있는 달(주휴수당이 붙는 달)
function monthsOf_(date) {
  const own = String(date).slice(0, 7);
  const sundayMonth = Calc.addDays(Calc.mondayOf(date), 6).slice(0, 7);
  return own === sundayMonth ? [own] : [own, sundayMonth];
}

function writeTable_(key, objs) {
  const def = TABLES[key], s = sheet_(key), w = def.headers.length;
  const last = s.getLastRow();
  if (last > 1) s.getRange(2, 1, last - 1, w).clearContent();
  if (!objs.length) return;
  const need = objs.length + 1;
  if (s.getMaxRows() < need) s.insertRowsAfter(s.getMaxRows(), need - s.getMaxRows());
  def.text.forEach(c => s.getRange(2, c, objs.length, 1).setNumberFormat('@'));
  s.getRange(2, 1, objs.length, w).setValues(objs.map(def.toRow));
}

function upsert_(list, obj, sameFn) {
  const i = list.findIndex(sameFn);
  if (i >= 0) list[i] = obj; else list.push(obj);
  return list;
}

function getSettings_() {
  const map = {};
  readTable_('settings').forEach(r => { map[r.key] = r.value; });
  return { storeName: map['매장명'] || '우진정육상회', defaultBreak: map['기본휴게(시간)'] === undefined ? 2.5 : num_(map['기본휴게(시간)']) };
}

// ─── 요청 받기 ──────────────────────────────────────────
function doGet() {
  return ContentService.createTextOutput('매장관리 서버가 작동 중입니다.');
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const req = JSON.parse(e.postData.contents);
    const key = PropertiesService.getScriptProperties().getProperty('APP_KEY');
    if (!key) return json_({ ok: false, error: '시트에서 [매장관리 > 처음 설정]을 먼저 해 주세요.' });
    const cache = CacheService.getScriptCache();
    const fails = Number(cache.get('pin_fails') || 0);
    if (fails >= MAX_PIN_FAILS) return json_({ ok: false, error: '비밀번호를 너무 많이 틀렸습니다. 10분 뒤에 다시 해 주세요.' });
    if (String(req.key || '') !== key) {
      cache.put('pin_fails', String(fails + 1), PIN_LOCK_SECONDS);
      return json_({ ok: false, error: '비밀번호가 맞지 않습니다.' });
    }
    const fn = ACTIONS[req.action];
    if (!fn) return json_({ ok: false, error: '알 수 없는 요청입니다: ' + req.action });
    lock.waitLock(30000);
    return json_({ ok: true, data: fn(req.payload || {}) });
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  } finally {
    try { lock.releaseLock(); } catch (_) { /* 잠금을 안 잡은 경우 */ }
  }
}

const ACTIONS = {
  loadBase() {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    return {
      settings: getSettings_(),
      employees: readTable_('employees'),
      ingredients: readTable_('ingredients'),
      prices: readTable_('prices'),
      menus: menusWithItems_(),
      sheet: { id: ss.getId(), url: ss.getUrl() },
    };
  },

  loadAttendance(p) {
    return readTable_('attendance').filter(r => r.date >= p.from && r.date <= p.to);
  },

  saveSettings(p) {
    const name = String(p.storeName || '').trim() || fail_('매장명을 입력해 주세요.');
    const brk = num_(p.defaultBreak);
    if (brk < 0 || brk > 12) fail_('휴게시간은 0~12시간 사이로 입력해 주세요.');
    writeTable_('settings', [{ key: '매장명', value: name }, { key: '기본휴게(시간)', value: String(brk) }]);
    return getSettings_();
  },

  saveEmployee(p) {
    const e = p.emp || {};
    const name = String(e.name || '').trim() || fail_('이름을 입력해 주세요.');
    if (!(num_(e.pay) > 0)) fail_('시급 또는 월급을 입력해 주세요.');
    const list = readTable_('employees');
    const obj = { id: e.id || newId_(), name, type: e.type === 'full' ? 'full' : 'part', position: String(e.position || '').trim(),
      payType: e.payType === 'monthly' ? 'monthly' : 'hourly', pay: num_(e.pay), phone: String(e.phone || '').trim(),
      startDate: String(e.startDate || ''), active: e.active !== false };
    writeTable_('employees', upsert_(list, obj, x => x.id === obj.id));
    return obj;
  },

  setEmployeeActive(p) {
    const list = readTable_('employees');
    const e = list.find(x => x.id === p.id) || fail_('직원을 찾을 수 없습니다.');
    e.active = !!p.active;
    writeTable_('employees', list);
    return e;
  },

  saveAttendance(p) {
    const emps = {};
    readTable_('employees').forEach(e => { emps[e.id] = e; });
    let list = readTable_('attendance');
    const months = {};
    const saved = (p.records || []).map(r => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) fail_('날짜가 올바르지 않습니다.');
      const emp = emps[r.empId] || fail_('등록되지 않은 직원입니다.');
      const hours = Calc.workHours(r.start, r.end, r.breakH);
      if (hours === null) fail_(emp.name + ': 출근·퇴근 시간을 확인해 주세요.');
      const obj = { id: r.id || newId_(), date: r.date, empId: emp.id, name: emp.name, start: r.start, end: r.end,
        breakH: num_(r.breakH), hours, note: String(r.note || '').trim(), updated: now_() };
      list = upsert_(list, obj, x => x.date === obj.date && x.empId === obj.empId);
      monthsOf_(r.date).forEach(k => { months[k] = true; });
      return obj;
    });
    list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    writeTable_('attendance', list);
    rebuildMonths_(Object.keys(months));
    return saved;
  },

  deleteAttendance(p) {
    const list = readTable_('attendance');
    writeTable_('attendance', list.filter(x => !(x.date === p.date && x.empId === p.empId)));
    rebuildMonths_(monthsOf_(String(p.date)));
    return true;
  },

  saveIngredient(p) {
    const g = p.ing || {};
    const name = String(g.name || '').trim() || fail_('재료명을 입력해 주세요.');
    if (!Calc.UNITS[g.unit]) fail_('단위를 골라 주세요.');
    const list = readTable_('ingredients');
    if (list.some(x => x.name === name && x.id !== g.id && x.active)) fail_('같은 이름의 재료가 이미 있습니다.');
    const obj = { id: g.id || newId_(), name, unit: g.unit, note: String(g.note || '').trim(), active: g.active !== false };
    writeTable_('ingredients', upsert_(list, obj, x => x.id === obj.id));
    return obj;
  },

  setIngredientActive(p) {
    const list = readTable_('ingredients');
    const g = list.find(x => x.id === p.id) || fail_('재료를 찾을 수 없습니다.');
    g.active = !!p.active;
    writeTable_('ingredients', list);
    return g;
  },

  // 한 주의 단가를 저장. 값이 비어 있으면 그 주 입력을 지운다(이전 주 단가가 그대로 쓰인다).
  savePrices(p) {
    const week = String(p.week || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week) || Calc.mondayOf(week) !== week) fail_('주 시작일(월요일)이 올바르지 않습니다.');
    const ings = {};
    readTable_('ingredients').forEach(g => { ings[g.id] = g; });
    let list = readTable_('prices');
    (p.prices || []).forEach(x => {
      const g = ings[x.ingId];
      if (!g) return;
      list = list.filter(r => !(r.week === week && r.ingId === x.ingId));
      const price = num_(x.price);
      if (price > 0) list.push({ week, ingId: g.id, name: g.name, price, updated: now_() });
    });
    list.sort((a, b) => (a.week < b.week ? -1 : a.week > b.week ? 1 : a.name < b.name ? -1 : 1));
    writeTable_('prices', list);
    buildCost_(week);
    return list;
  },

  saveMenu(p) {
    const m = p.menu || {};
    const name = String(m.name || '').trim() || fail_('메뉴명을 입력해 주세요.');
    if (!(num_(m.salePrice) > 0)) fail_('판매가를 입력해 주세요.');
    const ings = {};
    readTable_('ingredients').forEach(g => { ings[g.id] = g; });
    const items = (m.items || []).filter(it => ings[it.ingId] && num_(it.qty) > 0);
    if (!items.length) fail_('재료를 하나 이상 넣어 주세요.');
    const obj = { id: m.id || newId_(), name, salePrice: num_(m.salePrice), active: m.active !== false };
    writeTable_('menus', upsert_(readTable_('menus'), obj, x => x.id === obj.id));
    const rows = readTable_('menuItems').filter(r => r.menuId !== obj.id)
      .concat(items.map(it => ({ menuId: obj.id, menuName: name, ingId: it.ingId, ingName: ings[it.ingId].name, qty: num_(it.qty) })));
    writeTable_('menuItems', rows);
    return Object.assign({}, obj, { items: items.map(it => ({ ingId: it.ingId, qty: num_(it.qty) })) });
  },

  setMenuActive(p) {
    const list = readTable_('menus');
    const m = list.find(x => x.id === p.id) || fail_('메뉴를 찾을 수 없습니다.');
    m.active = !!p.active;
    writeTable_('menus', list);
    return m;
  },

  buildMonth(p) {
    const [y, m] = String(p.ym || '').split('-').map(Number);
    if (!y || !m) fail_('월이 올바르지 않습니다.');
    const s = buildMonth_(y, m);
    return { name: s.getName(), gid: s.getSheetId() };
  },

  buildCost(p) {
    const s = buildCost_(p.week || Calc.mondayOf(today_()));
    return { name: s.getName(), gid: s.getSheetId() };
  },

  // 예전 앱(기기 안에 저장된 데이터)을 한 번에 올리기. 이미 있는 id 는 건너뛴다.
  importLegacy(p) {
    const merge = (key, items, idFn) => {
      const list = readTable_(key);
      const seen = {};
      list.forEach(x => { seen[idFn(x)] = true; });
      let added = 0;
      (items || []).forEach(x => { if (!seen[idFn(x)]) { list.push(x); seen[idFn(x)] = true; added++; } });
      writeTable_(key, list);
      return added;
    };
    const result = {
      employees: merge('employees', p.employees, x => x.id),
      attendance: merge('attendance', p.attendance, x => x.date + '|' + x.empId),
      ingredients: merge('ingredients', p.ingredients, x => x.id),
      prices: merge('prices', p.prices, x => x.week + '|' + x.ingId),
      menus: merge('menus', p.menus, x => x.id),
      menuItems: merge('menuItems', p.menuItems, x => x.menuId + '|' + x.ingId),
    };
    const months = {};
    (p.attendance || []).forEach(a => monthsOf_(a.date).forEach(k => { months[k] = true; }));
    rebuildMonths_(Object.keys(months));
    return result;
  },
};

function menusWithItems_() {
  const items = readTable_('menuItems');
  return readTable_('menus').map(m => Object.assign({}, m, {
    items: items.filter(it => it.menuId === m.id).map(it => ({ ingId: it.ingId, qty: it.qty })),
  }));
}

function rebuildMonths_(yms) {
  yms.forEach(k => { const [y, m] = k.split('-').map(Number); buildMonth_(y, m); });
}

// ─── 보고용 시트 ────────────────────────────────────────
function resetSheet_(name, rows, cols) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let s = ss.getSheetByName(name);
  if (!s) s = ss.insertSheet(name);
  s.clear();
  s.setFrozenRows(0);
  s.setFrozenColumns(0);
  if (s.getMaxColumns() < cols) s.insertColumnsAfter(s.getMaxColumns(), cols - s.getMaxColumns());
  if (s.getMaxRows() < rows) s.insertRowsAfter(s.getMaxRows(), rows - s.getMaxRows());
  return s;
}

function pad_(row, w) { while (row.length < w) row.push(''); return row; }

function buildMonth_(y, m) {
  const settings = getSettings_();
  const ymKey = Calc.ym(y, m);
  const dates = Calc.monthDates(y, m);
  const weeks = Calc.weeksEndingInMonth(y, m);
  const from = weeks.length && weeks[0].start < dates[0] ? weeks[0].start : dates[0];
  const recs = readTable_('attendance').filter(r => r.date >= from && r.date <= dates[dates.length - 1]);
  const usedThisMonth = {};
  recs.forEach(r => { if (r.date.indexOf(ymKey) === 0) usedThisMonth[r.empId] = true; });
  const emps = readTable_('employees')
    .filter(e => e.active || usedThisMonth[e.id])
    .sort((a, b) => (a.type === b.type ? (a.name < b.name ? -1 : 1) : a.type === 'full' ? -1 : 1));
  const sum = Calc.summarizeMonth(emps, recs, y, m);
  const nameOf = {};
  readTable_('employees').forEach(e => { nameOf[e.id] = e.name; });

  const fixedL = ['이름', '구분', '급여', '시급/월급'];
  const weekHdr = weeks.map((w, i) => `${i + 1}주\n${w.start.slice(5).replace('-', '/')}~${w.end.slice(5).replace('-', '/')}`);
  const tailHdr = ['월 근무시간', '근무일수', '기본급', '주휴수당', '지급 합계'];
  const dayCol0 = fixedL.length + 1;
  const weekCol0 = dayCol0 + dates.length;
  const tailCol0 = weekCol0 + weeks.length;
  const W = tailCol0 + tailHdr.length - 1;

  const rows = [];
  rows.push(pad_([`${settings.storeName} ${y}년 ${m}월 근무 집계`], W));
  rows.push(pad_(['주는 월~일. 주휴수당은 시급 직원이 한 주 15시간 이상 일하면 (주 근무시간 ÷ 40 × 8 × 시급, 40시간까지) 그 주 일요일이 있는 달에 붙습니다. 이 시트는 앱에서 저장할 때마다 자동으로 다시 만들어지니 수정은 앱에서 해 주세요.'], W));
  rows.push(pad_([], W));
  const headerRow = rows.length + 1;
  rows.push(fixedL.concat(dates.map(d => `${Number(d.slice(8))}\n${Calc.dowKo(d)}`), weekHdr, tailHdr));
  const firstEmpRow = rows.length + 1;
  sum.rows.forEach(r => {
    rows.push([r.emp.name, r.emp.type === 'full' ? '정직원' : '아르바이트', r.emp.payType === 'monthly' ? '월급' : '시급', r.emp.pay]
      .concat(dates.map(d => r.days[d] || ''), r.weeks.map(w => w.hours || ''),
        [r.monthHours, r.workDays, r.basePay, r.emp.payType === 'hourly' ? r.holidayPay : '-', r.total]));
  });
  const totalRow = rows.length + 1;
  rows.push(['합계', '', '', ''].concat(dates.map(d => sum.dayTotals[d] || ''),
    weeks.map((w, i) => Calc.round2(sum.rows.reduce((s, r) => s + r.weeks[i].hours, 0)) || ''),
    [sum.totals.monthHours, '', sum.totals.basePay, sum.totals.holidayPay, sum.totals.total]));

  // 주별 주휴수당 상세 (시급 직원)
  rows.push(pad_([], W));
  const weekTitleRow = rows.length + 1;
  rows.push(pad_(['주별 주휴수당 상세 (시급 직원)'], W));
  const weekHeadRow = rows.length + 1;
  rows.push(pad_(['이름', '주', '기간', '근무시간', '15시간 이상', '주휴수당', '비고'], W));
  sum.rows.filter(r => r.emp.payType === 'hourly').forEach(r => {
    r.weeks.forEach((w, i) => rows.push(pad_([r.emp.name, `${i + 1}주`, `${w.start} ~ ${w.end}`, w.hours,
      w.hours >= Calc.WEEKLY_MIN_HOURS ? 'O' : 'X', w.holidayPay, w.crossesMonth ? '지난달 날짜 포함' : ''], W)));
  });

  // 일별 상세 기록
  rows.push(pad_([], W));
  const detailTitleRow = rows.length + 1;
  rows.push(pad_(['일별 상세 기록'], W));
  const detailHeadRow = rows.length + 1;
  rows.push(pad_(['날짜', '요일', '이름', '출근', '퇴근', '휴게(시간)', '근무시간', '메모'], W));
  recs.filter(r => r.date.indexOf(ymKey) === 0)
    .sort((a, b) => (a.date === b.date ? (a.name < b.name ? -1 : 1) : a.date < b.date ? -1 : 1))
    .forEach(r => rows.push(pad_([r.date, Calc.dowKo(r.date), nameOf[r.empId] || r.name, r.start, r.end, r.breakH, r.hours, r.note], W)));

  const s = resetSheet_('근무_' + ymKey, rows.length + 5, W);
  s.getRange(1, 1, rows.length, W).setNumberFormat('@').setValues(rows.map(r => r.map(String)));
  // 숫자 칸은 숫자로 다시 넣어 엑셀에서도 합계가 되게 한다
  const numBlock = (r0, c0, nr, nc) => {
    if (nr <= 0 || nc <= 0) return;
    const rg = s.getRange(r0, c0, nr, nc);
    rg.setNumberFormat('General');
    rg.setValues(rows.slice(r0 - 1, r0 - 1 + nr).map(r => r.slice(c0 - 1, c0 - 1 + nc)));
  };
  const nEmp = totalRow - firstEmpRow + 1;
  numBlock(firstEmpRow, 4, nEmp, W - 3);
  numBlock(weekHeadRow + 1, 4, detailTitleRow - weekHeadRow - 2, 1);
  numBlock(weekHeadRow + 1, 6, detailTitleRow - weekHeadRow - 2, 1);
  numBlock(detailHeadRow + 1, 6, rows.length - detailHeadRow, 2);
  s.getRange(firstEmpRow, tailCol0 + 2, nEmp, 3).setNumberFormat('#,##0');
  s.getRange(firstEmpRow, 4, nEmp, 1).setNumberFormat('#,##0');

  // 모양
  s.getRange(1, 1).setFontSize(14).setFontWeight('bold');
  s.getRange(2, 1).setFontColor('#6b7280').setFontSize(9);
  s.getRange(headerRow, 1, 1, W).setFontWeight('bold').setBackground('#f1e7df').setWrap(true)
    .setHorizontalAlignment('center').setVerticalAlignment('middle');
  dates.forEach((d, i) => {
    const dow = Calc.parseYmd(d).getDay();
    if (dow === 0 || dow === 6) s.getRange(headerRow, dayCol0 + i, totalRow - headerRow + 1, 1).setBackground(dow === 0 ? '#fdecec' : '#eef3fd');
  });
  s.getRange(headerRow, weekCol0, totalRow - headerRow + 1, weeks.length || 1).setBackground('#fff7e6');
  s.getRange(headerRow, tailCol0, totalRow - headerRow + 1, tailHdr.length).setBackground('#eef7ee').setFontWeight('bold');
  s.getRange(totalRow, 1, 1, W).setFontWeight('bold').setBorder(true, null, null, null, null, null);
  s.getRange(headerRow, 1, totalRow - headerRow + 1, W).setBorder(true, true, true, true, true, true, '#d6d3d1', SpreadsheetApp.BorderStyle.SOLID);
  [weekTitleRow, detailTitleRow].forEach(r => s.getRange(r, 1).setFontWeight('bold').setFontSize(12));
  [weekHeadRow, detailHeadRow].forEach(r => s.getRange(r, 1, 1, 8).setFontWeight('bold').setBackground('#f1e7df'));
  s.setColumnWidth(1, 90);
  s.setColumnWidths(2, 3, 70);
  s.setColumnWidths(dayCol0, dates.length, 38);
  s.setColumnWidths(weekCol0, Math.max(1, weeks.length), 78);
  s.setColumnWidths(tailCol0, tailHdr.length, 88);
  s.setRowHeight(headerRow, 40);
  s.setFrozenRows(headerRow);
  s.setFrozenColumns(1);
  return s;
}

function buildCost_(week) {
  const ings = {};
  readTable_('ingredients').forEach(g => { ings[g.id] = g; });
  const prices = readTable_('prices');
  const menus = menusWithItems_().filter(m => m.active);
  const prevWeek = Calc.addDays(week, -7);
  const allWeeks = prices.map(p => p.week).concat([week]).filter((w, i, a) => a.indexOf(w) === i && w <= week).sort();
  const trendWeeks = allWeeks.slice(-8);
  const W = Math.max(7, trendWeeks.length + 2);
  const rows = [];
  const label = w => `${w.slice(5).replace('-', '/')}주`;

  rows.push(pad_([`메뉴 원가 — 기준 주 ${week}(월) ~ ${Calc.addDays(week, 6)}(일)`], W));
  rows.push(pad_(['단가는 그 주에 입력한 값, 없으면 가장 최근에 입력한 값을 씁니다.'], W));
  rows.push(pad_([], W));
  const sec1 = rows.length + 1;
  rows.push(pad_(['메뉴', '판매가', '원가', '원가율(%)', '전주 원가', '변동', '단가 없는 재료'], W));
  menus.forEach(m => {
    const c = Calc.menuCost(m, ings, prices, week);
    const p = Calc.menuCost(m, ings, prices, prevWeek);
    rows.push(pad_([m.name, m.salePrice, c.cost, c.rate, p.cost, c.cost - p.cost, c.missing.join(', ')], W));
  });
  const sec1End = rows.length;

  rows.push(pad_([], W));
  const sec2 = rows.length + 1;
  rows.push(pad_(['메뉴별 재료 상세'], W));
  rows.push(pad_(['메뉴', '재료', '사용량', '단위', '단가', '단가 단위', '금액'], W));
  menus.forEach(m => {
    Calc.menuCost(m, ings, prices, week).lines.forEach(l => {
      rows.push(pad_([m.name, l.name, l.qty, l.useUnit, l.price === null ? '없음' : l.price, ings[l.ingId] ? '원/' + ings[l.ingId].unit : '', l.cost], W));
    });
  });
  const sec2End = rows.length;

  rows.push(pad_([], W));
  const sec3 = rows.length + 1;
  rows.push(pad_(['원가율 추이(%)'], W));
  rows.push(pad_(['메뉴', '판매가'].concat(trendWeeks.map(label)), W));
  menus.forEach(m => rows.push(pad_([m.name, m.salePrice].concat(trendWeeks.map(w => Calc.menuCost(m, ings, prices, w).rate)), W)));
  const sec3End = rows.length;

  rows.push(pad_([], W));
  const sec4 = rows.length + 1;
  rows.push(pad_(['재료 단가 추이(원)'], W));
  rows.push(pad_(['재료', '단위'].concat(trendWeeks.map(label)), W));
  Object.keys(ings).map(k => ings[k]).filter(g => g.active).forEach(g => {
    rows.push(pad_([g.name, g.unit].concat(trendWeeks.map(w => { const p = Calc.effectivePrice(prices, g.id, w); return p ? p.price : ''; })), W));
  });
  const sec4End = rows.length;

  const s = resetSheet_('원가_주별', rows.length + 5, W);
  // 이름 칸은 글자로 고정 ('=…', '3/4' 같은 이름이 수식·날짜로 바뀌지 않게)
  s.getRange(1, 1, rows.length, 1).setNumberFormat('@');
  if (sec2End > sec2 + 1) s.getRange(sec2 + 2, 2, sec2End - sec2 - 1, 1).setNumberFormat('@');
  s.getRange(1, 1, rows.length, W).setValues(rows);
  s.getRange(1, 1).setFontSize(14).setFontWeight('bold');
  s.getRange(2, 1).setFontColor('#6b7280').setFontSize(9);
  [sec1, sec2 + 1, sec3 + 1, sec4 + 1].forEach(r => s.getRange(r, 1, 1, W).setFontWeight('bold').setBackground('#f1e7df'));
  [sec2, sec3, sec4].forEach(r => s.getRange(r, 1).setFontWeight('bold').setFontSize(12));
  if (sec1End > sec1) {
    s.getRange(sec1 + 1, 2, sec1End - sec1, 2).setNumberFormat('#,##0');
    s.getRange(sec1 + 1, 5, sec1End - sec1, 2).setNumberFormat('#,##0');
  }
  if (sec2End > sec2 + 1) s.getRange(sec2 + 2, 5, sec2End - sec2 - 1, 1).setNumberFormat('#,##0');
  if (sec2End > sec2 + 1) s.getRange(sec2 + 2, 7, sec2End - sec2 - 1, 1).setNumberFormat('#,##0');
  if (sec4End > sec4 + 1) s.getRange(sec4 + 2, 3, sec4End - sec4 - 1, W - 2).setNumberFormat('#,##0');
  s.setColumnWidth(1, 130);
  s.setFrozenRows(0);
  return s;
}

// ─── 시트 메뉴 ──────────────────────────────────────────
function onOpen() {
  SpreadsheetApp.getUi().createMenu('매장관리')
    .addItem('처음 설정 (비밀번호 정하기)', 'setupApp')
    .addSeparator()
    .addItem('이번 달 근무 시트 다시 만들기', 'menuBuildThisMonth')
    .addItem('지난 달 근무 시트 다시 만들기', 'menuBuildLastMonth')
    .addItem('원가 시트 다시 만들기', 'menuBuildCost')
    .addToUi();
}

function setupApp() {
  const ui = SpreadsheetApp.getUi();
  const res = ui.prompt('앱 비밀번호 정하기', '앱에서 접속할 때 쓸 비밀번호를 ' + MIN_PIN_LENGTH + '자 이상 입력하세요.', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  const pin = res.getResponseText().trim();
  if (pin.length < MIN_PIN_LENGTH) { ui.alert(MIN_PIN_LENGTH + '자 이상으로 다시 해 주세요.'); return; }
  PropertiesService.getScriptProperties().setProperty('APP_KEY', pin);
  Object.keys(TABLES).forEach(sheet_);
  if (!readTable_('settings').length) writeTable_('settings', [{ key: '매장명', value: '우진정육상회' }, { key: '기본휴게(시간)', value: '2.5' }]);
  const first = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('시트1') || SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Sheet1');
  if (first && first.getLastRow() === 0) SpreadsheetApp.getActiveSpreadsheet().deleteSheet(first);
  ui.alert('설정 완료. 이제 [배포 > 새 배포 > 웹 앱]으로 배포하고, 나온 주소를 앱에 넣어 주세요.');
}

function menuBuildThisMonth() {
  const t = today_();
  buildMonth_(Number(t.slice(0, 4)), Number(t.slice(5, 7)));
}

function menuBuildLastMonth() {
  const t = today_();
  let y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)) - 1;
  if (m < 1) { m = 12; y--; }
  buildMonth_(y, m);
}

function menuBuildCost() {
  buildCost_(Calc.mondayOf(today_()));
}
