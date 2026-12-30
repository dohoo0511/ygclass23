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

    // 아무도 게임을 안 한 회차, 오래 비운 뒤
    await play('2', 'stairs', 40, 20);
    now += 12 * DAY;
    check('며칠 뒤에 들어와도 밀린 상금을 한 번만 줌', await pi('2') === 35 && await pi('2') === 35);

    console.log('\n' + results.map(([n, ok]) => `  ${ok ? '통과' : '실패'}  ${n}`).join('\n'));
    const failed = results.filter(x => !x[1]).length;
    console.log(failed === 0 ? `\n전부 통과 (${results.length}개)\n` : `\n${failed}개 실패 / 전체 ${results.length}개\n`);
    process.exit(failed === 0 ? 0 : 1);
})();
