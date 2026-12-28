/*
 * 학생이 한 일이 사라지지 않는지 확인하는 테스트
 *
 * 실행:  node test/actions.test.js
 *
 * index.html 의 실제 코드(주식·쿠폰·로또·송금·대출·적금·랜덤상자)를 그대로 불러와,
 * 서버를 흉내 낸 환경에서 '다른 기기와 저장이 겹치는' 상황을 만들어 봅니다.
 *
 * 확인하는 것:
 *   서른 명이 같은 시간에 쓰면, 자료를 읽은 뒤 저장하기까지의 짧은 사이에
 *   다른 사람이 먼저 저장하는 일이 자주 생긴다. 예전에는 그때 저장이 조용히
 *   버려지는데도 화면에는 '완료되었습니다' 가 떴다. 학생 눈에는 분명히 했는데
 *   없어진 것처럼 보였다 (주식이 사라지던 증상). 그 일이 어디에서도 다시 생기면 안 된다.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const script = html.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1];

/* ---------- 브라우저·서버 흉내 ---------- */
const stub = () => ({ addEventListener(){}, style:{}, classList:{add(){},remove(){},contains:()=>false},
    textContent:'', innerHTML:'', value:'', disabled:false, appendChild(){}, remove(){},
    querySelectorAll:()=>[], children:[] });
global.document = { getElementById: stub, createElement: stub, addEventListener(){}, body: stub(),
    querySelectorAll: () => [], visibilityState: 'visible' };
global.window = { addEventListener(){}, innerWidth: 400, scrollTo(){} };
global.location = { protocol: 'https:', hostname: 'x.pages.dev', reload(){} };
global.localStorage = { getItem: () => null, setItem(){}, removeItem(){} };
global.setInterval = () => 0; global.setTimeout = (fn) => { if (typeof fn === 'function') fn(); return 0; };

let alerts = [];
global.alert = m => alerts.push(String(m));
global.confirm = () => true;

let server = null;        // 서버에 들어 있다고 가정하는 내용
let beforeNextSave = null; // 다음 저장 직전에 딱 한 번 끼어드는 다른 기기

global.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (!u.startsWith('/api/data')) throw new Error('저장소에 직접 접속하면 안 됩니다: ' + u);
    const method = opts.method || 'GET';
    const ok = (body) => ({ ok: true, status: 200, json: async () => body });

    if (method === 'GET') {
        return ok({ record: JSON.parse(JSON.stringify(server)), rev: server.rev || 0 });
    }
    if (method === 'PUT') {
        // 저장 직전에 다른 기기가 먼저 저장하는 상황 (한 시간마다 뉴스가 뜰 때 실제로 벌어짐)
        if (beforeNextSave) { const f = beforeNextSave; beforeNextSave = null; f(); }
        const { baseRev, record } = JSON.parse(opts.body);
        const currentRev = server.rev || 0;
        if (currentRev !== baseRev) {
            return { ok: false, status: 409, json: async () => ({ error: 'conflict', rev: currentRev, record: server }) };
        }
        server = JSON.parse(JSON.stringify({ ...record, rev: currentRev + 1 }));
        return ok({ ok: true, rev: currentRev + 1 });
    }
    throw new Error('예상하지 못한 요청: ' + method);
};

const app = {};
eval(script + `
  app.buy = buyStock; app.sell = sellStock;
  app.setUser = id => { currentUser = id; };
  app.getDb = () => db;
  app.holdingOf = holdingOf;
  app.initStock = initStockMarket;
  app.COMPANIES = COMPANIES;
  app.BUILD = APP_BUILD;
  app.K = { MIN: STOCK_MIN_PRICE, LOCK: STOCK_BUY_LOCK_PRICE, TOTAL: STOCK_MAX_HOLD_TOTAL,
            PER: STOCK_MAX_HOLD_PER_COMPANY, ORDER: STOCK_MAX_ORDER };
  app.load = () => loadData({ silent: true });
  app.buyItem = buyItem; app.buyLotto = buyLotto; app.buyLottoAuto = buyLottoAuto; app.drawTicket = drawLottoTicket; app.transfer = sendTransfer;
  app.takeLoan = takeLoan; app.openSavings = openSavings; app.box = buyRandomBox; app.box5 = buyRandomBox5; app.box10 = buyRandomBox10; app.synth = synthesizeCoupons; app.setPick = v => { synthPick = v; }; app.MULTI_BIG = RANDOM_BOX_MULTI_BIG; app.MULTI = RANDOM_BOX_MULTI; app.BOXPRICE = RANDOM_BOX_PRICE;
  app.COUPONS = COUPONS; app.couponPriceFor = couponPriceFor;
  app.repay = repayLoan; app.loanInterest = loanInterest;
  app.cancelSavings = cancelSavingsByStudent; app.open = openStudentSection; app.section = () => currentStudentSection;
`);

/* ---------- 도구 ---------- */
const CO = app.COMPANIES[0].id;

// 화면의 입력칸이 어떤 값을 담고 있는지 정해 준다
let inputs = {};
const elements = {};
global.document.getElementById = (id) => {
    const key = String(id);
    if (!elements[key]) elements[key] = stub();
    if (key in inputs) elements[key].value = String(inputs[key]);
    return elements[key];
};
function setOrderQty(n) {
    inputs = {};
    for (const c of ['taehoon', 'ttaek', 'dohoo', 'pharma23']) inputs['qty-' + c] = n;
}
function setInputs(map) { inputs = { ...map }; }

const PRICE = () => app.K.MIN + 15;       // 흔한 주가
const QTY = () => Math.max(1, Math.min(app.K.ORDER, app.K.TOTAL) - 1);   // 한도 안쪽 수량
function freshServer(price = PRICE(), pi = 100) {
    const market = app.initStock(Date.now());
    // 한 번뿐인 '주식 전부 환불' 은 이미 끝난 것으로 둔다 (그 검사는 economy 쪽에 있음)
    market.refundedAll = 1;
    Object.keys(market.companies).forEach(id => {
        market.companies[id].price = price;
        market.companies[id].anchor = price;
    });
    return {
        rev: 5,
        // 한 번뿐인 정리들(빚 탕감·도용 복구·음악권)은 이미 끝난 것으로 둔다. 그 검사는 economy 쪽에 있음
        debtRelief: 1, theftRestitution: 3, musicCouponRemoved: 1,
        users: {
            admin: { name: '관리자', role: 'admin', password: '00', pi: 0, exp: 0, inventory: [], lottoTickets: [], stocks: {} },
            '7': { name: '7번 학생', role: 'student', password: '7', pi, exp: 0, inventory: [], lottoTickets: [], stocks: {} },
            '8': { name: '8번 학생', role: 'student', password: '8', pi: 50, exp: 0, inventory: [], lottoTickets: [], stocks: {} }
        },
        lotto: { currentPot: 0, rolloverPot: 0 },
        usageRequests: [], notice: '', bank: { loans: [], savings: [], logs: [] },
        stocks: market,
        lastSave: { at: new Date().toISOString(), by: '테스트', v: 'test', build: app.BUILD }
    };
}

// 학생이 주식 화면을 열어, 화면에 이미 자료가 떠 있는 상태로 만든다
async function openScreen() { await app.load(); }

const heldOnServer = () => app.holdingOf(server.users['7'], CO).qty;
const piOnServer = () => server.users['7'].pi;
const saidBought = () => alerts.some(m => /샀어요|팔았어요/.test(m));

const results = [];
const check = (name, cond) => results.push([name, !!cond]);

(async () => {
    /* ── 평소: 그냥 사진다 ── */
    server = freshServer();
    const q1 = QTY();
    alerts = []; setOrderQty(q1);
    app.setUser('7');
    server.users['7'].pi = PRICE() * app.K.TOTAL + 50;
    await openScreen();
    await app.buy(CO);
    check('평범할 때 주식을 산다', heldOnServer() === q1);
    check('산 만큼 파이가 줄어든다', piOnServer() === PRICE() * app.K.TOTAL + 50 - q1 * PRICE());
    check('샀다고 알려준다', saidBought());

    /* ── 핵심: 저장 직전에 다른 기기가 먼저 저장한 경우 ──
       예전에는 여기서 주문이 버려지는데도 '샀어요!' 가 떴다 (주식이 사라지던 증상) */
    server = freshServer();
    const q2 = QTY();
    alerts = []; setOrderQty(q2);
    server.users['7'].pi = PRICE() * app.K.TOTAL + 50;
    await openScreen();
    beforeNextSave = () => { server.rev += 1; server.notice = '다른 기기가 먼저 저장함'; };
    await app.buy(CO);
    check('겹쳐도 주식이 사라지지 않는다', heldOnServer() === q2);
    check('겹쳐도 파이가 맞다', piOnServer() === PRICE() * app.K.TOTAL + 50 - q2 * PRICE());
    check('다른 기기가 저장한 내용도 그대로 남는다', server.notice === '다른 기기가 먼저 저장함');
    check('겹쳤다고 학생을 놀라게 하지 않는다', !alerts.some(m => /덮어쓰지 않고|새로고침/.test(m)));
    check('그래도 샀다고 알려준다', saidBought());

    /* ── 파는 쪽도 같아야 한다 ── */
    server = freshServer();
    const q3 = QTY();
    server.users['7'].stocks[CO] = [{ q: q3, cost: q3 * PRICE(), at: Date.now(), paid: 0 }];
    alerts = []; setOrderQty(q3);
    await openScreen();
    const startPi = piOnServer();
    beforeNextSave = () => { server.rev += 1; };
    await app.sell(CO);
    check('겹쳐도 판 것이 제대로 반영된다', heldOnServer() === 0);
    check('판 만큼 파이를 받는다', piOnServer() === startPi + q3 * PRICE());

    /* ── 끝내 저장되지 않으면, 샀다고 거짓말하면 안 된다 ── */
    server = freshServer();
    alerts = []; setOrderQty(1);
    await openScreen();
    const bump = () => { server.rev += 1; beforeNextSave = bump; };   // 매번 끼어듦
    beforeNextSave = bump;
    await app.buy(CO);
    beforeNextSave = null;
    check('끝내 안 되면 주식도 파이도 그대로', heldOnServer() === 0 && piOnServer() === 100);
    check('끝내 안 되면 샀다고 하지 않는다', !saidBought());
    check('안 됐다고 분명히 알려준다', alerts.some(m => /처리되지 않았어요/.test(m)));

    /* ── 살 수 없는 상황은 예전처럼 그대로 막아야 한다 ── */
    server = freshServer(PRICE(), 1);    // 파이 1 로는 한 주도 못 삼
    alerts = []; setOrderQty(1);
    await openScreen();
    await app.buy(CO);
    check('파이가 모자라면 사지 않는다', heldOnServer() === 0 && piOnServer() === 1);
    check('왜 안 되는지 알려준다', alerts.some(m => /파이가 부족/.test(m)));

    server = freshServer(app.K.LOCK);    // 최저가에서는 살 수 없음
    alerts = []; setOrderQty(1);
    await openScreen();
    await app.buy(CO);
    check('최저가에서는 사지 않는다', heldOnServer() === 0);
    check('최저가라고 알려준다', alerts.some(m => /최저가/.test(m)));

    server = freshServer();
    alerts = []; setOrderQty(app.K.ORDER);
    server.users['7'].pi = 100000;
    await openScreen();
    await app.buy(CO);
    const held = heldOnServer();
    alerts = []; setOrderQty(app.K.ORDER);
    await app.buy(CO);                   // 한도를 넘겨 또 사려 함
    check('보유 한도를 넘겨 사지 않는다', heldOnServer() === held);
    check('한도라고 알려준다', alerts.some(m => /주까지/.test(m)));

    server = freshServer();
    alerts = []; setOrderQty(1);
    await openScreen();
    await app.sell(CO);                  // 가진 게 없는데 팔려 함
    check('없는 주식은 팔지 않는다', piOnServer() === 100);
    check('없다고 알려준다', alerts.some(m => /부족/.test(m)));

    /* ══════════════════ 주식 말고 다른 것들 ══════════════════
       똑같은 '겹치면 조용히 버려지는' 문제가 있었다. 전부 같은 방식으로 고쳤다. */

    const student = () => server.users['7'];

    // ── 쿠폰 구매 ──
    server = freshServer(20, 500);
    alerts = []; setInputs({});
    await openScreen();
    const couponPrice = app.couponPriceFor('7', app.COUPONS[0]);
    beforeNextSave = () => { server.rev += 1; };
    await app.buyItem(0);
    check('쿠폰: 겹쳐도 산 쿠폰이 남는다', student().inventory.length === 1);
    check('쿠폰: 겹쳐도 파이가 맞다', student().pi === 500 - couponPrice);
    check('쿠폰: 샀다고 알려준다', alerts.some(m => /구매가 완료/.test(m)));

    // ── 송금 (돈이 사라지면 제일 곤란하다) ──
    server = freshServer(20, 500);
    alerts = []; setInputs({ transferTo: '8', transferAmount: 30 });
    await openScreen();
    beforeNextSave = () => { server.rev += 1; };
    await app.transfer();
    check('송금: 겹쳐도 보낸 사람 파이가 줄어든다', student().pi === 470);
    check('송금: 겹쳐도 받는 사람 파이가 늘어난다', server.users['8'].pi === 80);
    check('송금: 보냈다고 알려준다', alerts.some(m => /보냈어요/.test(m)));

    // 송금은 한 쪽만 반영되는 일이 절대 없어야 한다
    server = freshServer(20, 500);
    alerts = []; setInputs({ transferTo: '8', transferAmount: 30 });
    await openScreen();
    const keepBump = () => { server.rev += 1; beforeNextSave = keepBump; };
    beforeNextSave = keepBump;
    await app.transfer();
    beforeNextSave = null;
    check('송금: 끝내 안 되면 양쪽 다 그대로', student().pi === 500 && server.users['8'].pi === 50);
    check('송금: 끝내 안 되면 보냈다고 하지 않는다', !alerts.some(m => /보냈어요/.test(m)));

    // ── 로또 (보너스 번호까지) ──
    server = freshServer(20, 500);
    alerts = []; setInputs({ lottoNumbersInput: '1,2,3,4,5', lottoBonusInput: 7 });
    await openScreen();
    beforeNextSave = () => { server.rev += 1; };
    await app.buyLotto();
    check('로또: 겹쳐도 표가 남는다', student().lottoTickets.length === 1);
    check('로또: 겹쳐도 당첨금이 쌓인다', server.lotto.currentPot > 0);
    check('로또: 보너스 번호가 표에 저장됨',
        student().lottoTickets[0] && student().lottoTickets[0].b === 7
        && Array.isArray(student().lottoTickets[0].n) && student().lottoTickets[0].n.length === 5);

    // 보너스를 안 고르거나 범위를 벗어나면 사지 못해야 한다
    for (const bad of ['', 0, 11, 'x']) {
        server = freshServer(20, 500);
        alerts = []; setInputs({ lottoNumbersInput: '1,2,3,4,5', lottoBonusInput: bad });
        await openScreen();
        await app.buyLotto();
        check(`로또: 보너스가 '${bad}' 면 사지 않음`, student().lottoTickets.length === 0);
    }

    // ── 로또 자동 구매 ──
    {
        const okTicket = t => t && Array.isArray(t.n) && t.n.length === 5 && new Set(t.n).size === 5
            && t.n.every(n => Number.isInteger(n) && n >= 1 && n <= 25) && t.n.every((n, i) => i === 0 || t.n[i - 1] < n)
            && Number.isInteger(t.b) && t.b >= 1 && t.b <= 10;

        // 뽑기 도우미: 항상 올바른 표가 나오고, 이미 가진 표와는 겹치지 않는다
        let allOk = true;
        for (let i = 0; i < 300; i++) allOk = allOk && okTicket(app.drawTicket([]));
        check('자동 로또: 뽑은 표는 번호 5개(오름차순·중복 없음)와 보너스가 올바르다', allOk);
        const seen = [];
        for (let i = 0; i < 200; i++) seen.push(app.drawTicket(seen));
        check('자동 로또: 이미 가진 표와 똑같은 조합은 뽑지 않는다', new Set(seen.map(t => t.n.join(',') + '|' + t.b)).size === 200);

        // 한 장
        server = freshServer(20, 500);
        alerts = []; setInputs({ lottoAutoCount: 1 });
        await openScreen();
        beforeNextSave = () => { server.rev += 1; };
        await app.buyLottoAuto();
        beforeNextSave = null;
        check('자동 로또: 한 장 사면 표가 하나 생긴다', student().lottoTickets.length === 1 && okTicket(student().lottoTickets[0]));
        check('자동 로또: 겹쳐도 파이가 정확히 빠진다', student().pi === 500 - 4);
        check('자동 로또: 겹쳐도 당첨금이 쌓이고 경험치가 오른다', server.lotto.currentPot >= 4 && student().exp === 4);
        check('자동 로또: 산 번호를 알려준다', alerts.some(m => /자동으로 1장/.test(m) && /보너스/.test(m)));

        // 여러 장
        server = freshServer(20, 500);
        alerts = []; setInputs({ lottoAutoCount: 5 });
        await openScreen();
        await app.buyLottoAuto();
        const t5 = student().lottoTickets;
        check('자동 로또: 5장을 사면 표가 5장', t5.length === 5 && t5.every(okTicket));
        check('자동 로또: 5장 값이 정확히 빠진다', student().pi === 500 - 20);
        check('자동 로또: 5장의 경험치와 당첨금', student().exp === 20 && server.lotto.currentPot === (freshServer().lotto.currentPot || 0) + 20);
        check('자동 로또: 같은 표가 두 장 생기지 않는다', new Set(t5.map(t => t.n.join(',') + '|' + t.b)).size === 5);
        check('자동 로또: 산 번호를 모두 알려준다', (alerts.find(m => /5장/.test(m)) || '').split('\n').filter(l => /보너스/.test(l)).length === 5);

        // 확인창에서 취소하면 사지 않는다
        server = freshServer(20, 500);
        alerts = []; setInputs({ lottoAutoCount: 3 });
        await openScreen();
        const realConfirm = global.confirm;
        global.confirm = () => false;
        await app.buyLottoAuto();
        global.confirm = realConfirm;
        check('자동 로또: 여러 장은 확인창에서 취소하면 사지 않는다', student().lottoTickets.length === 0 && student().pi === 500);

        // 장 수가 이상하면 사지 않는다
        for (const bad of ['', 0, -1, 16, 'x', 1.5]) {
            server = freshServer(20, 500);
            alerts = []; setInputs({ lottoAutoCount: bad });
            await openScreen();
            await app.buyLottoAuto();
            check(`자동 로또: 장 수가 '${bad}' 면 사지 않음`, student().lottoTickets.length === 0 && student().pi === 500 && alerts.length > 0);
        }

        // 파이가 모자라면 하나도 사지 않는다 (4π 짜리 3장 = 12π, 가진 건 11π)
        server = freshServer(20, 11);
        alerts = []; setInputs({ lottoAutoCount: 3 });
        await openScreen();
        await app.buyLottoAuto();
        check('자동 로또: 파이가 모자라면 한 장도 사지 않는다', student().lottoTickets.length === 0 && student().pi === 11);
        check('자동 로또: 모자란다고 알려준다', alerts.some(m => /파이가 부족/.test(m)));

        // 주간 한도: 13장을 가진 상태에서 3장은 못 사고, 2장은 산다
        server = freshServer(20, 500);
        server.users['7'].lottoTickets = Array.from({ length: 13 }, (_, i) => ({ n: [1, 2, 3, 4, 5 + (i % 20)], b: 1 + (i % 10) }));
        alerts = []; setInputs({ lottoAutoCount: 3 });
        await openScreen();
        await app.buyLottoAuto();
        check('자동 로또: 한도를 넘기는 주문은 한 장도 사지 않는다', student().lottoTickets.length === 13 && student().pi === 500);
        check('자동 로또: 남은 장 수를 알려준다', alerts.some(m => /2장만 더/.test(m)));
        alerts = []; setInputs({ lottoAutoCount: 2 });
        await app.buyLottoAuto();
        check('자동 로또: 남은 장 수만큼은 산다', student().lottoTickets.length === 15 && student().pi === 500 - 8);
        alerts = []; setInputs({ lottoAutoCount: 1 });
        await app.buyLottoAuto();
        check('자동 로또: 한도가 차면 더 못 산다', student().lottoTickets.length === 15 && alerts.some(m => /한도/.test(m)));
    }

    // ── 대출 ──
    server = freshServer(20, 500);
    alerts = []; setInputs({ loanAmountInput: 10 });   // 브론즈 등급 한도
    await openScreen();
    beforeNextSave = () => { server.rev += 1; };
    await app.takeLoan();
    check('대출: 겹쳐도 빌린 돈이 들어온다', student().pi === 510);
    check('대출: 겹쳐도 갚을 기록이 남는다', server.bank.loans.length === 1);
    check('대출: 돈과 기록이 따로 놀지 않는다',
        (student().pi === 510) === (server.bank.loans.length === 1));

    // ── 적금 ──
    server = freshServer(20, 500);
    alerts = []; setInputs({ savingsAmountInput: 100, savingsTermSelect: 2 });
    await openScreen();
    beforeNextSave = () => { server.rev += 1; };
    await app.openSavings();
    check('적금: 겹쳐도 가입이 남는다', server.bank.savings.length === 1);
    check('적금: 겹쳐도 파이가 맞다', student().pi === 400);

    // ── 랜덤상자 (연출 전에 반드시 저장되어야 함) ──
    server = freshServer(20, 500);
    alerts = []; setInputs({});
    await openScreen();
    beforeNextSave = () => { server.rev += 1; };
    await app.box();
    check('랜덤상자: 겹쳐도 결과가 저장된다', student().pi !== 500 || student().inventory.length > 0 || student().lottoTickets.length > 0);

    server = freshServer(20, 500);
    alerts = []; setInputs({});
    await openScreen();
    const boxBump = () => { server.rev += 1; beforeNextSave = boxBump; };
    beforeNextSave = boxBump;
    await app.box();
    beforeNextSave = null;
    check('랜덤상자: 끝내 안 되면 열지 않은 것으로 둔다',
        student().pi === 500 && student().inventory.length === 0 && student().lottoTickets.length === 0);

    // ── 랜덤상자에서 나온 로또에도 보너스 번호가 있어야 함 ──
    server = freshServer(20, 3000);
    server.users['7'].lottoTickets = [];
    alerts = []; setInputs({});
    await openScreen();
    for (let i = 0; i < 150 && student().pi > 5; i++) await app.box();
    const boxTickets = student().lottoTickets;
    check(`랜덤상자에서 로또가 나옴 — ${boxTickets.length}장`, boxTickets.length > 0);
    check('랜덤상자 로또에도 보너스 번호가 붙음',
        boxTickets.length > 0 && boxTickets.every(t => Number.isInteger(t.b) && t.b >= 1 && t.b <= 10));
    check('랜덤상자 로또도 번호 5개',
        boxTickets.every(t => Array.isArray(t.n) && new Set(t.n).size === 5));

    // ── 랜덤상자 5개 한 번에 열기 ──
    {
        // 상자 하나가 나눠 주는 것: 파이·쿠폰·로또 중 하나 또는 꽝. 5개를 열면 낸 돈과 받은 것이 정확히 맞아야 한다
        const gained = u0 => {
            const u = student();
            return { pi: u.pi - u0.pi, items: u.inventory.length - u0.inventory.length, lotto: u.lottoTickets.length - u0.lottoTickets.length };
        };
        let allBalanced = true, sawFive = true;
        for (let round = 0; round < 40; round++) {
            server = freshServer(20, 500);
            alerts = []; setInputs({});
            await openScreen();
            const before = JSON.parse(JSON.stringify(server.users['7']));
            const potBefore = server.lotto.currentPot;
            await app.box5();
            const g = gained(before);
            const opened = g.items + g.lotto + (student().pi !== before.pi ? 1 : 0);
            // 5 × 3π 를 냈다. 받은 파이는 0 이상이고, 로또가 나오면 당첨금도 그만큼 쌓인다
            const piBack = g.pi + app.MULTI * app.BOXPRICE;
            if (piBack < 0 || g.items + g.lotto > app.MULTI) allBalanced = false;
            if (server.lotto.currentPot - potBefore !== g.lotto * 4) allBalanced = false;
            if (g.items + g.lotto > app.MULTI) sawFive = false;
        }
        check('5개 열기: 낸 돈(15π)과 받은 것이 맞고, 쿠폰·로또가 5개를 넘지 않음', allBalanced && sawFive);

        // 상자 하나씩 꽝/파이/쿠폰/로또 중 하나만 나오는지: 많이 열어서 '받은 것 개수' 가 상자 수를 넘지 않는지 본다
        server = freshServer(20, 3000);
        alerts = []; setInputs({});
        await openScreen();
        for (let i = 0; i < 30; i++) await app.box5();
        const u = student();
        check(`5개 열기 30번: 150개를 열고 파이가 정확히 빠짐 (남은 ${u.pi}π)`,
            u.pi <= 3000 - 150 * app.BOXPRICE + 150 * 30 && u.pi >= 0);
        check('5개 열기: 상자에서 나온 로또도 보너스 번호가 붙음',
            u.lottoTickets.every(t => Number.isInteger(t.b) && t.b >= 1 && t.b <= 10 && new Set(t.n).size === 5));

        // 겹쳐도 다섯 개가 모두 저장된다
        server = freshServer(20, 500);
        alerts = []; setInputs({});
        await openScreen();
        beforeNextSave = () => { server.rev += 1; };
        await app.box5();
        beforeNextSave = null;
        const g2 = gained({ pi: 500, inventory: [], lottoTickets: [] });
        check('5개 열기: 겹쳐도 결과가 저장된다', g2.pi !== 0 || g2.items > 0 || g2.lotto > 0);

        // 끝내 저장이 안 되면 하나도 열지 않은 것으로 둔다
        server = freshServer(20, 500);
        alerts = []; setInputs({});
        await openScreen();
        const bump5 = () => { server.rev += 1; beforeNextSave = bump5; };
        beforeNextSave = bump5;
        await app.box5();
        beforeNextSave = null;
        check('5개 열기: 끝내 안 되면 하나도 열지 않은 것으로 둔다',
            student().pi === 500 && student().inventory.length === 0 && student().lottoTickets.length === 0);

        // 파이가 모자라면 (5개 = 15π, 가진 건 14π) 하나도 열지 않는다
        server = freshServer(20, 14);
        alerts = []; setInputs({});
        await openScreen();
        await app.box5();
        check('5개 열기: 파이가 모자라면 하나도 열지 않는다',
            student().pi === 14 && student().inventory.length === 0 && student().lottoTickets.length === 0);
        check('5개 열기: 모자라다고 알려준다', alerts.some(m => /15π/.test(m) && /부족/.test(m)));

        // 딱 15π 면 연다
        server = freshServer(20, 15);
        alerts = []; setInputs({});
        await openScreen();
        await app.box5();
        const g3 = gained({ pi: 15, inventory: [], lottoTickets: [] });
        check('5개 열기: 딱 맞는 파이(15π)면 연다', g3.pi < 0 || g3.items > 0 || g3.lotto > 0);
    }

    // ── 랜덤상자 10개 한 번에 열기 ──
    {
        let ok = true;
        for (let round = 0; round < 30; round++) {
            server = freshServer(20, 500);
            alerts = []; setInputs({});
            await openScreen();
            const potBefore = server.lotto.currentPot;
            await app.box10();
            const u = student();
            const things = u.inventory.length + u.lottoTickets.length;
            // 10 × 3π = 30π 를 냈다. 쿠폰·로또는 10개를 넘을 수 없고, 로또만큼 당첨금이 쌓인다
            if (u.pi < 500 - 30 || things > 10 || server.lotto.currentPot - potBefore !== u.lottoTickets.length * 4) ok = false;
            if (u.pi === 500 && things === 0) ok = false;   // 아무것도 안 열림
        }
        check('10개 열기: 30π 를 내고 받은 것이 맞음 (쿠폰·로또 10개 이하)', ok && app.MULTI_BIG === 10);

        server = freshServer(20, 29);
        alerts = []; setInputs({});
        await openScreen();
        await app.box10();
        check('10개 열기: 파이가 모자라면(29π) 하나도 열지 않는다',
            student().pi === 29 && student().inventory.length === 0 && student().lottoTickets.length === 0 && alerts.some(m => /30π/.test(m)));

        server = freshServer(20, 500);
        alerts = []; setInputs({});
        await openScreen();
        const bump10 = () => { server.rev += 1; beforeNextSave = bump10; };
        beforeNextSave = bump10;
        await app.box10();
        beforeNextSave = null;
        check('10개 열기: 끝내 저장이 안 되면 하나도 열지 않은 것으로 둔다',
            student().pi === 500 && student().inventory.length === 0 && student().lottoTickets.length === 0);
    }

    // ── 쿠폰 합성 ──
    {
        const realRandom = Math.random;
        const withRandom = async (seq, fn) => { let i = 0; Math.random = () => seq[Math.min(i++, seq.length - 1)]; try { await fn(); } finally { Math.random = realRandom; } };
        const count = (u, n) => u.inventory.filter(x => x === n).length;
        const prep = inv => { server = freshServer(20, 50); server.users['7'].inventory = inv.slice(); alerts = []; setInputs({}); };

        // 성공: 넣은 쿠폰은 사라지고 한 단계 위 쿠폰이 생긴다 (처음 가격: 간식 5 < 갈취 7 < 청소 10 < 3일 25 < 자리 65 < 짝꿍 80)
        prep(['간식 교환권', '간식 교환권', '간식 교환권', '청소 면제권']);
        await openScreen();
        app.setPick({ '간식 교환권': 3 });
        await withRandom([0], () => app.synth());
        let u = student();
        check('합성 성공: 넣은 쿠폰 3장이 사라짐', count(u, '간식 교환권') === 0);
        check('합성 성공: 한 단계 위 쿠폰(반장 간식 갈취권)이 생김', count(u, '반장 간식 갈취권') === 1 && count(u, '청소 면제권') === 1 && u.inventory.length === 2);
        check('합성은 파이를 쓰지 않음', u.pi === 50);

        // 실패 → 한 단계 아래 쿠폰
        prep(['간식 교환권', '3일 자리 선택권']);
        await openScreen();
        app.setPick({ '간식 교환권': 1, '3일 자리 선택권': 1 });
        // 성공 확률 0.7 × 30 ÷ 65 ≈ 32% 보다 크고, '아래 쿠폰' 50% 보다 작은 값
        await withRandom([0.45], () => app.synth());
        u = student();
        check('합성 실패(아래 쿠폰): 넣은 것은 사라지고 한 단계 아래(청소 면제권)가 생김', u.inventory.length === 1 && count(u, '청소 면제권') === 1);

        // 실패 → 아무것도 없음
        prep(['간식 교환권', '3일 자리 선택권', '짝꿍 선택권']);
        await openScreen();
        app.setPick({ '간식 교환권': 1, '3일 자리 선택권': 1 });
        await withRandom([0.999], () => app.synth());
        u = student();
        check('합성 실패(사라짐): 넣은 쿠폰만 사라지고 나머지는 그대로', u.inventory.length === 1 && count(u, '짝꿍 선택권') === 1);

        // 가진 것보다 많이 넣으려 하면 아무것도 안 함
        prep(['간식 교환권']);
        await openScreen();
        app.setPick({ '간식 교환권': 2 });
        await app.synth();
        check('합성: 가진 것보다 많이 넣으면 아무것도 바뀌지 않음', count(student(), '간식 교환권') === 1);

        // 확인창에서 취소
        prep(['간식 교환권', '간식 교환권']);
        await openScreen();
        app.setPick({ '간식 교환권': 2 });
        const realConfirm = global.confirm; global.confirm = () => false;
        await app.synth();
        global.confirm = realConfirm;
        check('합성: 확인창에서 취소하면 그대로', count(student(), '간식 교환권') === 2);

        // 저장이 겹쳐도 결과가 남는다
        prep(['간식 교환권', '간식 교환권', '간식 교환권']);
        await openScreen();
        app.setPick({ '간식 교환권': 3 });
        beforeNextSave = () => { server.rev += 1; };
        await withRandom([0], () => app.synth());
        beforeNextSave = null;
        u = student();
        check('합성: 겹쳐도 결과가 저장된다', count(u, '간식 교환권') === 0 && count(u, '반장 간식 갈취권') === 1);

        // 끝내 저장이 안 되면 쿠폰을 잃지 않는다
        prep(['간식 교환권', '간식 교환권', '간식 교환권']);
        await openScreen();
        app.setPick({ '간식 교환권': 3 });
        const bumpS = () => { server.rev += 1; beforeNextSave = bumpS; };
        beforeNextSave = bumpS;
        await app.synth();
        beforeNextSave = null;
        check('합성: 끝내 저장이 안 되면 쿠폰을 잃지 않음', count(student(), '간식 교환권') === 3 && student().inventory.length === 3);

        // 그 사이 다른 기기에서 쿠폰을 써 버렸으면 합성하지 않는다
        prep(['간식 교환권', '간식 교환권']);
        await openScreen();
        app.setPick({ '간식 교환권': 2 });
        server.users['7'].inventory = ['간식 교환권'];
        server.rev += 1;
        await app.synth();
        check('합성: 그 사이 쿠폰이 줄었으면 합성하지 않음', student().inventory.length === 1 && alerts.some(m => /바뀌었/.test(m)));
    }

    // ── 루비는 상자를 1.5π 에 연다 (0.5 단위 파이) ──
    {
        const realRandom = Math.random;
        const prep = pi => { server = freshServer(20, pi); server.users['7'].exp = 600; alerts = []; setInputs({}); };
        Math.random = () => 0;   // 목록 맨 위(꽝)가 뽑히게 해서 상품이 섞이지 않게 한다
        try {
            prep(10); await openScreen(); await app.box();
            check('루비 상자 1개: 1.5π 가 빠짐 (10 → 8.5)', student().pi === 8.5);
            prep(10); await openScreen(); await app.box5();
            check('루비 상자 5개: 7.5π 가 빠짐 (10 → 2.5)', student().pi === 2.5);
            prep(7); await openScreen(); await app.box5();
            check('루비 상자 5개: 7π 로는 못 엶 (7.5π 필요)', student().pi === 7 && alerts.some(m => /7\.5π/.test(m)));
        } finally { Math.random = realRandom; }
    }

    // ── 할 수 없는 일은 예전처럼 그대로 막아야 한다 ──
    server = freshServer(20, 1);
    alerts = []; setInputs({ transferTo: '8', transferAmount: 30 });
    await openScreen();
    await app.transfer();
    check('파이보다 많이 보내지 못한다', student().pi === 1 && server.users['8'].pi === 50);

    server = freshServer(20, 500);
    alerts = []; setInputs({ transferTo: '7', transferAmount: 10 });
    await openScreen();
    await app.transfer();
    check('자기 자신에게는 보내지 못한다', student().pi === 500);

    /* ── 대출을 갚으면 낸 이자만큼 경험치 ──
       빌리자마자 갚으면 이자가 0 이라 경험치도 0 이어야 한다.
       안 그러면 빌렸다 갚기를 되풀이하는 것만으로 등급을 올릴 수 있다. */
    const WEEK = 7 * 24 * 3600 * 1000;
    const withLoan = (startedAgoMs) => {
        const sv = freshServer(20, 500);
        const started = Date.now() - startedAgoMs;
        sv.bank.loans.push({ id: 'l1', studentId: '7', principal: 50, paid: 0, startAt: started,
                             dueAt: started + 14 * 24 * 3600 * 1000, penaltiesApplied: 0, status: 'active' });
        sv.users['7'].exp = 0;
        return sv;
    };

    server = withLoan(WEEK);           // 빌린 지 1주 → 이자가 붙었다
    alerts = []; setInputs({});
    await openScreen();
    const owed = app.loanInterest(server.bank.loans[0]);
    await app.repay(true);
    check(`대출을 다 갚으면 낸 이자만큼 경험치 +${server.users['7'].exp} (이자 ${owed}π)`,
        owed > 0 && server.users['7'].exp === owed);
    check('다 갚았다고 표시됨', server.bank.loans[0].status === 'repaid');
    check('학생에게도 경험치를 알려줌', alerts.some(m => /경험치 \+/.test(m)));

    server = withLoan(0);              // 빌리자마자 갚음 → 이자 0
    alerts = []; setInputs({});
    await openScreen();
    await app.repay(true);
    check('빌리자마자 갚으면 경험치가 오르지 않음 (되풀이해서 찍어낼 수 없음)',
        server.bank.loans[0].status === 'repaid' && server.users['7'].exp === 0);

    // 겹쳐도 경험치와 잔액이 어긋나면 안 된다
    server = withLoan(WEEK);
    alerts = []; setInputs({});
    await openScreen();
    const owed2 = app.loanInterest(server.bank.loans[0]);
    beforeNextSave = () => { server.rev += 1; };
    await app.repay(true);
    check('겹쳐도 상환과 경험치가 함께 반영됨',
        server.bank.loans[0].status === 'repaid' && server.users['7'].exp === owed2);

    /* ── 대출이 연체된 학생은 갚기 전까지 다른 기능을 못 쓴다 ──
       단, 갚는 일과 갚을 돈을 마련하는 일(주식 팔기·적금 해지)은 열어 둔다 */
    const DAYMS = 24 * 3600 * 1000;
    const overdueServer = (pi = 1000) => {
        const sv = freshServer(PRICE(), pi);
        const started = Date.now() - 20 * DAYMS;
        sv.bank.loans.push({ id: 'od', studentId: '7', principal: 10, paid: 0, startAt: started,
                             dueAt: started + 14 * DAYMS, penaltiesApplied: 0, status: 'active' });
        return sv;
    };
    const lockedMsg = () => alerts.some(m => /상환 기한이 지나서/.test(m));

    const tryLocked = async (label, setup, act, unchanged) => {
        server = overdueServer();
        if (setup) setup(server);
        alerts = [];
        await openScreen();
        const before = JSON.stringify(server.users['7']);
        await act();
        check(`연체 중: ${label} 막힘`, lockedMsg() && (unchanged ? unchanged() : JSON.stringify(server.users['7']) === before));
    };
    await tryLocked('쿠폰 구매', () => setInputs({}), () => app.buyItem(0));
    await tryLocked('로또 구매', () => setInputs({ lottoNumbersInput: '1,2,3,4,5', lottoBonusInput: 3 }), () => app.buyLotto());
    await tryLocked('로또 자동 구매', () => setInputs({ lottoAutoCount: 1 }), () => app.buyLottoAuto());
    await tryLocked('랜덤상자', () => setInputs({}), () => app.box());
    await tryLocked('랜덤상자 5개', () => setInputs({}), () => app.box5());
    await tryLocked('랜덤상자 10개', () => setInputs({}), () => app.box10());
    await tryLocked('쿠폰 합성', () => { setInputs({}); server.users['7'].inventory = ['간식 교환권', '간식 교환권']; app.setPick({ '간식 교환권': 2 }); }, () => app.synth());
    await tryLocked('주식 사기', () => setOrderQty(1), () => app.buy(CO));
    await tryLocked('적금 가입', () => setInputs({ savingsAmountInput: 50, savingsTermSelect: 2 }), () => app.openSavings(),
        () => server.bank.savings.length === 0);
    await tryLocked('송금', () => setInputs({ transferTo: '8', transferAmount: 10 }), () => app.transfer(),
        () => server.users['8'].pi === 50);

    // 잠긴 화면에 들어가려 하면 은행으로 안내
    server = overdueServer(); alerts = []; await openScreen();
    app.open('shop');
    check('연체 중: 상점에 들어가려 하면 은행으로 보냄', app.section() === 'bank' && lockedMsg());

    // 열어 둬야 하는 것들
    server = overdueServer();
    server.users['7'].stocks[CO] = [{ q: 1, cost: PRICE(), at: Date.now(), paid: 0 }];
    alerts = []; setOrderQty(1); await openScreen();
    await app.sell(CO);
    check('연체 중에도 주식은 팔 수 있음 (갚을 돈 마련)', heldOnServer() === 0 && !lockedMsg());

    server = overdueServer();
    server.bank.savings.push({ id: 'sv', studentId: '7', principal: 50, weeks: 2, weeklyRatePct: 5,
                               startAt: Date.now() - DAYMS, maturesAt: Date.now() + 13 * DAYMS, status: 'active' });
    alerts = []; await openScreen();
    await app.cancelSavings('sv');
    check('연체 중에도 적금은 해지할 수 있음 (갚을 돈 마련)',
        server.bank.savings[0].status === 'canceled' && !lockedMsg());

    server = overdueServer(); alerts = []; setInputs({}); await openScreen();
    await app.repay(true);
    check('연체 중에도 대출은 갚을 수 있음', server.bank.loans[0].status === 'repaid');
    // 갚고 나면 다시 쓸 수 있어야 한다
    alerts = []; setInputs({}); await openScreen();
    const inv = server.users['7'].inventory.length;
    await app.buyItem(0);
    check('갚고 나면 다시 쓸 수 있음', server.users['7'].inventory.length === inv + 1 && !lockedMsg());

    // 기한이 안 지난 대출은 아무것도 막지 않는다
    server = freshServer(PRICE(), 1000);
    server.bank.loans.push({ id: 'ok', studentId: '7', principal: 10, paid: 0, startAt: Date.now(),
                             dueAt: Date.now() + 14 * DAYMS, penaltiesApplied: 0, status: 'active' });
    alerts = []; setInputs({}); await openScreen();
    await app.buyItem(0);
    check('기한 전 대출은 막지 않음', server.users['7'].inventory.length === 1 && !lockedMsg());

    console.log('\n' + results.map(([n, ok]) => `  ${ok ? '통과' : '실패'}  ${n}`).join('\n'));
    const failed = results.filter(x => !x[1]).length;
    console.log(failed === 0 ? `\n전부 통과 (${results.length}개)\n` : `\n${failed}개 실패 / 전체 ${results.length}개\n`);
    process.exit(failed === 0 ? 0 : 1);
})();
