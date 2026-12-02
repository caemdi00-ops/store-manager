// 화면과 동작 (홈·직원·근무·월 집계·설정). 원가 화면은 cost.js
const App = (() => {
  const C = Calc;
  const FAIL = Symbol('fail');
  const LEGACY_KEY = 'hamfnc_v1';      // 예전 앱이 기기에 저장하던 자리
  const LEGACY_BREAK = 2.5;            // 예전 앱은 휴게 2.5시간을 고정으로 뺐다

  const NAV = [
    { id: 'home', ico: '🏠', label: '홈' },
    { id: 'employees', ico: '👥', label: '직원' },
    { id: 'attendance', ico: '📅', label: '근무' },
    { id: 'summary', ico: '📊', label: '월 집계' },
    { id: 'cost', ico: '🥩', label: '원가' },
  ];

  const t0 = new Date();
  const S = {
    base: null, att: [], attKey: '', page: 'home',
    y: t0.getFullYear(), m: t0.getMonth() + 1, attDate: C.today(),
    showDaily: false, showRetired: false, sheetReady: null,
  };
  const pages = {};

  // ─── 작은 도구 ─────────────────────────────────────────
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const won = n => Math.round(Number(n) || 0).toLocaleString('ko-KR') + '원';
  const hrs = n => (Math.round((Number(n) || 0) * 100) / 100) + 'h';
  const $ = id => document.getElementById(id);
  const val = id => ($(id) ? $(id).value.trim() : '');
  const active = () => S.base.employees.filter(e => e.active);
  const empById = id => S.base.employees.find(e => e.id === id);
  const typeLabel = e => (e.type === 'full' ? '정직원' : '아르바이트');
  const typeBadge = e => `<span class="text-[11px] px-2 py-0.5 rounded-full ${e.type === 'full' ? 'bg-stone-800 text-white' : 'bg-meat-100 text-meat-700'}">${typeLabel(e)}</span>`;
  const payLabel = e => (e.payType === 'monthly' ? `월급 ${won(e.pay)}` : `시급 ${won(e.pay)}`);
  const monthPrefix = () => C.ym(S.y, S.m) + '-';
  // 새 항목 id 는 앱에서 미리 정한다: 응답이 늦어 다시 눌러도 같은 항목으로 저장되어 두 개가 생기지 않는다
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()).replace(/[-.]/g, '').slice(0, 10);
  const upsertById = (list, obj) => (list.some(x => x.id === obj.id) ? list.map(x => (x.id === obj.id ? obj : x)) : [...list, obj]);

  function toast(msg, kind = 'ok') {
    const el = $('toast');
    el.textContent = msg;
    el.className = `fixed left-1/2 -translate-x-1/2 bottom-24 md:bottom-8 z-50 px-5 py-3 rounded-xl text-sm text-white shadow-lg ${kind === 'err' ? 'bg-red-700' : 'bg-stone-800'}`;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add('hidden'), kind === 'err' ? 5000 : 2200);
  }

  async function run(text, fn) {
    $('busyText').textContent = text;
    $('busy').classList.remove('hidden');
    try { return await fn(); } catch (e) { toast(e.message, 'err'); return FAIL; } finally { $('busy').classList.add('hidden'); }
  }

  function modal(html) { $('modalContent').innerHTML = html; $('modal').classList.remove('hidden'); }
  function closeModal() { $('modal').classList.add('hidden'); }
  const modalButtons = (okLabel, okFn) => `
    <div class="flex gap-3 mt-6">
      <button onclick="App.closeModal()" class="btn flex-1 border border-stone-300 rounded-xl py-3 text-sm">취소</button>
      <button onclick="${okFn}" class="btn flex-1 bg-meat-600 hover:bg-meat-700 text-white rounded-xl py-3 text-sm font-bold">${okLabel}</button>
    </div>`;
  const field = (label, inner) => `<label class="block"><span class="text-xs text-stone-500 block mb-1">${label}</span>${inner}</label>`;
  const inputCls = 'w-full border border-stone-300 rounded-xl px-3 py-2.5 text-sm bg-white';
  const card = (inner, cls = '') => `<section class="${/\bbg-/.test(cls) ? '' : 'bg-white'} rounded-2xl border border-stone-200/80 shadow-[0_1px_0_rgba(0,0,0,.03)] ${cls}">${inner}</section>`;
  const pageHead = (title, sub = '', right = '') => `
    <div class="flex flex-wrap items-end justify-between gap-3 mb-6">
      <div><h1 class="text-2xl md:text-3xl font-black tracking-tight">${title}</h1>${sub ? `<p class="text-sm text-stone-500 mt-1">${sub}</p>` : ''}</div>
      <div class="flex gap-2 items-center no-print">${right}</div>
    </div>`;
  const monthNav = () => `
    <div class="flex items-center bg-white border border-stone-300 rounded-xl overflow-hidden">
      <button onclick="App.shiftMonth(-1)" class="btn px-3 py-2 hover:bg-stone-100" aria-label="이전 달">‹</button>
      <span class="px-2 text-sm font-bold num">${S.y}년 ${S.m}월</span>
      <button onclick="App.shiftMonth(1)" class="btn px-3 py-2 hover:bg-stone-100" aria-label="다음 달">›</button>
    </div>`;

  // ─── 데이터 불러오기 ──────────────────────────────────
  function attRange(y, m) {
    const first = `${C.ym(y, m)}-01`;
    const last = `${C.ym(y, m)}-${C.pad(C.daysInMonth(y, m))}`;
    return { from: C.mondayOf(first), to: C.addDays(C.mondayOf(last), 6) };
  }

  async function loadAttendance(force = false) {
    const r = attRange(S.y, S.m);
    const key = r.from + '|' + r.to;
    if (!force && S.attKey === key) return;
    S.att = await Api.call('loadAttendance', r);
    S.attKey = key;
  }

  function mergeAttendance(saved) {
    const keyOf = r => r.date + '|' + r.empId;
    const map = new Map(S.att.map(r => [keyOf(r), r]));
    saved.forEach(r => map.set(keyOf(r), r));
    S.att = [...map.values()];
  }

  function empsForMonth() {
    const used = new Set(S.att.filter(r => r.date.startsWith(monthPrefix())).map(r => r.empId));
    return S.base.employees.filter(e => e.active || used.has(e.id))
      .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, 'ko') : a.type === 'full' ? -1 : 1));
  }

  // ─── 화면 전환 ───────────────────────────────────────
  function buildNav() {
    $('sideNav').innerHTML = NAV.map(n => `
      <button data-page="${n.id}" onclick="App.go('${n.id}')" class="nav-btn relative w-full text-left px-4 py-2.5 rounded-lg hover:bg-white/5 flex items-center gap-3">
        <span>${n.ico}</span><span>${n.label}</span></button>`).join('');
    $('bottomNav').innerHTML = NAV.map(n => `
      <button data-page="${n.id}" onclick="App.go('${n.id}')" class="tab-btn flex-1 flex flex-col items-center pt-2 pb-2.5 text-stone-400">
        <span class="tab-ico w-9 h-8 flex items-center justify-center rounded-xl text-lg">${n.ico}</span>
        <span class="text-[11px] mt-0.5">${n.label}</span></button>`).join('');
  }

  async function go(page) {
    S.page = page;
    document.querySelectorAll('.nav-btn, .tab-btn').forEach(b => b.classList.toggle('active', b.dataset.page === page));
    if (page === 'home') { S.y = new Date().getFullYear(); S.m = new Date().getMonth() + 1; S.attDate = C.today(); }
    clampAttDate();
    if (['home', 'attendance', 'summary'].includes(page)) {
      if (await run('불러오는 중…', () => loadAttendance()) === FAIL) return;
    }
    render();
    window.scrollTo(0, 0);
  }

  function render() {
    const name = S.base ? S.base.settings.storeName : '우진정육상회';
    $('storeName').textContent = name;
    $('storeNameM').textContent = name;
    $('mainContent').innerHTML = (pages[S.page] || pages.home)();
  }

  // 근무 입력 날짜가 보고 있는 달 안에 있게 맞춘다 (다른 달 날짜를 덮어쓰는 일 방지)
  function clampAttDate() {
    if (S.attDate.startsWith(monthPrefix())) return;
    S.attDate = C.today().startsWith(monthPrefix()) ? C.today() : `${C.ym(S.y, S.m)}-01`;
  }

  async function shiftMonth(d) {
    const before = { y: S.y, m: S.m, attDate: S.attDate };
    S.m += d;
    if (S.m < 1) { S.m = 12; S.y--; }
    if (S.m > 12) { S.m = 1; S.y++; }
    clampAttDate();
    if (await run('불러오는 중…', () => loadAttendance()) === FAIL) { Object.assign(S, before); return; }
    S.sheetReady = null;
    render();
  }

  // ─── 처음 연결 ───────────────────────────────────────
  // 연결 링크: 앱주소#u=<웹 앱 주소>. 비밀번호는 링크에 넣지 않는다.
  const EXEC_RE = /^https:\/\/script\.google\.com\/.+\/exec$/;
  let linkUrl = '';

  function readLinkUrl() {
    const m = /^#u=(.+)$/.exec(location.hash);
    if (!m) return;
    let u = '';
    try { u = decodeURIComponent(m[1]).trim(); } catch { u = ''; }
    if (EXEC_RE.test(u)) linkUrl = u;
    else clearLinkHash();
  }

  // 연결에 성공할 때까지 #u= 를 남겨 둔다 (아이폰은 이 상태로 홈 화면에 추가해야 앱에서도 주소가 채워짐)
  function clearLinkHash() {
    linkUrl = '';
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  }

  function connectLink() {
    const conn = Api.getConn();
    return conn ? `${location.origin}${location.pathname}#u=${encodeURIComponent(conn.url)}` : '';
  }

  async function copyConnectLink() {
    const link = connectLink();
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast('연결 링크를 복사했습니다. 카톡 등에 붙여넣어 보내세요. 비밀번호는 따로 알려주세요.');
    } catch {
      prompt('아래 링크를 길게 눌러 복사하세요.', link);
    }
  }

  function setupPage(err = '') {
    const saved = Api.getConn() || { url: '', key: '' };
    const c = linkUrl ? { url: linkUrl, key: '' } : saved;
    const fromLink = !!linkUrl;
    $('mainContent').innerHTML = `
      <div class="max-w-md mx-auto mt-6 md:mt-16">
        ${card(`<div class="p-7">
          <div class="text-4xl mb-3">🥩</div>
          <h1 class="text-2xl font-black">구글 시트 연결</h1>
          <p class="text-sm text-stone-500 mt-1 mb-6">모든 기기가 같은 구글 시트를 보도록 연결합니다. 주소와 비밀번호는 설치 안내서에 있습니다.</p>
          ${err ? `<div class="mb-4 text-sm bg-red-50 text-red-700 rounded-xl px-4 py-3">${esc(err)}</div>` : ''}
          ${fromLink ? '<div class="mb-4 text-sm bg-green-50 text-green-800 rounded-xl px-4 py-3">연결 링크로 열었습니다. 주소는 채워져 있으니 <b>비밀번호만</b> 넣고 연결하기를 누르세요.</div>' : ''}
          <div class="space-y-4">
            ${field('웹 앱 주소 (https://script.google.com/…/exec)', `<input id="cUrl" class="${inputCls}" value="${esc(c.url)}" placeholder="https://script.google.com/macros/s/…/exec">`)}
            ${field('비밀번호', `<input id="cKey" type="password" class="${inputCls}" value="${esc(c.key)}" ${fromLink ? 'autofocus' : ''}>`)}
            <button onclick="App.connect()" class="btn w-full bg-meat-600 hover:bg-meat-700 text-white rounded-xl py-3 font-bold">연결하기</button>
          </div></div>`)}
      </div>`;
  }

  async function connect() {
    const url = val('cUrl'), key = val('cKey');
    if (!EXEC_RE.test(url)) { toast('주소는 https://script.google.com/ 으로 시작하고 /exec 로 끝나야 합니다.', 'err'); return; }
    if (!key) { toast('비밀번호를 입력해 주세요.', 'err'); return; }
    const base = await run('연결 확인 중…', () => Api.call('loadBase', {}, { url, key }));
    if (base === FAIL) return;
    Api.setConn(url, key);
    clearLinkHash();
    S.base = base;
    toast('연결되었습니다.');
    go('home');
  }

  async function start() {
    buildNav();
    readLinkUrl();
    const conn = Api.getConn();
    // 연결 안 된 기기, 또는 다른 시트로 가는 링크를 연 기기 → 연결 화면
    if (!conn || (linkUrl && linkUrl !== conn.url)) { setupPage(); return; }
    clearLinkHash();
    try {
      $('busyText').textContent = '불러오는 중…';
      $('busy').classList.remove('hidden');
      S.base = await Api.call('loadBase');
    } catch (e) {
      setupPage(e.message);
      return;
    } finally {
      $('busy').classList.add('hidden');
    }
    go('home');
  }

  async function reloadBase() {
    const b = await run('새로 불러오는 중…', () => Api.call('loadBase'));
    if (b === FAIL) return;
    S.base = b;
    S.attKey = '';
    go(S.page);
  }

  // ─── 홈 ──────────────────────────────────────────────
  pages.home = () => {
    const emps = active();
    const sum = C.summarizeMonth(empsForMonth(), S.att, S.y, S.m);
    const today = C.today();
    const todayCount = S.att.filter(r => r.date === today).length;
    const wk = C.mondayOf(today), wkEnd = C.addDays(wk, 6);
    const weekly = emps.filter(e => e.payType === 'hourly').map(e => ({
      e, h: C.round2(S.att.filter(r => r.empId === e.id && r.date >= wk && r.date <= wkEnd).reduce((s, r) => s + r.hours, 0)),
    }));
    const stat = (label, value, sub = '') => `<div class="p-5"><div class="text-xs opacity-60">${label}</div>
      <div class="text-2xl md:text-3xl font-black num mt-1">${value}</div>${sub ? `<div class="text-xs opacity-50 mt-1">${sub}</div>` : ''}</div>`;
    return `
      ${pageHead(`${S.m}월 한눈에 보기`, `${esc(S.base.settings.storeName)} · 오늘 ${today.slice(5).replace('-', '/')}(${C.dowKo(today)})`)}
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        ${card(stat('일하는 직원', `${emps.length}명`, `정직원 ${emps.filter(e => e.type === 'full').length} · 아르바이트 ${emps.filter(e => e.type !== 'full').length}`))}
        ${card(stat('이번 달 근무시간', hrs(sum.totals.monthHours), '오늘까지 입력된 시간'))}
        ${card(stat('이번 달 예상 인건비', won(sum.totals.total), `주휴수당 ${won(sum.totals.holidayPay)} 포함 · 세금 제외`), 'col-span-2 lg:col-span-1 bg-meat-900 text-white border-none')}
        ${card(stat('오늘 근무 입력', `${todayCount}명`, todayCount ? '' : '아직 입력 전'))}
      </div>
      <div class="grid lg:grid-cols-5 gap-4">
        ${card(`<div class="px-5 pt-5 pb-2 flex justify-between items-center"><h2 class="font-bold">이번 주 아르바이트 근무</h2>
            <span class="text-xs text-stone-400">${wk.slice(5).replace('-', '/')}(월) ~ ${wkEnd.slice(5).replace('-', '/')}(일)</span></div>
          ${weekly.length === 0 ? '<p class="px-5 pb-6 text-sm text-stone-400">시급 직원이 없습니다.</p>' : `<ul class="px-5 pb-4">${weekly.map(({ e, h }) => {
            const pct = Math.min(100, h / C.WEEKLY_MIN_HOURS * 100);
            const ok = h >= C.WEEKLY_MIN_HOURS;
            return `<li class="py-2.5 border-t border-stone-100 first:border-0">
              <div class="flex justify-between text-sm"><span class="font-medium">${esc(e.name)}</span>
                <span class="num ${ok ? 'text-meat-600 font-bold' : 'text-stone-500'}">${hrs(h)} ${ok ? '· 주휴 대상' : `· 15h까지 ${hrs(C.round2(C.WEEKLY_MIN_HOURS - h))}`}</span></div>
              <div class="h-1.5 bg-stone-100 rounded-full mt-1.5 overflow-hidden"><div class="h-full ${ok ? 'bg-meat-600' : 'bg-meat-200'}" style="width:${pct}%"></div></div></li>`;
          }).join('')}</ul>`}`, 'lg:col-span-3')}
        ${card(`<div class="p-5"><h2 class="font-bold mb-3">바로 가기</h2><div class="grid gap-2">
          <button onclick="App.go('attendance')" class="btn text-left px-4 py-3 rounded-xl bg-meat-50 hover:bg-meat-100 text-sm"><b>오늘 근무 입력</b><br><span class="text-stone-500 text-xs">출근·퇴근 시간 넣기</span></button>
          <button onclick="App.go('summary')" class="btn text-left px-4 py-3 rounded-xl bg-meat-50 hover:bg-meat-100 text-sm"><b>월 집계 · 엑셀 받기</b><br><span class="text-stone-500 text-xs">일·주·월 합계, 주휴수당</span></button>
          <button onclick="App.goCost('prices')" class="btn text-left px-4 py-3 rounded-xl bg-meat-50 hover:bg-meat-100 text-sm"><b>이번 주 단가 입력</b><br><span class="text-stone-500 text-xs">바뀐 재료 단가만 고치기</span></button>
        </div></div>`, 'lg:col-span-2')}
      </div>`;
  };

  // ─── 직원 ────────────────────────────────────────────
  pages.employees = () => {
    const list = S.base.employees.filter(e => S.showRetired || e.active)
      .sort((a, b) => (a.active === b.active ? a.name.localeCompare(b.name, 'ko') : a.active ? -1 : 1));
    const retiredCount = S.base.employees.filter(e => !e.active).length;
    return `
      ${pageHead('직원', `일하는 직원 ${active().length}명`, `<button onclick="App.empModal()" class="btn bg-meat-600 hover:bg-meat-700 text-white px-4 py-2.5 rounded-xl text-sm font-bold">+ 직원 추가</button>`)}
      ${list.length === 0 ? card('<div class="p-12 text-center text-stone-400">등록된 직원이 없습니다.</div>') : `
      <div class="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">${list.map(e => card(`
        <div class="p-5 ${e.active ? '' : 'opacity-50'}">
          <div class="flex justify-between items-start">
            <div><div class="font-bold text-lg">${esc(e.name)} ${e.active ? '' : '<span class="text-xs text-stone-400">(퇴사)</span>'}</div>
              <div class="text-xs text-stone-500 mt-0.5">${esc(e.position || '직책 없음')}${e.startDate ? ' · 입사 ' + esc(e.startDate) : ''}</div></div>
            ${typeBadge(e)}
          </div>
          <div class="mt-4 flex justify-between items-end">
            <div class="num font-bold">${payLabel(e)}</div>
            <div class="flex gap-3 text-sm">
              <button onclick="App.empModal('${e.id}')" class="text-meat-600 hover:underline">수정</button>
              <button onclick="App.empActive('${e.id}', ${!e.active})" class="text-stone-500 hover:underline">${e.active ? '퇴사 처리' : '다시 근무'}</button>
            </div>
          </div>
          ${e.phone ? `<div class="text-xs text-stone-400 mt-2">${esc(e.phone)}</div>` : ''}
        </div>`)).join('')}</div>`}
      ${retiredCount ? `<button onclick="App.toggleRetired()" class="mt-4 text-sm text-stone-500 hover:underline">${S.showRetired ? '퇴사자 숨기기' : `퇴사자 보기 (${retiredCount}명)`}</button>` : ''}`;
  };

  function empModal(id) {
    const e = id ? empById(id) : { type: 'part', payType: 'hourly' };
    modal(`<h3 class="text-lg font-black mb-4">${id ? '직원 수정' : '직원 추가'}</h3>
      <div class="space-y-3">
        ${field('이름 *', `<input id="fName" class="${inputCls}" value="${esc(e.name)}">`)}
        <div class="grid grid-cols-2 gap-3">
          ${field('구분 *', `<select id="fType" class="${inputCls}"><option value="part" ${e.type !== 'full' ? 'selected' : ''}>아르바이트</option><option value="full" ${e.type === 'full' ? 'selected' : ''}>정직원</option></select>`)}
          ${field('직책', `<input id="fPos" class="${inputCls}" value="${esc(e.position)}" placeholder="홀, 주방, 정육 등">`)}
        </div>
        <div class="grid grid-cols-2 gap-3">
          ${field('급여 방식 *', `<select id="fPayType" class="${inputCls}"><option value="hourly" ${e.payType !== 'monthly' ? 'selected' : ''}>시급</option><option value="monthly" ${e.payType === 'monthly' ? 'selected' : ''}>월급</option></select>`)}
          ${field('금액(원) *', `<input id="fPay" type="number" inputmode="numeric" class="${inputCls}" value="${esc(e.pay)}">`)}
        </div>
        <p class="text-xs text-stone-500 bg-stone-50 rounded-xl px-3 py-2">시급 직원은 한 주(월~일) 15시간 이상 일하면 주휴수당이 자동으로 붙습니다. 월급 직원은 근무시간만 기록합니다.</p>
        <div class="grid grid-cols-2 gap-3">
          ${field('연락처', `<input id="fPhone" type="tel" class="${inputCls}" value="${esc(e.phone)}" placeholder="010-0000-0000">`)}
          ${field('입사일', `<input id="fStart" type="date" class="${inputCls}" value="${esc(e.startDate)}">`)}
        </div>
      </div>
      ${modalButtons('저장', `App.empSave('${id || newId()}')`)}`);
  }

  async function empSave(id) {
    const old = empById(id);
    const emp = { ...(old || {}), id, name: val('fName'), type: val('fType'), position: val('fPos'), payType: val('fPayType'),
      pay: Number(val('fPay')), phone: val('fPhone'), startDate: val('fStart'), active: old ? old.active : true };
    if (!emp.name) { toast('이름을 입력해 주세요.', 'err'); return; }
    if (!(emp.pay > 0)) { toast('금액을 입력해 주세요.', 'err'); return; }
    const saved = await run('저장 중…', () => Api.call('saveEmployee', { emp }));
    if (saved === FAIL) return;
    S.base = { ...S.base, employees: upsertById(S.base.employees, saved) };
    closeModal(); render(); toast('저장했습니다.');
  }

  async function empActive(id, on) {
    const e = empById(id);
    if (!on && !confirm(`${e.name} 님을 퇴사 처리할까요? 근무 기록은 그대로 남습니다.`)) return;
    const saved = await run('저장 중…', () => Api.call('setEmployeeActive', { id, active: on }));
    if (saved === FAIL) return;
    S.base = { ...S.base, employees: S.base.employees.map(x => (x.id === id ? saved : x)) };
    render();
  }

  // ─── 근무 입력 ───────────────────────────────────────
  function calendar() {
    const dates = C.monthDates(S.y, S.m);
    const counts = {};
    S.att.forEach(r => { counts[r.date] = (counts[r.date] || 0) + 1; });
    const offset = (C.parseYmd(dates[0]).getDay() + 6) % 7;
    const today = C.today();
    const head = ['월', '화', '수', '목', '금', '토', '일'].map((d, i) => `<div class="py-1 text-xs font-bold ${i === 5 ? 'text-blue-500' : i === 6 ? 'text-red-500' : 'text-stone-400'}">${d}</div>`).join('');
    const cells = dates.map((d, i) => {
      const dow = (offset + i) % 7, sel = d === S.attDate, n = counts[d] || 0;
      const color = sel ? 'text-white' : dow === 6 ? 'text-red-500' : dow === 5 ? 'text-blue-500' : 'text-stone-700';
      return `<button onclick="App.pickDate('${d}')" class="btn rounded-xl py-1.5 ${sel ? 'bg-meat-600' : d === today ? 'ring-2 ring-meat-200 hover:bg-meat-50' : 'hover:bg-stone-100'}">
        <div class="text-sm font-bold ${color}">${i + 1}</div>
        <div class="text-[10px] leading-none mt-0.5 ${sel ? 'text-meat-100' : 'text-meat-500'}">${n ? n + '명' : '&nbsp;'}</div></button>`;
    }).join('');
    return `<div class="grid grid-cols-7 gap-1 text-center">${head}${'<div></div>'.repeat(offset)}${cells}</div>`;
  }

  function attRow(e) {
    const r = S.att.find(a => a.empId === e.id && a.date === S.attDate) || {};
    const brk = r.id ? r.breakH : S.base.settings.defaultBreak;
    const t = 'w-full border border-stone-300 rounded-lg px-2 py-2 text-sm bg-white';
    const lab = (text, input) => `<label class="block"><span class="block text-[11px] text-stone-400 mb-0.5">${text}</span>${input}</label>`;
    return `<div class="py-3 border-t border-stone-100 first:border-0 grid grid-cols-[1fr_auto] 2xl:grid-cols-[150px_1fr_auto] gap-x-4 gap-y-2 items-center" id="row_${e.id}">
      <div><div class="font-bold">${esc(e.name)}</div><div class="text-xs text-stone-400">${typeLabel(e)}${e.position ? ' · ' + esc(e.position) : ''}</div></div>
      <div class="col-span-2 2xl:col-span-1 order-last 2xl:order-none min-w-0 grid grid-cols-[1fr_1fr_70px] sm:grid-cols-[130px_130px_80px_minmax(0,1fr)] gap-2">
        ${lab('출근', `<input type="time" id="s_${e.id}" value="${esc(r.start)}" oninput="App.recalc('${e.id}')" class="${t}">`)}
        ${lab('퇴근', `<input type="time" id="e_${e.id}" value="${esc(r.end)}" oninput="App.recalc('${e.id}')" class="${t}">`)}
        ${lab('휴게(시간)', `<input type="number" step="0.5" min="0" inputmode="decimal" id="b_${e.id}" value="${esc(brk)}" oninput="App.recalc('${e.id}')" class="${t}">`)}
        <div class="col-span-3 sm:col-span-1">${lab('메모', `<input type="text" id="n_${e.id}" value="${esc(r.note)}" class="${t}">`)}</div>
      </div>
      <div class="text-right flex items-center gap-3 justify-end">
        <span id="h_${e.id}" class="num font-black text-lg ${r.id ? 'text-meat-600' : 'text-stone-300'}">${r.id ? hrs(r.hours) : '-'}</span>
        ${r.id ? `<button onclick="App.attDelete('${e.id}')" class="text-stone-400 hover:text-red-600 text-sm" aria-label="기록 지우기">지우기</button>` : ''}
      </div>
    </div>`;
  }

  pages.attendance = () => {
    const emps = active().sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, 'ko') : a.type === 'full' ? -1 : 1));
    return `
      ${pageHead('근무 입력', '날짜를 고르고 출근·퇴근 시간을 넣은 뒤 저장하세요.', monthNav())}
      <div class="grid lg:grid-cols-[340px_1fr] gap-4 items-start">
        ${card(`<div class="p-4">${calendar()}</div>`)}
        ${card(`<div class="px-5 pt-5 pb-3 flex flex-wrap justify-between items-center gap-2">
            <h2 class="font-black text-lg">${S.attDate.slice(5).replace('-', '월 ')}일 (${C.dowKo(S.attDate)})</h2>
            <span class="text-xs text-stone-500">근무시간 = 퇴근 − 출근 − 휴게</span></div>
          <div class="px-5">${emps.length ? emps.map(attRow).join('') : '<p class="py-8 text-center text-stone-400 text-sm">먼저 직원을 등록해 주세요.</p>'}</div>
          ${emps.length ? `<div class="p-5 pt-3"><button onclick="App.attSave()" class="btn w-full md:w-auto md:px-10 bg-meat-600 hover:bg-meat-700 text-white rounded-xl py-3 font-bold">이 날짜 저장</button></div>` : ''}`)}
      </div>`;
  };

  function pickDate(d) { S.attDate = d; render(); }

  function recalc(id) {
    const h = C.workHours(val('s_' + id), val('e_' + id), val('b_' + id));
    const el = $('h_' + id);
    el.textContent = h === null ? '-' : hrs(h);
    el.className = `num font-black text-lg ${h === null ? 'text-stone-300' : 'text-stone-800'}`;
  }

  async function attSave() {
    const records = [];
    for (const e of active()) {
      const start = val('s_' + e.id), end = val('e_' + e.id);
      if (!start && !end) continue;
      if (!start || !end) { toast(`${e.name}: 출근과 퇴근을 모두 넣어 주세요.`, 'err'); return; }
      const breakH = Number(val('b_' + e.id)) || 0;
      const note = val('n_' + e.id);
      const old = S.att.find(a => a.empId === e.id && a.date === S.attDate);
      if (old && old.start === start && old.end === end && old.breakH === breakH && (old.note || '') === note) continue;
      records.push({ date: S.attDate, empId: e.id, start, end, breakH, note });
    }
    if (!records.length) { toast('바뀐 내용이 없습니다.'); return; }
    const saved = await run('저장 중…', () => Api.call('saveAttendance', { records }));
    if (saved === FAIL) return;
    mergeAttendance(saved);
    S.sheetReady = null;
    render(); toast(`${saved.length}명 저장했습니다.`);
  }

  async function attDelete(empId) {
    const e = empById(empId);
    if (!confirm(`${S.attDate} ${e.name} 님 근무 기록을 지울까요?`)) return;
    const r = await run('지우는 중…', () => Api.call('deleteAttendance', { date: S.attDate, empId }));
    if (r === FAIL) return;
    S.att = S.att.filter(a => !(a.empId === empId && a.date === S.attDate));
    render();
  }

  // ─── 월 집계 ─────────────────────────────────────────
  pages.summary = () => {
    const sum = C.summarizeMonth(empsForMonth(), S.att, S.y, S.m);
    const dates = C.monthDates(S.y, S.m);
    const sheet = S.base.sheet;
    const th = 'px-3 py-2.5 font-medium whitespace-nowrap';
    const td = 'px-3 py-2.5 whitespace-nowrap num';
    const weekHead = sum.weeks.map((w, i) => `<th class="${th} text-center bg-amber-50/60">${i + 1}주<div class="text-[10px] font-normal text-stone-400">${w.start.slice(5).replace('-', '/')}~${w.end.slice(5).replace('-', '/')}</div></th>`).join('');
    const table = `<div class="scroll-x"><table class="w-full text-sm min-w-max">
      <thead class="text-xs text-stone-500 bg-stone-50"><tr>
        <th class="${th} text-left sticky-col bg-stone-50">이름</th>${weekHead}
        <th class="${th} text-right">월 근무</th><th class="${th} text-right">근무일</th><th class="${th} text-right">기본급</th>
        <th class="${th} text-right">주휴수당</th><th class="${th} text-right">지급 합계</th></tr></thead>
      <tbody>${sum.rows.map(r => `<tr class="border-t border-stone-100 bg-white">
        <td class="${td} sticky-col bg-white"><div class="font-bold">${esc(r.emp.name)}</div><div class="text-[11px] text-stone-400">${typeLabel(r.emp)} · ${r.emp.payType === 'monthly' ? '월급' : '시급 ' + r.emp.pay.toLocaleString()}</div></td>
        ${r.weeks.map(w => `<td class="${td} text-center bg-amber-50/30">${w.hours ? hrs(w.hours) : '<span class="text-stone-300">-</span>'}${w.holidayPay ? `<div class="text-[10px] text-meat-600">주휴 ${w.holidayPay.toLocaleString()}</div>` : ''}</td>`).join('')}
        <td class="${td} text-right font-bold">${hrs(r.monthHours)}</td><td class="${td} text-right">${r.workDays}일</td>
        <td class="${td} text-right">${won(r.basePay)}</td><td class="${td} text-right text-meat-600">${r.emp.payType === 'hourly' ? won(r.holidayPay) : '-'}</td>
        <td class="${td} text-right font-black">${won(r.total)}</td></tr>`).join('')}</tbody>
      <tfoot class="border-t-2 border-stone-300 bg-stone-50 font-bold"><tr>
        <td class="${td} sticky-col bg-stone-50">합계</td>
        ${sum.weeks.map((w, i) => `<td class="${td} text-center">${hrs(C.round2(sum.rows.reduce((s, r) => s + r.weeks[i].hours, 0)))}</td>`).join('')}
        <td class="${td} text-right">${hrs(sum.totals.monthHours)}</td><td></td><td class="${td} text-right">${won(sum.totals.basePay)}</td>
        <td class="${td} text-right text-meat-600">${won(sum.totals.holidayPay)}</td><td class="${td} text-right text-base">${won(sum.totals.total)}</td></tr></tfoot>
      </table></div>`;

    const daily = `<div class="scroll-x"><table class="text-xs min-w-max">
      <thead class="bg-stone-50 text-stone-500"><tr><th class="px-3 py-2 text-left sticky-col bg-stone-50">이름</th>
        ${dates.map(d => { const w = C.parseYmd(d).getDay(); return `<th class="px-1.5 py-2 w-9 text-center ${w === 0 ? 'text-red-500' : w === 6 ? 'text-blue-500' : ''}">${Number(d.slice(8))}<div class="font-normal">${C.dowKo(d)}</div></th>`; }).join('')}
        <th class="px-3 py-2 text-right">합계</th></tr></thead>
      <tbody>${sum.rows.map(r => `<tr class="border-t border-stone-100 bg-white"><td class="px-3 py-2 font-bold sticky-col bg-white whitespace-nowrap">${esc(r.emp.name)}</td>
        ${dates.map(d => `<td class="px-1.5 py-2 text-center num">${r.days[d] || '<span class="text-stone-200">·</span>'}</td>`).join('')}
        <td class="px-3 py-2 text-right font-bold num">${r.monthHours}</td></tr>`).join('')}</tbody>
      <tfoot class="border-t-2 border-stone-300 bg-stone-50 font-bold"><tr><td class="px-3 py-2 sticky-col bg-stone-50">합계</td>
        ${dates.map(d => `<td class="px-1.5 py-2 text-center num">${sum.dayTotals[d] || ''}</td>`).join('')}
        <td class="px-3 py-2 text-right num">${sum.totals.monthHours}</td></tr></tfoot></table></div>`;

    const xlsx = `https://docs.google.com/spreadsheets/d/${sheet.id}/export?format=xlsx`;
    return `
      ${pageHead('월 집계', '일·주(월~일)·월 근무시간과 주휴수당. 세금은 넣지 않습니다.', monthNav())}
      ${card(`<div class="p-5 flex flex-wrap gap-3 items-center justify-between">
        <div class="text-sm"><b>PC로 옮기기</b><div class="text-stone-500 text-xs mt-0.5">근무를 저장하면 구글 시트 '근무_${C.ym(S.y, S.m)}' 탭이 자동으로 새로 만들어집니다.</div></div>
        <div class="flex flex-wrap gap-2">
          <button onclick="App.buildSheet()" class="btn px-4 py-2.5 rounded-xl border border-stone-300 text-sm hover:bg-stone-50">시트 다시 만들기</button>
          <a href="${esc(sheet.url)}${S.sheetReady ? '#gid=' + S.sheetReady : ''}" target="_blank" rel="noopener" class="btn px-4 py-2.5 rounded-xl border border-stone-300 text-sm hover:bg-stone-50">구글 시트 열기</a>
          <a href="${esc(xlsx)}" target="_blank" rel="noopener" class="btn px-4 py-2.5 rounded-xl bg-meat-600 hover:bg-meat-700 text-white text-sm font-bold">엑셀 파일 받기</a>
        </div></div>`, 'mb-4 no-print')}
      ${card(table, 'overflow-hidden mb-4')}
      <p class="text-xs text-stone-500 mb-6 leading-relaxed">· 주휴수당: 시급 직원이 한 주(월~일) 15시간 이상이면 <b>주 근무시간 ÷ 40 × 8 × 시급</b> (40시간까지).<br>
        · 달을 걸친 주는 그 주 일요일이 있는 달에 넣습니다. 그래서 1주에는 지난달 날짜가 들어갈 수 있고, 이 달 마지막 며칠은 다음 달 1주로 넘어갑니다.</p>
      <div class="flex items-center justify-between mb-3 no-print"><h2 class="font-black text-lg">일별 근무시간</h2>
        <button onclick="App.toggleDaily()" class="text-sm text-meat-600 hover:underline">${S.showDaily ? '접기' : '펼치기'}</button></div>
      ${S.showDaily ? card(daily, 'overflow-hidden') : ''}`;
  };

  async function buildSheet() {
    const r = await run('구글 시트 만드는 중…', () => Api.call('buildMonth', { ym: C.ym(S.y, S.m) }));
    if (r === FAIL) return;
    S.sheetReady = r.gid;
    render(); toast(`'${r.name}' 탭을 만들었습니다.`);
  }

  // ─── 설정 ────────────────────────────────────────────
  pages.settings = () => {
    const st = S.base.settings, conn = Api.getConn() || {};
    const hasLegacy = !!localStorage.getItem(LEGACY_KEY);
    return `
      ${pageHead('설정')}
      <div class="grid gap-4 max-w-2xl">
        ${card(`<div class="p-6 space-y-4"><h2 class="font-bold">매장</h2>
          <div class="grid grid-cols-[1fr_120px] gap-3">
            ${field('매장명', `<input id="stName" class="${inputCls}" value="${esc(st.storeName)}">`)}
            ${field('기본 휴게(시간)', `<input id="stBreak" type="number" step="0.5" min="0" class="${inputCls}" value="${esc(st.defaultBreak)}">`)}
          </div>
          <button onclick="App.saveSettings()" class="btn bg-meat-600 hover:bg-meat-700 text-white px-5 py-2.5 rounded-xl text-sm font-bold">저장</button></div>`)}
        ${card(`<div class="p-6"><h2 class="font-bold mb-1">구글 시트</h2>
          <p class="text-xs text-stone-500 mb-4 break-all">연결된 주소: ${esc(conn.url || '')}</p>
          <div class="mb-4 rounded-xl bg-stone-50 border border-stone-200 p-4">
            <div class="text-sm font-bold mb-1">다른 기기·점장님 연결하기</div>
            <p class="text-xs text-stone-500 mb-3">링크를 보내면 받는 사람은 주소를 적을 필요 없이 <b>비밀번호만</b> 넣으면 됩니다. 비밀번호는 링크에 들어가지 않으니 따로 알려주세요.</p>
            <button onclick="App.copyConnectLink()" class="btn px-4 py-2.5 rounded-xl bg-meat-600 hover:bg-meat-700 text-white text-sm font-bold">연결 링크 복사</button>
          </div>
          <div class="flex flex-wrap gap-2">
            <a href="${esc(S.base.sheet.url)}" target="_blank" rel="noopener" class="btn px-4 py-2.5 rounded-xl border border-stone-300 text-sm">시트 열기</a>
            <button onclick="App.reloadBase()" class="btn px-4 py-2.5 rounded-xl border border-stone-300 text-sm">새로 불러오기</button>
            <button onclick="App.disconnect()" class="btn px-4 py-2.5 rounded-xl border border-red-200 text-red-600 text-sm">이 기기 연결 끊기</button>
          </div></div>`)}
        ${card(`<div class="p-6"><h2 class="font-bold mb-1">예전 앱 데이터 옮기기</h2>
          <p class="text-xs text-stone-500 mb-4">예전 앱은 기기마다 따로 저장했습니다. 예전 앱을 쓰던 기기에서 한 번만 누르면 직원·근무·메뉴가 구글 시트로 올라갑니다. 같은 기록은 두 번 올라가지 않습니다.</p>
          <div class="flex flex-wrap gap-2">
            ${hasLegacy ? '<button onclick="App.importLegacy()" class="btn px-4 py-2.5 rounded-xl bg-stone-800 text-white text-sm">이 기기의 예전 데이터 올리기</button>' : '<span class="text-sm text-stone-400 py-2.5">이 기기에는 예전 데이터가 없습니다.</span>'}
            <button onclick="document.getElementById('legacyFile').click()" class="btn px-4 py-2.5 rounded-xl border border-stone-300 text-sm">백업 파일(.json)로 올리기</button>
            <input type="file" id="legacyFile" accept=".json" class="hidden" onchange="App.importLegacyFile(event)">
          </div></div>`)}
      </div>`;
  };

  async function saveSettings() {
    const r = await run('저장 중…', () => Api.call('saveSettings', { storeName: val('stName'), defaultBreak: Number(val('stBreak')) }));
    if (r === FAIL) return;
    S.base = { ...S.base, settings: r };
    render(); toast('저장했습니다.');
  }

  function disconnect() {
    if (!confirm('이 기기에서 구글 시트 연결을 끊을까요? 시트의 데이터는 지워지지 않습니다.')) return;
    Api.clearConn();
    S.base = null;
    setupPage();
  }

  // 예전 앱 데이터 → 새 형식
  function hashId(prefix, text) {
    let h = 0;
    for (const ch of String(text)) h = (h * 31 + ch.charCodeAt(0)) | 0;
    return prefix + (h >>> 0).toString(36);
  }

  function convertLegacy(old) {
    const emps = (old.employees || []).filter(e => e && e.id && e.name).map(e => ({
      id: e.id, name: e.name, type: e.employeeType === 'full' ? 'full' : 'part', position: e.position || '',
      payType: e.payType === 'monthly' ? 'monthly' : 'hourly', pay: Number(e.basePay) || 0,
      phone: e.phone || '', startDate: e.startDate || '', active: e.active !== false,
    }));
    const names = Object.fromEntries(emps.map(e => [e.id, e.name]));
    const attendance = (old.attendance || []).filter(a => a && names[a.employeeId] && /^\d{4}-\d{2}-\d{2}$/.test(a.date)).map(a => ({
      id: hashId('L', a.date + a.employeeId), date: a.date, empId: a.employeeId, name: names[a.employeeId],
      start: a.startTime || '', end: a.endTime || '', breakH: LEGACY_BREAK,
      hours: C.workHours(a.startTime, a.endTime, LEGACY_BREAK) ?? (Number(a.hours) || 0), note: a.note || '', updated: '예전 앱',
    }));
    const week = C.mondayOf(C.today());
    const ingredients = [], prices = [], menus = [], menuItems = [];
    const ingByName = {};
    (old.menuItems || []).forEach(m => {
      if (!m || !m.name) return;
      const menuId = m.id || hashId('M', m.name);
      menus.push({ id: menuId, name: m.name, salePrice: Number(m.salePrice) || 0, active: true });
      (m.ingredients || []).forEach(i => {
        if (!i || !i.name) return;
        if (!ingByName[i.name]) {
          const id = hashId('I', i.name);
          ingByName[i.name] = id;
          ingredients.push({ id, name: i.name, unit: 'kg', note: '예전 앱', active: true });
          if (Number(i.unitPrice) > 0) prices.push({ week, ingId: id, name: i.name, price: Number(i.unitPrice), updated: '예전 앱' });
        }
        menuItems.push({ menuId, menuName: m.name, ingId: ingByName[i.name], ingName: i.name, qty: Number(i.amount) || 0 });
      });
    });
    return { employees: emps, attendance, ingredients, prices, menus, menuItems };
  }

  async function uploadLegacy(old) {
    const data = convertLegacy(old);
    const total = data.employees.length + data.attendance.length + data.menus.length;
    if (!total) { toast('옮길 데이터가 없습니다.', 'err'); return; }
    if (!confirm(`직원 ${data.employees.length}명, 근무 ${data.attendance.length}건, 메뉴 ${data.menus.length}개를 구글 시트로 올릴까요?`)) return;
    const r = await run('올리는 중… (조금 걸립니다)', () => Api.call('importLegacy', data));
    if (r === FAIL) return;
    alert(`올리기 완료\n새로 추가: 직원 ${r.employees}명, 근무 ${r.attendance}건, 재료 ${r.ingredients}개, 메뉴 ${r.menus}개\n(이미 있던 것은 건너뜀)`);
    reloadBase();
  }

  function importLegacy() {
    try { uploadLegacy(JSON.parse(localStorage.getItem(LEGACY_KEY))); } catch { toast('예전 데이터를 읽지 못했습니다.', 'err'); }
  }

  function importLegacyFile(ev) {
    const file = ev.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { try { uploadLegacy(JSON.parse(reader.result)); } catch { toast('올바른 백업 파일이 아닙니다.', 'err'); } };
    reader.readAsText(file);
    ev.target.value = '';
  }

  $('modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });

  return {
    S, C, FAIL, newId, upsertById, esc, won, hrs, $, val, run, toast, modal, closeModal, modalButtons, field, inputCls, card, pageHead, pages, render,
    start, go, connect, reloadBase, disconnect, shiftMonth, copyConnectLink,
    empModal, empSave, empActive, toggleRetired: () => { S.showRetired = !S.showRetired; render(); },
    pickDate, recalc, attSave, attDelete,
    buildSheet, toggleDaily: () => { S.showDaily = !S.showDaily; render(); },
    saveSettings, importLegacy, importLegacyFile,
    goCost: tab => { Cost.setTab(tab); go('cost'); },
    _convertLegacy: convertLegacy,
  };
})();
