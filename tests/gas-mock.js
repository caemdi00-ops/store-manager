// 가짜 구글 시트 + Code.gs 불러오기 (시험·로컬 확인용)
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

function makeSheetMock() {
  let nextId = 1;
  class Range {
    constructor(sh, r, c, nr, nc) {
      if (r < 1 || c < 1 || nr < 1 || nc < 1 || r + nr - 1 > sh.maxRows || c + nc - 1 > sh.maxCols) {
        throw new Error(`범위 밖: ${sh.name} r${r} c${c} ${nr}x${nc} (max ${sh.maxRows}x${sh.maxCols})`);
      }
      Object.assign(this, { sh, r, c, nr, nc });
    }
    getValues() {
      return Array.from({ length: this.nr }, (_, i) => Array.from({ length: this.nc }, (_, j) => {
        const row = this.sh.data[this.r - 1 + i];
        return row && row[this.c - 1 + j] !== undefined ? row[this.c - 1 + j] : '';
      }));
    }
    setValues(v) {
      if (v.length !== this.nr || v.some(row => row.length !== this.nc)) throw new Error(`크기 불일치 ${this.sh.name}: ${v.length}x${v[0] && v[0].length} vs ${this.nr}x${this.nc}`);
      v.forEach((row, i) => row.forEach((x, j) => {
        const ri = this.r - 1 + i;
        this.sh.data[ri] = this.sh.data[ri] || [];
        this.sh.data[ri][this.c - 1 + j] = x;
      }));
      return this;
    }
    clearContent() { this.setValues(Array.from({ length: this.nr }, () => Array(this.nc).fill(''))); return this; }
  }
  ['setNumberFormat', 'setFontWeight', 'setBackground', 'setWrap', 'setHorizontalAlignment', 'setVerticalAlignment',
    'setFontSize', 'setFontColor', 'setBorder'].forEach(m => { Range.prototype[m] = function () { return this; }; });

  class Sheet {
    constructor(name) { Object.assign(this, { name, data: [], maxRows: 1000, maxCols: 26, id: nextId++ }); }
    getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
    getLastRow() {
      for (let i = this.data.length - 1; i >= 0; i--) if (this.data[i] && this.data[i].some(x => x !== '' && x !== undefined)) return i + 1;
      return 0;
    }
    getMaxRows() { return this.maxRows; }
    getMaxColumns() { return this.maxCols; }
    insertRowsAfter(_a, n) { this.maxRows += n; }
    insertColumnsAfter(_a, n) { this.maxCols += n; }
    clear() { this.data = []; }
    getName() { return this.name; }
    getSheetId() { return this.id; }
  }
  ['setFrozenRows', 'setFrozenColumns', 'setColumnWidth', 'setColumnWidths', 'setRowHeight'].forEach(m => { Sheet.prototype[m] = () => {}; });

  const sheets = [new Sheet('시트1')];
  const ss = {
    getSheetByName: n => sheets.find(s => s.name === n) || null,
    insertSheet: n => { const s = new Sheet(n); sheets.push(s); return s; },
    deleteSheet: s => sheets.splice(sheets.indexOf(s), 1),
    getId: () => 'SHEETID', getUrl: () => 'https://docs.google.com/spreadsheets/d/SHEETID/edit',
  };
  return { ss, sheets };
}

function loadGas() {
  const { ss, sheets } = makeSheetMock();
  const props = {};
  const ctx = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, BorderStyle: { SOLID: 'solid' } },
    Utilities: {
      formatDate: (d, _tz, fmt) => {
        const p = n => String(n).padStart(2, '0');
        const s = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
        const t = `${p(d.getHours())}:${p(d.getMinutes())}`;
        return fmt === 'yyyy-MM-dd' ? s : fmt === 'HH:mm' ? t : `${s} ${t}`;
      },
      getUuid: () => crypto.randomUUID(),
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    CacheService: (() => { const m = {}; return { getScriptCache: () => ({ get: k => m[k] || null, put: (k, v) => { m[k] = v; } }) }; })(),
    LockService:{ getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    ContentService: { createTextOutput: s => ({ body: s, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
  };
  vm.createContext(ctx);
  const root = path.join(__dirname, '..');
  vm.runInContext(fs.readFileSync(path.join(root, 'js', 'calc.js'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'apps_script', 'Code.gs'), 'utf8'), ctx);
  props.APP_KEY = '1234';
  const call = (action, payload, key = '1234') => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ action, key, payload }) } }).body);
  return { call, sheets, ctx };
}

module.exports = { loadGas };
