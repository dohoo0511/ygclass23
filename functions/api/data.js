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

/* ===================== 미니게임 랭킹 =====================
   점수는 학급 기록과 따로 표에 둔다 (서른 명이 동시에 게임을 해도 학급 기록 저장과 부딪히지 않게).
   3일마다(한국 시간 0시 기준) 새 회차가 시작되고, 끝난 회차의 상금은 서버가 한 번만 준다.
     시작(start): 서버가 시작 시각을 적은 표를 준다.  끝(submit): 표와 점수를 낸다.
   걸린 시간으로는 나올 수 없는 점수는 받지 않는다. 화면을 고쳐 점수만 보내는 장난을 막는 최소한의 장치다. */
const GAME_PERIOD_DAYS = 3;
const GAME_PRIZES = [20, 10, 5];
// 게임별 순위에 주는 점수. 이 점수를 모두 더한 것이 종합 랭킹이고, 상금은 종합 랭킹에만 준다
const GAME_RANK_POINTS = [10, 8, 6, 5, 4, 3, 2];
const GAME_JOIN_POINT = 1;
// possible(초): 그 시간 안에 사람이 낼 수 있는 가장 높은 점수 (넉넉하게)
const GAMES = {
  stairs: { possible: (sec) => sec * 11 + 5 },
  stack: { possible: (sec) => sec * 2.5 + 2 },
  runner: { possible: (sec) => sec * 10.5 + 10 },
  memory: { possible: (sec) => { let n = 0; let t = 0; while (n < 200 && t <= sec) { n++; t += n * 0.3 + 0.4; } return n; } },
  fly: { possible: (sec) => sec * 1.05 + 1 },
  dodge: { possible: (sec) => sec * 10.5 + 10 },
  mole: { possible: (sec) => Math.min(sec * 6 + 3, 140) },      // 30초짜리
  number: { possible: (sec) => Math.min(sec * 6 + 3, 180) },    // 30초짜리
};
const GAME_PLAY_MAX_MS = 60 * 60 * 1000;   // 한 판은 길어도 한 시간
const GAME_KEEP_PERIODS = 20;

const CREATE_SCORES = `CREATE TABLE IF NOT EXISTS game_scores (
  period INTEGER NOT NULL,
  game TEXT NOT NULL,
  account TEXT NOT NULL,
  score INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (period, game, account)
)`;
const CREATE_PLAYS = `CREATE TABLE IF NOT EXISTS game_plays (
  token TEXT PRIMARY KEY,
  account TEXT NOT NULL,
  game TEXT NOT NULL,
  started_at INTEGER NOT NULL
)`;
// 1:1 대결. state: wait(상대 기다림) → play → done.  target 이 있으면 그 학생만 받을 수 있는 신청
const CREATE_MATCHES = `CREATE TABLE IF NOT EXISTS game_matches (
  id TEXT PRIMARY KEY,
  period INTEGER NOT NULL,
  seed INTEGER NOT NULL,
  state TEXT NOT NULL,
  target TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  start_at INTEGER NOT NULL,
  a TEXT NOT NULL, a_score INTEGER NOT NULL, a_done INTEGER NOT NULL, a_at INTEGER NOT NULL,
  b TEXT NOT NULL, b_score INTEGER NOT NULL, b_done INTEGER NOT NULL, b_at INTEGER NOT NULL,
  winner TEXT NOT NULL
)`;
// 여럿이 대결하는 방. ready_at: 둘 이상 모인 시각 (그때부터 잠시 뒤 저절로 시작)
const CREATE_ROOMS = `CREATE TABLE IF NOT EXISTS game_rooms (
  id TEXT PRIMARY KEY,
  period INTEGER NOT NULL,
  seed INTEGER NOT NULL,
  state TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  ready_at INTEGER NOT NULL,
  start_at INTEGER NOT NULL,
  winner TEXT NOT NULL
)`;
const CREATE_ROOM_PLAYERS = `CREATE TABLE IF NOT EXISTS game_room_players (
  room TEXT NOT NULL,
  account TEXT NOT NULL,
  score INTEGER NOT NULL,
  done INTEGER NOT NULL,
  at INTEGER NOT NULL,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (room, account)
)`;
const gamesReady = new WeakSet();
async function ensureGames(env) {
  if (gamesReady.has(env.DB)) return;
  await env.DB.prepare(CREATE_SCORES).run();
  await env.DB.prepare(CREATE_PLAYS).run();
  await env.DB.prepare(CREATE_MATCHES).run();
  await env.DB.prepare(CREATE_ROOMS).run();
  await env.DB.prepare(CREATE_ROOM_PLAYERS).run();
  gamesReady.add(env.DB);
}

const GAME_PERIOD_MS = GAME_PERIOD_DAYS * 24 * 60 * 60 * 1000;
const GAME_KST_MS = 9 * 60 * 60 * 1000;
let gameNow = () => Date.now();
export function __setGameClockForTest(fn) { gameNow = fn; }
const gamePeriodOf = (ms) => Math.floor((ms + GAME_KST_MS) / GAME_PERIOD_MS);
const gamePeriodEnd = (period) => (period + 1) * GAME_PERIOD_MS - GAME_KST_MS;

// 한 회차의 게임별 순위와 종합 순위. 학생이 아니거나 정지된 계정은 뺀다
async function gameStandings(env, record, period) {
  await ensureGames(env);
  const res = await env.DB.prepare(
    "SELECT game, account, score, at FROM game_scores WHERE period = ?1 ORDER BY score DESC, at ASC"
  ).bind(period).all();
  const banned = new Set((await bannedList(env)).map((b) => b.id));
  const users = (record && record.users) || {};
  const games = {};
  for (const id of Object.keys(GAMES)) games[id] = [];
  const total = new Map();
  for (const row of (res && res.results) || []) {
    const user = Object.prototype.hasOwnProperty.call(users, row.account) ? users[row.account] : null;
    if (!games[row.game] || !user || user.role !== "student" || banned.has(row.account)) continue;
    const list = games[row.game];
    const points = GAME_RANK_POINTS[list.length] || GAME_JOIN_POINT;
    list.push({ account: row.account, name: user.name || row.account, score: row.score, points });
    const t = total.get(row.account) || { account: row.account, name: user.name || row.account, points: 0, wins: 0, at: 0 };
    t.points += points;
    if (list.length === 1) t.wins += 1;
    t.at = Math.max(t.at, row.at);
    total.set(row.account, t);
  }
  // 점수가 같으면 1등을 많이 한 사람, 그것도 같으면 먼저 기록을 세운 사람
  const overall = [...total.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || a.at - b.at);
  return { games, overall };
}

// 끝난 회차의 상금 지급. 지급 표시(games.lastSettled)와 파이를 한 번의 저장으로 함께 쓰므로 두 번 줄 수 없다
async function settleGames(env, current) {
  if (!hasD1(env) || !current || !current.users) return current;
  const now = gameNow();
  const last = gamePeriodOf(now) - 1;
  const settled = current.games && Number.isInteger(current.games.lastSettled) ? current.games.lastSettled : null;
  if (settled !== null && settled >= last) return current;

  const next = { ...current, users: { ...current.users }, rev: revOf(current) + 1, games: { ...(current.games || {}), lastSettled: last } };
  const detail = [];
  // 처음 켰을 때는 지난 회차가 없다. 오래 아무도 안 들어왔어도 밀린 회차를 차례로 준다
  for (let p = settled === null ? last + 1 : Math.max(settled + 1, last - GAME_KEEP_PERIODS + 1); p <= last; p++) {
    const { overall } = await gameStandings(env, current, p);
    const winners = overall.slice(0, GAME_PRIZES.length).map((w, i) => ({ account: w.account, name: w.name, points: w.points, prize: GAME_PRIZES[i] }));
    next.games.last = { period: p, winners };
    winners.forEach((w, i) => {
      const user = { ...next.users[w.account] };
      user.pi = (Number(user.pi) || 0) + w.prize;
      user.notices = [{ t: now + i, k: "grant", a: w.prize, x: `게임 랭킹 ${i + 1}등` }, ...(Array.isArray(user.notices) ? user.notices : [])].slice(0, 10);
      next.users[w.account] = user;
      detail.push(`${w.account}(${w.name}) 게임 랭킹 ${i + 1}등 +${w.prize}π`);
    });
    if (winners.length > 0) {
      const bank = { ...(next.bank || {}) };
      const text = `🏆 게임 랭킹 상금: ${winners.map((w, i) => `${i + 1}등 ${w.name} ${w.prize}π`).join(" · ")}`;
      bank.logs = [{ id: `game-${p}`, type: "grant", text, studentIds: winners.map((w) => w.account), createdAt: now, read: false }, ...(Array.isArray(bank.logs) ? bank.logs : [])].slice(0, 80);
      next.bank = bank;
    }
  }
  if (!(await writeRecordIfRev(env, next, revOf(current)))) return readLatest(env);   // 그 사이 누가 저장함 → 다음 요청 때 다시
  if (detail.length > 0) await auditSafely(env, { kind: "game", account: "", name: "서버", detail });
  try {
    await ensureGames(env);
    await env.DB.prepare("DELETE FROM game_scores WHERE period < ?1").bind(last - GAME_KEEP_PERIODS).run();
  } catch (error) {
    console.error("오래된 게임 점수를 지우지 못함:", error);   // 상금은 이미 저장됨
  }
  return next;
}

function hasOverdueLoan(record, account, now) {
  return ((record.bank && record.bank.loans) || []).some((l) => l && l.status === "active" && l.studentId === account && now > l.dueAt);
}

/* ===================== 계단 오르기 1:1 대결 =====================
   둘이 같은 계단(seed)을 60초 동안 오른다. 화면은 1초마다 자기 점수를 알리고 상대 점수를 받아 간다.
   승패는 서버가 정한다: 떨어진 사람보다 높이 올라가면 바로 승리, 둘 다 끝나면 높은 쪽이 승리. 파이는 오가지 않는다 */
const PVP_COUNTDOWN_MS = 4500;     // 상대를 찾은 뒤 시작까지 (두 화면이 모두 알아챌 시간)
const PVP_PLAY_MS = 60 * 1000;
const PVP_FRESH_MS = 8 * 1000;     // 이보다 오래 소식이 없으면 기다리다 나간 것으로 본다
const PVP_LOST_MS = 10 * 1000;     // 대결 중 이보다 오래 소식이 없으면 그 점수로 끝난 것으로 본다

const readMatch = (env, id) => env.DB.prepare("SELECT * FROM game_matches WHERE id = ?1").bind(id).first();

// 상대가 기다리는 대결에 들어간다. 둘이 동시에 들어와도 한 명만 성공한다
async function claimMatch(env, id, account, now) {
  const start = now + PVP_COUNTDOWN_MS;
  const res = await env.DB.prepare(
    "UPDATE game_matches SET b = ?1, state = 'play', start_at = ?2, a_at = ?2, b_at = ?2 WHERE id = ?3 AND state = 'wait'"
  ).bind(account, start, id).run();
  return res.meta.changes === 1;
}

async function openMatch(env, account, target, now, period) {
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO game_matches (id, period, seed, state, target, created_at, start_at, a, a_score, a_done, a_at, b, b_score, b_done, b_at, winner)
     VALUES (?1, ?2, ?3, 'wait', ?4, ?5, 0, ?6, 0, 0, ?5, '', 0, 0, 0, '')`
  ).bind(id, period, Math.floor(Math.random() * 2147483647), target, now, account).run();
  return id;
}

async function settleMatch(env, m, now) {
  if (!m || m.state !== "play") return m;
  const timeUp = now > m.start_at + PVP_PLAY_MS + 2500;
  const aOut = timeUp || m.a_done === 1 || now - m.a_at > PVP_LOST_MS;
  const bOut = timeUp || m.b_done === 1 || now - m.b_at > PVP_LOST_MS;
  let winner = null;
  if (aOut && m.b_score > m.a_score) winner = m.b;
  else if (bOut && m.a_score > m.b_score) winner = m.a;
  else if (aOut && bOut) winner = "";   // 비김
  if (winner === null) return m;
  await env.DB.prepare("UPDATE game_matches SET state = 'done', winner = ?1 WHERE id = ?2 AND state = 'play'").bind(winner, m.id).run();
  return readMatch(env, m.id);
}

function matchView(m, account, record, now) {
  if (!m || (m.a !== account && m.b !== account)) return { state: "gone", now };
  if (m.state === "wait") return { id: m.id, state: "wait", now };
  const [me, other] = m.a === account ? ["a", "b"] : ["b", "a"];
  const user = record.users[m[other]] || {};
  return {
    id: m.id, state: m.state, now, startAt: m.start_at, endAt: m.start_at + PVP_PLAY_MS, seed: m.seed,
    me: { score: m[me + "_score"] },
    rival: { account: m[other], name: user.name || m[other], skin: typeof user.skin === "string" ? user.skin : "", score: m[other + "_score"], done: m[other + "_done"] === 1 },
    result: m.state !== "done" ? null : m.winner === "" ? "draw" : m.winner === account ? "win" : "lose",
  };
}

// 하다 만 대결 정리: 기다리던 것은 지우고, 하던 것은 그 점수로 끝낸다. 지난 회차 기록도 지운다
async function clearOldPvp(env, account, now, period) {
  await env.DB.prepare("DELETE FROM game_matches WHERE period < ?1 OR (state = 'wait' AND (a = ?2 OR a_at < ?3))").bind(period - 1, account, now - PVP_PLAY_MS).run();
  await env.DB.prepare("UPDATE game_matches SET a_done = 1 WHERE state = 'play' AND a = ?1").bind(account).run();
  await env.DB.prepare("UPDATE game_matches SET b_done = 1 WHERE state = 'play' AND b = ?1").bind(account).run();
  await env.DB.prepare("DELETE FROM game_room_players WHERE account = ?1 AND room IN (SELECT id FROM game_rooms WHERE state = 'wait')").bind(account).run();
  await env.DB.prepare("UPDATE game_room_players SET done = 1 WHERE account = ?1 AND done = 0").bind(account).run();
  await env.DB.prepare("DELETE FROM game_room_players WHERE room IN (SELECT id FROM game_rooms WHERE period < ?1)").bind(period - 1).run();
  await env.DB.prepare(
    "DELETE FROM game_rooms WHERE period < ?1 OR (state = 'wait' AND created_at < ?2 AND id NOT IN (SELECT room FROM game_room_players))"
  ).bind(period - 1, now - PVP_PLAY_MS).run();
}

/* ---------- 여럿이 대결 ----------
   방 하나에 2~8명. 먼저 온 사람이 [시작]을 누르거나, 둘이 모이고 20초가 지나거나, 꽉 차면 시작한다 */
const ROOM_MAX = 8;
const ROOM_AUTO_MS = 20 * 1000;

const readRoom = (env, id) => env.DB.prepare("SELECT * FROM game_rooms WHERE id = ?1").bind(id).first();
async function roomPlayers(env, id) {
  return ((await env.DB.prepare("SELECT * FROM game_room_players WHERE room = ?1 ORDER BY joined_at, account").bind(id).all()).results) || [];
}
// 사람이 기다리고 있고 자리가 남은 방 (먼저 만든 것부터)
async function openRooms(env, now) {
  return ((await env.DB.prepare(
    `SELECT r.id, r.created_at, COUNT(*) AS n FROM game_rooms r JOIN game_room_players p ON p.room = r.id
     WHERE r.state = 'wait' AND p.at > ?1 GROUP BY r.id, r.created_at HAVING COUNT(*) < ${ROOM_MAX} ORDER BY r.created_at, r.id`
  ).bind(now - PVP_FRESH_MS).all()).results) || [];
}
// 시작했거나 꽉 찬 방에는 들어가지 못한다 (확인과 들어가기가 한 문장이라, 동시에 눌러도 8명을 넘지 않는다)
async function enterRoom(env, id, account, now) {
  const res = await env.DB.prepare(
    `INSERT OR IGNORE INTO game_room_players (room, account, score, done, at, joined_at)
     SELECT ?1, ?2, 0, 0, ?3, ?3 WHERE EXISTS (SELECT 1 FROM game_rooms WHERE id = ?1 AND state = 'wait')
     AND (SELECT COUNT(*) FROM game_room_players WHERE room = ?1) < ${ROOM_MAX}`
  ).bind(id, account, now).run();
  return res.meta.changes === 1;
}
async function startRoom(env, id, now) {
  const start = now + PVP_COUNTDOWN_MS;
  const res = await env.DB.prepare(
    "UPDATE game_rooms SET state = 'play', start_at = ?1 WHERE id = ?2 AND state = 'wait' AND (SELECT COUNT(*) FROM game_room_players WHERE room = ?2) >= 2"
  ).bind(start, id).run();
  if (res.meta.changes === 1) await env.DB.prepare("UPDATE game_room_players SET at = ?1 WHERE room = ?2").bind(start, id).run();
}

async function settleRoom(env, room, players, now) {
  if (room.state !== "play") return room;
  const timeUp = now > room.start_at + PVP_PLAY_MS + 2500;
  const alive = timeUp ? [] : players.filter((p) => !p.done && now - p.at <= PVP_LOST_MS);
  const best = Math.max(...players.map((p) => p.score));
  const top = players.filter((p) => p.score === best);
  // 혼자 남아 이미 가장 높으면 더 기다릴 것이 없다
  const settled = alive.length === 0 || (alive.length === 1 && top.length === 1 && top[0] === alive[0]);
  if (!settled) return room;
  await env.DB.prepare("UPDATE game_rooms SET state = 'done', winner = ?1 WHERE id = ?2 AND state = 'play'")
    .bind(top.length === 1 && best > 0 ? top[0].account : "", room.id).run();
  return readRoom(env, room.id);
}

function roomView(room, players, account, record, now) {
  if (!room || !players.some((p) => p.account === account)) return { state: "gone", now };
  const list = players.map((p) => {
    const user = record.users[p.account] || {};
    return {
      account: p.account, name: user.name || p.account, skin: typeof user.skin === "string" ? user.skin : "",
      score: Math.max(0, p.score), left: p.score < 0, done: p.done === 1, place: 1 + players.filter((o) => o.score > p.score).length,
    };
  });
  const view = { id: room.id, state: room.state, now, max: ROOM_MAX, players: list };
  if (room.state === "wait") return { ...view, host: players[0].account, autoAt: room.ready_at ? room.ready_at + ROOM_AUTO_MS : 0 };
  list.sort((a, b) => a.place - b.place);
  return { ...view, startAt: room.start_at, endAt: room.start_at + PVP_PLAY_MS, seed: room.seed };
}

async function handleRoom(env, mode, payload, account, record, now, period) {
  let id = String(payload.id || "");
  const show = async () => json(roomView(await readRoom(env, id), await roomPlayers(env, id), account, record, now));

  if (mode === "room_join") {
    await clearOldPvp(env, account, now, period);
    for (const room of await openRooms(env, now)) {
      if (await enterRoom(env, room.id, account, now)) { id = room.id; return show(); }
    }
    id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO game_rooms (id, period, seed, state, created_at, ready_at, start_at, winner) VALUES (?1, ?2, ?3, 'wait', ?4, 0, 0, '')")
      .bind(id, period, Math.floor(Math.random() * 2147483647), now).run();
    await enterRoom(env, id, account, now);
    return show();
  }

  let room = await readRoom(env, id);
  let players = room ? await roomPlayers(env, id) : [];
  const mine = players.find((p) => p.account === account);
  if (!mine) return json(mode === "room_leave" ? { ok: true } : { state: "gone", now });

  if (mode === "room_leave") {
    if (room.state === "wait") await env.DB.prepare("DELETE FROM game_room_players WHERE room = ?1 AND account = ?2").bind(id, account).run();
    // 떨어지기 전에 나가면 꼴찌 (-1)
    else if (room.state === "play") await env.DB.prepare("UPDATE game_room_players SET score = -1, done = 1 WHERE room = ?1 AND account = ?2 AND done = 0").bind(id, account).run();
    return json({ ok: true });
  }
  if (mode === "room_start") {
    if (players[0].account !== account) return json({ error: "먼저 온 친구만 시작할 수 있어요." }, 403);
    await startRoom(env, id, now);
    return show();
  }
  if (mode !== "room_tick") return json({ error: "알 수 없는 요청이에요." }, 400);

  if (room.state === "wait") {
    await env.DB.prepare("UPDATE game_room_players SET at = ?1 WHERE room = ?2 AND account = ?3").bind(now, id, account).run();
    // 소식이 끊긴 사람은 방에서 뺀다 (그 사이 시작했으면 그대로 둔다)
    await env.DB.prepare("DELETE FROM game_room_players WHERE room = ?1 AND at < ?2 AND EXISTS (SELECT 1 FROM game_rooms WHERE id = ?1 AND state = 'wait')")
      .bind(id, now - PVP_FRESH_MS).run();
    players = await roomPlayers(env, id);
    if (players.length === 1) {
      if (room.ready_at) await env.DB.prepare("UPDATE game_rooms SET ready_at = 0 WHERE id = ?1").bind(id).run();
      // 동시에 눌러 방이 둘로 나뉘었으면, 혼자인 쪽이 먼저 만든 방으로 옮긴다
      const older = (await openRooms(env, now)).find((r) => r.id !== id && (r.created_at < room.created_at || (r.created_at === room.created_at && r.id < id)));
      if (older && (await enterRoom(env, older.id, account, now))) {
        await env.DB.prepare("DELETE FROM game_room_players WHERE room = ?1 AND account = ?2").bind(id, account).run();
        id = older.id;
      }
    } else if (!room.ready_at) {
      await env.DB.prepare("UPDATE game_rooms SET ready_at = ?1 WHERE id = ?2 AND ready_at = 0").bind(now, id).run();
    }
    if (players.length >= ROOM_MAX || (players.length > 1 && room.ready_at && now >= room.ready_at + ROOM_AUTO_MS)) await startRoom(env, id, now);
    return show();
  }
  if (room.state === "play") {
    const sec = Math.max(0, Math.min(now, room.start_at + PVP_PLAY_MS) - room.start_at) / 1000;
    const most = sec > 0 ? Math.floor(GAMES.stairs.possible(sec)) : 0;
    const score = Number.isInteger(payload.score) ? Math.max(0, Math.min(payload.score, most)) : 0;
    await env.DB.prepare("UPDATE game_room_players SET score = MAX(score, ?1), done = ?2, at = MAX(at, ?3) WHERE room = ?4 AND account = ?5 AND done = 0")
      .bind(score, payload.done === true ? 1 : 0, now, id, account).run();
    players = await roomPlayers(env, id);
    room = await settleRoom(env, room, players, now);
  }
  return json(roomView(room, players, account, record, now));
}

async function handlePvp(env, mode, payload, account, record, now, period) {
  const id = String(payload.id || "");
  if (mode === "pvp_join") {
    const target = String(payload.target || "");
    if (target) {
      const other = Object.prototype.hasOwnProperty.call(record.users, target) ? record.users[target] : null;
      if (target === account || !other || other.role !== "student") return json({ error: "대결할 수 없는 상대예요." }, 400);
      if ((await bannedList(env)).some((b) => b.id === target) || hasOverdueLoan(record, target, now)) return json({ error: "지금 대결할 수 없는 상대예요." }, 400);
    }
    await clearOldPvp(env, account, now, period);

    const open = ((await env.DB.prepare(
      "SELECT id, a, target FROM game_matches WHERE state = 'wait' AND a <> ?1 AND (target = '' OR target = ?1) AND a_at > ?2 ORDER BY created_at, id"
    ).bind(account, now - PVP_FRESH_MS).all()).results || [])
      .filter((m) => (id ? m.id === id : target ? m.a === target && m.target === account : true));
    for (const m of open) {
      if (await claimMatch(env, m.id, account, now)) return json(matchView(await readMatch(env, m.id), account, record, now));
    }
    if (id) return json({ error: "이미 끝난 대결 신청이에요." }, 400);
    return json({ id: await openMatch(env, account, target, now, period), state: "wait", now });
  }

  let m = await readMatch(env, id);
  if (mode === "pvp_leave") {
    if (m && m.state === "wait" && (m.a === account || m.target === account)) {
      await env.DB.prepare("DELETE FROM game_matches WHERE id = ?1 AND state = 'wait'").bind(id).run();
    } else if (m && m.state === "play" && (m.a === account || m.b === account)) {
      const isA = m.a === account;
      // 떨어지기 전에 나가면 진 것으로, 떨어진 뒤에 나가면 결과를 그대로 기다린다
      if (!(isA ? m.a_done : m.b_done)) {
        await env.DB.prepare("UPDATE game_matches SET state = 'done', winner = ?1 WHERE id = ?2 AND state = 'play'").bind(isA ? m.b : m.a, id).run();
      }
    }
    return json({ ok: true });
  }

  if (mode === "pvp_tick") {
    if (m && m.state === "wait" && m.a === account) {
      await env.DB.prepare("UPDATE game_matches SET a_at = ?1 WHERE id = ?2").bind(now, id).run();
      // 둘이 동시에 눌러 서로 기다리고 있으면, 늦게 만든 쪽이 먼저 만든 쪽으로 들어간다
      if (m.target === "") {
        const older = await env.DB.prepare(
          "SELECT id FROM game_matches WHERE state = 'wait' AND target = '' AND a <> ?1 AND a_at > ?2 AND (created_at < ?3 OR (created_at = ?3 AND id < ?4)) ORDER BY created_at, id"
        ).bind(account, now - PVP_FRESH_MS, m.created_at, id).first();
        if (older) {
          const gone = await env.DB.prepare("DELETE FROM game_matches WHERE id = ?1 AND state = 'wait'").bind(id).run();
          if (gone.meta.changes === 1) {
            const next = (await claimMatch(env, older.id, account, now)) ? older.id : await openMatch(env, account, "", now, period);
            return json(matchView(await readMatch(env, next), account, record, now));
          }
        }
      }
      m = await readMatch(env, id);
    } else if (m && m.state === "play" && (m.a === account || m.b === account)) {
      const side = m.a === account ? "a" : "b";
      const sec = Math.max(0, Math.min(now, m.start_at + PVP_PLAY_MS) - m.start_at) / 1000;
      const most = sec > 0 ? Math.floor(GAMES.stairs.possible(sec)) : 0;
      const score = Number.isInteger(payload.score) ? Math.max(0, Math.min(payload.score, most)) : 0;
      // 점수는 오르기만 하고, 떨어진 뒤에는 더 오르지 않는다
      await env.DB.prepare(
        `UPDATE game_matches SET ${side}_score = MAX(${side}_score, ?1), ${side}_done = ?2, ${side}_at = MAX(${side}_at, ?3) WHERE id = ?4 AND state = 'play' AND ${side}_done = 0`
      ).bind(score, payload.done === true ? 1 : 0, now, id).run();
      m = await settleMatch(env, await readMatch(env, id), now);
    }
    return json(matchView(m, account, record, now));
  }
  return json({ error: "알 수 없는 요청이에요." }, 400);
}

// 이번 회차 대결 전적 (많이 이긴 순)
async function pvpStandings(env, record, period) {
  const rows = ((await env.DB.prepare("SELECT a, b, winner FROM game_matches WHERE period = ?1 AND state = 'done'").bind(period).all()).results) || [];
  const banned = new Set((await bannedList(env)).map((b) => b.id));
  const total = new Map();
  for (const m of rows) {
    for (const id of [m.a, m.b]) {
      const user = record.users[id];
      if (!user || user.role !== "student" || banned.has(id)) continue;
      const t = total.get(id) || { account: id, name: user.name || id, wins: 0, losses: 0 };
      if (m.winner === id) t.wins += 1; else if (m.winner !== "") t.losses += 1;
      total.set(id, t);
    }
  }
  // 여럿이 대결은 1등만 1승으로 센다 (나머지를 패로 세면 여럿이 할수록 불리해서)
  const rooms = ((await env.DB.prepare("SELECT winner, COUNT(*) AS n FROM game_rooms WHERE period = ?1 AND state = 'done' AND winner <> '' GROUP BY winner").bind(period).all()).results) || [];
  for (const { winner: id, n } of rooms) {
    const user = record.users[id];
    if (!user || user.role !== "student" || banned.has(id)) continue;
    const t = total.get(id) || { account: id, name: user.name || id, wins: 0, losses: 0 };
    t.wins += n;
    total.set(id, t);
  }
  return [...total.values()].sort((x, y) => y.wins - x.wins || x.losses - y.losses);
}

// /api/data?game=ranks , ?game=invites (GET) , ?game=pvp_join·pvp_tick·pvp_leave , ?game=room_join·room_tick·room_start·room_leave (POST) , , ?game=start , ?game=submit , ?game=remove (관리자) (POST)
async function handleGame(request, env, mode, viewer) {
  if (!hasD1(env)) return json({ error: "게임 랭킹은 D1 저장소에서만 쓸 수 있어요." }, 400);
  if (!viewer) return json({ error: LOGIN_FAIL_MESSAGE, needLogin: true }, 401);
  await ensureGames(env);
  const now = gameNow();
  const period = gamePeriodOf(now);
  const record = await settleGames(env, await readLatest(env));
  const me = record.users[viewer.account] || {};

  if (mode === "ranks" && request.method === "GET") {
    const { games, overall } = await gameStandings(env, record, period);
    const mine = {};
    for (const [id, list] of Object.entries(games)) {
      const i = list.findIndex((r) => r.account === viewer.account);
      if (i >= 0) mine[id] = { rank: i + 1, score: list[i].score };
    }
    const mi = overall.findIndex((r) => r.account === viewer.account);
    const pvp = await pvpStandings(env, record, period);
    const pi = pvp.findIndex((r) => r.account === viewer.account);
    const top = viewer.admin ? 50 : 10;
    return json({
      now, endsAt: gamePeriodEnd(period), prizes: GAME_PRIZES,
      games: Object.fromEntries(Object.entries(games).map(([id, list]) => [id, list.slice(0, top)])),
      overall: overall.slice(0, top).map(({ account, name, points }) => ({ account, name, points })),
      mine, myOverall: mi >= 0 ? { rank: mi + 1, points: overall[mi].points } : null,
      pvp: pvp.slice(0, top), myPvp: pi >= 0 ? { rank: pi + 1, wins: pvp[pi].wins, losses: pvp[pi].losses } : null,
      last: (record.games && record.games.last) || null,
    });
  }
  if (mode === "invites" && request.method === "GET") {
    const rows = ((await env.DB.prepare("SELECT id, a FROM game_matches WHERE state = 'wait' AND target = ?1 AND a_at > ?2 ORDER BY created_at").bind(viewer.account, now - PVP_FRESH_MS).all()).results) || [];
    const open = (await openRooms(env, now))[0];
    return json({ room: open ? { id: open.id, count: open.n } : null, invites: rows.map((r) => ({ id: r.id, account: r.a, name: (record.users[r.a] || {}).name || r.a })) });
  }
  if (request.method !== "POST") return json({ error: "지원하지 않는 요청이에요." }, 405);
  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "요청 형식이 올바르지 않아요." }, 400);
  }
  payload = payload || {};

  if (mode === "remove") {
    if (!viewer.admin) return json({ error: "관리자만 쓸 수 있어요." }, 403);
    await env.DB.prepare("DELETE FROM game_scores WHERE period = ?1 AND game = ?2 AND account = ?3")
      .bind(period, String(payload.game || ""), String(payload.account || "")).run();
    return json({ ok: true });
  }

  if (me.role !== "student") return json({ error: "학생만 랭킹에 참여할 수 있어요.", practice: true }, 403);
  if (hasOverdueLoan(record, viewer.account, now)) return json({ error: "대출 상환 기한이 지나서 게임을 할 수 없어요. 먼저 대출을 갚아 주세요." }, 403);

  if (mode.startsWith("room_")) return handleRoom(env, mode, payload, viewer.account, record, now, period);
  if (mode.startsWith("pvp_")) return handlePvp(env, mode, payload, viewer.account, record, now, period);

  if (mode === "start") {
    const game = String(payload.game || "");
    if (!Object.prototype.hasOwnProperty.call(GAMES, game)) return json({ error: "없는 게임이에요." }, 400);
    const token = crypto.randomUUID();
    await env.DB.prepare("DELETE FROM game_plays WHERE started_at < ?1").bind(now - GAME_PLAY_MAX_MS).run();
    await env.DB.prepare("INSERT INTO game_plays (token, account, game, started_at) VALUES (?1, ?2, ?3, ?4)")
      .bind(token, viewer.account, game, now).run();
    return json({ token });
  }

  if (mode === "submit") {
    const score = payload.score;
    if (!Number.isInteger(score) || score < 0) return json({ error: "점수가 올바르지 않아요." }, 400);
    // 표는 한 번만 쓸 수 있다 (지우면서 읽으므로 같은 표를 두 번 내도 한 번만 통과)
    const play = await env.DB.prepare("DELETE FROM game_plays WHERE token = ?1 AND account = ?2 RETURNING game, started_at")
      .bind(String(payload.token || ""), viewer.account).first();
    if (!play || now - play.started_at > GAME_PLAY_MAX_MS) return json({ error: "게임 기록을 확인할 수 없어요. 다시 해 주세요." }, 400);
    if (score > GAMES[play.game].possible((now - play.started_at) / 1000)) {
      await auditSafely(env, { kind: "game_reject", account: viewer.account, name: userLabel(record.users, viewer.account), ...originOnly(request), detail: [`${play.game} ${score}점: 걸린 시간으로 나올 수 없는 점수`] });
      return json({ error: "걸린 시간에 비해 점수가 너무 높아서 기록하지 않았어요." }, 400);
    }
    if (score > 0) {
      await env.DB.prepare(
        `INSERT INTO game_scores (period, game, account, score, at) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(period, game, account) DO UPDATE SET score = excluded.score, at = excluded.at WHERE excluded.score > game_scores.score`
      ).bind(period, play.game, viewer.account, score, now).run();
    }
    const list = (await gameStandings(env, record, period)).games[play.game];
    const i = list.findIndex((r) => r.account === viewer.account);
    return json({ ok: true, best: i >= 0 ? list[i].score : 0, rank: i >= 0 ? i + 1 : null });
  }
  return json({ error: "알 수 없는 요청이에요." }, 400);
}

function originOnly(request) {
  const { ip, device, ua } = requestOrigin(request);
  return { ip, device, ua };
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
      if ((adminOnlyRead || (request.method === "POST" && !url.searchParams.has("game"))) && !gate.admin) {
        return json({ error: "관리자만 쓸 수 있어요." }, 403);
      }
    }
  }

  if (url.searchParams.has("game")) {
    try {
      return await handleGame(request, env, url.searchParams.get("game"), viewer);
    } catch (error) {
      return json({ error: error.message }, 502);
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
      let record = await readLatest(env);
      // 끝난 게임 회차가 있으면 상금을 먼저 준다. 실패해도 읽기는 막지 않는다
      if (viewer) {
        try {
          record = await settleGames(env, record);
        } catch (error) {
          console.error("게임 상금 지급 실패:", error);
        }
      }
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
    // 게임 상금 지급 표시는 서버만 바꾼다 (화면이 지워서 상금을 또 받는 일을 막음)
    if (REQUIRE_LOGIN && viewer) {
      if (current.games === undefined) delete saved.games; else saved.games = current.games;
    }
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
