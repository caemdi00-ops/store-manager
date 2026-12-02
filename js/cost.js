// 원가 화면: 메뉴는 한 번 등록해 두고, 매주 재료 단가만 바꾼다.
const Cost = (() => {
  const A = App, C = Calc;
  let tab = 'menus';                 // menus | prices | manage
  let week = C.mondayOf(C.today());
  let openMenu = null;
  let showInactive = false;

  const byName = (a, b) => a.name.localeCompare(b.name, 'ko');
  const base = () => A.S.base;
  const ingMap = () => Object.fromEntries(base().ingredients.map(g => [g.id, g]));
  const activeIngs = () => base().ingredients.filter(g => g.active).sort(byName);
  const activeMenus = () => base().menus.filter(m => m.active).sort(byName);
  const short = w => w.slice(5).replace('-', '/');
  const weekLabel = w => `${short(w)}(월) ~ ${short(C.addDays(w, 6))}(일)`;
  const unitText = u => (C.UNITS[u] ? `원/${u}` : '');
  const rateColor = r => (r >= 45 ? 'text-red-600' : r >= 35 ? 'text-amber-600' : 'text-emerald-700');

  function setTab(t) { tab = t; }
  function setWeek(d) { week = d === 0 ? C.mondayOf(C.today()) : C.addDays(week, d * 7); A.render(); }

  function page() {
    const tabs = [['menus', '메뉴 원가'], ['prices', '주별 단가 입력'], ['manage', '메뉴·재료 관리']];
    const isThisWeek = week === C.mondayOf(C.today());
    const nav = `<div class="flex items-center bg-white border border-stone-300 rounded-xl overflow-hidden">
      <button onclick="Cost.setWeek(-1)" class="btn px-3 py-2 hover:bg-stone-100" aria-label="이전 주">‹</button>
      <span class="px-2 text-sm font-bold num">${weekLabel(week)}</span>
      <button onclick="Cost.setWeek(1)" class="btn px-3 py-2 hover:bg-stone-100" aria-label="다음 주">›</button></div>
      ${isThisWeek ? '' : '<button onclick="Cost.setWeek(0)" class="text-sm text-meat-600 hover:underline">이번 주</button>'}`;
    return `
      ${A.pageHead('원가', '메뉴는 한 번만 등록하고, 매주 바뀐 재료 단가만 고치면 됩니다.', tab === 'manage' ? '' : nav)}
      <div class="flex gap-1 bg-stone-200/60 p-1 rounded-xl mb-5 w-full md:w-max">
        ${tabs.map(([id, label]) => `<button onclick="Cost.setTab('${id}');App.render()" class="btn flex-1 md:flex-none px-4 py-2 rounded-lg text-sm ${tab === id ? 'bg-white shadow font-bold text-meat-700' : 'text-stone-600'}">${label}</button>`).join('')}
      </div>
      ${tab === 'menus' ? menusTab() : tab === 'prices' ? pricesTab() : manageTab()}`;
  }

  // ─── 메뉴 원가 ───────────────────────────────────────
  function menusTab() {
    const menus = activeMenus();
    if (!menus.length) return A.card(`<div class="p-10 text-center text-stone-500 text-sm">등록된 메뉴가 없습니다.<br>
      <button onclick="Cost.setTab('manage');App.render()" class="mt-3 text-meat-600 font-bold hover:underline">메뉴·재료 등록하러 가기</button></div>`);
    const ings = ingMap(), prices = base().prices, prev = C.addDays(week, -7);
    return `<div class="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">${menus.map(m => {
      const c = C.menuCost(m, ings, prices, week);
      const p = C.menuCost(m, ings, prices, prev);
      const diff = c.cost - p.cost;
      const open = openMenu === m.id;
      return A.card(`<button onclick="Cost.toggleMenu('${m.id}')" class="w-full text-left p-5">
        <div class="flex justify-between items-start gap-3">
          <div><div class="font-bold text-lg leading-tight">${A.esc(m.name)}</div><div class="text-xs text-stone-500 mt-1">판매가 ${A.won(m.salePrice)}</div></div>
          <div class="text-right"><div class="text-3xl font-black num ${rateColor(c.rate)}">${c.rate}<span class="text-base">%</span></div><div class="text-[11px] text-stone-400">원가율</div></div>
        </div>
        <div class="mt-4 flex justify-between items-end text-sm">
          <div>원가 <b class="num">${A.won(c.cost)}</b></div>
          <div class="text-xs num ${diff > 0 ? 'text-red-600' : diff < 0 ? 'text-emerald-700' : 'text-stone-400'}">지난주보다 ${diff === 0 ? '변동 없음' : (diff > 0 ? '▲ ' : '▼ ') + A.won(Math.abs(diff))}</div>
        </div>
        ${c.missing.length ? `<div class="mt-3 text-xs bg-amber-50 text-amber-700 rounded-lg px-3 py-2">단가 없음: ${A.esc(c.missing.join(', '))}</div>` : ''}
        ${open ? `<div class="mt-4 border-t border-stone-100 pt-3 space-y-1.5 text-xs">${c.lines.map(l => `
          <div class="flex justify-between gap-2"><span>${A.esc(l.name)} <span class="text-stone-400">${l.qty}${A.esc(l.useUnit)}</span></span>
          <span class="num text-stone-500">${l.price === null ? '단가 없음' : `${l.price.toLocaleString()}${unitText(ings[l.ingId] && ings[l.ingId].unit)} → <b class="text-stone-800">${A.won(l.cost)}</b>`}</span></div>`).join('')}</div>` : ''}
      </button>`);
    }).join('')}</div>`;
  }

  function toggleMenu(id) { openMenu = openMenu === id ? null : id; A.render(); }

  // ─── 주별 단가 입력 ──────────────────────────────────
  function pricesTab() {
    const ings = activeIngs();
    if (!ings.length) return A.card(`<div class="p-10 text-center text-stone-500 text-sm">등록된 재료가 없습니다.<br>
      <button onclick="Cost.setTab('manage');App.render()" class="mt-3 text-meat-600 font-bold hover:underline">재료 등록하러 가기</button></div>`);
    const prices = base().prices, prev = C.addDays(week, -7);
    const entered = ings.filter(g => prices.some(p => p.week === week && p.ingId === g.id)).length;
    return A.card(`
      <div class="px-5 pt-5 pb-3 flex flex-wrap justify-between gap-3 items-center">
        <div><h2 class="font-black text-lg">${weekLabel(week)} 단가</h2>
          <p class="text-xs text-stone-500 mt-0.5">바뀐 재료만 고치세요. 비워 두면 지난 단가가 그대로 쓰입니다. (이번 주 입력 ${entered}/${ings.length})</p></div>
        <button onclick="Cost.fillPrev()" class="btn px-3 py-2 rounded-xl border border-stone-300 text-sm">빈 칸을 지난 단가로 채우기</button>
      </div>
      <div class="px-5">${ings.map(g => {
        const own = prices.find(p => p.week === week && p.ingId === g.id);
        const last = C.effectivePrice(prices, g.id, prev);
        return `<div class="py-3 border-t border-stone-100 grid grid-cols-[1fr_auto] gap-3 items-center">
          <div><div class="font-bold">${A.esc(g.name)}</div>
            <div class="text-xs text-stone-400">지난 단가 ${last ? `${last.price.toLocaleString()}${unitText(g.unit)} (${short(last.week)}주)` : '없음'}</div></div>
          <label class="flex items-center gap-2 text-sm"><input type="number" inputmode="numeric" min="0" id="pr_${g.id}" data-last="${last ? last.price : ''}" value="${own ? own.price : ''}"
            placeholder="${last ? last.price : '단가'}" class="w-32 border ${own ? 'border-meat-500 bg-meat-50' : 'border-stone-300'} rounded-lg px-3 py-2 text-right num">
            <span class="text-xs text-stone-500 w-12">${unitText(g.unit)}</span></label>
        </div>`;
      }).join('')}</div>
      <div class="p-5"><button onclick="Cost.savePrices()" class="btn w-full md:w-auto md:px-10 bg-meat-600 hover:bg-meat-700 text-white rounded-xl py-3 font-bold">단가 저장</button></div>`);
  }

  function fillPrev() {
    activeIngs().forEach(g => {
      const el = A.$('pr_' + g.id);
      if (el && !el.value && el.dataset.last) el.value = el.dataset.last;
    });
  }

  async function savePrices() {
    const prices = base().prices;
    const changes = [];
    for (const g of activeIngs()) {
      const raw = A.val('pr_' + g.id);
      const price = raw === '' ? 0 : Number(raw);
      if (raw !== '' && !(price > 0)) { A.toast(`${g.name}: 단가를 확인해 주세요.`, 'err'); return; }
      const own = prices.find(p => p.week === week && p.ingId === g.id);
      if ((own ? own.price : 0) !== price) changes.push({ ingId: g.id, price });
    }
    if (!changes.length) { A.toast('바뀐 단가가 없습니다.'); return; }
    const list = await A.run('단가 저장 중…', () => Api.call('savePrices', { week, prices: changes }));
    if (list === A.FAIL) return;
    A.S.base = { ...base(), prices: list };
    A.render(); A.toast(`${changes.length}개 단가를 저장했습니다.`);
  }

  // ─── 메뉴·재료 관리 ──────────────────────────────────
  function manageTab() {
    const ings = base().ingredients.filter(g => showInactive || g.active).sort(byName);
    const menus = base().menus.filter(m => showInactive || m.active).sort(byName);
    const im = ingMap();
    const hiddenCount = base().ingredients.filter(g => !g.active).length + base().menus.filter(m => !m.active).length;
    const row = (name, sub, isActive, editFn, toggleFn) => `<li class="py-3 border-t border-stone-100 first:border-0 flex justify-between items-center gap-3 ${isActive ? '' : 'opacity-50'}">
      <div><div class="font-medium">${name}</div><div class="text-xs text-stone-400">${sub}</div></div>
      <div class="flex gap-3 text-sm shrink-0"><button onclick="${editFn}" class="text-meat-600 hover:underline">수정</button>
        <button onclick="${toggleFn}" class="text-stone-500 hover:underline">${isActive ? '사용 중지' : '다시 사용'}</button></div></li>`;
    return `<div class="grid lg:grid-cols-2 gap-4 items-start">
      ${A.card(`<div class="p-5"><div class="flex justify-between items-center mb-2"><h2 class="font-black text-lg">메뉴 ${activeMenus().length}개</h2>
        <button onclick="Cost.menuModal()" class="btn bg-meat-600 hover:bg-meat-700 text-white px-4 py-2 rounded-xl text-sm font-bold">+ 메뉴</button></div>
        ${menus.length ? `<ul>${menus.map(m => row(A.esc(m.name), `판매가 ${A.won(m.salePrice)} · 재료 ${m.items.length}개 (${A.esc(m.items.map(it => (im[it.ingId] || {}).name).filter(Boolean).slice(0, 3).join(', '))}${m.items.length > 3 ? ' …' : ''})`,
          m.active, `Cost.menuModal('${m.id}')`, `Cost.menuActive('${m.id}', ${!m.active})`)).join('')}</ul>` : '<p class="text-sm text-stone-400 py-4">재료를 먼저 등록한 뒤 메뉴를 만드세요.</p>'}</div>`)}
      ${A.card(`<div class="p-5"><div class="flex justify-between items-center mb-2"><h2 class="font-black text-lg">재료 ${activeIngs().length}개</h2>
        <button onclick="Cost.ingModal()" class="btn bg-stone-800 text-white px-4 py-2 rounded-xl text-sm font-bold">+ 재료</button></div>
        ${ings.length ? `<ul>${ings.map(g => row(A.esc(g.name), `단가 단위 ${unitText(g.unit)} · 메뉴엔 ${C.UNITS[g.unit] ? C.UNITS[g.unit].use : ''} 단위로 넣음${g.note ? ' · ' + A.esc(g.note) : ''}`,
          g.active, `Cost.ingModal('${g.id}')`, `Cost.ingActive('${g.id}', ${!g.active})`)).join('')}</ul>` : '<p class="text-sm text-stone-400 py-4">예: 삼겹살(kg), 계란(개)</p>'}</div>`)}
      </div>
      ${hiddenCount ? `<button onclick="Cost.toggleInactive()" class="mt-4 text-sm text-stone-500 hover:underline">${showInactive ? '사용 중지한 것 숨기기' : `사용 중지한 것 보기 (${hiddenCount})`}</button>` : ''}`;
  }

  function unitOptions(sel) {
    return Object.entries(C.UNITS).map(([u, info]) => `<option value="${u}" ${u === sel ? 'selected' : ''}>${u === info.use ? `${u}당 가격` : `${u}당 가격 (메뉴엔 ${info.use}로 입력)`}</option>`).join('');
  }

  function ingModal(id) {
    const g = id ? ingMap()[id] : { unit: 'kg' };
    A.modal(`<h3 class="text-lg font-black mb-4">${id ? '재료 수정' : '재료 추가'}</h3>
      <div class="space-y-3">
        ${A.field('재료명 *', `<input id="gName" class="${A.inputCls}" value="${A.esc(g.name)}" placeholder="예: 한우 등심">`)}
        ${A.field('단가 단위 *', `<select id="gUnit" class="${A.inputCls}">${unitOptions(g.unit)}</select>`)}
        ${id ? '' : A.field(`이번 주(${short(C.mondayOf(C.today()))}) 단가 (선택)`, `<input id="gPrice" type="number" inputmode="numeric" class="${A.inputCls}" placeholder="나중에 넣어도 됩니다">`)}
        ${A.field('메모', `<input id="gNote" class="${A.inputCls}" value="${A.esc(g.note)}" placeholder="거래처 등">`)}
      </div>
      ${A.modalButtons('저장', `Cost.ingSave('${id || A.newId()}')`)}`);
  }

  // 재료 저장과 첫 단가 저장을 따로 처리: 단가 저장이 실패해도 재료는 화면에 반영되고, 다시 눌러도 중복되지 않는다
  async function ingSave(id) {
    const old = ingMap()[id];
    const ing = { ...(old || {}), id, name: A.val('gName'), unit: A.val('gUnit'), note: A.val('gNote'), active: old ? old.active : true };
    const price = A.$('gPrice') ? Number(A.val('gPrice')) || 0 : 0;
    if (!ing.name) { A.toast('재료명을 입력해 주세요.', 'err'); return; }
    const saved = await A.run('저장 중…', () => Api.call('saveIngredient', { ing }));
    if (saved === A.FAIL) return;
    A.S.base = { ...base(), ingredients: A.upsertById(base().ingredients, saved) };
    if (price > 0) {
      const prices = await A.run('단가 저장 중…', () => Api.call('savePrices', { week: C.mondayOf(C.today()), prices: [{ ingId: saved.id, price }] }));
      if (prices === A.FAIL) { A.closeModal(); A.render(); A.toast('재료는 저장했지만 단가는 저장하지 못했습니다. [주별 단가 입력]에서 넣어 주세요.', 'err'); return; }
      A.S.base = { ...base(), prices };
    }
    A.closeModal(); A.render(); A.toast('저장했습니다.');
  }

  async function ingActive(id, on) {
    const g = ingMap()[id];
    if (!on && !confirm(`'${g.name}'을(를) 사용 중지할까요? 이 재료가 들어간 메뉴 원가에는 계속 계산됩니다.`)) return;
    const saved = await A.run('저장 중…', () => Api.call('setIngredientActive', { id, active: on }));
    if (saved === A.FAIL) return;
    A.S.base = { ...base(), ingredients: base().ingredients.map(x => (x.id === id ? saved : x)) };
    A.render();
  }

  function itemRow(it = {}) {
    const ings = activeIngs();
    const im = ingMap();
    const unit = im[it.ingId] ? C.UNITS[im[it.ingId].unit].use : (ings[0] ? C.UNITS[ings[0].unit].use : '');
    const opts = ings.map(g => `<option value="${g.id}" data-use="${C.UNITS[g.unit].use}" ${g.id === it.ingId ? 'selected' : ''}>${A.esc(g.name)}</option>`).join('')
      + (it.ingId && im[it.ingId] && !im[it.ingId].active ? `<option value="${it.ingId}" data-use="${unit}" selected>${A.esc(im[it.ingId].name)} (사용 중지)</option>` : '');
    return `<div class="mi-row flex gap-2 items-center">
      <select class="mi-ing flex-1 border border-stone-300 rounded-lg px-2 py-2 text-sm bg-white" onchange="this.parentElement.querySelector('.mi-unit').textContent=this.selectedOptions[0].dataset.use">${opts}</select>
      <input type="number" inputmode="decimal" min="0" class="mi-qty w-24 border border-stone-300 rounded-lg px-2 py-2 text-sm text-right" value="${A.esc(it.qty)}" placeholder="사용량">
      <span class="mi-unit w-8 text-xs text-stone-500">${A.esc(unit)}</span>
      <button onclick="this.parentElement.remove()" class="text-stone-400 hover:text-red-600 px-1" aria-label="재료 빼기">✕</button></div>`;
  }

  function menuModal(id) {
    if (!activeIngs().length) { A.toast('재료를 먼저 등록해 주세요.', 'err'); return; }
    const m = id ? base().menus.find(x => x.id === id) : { items: [{}] };
    A.modal(`<h3 class="text-lg font-black mb-4">${id ? '메뉴 수정' : '메뉴 추가'}</h3>
      <div class="space-y-3">
        <div class="grid grid-cols-[1fr_130px] gap-3">
          ${A.field('메뉴명 *', `<input id="mName" class="${A.inputCls}" value="${A.esc(m.name)}" placeholder="예: 한우 등심 1인분">`)}
          ${A.field('판매가(원) *', `<input id="mPrice" type="number" inputmode="numeric" class="${A.inputCls}" value="${A.esc(m.salePrice)}">`)}
        </div>
        <div><div class="text-xs text-stone-500 mb-1">들어가는 재료와 1인분 사용량 *</div>
          <div id="miList" class="space-y-2">${(m.items.length ? m.items : [{}]).map(itemRow).join('')}</div>
          <button onclick="document.getElementById('miList').insertAdjacentHTML('beforeend', Cost.itemRow())" class="mt-2 text-sm text-meat-600 font-bold hover:underline">+ 재료 더하기</button></div>
        <p class="text-xs text-stone-500 bg-stone-50 rounded-xl px-3 py-2">한 번 저장하면 매주 단가만 바꾸면 됩니다. 원가는 그 주 단가로 자동 계산됩니다.</p>
      </div>
      ${A.modalButtons('저장', `Cost.menuSave('${id || A.newId()}')`)}`);
  }

  async function menuSave(id) {
    const items = [...document.querySelectorAll('#miList .mi-row')].map(r => ({
      ingId: r.querySelector('.mi-ing').value, qty: Number(r.querySelector('.mi-qty').value),
    }));
    const old = base().menus.find(x => x.id === id);
    const menu = { id, name: A.val('mName'), salePrice: Number(A.val('mPrice')), items, active: old ? old.active : true };
    if (!menu.name) { A.toast('메뉴명을 입력해 주세요.', 'err'); return; }
    if (!(menu.salePrice > 0)) { A.toast('판매가를 입력해 주세요.', 'err'); return; }
    if (items.some(it => !(it.qty > 0))) { A.toast('재료마다 사용량을 넣어 주세요.', 'err'); return; }
    const ids = items.map(it => it.ingId);
    if (new Set(ids).size !== ids.length) { A.toast('같은 재료가 두 번 들어갔습니다.', 'err'); return; }
    const saved = await A.run('저장 중…', () => Api.call('saveMenu', { menu }));
    if (saved === A.FAIL) return;
    const list = A.upsertById(base().menus, saved);
    A.S.base = { ...base(), menus: list };
    A.closeModal(); A.render(); A.toast('저장했습니다.');
  }

  async function menuActive(id, on) {
    const m = base().menus.find(x => x.id === id);
    if (!on && !confirm(`'${m.name}' 메뉴를 사용 중지할까요?`)) return;
    const saved = await A.run('저장 중…', () => Api.call('setMenuActive', { id, active: on }));
    if (saved === A.FAIL) return;
    A.S.base = { ...base(), menus: base().menus.map(x => (x.id === id ? { ...x, active: saved.active } : x)) };
    A.render();
  }

  A.pages.cost = page;

  return {
    setTab, setWeek, toggleMenu, fillPrev, savePrices, ingModal, ingSave, ingActive, itemRow, menuModal, menuSave, menuActive,
    toggleInactive: () => { showInactive = !showInactive; A.render(); },
  };
})();
