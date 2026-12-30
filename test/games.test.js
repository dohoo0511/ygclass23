/*
 * 미니게임 랭킹 서버 테스트
 * 실행:  node test/games.test.js   (Node 22.5 이상. 진짜 SQLite 로 문장까지 확인)
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'functions', 'api', 'data.js'), 'utf8');
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'yggame-')), 'data.mjs');
fs.writeFileSync(tmp, SRC.replace(/const SITE_ACCESS = "\w+";/, 'const SITE_ACCESS = "open";'));

// D1 처럼 쓰는 진짜 SQLite. ?1 ?2 를 나온 차례대로 풀어서 넣는다
function realD1() {
    const db = new DatabaseSync(':memory:');
    return {
        prepare(sql) {
            let args = [];
            const order = [];
            const text = sql.replace(/\?(\d+)/g, (_, n) => { order.push(n - 1); return '?'; });
            const values = () => (order.length ? order.map(i => args[i]) : args);
            const st = {
                bind(...a) { args = a; return st; },
                async run() { const r = db.prepare(text).run(...values()); return { meta: { changes: Number(r.changes) } }; },
                async first() { return db.prepare(text).get(...values()) || null; },
                async all() { return { results: db.prepare(text).all(...values()) }; }
            };
            return st;
        }
    };
}

const results = [];
const check = (name, ok) => results.push([name, !!ok]);

/* 계단 오르기: 동시에 누른 키 (games.js 를 그대로 불러옴) */
{
    global.window = global;
    global.document = { getElementById: () => null };
    (0, eval)(fs.readFileSync(path.join(__dirname, '..', 'games.js'), 'utf8'));
    const real = Math.random;
    // 앞 네 칸은 오른쪽, 그다음부터 두 칸마다 방향이 바뀌는 계단 → 필요한 키: 오르기 4번, 그 뒤 (바꾸기, 오르기) 반복
    const climbed = () => {
        let n = 0;
        Math.random = () => (n++ % 2 === 0 ? 0.1 : 0.9);
        const g = global.__games.make.stairs();
        for (let i = 0; i < 4; i++) g.input(1);
        return g;
    };
    const wait = (g, sec) => { for (let t = 0; t < sec; t += 1 / 60) g.update(1 / 60); };
    let g = climbed();
    check('계단: 오르기 네 번을 한꺼번에 눌러도 네 칸', g.score === 4);
    g.input(0); g.input(1);
    check('계단: 바꾸기+오르기를 동시에 → 두 칸', g.score === 6);
    g = climbed();
    g.input(1); g.update(1 / 60); g.input(0);
    wait(g, 0.3);
    check('계단: 동시에 눌렀는데 순서가 뒤집혀 들어와도 두 칸, 안 떨어짐', g.score === 6 && !g.over);
    g = climbed();
    g.input(1); g.input(1); g.input(0); g.input(0);
    check('계단: 네 키를 한꺼번에 눌러도 모두 입력', g.score === 8);
    g = climbed();
    g.input(1);
    wait(g, 1);
    check('계단: 틀린 키만 누르면 떨어짐', g.over && g.score === 4);
    g = climbed();
    g.input(1); wait(g, 0.1); g.input(0); wait(g, 1);
    check('계단: 늦게 고쳐 누르면 소용없음', g.over && g.score === 4);
    g = climbed();
    for (let i = 0; i < 20 && !g.over; i++) { g.input(0); g.input(0); wait(g, 0.12); }
    check('계단: 아무 키나 마구 눌러서는 못 오름', g.over);
    Math.random = real;

    /* 대결: 같은 번호(seed)면 같은 계단 */
    const climb = seed => { const g = global.__games.make.stairs(false, seed); let p = ''; for (let i = 0; i < 60; i++) p += g.auto(); return p + g.score; };
    check('대결: 같은 번호면 같은 계단, 다르면 다른 계단', climb(7) === climb(7) && climb(7) !== climb(8) && climb(7).endsWith('60'));

    /* 스킨 */
    const S = global.__games.skins;
    check('스킨: 번호가 겹치지 않고 가격이 있음', new Set(S.list.map(x => x.id)).size === S.list.length && S.list.every(x => x.id === 'basic' ? x.price === 0 : Number.isInteger(x.price) && x.price > 0));
    global.db = { users: { 1: { skin: 'king', skins: ['king'] }, 2: { skin: 'king' }, 3: { skin: 'x', skins: ['x'] }, 4: {} } };
    check('스킨: 산 것만 입을 수 있고, 모르는 것은 기본', S.wornBy('1') === 'king' && S.wornBy('2') === 'basic' && S.wornBy('3') === 'basic' && S.wornBy('4') === 'basic' && S.wornBy('9') === 'basic');

    /* 키 설정 */
    const box = {};
    global.localStorage = { getItem: k => (k in box ? box[k] : null), setItem: (k, v) => { box[k] = v; } };
    global.currentUser = '1';
    const K = global.__games.keys;
    let keys = K.loadKeys();
    check('키: 처음 키는 J·I·O / E·F', K.actionOf(keys, 'stairs', 'KeyO') === 'climb' && K.actionOf(keys, 'stairs', 'KeyF') === 'turn' && !K.actionOf(keys, 'stairs', 'Space'));
    check('키: 새 키를 더할 수 있음', K.addKey(keys, 'climb', 'KeyL') === '' && K.actionOf(keys, 'stairs', 'KeyL') === 'climb');
    check('키: 같은 게임의 다른 동작이 쓰던 키는 옮겨 옴', K.addKey(keys, 'climb', 'KeyF') === '' && K.actionOf(keys, 'stairs', 'KeyF') === 'climb' && keys.turn.join() === 'KeyE');
    check('키: 다른 동작의 하나뿐인 키는 못 가져옴', K.addKey(keys, 'turn', 'KeyJ') === '' && K.addKey(keys, 'left', 'ArrowRight') !== '' && keys.right.length === 1);
    check('키: 게임이 다르면 같은 키를 써도 됨', K.addKey(keys, 'tap', 'KeyE') === '' && K.actionOf(keys, 'fly', 'KeyE') === 'tap' && K.actionOf(keys, 'stairs', 'KeyE') === 'turn');
    check('키: Esc·Tab·Shift·F5 는 못 씀', ['Escape', 'Tab', 'ShiftLeft', 'F5', '', '<b>'].every(c => K.addKey(keys, 'tap', c) !== ''));
    K.saveKeys(keys);
    check('키: 저장하면 다음에도 그대로', JSON.stringify(K.loadKeys()) === JSON.stringify(keys));
    global.currentUser = '2';
    check('키: 다른 계정에는 영향 없음', K.loadKeys().climb.join() === 'KeyJ,KeyI,KeyO');
    for (const bad of ['{', 'null', '{"climb":[]}', '{"climb":["KeyA"],"turn":["KeyA"]}', '{"climb":"x","turn":[1]}']) {
        box.ygclass23_game_keys_2 = bad;
        const k = K.loadKeys();
        check(`키: 망가진 설정(${bad})이면 처음 키로`, k.climb.length === 3 && k.turn.length === 2 && k.tap.length === 2);
    }
    check('키: 한글만 알려주는 기기에서도 같은 자리', K.codeOf({ code: '', key: 'ㅓ' }) === 'KeyJ' && K.codeOf({ code: 'KeyJ', key: 'ㅓ' }) === 'KeyJ' && K.codeOf({ key: ' ' }) === 'Space');
    delete global.localStorage;
}

(async () => {
    const mod = await import('file://' + tmp);
    const DAY = 86400000;
    let now = Date.UTC(2027, 0, 4, 3);
    mod.__setGameClockForTest(() => now);
    const env = { DB: realD1() };
    const call = async (method, query, body, id, pw) => {
        const headers = { 'Content-Type': 'application/json' };
        if (id) { headers['X-Login-Id'] = id; headers['X-Login-Key'] = pw || 'pw' + id; headers['X-Account'] = id; }
        const res = await mod.onRequest({ env, request: new Request('https://x.dev/api/data' + query, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) }) });
        return { status: res.status, body: await res.json() };
    };
    const student = (id) => ({ name: `${id}번 학생`, role: 'student', password: 'pw' + id, pi: 10, notices: [] });
    const users = { admin: { name: '관리자', role: 'admin', password: 'pwadmin', pi: 0 }, mn1: { name: '매니저', role: 'manager', password: 'pwmn1', pi: 0 } };
    for (let i = 1; i <= 6; i++) users[i] = student(i);
    const BUILD = Number(SRC.match(/MIN_CLIENT_BUILD = (\d+)/)[1]);
    await call('PUT', '', { baseRev: 0, record: { users, bank: { loans: [], savings: [], logs: [] }, lastSave: { build: BUILD } } });
    const play = async (id, game, score, sec) => {
        const s = await call('POST', '?game=start', { game }, id);
        now += sec * 1000;
        return call('POST', '?game=submit', { token: s.body.token, score }, id);
    };
    const pi = async id => (await call('GET', '', null, 'admin')).body.record.users[id].pi;

    let r = await call('GET', '?game=ranks');
    check('로그인 없이는 랭킹을 못 봄', r.status === 401);
    r = await call('GET', '?game=ranks', null, '1');
    check('처음에는 빈 랭킹, 상금 20·10·5', r.status === 200 && r.body.overall.length === 0 && r.body.prizes.join() === '20,10,5');
    check('회차는 길어야 3일 뒤 끝나고, 한국 시간 0시에 끝남', r.body.endsAt - now <= 3 * DAY && r.body.endsAt > now && (r.body.endsAt + 9 * 3600000) % DAY === 0);
    check('켜기 전 회차로는 상금이 나가지 않음', await pi('1') === 10);

    r = await play('1', 'stairs', 50, 20);
    check('점수가 기록되고 순위를 알려줌', r.status === 200 && r.body.best === 50 && r.body.rank === 1);
    r = await play('1', 'stairs', 30, 20);
    check('더 낮은 점수는 최고 기록을 바꾸지 않음', r.body.best === 50);
    r = await play('2', 'stairs', 80, 20);
    check('더 높은 점수가 1등', r.body.rank === 1);
    r = await play('1', 'stairs', 9999, 10);
    check('시간으로 나올 수 없는 점수는 거부', r.status === 400);
    for (const [g, bad] of [['stack', 60], ['runner', 300], ['memory', 30], ['fly', 30], ['dodge', 300], ['mole', 100], ['number', 100]]) {
        r = await play('1', g, bad, 10);
        check(`${g}: 10초에 ${bad}점은 거부`, r.status === 400);
    }
    r = await call('POST', '?game=start', { game: 'stack' }, '1');
    const token = r.body.token;
    now += 20000;
    r = await call('POST', '?game=submit', { token, score: 10 }, '3');
    check('남의 게임 표는 못 씀', r.status === 400);
    r = await call('POST', '?game=submit', { token, score: 10 }, '1');
    const again = await call('POST', '?game=submit', { token, score: 12 }, '1');
    check('같은 게임 표는 한 번만', r.status === 200 && again.status === 400);
    check('소수·음수 점수는 거부', (await play('1', 'stack', 1.5, 10)).status === 400 && (await play('1', 'stack', -1, 10)).status === 400);
    check('없는 게임은 거부', (await call('POST', '?game=start', { game: 'constructor' }, '1')).status === 400);
    check('관리자·매니저는 랭킹에 참여하지 않음', (await call('POST', '?game=start', { game: 'stack' }, 'admin')).status === 403 && (await call('POST', '?game=start', { game: 'stack' }, 'mn1')).status === 403);

    // 종합: 계단 2>1>3, 블록 1>4, 달리기 3 , 기억 3
    await play('3', 'stairs', 20, 20);
    await play('4', 'stack', 5, 20);
    await play('3', 'runner', 100, 20);
    await play('3', 'memory', 4, 20);
    r = await call('GET', '?game=ranks', null, '1');
    // 3번: 6+10+10=26, 1번: 8+10=18, 2번: 10, 4번: 8
    check('종합 랭킹은 게임별 순위 점수의 합', r.body.overall.map(o => `${o.account}:${o.points}`).join() === '3:26,1:18,2:10,4:8');
    check('내 순위를 알려줌', r.body.myOverall.rank === 2 && r.body.mine.stack.rank === 1);

    // 회차가 끝나기 전에는 상금 없음, 끝나면 20·10·5
    check('회차 중에는 상금이 나가지 않음', await pi('3') === 10);
    now = r.body.endsAt - 1000;
    check('끝나기 1초 전에도 아직', await pi('3') === 10);
    now += 2000;
    const both = await Promise.all([call('GET', '', null, '3'), call('GET', '?game=ranks', null, '1'), call('GET', '', null, '2')]);
    check('회차가 끝나면 1등 20π, 2등 10π, 3등 5π', await pi('3') === 30 && await pi('1') === 20 && await pi('2') === 15 && await pi('4') === 10);
    check('동시에 여러 명이 들어와도 한 번만 줌', both.every(x => x.status === 200) && await pi('3') === 30);
    r = await call('GET', '?game=ranks', null, '1');
    check('새 회차는 빈 랭킹으로 시작', r.body.overall.length === 0 && Object.values(r.body.games).every(l => l.length === 0));
    check('지난 회차 수상자를 보여줌', r.body.last.winners.map(w => w.account).join() === '3,1,2');
    const rec = (await call('GET', '', null, 'admin')).body.record;
    check('수상자에게 알림, 은행 기록 한 줄', /게임 랭킹 1등/.test(rec.users['3'].notices[0].x) && rec.bank.logs.length === 1);

    // 학생 화면이 지급 표시를 지워도 상금을 또 받지 못함
    const mine = (await call('GET', '', null, '3')).body.record;
    delete mine.games;
    mine.lastSave = { build: BUILD };
    await call('PUT', '', { baseRev: mine.rev, record: mine }, '3');
    check('지급 표시를 지워도 상금을 또 받지 못함', await pi('3') === 30);

    for (const [g, ok] of [['fly', 20], ['dodge', 250], ['mole', 40], ['number', 60]]) check(`${g}: 30초에 ${ok}점은 받음`, (await play('2', g, ok, 31)).status === 200);

    // 연체 · 정지
    const adm = (await call('GET', '', null, 'admin')).body.record;
    adm.bank.loans.push({ id: 'l', studentId: '5', principal: 10, paid: 0, startAt: 0, dueAt: now - 1, status: 'active' });
    adm.lastSave = { build: BUILD };
    await call('PUT', '', { baseRev: adm.rev, record: adm }, 'admin');
    check('연체 중인 학생은 게임을 못 함', (await call('POST', '?game=start', { game: 'stack' }, '5')).status === 403);
    await play('6', 'stairs', 40, 20);
    await play('4', 'stairs', 30, 20);
    await call('POST', '?ban=1', { account: '6', banned: true }, 'admin');
    r = await call('GET', '?game=ranks', null, '1');
    check('정지된 학생은 랭킹에서 빠짐', r.body.games.stairs.map(x => x.account).join() === '4');
    check('기록 지우기는 관리자만', (await call('POST', '?game=remove', { game: 'stairs', account: '4' }, '1')).status === 403);
    await call('POST', '?game=remove', { game: 'stairs', account: '4' }, 'admin');
    r = await call('GET', '?game=ranks', null, '1');
    check('관리자는 이상한 기록을 지울 수 있음', r.body.games.stairs.length === 0);

    /* 1:1 대결 */
    const pvp = (id, mode, body = {}) => call('POST', '?game=pvp_' + mode, body, id);
    let a = (await pvp('1', 'join')).body;
    check('대결: 혼자면 기다림', a.state === 'wait');
    let b = (await pvp('2', 'join')).body;
    a = (await pvp('1', 'tick', { id: a.id })).body;
    check('대결: 두 번째 사람이 들어오면 같은 계단으로 시작', b.state === 'play' && a.state === 'play' && a.id === b.id && a.seed === b.seed && a.rival.account === '2' && b.rival.account === '1');
    check('대결: 둘의 시작 시각이 같고 준비 시간이 있음', a.startAt === b.startAt && a.startAt > now + 3000);
    check('대결: 시작 전에는 점수가 오르지 않음', (await pvp('1', 'tick', { id: a.id, score: 50 })).body.me.score === 0);
    now = a.startAt + 5000;
    r = (await pvp('1', 'tick', { id: a.id, score: 9999 })).body;
    check('대결: 시간으로 나올 수 없는 점수는 깎임', r.me.score === 60);
    check('대결: 남의 대결은 못 봄·못 끼어듦', (await pvp('3', 'tick', { id: a.id, score: 5 })).body.state === 'gone');
    r = (await pvp('2', 'tick', { id: a.id, score: 20, done: true })).body;
    check('대결: 낮은 쪽이 떨어지면 바로 승패', r.state === 'done' && r.result === 'lose' && (await pvp('1', 'tick', { id: a.id, score: 60 })).body.result === 'win');
    const duel = async (x, y) => { const p = (await pvp(x, 'join', { target: y })).body; const q = (await pvp(y, 'join', { id: p.id })).body; now = q.startAt + 10000; return q.id; };
    let d = await duel('1', '2');
    await pvp('1', 'tick', { id: d, score: 30, done: true });
    r = (await pvp('2', 'tick', { id: d, score: 25 })).body;
    check('대결: 높은 쪽이 먼저 떨어지면 상대에게 기회가 남음', r.state === 'play' && r.rival.done);
    await pvp('1', 'tick', { id: d, score: 70 });
    r = (await pvp('2', 'tick', { id: d, score: 31 })).body;
    check('대결: 떨어진 뒤에는 점수를 못 올리고, 넘어서면 역전승', r.result === 'win' && r.rival.score === 30);
    d = await duel('1', '2');
    await pvp('1', 'tick', { id: d, score: 10, done: true });
    check('대결: 점수가 같으면 비김', (await pvp('2', 'tick', { id: d, score: 10, done: true })).body.result === 'draw');
    d = await duel('1', '2');
    await pvp('1', 'tick', { id: d, score: 40 });
    await pvp('1', 'leave', { id: d });
    check('대결: 하다가 나가면 짐', (await pvp('2', 'tick', { id: d, score: 5 })).body.result === 'win');
    d = await duel('1', '2');
    await pvp('1', 'tick', { id: d, score: 5 });
    now += 9000; await pvp('2', 'tick', { id: d, score: 8 }); now += 3000;
    check('대결: 연결이 끊긴 상대는 그 점수로 끝남', (await pvp('2', 'tick', { id: d, score: 9 })).body.result === 'win');
    d = await duel('1', '2');
    await pvp('1', 'tick', { id: d, score: 40 });
    await pvp('2', 'tick', { id: d, score: 20 });
    for (let k = 0; k < 9; k++) { now += 5000; await pvp('1', 'tick', { id: d, score: 50 }); await pvp('2', 'tick', { id: d, score: 60 }); }
    now += 8000;
    check('대결: 60초가 지나면 높은 쪽 승리', (await pvp('1', 'tick', { id: d, score: 55 })).body.result === 'lose');

    a = (await pvp('1', 'join', { target: '3' })).body;
    check('대결 신청: 받은 사람에게만 보임', (await call('GET', '?game=invites', null, '3')).body.invites.map(x => x.account).join() === '1' && (await call('GET', '?game=invites', null, '2')).body.invites.length === 0);
    check('대결 신청: 다른 사람은 가로채지 못함', (await pvp('2', 'join', { id: a.id })).status === 400);
    await pvp('3', 'leave', { id: a.id });
    check('대결 신청: 거절하면 신청한 쪽이 알게 됨', (await pvp('1', 'tick', { id: a.id })).body.state === 'gone');
    await pvp('1', 'join', { target: '3' });
    check('대결 신청: 서로 신청하면 바로 시작', (await pvp('3', 'join', { target: '1' })).body.state === 'play');
    a = (await pvp('1', 'join', { target: '3' })).body;
    now += 20000;
    check('대결 신청: 나가 버린 사람의 신청은 안 보임', (await call('GET', '?game=invites', null, '3')).body.invites.length === 0 && (await pvp('3', 'join', { id: a.id })).status === 400);
    check('대결: 자신·관리자·없는 번호·연체·정지 학생에게는 신청 못 함', (await Promise.all(['1', 'admin', '99', 'constructor', '5', '6'].map(t => pvp('1', 'join', { target: t })))).every(x => x.status === 400));
    check('대결: 관리자·연체 학생은 못 함', (await pvp('admin', 'join')).status === 403 && (await pvp('5', 'join')).status === 403);
    const [p1, p2, p3] = await Promise.all(['1', '2', '3'].map(x => pvp(x, 'join')));
    const mine3 = [['1', p1], ['2', p2], ['3', p3]];
    let views = [];
    for (let k = 0; k < 3; k++) { views = []; for (const m of mine3) { m[1] = await pvp(m[0], 'tick', { id: m[1].body.id }); views.push(m[1].body); } }
    check('대결: 셋이 동시에 눌러도 둘만 짝이 되고 하나는 기다림', views.filter(v => v.state === 'play').length === 2 && views.filter(v => v.state === 'wait').length === 1);
    r = await call('GET', '?game=ranks', null, '2');
    check('대결 전적: 이긴 횟수대로', r.body.pvp[0].account === '2' && r.body.pvp[0].wins === 4 && r.body.pvp[1].wins === 1 && r.body.myPvp.rank === 1);

    /* 여럿이 대결 */
    const room = async (id, mode, body = {}) => (await call('POST', '?game=room_' + mode, body, id)).body;
    let r1 = await room('1', 'join'), r2 = await room('2', 'join'), r3 = await room('3', 'join');
    check('여럿: 같은 방에 모임', r1.id === r2.id && r2.id === r3.id && r3.players.length === 3 && r3.host === '1');
    check('여럿: 게임 화면에 있는 친구에게 방이 보임', (await call('GET', '?game=invites', null, '4')).body.room.count === 3);
    check('여럿: 먼저 온 사람만 시작할 수 있음', (await call('POST', '?game=room_start', { id: r1.id }, '2')).status === 403);
    r1 = await room('1', 'start', { id: r1.id });
    r2 = await room('2', 'tick', { id: r1.id });
    check('여럿: 모두 같은 계단, 같은 시각에 시작', r1.state === 'play' && r2.seed === r1.seed && r2.startAt === r1.startAt && r1.startAt > now + 3000);
    check('여럿: 시작한 방에는 못 들어감', (await room('4', 'join')).id !== r1.id);
    await room('4', 'leave', { id: (await room('4', 'join')).id });
    const rid = r1.id;
    now = r1.startAt + 9000;
    await room('2', 'tick', { id: rid, score: 30 }); await room('3', 'tick', { id: rid, score: 10, done: true });
    r1 = await room('1', 'tick', { id: rid, score: 20 });
    check('여럿: 한 명이 떨어져도 계속', r1.state === 'play' && r1.players.map(p => p.account).join() === '2,1,3');
    r1 = await room('1', 'tick', { id: rid, score: 9999, done: true });
    check('여럿: 나올 수 없는 점수는 깎임', r1.players.find(p => p.account === '1').score === 104 && r1.state === 'play');
    r2 = await room('2', 'tick', { id: rid, score: 31, done: true });
    check('여럿: 모두 끝나면 등수가 나옴', r2.state === 'done' && r2.players.map(p => p.account + p.place).join() === '11,22,33');
    check('여럿: 남의 방은 못 봄', (await room('4', 'tick', { id: rid })).state === 'gone');
    const start3 = async () => { const q = await room('1', 'join'); await room('2', 'join'); await room('3', 'join'); const v = await room('1', 'start', { id: q.id }); now = v.startAt + 9000; return q.id; };
    let q = await start3();
    await room('1', 'tick', { id: q, score: 20, done: true }); await room('2', 'tick', { id: q, score: 15, done: true });
    r3 = await room('3', 'tick', { id: q, score: 19 });
    const still = r3.state;
    r3 = await room('3', 'tick', { id: q, score: 21 });
    check('여럿: 혼자 남아 넘어서면 바로 1등', still === 'play' && r3.state === 'done' && r3.players[0].account === '3');
    q = await start3();
    await room('1', 'tick', { id: q, score: 50 }); await room('1', 'leave', { id: q });
    await room('2', 'tick', { id: q, score: 5, done: true }); r3 = await room('3', 'tick', { id: q, score: 5, done: true });
    check('여럿: 하다가 나가면 꼴찌, 점수가 같으면 공동 1등', r3.players.map(p => p.account + p.place + p.left).join() === '21false,31false,13true');
    q = await start3();
    await room('2', 'tick', { id: q, score: 5 }); await room('1', 'tick', { id: q, score: 9 });
    now += 9000; await room('1', 'tick', { id: q, score: 9 }); now += 3000;
    check('여럿: 연결이 끊긴 사람을 끝없이 기다리지 않음', (await room('1', 'tick', { id: q, score: 9 })).state === 'done');

    r1 = await room('1', 'join'); await room('2', 'join');
    r1 = await room('1', 'tick', { id: r1.id });
    check('여럿: 둘이 모이면 저절로 시작할 시각이 정해짐', r1.state === 'wait' && r1.autoAt === now + 20000);
    for (let k = 0; k < 4; k++) { now += 5000; await room('2', 'tick', { id: r1.id }); r1 = await room('1', 'tick', { id: r1.id }); }
    check('여럿: 20초 뒤 저절로 시작', r1.state === 'play');
    r1 = await room('1', 'join'); await room('2', 'join'); await room('1', 'tick', { id: r1.id });
    now += 5000; await room('1', 'tick', { id: r1.id }); now += 5000; r1 = await room('1', 'tick', { id: r1.id });
    check('여럿: 기다리다 사라진 사람은 빠지고 시작도 취소', r1.players.length === 1 && r1.autoAt === 0 && r1.state === 'wait');
    check('여럿: 혼자서는 시작 안 됨', (await room('1', 'start', { id: r1.id })).state === 'wait');
    await room('1', 'leave', { id: r1.id });

    // 학생을 늘려 동시에 몰려들게 한다
    const more = (await call('GET', '', null, 'admin')).body.record;
    for (let i = 11; i <= 20; i++) more.users[i] = student(i);
    more.lastSave = { build: BUILD };
    await call('PUT', '', { baseRev: more.rev, record: more }, 'admin');
    const ids = Array.from({ length: 10 }, (_, i) => String(11 + i));
    let vs = await Promise.all(ids.map(x => room(x, 'join')));
    for (let k = 0; k < 4; k++) vs = await Promise.all(ids.map((x, i) => room(x, 'tick', { id: vs[i].id })));
    const sizes = {};
    vs.forEach(v => { sizes[v.id] = v.players.length; });
    check('여럿: 열 명이 동시에 눌러도 한 방에 8명까지, 모두 어딘가에 있음', Object.values(sizes).every(n => n <= 8) && Object.values(sizes).reduce((a, n) => a + n, 0) === 10 && vs.every((v, i) => v.players.some(p => p.account === ids[i])));
    check('여럿: 꽉 찬 방은 바로 시작', vs.filter(v => v.players.length === 8).every(v => v.state === 'play') && Object.values(sizes).includes(8));
    check('여럿: 관리자·연체 학생은 못 함', (await call('POST', '?game=room_join', {}, 'admin')).status === 403 && (await call('POST', '?game=room_join', {}, '5')).status === 403);
    r = await call('GET', '?game=ranks', null, '3');
    check('여럿: 단독 1등만 1승으로 셈', r.body.pvp.find(x => x.account === '3').wins === 1 && r.body.pvp.find(x => x.account === '1').wins === 3);

    // 아무도 게임을 안 한 회차, 오래 비운 뒤
    await play('2', 'stairs', 40, 20);
    now += 12 * DAY;
    check('며칠 뒤에 들어와도 밀린 상금을 한 번만 줌', await pi('2') === 35 && await pi('2') === 35);

    console.log('\n' + results.map(([n, ok]) => `  ${ok ? '통과' : '실패'}  ${n}`).join('\n'));
    const failed = results.filter(x => !x[1]).length;
    console.log(failed === 0 ? `\n전부 통과 (${results.length}개)\n` : `\n${failed}개 실패 / 전체 ${results.length}개\n`);
    process.exit(failed === 0 ? 0 : 1);
})();
