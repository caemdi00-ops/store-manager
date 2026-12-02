// 구글 시트(Apps Script 웹 앱)와 주고받기
// 연결 정보(주소·비밀번호)만 이 기기에 저장하고, 실제 데이터는 모두 구글 시트에 있다.
const Api = (() => {
  const CONN_KEY = 'woojin_store_conn_v2';
  const TIMEOUT_MS = 120000;   // 저장 때 달별 시트까지 다시 만들어서 오래 걸릴 수 있다

  function getConn() {
    try { return JSON.parse(localStorage.getItem(CONN_KEY)) || null; } catch { return null; }
  }
  function setConn(url, key) {
    localStorage.setItem(CONN_KEY, JSON.stringify({ url: url.trim(), key: key.trim() }));
  }
  function clearConn() { localStorage.removeItem(CONN_KEY); }

  async function call(action, payload = {}, conn = getConn()) {
    if (!conn) throw new Error('구글 시트 연결 정보가 없습니다.');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    let res;
    try {
      // text/plain 으로 보내야 브라우저 사전 확인(CORS) 없이 Apps Script 로 바로 간다
      res = await fetch(conn.url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, key: conn.key, payload }),
        signal: ctrl.signal,
      });
    } catch (err) {
      throw new Error(err.name === 'AbortError' ? '응답이 너무 늦습니다. 인터넷 연결을 확인해 주세요.' : '구글 시트에 연결하지 못했습니다. 인터넷과 주소를 확인해 주세요.');
    } finally {
      clearTimeout(timer);
    }
    let body;
    try { body = await res.json(); } catch {
      throw new Error('구글 시트 응답을 읽지 못했습니다. 웹 앱 주소(…/exec)와 배포 권한(모든 사용자)을 확인해 주세요.');
    }
    if (!body.ok) throw new Error(body.error || '알 수 없는 오류');
    return body.data;
  }

  return { getConn, setConn, clearConn, call };
})();
