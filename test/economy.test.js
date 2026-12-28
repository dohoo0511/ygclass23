/*
 * 경제 균형 테스트
 *
 * 실행:  node test/economy.test.js
 *
 * index.html 의 실제 설정값과 주식 엔진을 그대로 불러와, 파이가 끝없이
 * 불어나는 구멍이 다시 생기지 않았는지 확인합니다. 저장소에는 접속하지 않습니다.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const script = html.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1];

/* 브라우저 흉내 (화면은 쓰지 않고 계산 함수만 꺼내 씀) */
const stub = () => ({ addEventListener(){}, style:{}, classList:{add(){},remove(){},contains:()=>false},
    textContent:'', innerHTML:'', value:'', disabled:false, appendChild(){}, remove(){}, querySelectorAll:()=>[], children:[] });
global.document = { getElementById: stub, createElement: stub, addEventListener(){}, body: stub(), querySelectorAll: () => [], visibilityState: 'visible' };
global.window = { addEventListener(){}, innerWidth: 400 };
global.location = { protocol: 'https:', hostname: 'x.pages.dev' };
global.localStorage = { getItem: () => null, setItem(){}, removeItem(){} };
global.alert = () => {}; global.confirm = () => true;
global.fetch = async () => { throw new Error('no net'); };
global.setInterval = () => 0; global.setTimeout = () => 0;

const app = {};
eval(script + `
  app.initStock = initStockMarket; app.applyTicks = applyStockTicks; app.tickTo = applyStockTicks; app.setDb = v => { db = v; };
  app.COMPANIES = COMPANIES; app.holdingOf = holdingOf; app.buyableQty = buyableQty;
  app.totalHeldQty = totalHeldQty; app.savingsPayout = savingsPayout; app.savingsRatePct = savingsRatePct;
  app.migSize = migrateStockTickSize; app.series = stockSeries; app.scale = chartScale;
  app.wipe = resetStockHistoryOnce; app.HVER = STOCK_HISTORY_VERSION; app.event = runStockEvent;
  app.COUPONS = COUPONS; app.basePrice = couponBasePrice; app.priceFor = couponPriceFor;
  app.clamp = clampStockTick; app.push = pushStockHistory; app.nextNews = minutesToNextNews;
  app.migrate = migrateData; app.GRADES = GRADES; app.PRICE_MAX = COUPON_PRICE_MAX;
  app.LOAN_PCT = LOAN_WEEKLY_INTEREST_PCT; app.SAVE_PCT = SAVINGS_WEEKLY_RATE_PCT;
  app.getDbCouponPrices = () => db.couponPrices;
  app.timeTick = applyTimeBasedUpdates; app.savingsPayoutOf = savingsPayout;
  app.OVERDUE = LOAN_OVERDUE_EXP_PENALTY;
  app.REASONS = NEWS_REASONS;
  app.rescale = rescaleStockPrices; app.refundAll = refundAllStocksOnce; app.PER_SHARE = STOCK_REFUND_PER_SHARE; app.SCALE = STOCK_PRICE_SCALE_VERSION;
  app.removeMusic = removeMusicCouponOnce; app.forgive = forgiveDebtOnce; app.reset = resetSeasonOnce; app.getDb = () => db; app.clearStuck = clearStuckAiFails; app.AI_RESET = AI_FAILS_RESET_VERSION;
  app.taxPeriodOf = taxPeriodOf; app.taxFor = taxFor; app.taxableAssets = taxableAssets; app.taxBrackets = taxBrackets;
  app.TAX = { DAYS: TAX_PERIOD_DAYS, WIDTH: TAX_BRACKET_WIDTH, STEP: TAX_STEP_PCT, MAX: TAX_MAX_PCT };
  app.matchCount = lottoMatchCount; app.ticketNums = ticketNumbers; app.ticketBonus = ticketBonus;
  app.ticketKey = ticketKey; app.HIDDEN = HIDDEN_REWARD;
  app.synthPlan = synthPlan; app.SYNTH = { MIN: SYNTH_MIN, MAX: SYNTH_MAX, FAIL: SYNTH_FAIL_LOWER, CAP: SYNTH_MAX_CHANCE }; app.boxOdds = boxOdds; app.boxValue = boxRewardValue; app.byPrice = couponsByPrice;
  app.BOX = { PRICE: RANDOM_BOX_PRICE, MIN: BOX_PRIZE_MIN_SHARE, MAX: BOX_PRIZE_MAX_SHARE,
              HID_CH: HIDDEN_REWARD_CHANCE, HID: HIDDEN_REWARD, CAP: BOX_CASH_CAP };
  app.boxPrice = randomBoxPriceFor; app.lottoPrice = lottoPriceFor;
  app.gradeIdx = gradeIndexOf; app.loanInterest = loanInterest; app.loanRate = gradeLoanRate; app.loanTerm = gradeLoanTermDays;
  app.GI = { DIAMOND: DIAMOND_INDEX, EMERALD: EMERALD_INDEX, RUBY: RUBY_INDEX };
  app.CONTRACT = { MIN_TICKS: CONTRACT_MIN_TICKS, MAX: CONTRACT_MAX,
                   COOLDOWN: CONTRACT_COOLDOWN_TICKS, END_CHANCE: CONTRACT_END_CHANCE };
  app.K = { MIN: STOCK_MIN_PRICE, LOCK: STOCK_BUY_LOCK_PRICE, PER: STOCK_MAX_HOLD_PER_COMPANY,
            TOTAL: STOCK_MAX_HOLD_TOTAL, ORDER: STOCK_MAX_ORDER, DIV: DIVIDEND_RATE_PCT,
            LOTTO_MAX: LOTTO_NUMBER_MAX, LOTTO_BONUS: LOTTO_BONUS_MAX, TERMS: SAVINGS_TERM_WEEKS, TICK: STOCK_TICK_MS,
            HIST: STOCK_HISTORY_TICKS, MAG: NEWS_MAGNITUDES, MAX: STOCK_MAX_PRICE };
`);

const results = [];
const check = (name, cond) => results.push([name, !!cond]);
const DAY = 24 * 3600 * 1000;
const C = (n, k) => { let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return Math.round(r); };

/* ── 적금: 기간이 길어져도 수익률이 폭주하지 않아야 함 ── */
const yields = app.K.TERMS.map(w => app.savingsPayout({ principal: 100, weeks: w, weeklyRatePct: app.savingsRatePct(w) }) / 100 - 1);
// 예전에는 이율 자체가 기간에 비례해 커지고 만기 계산에서 주수를 또 곱해서
// 8주 적금이 +160% 였다. 그게 물가가 오르던 원인 중 하나였다.
// 지금은 주 5% 고정(8주 +40%). 60% 를 넘으면 그 제곱 증가가 돌아온 것으로 본다
check(`8주 적금 수익률 — ${(yields[yields.length - 1] * 100).toFixed(0)}% (예전 160%)`,
    yields[yields.length - 1] < 0.60);
check('적금 이율이 기간에 비례해 커지지 않음 (제곱 증가 없음)',
    app.savingsRatePct(2) === app.savingsRatePct(8));
check('그래도 기간이 길수록 이득', yields[yields.length - 1] > yields[0]);
// 적금 이자가 대출 이자보다 높으면, 빌려서 적금에 넣는 것만으로 파이가 생긴다
check(`적금 이자(주 ${app.SAVE_PCT}%)가 대출 이자(주 ${app.LOAN_PCT}%)보다 낮음`,
    app.SAVE_PCT < app.LOAN_PCT);
{
    // 실제 금액으로도 확인: 100π 를 2주 빌려 적금에 넣으면 손해여야 한다
    const weeks = 2, principal = 100;
    const loanCost = principal * app.LOAN_PCT * weeks / 100;
    const saveGain = app.savingsPayout({ principal, weeks, weeklyRatePct: app.savingsRatePct(weeks) }) - principal;
    check(`빌려서 적금에 넣으면 손해 — 이자 ${loanCost}π vs 수익 ${saveGain}π`, saveGain < loanCost);
}

/* ── 로또 ──
   drawLotto 의 실제 분배: 누적 상금(Pot)의 40% 는 1등, 30% 는 2등.
   당첨자가 없는 몫만 다음 회차로 이월되고, 나머지 30% 는 지급도 이월도 되지 않고 사라진다.
   그래서 로또는 파이를 만드는 쪽이 아니라 없애는 쪽이어야 정상이다.
   (한때 "회수율 125%" 로 잘못 계산했는데, Pot 의 70% 가 매번 돌아온다고 본 탓이었다) */
const N = app.K.LOTTO_MAX, T = C(N, 5);
const pMain = m => (m < 0 || m > 5) ? 0 : C(5, m) * C(N - 5, 5 - m) / T;
// 보너스 번호(1~10) 가 맞으면 맞힌 개수가 1 늘어난다. 그래서 등수는 '합계' 로 매긴다
const pB = 1 / app.K.LOTTO_BONUS;
const p = t => pMain(t) * (1 - pB) + pMain(t - 1) * pB;
const p1st = p(5) + p(6);                         // 5개 이상이면 모두 1등
const TICKETS = 300;                              // 학생 30명이 주 10장씩 산다고 보고
const revenue = TICKETS * 4;
const noneOf = prob => Math.pow(1 - prob, TICKETS);
const rollFrac = 0.4 * noneOf(p1st) + 0.3 * noneOf(p(4));
const pot = revenue / (1 - rollFrac);             // 이월이 쌓이다 멈추는 지점
const paidCash = 0.4 * pot * (1 - noneOf(p1st)) + 0.3 * pot * (1 - noneOf(p(4)))
    + TICKETS * (p1st * 22 + p(4) * 13);          // 기본 상금은 Pot 과 별개로 지급
const netCash = paidCash - revenue;
const coupons = TICKETS * (p(3) + p(2));          // 3·4등으로 공짜로 풀리는 쿠폰

check(`로또가 파이를 늘리지 않음 — 주 ${netCash.toFixed(0)}π`, netCash <= 0);
check(`누적 상금이 끝없이 불어나지 않음 — ${pot.toFixed(0)}π 에서 멈춤`, pot < 10000);
// 보너스를 넣으면서 당첨이 쉬워졌다. 쿠폰이 너무 쏟아지면 상점에서 살 이유가 없어진다
check(`쿠폰 살포가 주 100장 미만 — ${coupons.toFixed(0)}장 (보너스 넣기 전 75장)`, coupons < 100);
// 보너스를 넣은 이유: 1등이 거의 안 나왔다
check(`1등이 너무 어렵지 않음 — ${(p1st * 100).toFixed(4)}% (보너스 넣기 전 0.0019%)`, p1st > pMain(5) * 5);
check(`그래도 1등은 귀함 — 주 ${(TICKETS * p1st).toFixed(2)}명`, TICKETS * p1st < 1);

/* ── 티켓 읽기: 예전 티켓(숫자 배열)도 그대로 쓸 수 있어야 함 ── */
{
    const win = [1, 2, 3, 4, 5], winBonus = 7;
    check('새 티켓: 번호 3개 + 보너스 맞음 = 4개',
        app.matchCount({ n: [1, 2, 3, 20, 21], b: 7 }, win, winBonus) === 4);
    check('새 티켓: 보너스가 틀리면 그대로',
        app.matchCount({ n: [1, 2, 3, 20, 21], b: 9 }, win, winBonus) === 3);
    check('새 티켓: 5개 + 보너스 = 6개',
        app.matchCount({ n: [1, 2, 3, 4, 5], b: 7 }, win, winBonus) === 6);
    check('예전 티켓(배열)도 계산됨 — 보너스는 없는 것으로',
        app.matchCount([1, 2, 3, 20, 21], win, winBonus) === 3);
    check('보너스 번호는 본번호와 따로 셈 (같은 숫자여도 두 번 안 셈)',
        app.matchCount({ n: [1, 2, 3, 20, 21], b: 1 }, win, winBonus) === 3);
    check('티켓 구분값이 보너스까지 봄',
        app.ticketKey({ n: [1, 2, 3, 4, 5], b: 1 }) !== app.ticketKey({ n: [1, 2, 3, 4, 5], b: 2 }));
    check('예전 티켓에서도 번호를 꺼낼 수 있음',
        app.ticketNums([3, 9]).length === 2 && app.ticketBonus([3, 9]) === null);
}

/* ── 쿠폰 가격을 관리자가 바꿀 수 있어야 함 ── */
{
    const coupon = app.COUPONS.find(c => c.name === '청소 면제권');
    const emeraldExp = app.GRADES[app.GI.EMERALD].minExp;
    const rubyExp = app.GRADES[app.GI.RUBY].minExp;
    const setDb = prices => app.setDb({
        users: { '1': { exp: 0, pi: 999 }, '2': { exp: emeraldExp, pi: 999 }, '3': { exp: rubyExp, pi: 999 } },
        couponPrices: prices, stocks: null
    });

    setDb({});
    check(`바꾼 적 없으면 처음 가격 — ${app.basePrice(coupon)}π`, app.basePrice(coupon) === coupon.price);

    setDb({ '청소 면제권': 25 });
    check('관리자가 바꾼 가격이 우선', app.basePrice(coupon) === 25);
    check('브론즈 학생은 그 가격 그대로', app.priceFor('1', coupon) === 25);
    check('에메랄드 할인은 바뀐 가격에서 빠짐 — 25 - 2 = 23', app.priceFor('2', coupon) === 23);
    check('루비 할인은 바뀐 가격에서 6π 빠짐 — 25 - 6 = 19', app.priceFor('3', coupon) === 19);

    setDb({ '청소 면제권': 0 });
    check('0π 로 두면 공짜', app.basePrice(coupon) === 0 && app.priceFor('1', coupon) === 0);
    check('할인 때문에 음수가 되지 않음', app.priceFor('2', coupon) === 0);

    setDb({ '청소 면제권': 1 });
    check('할인이 가격보다 커도 0 밑으로 안 감', app.priceFor('2', coupon) === 0 && app.priceFor('3', coupon) === 0);

    // 잘못된 값이 저장돼 있어도 처음 가격으로 버텨야 함
    [-5, 1.5, '20', null, undefined, NaN].forEach(bad => {
        setDb({ '청소 면제권': bad });
        check(`이상한 값(${String(bad)})이면 처음 가격으로 — ${app.basePrice(coupon)}π`, app.basePrice(coupon) === coupon.price);
    });

    // 바꾼 쿠폰만 영향받아야 함
    setDb({ '청소 면제권': 25 });
    const other = app.COUPONS.find(c => c.name === '간식 교환권');
    check('바꾸지 않은 쿠폰은 그대로', app.basePrice(other) === other.price);

    // 저장 자리가 없던 예전 데이터도 안전해야 함
    app.setDb({ users: { '1': { exp: 0, pi: 1 } }, lotto: {}, bank: {}, usageRequests: [], notice: '' });
    check('couponPrices 가 없는 예전 데이터도 처음 가격', app.basePrice(coupon) === coupon.price);
    app.migrate();
    check('이전 처리가 저장 자리를 만들어 둠', typeof app.getDbCouponPrices() === 'object');

    check('가격 상한이 정해져 있음', Number.isInteger(app.PRICE_MAX) && app.PRICE_MAX > 0);
}

/* ── 주식 보유 한도 ── */
const user = { pi: 100000, stocks: {} };
check('처음엔 전체 한도만큼 살 수 있음', app.buyableQty(user, 'taehoon') === app.K.TOTAL);
user.stocks.taehoon = [{ q: app.K.PER, cost: 100, at: 0, paid: 0 }];
check('한 회사를 한도까지 채우면 그 회사는 더 못 삼', app.buyableQty(user, 'taehoon') === 0);
check('전체 한도도 함께 걸림', app.buyableQty(user, 'ttaek') === Math.max(0, app.K.TOTAL - app.K.PER));
// 한도를 바꿔도 따라가도록 숫자를 박지 않는다
const splitA = Math.max(1, Math.floor(app.K.TOTAL / 3));
const splitB = Math.max(1, Math.floor((app.K.TOTAL - splitA) / 2));
user.stocks.taehoon = [{ q: splitA, cost: 30, at: 0, paid: 0 }];
user.stocks.ttaek = [{ q: splitB, cost: 40, at: 0, paid: 0 }];
check('여러 회사에 나눠 가져도 합계로 계산', app.totalHeldQty(user) === splitA + splitB);
check('남은 만큼만 더 살 수 있음', app.buyableQty(user, 'dohoo') === app.K.TOTAL - splitA - splitB);
check('1회 주문 한도가 보유 한도를 넘지 않음', app.K.ORDER <= app.K.TOTAL);

/* ── 최저가에서 사는 것을 막는 설정이 살아 있는가 ── */
check('최저가 매수 잠금값이 최저가 이상', app.K.LOCK >= app.K.MIN);

/* ── 배당: 손실 없는 수입이라 낮아야 함 ── */
check(`배당률 1% 이하 — 현재 ${app.K.DIV}%`, app.K.DIV <= 1);
const held = app.K.TOTAL, price = 16;
const weekly = Math.round(price * app.K.DIV / 100 * held) / 2;
check(`학생 1명이 한도까지 들고 있어도 배당은 주 ${weekly.toFixed(1)}π 이하`, weekly <= 1);

/* ── 급등락이 드물어야 함 ── */
const magPct = app.K.MAG.map((m, i) => m.chance - (i ? app.K.MAG[i - 1].chance : 0));
// 움직이지 않는 뉴스가 너무 많으면 주식이 멈춘 것처럼 보인다.
// 70% 였을 때 실제로 그랬다: 한 회사가 시간의 64% 를 그대로 있었고 길게는 13시간 연속이었다.
// 70% → 50% → 35% 로 두 번 낮췄다 (교실에서 계속 '멈춰 보인다' 는 말이 나와서).
// 그렇다고 0 에 가까우면 매시간 출렁여서 흐름이 안 보인다. 그 사이를 지킨다
check(`움직이지 않는 뉴스가 30~50% — ${(magPct[0] * 100).toFixed(0)}%`, magPct[0] >= 0.3 && magPct[0] <= 0.5);
// 1시간마다 24건이 나온다. 하루 10~16번은 움직여야 '멈춘 것 같다' 는 말이 안 나온다
// (예전 목표는 5~10번이었는데, 교실에서 써 보니 그 정도로는 멈춘 것처럼 보였다)
const movesPerDay = (24 * 3600 * 1000 / app.K.TICK) * (1 - magPct[0]);
check(`하루에 주가가 움직이는 횟수가 10~16번 — ${movesPerDay.toFixed(1)}번`, movesPerDay >= 10 && movesPerDay <= 16);
const bigMoves = magPct[3] + magPct[4];
check(`큰 폭 이상 뉴스가 2% 미만 — ${(bigMoves * 100).toFixed(1)}%`, bigMoves < 0.02);

/* ── 뉴스 흐름: 며칠씩 이어지고, 하루 변동은 크지 않아야 함 ── */
let runLen = 0, eff = 0, effN = 0, swingPct = 0, n2 = 0;
const endRatios = [];
for (let r = 0; r < 20; r++) {
    const t0 = Date.UTC(2026, 0, 5);
    const d = { users: {}, stocks: null };
    app.setDb(d);
    d.stocks = app.initStock(t0);
    d.stocks.seed += r * 7919;
    const series = {};
    app.COMPANIES.forEach(c => series[c.id] = []);
    for (let k = 1; k <= 60; k++) {
        app.applyTicks(t0 + k * DAY);
        app.COMPANIES.forEach(c => series[c.id].push(d.stocks.companies[c.id].price));
    }
    app.COMPANIES.forEach(c => {
        const v = series[c.id];
        endRatios.push(v[v.length - 1] / c.startPrice);
        const dif = v.slice(1).map((x, i) => x - v[i]);
        const signs = dif.map(Math.sign).filter(x => x);
        let runs = 1;
        for (let i = 1; i < signs.length; i++) if (signs[i] !== signs[i - 1]) runs++;
        runLen += signs.length / runs;
        // 추세 효율: 7일 동안 실제로 이동한 거리 / 그 사이 오르내린 총 거리
        for (let i = 0; i + 7 < v.length; i++) {
            let gross = 0;
            for (let j = i; j < i + 7; j++) gross += Math.abs(v[j + 1] - v[j]);
            if (gross > 0) { eff += Math.abs(v[i + 7] - v[i]) / gross; effN++; }
        }
        const avgPrice = v.reduce((s2, x) => s2 + x, 0) / v.length;
        swingPct += dif.reduce((s2, x) => s2 + Math.abs(x), 0) / dif.length / avgPrice * 100;
        n2++;
    });
}
endRatios.sort((a, b) => a - b);
const drift = endRatios[Math.floor(endRatios.length / 2)] - 1;   // 중앙값
check(`뉴스만으로는 주가가 한쪽으로 쏠리지 않음 (60일 중앙값 ${(drift * 100).toFixed(1)}%)`, Math.abs(drift) < 0.25);
// 여러 번 재 본 결과, 흐름(며칠 이어지는 추세)과 '그래프가 움직여 보이는 것' 은 함께 얻을 수 없다.
// 주가가 11~18π 라 1π 만 움직여도 7% 여서, 자주 움직이면 그 소음이 흐름을 덮는다.
//
// 교실에서 '계속 변동 없음' 이라는 말이 나와서, 움직이지 않는 뉴스를 70% → 50% 로 낮췄다.
// 그 대가로 흐름이 1.45일 → 1.38일, 하루 변동이 27% → 30% 로 조금 나빠졌다.
// 멈춰 보이는 것이 더 큰 문제라 이 교환을 택했고, 여기서 더 나빠지지는 않게 지킨다.
// 둘 다 얻으려면 주가 자릿수를 키워야 한다(예: 15π → 60π. 그러면 1π 가 1.7% 가 되어
// 자주 움직여도 흐름이 안 묻힌다. 학생 보유 주식·배당·한도까지 함께 손봐야 하는 별도 작업).
check(`흐름이 지금 수준을 지킴 — ${(runLen / n2).toFixed(2)}일 (교환 전 1.45일)`, runLen / n2 >= 1.30);
check(`흐름이 톱니로 무너지지 않음 — 추세 효율 ${(eff / effN).toFixed(3)} (예전 0.151)`, eff / effN >= 0.13);
check(`하루 변동이 지금 수준을 지킴 — ${(swingPct / n2).toFixed(1)}% (교환 전 27.0%)`, swingPct / n2 <= 32);

/* ── 뉴스 간격을 바꿔도 예전 데이터가 멈추지 않아야 함 ── */
const OLD_MS = 30 * 60 * 1000;
const NOW = Date.UTC(2026, 8, 17, 3, 0);
const legacyTick = Math.floor(NOW / OLD_MS);
const legacy = {
    seed: 20260915, eventCount: 500, marketMood: 0,
    lastTick: legacyTick, historyStartTick: legacyTick - 335,
    companies: {}, contracts: [], contractProjects: {}, trades: [],
    flow: { week: 0, buy: {}, sell: {} }, news: []
};
app.COMPANIES.forEach((c, i) => {
    legacy.companies[c.id] = { price: c.startPrice + i, anchor: c.startPrice, mood: 0,
        history: Array.from({ length: 336 }, (_, k) => c.startPrice + (k % 5)) };
});
const kept = app.COMPANIES.map(c => legacy.companies[c.id].price);
check('예전(30분) 데이터를 새 간격으로 옮김', app.migSize(legacy) === true);
const nowTick = Math.floor(NOW / app.K.TICK);
check('옮긴 뒤 회차가 현재를 넘지 않음 → 뉴스가 다시 나옴', legacy.lastTick <= nowTick);
check('옮겨도 주가는 그대로', app.COMPANIES.every((c, i) => legacy.companies[c.id].price === kept[i]));
const hlen = legacy.companies[app.COMPANIES[0].id].history.length;
check('그래프 시간축이 어긋나지 않음', legacy.historyStartTick + hlen - 1 === legacy.lastTick);
check('그래프가 보관 한도 안에 들어옴', hlen <= app.K.HIST);
check('두 번 옮기지 않음', app.migSize(legacy) === false);
app.setDb({ users: {}, stocks: legacy });
const beforeTick = legacy.lastTick;
check('옮긴 뒤 뉴스가 실제로 진행됨', app.applyTicks(NOW + 5 * app.K.TICK) === true && legacy.lastTick > beforeTick);

/* ── 그래프 시간축 ──
   그래프는 '배열의 칸 하나 = 뉴스 1회차' 로 보고 x축을 그린다.
   간격이 바뀔 때 값을 옮기지 않으면 30일치가 7일 자리에 밀려 들어가 그래프가 찌그러진다. */
const HOUR = 3600 * 1000, DAY_MS = 24 * HOUR;
function makeMarket(prevMs, histLen, now) {
    const lastTick = Math.floor(now / prevMs);
    const companies = {};
    app.COMPANIES.forEach((c, i) => {
        companies[c.id] = { price: c.startPrice + i, anchor: c.startPrice, mood: 0, trend: 0,
            history: Array.from({ length: histLen }, (_, k) => 10 + (k % 7)) };
    });
    const st = { seed: 20260915, eventCount: 100, marketMood: 0, lastTick,
        historyStartTick: lastTick - (histLen - 1), companies, contracts: [], contractProjects: {},
        trades: [], flow: { week: 0, buy: {}, sell: {} }, news: [] };
    if (prevMs !== 30 * 60 * 1000) st.tickMs = prevMs;   // 예전 30분 데이터에는 tickMs 가 없다
    return st;
}
const REAL_NOW = Date.now();
[['30분 데이터 336칸', 30 * 60 * 1000, 336],
 ['4시간 데이터 42칸', 4 * HOUR, 42],
 ['4시간 데이터 180칸', 4 * HOUR, 180],
 ['간격을 여러 번 바꾼 뒤', 2 * HOUR, 90]].forEach(([name, prevMs, len]) => {
    const st = makeMarket(prevMs, len, REAL_NOW);
    const priceBefore = st.companies[app.COMPANIES[0].id].price;
    app.setDb({ users: {}, stocks: st });
    check(`${name} → 옮김이 일어남`, app.migSize(st) === true);
    const h = st.companies[app.COMPANIES[0].id].history;
    // 간격이 바뀌면 예전 값이 어느 시각의 것인지 알 수 없다. 뒤섞인 값을 남기느니 새로 시작한다
    check(`${name} → 그래프 기록을 지금 가격으로 새로 시작`, h.length === 1 && h[0] === priceBefore);
    check(`${name} → 시간축이 현재 회차와 맞음`, st.historyStartTick === st.lastTick);
    check(`${name} → 주가는 그대로`, st.companies[app.COMPANIES[0].id].price === priceBefore);
});

/* ── 화면에서 본 것과 같은, 값이 뒤섞인 기록을 털어내는지 ──
   세로축이 5~27 로 잡혔다는 건 기록에 5 와 21 이 함께 들어 있다는 뜻이었다.
   지금 주가(15)와 맞지 않는 옛 값이 왼쪽에 남아 나머지를 눌러 평평하게 만들었다. */
{
    const broken = makeMarket(app.K.TICK, 24, REAL_NOW);
    broken.tickMs = app.K.TICK;                       // 간격은 이미 맞은 상태 = 간격 옮김으로는 안 지워짐
    const cid = app.COMPANIES[0].id;
    const NOW_P = app.K.MIN + 15;
    broken.companies[cid].price = NOW_P;
    // 지금 주가와 동떨어진 옛 값이 섞여 있는 모양 (화면에서 본 것과 같은 형태)
    broken.companies[cid].history = [app.K.MIN, NOW_P + 21, ...Array(22).fill(NOW_P)];
    const before = app.scale(broken.companies[cid].history);
    check(`고장난 기록이면 세로축이 크게 벌어짐 — ${before.lo}~${before.hi}π (화면과 같음)`,
        before.hi - before.lo >= 20);

    app.setDb({ users: {}, stocks: broken });
    check('간격 옮김만으로는 안 지워짐', app.migSize(broken) === false);
    check('기록 비우기가 한 번 일어남', app.wipe(broken) === true);
    check('기록이 지금 가격 하나로 새로 시작', broken.companies[cid].history.length === 1
        && broken.companies[cid].history[0] === NOW_P);
    check('시간축이 현재 회차와 맞음', broken.historyStartTick === broken.lastTick);
    check('주가는 그대로', broken.companies[cid].price === NOW_P);
    check('두 번은 비우지 않음', app.wipe(broken) === false);

    // 비운 뒤 하루 돌리면 정상적인 24시간 그래프가 나오는지
    for (let h2 = 1; h2 <= 26; h2++) app.applyTicks(REAL_NOW + h2 * HOUR);
    const last24 = broken.companies[cid].history.slice(-24);
    const after = app.scale(last24);
    const used = (Math.max(...last24) - Math.min(...last24)) / (after.hi - after.lo) * 100;
    // 고장난 기록(위에서 만든 것)보다 확실히 좁아야 한다
    check(`비운 뒤 하루 만에 세로축이 좁아짐 — ${after.lo}~${after.hi}π (고장났을 때 ${before.hi - before.lo}π)`,
        after.hi - after.lo < before.hi - before.lo);
    check(`비운 뒤 선이 화면 높이를 씀 — ${used.toFixed(0)}%`, used >= 30);
}

/* ── 관리자가 직접 낸 뉴스는 반드시 주가를 움직여야 함 ──
   평소 뉴스는 절반쯤이 주가를 안 움직인다. 관리자가 일부러 누른 것까지
   그러면 '눌렀는데 아무 일도 안 일어난다' 가 된다 (실제로 그런 신고를 받았다) */
{
    const t0 = Date.UTC(2026, 0, 5);
    const cid = app.COMPANIES[0].id;
    let normalMoved = 0, forcedMoved = 0;
    const N = 200;
    for (let r = 0; r < N; r++) {
        for (const forced of [false, true]) {
            const d = { users: {}, stocks: null };
            app.setDb(d);
            d.stocks = app.initStock(t0);
            d.stocks.seed += r * 7919;
            const before = d.stocks.companies[cid].price;
            app.event(t0, cid, true, forced);
            if (d.stocks.companies[cid].price !== before) { forced ? forcedMoved++ : normalMoved++; }
        }
    }
    // 중요한 건 '평소보다 확실히 잘 움직인다' 는 대비다 (평소는 절반쯤, 강제는 언제나)
    check(`평소 뉴스는 절반쯤만 주가를 움직임 — ${(normalMoved / N * 100).toFixed(0)}%`, normalMoved / N < 0.7);
    check(`관리자가 낸 뉴스는 반드시 움직임 — ${(forcedMoved / N * 100).toFixed(0)}%`, forcedMoved === N);
}

/* ── 관리자 '뉴스 추가' 가 그래프에도 점을 찍는지 ──
   점은 '회차 하나에 하나' 라서, 점을 찍으려면 회차도 함께 앞당겨야 한다.
   그래야 historyStartTick + 길이 - 1 === lastTick 관계가 깨지지 않는다 */
{
    const now = Date.now();
    const d = { users: {}, stocks: null };
    app.setDb(d);
    d.stocks = app.initStock(now);
    const cid = app.COMPANIES[0].id;
    const axisOk = () => d.stocks.historyStartTick + d.stocks.companies[cid].history.length - 1 === d.stocks.lastTick;

    check('시작할 때 시간축이 맞음', axisOk());
    const before = { len: d.stocks.companies[cid].history.length, tick: d.stocks.lastTick, price: d.stocks.companies[cid].price };

    // adminForceNews 가 하는 일과 같은 순서
    const pressForceNews = () => {
        app.COMPANIES.forEach(c => app.event(Date.now(), c.id, true, true));
        d.stocks.lastTick += 1;
        app.push();
    };

    pressForceNews();
    check('한 번 누르면 점이 정확히 하나 늘어남', d.stocks.companies[cid].history.length === before.len + 1);
    check('회차도 한 칸 앞당겨짐', d.stocks.lastTick === before.tick + 1);
    check('시간축이 그대로 맞음', axisOk());
    check('주가가 실제로 움직임', d.stocks.companies[cid].price !== before.price);
    check('마지막 점이 지금 주가와 같음',
        d.stocks.companies[cid].history[d.stocks.companies[cid].history.length - 1] === d.stocks.companies[cid].price);

    for (let i = 0; i < 5; i++) pressForceNews();
    check(`여섯 번 누르면 점 ${before.len + 6}개 — ${d.stocks.companies[cid].history.length}개`,
        d.stocks.companies[cid].history.length === before.len + 6);
    check('여러 번 눌러도 시간축이 맞음', axisOk());

    // 여러 번 눌러 회차가 앞서도, 자가회복이 되돌리지 않아야 함
    check('몇 번 눌러 앞선 정도는 자가회복이 건드리지 않음', app.clamp(d.stocks) === false);

    // 앞당긴 만큼 시간이 지나면 정시 뉴스가 다시 이어짐
    const aheadTick = d.stocks.lastTick;
    check('앞당긴 시간 안에는 정시 뉴스가 쉼', app.applyTicks(now) === false);
    check('그 시간이 지나면 다시 나옴', app.applyTicks(now + (aheadTick - Math.floor(now / app.K.TICK) + 2) * HOUR) === true);
    check('이어서 진행돼도 시간축이 맞음', axisOk());

    // 모든 회사가 함께 늘어야 함 (한 회사만 늘면 그래프가 어긋난다)
    const lengths = app.COMPANIES.map(c => d.stocks.companies[c.id].history.length);
    check('네 회사의 점 개수가 모두 같음', lengths.every(l => l === lengths[0]));
}

/* ── 앞당긴 점이 그래프 밖으로 삐져나가지 않아야 함 ──
   '뉴스 추가' 로 회차를 앞당기면 기록의 시각이 실제 시각보다 미래가 된다.
   가로축 오른쪽 끝을 실제 시각으로 잡으면 그 점들이 그림 영역 밖에 그려진다 (실제로 그랬다) */
{
    const now = Date.now();
    const d = { users: {}, stocks: null };
    app.setDb(d);
    d.stocks = app.initStock(now);
    const cid = app.COMPANIES[0].id;

    const seriesFits = () => {
        const pts = app.series(cid, 24);
        const right = pts[pts.length - 1].t;
        return pts.every(pt => pt.t <= right);
    };
    check('평소에는 모든 점이 가로축 안에 들어옴', seriesFits());

    // 뉴스 추가를 여섯 번 눌러 시장 시간을 6시간 앞당긴다
    for (let i = 0; i < 6; i++) {
        app.COMPANIES.forEach(c => app.event(Date.now(), c.id, true, true));
        d.stocks.lastTick += 1;
        app.push();
    }
    check('앞당긴 뒤에도 모든 점이 가로축 안에 들어옴', seriesFits());

    const pts = app.series(cid, 24);
    check(`앞당긴 점들이 그래프에 보임 — 점 ${pts.length}개`, pts.length >= 7);
    check('마지막 점이 지금 주가', pts[pts.length - 1].p === d.stocks.companies[cid].price);
    check('가로축 오른쪽 끝이 앞당긴 마지막 회차와 맞음',
        pts[pts.length - 1].t === d.stocks.lastTick * app.K.TICK);

    // 남은 시간이 실제로 기다려야 하는 시간이어야 함
    const mins = app.nextNews();
    check(`시장이 앞서 있으면 남은 시간도 그만큼 길어짐 — ${mins}분`, mins > 5 * 60);

    // 앞서 있지 않을 때는 한 시간 안으로 나와야 함
    const fresh = { users: {}, stocks: null };
    app.setDb(fresh);
    fresh.stocks = app.initStock(now);
    check(`평소 남은 시간은 한 시간 이내 — ${app.nextNews()}분`, app.nextNews() <= 60);
}

/* ── 회차 번호가 미래로 가 있으면 스스로 낫는지 ──
   회차가 미래면 applyStockTicks 가 곧바로 빠져나가 정시 뉴스가 영영 안 나온다.
   관리자 '뉴스 추가' 는 회차와 무관해서 주가만 움직이므로,
   '주가는 바뀌는데 그래프 점은 하나뿐' 인 상태가 된다 (실제로 그렇게 됐다) */
{
    const now = Date.now();
    const d = { users: {}, stocks: null };
    app.setDb(d);
    d.stocks = app.initStock(now);
    const cid = app.COMPANIES[0].id;

    // 간격을 환산하다 어긋난 상태를 흉내 낸다 (회차가 4배로 튀어 있음)
    d.stocks.lastTick = Math.floor(now / app.K.TICK) * 4;
    d.stocks.companies[cid].history = [15];
    d.stocks.historyStartTick = d.stocks.lastTick;

    check('회차가 미래면 정시 뉴스가 안 나옴 (증상 재현)', app.applyTicks(now) === false);
    check('회차를 지금으로 끌어내림', app.clamp(d.stocks) === true);
    check('바로잡은 회차가 현재와 맞음', d.stocks.lastTick === Math.floor(now / app.K.TICK));
    check('시간축도 함께 맞춤',
        d.stocks.historyStartTick + d.stocks.companies[cid].history.length - 1 === d.stocks.lastTick);
    check('바로잡은 뒤에는 더 건드리지 않음', app.clamp(d.stocks) === false);

    // 고친 뒤 실제로 점이 쌓이는지
    app.applyTicks(now + 5 * HOUR);
    check(`고친 뒤 5시간이면 점 6개 — ${d.stocks.companies[cid].history.length}개`,
        d.stocks.companies[cid].history.length === 6);

    // 정상 상태는 건드리지 않아야 함 (3시간 전에 시작해 지금까지 정상 진행)
    const ok = { users: {}, stocks: null };
    app.setDb(ok);
    ok.stocks = app.initStock(now - 3 * HOUR);
    check('정상 상태는 그대로 둠', app.clamp(ok.stocks) === false);
    app.applyTicks(now);
    const normalTick = ok.stocks.lastTick;
    check('정상적으로 회차가 진행된 뒤에도 그대로 둠',
        app.clamp(ok.stocks) === false && ok.stocks.lastTick === normalTick);

    // 기기 시계가 조금 빠른 경우는 정상으로 봐야 한다 (끌어내리면 같은 회차 기록이 두 번 쌓임)
    ok.stocks.lastTick = Math.floor(now / app.K.TICK) + 1;
    check('시계가 한 시간 빠른 정도는 그대로 둠', app.clamp(ok.stocks) === false);
    ok.stocks.lastTick = Math.floor(now / app.K.TICK) + 50;
    check('크게 어긋나면 고침', app.clamp(ok.stocks) === true);
}

/* ── 기록을 비운 뒤 실제로 다시 쌓이는지 ──
   비운 직후에는 점이 하나뿐이라 직선으로 보이는 게 정상이다.
   중요한 건 시간이 지나면 점이 늘고, 하루 안에 움직임이 나타나는 것 */
{
    const t0 = Date.UTC(2026, 0, 5);
    const d = { users: {}, stocks: null };
    app.setDb(d);
    d.stocks = app.initStock(t0);
    const cid = app.COMPANIES[0].id;
    d.stocks.companies[cid].history = [d.stocks.companies[cid].price];
    d.stocks.historyStartTick = d.stocks.lastTick;

    app.applyTicks(t0 + 1 * HOUR);
    check('1시간 뒤 점이 2개', d.stocks.companies[cid].history.length === 2);
    app.applyTicks(t0 + 6 * HOUR);
    check('6시간 뒤 점이 7개', d.stocks.companies[cid].history.length === 7);
    app.applyTicks(t0 + 24 * HOUR);
    const h24 = d.stocks.companies[cid].history;
    check(`하루 뒤 점이 25개 — ${h24.length}개`, h24.length === 25);
    check(`하루 뒤에는 주가가 움직여 있음 — 서로 다른 값 ${new Set(h24).size}개`, new Set(h24).size >= 3);
    check('시간축이 계속 맞음', d.stocks.historyStartTick + h24.length - 1 === d.stocks.lastTick);
}

// 간격이 그대로면 기록을 건드리지 않아야 함
const keepSt = makeMarket(app.K.TICK, 100, REAL_NOW);
app.setDb({ users: {}, stocks: keepSt });
check('간격이 그대로면 기록을 건드리지 않음',
    app.migSize(keepSt) === false && keepSt.companies[app.COMPANIES[0].id].history.length === 100);

// 새로 시작한 뒤 하루 돌리면 24시간 그래프가 다시 채워지는지
const chartSt = makeMarket(30 * 60 * 1000, 336, REAL_NOW);
app.setDb({ users: {}, stocks: chartSt });
app.migSize(chartSt);
for (let h2 = 1; h2 <= 26; h2++) app.applyTicks(REAL_NOW + h2 * HOUR);
const pts = app.series(app.COMPANIES[0].id, 24);
check(`새로 시작한 뒤 하루 만에 점 20개 이상 — ${pts.length}개`, pts.length >= 20);
check('그래프 마지막 점이 지금 가격', pts[pts.length - 1].live === true);
check('시간축이 계속 맞음',
    chartSt.historyStartTick + chartSt.companies[app.COMPANIES[0].id].history.length - 1 === chartSt.lastTick);

/* ── 세로축 ──
   주가가 11~18π 라 1π 만 움직여도 큰 변화인데, 세로축 높이를 무조건 10π 이상 잡으면
   (여백까지 붙어 15~20π) 그 움직임이 화면 높이의 5% 밖에 안 돼서 일자로 보인다.
   선이 화면 높이를 충분히 쓰는지 검사한다. */
function heightUsed(prices) {
    const { lo, hi } = app.scale(prices);
    return (Math.max(...prices) - Math.min(...prices)) / (hi - lo) * 100;
}
// 흔한 주가 근처에서 본다. 주가 자릿수를 바꿔도 따라가도록 최저가에서 끌어다 쓴다
const P = app.K.MIN + 15;
check(`1π 움직임이 화면 높이의 15% 이상 — ${heightUsed([P - 1, P, P - 1, P]).toFixed(0)}%`, heightUsed([P - 1, P, P - 1, P]) >= 15);
check(`2π 움직임이 화면 높이의 30% 이상 — ${heightUsed([P - 2, P - 1, P, P - 1]).toFixed(0)}%`, heightUsed([P - 2, P - 1, P, P - 1]) >= 30);
check(`4π 움직임이 화면 높이의 40% 이상 — ${heightUsed([P - 4, P - 2, P, P - 3]).toFixed(0)}%`, heightUsed([P - 4, P - 2, P, P - 3]) >= 40);
check(`큰 움직임도 넘치지 않음 — ${heightUsed([P - 5, P + 3, P - 3, P + 7]).toFixed(0)}%`, heightUsed([P - 5, P + 3, P - 3, P + 7]) <= 85);

/* ── 실제 엔진이 만든 값으로 그래프를 그려 본다 (설명이 아니라 결과로 확인) ── */
{
    const HOUR_MS2 = 3600 * 1000;
    let usedSum = 0, distinctSum = 0, cnt = 0, flatCharts = 0;
    for (let r = 0; r < 8; r++) {
        const t0 = Date.UTC(2026, 0, 5);
        const d = { users: {}, stocks: null };
        app.setDb(d);
        d.stocks = app.initStock(t0);
        d.stocks.seed += r * 7919;
        for (let h = 1; h <= 7 * 24; h++) app.applyTicks(t0 + h * HOUR_MS2);
        app.COMPANIES.forEach(c => {
            const last24 = d.stocks.companies[c.id].history.slice(-24);
            const { lo, hi } = app.scale(last24);
            const used = (Math.max(...last24) - Math.min(...last24)) / (hi - lo) * 100;
            const distinct = new Set(last24).size;
            usedSum += used; distinctSum += distinct; cnt++;
            if (used < 20) flatCharts++;
        });
    }
    check(`24시간 그래프가 화면 높이를 충분히 씀 — 평균 ${(usedSum / cnt).toFixed(0)}%`, usedSum / cnt >= 40);
    check(`24시간 안에 서로 다른 값이 여러 개 — 평균 ${(distinctSum / cnt).toFixed(1)}개`, distinctSum / cnt >= 5);
    check(`일자로 보이는 그래프가 거의 없음 — ${flatCharts}/${cnt}개`, flatCharts <= cnt * 0.1);

    // 주가가 하루 종일 한 번도 안 움직이면 무슨 수를 써도 일자로 보인다.
    // 하루를 여러 번 잘라서, 값이 두 종류 이하인 날이 거의 없는지 본다
    let flatDays = 0, dayCount = 0, bigJumps = 0, moves = 0;
    for (let r = 0; r < 10; r++) {
        const t0 = Date.UTC(2026, 0, 5);
        const d = { users: {}, stocks: null };
        app.setDb(d);
        d.stocks = app.initStock(t0);
        d.stocks.seed += r * 7919;
        for (let h = 1; h <= 10 * 24; h++) app.applyTicks(t0 + h * HOUR_MS2);
        app.COMPANIES.forEach(c => {
            const hist = d.stocks.companies[c.id].history;
            for (let w = 0; w < 5; w++) {
                const day = hist.slice(-(24 * (w + 1)), hist.length - 24 * w);
                if (day.length < 24) continue;
                dayCount++;
                if (new Set(day).size <= 2) flatDays++;
                for (let i = 1; i < day.length; i++) {
                    const diff = Math.abs(day[i] - day[i - 1]);
                    if (diff) moves++;
                    if (diff >= 3) bigJumps++;
                }
            }
        });
    }
    check(`주가가 하루 내내 멈춰 있는 날이 거의 없음 — ${(flatDays / dayCount * 100).toFixed(0)}%`,
        flatDays / dayCount <= 0.02);
    check(`갑자기 크게 튀는 움직임은 드묾 — ${(bigJumps / moves * 100).toFixed(1)}% (예전 22.5%)`,
        bigJumps / moves < 0.06);
}

const M = app.K.MIN, X = app.K.MAX, Q = M + 15;
[[Q, Q, Q], [Q - 1, Q], [M, M, M], [M, M + 1, M + 2], [X - 2, X], [Q - 4, Q - 2, Q, Q - 3]].forEach(ps => {
    const { lo, hi } = app.scale(ps);
    check(`세로축이 늘 올바름 [${ps.join(',')}] → ${lo}~${hi}π`,
        hi > lo && lo <= Math.min(...ps) && hi >= Math.max(...ps)
        && lo >= app.K.MIN && hi <= X && (hi - lo) % 2 === 0);
});

/* ── AI 기사 함수가 고장 났다 살아났을 때 ──
   그동안 모든 기사가 '두 번 실패' 로 기록되어 영원히 제외됐다. 한 번 되살려 줘야 한다 */
{
    const st = {
        news: [
            { id: 'n1', ai: false, aiFails: 2, aiTriedAt: 123 },
            { id: 'n2', ai: false, aiFails: 5 },
            { id: 'n3', ai: true, title: '이미 AI 가 쓴 기사' },
            { id: 'n4', ai: false }
        ]
    };
    check('한 번은 실패 기록을 지움', app.clearStuck(st) === true);
    check('막혀 있던 기사가 다시 시도 대상이 됨',
        st.news[0].aiFails === undefined && st.news[0].aiTriedAt === undefined && st.news[1].aiFails === undefined);
    check('이미 AI 가 쓴 기사는 건드리지 않음', st.news[2].ai === true && st.news[2].title === '이미 AI 가 쓴 기사');
    check('두 번은 지우지 않음 (매번 되살리면 실패한 기사를 끝없이 다시 요청함)', app.clearStuck(st) === false);
    check('되살린 표시를 남김', st.aiFailsReset === app.AI_RESET);
    check('뉴스 목록이 없어도 멈추지 않음', app.clearStuck({}) === true);
}

/* ── 주가 자릿수를 3배로 키울 때, 지금 돌아가는 자료도 함께 옮겨야 함 ──
   주가만 3배가 되고 학생이 산 값은 그대로면, 모두가 앉은자리에서 3배를 번 것이 된다 */
{
    const cid = app.COMPANIES[0].id;
    const make = () => ({
        users: { '1': { role: 'student', pi: 100, stocks: { [cid]: [{ q: 2, cost: 30, at: 0, paid: 0 }] } } },
        stocks: {
            companies: Object.fromEntries(app.COMPANIES.map(c => [c.id, { price: 15, anchor: 14, history: [12, 15, 18] }])),
            lastTick: 0, historyStartTick: 0, news: []
        }
    });

    const d = make();
    check('예전 자료는 한 번 옮겨짐', app.rescale(d) === true);
    check('주가가 3배 — 15 → 45', d.stocks.companies[cid].price === 45);
    check('기준가도 3배 — 14 → 42', d.stocks.companies[cid].anchor === 42);
    check('그래프 기록도 3배 — [12,15,18] → [36,45,54]',
        d.stocks.companies[cid].history.join(',') === '36,45,54');
    // 산 값을 옮기는 것은 손익 표시를 맞추기 위한 것이다.
    // 실제 재산을 그대로 두는 것은 아래 '주식 수 줄이기' 가 한다
    check('학생이 산 값도 3배 — 30 → 90 (손익 표시가 어긋나지 않게)',
        d.users['1'].stocks[cid][0].cost === 90);
    check('가진 주식 수는 그대로', d.users['1'].stocks[cid][0].q === 2);
    check('파이는 건드리지 않음', d.users['1'].pi === 100);
    check('두 번은 옮기지 않음', app.rescale(d) === false && d.stocks.companies[cid].price === 45);

    // 새로 만든 시장은 이미 지금 자릿수다 (표시가 없으면 곧바로 또 3배가 된다)
    const fresh = { users: {}, stocks: app.initStock(Date.now()) };
    const startPrice = fresh.stocks.companies[cid].price;
    app.rescale(fresh);
    check(`새로 만든 시장은 다시 안 올림 — ${startPrice}π 그대로`,
        fresh.stocks.companies[cid].price === startPrice);
    check('새 시장에도 자릿수 표시가 있음', fresh.stocks.priceScale === app.SCALE);

    // 옮긴 값이 최저·최고 밖으로 나가지 않아야 함
    const edge = make();
    edge.stocks.companies[cid].price = 1;
    edge.stocks.companies[cid].history = [1, 300];
    app.rescale(edge);
    check(`아주 낮던 값도 최저가 위로 — ${edge.stocks.companies[cid].price}π`,
        edge.stocks.companies[cid].price >= app.K.MIN);
    check('아주 높던 값도 최고가 아래로',
        Math.max(...edge.stocks.companies[cid].history) <= app.K.MAX);
}

/* ── 자릿수를 바꾸면서 갖고 있던 주식은 모두 1주당 15π 로 환불 ──
   자릿수가 바뀌면 예전 주식을 그대로 두면 값어치가 3배가 되고, 수를 줄이면
   계산이 지저분해진다. 한 번 정산하고 새 주가에서 다시 시작하기로 했다. */
{
    const cid = app.COMPANIES[0].id;
    const cid2 = app.COMPANIES[1].id;
    const make = (lots, pi) => ({
        users: { '1': { name: '1번', role: 'student', pi, exp: 0, inventory: [], lottoTickets: [], notices: [], stocks: lots } },
        lotto: {}, usageRequests: [], notice: '', bank: { loans: [], savings: [], logs: [] },
        stocks: {
            companies: Object.fromEntries(app.COMPANIES.map(c => [c.id, { price: 20, anchor: 20, history: [20] }])),
            lastTick: 0, historyStartTick: 0, news: []
        }
    });

    {
        const d = make({ [cid]: [{ q: 10, cost: 200, at: 1000, paid: 0 }] }, 50);
        app.setDb(d);
        check('환불이 한 번 일어남', app.refundAll(d) === true);
        check(`10주 × ${app.PER_SHARE}π = ${10 * app.PER_SHARE}π 를 받음 — 50 → ${d.users['1'].pi}π`,
            d.users['1'].pi === 50 + 10 * app.PER_SHARE);
        check('주식은 모두 없어짐', Object.keys(d.users['1'].stocks).length === 0);
        check('얼마를 왜 받았는지 알려줌',
            (d.users['1'].notices || []).some(n => n.k === 'grant' && /주식 10주 환불/.test(n.x || '')));
        check('두 번은 환불하지 않음', app.refundAll(d) === false && d.users['1'].pi === 50 + 10 * app.PER_SHARE);
    }
    {
        // 여러 회사에 나눠 갖고 있어도 전부 합쳐서 환불
        const d = make({ [cid]: [{ q: 2, cost: 40, at: 1000, paid: 0 }, { q: 1, cost: 20, at: 1000, paid: 0 }],
                         [cid2]: [{ q: 4, cost: 80, at: 1000, paid: 0 }] }, 0);
        app.setDb(d); app.refundAll(d);
        check(`여러 회사·여러 번에 나눠 산 것도 모두 셈 — 7주 × ${app.PER_SHARE}π`,
            d.users['1'].pi === 7 * app.PER_SHARE && Object.keys(d.users['1'].stocks).length === 0);
    }
    {
        // 이미 '주식 수 줄이기' 를 거친 자료는 1주가 예전 3주다
        const d = make({ [cid]: [{ q: 3, cost: 180, at: 1000, paid: 0 }] }, 20);
        d.stocks.shareSplit = 1;
        app.setDb(d); app.refundAll(d);
        check(`수를 이미 줄인 자료는 1주를 예전 3주로 쳐서 돌려줌 — ${d.users['1'].pi}π`,
            d.users['1'].pi === 20 + 3 * app.PER_SHARE * 3);
    }
    {
        const d = make({}, 80);
        app.setDb(d); app.refundAll(d);
        check('주식이 없는 학생은 그대로', d.users['1'].pi === 80);
    }
}

/* ── 세금: 2주마다, 자산이 많을수록 높은 세율 ── */
{
    const B = app.taxBrackets();
    check(`세율이 ${app.TAX.STEP}% 씩 오름 — ${B.map(x => x.rate + '%').join(' → ')}`,
        B.every((b, i) => i === 0 ? b.rate === 0 : b.rate === Math.min(app.TAX.MAX, B[i - 1].rate + app.TAX.STEP)));
    check(`구간 폭이 ${app.TAX.WIDTH}π — ${B[1].lo}~${B[1].hi}π`, B[1].hi - B[1].lo === app.TAX.WIDTH);
    check(`최고 세율 ${app.TAX.MAX}%`, B[B.length - 1].rate === app.TAX.MAX && B[B.length - 1].hi === Infinity);

    check(`${app.TAX.WIDTH}π 이하는 세금 없음 — ${app.taxFor(app.TAX.WIDTH)}π`, app.taxFor(app.TAX.WIDTH) === 0);
    // 누진이므로 조금 더 벌었다고 세금이 갑자기 뛰면 안 된다 (절벽이 없어야 함)
    let cliff = 0, prevTax = 0, prevNet = 0;
    for (let a = 0; a <= 1200; a++) {
        const t = app.taxFor(a);
        if (t - prevTax > 1) cliff++;          // 1π 더 벌었는데 세금이 1π 넘게 뛰는 곳
        if (a - t < prevNet) cliff++;          // 더 벌었는데 세금 내고 나면 오히려 줄어드는 곳
        prevTax = t; prevNet = a - t;
    }
    check('1π 더 벌었다고 세금이 뛰거나 손해 보는 구간이 없음 (절벽 없음)', cliff === 0);

    const eff = a => app.taxFor(a) / a * 100;
    check(`자산이 많을수록 실효세율이 높음 — 200π ${eff(200).toFixed(1)}% < 400π ${eff(400).toFixed(1)}% < 800π ${eff(800).toFixed(1)}%`,
        eff(200) < eff(400) && eff(400) < eff(800));
    check(`아무리 많아도 최고 세율을 넘지 않음 — 10000π 에서 ${eff(10000).toFixed(1)}%`, eff(10000) <= app.TAX.MAX);

    /* 자산 계산: 주식·적금도 세고, 빌린 돈은 빼야 한다 */
    const cid = app.COMPANIES[0].id;
    const baseDb = (extra) => {
        const d = {
            users: { '1': { name: '1번', role: 'student', pi: 100, exp: 0, inventory: [], lottoTickets: [], stocks: {} } },
            lotto: {}, usageRequests: [], notice: '',
            bank: { loans: [], savings: [], logs: [] }, stocks: app.initStock(Date.now())
        };
        d.stocks.companies[cid].price = 20;
        if (extra) extra(d);
        app.setDb(d);
        return d;
    };
    baseDb();
    check('자산: 파이만 있으면 그대로 — 100π', app.taxableAssets('1') === 100);
    baseDb(d => { d.users['1'].stocks[cid] = [{ q: 5, cost: 50, at: 0, paid: 0 }]; });
    check('자산: 주식 평가액도 셈 — 100 + 5주×20π = 200π', app.taxableAssets('1') === 200);
    baseDb(d => { d.bank.savings.push({ id: 's', studentId: '1', principal: 80, status: 'active' }); });
    check('자산: 적금 원금도 셈 — 180π', app.taxableAssets('1') === 180);
    baseDb(d => { d.bank.savings.push({ id: 's', studentId: '1', principal: 80, status: 'canceled' }); });
    check('자산: 끝난 적금은 안 셈 — 100π', app.taxableAssets('1') === 100);
    // 세금 직전에 대출받아 자산을 줄이는 수가 통하면 안 된다
    baseDb(d => {
        d.users['1'].pi = 180;   // 80π 빌려서 파이가 늘어난 상태
        d.bank.loans.push({ id: 'l', studentId: '1', principal: 80, paid: 0, status: 'active',
                            startAt: Date.now(), dueAt: Date.now() + 14 * DAY, penaltiesApplied: 0 });
    });
    check('자산: 빌린 돈은 빼서 셈 — 대출받아도 자산 그대로 100π', app.taxableAssets('1') === 100);
}

/* ── 세금 걷기: 2주마다 한 번, 못 내면 밀린 세금으로 남아야 함 ── */
{
    const cid = app.COMPANIES[0].id;
    const makeDb = (pi, lots) => {
        const d = {
            users: { '1': { name: '1번', role: 'student', pi, exp: 0, inventory: [], lottoTickets: [], stocks: {} } },
            lotto: {}, usageRequests: [], notice: '',
            // 시세가 움직이면 자산이 달라져 검사가 흔들린다. 회차를 지금으로 맞춰 시장을 멈춰 둔다
            bank: { loans: [], savings: [], logs: [] }, stocks: app.initStock(Date.now())
        };
        d.stocks.companies[cid].price = 20;
        if (lots) d.users['1'].stocks[cid] = lots;
        app.setDb(d);
        return d;
    };

    // 처음 켠 날에는 곧바로 걷지 않는다
    const d1 = makeDb(500);
    app.timeTick();
    check('처음 켠 날에는 세금을 걷지 않음 — 500π 그대로', d1.users['1'].pi === 500);
    check('다음 세금 시점을 기억해 둠', d1.tax && typeof d1.tax.lastPeriod === 'number');

    // 2주가 지나면 걷는다
    const owed = app.taxFor(500);
    d1.tax.lastPeriod -= 1;
    app.timeTick();
    check(`2주 지나면 세금을 걷음 — ${owed}π 빠짐 (500 → ${d1.users['1'].pi}π)`, d1.users['1'].pi === 500 - owed);
    const after = d1.users['1'].pi;
    app.timeTick(); app.timeTick();
    check('같은 기간에 두 번 걷지 않음', d1.users['1'].pi === after);

    // 파이가 모자라면 밀린 세금으로 남고, 생기는 대로 빠져나간다
    const d2 = makeDb(3, [{ q: 10, cost: 100, at: Date.now(), paid: 0 }]);   // 자산 203π, 현금 3π
    const owed2 = app.taxFor(app.taxableAssets('1'));
    d2.tax = { lastPeriod: app.taxPeriodOf(Date.now()) - 1 };
    app.timeTick();
    check(`현금이 모자라면 있는 만큼만 걷음 — 세금 ${owed2}π 중 3π`, d2.users['1'].pi === 0);
    check(`나머지는 밀린 세금으로 남음 — ${d2.users['1'].taxDue}π`, d2.users['1'].taxDue === owed2 - 3);
    // 주식·적금에 숨겨 두고 세금을 피할 수 없어야 한다
    check('주식에 넣어 둬도 세금이 매겨짐', owed2 > 0);

    d2.users['1'].pi = 100;
    app.timeTick();
    check('파이가 생기면 밀린 세금이 빠져나감', d2.users['1'].pi === 100 - (owed2 - 3) && !d2.users['1'].taxDue);

    // 면세 구간 안에 있는 학생은 세금이 없다 (구간 폭을 바꿔도 따라가도록 상수로 맞춤)
    const free = app.TAX.WIDTH;
    const d3 = makeDb(free);
    d3.tax = { lastPeriod: app.taxPeriodOf(Date.now()) - 1 };
    app.timeTick();
    check(`자산이 적은 학생은 세금 없음 — ${free}π 그대로`, d3.users['1'].pi === free && !d3.users['1'].taxDue);
    // 그 바로 위는 조금이라도 내야 한다
    const d4 = makeDb(free * 2);
    d4.tax = { lastPeriod: app.taxPeriodOf(Date.now()) - 1 };
    app.timeTick();
    check(`면세 구간을 넘으면 조금이라도 냄 — ${free * 2}π → ${d4.users['1'].pi}π`, d4.users['1'].pi < free * 2);
}

/* ── 기사와 주가가 같은 말을 해야 함 ──
   예전에는 호재·악재를 먼저 정하고 변동 폭을 따로 굴려서, 누가 봐도 좋은 소식인데
   주가는 그대로인 기사가 나왔다 ('대형 계약 수주!' · 변동 없음).
   이제 호재면 반드시 오르고, 악재면 반드시 내리고, 안 움직이는 회차는 '잠잠' 기사가 된다. */
(function newsMatchesPrice() {
    const HOUR = 3600 * 1000, DAYS = 30;
    const start = Date.now() - DAYS * 24 * HOUR;
    const market = app.initStock(start);
    app.setDb({ users: {}, stocks: market, lotto: {}, bank: { loans: [], savings: [], logs: [] }, usageRequests: [] });

    let good = 0, bad = 0, flat = 0;
    let goodNotUp = 0, badNotDown = 0, flatMoved = 0, quietMismatch = 0, pairOneSided = 0;

    for (let h = 1; h <= DAYS * 24; h++) {
        const t = start + h * HOUR;
        market.lastTick = Math.floor(t / HOUR);
        app.COMPANIES.forEach(c => {
            const before = {};
            app.COMPANIES.forEach(x => { before[x.id] = market.companies[x.id].price; });
            const item = app.event(t, c.id, true);
            const d = (item.deltas || {})[item.companyId] || 0;
            const atFloor = before[item.companyId] <= app.K.MIN;
            const atCeil = before[item.companyId] >= 200;

            if (item.sentiment === 'good') {
                good++;
                if (d <= 0 && !atCeil) goodNotUp++;
            } else if (item.sentiment === 'bad') {
                bad++;
                if (d >= 0 && !atFloor) badNotDown++;
            } else if (item.sentiment === 'flat') {
                flat++;
                if (Object.values(item.deltas || {}).some(x => x !== 0)) flatMoved++;
                if (item.kind !== 'quiet') quietMismatch++;
            }
            // 계약 뉴스는 두 회사가 함께 움직여야 한다
            if (item.partnerId) {
                const dp = (item.deltas || {})[item.partnerId] || 0;
                const partnerStuck = before[item.partnerId] <= app.K.MIN || before[item.partnerId] >= 200;
                if (dp === 0 && !partnerStuck) pairOneSided++;
            }
        });
    }

    check(`뉴스가 충분히 나옴 — 호재 ${good} · 악재 ${bad} · 잠잠 ${flat}`, good > 100 && bad > 100 && flat > 100);
    check(`호재 기사는 반드시 주가가 오름 — 어긋난 기사 ${goodNotUp}건`, goodNotUp === 0);
    check(`악재 기사는 반드시 주가가 내림 — 어긋난 기사 ${badNotDown}건`, badNotDown === 0);
    check(`'잠잠' 기사는 주가를 움직이지 않음 — 어긋난 기사 ${flatMoved}건`, flatMoved === 0);
    check(`변동 없는 회차는 반드시 '잠잠' 기사 — 어긋난 기사 ${quietMismatch}건`, quietMismatch === 0);
    check(`계약 뉴스는 두 회사가 함께 움직임 — 한쪽만 움직인 기사 ${pairOneSided}건`, pairOneSided === 0);

    // '잠잠' 기사에도 회사마다 쓸 문장이 있어야 한다
    const missing = app.COMPANIES.filter(c => !(app.REASONS[c.id].flat || []).length);
    check('회사마다 잠잠한 날 기사 문장이 있음', missing.length === 0);
})();

/* ── 밤사이 움직인 주가에는 그만큼의 뉴스가 있어야 함 ──
   아무도 안 들어온 동안의 회차는 아침 첫 접속 때 한꺼번에 처리된다.
   예전에는 그때 최근 2회차의 뉴스만 남겨서, 그래프에는 밤새 움직인 자국이 있는데
   뉴스에는 두 시간치밖에 없었다. 주가가 왜 움직였는지 알 수 없었다. */
(function overnightNews() {
    const HOUR = 3600 * 1000;
    const GAP = 9;                       // 밤 10시 ~ 아침 7시
    const start = Date.now() - (GAP + 6) * HOUR;
    const market = app.initStock(start);
    app.setDb({ users: {}, stocks: market, lotto: {}, bank: { loans: [], savings: [], logs: [] }, usageRequests: [] });

    for (let h = 1; h <= 6; h++) app.tickTo(start + h * HOUR);   // 저녁까지는 정상 접속
    const before = app.COMPANIES.map(c => market.companies[c.id].price);
    const nightBegan = start + 6 * HOUR;

    app.tickTo(start + (6 + GAP) * HOUR);                        // 아침에 한 번에 따라잡음
    const after = app.COMPANIES.map(c => market.companies[c.id].price);
    const moved = before.reduce((sum, p, i) => sum + Math.abs(after[i] - p), 0);

    const night = market.news.filter(n => n.t > nightBegan);
    const hours = new Set(night.map(n => Math.floor(n.t / HOUR))).size;

    check(`밤사이 주가가 실제로 움직임 — ${moved}π`, moved > 0);
    check(`밤사이 뉴스가 남아 있음 — ${night.length}건 (예전 8건)`, night.length > 8);
    check(`뉴스가 빈 시간을 거의 다 덮음 — ${hours}시간 / ${GAP}시간 (예전 2시간)`, hours >= GAP - 1);
    // 아침에 '거의 움직이지 않았다' 기사로 목록이 가득 차면 안 된다
    const flat = night.filter(n => !Object.values(n.deltas || {}).some(d => d !== 0));
    check(`밀린 회차에서는 안 움직인 기사를 남기지 않음 — ${flat.length}건`, flat.length === 0);
    check(`목록이 한도를 넘지 않음 — ${market.news.length}건`, market.news.length <= 60);
})();

/* ── 경험치가 오르는 곳 ──
   쿠폰 말고 은행·주식을 이용해도 경험치가 오르게 했다. 다만 '되돌아오는 돈' 에
   경험치를 붙이면 주고받기·사고팔기를 되풀이해서 무한정 찍어낼 수 있으므로,
   시간을 들여야만 생기는 대가(이자·배당)에만 붙였다. 그게 실제로 그런지 확인한다. */
{
    const WEEK = 7 * DAY;
    const freshDb = () => ({
        users: { '1': { name: '1번', role: 'student', pi: 1000, exp: 0, inventory: [], lottoTickets: [], stocks: {} } },
        lotto: { currentPot: 0, rolloverPot: 0 }, usageRequests: [], notice: '',
        bank: { loans: [], savings: [], logs: [] }, stocks: app.initStock(Date.now() - DAY), couponPrices: {}
    });
    const expOf = d => d.users['1'].exp;

    /* 적금: 만기까지 채우면 이자만큼, 중도 해지하면 없음 */
    {
        const d = freshDb();
        const weeks = 2, principal = 100;
        const started = Date.now() - weeks * WEEK - 1000;
        const sv = { id: 's1', studentId: '1', principal, weeks, weeklyRatePct: app.savingsRatePct(weeks),
                     startAt: started, maturesAt: started + weeks * WEEK, status: 'active' };
        d.bank.savings.push(sv);
        app.setDb(d);
        app.timeTick();
        const interest = app.savingsPayoutOf(sv) - principal;
        check(`적금 만기 → 이자만큼 경험치 +${expOf(d)} (이자 ${interest}π)`, expOf(d) === interest && interest > 0);
        const before = expOf(d);
        app.timeTick(); app.timeTick();
        check('적금 만기 경험치가 두 번 들어오지 않음', expOf(d) === before);
    }
    {
        // 중도 해지한 적금은 만기가 지나도 경험치를 주지 않아야 한다
        const d = freshDb();
        const started = Date.now() - 3 * WEEK;
        d.bank.savings.push({ id: 's2', studentId: '1', principal: 100, weeks: 2, weeklyRatePct: app.savingsRatePct(2),
                              startAt: started, maturesAt: started + 2 * WEEK, status: 'canceled', closedAt: started + DAY });
        app.setDb(d); app.timeTick();
        check('중도 해지한 적금은 경험치가 없음', expOf(d) === 0);
    }

    /* 주식 배당: 2주 넘게 들고 있어야 나오므로 사고팔기로 만들 수 없다 */
    {
        const d = freshDb();
        const cid = app.COMPANIES[0].id;
        d.users['1'].stocks[cid] = [{ q: 10, cost: 100, at: Date.now() - 15 * DAY, paid: 0 }];
        app.setDb(d);
        const piBefore = d.users['1'].pi;
        app.timeTick();
        const paid = d.users['1'].pi - piBefore;
        check(`주식 배당 → 배당금만큼 경험치 +${expOf(d)} (배당 ${paid}π)`, paid > 0 && expOf(d) === paid);
    }
    {
        // 방금 산 주식은 배당도 경험치도 없다
        const d = freshDb();
        const cid = app.COMPANIES[0].id;
        d.users['1'].stocks[cid] = [{ q: 10, cost: 100, at: Date.now(), paid: 0 }];
        app.setDb(d); app.timeTick();
        check('방금 산 주식으로는 경험치를 만들 수 없음', expOf(d) === 0);
    }

    /* 대출 연체는 예전처럼 경험치를 깎아야 한다 */
    {
        const d = freshDb();
        const started = Date.now() - 20 * DAY;
        d.users['1'].exp = 100;
        d.bank.loans.push({ id: 'l1', studentId: '1', principal: 10, paid: 0, startAt: started,
                            dueAt: started + 8 * DAY, penaltiesApplied: 0, status: 'active' });
        app.setDb(d); app.timeTick();
        check(`대출 연체는 여전히 경험치를 깎음 — ${d.users['1'].exp} (연체 전 100)`, d.users['1'].exp < 100);
    }
}

/* ── 랜덤상자 확률이 쿠폰 가격과 어긋나지 않아야 함 ──
   확률을 표에 적어 두면, 관리자가 상점에서 쿠폰 값을 바꾼 순간 둘이 어긋난다.
   (80π 쿠폰이 5π 쿠폰보다 흔해지는 일도 생길 수 있다)
   그래서 확률을 '지금 쿠폰 가격' 에서 그때그때 계산한다. 그게 실제로 되는지 확인한다. */
{
    const boxStats = (prices) => {
        app.setDb({ users: {}, couponPrices: prices || {} });
        const odds = app.boxOdds();
        let ev = 0, cash = 0;
        odds.forEach(({ reward: r, p }) => {
            const v = app.boxValue(r);
            if (r.hiddenTrigger) {
                ev += p * (v * (1 - app.BOX.HID_CH) + app.BOX.HID.amount * app.BOX.HID_CH);
                cash += p * app.BOX.HID_CH * app.BOX.HID.amount;
            } else ev += p * v;
            if (r.type === 'pi') cash += p * r.amount;
        });
        const at = name => odds.find(o => o.reward.name === name).p;
        return { odds, ev, cash, at, total: odds.reduce((s, o) => s + o.p, 0) };
    };

    check(`히든 보상이 ${app.HIDDEN.amount}파이`, app.HIDDEN.amount === 333 && app.HIDDEN.name === '333파이');

    const base = boxStats();
    check(`상자 확률 합계가 100% — ${(base.total * 100).toFixed(3)}%`, Math.abs(base.total - 1) < 1e-9);
    check(`상자가 파이를 늘리지 않음 — ${app.BOX.PRICE}π 내고 ${base.cash.toFixed(2)}π 생김`,
        base.cash < app.BOX.PRICE);
    // 루비는 상자를 1π 에 연다. 평균 1π 넘게 나오면 열기만 해도 파이가 늘어난다 → 어떤 쿠폰 가격에서도 상한을 지켜야 한다
    const RUBY_BOX_PRICE = app.BOX.PRICE - 1.5;
    check(`상자가 만드는 파이가 상한 이하 — ${base.cash.toFixed(3)}π (상한 ${app.BOX.CAP}π)`, base.cash <= app.BOX.CAP + 1e-9);
    for (const [name, prices] of [['처음 가격', {}], ['선생님이 올린 가격', { '짝꿍 선택권': 200, '자리 지정권': 160, '3일 자리 선택권': 60, '청소 면제권': 36, '반장 간식 갈취권': 37, '간식 교환권': 25 }],
                                  ['모든 쿠폰 공짜', { '짝꿍 선택권': 0, '자리 지정권': 0, '3일 자리 선택권': 0, '청소 면제권': 0, '반장 간식 갈취권': 0, '간식 교환권': 0 }],
                                  ['모든 쿠폰 1π', { '짝꿍 선택권': 1, '자리 지정권': 1, '3일 자리 선택권': 1, '청소 면제권': 1, '반장 간식 갈취권': 1, '간식 교환권': 1 }]]) {
        const r = boxStats(prices);
        check(`루비 가격 ${RUBY_BOX_PRICE}π 에서도 파이가 늘지 않음 (${name}) — 평균 ${r.cash.toFixed(3)}π`, r.cash < RUBY_BOX_PRICE);
        check(`그때도 확률 합계 100% (${name})`, Math.abs(r.total - 1) < 1e-9);
    }
    // 좋은 상품(쿠폰·로또)이 나올 확률이 예전(약 9.8%)보다 올랐다
    const goodNow = base.odds.filter(o => o.reward.type === 'item' || o.reward.type === 'lotto').reduce((s, o) => s + o.p, 0);
    check(`좋은 상품(쿠폰·로또)이 나올 확률이 올랐음 — ${(goodNow * 100).toFixed(1)}% (예전 9.8%)`, goodNow > 0.10);
    const prizeNow = base.odds.filter(o => o.reward.type !== 'none' && typeof o.reward.share !== 'number').reduce((s, o) => s + o.p, 0);
    check(`꽝이 아닌 '상품' 몫이 15% 안팎 — ${(prizeNow * 100).toFixed(1)}%`, prizeNow > 0.14 && prizeNow < 0.16);
    check('가장 비싼 쿠폰도 1천 번에 한 번은 나옴', base.at('짝꿍 선택권') >= 0.001 - 1e-12 && base.at('자리 지정권') >= 0.001 - 1e-12);

    // 비싼 쿠폰이 싼 쿠폰보다 흔하면 안 된다
    const couponNames = app.COUPONS.map(c => c.name).filter(n => base.odds.some(o => o.reward.name === n));
    let ordered = true;
    for (const a of couponNames) for (const b of couponNames) {
        if (app.basePrice(app.COUPONS.find(c => c.name === a)) < app.basePrice(app.COUPONS.find(c => c.name === b))
            && base.at(a) < base.at(b) - 1e-12) ordered = false;
    }
    check('싼 쿠폰이 비싼 쿠폰보다 흔함 (거꾸로 된 곳 없음)', ordered);

    // 학생이 평생 한 번도 못 보는 상품이 없어야 한다
    const rarest = Math.min(...base.odds.filter(o => o.reward.type !== 'none').map(o => o.p));
    check(`가장 드문 상품도 ${Math.round(1 / rarest)}번에 한 번 (바닥 ${Math.round(1 / app.BOX.MIN)}번)`,
        rarest >= app.BOX.MIN - 1e-12);

    // 관리자가 쿠폰 값을 바꾸면 확률이 따라와야 한다
    const dearer = boxStats({ '청소 면제권': 40 });
    check(`쿠폰을 비싸게 하면 더 귀해짐 — 10π 때 ${(base.at('청소 면제권') * 100).toFixed(3)}% → 40π 때 ${(dearer.at('청소 면제권') * 100).toFixed(3)}%`,
        dearer.at('청소 면제권') < base.at('청소 면제권'));
    const cheaper = boxStats({ '짝꿍 선택권': 6 });
    check(`쿠폰을 싸게 하면 더 흔해짐 — 80π 때 ${(base.at('짝꿍 선택권') * 100).toFixed(3)}% → 6π 때 ${(cheaper.at('짝꿍 선택권') * 100).toFixed(3)}%`,
        cheaper.at('짝꿍 선택권') > base.at('짝꿍 선택권'));

    // 쿠폰을 공짜로 만들어도 상자가 그것만 주면 안 된다
    const free = boxStats({ '청소 면제권': 0 });
    check(`공짜 쿠폰이 상자를 삼키지 않음 — ${(free.at('청소 면제권') * 100).toFixed(1)}% (천장 ${app.BOX.MAX * 100}%)`,
        free.at('청소 면제권') <= app.BOX.MAX + 1e-9);
    check('그때도 확률 합계는 100%', Math.abs(free.total - 1) < 1e-9);

    /* ── 목록 차례가 가격과 어긋나지 않아야 함 ──
       선생님이 쿠폰 값을 바꾸자 상점에서 청소 면제권(20π)이 반장 간식 갈취권(25π)보다
       위에 있었다. 상자 확률표도 간식 교환권(15π)이 6파이보다 위에 있었다.
       손으로 적어 둔 차례라서 값을 바꾸면 그대로 어긋난다. 이제 지금 가격으로 늘어놓는다. */
    const MINE = { '짝꿍 선택권': 95, '자리 지정권': 75, '3일 자리 선택권': 30, '청소 면제권': 20,
                   '반장 간식 갈취권': 25, '간식 교환권': 15, '음악 우선 신청권': 3 };
    const mine = boxStats(MINE);
    const vals = mine.odds.map(o => app.boxValue(o.reward));
    check('상자 목록이 값어치 오름차순 (꽝이 맨 위)',
        vals.every((v, i) => i === 0 || v >= vals[i - 1]));
    // 값어치가 같은 쿠폰끼리는 확률도 같아야 한다 (파이 상품은 상한 때문에 따로 줄어들 수 있어 빼고 본다)
    const tied = boxStats({ '청소 면제권': 12, '반장 간식 갈취권': 12 });
    const tiedP = ['청소 면제권', '반장 간식 갈취권'].map(n => tied.at(n));
    check(`값어치가 같은 쿠폰은 확률도 같음 — 12π 짜리 두 개 ${(tiedP[0] * 100).toFixed(3)}%`, Math.abs(tiedP[0] - tiedP[1]) < 1e-12);

    app.setDb({ users: {}, couponPrices: MINE });
    const listed = app.byPrice();
    const prices = listed.map(x => app.basePrice(x.coupon));
    check(`상점이 비싼 것부터 — ${listed.map(x => app.basePrice(x.coupon)).join(', ')}π`,
        prices.every((v, i) => i === 0 || v <= prices[i - 1]));
    // 차례를 바꿔도 '구매' 버튼이 엉뚱한 쿠폰을 사면 안 된다
    check('차례를 바꿔도 구매 버튼이 제 쿠폰을 가리킴',
        listed.every(x => app.COUPONS[x.idx] === x.coupon));
    check('빠지거나 겹치는 쿠폰 없음',
        listed.length === app.COUPONS.length && new Set(listed.map(x => x.idx)).size === app.COUPONS.length);

    /* ── 음악 우선 신청권 폐지 ── */
    check('음악 우선 신청권이 상점에서 사라짐', !app.COUPONS.some(c => c.name === '음악 우선 신청권'));
    check('음악 우선 신청권이 상자 보상에서 사라짐', !app.boxOdds().some(o => o.reward.name === '음악 우선 신청권'));
    check(`상자 확률 합계는 여전히 100% — ${(app.boxOdds().reduce((a, o) => a + o.p, 0) * 100).toFixed(3)}%`,
        Math.abs(app.boxOdds().reduce((a, o) => a + o.p, 0) - 1) < 1e-9);
    {
        const mk = (inv, pi = 5) => ({ name: 'x', role: 'student', password: '1', pi, exp: 0, inventory: inv, lottoTickets: [], stocks: {}, notices: [] });
        const data = {
            users: {
                admin: { name: '관리자', role: 'admin', pi: 0, inventory: [] },
                '1': mk(['음악 우선 신청권', '간식 교환권', '음악 우선 신청권', '음악 우선 신청권']),
                '2': mk(['간식 교환권']),
                '3': mk(['음악 우선 신청권'], 0),
                '4': mk([])
            },
            usageRequests: [
                { id: 'a', studentId: '4', item: '음악 우선 신청권', status: 'pending' },
                { id: 'b', studentId: '4', item: '청소 면제권', status: 'pending' },
                { id: 'c', studentId: '3', item: '음악 우선 신청권', status: 'completed' }
            ],
            couponPrices: { '간식 교환권': 15, '음악 우선 신청권': 3 },
            bank: { loans: [], savings: [], logs: [] }
        };
        app.setDb(data);
        check('음악권 환불: 처음엔 적용됨', app.removeMusic(data) === true);
        check('음악권 환불: 3장 가진 학생은 3장 × 3π = 9π 받음', data.users['1'].pi === 5 + 9);
        check('음악권 환불: 다른 쿠폰은 그대로', JSON.stringify(data.users['1'].inventory) === JSON.stringify(['간식 교환권']));
        check('음악권 환불: 한 장 가진 학생(파이 0)은 3π', data.users['3'].pi === 3 && data.users['3'].inventory.length === 0);
        check('음악권 환불: 없는 학생은 그대로', data.users['2'].pi === 5 && data.users['2'].notices.length === 0);
        check('음악권 환불: 기다리던 사용 요청은 취소하고 환불', data.usageRequests[0].status === 'canceled' && data.users['4'].pi === 5 + 3);
        check('음악권 환불: 다른 쿠폰 요청과 끝난 요청은 건드리지 않음', data.usageRequests[1].status === 'pending' && data.usageRequests[2].status === 'completed' && data.users['3'].pi === 3);
        check('음악권 환불: 알림에 장 수와 값이 적힘', /3장 환불/.test(data.users['1'].notices[0].x) && data.users['1'].notices[0].a === 9);
        check('음악권 환불: 상점 가격 기록에서도 지움', !('음악 우선 신청권' in data.couponPrices) && data.couponPrices['간식 교환권'] === 15);
        check('음악권 환불: 은행 알림은 한 줄만 (알림이 밀려나지 않게)', data.bank.logs.length === 1 && /3명에게 총 15π/.test(data.bank.logs[0].text));
        const snapshot = JSON.stringify(data);
        check('음악권 환불: 두 번째는 아무것도 하지 않음', app.removeMusic(data) === false && JSON.stringify(data) === snapshot);

        // 관리자가 가격을 바꿔 둔 경우에는 그 값으로 환불
        const d2 = { users: { '1': mk(['음악 우선 신청권', '음악 우선 신청권'], 0) }, usageRequests: [], couponPrices: { '음악 우선 신청권': 5 }, bank: { logs: [] } };
        app.setDb(d2);
        app.removeMusic(d2);
        check('음악권 환불: 가격을 바꿔 뒀으면 그 값으로 (2장 × 5π)', d2.users['1'].pi === 10);

        // 쓸모없는 자료에도 멈추지 않음
        const d3 = { users: { '1': { name: 'x', role: 'student', pi: 1 } }, bank: {} };
        app.setDb(d3);
        check('음악권 환불: 쿠폰 칸이 없는 계정이 있어도 멈추지 않음', app.removeMusic(d3) === true && d3.users['1'].pi === 1);
    }

    /* ── 루비 등급 ── */
    {
        const G = app.GRADES;
        check('루비가 맨 위 등급 (에메랄드보다 경험치가 높음)', G[G.length - 1].key === 'ruby' && G[G.length - 1].minExp > G[G.length - 2].minExp && app.GI.RUBY === G.length - 1);
        const rubyExp = G[app.GI.RUBY].minExp, emExp = G[app.GI.EMERALD].minExp;
        app.setDb({ users: { e: { exp: emExp - 1, pi: 0 }, em: { exp: emExp, pi: 0 }, r1: { exp: rubyExp - 1, pi: 0 }, r: { exp: rubyExp, pi: 0 }, r2: { exp: rubyExp + 999, pi: 0 } }, couponPrices: { '청소 면제권': 20 } });
        check('경험치로 루비가 됨', app.gradeIdx(rubyExp) === app.GI.RUBY && app.gradeIdx(rubyExp - 1) === app.GI.EMERALD);
        const clean = app.COUPONS.find(c => c.name === '청소 면제권');
        check('모든 쿠폰 6π 할인 (루비)', app.priceFor('r', clean) === 14 && app.priceFor('r2', clean) === 14);
        check('에메랄드는 2π 할인 그대로', app.priceFor('em', clean) === 18 && app.priceFor('e', clean) === 19);
        const allSix = app.COUPONS.every(c => app.priceFor('r', c) === Math.max(0, app.basePrice(c) - 6));
        check('모든 쿠폰이 6π 씩 싸다 (0 밑으로는 안 감)', allSix);
        check('랜덤상자: 루비 1.5π 할인 (3 → 1.5), 에메랄드 1π 할인, 그 아래는 그대로',
            app.boxPrice('r') === app.BOX.PRICE - 1.5 && app.boxPrice('em') === app.BOX.PRICE - 1 && app.boxPrice('e') === app.BOX.PRICE);
        check('로또: 루비도 1π 할인 (에메랄드와 같음)', app.lottoPrice('r') === app.lottoPrice('em') && app.lottoPrice('r') < app.lottoPrice('e'));

        // 대출: 한도·이자·기한이 에메랄드보다 좋다
        const em = G[app.GI.EMERALD], ruby = G[app.GI.RUBY];
        check(`대출 한도가 에메랄드(${em.loanLimit}π)보다 큼 — ${ruby.loanLimit}π`, ruby.loanLimit > em.loanLimit);
        check(`대출 이자가 에메랄드(${app.loanRate(em)}%)보다 낮음 — ${app.loanRate(ruby)}%`, app.loanRate(ruby) < app.loanRate(em));
        check(`상환 기한이 에메랄드(${app.loanTerm(em)}일)보다 긺 — ${app.loanTerm(ruby)}일`, app.loanTerm(ruby) > app.loanTerm(em));
        check('대출 이자는 적금 이자(주 5%)보다 낮아지지 않음 (빌려서 적금에 넣어 파이를 만들 수 없게)', app.loanRate(ruby) >= app.savingsRatePct(4));
        check('다른 등급 대출은 예전과 같음 (주 10%, 14일)', G.slice(0, app.GI.RUBY).every(g => app.loanRate(g) === 10 && app.loanTerm(g) === 14));
        const WEEK = 7 * 24 * 3600 * 1000, t0 = Date.now() - 2 * WEEK - 1000;
        check('이율이 적힌 대출은 그 이율로 이자가 붙음 (100π 2주 · 6% = 12π)', app.loanInterest({ principal: 100, startAt: t0, paid: 0, ratePct: 6 }) === 12);
        check('이율이 없는 예전 대출은 주 10% 그대로 (100π 2주 = 20π)', app.loanInterest({ principal: 100, startAt: t0, paid: 0 }) === 20);
    }

    /* ── 쿠폰 합성: 되풀이해도 쿠폰 값이 늘어나면 안 된다 ── */
    {
        const LIVE = { '짝꿍 선택권': 200, '자리 지정권': 160, '3일 자리 선택권': 60, '청소 면제권': 36, '반장 간식 갈취권': 37, '간식 교환권': 25 };
        const price = n => app.basePrice(app.COUPONS.find(c => c.name === n));
        const names = app.COUPONS.map(c => c.name);
        let worst = 0, worstPick = '', checked = 0, bad = 0;
        for (const prices of [{}, LIVE, { '간식 교환권': 1, '짝꿍 선택권': 300 }]) {
            app.setDb({ users: {}, couponPrices: prices });
            // 2~4장의 모든 조합 + 같은 쿠폰 5~10장
            const picks = [];
            const rec = (start, left, cur) => {
                if (Object.values(cur).reduce((a, b) => a + b, 0) >= 2) picks.push({ ...cur });
                if (left === 0) return;
                for (let i = start; i < names.length; i++) { cur[names[i]] = (cur[names[i]] || 0) + 1; rec(i, left - 1, cur); cur[names[i]] -= 1; if (!cur[names[i]]) delete cur[names[i]]; }
            };
            rec(0, 4, {});
            names.forEach(n => { for (let q = 5; q <= 10; q++) picks.push({ [n]: q }); });
            for (const pick of picks) {
                const plan = app.synthPlan(pick);
                if (plan.error) continue;
                checked++;
                const ev = plan.chance * price(plan.target.name) + (1 - plan.chance) * (plan.lower ? app.SYNTH.FAIL * price(plan.lower.name) : 0);
                if (ev > plan.value + 1e-9) bad++;
                if (plan.value > 0 && ev / plan.value > worst) { worst = ev / plan.value; worstPick = JSON.stringify(pick); }
            }
        }
        check(`합성: 어떤 조합도 평균적으로 넣은 값보다 많이 돌려주지 않음 — ${checked}가지 중 최대 ${(worst * 100).toFixed(0)}% ${worstPick}`, bad === 0 && checked > 100);

        app.setDb({ users: {}, couponPrices: LIVE });
        // 3일 자리 선택권(60π)으로 자리 지정권(160π)에 도전: 간식 교환권을 더 넣을수록 확률이 오른다
        const tries = [0, 1, 2, 4].map(n => app.synthPlan(n ? { '3일 자리 선택권': 1, '간식 교환권': n } : { '3일 자리 선택권': 2 }).chance);
        check(`합성: 많이 넣을수록 성공 확률이 오름 — ${tries.map(c => (c * 100).toFixed(0) + '%').join(' → ')}`,
            tries[2] > tries[1] && tries[3] > tries[2]);
        check('합성: 목표는 가장 좋은 쿠폰보다 한 단계 위', app.synthPlan({ '간식 교환권': 1, '3일 자리 선택권': 1 }).target.name === '자리 지정권');
        check('합성: 실패하면 받는 쿠폰은 가장 좋은 쿠폰보다 한 단계 아래', app.synthPlan({ '간식 교환권': 1, '3일 자리 선택권': 1 }).lower.name === '반장 간식 갈취권');
        check('합성: 가장 싼 쿠폰만 넣으면 실패 시 받을 쿠폰이 없음', app.synthPlan({ '간식 교환권': 3 }).lower === null);
        check(`합성: 성공 확률은 ${app.SYNTH.CAP * 100}% 를 넘지 않음`, app.synthPlan({ '자리 지정권': 10 }).chance <= app.SYNTH.CAP);
        check('합성: 1장은 안 됨', !!app.synthPlan({ '간식 교환권': 1 }).error);
        check('합성: 11장은 안 됨', !!app.synthPlan({ '간식 교환권': 11 }).error);
        check('합성: 가장 좋은 쿠폰(짝꿍)은 넣을 수 없음', !!app.synthPlan({ '짝꿍 선택권': 1, '간식 교환권': 1 }).error);
        check('합성: 없는 쿠폰 이름은 무시', app.synthPlan({ '음악 우선 신청권': 5 }).count === 0);
        app.setDb({ users: {}, couponPrices: { '간식 교환권': 0 } });
        check('합성: 값이 0π 인 쿠폰만 넣으면 성공할 수 없어 막음', !!app.synthPlan({ '간식 교환권': 3 }).error);
    }

    /* ── 빚 탕감 (한 번만) ── */
    {
        const NOW = Date.now(), DAY = 24 * 3600 * 1000;
        const st = (pi, extra = {}) => ({ name: 'x', role: 'student', password: '1', pi, exp: 100, inventory: [], lottoTickets: [], stocks: {}, notices: [], ...extra });
        const loan = (id, studentId, dueOffset, extra = {}) => ({ id, studentId, principal: 20, paid: 5, startAt: NOW - 20 * DAY, dueAt: NOW + dueOffset * DAY, penaltiesApplied: 1, status: 'active', ...extra });
        const data = {
            users: {
                admin: { name: '관리자', role: 'admin', pi: -5 },
                '1': st(-30),                 // 마이너스 + 대출 (기한 안)
                '2': st(40),                  // 연체 중 + 파이 플러스
                '3': st(-8),                  // 마이너스 + 대출 없음
                '4': st(15),                  // 대출 기한 안, 플러스 → 그대로
                '5': st(0),                   // 0π, 대출 없음 → 그대로
                '6': st(-3)                   // 연체 + 마이너스
            },
            bank: { loans: [loan('a', '1', 5), loan('b', '2', -3), loan('c', '4', 4), loan('d', '6', -10), loan('e', '2', 3, { status: 'repaid', paid: 20 })], savings: [], logs: [] },
            usageRequests: []
        };
        app.setDb(data);
        check('빚 탕감: 처음엔 적용됨', app.forgive(data, NOW) === true);
        const L = id => data.bank.loans.find(l => l.id === id);
        check('빚 탕감: 연체 중인 대출은 없어짐 (파이가 플러스여도)', L('b').status === 'canceled' && L('b').forgiven === true && data.users['2'].pi === 40);
        check('빚 탕감: 파이가 마이너스인 학생의 (기한 안) 대출도 없어짐', L('a').status === 'canceled');
        check('빚 탕감: 연체 + 마이너스는 둘 다', L('d').status === 'canceled' && data.users['6'].pi === 0);
        check('빚 탕감: 마이너스 파이는 0π 로', data.users['1'].pi === 0 && data.users['3'].pi === 0);
        check('빚 탕감: 플러스인 학생의 파이는 그대로', data.users['2'].pi === 40 && data.users['4'].pi === 15 && data.users['5'].pi === 0);
        check('빚 탕감: 기한 안에 있는 플러스 학생의 대출은 그대로', L('c').status === 'active');
        check('빚 탕감: 이미 갚은 대출은 건드리지 않음', L('e').status === 'repaid');
        check('빚 탕감: 관리자 계정은 건드리지 않음', data.users.admin.pi === -5);
        check('빚 탕감: 경험치는 그대로', Object.values(data.users).filter(u => u.role === 'student').every(u => u.exp === 100));
        check('빚 탕감: 알림은 해당 학생에게만', data.users['1'].notices.length === 1 && data.users['2'].notices.length === 1 && data.users['4'].notices.length === 0 && data.users['5'].notices.length === 0);
        check('빚 탕감: 마이너스 금액이 알림에 적힘', /30π/.test(data.users['1'].notices[0].x) && data.users['1'].notices[0].a === 30);
        check('빚 탕감: 은행 알림은 한 줄만', data.bank.logs.length === 1 && /4명/.test(data.bank.logs[0].text));
        const before = JSON.stringify(data);
        check('빚 탕감: 두 번째는 아무것도 하지 않음 (나중에 생긴 빚은 건드리지 않음)', app.forgive(data, NOW + 99 * DAY) === false && JSON.stringify(data) === before);

        // 대출 기록이 없거나 이상한 자료에도 멈추지 않음
        const odd = { users: { '1': st(-4) }, bank: { logs: [] } };
        app.setDb(odd);
        check('빚 탕감: 은행 기록이 없어도 멈추지 않음', app.forgive(odd, NOW) === true && odd.users['1'].pi === 0);
    }

    /* ── 새 학기 초기화 (한 번만) ── */
    {
        const mk = (pi, extra = {}) => ({ name: 'x', role: 'student', password: 'keep-me', pi, exp: 999, inventory: ['간식 교환권'], lottoTickets: [{ n: [1, 2, 3, 4, 5], b: 1 }], stocks: { taehoon: [{ q: 3 }] }, notices: [{ t: 1 }], taxDue: 5, lastLottoResult: {}, ...extra });
        const users = { admin: { name: '관리자', role: 'admin', password: 'a', pi: 7, inventory: [], stocks: {} }, mn1: mk(9, { role: 'manager' }) };
        for (let i = 1; i <= 30; i++) users[String(i)] = mk(100 + i);
        const data = { users, couponPrices: { '간식 교환권': 25 }, notice: '공지', lotto: { currentPot: 40, rolloverPot: 9 }, usageRequests: [{ id: 'a' }], bank: { loans: [{ id: 'l' }], savings: [{ id: 's' }], logs: [{ id: 'g' }] } };
        app.setDb(data);
        check('초기화: 처음엔 적용됨', app.reset(data) === true);
        const u = data.users;
        const gi = id => app.gradeIdx(u[id].exp);
        check('초기화: 4·5·6·29번은 골드', ['4', '5', '6', '29'].every(id => app.GRADES[gi(id)].key === 'gold'));
        check('초기화: 1번은 실버', app.GRADES[gi('1')].key === 'silver');
        check('초기화: 나머지는 브론즈', Array.from({ length: 30 }, (_, i) => String(i + 1)).filter(id => !['1', '4', '5', '6', '29'].includes(id)).every(id => app.GRADES[gi(id)].key === 'bronze'));
        check('초기화: 학생은 모두 3π', Object.values(u).filter(x => x.role === 'student').every(x => x.pi === 3));
        check('초기화: 관리자·매니저는 0π', u.admin.pi === 0 && u.mn1.pi === 0);
        check('초기화: 쿠폰·주식·로또·세금이 비워짐', Object.values(u).every(x => (x.inventory || []).length === 0 && Object.keys(x.stocks).length === 0 && !x.taxDue && !x.lastLottoResult));
        check('초기화: 대출·적금·사용요청·로또 상금이 비워짐', data.bank.loans.length === 0 && data.bank.savings.length === 0 && data.usageRequests.length === 0 && data.lotto.currentPot === 0 && data.lotto.rolloverPot === 0);
        check('초기화: 은행 기록은 안내 한 줄만', data.bank.logs.length === 1 && /30명/.test(data.bank.logs[0].text));
        check('초기화: 지원금 알림이 학생에게', u['2'].notices.length === 1 && u['2'].notices[0].a === 3);
        check('초기화: 비밀번호·쿠폰 가격·공지는 그대로', u['2'].password === 'keep-me' && data.couponPrices['간식 교환권'] === 25 && data.notice === '공지');
        check('초기화: 주식시장이 새로 시작됨', data.stocks.news.length === 1 && data.stocks.refundedAll === 1);
        u['2'].pi = 500;
        const after = JSON.stringify(data);
        check('초기화: 두 번째는 아무것도 하지 않음 (나중에 번 돈은 그대로)', app.reset(data) === false && JSON.stringify(data) === after);
    }

    // 터무니없는 값이 저장돼 있어도 버텨야 함
    [-5, 1.5, '20', null, NaN].forEach(bad => {
        const r = boxStats({ '청소 면제권': bad });
        check(`이상한 쿠폰 값(${String(bad)})에도 확률이 멀쩡함`, Math.abs(r.total - 1) < 1e-9 && r.ev > 0);
    });
}

/* ── 주가가 제 갈 길을 가되, 바닥에 눌러앉거나 끝없이 오르지 않아야 함 ──
   예전에는 기준가를 늘 '시작 주가' 로 끌어당겨서, 어떤 회사든 결국 제자리로 돌아왔다.
   그 힘을 없애고 양 끝에서만 붙잡도록 바꿨다. 그래서 확인할 것이 세 가지다.
     1) 정말 제자리로 안 돌아오는가 (회사마다 새 자리를 찾는가)
     2) 그렇다고 최저가에 눌러앉지는 않는가 ('아래로만 간다' 던 문제)
     3) 그렇다고 끝없이 오르지도 않는가 (10주 든 학생 재산이 수백 π 가 되면 물가가 무너짐) */
(function priceBand() {
    const HOUR = 3600 * 1000, DAYS = 60, SEEDS = 3;
    let floorSamples = 0, samples = 0, maxPrice = 0;
    let driftSum = 0, moveAwaySum = 0, n = 0;

    for (let k = 0; k < SEEDS; k++) {
        const start = Date.now() - DAYS * 24 * HOUR;
        const market = app.initStock(start);
        market.seed += k * 7919;
        app.setDb({ users: {}, stocks: market, lotto: {}, bank: { loans: [], savings: [], logs: [] }, usageRequests: [] });
        for (let h = 1; h <= DAYS * 24; h++) {
            app.tickTo(start + h * HOUR);
            app.COMPANIES.forEach(c => {
                const p = market.companies[c.id].price;
                samples++; if (p <= app.K.MIN + 1) floorSamples++;
                maxPrice = Math.max(maxPrice, p);
            });
        }
        const finals = app.COMPANIES.map(c => market.companies[c.id].price);
        const starts = app.COMPANIES.map(c => c.startPrice);
        driftSum += finals.reduce((a, b) => a + b, 0) / starts.reduce((a, b) => a + b, 0) - 1;
        moveAwaySum += finals.reduce((sum, p, i) => sum + Math.abs(p - starts[i]) / starts[i], 0) / finals.length;
        n++;
    }
    const floorPct = floorSamples / samples * 100;
    const drift = driftSum / n * 100;
    const moveAway = moveAwaySum / n * 100;

    // 주가 자릿수를 3배로 키우면서 같은 π 움직임이 작은 비율이 됐다. 그게 이 변경의 목적이라
    // 기준을 20% → 10% 로 낮춘다 (제자리로 돌아오지 않는다는 것만 확인하면 된다)
    check(`회사가 제자리로 돌아오지 않음 — 시작가에서 평균 ${moveAway.toFixed(0)}% 떨어진 곳에 있음`,
        moveAway >= 10);
    check(`최저가에 눌러앉지 않음 — 바닥 부근에 머문 시간 ${floorPct.toFixed(1)}% (받침 넣기 전 7.5%)`,
        floorPct < 3);
    check(`${DAYS}일 지나도 전체 물가가 크게 밀리지 않음 — ${drift >= 0 ? '+' : ''}${drift.toFixed(0)}%`,
        Math.abs(drift) <= 25);
    // 주가 자릿수가 아니라 '한 학생이 가질 수 있는 주식 값어치' 가 중요하다.
    // 자릿수를 키워도 한도를 함께 줄이면 이 값은 그대로여야 한다
    check(`한 학생이 가질 수 있는 주식 값어치가 지나치지 않음 — 최고 ${maxPrice}π × ${app.K.TOTAL}주 = ${maxPrice * app.K.TOTAL}π`,
        maxPrice * app.K.TOTAL <= 320);
})();

/* ── 계약이 너무 빨리 끊어지지 않아야 함 ──
   회사가 넷이라 짝은 여섯뿐인데 1시간마다 네 회사의 뉴스가 나온다. 그래서 한 짝이
   다시 등장할 확률이 시간당 20% 나 되고, 예전에는 그때 나쁜 소식이면 바로 해지되어
   계약이 반나절도 못 갔다 (중앙값 9시간, 89%가 하루를 못 넘김).
   진짜 주식 엔진을 120일 돌려서 확인한다. */
(function contractLifetimes() {
    const HOUR = 3600 * 1000;
    const DAYS = 120;
    const start = Date.now() - DAYS * 24 * HOUR;
    const market = app.initStock(start);
    app.setDb({ users: {}, stocks: market, lotto: {}, bank: { loans: [], savings: [], logs: [] }, usageRequests: [] });

    const signedAt = {}, endedAt = {}, lives = [];
    let maxAtOnce = 0, tooSoonRejoin = 0;
    let prev = new Set();
    for (let h = 1; h <= DAYS * 24; h++) {
        app.tickTo(start + h * HOUR);
        const now = new Set(market.contracts);
        for (const k of now) if (!prev.has(k)) {
            signedAt[k] = h;
            if (endedAt[k] !== undefined && h - endedAt[k] < app.CONTRACT.COOLDOWN) tooSoonRejoin++;
        }
        for (const k of prev) if (!now.has(k)) { lives.push(h - signedAt[k]); endedAt[k] = h; }
        maxAtOnce = Math.max(maxAtOnce, now.size);
        prev = now;
    }
    lives.sort((a, b) => a - b);
    const median = lives[Math.floor(lives.length / 2)];
    const shortest = lives[0];
    const underADay = lives.filter(x => x < 24).length;

    check(`계약이 여러 번 맺고 끊어질 만큼 돌아감 — ${lives.length}건`, lives.length >= 20);
    check(`가장 짧은 계약도 최소 유지 기간을 채움 — ${shortest}시간 (기준 ${app.CONTRACT.MIN_TICKS})`,
        shortest >= app.CONTRACT.MIN_TICKS);
    check(`하루도 못 간 계약이 없음 — ${underADay}건 (예전 89%)`, underADay === 0);
    check(`계약이 보통 이틀은 넘게 감 — 중앙값 ${median}시간 (${(median / 24).toFixed(1)}일, 예전 9시간)`,
        median >= 48);
    // 오래 간다고 여섯 짝이 모두 묶여 버리면, 모든 회사가 같이 움직여서 재미가 없어진다
    check(`동시 계약이 상한을 넘지 않음 — 최대 ${maxAtOnce}개 (상한 ${app.CONTRACT.MAX})`,
        maxAtOnce <= app.CONTRACT.MAX);
    check('끊기자마자 같은 짝이 다시 맺지 않음', tooSoonRejoin === 0);
})();

console.log('\n' + results.map(([n, ok]) => `  ${ok ? '통과' : '실패'}  ${n}`).join('\n'));
const failed = results.filter(x => !x[1]).length;
console.log(failed === 0 ? `\n전부 통과 (${results.length}개)\n` : `\n${failed}개 실패 / 전체 ${results.length}개\n`);
process.exit(failed === 0 ? 0 : 1);
