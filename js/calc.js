// 계산 전용 모듈 (화면·저장과 무관한 순수 함수)
// 이 파일은 구글 Apps Script 에도 'Calc.gs' 라는 이름으로 그대로 붙여 넣어 쓴다.
// 규칙을 바꾸면 Apps Script 쪽 Calc.gs 도 같은 내용으로 바꿔야 시트 계산이 맞는다.
const Calc = (() => {
  const WEEKLY_MIN_HOURS = 15;   // 주휴수당 기준: 한 주 15시간 이상
  const WEEKLY_CAP_HOURS = 40;   // 주휴 계산 상한 40시간
  const HOLIDAY_HOURS = 8;       // 40시간 근무 시 주휴 8시간

  // 재료 단위: 단가 단위 → 메뉴에 쓰는 사용량 단위, 나눗수
  const UNITS = {
    kg: { use: 'g', factor: 1000 },
    L: { use: 'ml', factor: 1000 },
    '개': { use: '개', factor: 1 },
    '봉': { use: '봉', factor: 1 },
    '팩': { use: '팩', factor: 1 },
    '병': { use: '병', factor: 1 },
  };

  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => ymd(new Date());

  function parseYmd(s) {
    const [y, m, d] = String(s).split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function addDays(s, n) {
    const d = parseYmd(s);
    d.setDate(d.getDate() + n);
    return ymd(d);
  }
  function mondayOf(s) {
    const d = parseYmd(s);
    const w = d.getDay();
    d.setDate(d.getDate() - (w === 0 ? 6 : w - 1));
    return ymd(d);
  }
  const daysInMonth = (y, m) => new Date(y, m, 0).getDate();
  const ym = (y, m) => `${y}-${pad(m)}`;
  const dowKo = s => '일월화수목금토'[parseYmd(s).getDay()];
  const round2 = n => Math.round(n * 100) / 100;

  function monthDates(y, m) {
    return Array.from({ length: daysInMonth(y, m) }, (_, i) => `${ym(y, m)}-${pad(i + 1)}`);
  }

  // 일요일이 이 달에 들어 있는 주(월~일) 목록. 주휴수당은 그 주가 끝나는 달에 붙는다.
  function weeksEndingInMonth(y, m) {
    const first = `${ym(y, m)}-01`;
    const last = `${ym(y, m)}-${pad(daysInMonth(y, m))}`;
    const out = [];
    for (let sun = addDays(mondayOf(first), 6); sun <= last; sun = addDays(sun, 7)) {
      out.push({ start: addDays(sun, -6), end: sun });
    }
    return out;
  }

  function toMinutes(t) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
    if (!m) return null;
    const h = Number(m[1]), mi = Number(m[2]);
    if (h > 23 || mi > 59) return null;
    return h * 60 + mi;
  }

  // 출근~퇴근에서 휴게시간을 뺀 근무시간. 자정을 넘기면 다음 날 퇴근으로 본다.
  function workHours(start, end, breakHours) {
    const s = toMinutes(start), e = toMinutes(end);
    if (s === null || e === null) return null;
    let mins = e - s;
    if (mins <= 0) mins += 24 * 60;
    const brk = Math.max(0, Number(breakHours) || 0) * 60;
    return round2(Math.max(0, mins - brk) / 60);
  }

  function weeklyHolidayPay(weekHours, hourly) {
    if (weekHours < WEEKLY_MIN_HOURS) return 0;
    return Math.round(Math.min(weekHours, WEEKLY_CAP_HOURS) / WEEKLY_CAP_HOURS * HOLIDAY_HOURS * hourly);
  }

  // 직원 한 명의 한 달 집계
  function summarizeEmployee(emp, records, y, m) {
    const prefix = ym(y, m) + '-';
    const byDate = {};
    records.filter(r => r.empId === emp.id).forEach(r => {
      byDate[r.date] = round2((byDate[r.date] || 0) + (Number(r.hours) || 0));
    });
    const days = {};
    let monthHours = 0, workDays = 0;
    monthDates(y, m).forEach(d => {
      if (byDate[d]) { days[d] = byDate[d]; monthHours += byDate[d]; workDays++; }
    });
    monthHours = round2(monthHours);

    const isHourly = emp.payType === 'hourly';
    const weeks = weeksEndingInMonth(y, m).map(w => {
      let hours = 0;
      for (let d = w.start; d <= w.end; d = addDays(d, 1)) hours += byDate[d] || 0;
      hours = round2(hours);
      const holidayPay = isHourly ? weeklyHolidayPay(hours, emp.pay) : 0;
      return { ...w, hours, holidayPay, crossesMonth: !w.start.startsWith(prefix) };
    });
    const holidayPay = weeks.reduce((s, w) => s + w.holidayPay, 0);
    const basePay = isHourly ? Math.round(emp.pay * monthHours) : Math.round(Number(emp.pay) || 0);
    return { emp, days, monthHours, workDays, weeks, holidayPay, basePay, total: basePay + holidayPay };
  }

  function summarizeMonth(employees, records, y, m) {
    const rows = employees.map(e => summarizeEmployee(e, records, y, m));
    const dayTotals = {};
    monthDates(y, m).forEach(d => {
      dayTotals[d] = round2(rows.reduce((s, r) => s + (r.days[d] || 0), 0));
    });
    const sum = key => rows.reduce((s, r) => s + r[key], 0);
    return {
      rows,
      weeks: weeksEndingInMonth(y, m),
      dayTotals,
      totals: { monthHours: round2(sum('monthHours')), holidayPay: sum('holidayPay'), basePay: sum('basePay'), total: sum('total') },
    };
  }

  // 그 주에 적용되는 단가: 그 주 또는 그 이전에 마지막으로 입력한 값
  function effectivePrice(prices, ingId, week) {
    let best = null;
    prices.forEach(p => {
      if (p.ingId === ingId && p.week <= week && (!best || p.week > best.week)) best = p;
    });
    return best;
  }

  function menuCost(menu, ingredientsById, prices, week) {
    let cost = 0;
    const missing = [];
    const lines = menu.items.map(it => {
      const ing = ingredientsById[it.ingId];
      const unit = UNITS[ing ? ing.unit : ''] || { use: '', factor: 1 };
      const p = effectivePrice(prices, it.ingId, week);
      if (!p) missing.push(ing ? ing.name : '삭제된 재료');
      const lineCost = p ? (Number(it.qty) || 0) / unit.factor * p.price : 0;
      cost += lineCost;
      return { ...it, name: ing ? ing.name : '삭제된 재료', useUnit: unit.use, price: p ? p.price : null, cost: Math.round(lineCost) };
    });
    cost = Math.round(cost);
    const rate = menu.salePrice > 0 ? cost / menu.salePrice * 100 : 0;
    return { cost, rate: Math.round(rate * 10) / 10, lines, missing };
  }

  return {
    UNITS, WEEKLY_MIN_HOURS, pad, ymd, today, parseYmd, addDays, mondayOf, daysInMonth, ym, dowKo, round2,
    monthDates, weeksEndingInMonth, workHours, weeklyHolidayPay, summarizeEmployee, summarizeMonth,
    effectivePrice, menuCost,
  };
})();

if (typeof module !== 'undefined') module.exports = Calc;
