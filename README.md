# 우진정육상회 매장관리 앱 (v2)

- 접속 주소: https://caemdi00-ops.github.io/store-manager/
- 저장소: https://github.com/caemdi00-ops/store-manager (GitHub Pages, master 브랜치 루트)
- 데이터: 구글 시트 1개 (Apps Script 웹 앱으로 연결). 설치는 `설치안내.md`

## 폴더
| 파일 | 내용 |
|---|---|
| `index.html` | 화면 틀 |
| `js/calc.js` | 근무시간·주휴수당·원가 계산 (Apps Script 에도 `Calc.gs` 로 같은 내용을 넣음) |
| `js/api.js` | 구글 시트와 주고받기 |
| `js/app.js` | 홈·직원·근무·월 집계·설정 화면 |
| `js/cost.js` | 원가 화면 (메뉴 등록, 주별 단가 입력) |
| `apps_script/Code.gs` | 구글 시트 쪽 서버 코드 |
| `tests/` | `node --test tests/calc.test.js tests/gas.test.js` |
| `급여관리 및 원가계산/` | 예전 버전(v1, 2026-06-12) 보관본. 배포하지 않음 |

## 개발 이력
| 날짜 | 내용 |
|---|---|
| 2026-05-28 | v1 첫 배포 (기기별 저장) |
| 2026-06-12 | v1 세금·4대보험·주휴 추가 (PC에만 있고 배포 안 됨) |
| 2026-11-27 | v2: 구글 시트로 기기 간 공유, 세금 제외, 일·주·월 근무 집계 + 주휴수당, 달별 시트(엑셀 받기), 주별 단가 원가 |
