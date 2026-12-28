// 학급 사이트의 데이터 읽기·쓰기를 서버에서 중계하는 Cloudflare Pages 함수
// 주소: /api/data   (functions 폴더 안의 파일 위치가 곧 주소)
//
// 저장소는 Cloudflare D1(데이터베이스)입니다.
//   Cloudflare → Workers & Pages → 프로젝트 → 설정 → 바인딩 → D1 데이터베이스
//   바인딩 이름을 DB 로 등록하세요. 표(테이블)는 이 파일이 알아서 만듭니다.
//
// 예전에 쓰던 jsonbin 도 그대로 둡니다 (환경 변수 JSONBIN_BIN_ID / JSONBIN_KEY).
//   - D1 이 비어 있으면, 처음 한 번 jsonbin 의 내용을 D1 으로 옮겨 옵니다 (자료가 사라지지 않게).
//   - D1 바인딩이 아직 없으면 예전처럼 jsonbin 으로 동작합니다 (배포 순서 때문에 사이트가 멈추지 않게).
//
// 이 함수가 있는 한, 저장은 반드시 "내가 읽은 판번호(baseRev)가 아직 최신일 때만" 이루어진다.
// 오래된 화면이 통째로 덮어쓰는 일이 구조적으로 불가능해진다.
// D1 에서는 그 확인과 저장이 한 문장(UPDATE ... WHERE rev = ?)으로 끝나므로,
// "읽고 나서 쓰기 직전" 의 아주 짧은 빈틈조차 없어진다.

const JSONBIN = "https://api.jsonbin.io/v3/b";

// 저장을 허용할 최소 화면 버전.
// 기기마다 다른 버전이 돌면, 예전 버전이 주가 기록을 자기 방식으로 되돌려 놓고
// 새 버전이 다시 고치는 일이 끝없이 반복됩니다 (그래프가 계속 1시간치에서 멈추던 원인).
// 예전 버전의 저장을 아예 막아서, 모든 기기가 같은 버전으로 모이게 합니다.
// 화면을 크게 바꿀 때만 올리세요. 올리면 예전 화면은 저장할 수 없고 스스로 새로고침합니다.
const MIN_CLIENT_BUILD = 35;

// 사이트 문 열기.
//   "open"  : 평소처럼 모두 사용
//   "admin" : 관리자·매니저만 (학생 접속 꺼짐). 요청마다 서버가 아이디·비밀번호를 직접 확인한다
//   "closed": 아무도 못 씀 (점검 주소 ?check=1 과 활동 기록만 열어 둠)
// 관리자 화면에서 open ↔ admin 을 바꿀 수 있고, 그 값은 D1 의 settings 표에 남는다.
// 아래 값은 아직 한 번도 바꾼 적이 없을 때(또는 D1 이 없을 때) 쓰는 기본값.
const SITE_ACCESS = "admin";

// 로그인 확인. true 면 데이터를 읽거나 저장하려면 아이디·비밀번호가 맞아야 하고(서버가 확인),
// 관리자가 아닌 사람에게는 다른 사람 비밀번호를 보내지 않는다. 테스트는 false 로 바꿔 예전 동작을 확인한다
const REQUIRE_LOGIN = true;
const LOGIN_FAIL_MESSAGE = "아이디 또는 비밀번호가 일치하지 않아요.";
const SITE_ACCESS_MODES = ["open", "admin", "closed"];
const SITE_ACCESS_SETTABLE = ["open", "admin"];
const SITE_CLOSED_MESSAGE = "🔒 사이트를 잠시 닫았어요.\n선생님이 다시 열 때까지 기다려 주세요.";
const ADMIN_ONLY_MESSAGE = "🔒 지금은 학생 접속이 꺼져 있어요.\n선생님이 다시 켤 때까지 기다려 주세요.";

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function revOf(record) {
  return record && typeof record.rev === "number" ? record.rev : 0;
}

// 학급 기록을 통째로 날리는 저장을 서버에서 막는 마지막 방어선
function looksValid(record) {
  return !!record
    && typeof record === "object"
    && !Array.isArray(record)
    && !!record.users
    && typeof record.users === "object"
    && Object.keys(record.users).length > 0;
}

function hasD1(env) {
  return !!(env && env.DB && typeof env.DB.prepare === "function");
}

function hasJsonbin(env) {
  return !!(env && env.JSONBIN_BIN_ID && env.JSONBIN_KEY);
}

function backendName(env) {
  return hasD1(env) ? "D1" : "jsonbin";
}

/* ===================== D1 (기본 저장소) =====================
   표는 두 개뿐입니다.
     state   : 지금의 학급 기록 한 줄 (id = 1)
     backups : 하루 한 번 남기는 사본
   판번호(rev)를 따로 칸으로 두는 이유는, 저장을 "판번호가 그대로일 때만" 으로
   데이터베이스가 직접 보장하게 하기 위해서입니다. */

const CREATE_STATE = `CREATE TABLE IF NOT EXISTS state (
  id INTEGER PRIMARY KEY,
  rev INTEGER NOT NULL,
  record TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`;
const CREATE_BACKUPS = `CREATE TABLE IF NOT EXISTS backups (
  date TEXT PRIMARY KEY,
  record TEXT NOT NULL,
  rev INTEGER,
  users INTEGER,
  at TEXT
)`;

// 같은 서버 인스턴스에서 표 만들기를 매번 되풀이하지 않도록 기억해 둡니다
const schemaReady = new WeakSet();

async function ensureSchema(env) {
  const db = env.DB;
  if (schemaReady.has(db)) return;
  await db.prepare(CREATE_STATE).run();
  await db.prepare(CREATE_BACKUPS).run();
  schemaReady.add(db);
}

function parseRecord(text) {
  if (typeof text !== "string" || text.length === 0) return null;
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("저장소 데이터 형식이 올바르지 않아요");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("저장소 데이터 형식이 올바르지 않아요");
  }
  return parsed;
}

// 지금 들어 있는 줄. 아직 아무것도 없으면 null
async function d1Row(env) {
  await ensureSchema(env);
  const row = await env.DB.prepare("SELECT rev, record FROM state WHERE id = 1").first();
  if (!row) return null;
  return { rev: typeof row.rev === "number" ? row.rev : Number(row.rev) || 0, record: parseRecord(row.record) };
}

// 데이터베이스가 '몇 줄이 바뀌었는지' 알려준 값. 알려주지 않으면 -1 (모름)
// 모를 때는 '저장됐다' 고 믿지 않고 반드시 다시 읽어서 확인합니다.
// 저장되지 않았는데 저장됐다고 답하는 것이, 이 사이트에서 제일 위험한 실수이기 때문입니다.
function changesOf(result) {
  const meta = result && result.meta;
  return meta && typeof meta.changes === "number" ? meta.changes : -1;
}

// 판번호가 baseRev 그대로일 때만 저장. 저장했으면 true, 그 사이 누가 먼저 저장했으면 false.
// 줄이 아직 없을 때(첫 저장)도 같은 문장 하나로 처리됩니다.
async function d1WriteIfRev(env, record, baseRev) {
  await ensureSchema(env);
  const result = await env.DB.prepare(
    `INSERT INTO state (id, rev, record, updated_at) VALUES (1, ?1, ?2, ?3)
     ON CONFLICT(id) DO UPDATE SET rev = ?1, record = ?2, updated_at = ?3
     WHERE state.rev = ?4`
  ).bind(revOf(record), JSON.stringify(record), new Date().toISOString(), baseRev).run();

  if (changesOf(result) > 0) return true;
  // 안 들어갔거나, 들어갔는지 알 수 없는 경우 → 실제로 들어갔는지 눈으로 확인합니다
  const row = await d1Row(env);
  return !!row && row.rev === revOf(record);
}

// 판번호를 따지지 않고 그대로 씀 (되돌리기·옮겨오기 전용)
async function d1Write(env, record) {
  await ensureSchema(env);
  await env.DB.prepare(
    `INSERT INTO state (id, rev, record, updated_at) VALUES (1, ?1, ?2, ?3)
     ON CONFLICT(id) DO UPDATE SET rev = ?1, record = ?2, updated_at = ?3`
  ).bind(revOf(record), JSON.stringify(record), new Date().toISOString()).run();
}

/* ===================== jsonbin (예전 저장소) ===================== */

async function binFetch(env, path, init = {}) {
  return fetch(`${JSONBIN}/${env.JSONBIN_BIN_ID}${path}`, {
    ...init,
    headers: { "X-Master-Key": env.JSONBIN_KEY, ...(init.headers || {}) },
  });
}

async function binReadLatest(env) {
  const res = await binFetch(env, "/latest");
  if (!res.ok) throw new Error(`저장소를 읽지 못했어요 (${res.status})`);
  const data = await res.json();
  const record = data && data.record;
  if (!record || typeof record !== "object" || Array.isArray(record)) throw new Error("저장소 데이터 형식이 올바르지 않아요");
  return record;
}

async function binWrite(env, record) {
  const res = await binFetch(env, "", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(record),
  });
  if (!res.ok) throw new Error(`저장소에 쓰지 못했어요 (${res.status})`);
}

/* ===================== 저장소 공통 창구 ===================== */

// D1 이 비어 있으면 예전 저장소(jsonbin)의 내용을 처음 한 번 옮겨 옵니다.
// 옮긴 뒤로는 D1 만 씁니다 (양쪽에 쓰면 어느 쪽이 진짜인지 알 수 없게 되므로).
let lastSeed = null;

async function seedFromJsonbin(env) {
  if (!hasJsonbin(env)) return null;
  let old;
  try {
    old = await binReadLatest(env);
  } catch (error) {
    console.error("예전 저장소를 읽지 못해 옮겨오기를 건너뜁니다:", error.message);
    return null;
  }
  if (!looksValid(old)) return null;
  await d1Write(env, old);
  lastSeed = { at: new Date().toISOString(), rev: revOf(old), users: Object.keys(old.users).length };
  return old;
}

// 지금 들어 있는 학급 기록. 저장소가 완전히 비어 있으면 {} (화면이 처음 자료를 만들 수 있게)
async function readLatest(env) {
  if (!hasD1(env)) return binReadLatest(env);
  const row = await d1Row(env);
  if (row) return row.record;
  const moved = await seedFromJsonbin(env);
  if (moved) return moved;
  return {};
}

// 판번호를 따지지 않는 저장 (되돌리기 전용)
async function writeRecord(env, record) {
  if (hasD1(env)) return d1Write(env, record);
  return binWrite(env, record);
}

// 판번호가 baseRev 그대로일 때만 저장. 먼저 저장된 게 있으면 false
async function writeRecordIfRev(env, record, baseRev) {
  if (hasD1(env)) return d1WriteIfRev(env, record, baseRev);
  // jsonbin 에는 '조건부 저장' 이 없습니다. 부르는 쪽에서 방금 읽어 판번호를 맞춰 보고 옵니다
  await binWrite(env, record);
  return true;
}

// 저장소에 예전 버전이 남아 있는지 확인 (되살릴 수 있는지 판단용)
function pickVersions(data) {
  const candidates = [data && data.record && data.record.versions, data && data.versions, data && data.record];
  for (const c of candidates) if (Array.isArray(c)) return c;
  return null;
}

const NO_VERSION_HINT =
  "예전 버전을 쓸 수 없어요. jsonbin 요금제에서 버전 보관을 지원하지 않거나 꺼져 있을 수 있어요. " +
  "이때는 restore.html 대신, 사이트 화면 위 빨간 띠의 '이 기기에 남은 … 상태로 되살리기' 를 쓰세요.";

const D1_VERSION_HINT =
  "Cloudflare D1 에는 '저장소 예전 버전' 이 없습니다. 대신 자동 백업(날짜별 사본)을 쓰세요. " +
  "restore.html 맨 위의 '자동 백업에서 되돌리기' 에서 날짜를 고르면 됩니다.";

async function versionSummary(env) {
  if (!hasJsonbin(env)) {
    return { available: false, reason: "D1 저장소에는 버전 보관이 없어요", hint: D1_VERSION_HINT };
  }
  let res;
  try {
    res = await binFetch(env, "/versions");
  } catch (error) {
    return { available: false, reason: error.message, hint: NO_VERSION_HINT };
  }
  if (!res.ok) return { available: false, reason: `HTTP ${res.status}`, hint: NO_VERSION_HINT };

  const list = pickVersions(await res.json().catch(() => null));
  if (!Array.isArray(list) || list.length === 0) {
    return { available: false, reason: "보관된 예전 버전이 없어요", hint: NO_VERSION_HINT };
  }
  const times = list.map((v) => v && (v.createdAt || v.created_at)).filter(Boolean).sort();
  return {
    available: true,
    count: list.length,
    oldest: times[0] || null,
    newest: times[times.length - 1] || null,
    hint: `예전 버전 ${list.length}개가 남아 있어요. restore.html 에서 되살릴 시점을 고르면 됩니다.`,
  };
}

// 최근 24시간 중 기사가 하나도 없는 시간을 찾는다.
// 주가는 매시간 움직이는데 기사가 빠진 시간이 있으면, 그 시간대가 그대로 드러난다.
function hourlyGaps(times, now) {
  const HOUR = 60 * 60 * 1000;
  const KST = 9 * HOUR;
  const nowHour = Math.floor(now / HOUR);
  const covered = new Set(times.map((t) => Math.floor(t / HOUR)));
  // 목록은 최근 것만 남기므로, 가장 오래된 기사보다 앞선 시간은 '빠진 것' 이 아니라
  // '애초에 안 남긴 것' 이다. 그 시간까지 세면 멀쩡한데도 구멍이 있다고 나온다
  const oldestHour = times.length ? Math.floor(times[0] / HOUR) : nowHour;
  const from = Math.max(nowHour - 24, oldestHour);
  const missing = [];
  // 지금 시간은 아직 회차가 안 끝났을 수 있으므로 한 시간 전까지만 본다
  for (let h = from; h <= nowHour - 1; h++) {
    if (!covered.has(h)) missing.push(new Date(h * HOUR + KST).toISOString().slice(5, 13).replace("T", " ") + "시");
  }
  const checked = Math.max(0, nowHour - from);
  return {
    살펴본_시간: checked,
    기사있는_시간: checked - missing.length,
    기사없는_시간_한국시간: missing.slice(0, 24),
    // 네 회사가 모두 안 움직인 시간은 드물게(1.5%) 있을 수 있다. 서너 시간이 연달아 비면 이상한 것
    판단: checked === 0
      ? "아직 볼 기사가 없어요"
      : missing.length === 0
      ? "빈 시간 없음 — 뉴스가 그래프를 잘 따라가고 있어요"
      : missing.length <= 2
        ? "한두 시간 비어 있음 — 그 시간에 네 회사가 모두 안 움직였을 수 있어요 (정상 범위)"
        : `${missing.length}시간 비어 있음 — 뉴스가 빠진 것으로 보여요`,
  };
}

// 학생들의 자산이 얼마나 되고 얼마나 쏠려 있는지. 이름·비밀번호는 담지 않는다
// (세금 구간을 실제 분포에 맞춰 정하려고 만든 요약)
function wealthSummary(record) {
  const users = record && record.users;
  if (!users || typeof users !== "object") return { available: false, reason: "학생 정보가 없어요" };
  const prices = {};
  const companies = record.stocks && record.stocks.companies;
  if (companies) for (const id of Object.keys(companies)) {
    const p = companies[id] && companies[id].price;
    if (typeof p === "number") prices[id] = p;
  }

  const rows = [];
  let pi = 0, stock = 0, savings = 0, loans = 0;
  for (const id of Object.keys(users)) {
    const u = users[id];
    if (!u || u.role !== "student") continue;
    const cash = typeof u.pi === "number" ? u.pi : 0;
    let held = 0;
    if (u.stocks && typeof u.stocks === "object") {
      for (const cid of Object.keys(u.stocks)) {
        const lots = u.stocks[cid];
        if (!Array.isArray(lots) || !prices[cid]) continue;
        for (const lot of lots) held += (lot && typeof lot.q === "number" ? lot.q : 0) * prices[cid];
      }
    }
    let saved = 0, owed = 0;
    const bank = record.bank || {};
    for (const sv of Array.isArray(bank.savings) ? bank.savings : []) {
      if (sv && sv.studentId === id && sv.status === "active") saved += sv.principal || 0;
    }
    for (const ln of Array.isArray(bank.loans) ? bank.loans : []) {
      if (ln && ln.studentId === id && ln.status === "active") owed += Math.max(0, (ln.principal || 0) - (ln.paid || 0));
    }
    pi += cash; stock += held; savings += saved; loans += owed;
    // 빌린 돈은 이미 파이에 들어와 있으므로 빼 줘야 실제 가진 것이 된다
    rows.push(Math.round(cash + held + saved - owed));
  }
  if (rows.length === 0) return { available: false, reason: "학생이 없어요" };

  rows.sort((a, b) => a - b);
  const at = (frac) => rows[Math.min(rows.length - 1, Math.floor(rows.length * frac))];
  const total = rows.reduce((a, b) => a + b, 0);
  const top5 = rows.slice(-5).reduce((a, b) => a + b, 0);
  const bracketCounts = {};
  for (const edge of [0, 50, 100, 200, 400, 800]) {
    const next = { 0: 50, 50: 100, 100: 200, 200: 400, 400: 800, 800: Infinity }[edge];
    bracketCounts[next === Infinity ? `${edge}π 초과` : `${edge}~${next}π`] =
      rows.filter((v) => v >= edge && v < next).length;
  }
  return {
    available: true,
    학생수: rows.length,
    총자산: total,
    구성: { 파이: Math.round(pi), 주식평가액: Math.round(stock), 적금원금: Math.round(savings), 대출잔액: Math.round(loans) },
    한명당: {
      최소: rows[0], 하위25퍼센트: at(0.25), 중앙값: at(0.5),
      상위25퍼센트: at(0.75), 최대: rows[rows.length - 1],
      평균: Math.round(total / rows.length),
    },
    구간별_인원: bracketCounts,
    상위5명이_가진_비율: total > 0 ? Math.round(top5 / total * 100) + "%" : "0%",
  };
}

// 그래프가 이상할 때 원인을 찾기 위한 요약. 학생 정보는 담지 않는다
function stockDiagnosis(record) {
  const st = record && record.stocks;
  if (!st || !st.companies) return { available: false, reason: "주식 데이터가 없어요" };
  const HOUR = 60 * 60 * 1000;
  const tickMs = typeof st.tickMs === "number" ? st.tickMs : null;
  const perCompany = {};
  Object.keys(st.companies).forEach((id) => {
    const c = st.companies[id];
    const h = Array.isArray(c.history) ? c.history : [];
    perCompany[id] = {
      price: c.price,
      anchor: typeof c.anchor === "number" ? Math.round(c.anchor * 10) / 10 : null,
      trend: typeof c.trend === "number" ? Math.round(c.trend * 100) / 100 : null,
      historyLength: h.length,
      min: h.length ? Math.min(...h) : null,
      max: h.length ? Math.max(...h) : null,
      last26: h.slice(-26),
    };
  });
  const len = perCompany[Object.keys(perCompany)[0]].historyLength;
  const now = Date.now();
  const lastTick = typeof st.lastTick === "number" ? st.lastTick : null;
  // 그래프는 (historyStartTick + i) * tickMs 로 시각을 만든다. 그게 실제 시각과 맞는지 본다
  const lastPointMs = lastTick !== null && tickMs ? (st.historyStartTick + len - 1) * tickMs : null;
  // 뉴스가 그래프를 얼마나 설명하고 있는지 (밤사이 움직였는데 기사가 없던 문제 확인용)
  const news = Array.isArray(st.news) ? st.news.filter((n) => n && n.kind !== "open") : [];
  const times = news.map((n) => n.t).filter((t) => typeof t === "number").sort((a, b) => a - b);
  const 뉴스 = {
    건수: news.length,
    가장_최근: times.length ? new Date(times[times.length - 1]).toISOString() : null,
    가장_오래된: times.length ? new Date(times[0]).toISOString() : null,
    덮는_기간_시간: times.length ? Math.round((times[times.length - 1] - times[0]) / HOUR * 10) / 10 : 0,
    최근_기사가_몇시간_전: times.length ? Math.round((now - times[times.length - 1]) / HOUR * 10) / 10 : null,
    AI기사_없는_건수: news.filter((n) => !n.ai).length,
    // 이 값이 크면 뉴스가 그래프를 못 따라가고 있다는 뜻
    기사가_비어있는_시간: times.length
      ? Math.max(0, Math.round(((now - times[times.length - 1]) / HOUR - 1) * 10) / 10)
      : null,
    // 목록이 이어져 보여도 가운데가 비어 있을 수 있다 (밤사이 기사가 빠지던 문제가 그랬다).
    // 그래서 최근 24시간을 한 시간씩 짚어 본다
    ...hourlyGaps(times, now),
    // AI 기사 요청이 마지막으로 어떻게 됐는지 (화면 관리자 주식 탭에 나오는 것과 같은 내용)
    AI상태: st.aiStatus
      ? (st.aiStatus.ok
          ? `정상 (마지막 성공 ${new Date(st.aiStatus.t).toISOString()})`
          : `실패 (${new Date(st.aiStatus.t).toISOString()}): ${st.aiStatus.message}`)
      : "아직 요청 기록이 없어요",
    // 아직 AI 기사를 기다리는 중인 건수 (6시간 안쪽 + 두 번 넘게 실패하지 않은 것)
    AI기사_기다리는_건수: news.filter((n) => !n.ai && (n.aiFails || 0) < 2 && now - n.t < 6 * HOUR).length,
  };

  return {
    available: true,
    tickMs,
    tickLabel: tickMs ? `${tickMs / HOUR}시간` : "기록 없음(예전 30분으로 간주)",
    뉴스,
    lastTick,
    historyStartTick: st.historyStartTick,
    // 아래 두 값이 크게 다르면 그래프 시간축이 어긋난 것
    회차번호가_가리키는_마지막시각: lastPointMs ? new Date(lastPointMs).toISOString() : null,
    지금: new Date(now).toISOString(),
    몇시간_뒤처졌나: lastPointMs ? Math.round((now - lastPointMs) / HOUR * 10) / 10 : null,
    기록이_덮는_기간_시간: tickMs ? Math.round(len * tickMs / HOUR) : null,
    회사: perCompany,
  };
}

// 데이터가 예전으로 돌아갔을 때 쓰는 복구 비밀번호.
// 관리자 비밀번호가 기억나지 않거나 학생이 알아냈을 때를 대비한 예비 열쇠입니다.
// 이 값은 서버에만 있고 화면(index.html)에는 나가지 않습니다.
// 바꾸려면 Cloudflare 환경 변수 RECOVERY_PASSWORD 를 등록하세요 (그 값이 우선합니다).
const DEFAULT_RECOVERY_PASSWORD = "2323";

/* ===================== 자동 백업 =====================
   하루 한 번 자동으로 사본을 남깁니다.
   아무도 아무것도 누르지 않아도 최근 며칠치가 남아 있어, 날짜를 골라 되돌릴 수 있습니다.
   D1 이 있으면 D1 의 backups 표에, 없으면 예전처럼 KV(BACKUPS)에 남깁니다.
   예전에 KV 에 남겨 둔 사본도 그대로 목록에 나오고 되돌릴 수 있습니다. */
const BACKUP_KEEP_DAYS = 45;
const BACKUP_INDEX_KEY = "backup:index";
const KST_OFFSET = 9 * 60 * 60 * 1000;

function kstDate(ms = Date.now()) {
  return new Date(ms + KST_OFFSET).toISOString().slice(0, 10);
}
function backupKey(date) {
  return `backup:${date}`;
}
async function readBackupIndex(kv) {
  const raw = await kv.get(BACKUP_INDEX_KEY, { type: "json" });
  return Array.isArray(raw) ? raw : [];
}

async function kvEnsureDailyBackup(kv, record, today) {
  const index = await readBackupIndex(kv);
  if (index.some((e) => e.date === today)) return;

  await kv.put(backupKey(today), JSON.stringify(record));
  const entry = {
    date: today,
    at: new Date().toISOString(),
    rev: revOf(record),
    users: Object.keys(record.users || {}).length,
  };
  const next = [entry, ...index.filter((e) => e.date !== today)].slice(0, BACKUP_KEEP_DAYS);
  await kv.put(BACKUP_INDEX_KEY, JSON.stringify(next));

  // 보관 기간을 넘긴 사본은 지운다
  for (const old of index) {
    if (!next.some((e) => e.date === old.date)) await kv.delete(backupKey(old.date));
  }
}

async function d1EnsureDailyBackup(env, record, today) {
  await ensureSchema(env);
  const result = await env.DB.prepare(
    "INSERT OR IGNORE INTO backups (date, record, rev, users, at) VALUES (?, ?, ?, ?, ?)"
  ).bind(today, JSON.stringify(record), revOf(record), Object.keys(record.users || {}).length, new Date().toISOString()).run();
  if (changesOf(result) === 0) return; // 오늘 사본이 이미 있음 (모를 때는 -1 이라 아래 정리를 한 번 더 해도 무해)
  // 보관 기간을 넘긴 사본은 지운다
  await env.DB.prepare(
    "DELETE FROM backups WHERE date NOT IN (SELECT date FROM backups ORDER BY date DESC LIMIT ?)"
  ).bind(BACKUP_KEEP_DAYS).run();
}

// 오늘 사본이 없으면 남긴다. 하루 한 번이라 저장 횟수가 거의 들지 않는다
async function ensureDailyBackup(env, record) {
  if (!looksValid(record)) return;
  const today = kstDate();
  if (hasD1(env)) return d1EnsureDailyBackup(env, record, today);
  const kv = env && env.BACKUPS;
  if (!kv) return;
  return kvEnsureDailyBackup(kv, record, today);
}

// 날짜별 사본 목록. D1 과 KV 양쪽을 합쳐서 보여준다 (같은 날짜는 D1 이 우선)
async function backupEntries(env) {
  const byDate = new Map();
  const kv = env && env.BACKUPS;
  if (kv) {
    for (const e of await readBackupIndex(kv)) {
      if (e && e.date) byDate.set(e.date, { ...e, where: "KV" });
    }
  }
  if (hasD1(env)) {
    await ensureSchema(env);
    const res = await env.DB.prepare("SELECT date, at, rev, users FROM backups ORDER BY date DESC").all();
    for (const r of (res && res.results) || []) {
      if (r && r.date) byDate.set(r.date, { date: r.date, at: r.at, rev: r.rev, users: r.users, where: "D1" });
    }
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

async function backupGet(env, date) {
  if (hasD1(env)) {
    await ensureSchema(env);
    const row = await env.DB.prepare("SELECT record FROM backups WHERE date = ?").bind(date).first();
    if (row && row.record) return parseRecord(row.record);
  }
  const kv = env && env.BACKUPS;
  if (kv) {
    const fromKv = await kv.get(backupKey(date), { type: "json" });
    if (fromKv) return fromKv;
  }
  return null;
}

async function backupSummary(env) {
  if (!hasD1(env) && !(env && env.BACKUPS)) {
    return {
      available: false,
      hint: "자동 백업이 꺼져 있어요. Cloudflare 에서 D1 데이터베이스를 만들고 바인딩 이름을 DB 로 등록하면 하루 한 번 자동으로 사본이 남습니다. (SETUP.md 참고)",
    };
  }
  try {
    const index = await backupEntries(env);
    return {
      available: true,
      where: hasD1(env) ? "D1" : "KV",
      count: index.length,
      keepDays: BACKUP_KEEP_DAYS,
      dates: index.map((e) => e.date),
      // 날짜마다 학생 수·판번호를 함께 보내, 되돌리기 전에 어느 시점인지 눈으로 고를 수 있게 함
      entries: index,
      newest: index[0] || null,
      hint: index.length
        ? `자동 백업 ${index.length}개가 있어요. restore.html 에서 날짜를 고르면 그 시점으로 되돌아갑니다.`
        : "자동 백업이 켜졌어요. 다음 저장 때 첫 사본이 남습니다.",
    };
  } catch (error) {
    return { available: false, reason: error.message, hint: "백업 목록을 읽지 못했어요." };
  }
}

/* ===================== 새 학기 초기화 직전 자료 ===================== */
// D1 의 settings 표에 따로 남긴다. 날짜별 자동 백업과 달리 기간이 지나도 지워지지 않는다
async function savePreReset(env, record) {
  if (!hasD1(env)) return;
  await ensureSettings(env);
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES ('pre_reset', ?1, ?2)
     ON CONFLICT(key) DO UPDATE SET value = ?1, updated_at = ?2`
  ).bind(JSON.stringify(record), new Date().toISOString()).run();
}

async function preResetSnapshot(env) {
  if (!hasD1(env)) return null;
  await ensureSettings(env);
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'pre_reset'").first();
  return row && row.value ? parseRecord(row.value) : null;
}

/* ===================== 사이트 문 열기 설정 ===================== */

const CREATE_SETTINGS = `CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT
)`;
const settingsReady = new WeakSet();

async function ensureSettings(env) {
  const db = env.DB;
  if (settingsReady.has(db)) return;
  await db.prepare(CREATE_SETTINGS).run();
  settingsReady.add(db);
}

// 지금 문 상태. 읽지 못하면 기본값 (기본값이 '관리자만' 이므로, 고장 나도 열리는 쪽으로 가지 않음)
async function siteAccess(env) {
  if (!hasD1(env)) return SITE_ACCESS;
  try {
    await ensureSettings(env);
    const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'access'").first();
    const value = row && row.value;
    return SITE_ACCESS_MODES.includes(value) ? value : SITE_ACCESS;
  } catch (error) {
    console.error("문 상태를 읽지 못함:", error);
    return SITE_ACCESS;
  }
}

async function setSiteAccess(env, value) {
  await ensureSettings(env);
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES ('access', ?1, ?2)
     ON CONFLICT(key) DO UPDATE SET value = ?1, updated_at = ?2`
  ).bind(value, new Date().toISOString()).run();
}

// /api/data?access=1  (GET: 지금 상태, 누구나) / POST {mode}: 관리자만 바꿈
async function handleAccess(request, env) {
  if (request.method === "GET") return json({ access: await siteAccess(env) });
  if (request.method !== "POST") return json({ error: "GET, POST 만 받을 수 있어요." }, 405);
  if (!hasD1(env)) return json({ error: "D1 저장소가 있어야 바꿀 수 있어요." }, 400);
  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "요청 형식이 올바르지 않아요." }, 400);
  }
  const mode = payload && payload.mode;
  if (!SITE_ACCESS_SETTABLE.includes(mode)) return json({ error: "open 또는 admin 만 고를 수 있어요." }, 400);
  let current;
  try {
    current = await readLatest(env);
  } catch (error) {
    return json({ error: error.message }, 502);
  }
  const origin = requestOrigin(request);
  const gate = adminGate(request, current);
  if (!gate.ok) {
    await auditSafely(env, {
      kind: "access", account: gate.account, name: gate.account ? userLabel(current.users, gate.account) : "",
      ip: origin.ip, device: origin.device, ua: origin.ua, detail: [`접속 설정 바꾸기 거부됨 (${mode})`],
    });
    return json({ error: "관리자만 바꿀 수 있어요." }, 403);
  }
  try {
    await setSiteAccess(env, mode);
  } catch (error) {
    return json({ error: error.message }, 502);
  }
  await auditSafely(env, {
    kind: "access", account: gate.account, name: userLabel(current.users, gate.account),
    ip: origin.ip, device: origin.device, ua: origin.ua,
    detail: [mode === "open" ? "학생 접속 켬" : "학생 접속 끔 (선생님·매니저만)"],
  });
  return json({ ok: true, access: mode });
}

/* ===================== 계정 정지 =====================
   정지된 계정은 학생 접속이 켜져 있어도 읽기·저장을 할 수 없다.
   목록은 학급 기록이 아니라 settings 표에 따로 둔다 (학생 화면이 저장으로 풀 수 없게). */

const BANNED_KEY = "banned";
const BANNED_MESSAGE = "🚫 이 계정은 사용이 정지됐어요.\n선생님께 문의하세요.";

async function bannedList(env) {
  if (!hasD1(env)) return [];
  try {
    await ensureSettings(env);
    const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'banned'").first();
    const list = row && row.value ? JSON.parse(row.value) : [];
    return Array.isArray(list) ? list.filter(b => b && typeof b.id === "string") : [];
  } catch (error) {
    console.error("정지 목록을 읽지 못함:", error);
    return [];
  }
}

async function saveBannedList(env, list) {
  await ensureSettings(env);
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES ('banned', ?1, ?2)
     ON CONFLICT(key) DO UPDATE SET value = ?1, updated_at = ?2`
  ).bind(JSON.stringify(list), new Date().toISOString()).run();
}

// /api/data?ban=1  GET: 정지 목록 / POST {account, banned}: 정지·해제 (둘 다 관리자만)
async function handleBan(request, env) {
  if (!hasD1(env)) return json({ error: "D1 저장소가 있어야 쓸 수 있어요." }, 400);
  let current;
  try {
    current = await readLatest(env);
  } catch (error) {
    return json({ error: error.message }, 502);
  }
  const gate = adminGate(request, current);
  if (!gate.ok) return json({ error: "관리자만 쓸 수 있어요." }, 403);
  if (request.method === "GET") return json({ banned: await bannedList(env) });
  if (request.method !== "POST") return json({ error: "GET, POST 만 받을 수 있어요." }, 405);
  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "요청 형식이 올바르지 않아요." }, 400);
  }
  const account = clip(String((payload && payload.account) || ""), 30);
  const users = current.users || {};
  if (!account || !Object.prototype.hasOwnProperty.call(users, account)) return json({ error: "그 계정을 찾지 못했어요." }, 400);
  if (users[account].role === "admin" || account === "admin") return json({ error: "관리자 계정은 정지할 수 없어요." }, 400);
  const ban = !!(payload && payload.banned);
  const list = (await bannedList(env)).filter(b => b.id !== account);
  if (ban) list.push({ id: account, at: Date.now(), reason: clip(String((payload && payload.reason) || ""), 200) });
  try {
    await saveBannedList(env, list);
  } catch (error) {
    return json({ error: error.message }, 502);
  }
  const origin = requestOrigin(request);
  await auditSafely(env, {
    kind: "ban", account: gate.account, name: userLabel(users, gate.account),
    ip: origin.ip, device: origin.device, ua: origin.ua,
    detail: [`${userLabel(users, account)} ${ban ? "계정 정지" : "정지 해제"}`],
  });
  return json({ ok: true, banned: list });
}

/* ===================== 활동 기록 (누가, 어느 기기에서) =====================
   돈이 움직이거나 비밀번호가 바뀐 저장, 로그인 시도를 한 줄씩 남깁니다.
   - IP 와 브라우저 종류는 서버가 직접 보고 적으므로 화면에서 속일 수 없습니다.
   - 기기 번호는 각 기기의 브라우저에 한 번 만들어 두는 값입니다. 학교 와이파이는 모두 같은 IP 로
     보이므로, 같은 반 학생끼리는 이 기기 번호로 구별합니다.
   - 무엇이 바뀌었는지는 서버가 저장 전후를 비교해서 적습니다 (화면이 보내는 설명을 믿지 않음).
   - 비밀번호 값 자체는 절대 적지 않습니다. 관리자 비밀번호로만 볼 수 있습니다. */

const AUDIT_KEEP_DAYS = 30;
const AUDIT_MAX_ROWS = 20000;
const AUDIT_LIST_LIMIT = 1000;
const AUDIT_MAX_ITEMS = 40;

const CREATE_AUDIT = `CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  account TEXT,
  name TEXT,
  ip TEXT,
  device TEXT,
  ua TEXT,
  detail TEXT
)`;

const auditReady = new WeakSet();

async function ensureAudit(env) {
  const db = env.DB;
  if (auditReady.has(db)) return;
  await db.prepare(CREATE_AUDIT).run();
  auditReady.add(db);
}

function clip(value, max) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

// 요청을 보낸 기기에 대해 서버가 알 수 있는 것
function requestOrigin(request) {
  const h = request.headers;
  return {
    ip: clip(h.get("CF-Connecting-IP") || h.get("X-Forwarded-For") || "", 64),
    device: clip(h.get("X-Device-Id") || "", 40),
    ua: clip(h.get("User-Agent") || "", 300),
    account: clip(h.get("X-Account") || "", 30),
  };
}

function userLabel(users, id) {
  const u = users && users[id];
  return u && u.name ? `${id}(${u.name})` : String(id);
}

// 저장 전후를 비교해서, 사람이 읽을 수 있는 변화 목록을 만든다
function auditChanges(before, after) {
  const items = [];
  const bu = (before && before.users) || {};
  const au = (after && after.users) || {};
  for (const id of new Set([...Object.keys(bu), ...Object.keys(au)])) {
    const b = bu[id];
    const a = au[id];
    if (!b) { items.push(`${userLabel(au, id)} 계정 생김`); continue; }
    if (!a) { items.push(`${userLabel(bu, id)} 계정 지워짐`); continue; }
    const diff = (Number(a.pi) || 0) - (Number(b.pi) || 0);
    if (diff !== 0) items.push(`${userLabel(au, id)} ${diff > 0 ? "+" : ""}${diff}π`);
    if (a.password !== b.password) items.push(`${userLabel(au, id)} 비밀번호 바뀜`);
  }
  const seen = new Set((((before && before.bank) || {}).logs || []).map(l => l && l.id));
  const fresh = (((after && after.bank) || {}).logs || []).filter(l => l && !seen.has(l.id));
  for (const l of fresh.slice(0, 10)) items.push(`[기록] ${clip(String(l.text || ""), 200)}`);
  return items.slice(0, AUDIT_MAX_ITEMS);
}

async function auditWrite(env, row) {
  if (!hasD1(env)) return;
  await ensureAudit(env);
  const now = Date.now();
  await env.DB.prepare(
    "INSERT INTO audit (at, kind, account, name, ip, device, ua, detail) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)"
  ).bind(now, row.kind, row.account || "", row.name || "", row.ip || "", row.device || "",
    row.ua || "", JSON.stringify(row.detail || [])).run();
  // 오래된 줄은 지운다 (기간, 개수 둘 다)
  await env.DB.prepare("DELETE FROM audit WHERE at < ?1 OR id <= (SELECT MAX(id) FROM audit) - ?2")
    .bind(now - AUDIT_KEEP_DAYS * 86400000, AUDIT_MAX_ROWS).run();
}

// 기록이 실패해도 저장이나 로그인은 막지 않는다
async function auditSafely(env, row) {
  try {
    await auditWrite(env, row);
  } catch (error) {
    console.error("활동 기록 실패:", error);
  }
}

async function auditList(env, account) {
  await ensureAudit(env);
  const stmt = account
    ? env.DB.prepare("SELECT id, at, kind, account, name, ip, device, ua, detail FROM audit WHERE account = ?1 ORDER BY id DESC LIMIT ?2").bind(account, AUDIT_LIST_LIMIT)
    : env.DB.prepare("SELECT id, at, kind, account, name, ip, device, ua, detail FROM audit ORDER BY id DESC LIMIT ?1").bind(AUDIT_LIST_LIMIT);
  const res = await stmt.all();
  return ((res && res.results) || []).map(r => {
    let detail = [];
    try { detail = JSON.parse(r.detail || "[]"); } catch { detail = []; }
    return { ...r, detail };
  });
}

// /api/data?audit=login (로그인 시도 남기기) , /api/data?audit=list (관리자가 보기)
async function handleAudit(request, env, mode) {
  if (request.method !== "POST") return json({ error: "POST 로만 쓸 수 있어요." }, 405);
  if (!hasD1(env)) return json({ error: "활동 기록은 D1 저장소에서만 쓸 수 있어요." }, 400);
  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "요청 형식이 올바르지 않아요." }, 400);
  }
  const origin = requestOrigin(request);

  if (mode === "login") {
    const account = clip(String((payload && payload.account) || ""), 30);
    let name = "";
    try {
      const current = await readLatest(env);
      name = userLabel(current.users, account);
    } catch { /* 이름을 못 찾아도 기록은 남긴다 */ }
    await auditSafely(env, {
      kind: payload && payload.ok ? "login" : "login_fail",
      account, name, ip: origin.ip, device: origin.device, ua: origin.ua, detail: [],
    });
    return json({ ok: true });
  }

  if (mode === "list") {
    let current;
    try {
      current = await readLatest(env);
    } catch (error) {
      return json({ error: error.message }, 502);
    }
    // 기본 복구 비밀번호는 누구나 알 수 있으므로 받지 않는다. 관리자 비밀번호(또는 직접 정한 복구 비밀번호)만
    const recovery = env && env.RECOVERY_PASSWORD;
    const pw = payload && payload.password;
    const allowed = isAdminPassword(current, pw) || (typeof recovery === "string" && recovery.length > 0 && pw === recovery);
    if (!allowed) return json({ error: "관리자 비밀번호가 맞지 않아요." }, 403);
    try {
      const account = clip(String((payload && payload.account) || ""), 30);
      return json({ ok: true, keepDays: AUDIT_KEEP_DAYS, rows: await auditList(env, account) });
    } catch (error) {
      return json({ error: error.message }, 502);
    }
  }
  return json({ error: "알 수 없는 요청이에요." }, 400);
}

function headerText(request, name) {
  const raw = request.headers.get(name);
  if (!raw) return "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return "";
  }
}

// 학생 접속이 꺼진 동안: 요청에 실린 아이디·비밀번호가 맞는지, 들어올 수 있는 역할인지 서버가 직접 본다.
// 사이트 사용은 관리자(admin)와 매니저(manager), 접속 스위치는 관리자만 (allowManager: false)
function adminGate(request, current, { allowManager = false } = {}) {
  const account = clip(headerText(request, "X-Login-Id"), 30);
  const password = headerText(request, "X-Login-Key");
  if (!account) return { ok: false, account: "" };
  const users = (current && current.users) || {};
  const user = Object.prototype.hasOwnProperty.call(users, account) ? users[account] : null;
  const passwordRight = !!user && typeof user.password === "string" && password.length > 0 && user.password === password;
  const isAdmin = !!user && (user.role === "admin" || account === "admin");
  const isManager = !!user && user.role === "manager";
  return { ok: passwordRight && (isAdmin || (allowManager && isManager)), account, passwordRight };
}

// 요청에 실린 아이디·비밀번호가 맞는 계정인지 (역할 상관없이). admin 인지도 함께 알려준다
function memberGate(request, current) {
  const account = clip(headerText(request, "X-Login-Id"), 30);
  const password = headerText(request, "X-Login-Key");
  const users = (current && current.users) || {};
  const user = account && Object.prototype.hasOwnProperty.call(users, account) ? users[account] : null;
  const ok = !!user && typeof user.password === "string" && password.length > 0 && user.password === password;
  return { ok, account, admin: ok && (user.role === "admin" || account === "admin") };
}

// 관리자가 아니면, 자기 것만 남기고 비밀번호를 지운 사본을 돌려준다
function hidePasswords(record, viewer) {
  if (!record || !record.users || (viewer && viewer.admin)) return record;
  const users = {};
  for (const [id, user] of Object.entries(record.users)) {
    if (!user || (viewer && viewer.account === id)) { users[id] = user; continue; }
    const { password, ...rest } = user;
    users[id] = rest;
  }
  return { ...record, users };
}

// 저장할 때: 비밀번호가 빠진(또는 바꿀 권한이 없는) 계정은 서버에 있던 값을 지킨다.
// 관리자가 아니면 역할(admin·manager)도 서버 값 그대로 (화면을 고쳐 관리자가 되는 것을 막음)
function keepSecrets(current, record, viewer) {
  if (!record || !record.users) return record;
  const before = (current && current.users) || {};
  const users = {};
  for (const [id, user] of Object.entries(record.users)) {
    const old = before[id];
    if (!old || !user) { users[id] = user; continue; }
    const next = { ...user };
    const mayChange = viewer && (viewer.admin || viewer.account === id);
    if (typeof next.password !== "string" || !mayChange) next.password = old.password;
    if (!(viewer && viewer.admin)) {
      if (old.role === undefined) delete next.role; else next.role = old.role;
    }
    users[id] = next;
  }
  return { ...record, users };
}

// 관리자 비밀번호 확인 (되돌리기처럼 위험한 작업에만 사용)
function isAdminPassword(current, password) {
  const admin = current && current.users && current.users.admin;
  return !!admin && typeof password === "string" && password.length > 0 && admin.password === password;
}

// 되돌리기를 해도 되는가. 관리자 비밀번호 또는 복구 비밀번호면 통과
function canRestore(current, password, env) {
  if (typeof password !== "string" || password.length === 0) return false;
  const recovery = (env && env.RECOVERY_PASSWORD) || DEFAULT_RECOVERY_PASSWORD;
  if (password === recovery) return true;
  return isAdminPassword(current, password);
}

// 저장소 설정이 왜 안 보이는지 알려줌.
// 값은 절대 돌려주지 않고, 이름만 (그것도 저장소와 관련 있어 보이는 것만) 보여준다
const JSONBIN_VARS = ["JSONBIN_BIN_ID", "JSONBIN_KEY"];

function envDiagnosis(env) {
  const vars = env || {};
  const names = Object.keys(vars);
  const missing = JSONBIN_VARS.filter((name) => !vars[name]);
  // 이름은 있는데 값이 비어 있는 경우 (붙여넣기가 안 된 경우)
  const emptyValue = missing.filter((name) => name in vars);
  // 철자가 틀렸는지 알 수 있도록, 저장소와 관련 있어 보이는 이름만 보여줌
  const similarNames = names.filter((name) => /json|bin/i.test(name));
  const unexpected = similarNames.filter((name) => !JSONBIN_VARS.includes(name));

  const setupD1 =
    "Cloudflare → Workers & Pages → 프로젝트 → 설정 → 바인딩 에서 D1 데이터베이스를 만들고 " +
    "바인딩 이름을 DB 로 등록한 뒤 재배포해주세요. (SETUP.md 참고)";

  let hint;
  if (emptyValue.length > 0) {
    hint = `${emptyValue.join(", ")} 은(는) 이름만 있고 값이 비어 있어요. 값을 다시 붙여넣고 재배포해주세요. 또는 ${setupD1}`;
  } else if (unexpected.length > 0) {
    hint = `비슷한 이름이 있어요: ${unexpected.join(", ")}. 철자가 ${JSONBIN_VARS.join(", ")} 와 정확히 같은지 확인해주세요. 또는 ${setupD1}`;
  } else if (names.length === 0) {
    hint = `이 배포에는 저장소 설정이 하나도 없어요. ${setupD1}`;
  } else {
    hint = setupD1;
  }

  return {
    missing,
    emptyValue,
    similarNames,
    varCount: names.length,
    d1: hasD1(env),
    hint,
    error: "저장소가 설정되지 않았어요. D1 바인딩(DB) 또는 JSONBIN_BIN_ID / JSONBIN_KEY 가 필요해요.",
  };
}

function storageSummary(env) {
  const summary = {
    backend: backendName(env),
    d1: hasD1(env),
    jsonbin: hasJsonbin(env),
    hint: hasD1(env)
      ? "Cloudflare D1 에 저장하고 있어요. 판번호 확인과 저장이 한 번에 이루어져, 오래된 화면이 덮어쓸 수 없습니다."
      : "아직 예전 저장소(jsonbin)를 쓰고 있어요. D1 데이터베이스를 만들고 바인딩 이름을 DB 로 등록하면 자동으로 옮겨집니다. (SETUP.md 참고)",
  };
  if (hasD1(env) && hasJsonbin(env)) {
    summary.note = "옮겨오기가 끝났다면 JSONBIN_BIN_ID / JSONBIN_KEY 는 지워도 됩니다. 남겨 두면 예전 버전 목록만 계속 볼 수 있어요.";
  }
  if (lastSeed) summary.movedFromJsonbin = lastSeed;
  return summary;
}

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const isCheck = url.searchParams.has("check");

  if (!hasD1(env) && !hasJsonbin(env)) {
    return json({ ok: false, step: "저장소 설정", ...envDiagnosis(env) }, 503);
  }

  // 설정이 제대로 됐는지 확인하는 용도. 학생 정보는 하나도 돌려주지 않는다
  // 사용법: 사이트주소/api/data?check=1
  if (isCheck) {
    try {
      const record = await readLatest(env);
      return json({
        ok: true,
        step: "완료",
        message: `서버 함수가 저장소(${backendName(env)})에 정상 연결되었습니다.`,
        storage: storageSummary(env),
        rev: revOf(record),
        users: Object.keys(record.users || {}).length,
        lastSave: record.lastSave || null,
        restoredFrom: record.restoredFrom !== undefined ? record.restoredFrom : null,
        restoredAt: record.restoredAt || null,
        versions: await versionSummary(env),
        backups: await backupSummary(env),
        ...(url.searchParams.has("stocks") ? { stocks: stockDiagnosis(record) } : {}),
        ...(url.searchParams.has("wealth") ? { 자산: wealthSummary(record) } : {}),
      });
    } catch (error) {
      return json({
        ok: false,
        step: "저장소 연결",
        storage: storageSummary(env),
        error: hasD1(env)
          ? `${error.message} — D1 바인딩 이름이 DB 가 맞는지 확인해주세요.`
          : `${error.message} — 새 Master Key 와 Bin ID 가 맞는지 확인해주세요.`,
      }, 502);
    }
  }

  // 활동 기록은 사이트를 닫아도 관리자가 볼 수 있어야 한다
  const auditMode = url.searchParams.get("audit");
  if (auditMode !== null) return handleAudit(request, env, auditMode);

  // 문 상태 보기·바꾸기 (관리자 화면의 '학생 접속' 스위치)
  if (url.searchParams.has("access")) return handleAccess(request, env);

  if (url.searchParams.has("ban")) return handleBan(request, env);

  // 정지된 계정으로 들어온 요청은 학생 접속이 켜져 있어도 막는다
  const loginId = clip(headerText(request, "X-Login-Id"), 30) || clip(request.headers.get("X-Account") || "", 30);
  if (loginId) {
    const banned = await bannedList(env);
    if (banned.some(b => b.id === loginId)) {
      const origin = requestOrigin(request);
      await auditSafely(env, {
        kind: "login_blocked", account: loginId, name: loginId, ip: origin.ip, device: origin.device, ua: origin.ua,
        detail: ["정지된 계정으로 접속 시도"],
      });
      return json({ error: BANNED_MESSAGE, banned: true }, 503);
    }
  }

  // 로그인 전 화면에 보여줄 것 (공지사항만. 학생 정보는 하나도 없음)
  if (url.searchParams.has("public")) {
    try {
      const record = await readLatest(env);
      return json({ notice: typeof record.notice === "string" ? record.notice : "" });
    } catch (error) {
      return json({ error: error.message }, 502);
    }
  }

  const access = await siteAccess(env);
  if (access === "closed") {
    return json({ error: SITE_CLOSED_MESSAGE, closed: true }, 503);
  }
  if (access === "admin") {
    let current;
    try {
      current = await readLatest(env);
    } catch (error) {
      return json({ error: error.message }, 502);
    }
    const gate = adminGate(request, current, { allowManager: true });
    if (!gate.ok) {
      if (gate.account) {
        const origin = requestOrigin(request);
        await auditSafely(env, {
          kind: "login_blocked", account: gate.account, name: userLabel(current.users, gate.account),
          ip: origin.ip, device: origin.device, ua: origin.ua,
          detail: [`학생 접속이 꺼진 동안 로그인 시도 (비밀번호 ${gate.passwordRight ? "맞음" : "틀림"})`],
        });
      }
      return json({ error: ADMIN_ONLY_MESSAGE, adminOnly: true }, 503);
    }
  }

  /* ---------- 로그인 확인 ---------- */
  let viewer = null;   // REQUIRE_LOGIN 일 때 확인된 사람. 확인이 필요 없는 상태면 null
  if (REQUIRE_LOGIN) {
    let current;
    try {
      current = await readLatest(env);
    } catch (error) {
      return json({ error: error.message }, 502);
    }
    // 저장소가 비어 있는 첫 시작에는 확인할 계정이 없다
    if (current && current.users && Object.keys(current.users).length > 0) {
      const gate = memberGate(request, current);
      if (!gate.ok) {
        if (gate.account) {
          const origin = requestOrigin(request);
          await auditSafely(env, {
            kind: "login_fail", account: gate.account, name: userLabel(current.users, gate.account),
            ip: origin.ip, device: origin.device, ua: origin.ua, detail: [],
          });
        }
        return json({ error: LOGIN_FAIL_MESSAGE, needLogin: true }, 401);
      }
      viewer = gate;
      // 백업·예전 버전·되돌리기는 관리자만
      const adminOnlyRead = request.method === "GET" && ["backups", "backup", "versions", "version"].some(k => url.searchParams.has(k));
      if ((adminOnlyRead || request.method === "POST") && !gate.admin) {
        return json({ error: "관리자만 쓸 수 있어요." }, 403);
      }
    }
  }

  /* ---------- 읽기 ---------- */
  if (request.method === "GET") {
    try {
      // 복구 도구용: 자동 백업 목록
      if (url.searchParams.has("backups")) {
        return json(await backupSummary(env));
      }
      // 복구 도구용: 특정 날짜 백업의 내용 (되돌리기 전에 확인하거나 파일로 보관할 때)
      const wantBackup = url.searchParams.get("backup");
      if (wantBackup !== null) {
        if (wantBackup === "before-reset") {
          const kept = await preResetSnapshot(env);
          if (!kept) return json({ error: "초기화 직전 자료가 없어요." }, 404);
          return json({ record: kept, rev: revOf(kept), date: wantBackup });
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(wantBackup)) return json({ error: "날짜 형식이 올바르지 않아요." }, 400);
        if (!hasD1(env) && !(env && env.BACKUPS)) return json({ error: "자동 백업이 꺼져 있어요." }, 400);
        const saved = await backupGet(env, wantBackup);
        if (!saved) return json({ error: `${wantBackup} 백업이 없어요.` }, 404);
        return json({ record: saved, rev: revOf(saved), date: wantBackup });
      }
      // 복구 도구용: 예전 버전 목록 (예전 저장소가 남아 있을 때만)
      if (url.searchParams.has("versions")) {
        if (!hasJsonbin(env)) return json({ error: D1_VERSION_HINT }, 400);
        const res = await binFetch(env, "/versions");
        if (!res.ok) throw new Error(`버전 목록을 읽지 못했어요 (${res.status})`);
        return json(await res.json());
      }
      // 복구 도구용: 특정 버전의 내용
      const version = url.searchParams.get("version");
      if (version !== null) {
        if (!hasJsonbin(env)) return json({ error: D1_VERSION_HINT }, 400);
        if (!/^\d{1,9}$/.test(version)) return json({ error: "버전 번호가 올바르지 않아요." }, 400);
        const res = await binFetch(env, `/${version}`);
        if (!res.ok) throw new Error(`해당 버전을 읽지 못했어요 (${res.status})`);
        return json(await res.json());
      }
      const record = await readLatest(env);
      return json({ record: REQUIRE_LOGIN ? hidePasswords(record, viewer) : record, rev: revOf(record) });
    } catch (error) {
      return json({ error: error.message }, 502);
    }
  }

  /* ---------- 저장 (판번호가 맞을 때만) ---------- */
  if (request.method === "PUT") {
    let payload;
    try {
      payload = await request.json();
    } catch {
      return json({ error: "요청 형식이 올바르지 않아요." }, 400);
    }
    const baseRev = payload && payload.baseRev;
    const record = payload && payload.record;
    if (!Number.isInteger(baseRev) || baseRev < 0) return json({ error: "baseRev 가 필요해요." }, 400);
    if (!looksValid(record)) return json({ error: "학생 정보가 없는 데이터는 저장할 수 없어요." }, 400);

    // 예전 화면이 보낸 저장은 받지 않는다 (426: 화면을 새로 고쳐야 함)
    const build = record.lastSave && record.lastSave.build;
    if (!Number.isInteger(build) || build < MIN_CLIENT_BUILD) {
      return json({
        error: "outdated",
        message: "사이트가 새로 바뀌었어요. 화면을 새로고침해 주세요.",
        needBuild: MIN_CLIENT_BUILD,
        gotBuild: Number.isInteger(build) ? build : null,
      }, 426);
    }

    let current;
    try {
      current = await readLatest(env);
    } catch (error) {
      return json({ error: error.message }, 502);
    }
    const currentRev = revOf(current);
    if (currentRev !== baseRev) {
      // 내가 읽은 뒤에 누군가 저장함 → 덮어쓰지 않고, 최신 내용을 돌려줌
      return json({ error: "conflict", rev: currentRev, record: REQUIRE_LOGIN ? hidePasswords(current, viewer) : current }, 409);
    }
    const saved = { ...(REQUIRE_LOGIN && viewer ? keepSecrets(current, record, viewer) : record), rev: currentRev + 1 };
    // 새 학기 초기화를 처음 저장하는 순간, 직전 자료를 따로 보관한다 (되돌리거나 확인할 수 있게)
    if (saved.seasonReset && !current.seasonReset) {
      try {
        await savePreReset(env, current);
      } catch (error) {
        return json({ error: `초기화 직전 자료를 보관하지 못해 저장하지 않았어요: ${error.message}` }, 502);
      }
    }
    let stored;
    try {
      stored = await writeRecordIfRev(env, saved, baseRev);
    } catch (error) {
      return json({ error: error.message }, 502);
    }
    if (!stored) {
      // 읽은 바로 그 순간과 쓰기 사이에 누가 먼저 저장함 (D1 이 막아 줌)
      let fresh;
      try {
        fresh = await readLatest(env);
      } catch (error) {
        return json({ error: error.message }, 502);
      }
      return json({ error: "conflict", rev: revOf(fresh), record: REQUIRE_LOGIN ? hidePasswords(fresh, viewer) : fresh }, 409);
    }
    // 돈이 움직였거나 비밀번호가 바뀐 저장만 남긴다 (주가만 바뀐 저장까지 적으면 너무 많음)
    const changes = auditChanges(current, saved);
    if (changes.length > 0) {
      const origin = requestOrigin(request);
      await auditSafely(env, {
        kind: "save",
        account: origin.account,
        name: origin.account ? userLabel(saved.users, origin.account) : clip(String((saved.lastSave && saved.lastSave.by) || ""), 30),
        ip: origin.ip, device: origin.device, ua: origin.ua, detail: changes,
      });
    }
    // 백업이 실패해도 저장 자체는 성공으로 본다 (백업 때문에 수업이 막히면 안 됨)
    try {
      await ensureDailyBackup(env, saved);
    } catch (error) {
      console.error("자동 백업 실패:", error);
    }
    return json({ ok: true, rev: currentRev + 1 });
  }

  /* ---------- 되돌리기 (관리자 비밀번호 필요) ---------- */
  if (request.method === "POST") {
    let payload;
    try {
      payload = await request.json();
    } catch {
      return json({ error: "요청 형식이 올바르지 않아요." }, 400);
    }
    const version = payload && payload.restoreVersion;
    const uploaded = payload && payload.record;
    const backupDate = payload && payload.restoreBackup;
    const fromFile = uploaded !== undefined;
    const fromBackup = typeof backupDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(backupDate);
    if (!fromFile && !fromBackup && (!Number.isInteger(version) || version < 0)) {
      return json({ error: "되돌릴 날짜나 버전 번호, 백업 내용 중 하나가 필요해요." }, 400);
    }

    let current;
    try {
      current = await readLatest(env);
    } catch (error) {
      return json({ error: error.message }, 502);
    }
    if (!canRestore(current, payload.password, env)) {
      return json({ error: "비밀번호가 맞지 않아요. 관리자 비밀번호나 복구 비밀번호를 입력해주세요." }, 403);
    }

    let target;
    let source;
    if (fromFile) {
      target = uploaded;
      source = "백업 파일";
    } else if (fromBackup) {
      if (!hasD1(env) && !(env && env.BACKUPS)) return json({ error: "자동 백업이 꺼져 있어요." }, 400);
      try {
        target = await backupGet(env, backupDate);
      } catch (error) {
        return json({ error: `백업을 읽지 못했어요: ${error.message}` }, 502);
      }
      if (!target) return json({ error: `${backupDate} 백업이 없어요.` }, 404);
      source = `자동 백업 ${backupDate}`;
    } else {
      if (!hasJsonbin(env)) return json({ error: D1_VERSION_HINT }, 400);
      try {
        const res = await binFetch(env, `/${version}`);
        if (!res.ok) throw new Error(`해당 버전을 읽지 못했어요 (${res.status})`);
        target = (await res.json()).record;
      } catch (error) {
        return json({ error: error.message }, 502);
      }
      source = version;
    }
    if (!looksValid(target)) {
      return json({ error: "되돌릴 내용에 학생 정보가 없어요. 올바른 백업인지 확인해주세요." }, 400);
    }

    // 되돌린 뒤에도 판번호는 계속 커지도록 (되돌림 감지가 오작동하지 않게 함)
    const nextRev = Math.max(revOf(current), revOf(target)) + 1;
    // 비밀번호가 빠진 사본(관리자가 아닌 화면에서 남긴 것)으로 되돌려도 지금 비밀번호는 지킨다
    if (REQUIRE_LOGIN) target = keepSecrets(current, target, viewer);
    try {
      await writeRecord(env, { ...target, rev: nextRev, restoredFrom: source, restoredAt: new Date().toISOString() });
    } catch (error) {
      return json({ error: error.message }, 502);
    }
    const origin = requestOrigin(request);
    await auditSafely(env, {
      kind: "restore", account: origin.account, name: "", ip: origin.ip, device: origin.device, ua: origin.ua,
      detail: [`${source} 으로 되돌림`],
    });
    return json({ ok: true, rev: nextRev, restoredFrom: source });
  }

  return json({ error: "GET, PUT, POST 만 받을 수 있어요." }, 405);
}
