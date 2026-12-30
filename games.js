// 게임 랭킹전: 미니게임들과 랭킹 화면.
// index.html 의 로그인 정보(currentUser, auditHeaders, DATA_ENDPOINT, esc)를 그대로 쓴다.
// 점수 확인·순위·상금 지급은 모두 서버(functions/api/data.js 의 handleGame)가 한다.
(function () {
    const W = 360, H = 600;   // 게임 안에서 쓰는 크기. 실제 화면 크기에는 맞춰서 늘어난다
    const COLOR = { ink: '#4E342E', orange: '#FB8C00', deep: '#E65100', red: '#F4511E', cream: '#FFF3E0', gold: '#FFCA28', white: '#FFFFFF' };
    const rand = (a, b) => a + Math.random() * (b - a);

    function sky(c, top, bottom) {
        const g = c.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, top);
        g.addColorStop(1, bottom);
        c.fillStyle = g;
        c.fillRect(0, 0, W, H);
    }
    function box(c, x, y, w, h, r, color) {
        c.fillStyle = color;
        c.beginPath();
        c.roundRect(x, y, w, h, r);
        c.fill();
    }
    /* ---------- 스킨 ----------
       산 스킨은 학생 기록의 skins, 입고 있는 것은 skin 에 들어 있다 */
    const SKINS = [
        { id: 'basic', name: '기본', price: 0, body: '#FFCA28', top: '#F4511E' },
        { id: 'sky', name: '하늘 모자', price: 5, body: '#FFE0B2', top: '#29B6F6', cap: true },
        { id: 'berry', name: '딸기', price: 7, body: '#EF5350', top: '#66BB6A', seeds: true },
        { id: 'frog', name: '개구리', price: 10, body: '#8BC34A', top: '#8BC34A', frog: true },
        { id: 'cat', name: '고양이', price: 12, body: '#FFB74D', top: '#F57C00', ears: true },
        { id: 'ninja', name: '닌자', price: 15, body: '#455A64', top: '#37474F', ninja: true },
        { id: 'robot', name: '로봇', price: 20, body: '#CFD8DC', top: '#90A4AE', eye: '#00ACC1', robot: true },
        { id: 'astro', name: '우주인', price: 25, body: '#FAFAFA', top: '#ECEFF1', astro: true },
        { id: 'fire', name: '불꽃', price: 35, body: '#FF7043', top: '#D84315', eye: '#FFF59D', fire: true },
        { id: 'king', name: '황금왕', price: 50, body: '#FFD54F', top: '#FFB300', king: true }
    ];
    const skinOf = id => SKINS.find(s => s.id === id) || SKINS[0];
    const userOf = id => (typeof db !== 'undefined' && db && db.users && db.users[id]) || {};
    const ownedBy = user => ['basic', ...(Array.isArray(user.skins) ? user.skins : [])];
    function wornBy(id) {
        const user = userOf(id);
        return ownedBy(user).includes(user.skin) ? skinOf(user.skin).id : 'basic';
    }
    const mySkin = () => (typeof currentUser === 'undefined' || !currentUser ? 'basic' : wornBy(currentUser));

    // 여러 게임에 나오는 주인공 (x 는 가운데, y 는 발밑). skin 을 안 주면 내가 입은 것
    function hero(c, x, y, face = 1, squash = 0, tilt = 0, skin = mySkin()) {
        const s = skinOf(skin), t = Date.now() / 1000;
        const dot = (px, py, r, color) => { c.fillStyle = color; c.beginPath(); c.arc(px, py, r, 0, 7); c.fill(); };
        const tri = (pts, color) => { c.fillStyle = color; c.beginPath(); pts.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py))); c.fill(); };
        c.save();
        c.translate(x, y);
        c.rotate(tilt);
        c.scale(1 + squash, 1 - squash);
        if (s.fire) for (let i = 0; i < 5; i++) { const h = 12 + 7 * Math.sin(t * 9 + i * 2); tri([[-16 + i * 4.5, -28], [-9 + i * 4.5, -36 - h], [-2 + i * 4.5, -28]], i % 2 ? '#FFCA28' : '#FF5722'); }
        if (s.ears) [-1, 1].forEach(k => { tri([[k * 15, -28], [k * 13, -46], [k * 3, -34]], s.body); tri([[k * 12, -33], [k * 11.5, -41], [k * 6, -35]], '#FFCCBC'); });
        if (s.robot) { box(c, -1.5, -46, 3, 12, 1, '#78909C'); dot(0, -47, 3.5, Math.sin(t * 5) > 0 ? '#FF5252' : '#B71C1C'); }
        if (s.astro) box(c, -face * 17 - 5, -30, 10, 20, 4, '#B0BEC5');
        if (s.ninja) tri([[-face * 14, -28], [-face * 30, -34 + 3 * Math.sin(t * 8)], [-face * 27, -24 + 3 * Math.sin(t * 8)]], '#E53935');
        box(c, -11, -6, 8, 7, 3, COLOR.ink);
        box(c, 3, -6, 8, 7, 3, COLOR.ink);
        box(c, -16, -36, 32, 32, s.robot ? 6 : 12, s.body);
        if (s.ninja) { box(c, -16, -30, 32, 5, 1, '#E53935'); box(c, -13, -25, 26, 9, 4, '#FFE0B2'); }
        else if (s.astro) box(c, -13, -31, 26, 19, 9, '#4FC3F7');
        else if (!s.frog) box(c, -16, -36, 32, 9, s.robot ? 5 : 8, s.top);
        if (s.cap) box(c, face > 0 ? 6 : -22, -30, 16, 4, 2, '#0288D1');
        if (s.seeds) [[-10, -12], [-2, -9], [7, -13], [11, -20], [-12, -20]].forEach(([px, py]) => dot(px, py, 1.3, '#FFF59D'));
        if (s.king) { tri([[-13, -34], [-14, -48], [-6, -40], [0, -50], [6, -40], [14, -48], [13, -34]], '#FF8F00'); dot(0, -39, 2.5, '#E53935'); }
        if (s.frog) [-1, 1].forEach(k => { dot(k * 9, -37, 7, s.body); dot(k * 9 + face, -38, 4.5, '#fff'); dot(k * 9 + face * 2, -38, 2.3, COLOR.ink); });
        else { dot(face * 3 - 4, -21, 2.6, s.eye || COLOR.ink); dot(face * 3 + 6, -21, 2.6, s.eye || COLOR.ink); }
        if (s.frog) box(c, -7 + face * 2, -20, 14, 3, 1.5, '#33691E');
        if (s.ears) box(c, face * 3 - 1, -16, 4, 3, 1.5, '#D84315');
        if (s.king) for (let i = 0; i < 3; i++) { const k = (t * 0.9 + i / 3) % 1; dot(Math.sin(i * 4 + t) * 22, -8 - k * 42, 2.4 * (1 - k), '#FFF176'); }
        c.restore();
    }

    /* ---------- 계단 오르기 ---------- */
    // seed 를 주면 늘 같은 계단이 나온다 (대결에서 둘이 같은 계단을 오르게)
    function seeded(seed) {
        let n = seed | 0;
        return () => {
            n = (n + 0x6D2B79F5) | 0;
            let x = Math.imul(n ^ (n >>> 15), 1 | n);
            x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
            return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
        };
    }
    function stairsGame(demo, seed) {
        const rnd = seed === undefined ? () => Math.random() : seeded(seed);
        const SX = 46, SY = 30;
        const xs = [0];
        let dir = 1, pos = 0, face = 1, energy = 1, camX = 0, camY = 0, hop = 0, fall = 0;
        const grow = () => {
            while (xs.length < Math.max(pos, ...g.rivals.map(r => r.score)) + 30) {
                if (xs.length > 4 && rnd() < 0.38) dir = -dir;
                xs.push(xs[xs.length - 1] + dir);
            }
        };
        const GRACE = 0.05;
        const late = [];
        const ghosts = {};   // 상대를 그리는 자리. 가끔 오는 점수를 부드럽게 따라간다
        const step = side => {
            const to = side === 0 ? -face : face;
            if (xs[pos + 1] - xs[pos] !== to) return false;
            face = to;
            pos++;
            hop = 1;
            g.score = pos;
            energy = Math.min(1, energy + 0.11);
            grow();
            return true;
        };
        const miss = side => {
            if (side === 0) face = -face;
            g.missX = xs[pos] + face;
            pos++;
            hop = 1;
            fall = 0.01;
        };
        const g = {
            score: 0, over: false,
            buttons: ['방향 바꾸기', '오르기'],
            rivals: [],   // 대결 상대들 { account, name, skin, score, done }
            // 맞는 쪽을 스스로 골라 한 칸 오른다 (첫 화면의 움직이는 그림)
            auto() {
                const side = xs[pos + 1] - xs[pos] === face ? 1 : 0;
                g.input(side);
                return side;
            },
            // side 0: 돌아서 오르기, 1: 보던 쪽으로 오르기
            /* 동시에 누른 키는 컴퓨터가 순서를 제멋대로 알려준다. 그래서 지금 계단에 맞지 않는 입력도
               바로 떨어뜨리지 않고 잠깐(GRACE) 들고 있다가, 함께 누른 키가 오면 맞는 순서로 모두 쓴다 */
            input(side) {
                if (g.over || fall) return;
                late.push({ side, age: 0 });
                let i;
                while ((i = late.findIndex(o => step(o.side))) >= 0) late.splice(i, 1);
            },
            update(dt) {
                if (fall) { fall += dt; if (fall > 0.6) g.over = true; return; }
                late.forEach(o => { o.age += dt; });
                if (late.length && late[0].age > GRACE) { miss(late[0].side); return; }
                if (pos > 0) energy -= dt * Math.min(0.62, 0.17 + pos * 0.0022);
                if (energy <= 0) fall = 0.01;
                hop = Math.max(0, hop - dt * 8);
                g.follow(dt);
            },
            // 화면 이동과 상대 움직임. 내가 떨어진 뒤 상대를 지켜볼 때도 쓴다
            follow(dt) {
                const k = Math.min(1, dt * 12);
                camX += (xs[pos] * SX - camX) * k;
                camY += (pos * SY - camY) * k;
                if (g.rivals.length) grow();
                g.rivals.forEach(r => {
                    const at = ghosts[r.account] || 0;
                    ghosts[r.account] = at + Math.max(-1, Math.min(r.score - at, dt * Math.max(6, (r.score - at) * 1.5)));
                });
            },
            draw(c) {
                sky(c, '#FFB74D', '#FFE9CF');
                c.fillStyle = 'rgba(255,255,255,.35)';
                for (let i = 0; i < 6; i++) {
                    const y = ((i * 130 + camY * 0.35) % 780) - 80;
                    c.beginPath(); c.arc((i * 97) % W, y, 26 + i * 4, 0, 7); c.arc((i * 97) % W + 30, y + 6, 20, 0, 7); c.fill();
                }
                const px = i => W / 2 + xs[i] * SX - camX, py = i => 400 - i * SY + camY;
                for (let i = Math.min(xs.length - 1, pos + 22); i >= Math.max(0, pos - 10); i--) {
                    box(c, px(i) - 25, py(i), 50, 16, 6, i % 10 === 0 ? COLOR.gold : '#8D5B3E');
                    box(c, px(i) - 25, py(i), 50, 6, 5, i % 10 === 0 ? '#FFF3C4' : '#FFCC80');
                }
                g.rivals.forEach((rival, n) => {
                    const ghost = ghosts[rival.account] || 0;
                    if (rival.left || ghost < pos - 12 || ghost > pos + 16) return;
                    const i = Math.floor(ghost), f = ghost - i, gx = px(i) + (px(i + 1) - px(i)) * f + (g.rivals.length > 1 ? (n % 3 - 1) * 9 : 0), gy = py(i) - SY * f - Math.sin(f * Math.PI) * 8;
                    c.save();
                    c.globalAlpha = rival.done ? 0.35 : 0.65;
                    hero(c, gx, gy, xs[i + 1] > xs[i] ? 1 : -1, 0, 0, rival.skin || 'basic');
                    c.globalAlpha = 1;
                    c.fillStyle = COLOR.ink;
                    c.textAlign = 'center';
                    c.font = '700 12px "Noto Sans KR", sans-serif';
                    c.fillText(rival.name, gx, gy - 54);
                    c.restore();
                });
                const x = fall && g.missX !== undefined ? W / 2 + g.missX * SX - camX : px(pos);
                hero(c, x, py(pos) - hop * 10 + fall * fall * 900, face, 0, fall * 5 * face);
                box(c, 60, 66, W - 120, 12, 6, 'rgba(78,52,46,.35)');
                if (energy > 0) box(c, 60, 66, Math.max(8, (W - 120) * energy), 12, 6, energy > 0.35 ? COLOR.orange : '#E53935');
            }
        };
        grow();
        return g;
    }

    /* ---------- 블록 쌓기 ---------- */
    function stackGame(demo) {
        const BH = 26;
        const tower = [{ x: 90, w: 180 }];
        if (demo) [[96, 168], [96, 150], [104, 142], [104, 128]].forEach(([x, w]) => tower.push({ x, w }));
        const bits = [];
        let cur, cam = 0, flash = 0, combo = 0;
        const tone = i => `hsl(${18 + (i * 7) % 34}, 92%, ${54 + 8 * Math.sin(i * 0.7)}%)`;
        const next = () => {
            const w = tower[tower.length - 1].w, left = tower.length % 2 === 0;
            cur = { w, x: left ? -w : W, v: (left ? 1 : -1) * Math.min(420, 150 + tower.length * 5) };
        };
        next();
        const g = {
            score: 0, over: false,
            input() {
                if (g.over) return;
                const top = tower[tower.length - 1];
                let l = Math.max(cur.x, top.x), r = Math.min(cur.x + cur.w, top.x + top.w);
                const y = tower.length;
                if (r - l <= 0) { bits.push({ x: cur.x, w: cur.w, y, v: 0, i: y }); cur = null; g.over = true; return; }
                if (Math.abs(cur.x - top.x) < 5) {
                    combo++;
                    flash = 1;
                    const grown = combo >= 3 ? Math.min(180, top.w + 8) : top.w;   // 세 번 연달아 딱 맞추면 조금 넓어진다
                    l = Math.max(0, top.x - (grown - top.w) / 2);
                    r = l + grown;
                } else {
                    combo = 0;
                    if (cur.x < l) bits.push({ x: cur.x, w: l - cur.x, y, v: 0, i: y });
                    if (cur.x + cur.w > r) bits.push({ x: r, w: cur.x + cur.w - r, y, v: 0, i: y });
                }
                tower.push({ x: l, w: r - l });
                g.score = tower.length - 1;
                next();
            },
            update(dt) {
                if (cur) {
                    cur.x += cur.v * dt;
                    if (cur.x < -cur.w * 0.6) cur.v = Math.abs(cur.v);
                    if (cur.x > W - cur.w * 0.4) cur.v = -Math.abs(cur.v);
                }
                flash = Math.max(0, flash - dt * 3);
                bits.forEach(b => { b.v += 1400 * dt; b.y -= b.v * dt / BH; });
                cam += (Math.max(0, tower.length - 9) * BH - cam) * Math.min(1, dt * 6);
            },
            draw(c) {
                sky(c, '#FF8A50', '#FFE0B2');
                const y = i => 520 - i * BH + cam;
                const block = (b, i) => { box(c, b.x, y(i), b.w, BH - 1, 5, tone(i)); box(c, b.x, y(i), b.w, 7, 4, 'rgba(255,255,255,.35)'); };
                tower.forEach((b, i) => { if (y(i) < H + BH) block(b, i); });
                if (flash) { const i = tower.length - 1; c.strokeStyle = `rgba(255,255,255,${flash})`; c.lineWidth = 4; c.strokeRect(tower[i].x - 6, y(i) - 6, tower[i].w + 12, BH + 11); }
                bits.forEach(b => { c.fillStyle = tone(b.i); c.fillRect(b.x, 520 - b.y * BH + cam, b.w, BH - 1); });
                if (cur) block(cur, tower.length);
            }
        };
        return g;
    }

    /* ---------- 점프 달리기 ---------- */
    function runnerGame() {
        const GY = 440;
        let t = 0, dist = 0, y = 0, vy = 0, jumps = 0, gap = 520;
        const obs = [];
        const speed = () => Math.min(560, 235 + t * 5.5);
        const g = {
            score: 0, over: false,
            input() {
                if (g.over || jumps >= 2) return;
                vy = jumps === 0 ? 640 : 540;
                jumps++;
            },
            update(dt) {
                t += dt;
                const v = speed();
                dist += v * dt;
                vy -= 1900 * dt;
                y += vy * dt;
                if (y <= 0) { y = 0; vy = 0; jumps = 0; }
                gap -= v * dt;
                if (gap <= 0) {
                    const tall = Math.random() < Math.min(0.45, t * 0.012);
                    const flying = !tall && t > 15 && Math.random() < 0.25;
                    obs.push(flying ? { x: W + 30, w: 34, h: 24, up: 78 } : { x: W + 30, w: tall ? 28 : rand(24, 46), h: tall ? 72 : rand(28, 42), up: 0 });
                    gap = v * rand(0.85, 1.5);
                }
                for (const o of obs) o.x -= v * dt;
                while (obs.length && obs[0].x < -60) obs.shift();
                g.score = Math.floor(t * 10);
                if (obs.some(o => o.x < 90 + 12 && o.x + o.w > 90 - 12 && y < o.up + o.h - 3 && y + 32 > o.up + 3)) g.over = true;
            },
            draw(c) {
                sky(c, '#FFCC80', '#FFF3E0');
                c.fillStyle = '#FFE082';
                c.beginPath(); c.arc(275, 150, 42, 0, 7); c.fill();
                c.fillStyle = 'rgba(244,81,30,.22)';
                for (let i = 0; i < 4; i++) { const x = ((i * 190 - dist * 0.18) % 760 + 760) % 760 - 190; c.beginPath(); c.moveTo(x, GY); c.lineTo(x + 110, GY - 150 - (i % 2) * 40); c.lineTo(x + 230, GY); c.fill(); }
                c.fillStyle = '#A1683F'; c.fillRect(0, GY, W, H - GY);
                c.fillStyle = COLOR.orange; c.fillRect(0, GY, W, 12);
                c.fillStyle = 'rgba(255,255,255,.22)';
                for (let i = 0; i < 8; i++) c.fillRect(((i * 60 - dist) % 480 + 480) % 480 - 60, GY + 34 + (i % 3) * 34, 26, 5);
                obs.forEach(o => {
                    box(c, o.x, GY - o.up - o.h, o.w, o.h, 7, o.up ? COLOR.deep : '#6D4C41');
                    box(c, o.x + 4, GY - o.up - o.h + 4, o.w - 8, 6, 3, 'rgba(255,255,255,.35)');
                });
                hero(c, 90, GY - y, 1, y ? 0 : Math.sin(t * 22) * 0.06, y ? -0.12 : 0);
            }
        };
        return g;
    }

    /* ---------- 순서 기억하기 ---------- */
    function memoryGame() {
        const PADS = [
            { x: 30, y: 170, c: '#FB8C00' }, { x: 190, y: 170, c: '#E53935' },
            { x: 30, y: 330, c: '#FDD835' }, { x: 190, y: 330, c: '#8D6E63' }
        ];
        const seq = [];
        let mode = 'show', clock = -0.7, at = 0, lit = -1, litFor = 0;
        const step = () => Math.max(0.34, 0.62 - seq.length * 0.02);
        const begin = () => { seq.push(Math.floor(Math.random() * 4)); mode = 'show'; at = 0; clock = -0.6; };
        begin();
        const g = {
            score: 0, over: false,
            input(_, x, y) {
                if (mode !== 'play' || g.over) return;
                const i = PADS.findIndex(p => x >= p.x && x <= p.x + 140 && y >= p.y && y <= p.y + 140);
                if (i < 0) return;
                lit = i; litFor = 0.18;
                if (i !== seq[at]) { g.over = true; return; }
                at++;
                clock = 0;
                if (at === seq.length) { g.score = seq.length; begin(); }
            },
            update(dt) {
                clock += dt;
                litFor -= dt;
                if (mode === 'show') {
                    if (clock < 0) { if (litFor <= 0) lit = -1; return; }
                    const i = Math.floor(clock / step());
                    if (i >= seq.length) { mode = 'play'; at = 0; clock = 0; lit = -1; return; }
                    lit = clock % step() < step() * 0.68 ? seq[i] : -1;
                } else {
                    if (litFor <= 0) lit = -1;
                    if (clock > 5) g.over = true;   // 5초 동안 안 누르면 끝
                }
            },
            draw(c) {
                sky(c, '#FFE0B2', '#FFF8F0');
                c.fillStyle = COLOR.ink;
                c.textAlign = 'center';
                c.font = '700 20px "Noto Sans KR", sans-serif';
                c.fillText(mode === 'show' ? '잘 보세요' : '같은 순서로 누르세요', W / 2, 125);
                PADS.forEach((p, i) => {
                    const on = lit === i;
                    c.globalAlpha = on ? 1 : 0.5;
                    if (on) { c.shadowColor = p.c; c.shadowBlur = 34; }
                    box(c, p.x - (on ? 4 : 0), p.y - (on ? 4 : 0), 140 + (on ? 8 : 0), 140 + (on ? 8 : 0), 26, p.c);
                    c.shadowBlur = 0;
                    c.globalAlpha = 1;
                    if (on) box(c, p.x + 16, p.y + 14, 108, 16, 8, 'rgba(255,255,255,.55)');
                });
                if (mode === 'play') {
                    box(c, 60, 505, W - 120, 8, 4, 'rgba(78,52,46,.18)');
                    box(c, 60, 505, Math.max(4, (W - 120) * (1 - clock / 5)), 8, 4, COLOR.orange);
                }
            }
        };
        return g;
    }

    /* ---------- 하늘 날기 ---------- */
    function flyGame(demo) {
        const HOLE = () => Math.max(138, 186 - g.score * 1.2);
        const walls = [];
        let y = 300, vy = 0, t = 0, wait = demo ? 0 : 0.9;
        const g = {
            score: 0, over: false,
            input() { if (!g.over) { vy = -345; if (!t) t = 0.001; } },
            update(dt) {
                t += dt;
                if (t < 0.9 && vy === 0) return;   // 시작하고 잠깐은 떠 있는다
                vy = Math.min(400, vy + 980 * dt);
                y += vy * dt;
                const v = Math.min(215, 150 + g.score * 1.6);
                wait -= dt * v / 150;
                if (wait <= 0) { { const from = walls.length ? walls[walls.length - 1].gap : 230; walls.push({ x: W + 30, gap: rand(Math.max(120, from - 140), Math.min(385, from + 140)), hole: HOLE() }); } wait = 1.45; }
                walls.forEach(w => {
                    w.x -= v * dt;
                    if (!w.done && w.x + 54 < 94) { w.done = true; g.score++; }
                });
                while (walls.length && walls[0].x < -70) walls.shift();
                if (y < 40) { y = 40; vy = Math.max(0, vy); }   // 천장은 막히기만 한다
                if (y > 552 || walls.some(w => w.x < 94 + 12 && w.x + 54 > 94 - 12 && (y - 31 < w.gap || y - 3 > w.gap + w.hole))) g.over = true;
            },
            draw(c) {
                sky(c, '#FFA95C', '#FFE9CF');
                c.fillStyle = 'rgba(255,255,255,.4)';
                for (let i = 0; i < 4; i++) { const x = ((i * 130 - t * 26) % 520 + 520) % 520 - 80; c.beginPath(); c.arc(x, 90 + i * 95, 24, 0, 7); c.arc(x + 28, 96 + i * 95, 18, 0, 7); c.fill(); }
                (demo ? [{ x: 200, gap: 215, hole: 150 }] : walls).forEach(w => {
                    [[-20, w.gap + 20, w.gap - 22], [w.gap + w.hole, H, w.gap + w.hole]].forEach(([top, h, cap]) => {
                        box(c, w.x + 4, top, 46, h, 4, '#8D5B3E');
                        box(c, w.x, cap, 54, 22, 7, COLOR.red);
                    });
                });
                c.fillStyle = COLOR.orange; c.fillRect(0, 552, W, 48);
                const flap = Math.sin(t * 24) * 7;
                box(c, 66, y - 28 + flap, 16, 12, 6, COLOR.white);
                hero(c, 94, y, 1, 0, Math.max(-0.35, Math.min(0.7, vy / 900)));
            }
        };
        return g;
    }

    /* ---------- 떨어지는 것 피하기 ---------- */
    function dodgeGame(demo) {
        const GY = 520;
        let t = 0, x = W / 2, dir = 0, aim = null, face = 1, wait = 0.4;
        const rocks = demo ? [{ x: 110, y: 370, r: 15 }, { x: 235, y: 420, r: 19 }, { x: 300, y: 345, r: 12 }] : [];
        const g = {
            score: 0, over: false,
            input() {},
            pointer(px) { aim = px; },
            key(d) { dir = d; },
            update(dt) {
                t += dt;
                let move = dir;
                if (aim !== null) move = Math.abs(aim - x) < 5 ? 0 : Math.sign(aim - x);
                if (move) face = move;
                x = Math.max(18, Math.min(W - 18, x + move * 290 * dt));
                wait -= dt;
                if (wait <= 0) {
                    // 세 개 중 하나는 지금 서 있는 곳을 노려서, 가만히 있을 수 없게 한다
                    rocks.push({ x: Math.random() < 0.33 ? x : rand(14, W - 14), y: -20, r: rand(11, 20), v: rand(200, 270) + t * 4 });
                    wait = Math.max(0.13, 0.56 - t * 0.008);
                }
                rocks.forEach(r => { r.y += r.v * dt; });
                for (let i = rocks.length - 1; i >= 0; i--) if (rocks[i].y > GY + 10) rocks.splice(i, 1);
                g.score = Math.floor(t * 10);
                if (rocks.some(r => Math.hypot(Math.max(Math.abs(r.x - x) - 11, 0), Math.max(Math.abs(r.y - (GY - 20)) - 12, 0)) < r.r - 2)) g.over = true;
            },
            draw(c) {
                sky(c, '#F4814A', '#FFE0B2');
                c.fillStyle = '#A1683F'; c.fillRect(0, GY, W, H - GY);
                c.fillStyle = COLOR.orange; c.fillRect(0, GY, W, 10);
                rocks.forEach(r => {
                    c.fillStyle = 'rgba(255,255,255,.3)'; c.beginPath(); c.moveTo(r.x - r.r * 0.7, r.y); c.lineTo(r.x, r.y - r.r * 3); c.lineTo(r.x + r.r * 0.7, r.y); c.fill();
                    c.fillStyle = '#5D4037'; c.beginPath(); c.arc(r.x, r.y, r.r, 0, 7); c.fill();
                    c.fillStyle = 'rgba(255,255,255,.3)'; c.beginPath(); c.arc(r.x - r.r * 0.3, r.y - r.r * 0.35, r.r * 0.28, 0, 7); c.fill();
                });
                hero(c, x, GY, face, dir || aim !== null ? Math.sin(t * 22) * 0.06 : 0);
            }
        };
        return g;
    }

    // 제한 시간 막대 (두더지 잡기, 숫자 누르기)
    function timeBar(c, left, total) {
        box(c, 60, 66, W - 120, 12, 6, 'rgba(78,52,46,.25)');
        if (left > 0) box(c, 60, 66, Math.max(8, (W - 120) * Math.min(1, left / total)), 12, 6, left > 6 ? COLOR.orange : '#E53935');
    }

    /* ---------- 두더지 잡기 ---------- */
    function moleGame(demo) {
        const TIME = 30;
        const holes = Array.from({ length: 9 }, (_, i) => ({ x: 70 + (i % 3) * 110, y: 215 + Math.floor(i / 3) * 125, kind: null, age: 0, life: 1, hit: 0 }));
        if (demo) { Object.assign(holes[0], { kind: 'mole', age: 0.5 }); Object.assign(holes[2], { kind: 'gold', age: 0.5 }); Object.assign(holes[4], { kind: 'bomb', age: 0.5 }); }
        const pops = [];
        let t = 0, wait = 0.5;
        const g = {
            score: 0, over: false,
            input(_, px, py) {
                const h = holes.find(o => o.kind && !o.hit && Math.abs(px - o.x) < 52 && py > o.y - 78 && py < o.y + 34);
                if (!h || g.over) return;
                h.hit = 0.001;
                const gain = h.kind === 'bomb' ? -3 : h.kind === 'gold' ? 3 : 1;
                g.score = Math.max(0, g.score + gain);
                pops.push({ x: h.x, y: h.y - 70, a: 0, text: (gain > 0 ? '+' : '') + gain, bad: gain < 0 });
            },
            update(dt) {
                t += dt;
                if (t >= TIME) { t = TIME; g.over = true; return; }
                wait -= dt;
                const free = holes.filter(h => !h.kind);
                if (wait <= 0 && free.length) {
                    const r = Math.random();
                    Object.assign(free[Math.floor(Math.random() * free.length)], { kind: r < 0.16 ? 'bomb' : r < 0.25 ? 'gold' : 'mole', age: 0, hit: 0, life: (r >= 0.16 && r < 0.25 ? 0.75 : 1) * Math.max(0.75, 1.35 - t * 0.02) });
                    wait = Math.max(0.34, 0.75 - t * 0.014);
                }
                holes.forEach(h => {
                    if (!h.kind) return;
                    h.age += dt;
                    if (h.hit) h.hit += dt;
                    if (h.age > h.life || h.hit > 0.18) h.kind = null;
                });
                pops.forEach(o => { o.a += dt; });
                while (pops.length && pops[0].a > 0.7) pops.shift();
            },
            draw(c) {
                sky(c, '#FFCC80', '#C98B52');
                if (!demo) timeBar(c, TIME - t, TIME);
                holes.forEach(h => {
                    c.fillStyle = '#6D4323'; c.beginPath(); c.ellipse(h.x, h.y, 46, 17, 0, 0, 7); c.fill();
                    if (h.kind) {
                        const up = h.hit ? Math.max(0, 1 - h.hit * 6) : Math.min(1, h.age * 9, demo ? 1 : (h.life - h.age) * 9);
                        c.save();
                        c.beginPath(); c.rect(h.x - 52, h.y - 100, 104, 104); c.clip();
                        const y = h.y + 66 - up * 62;
                        if (h.kind === 'bomb') {
                            c.fillStyle = '#3E2723'; c.beginPath(); c.arc(h.x, y - 26, 29, 0, 7); c.fill();
                            c.strokeStyle = '#8D6E63'; c.lineWidth = 4; c.beginPath(); c.moveTo(h.x + 14, y - 50); c.quadraticCurveTo(h.x + 24, y - 66, h.x + 32, y - 58); c.stroke();
                            c.fillStyle = COLOR.gold; c.beginPath(); c.arc(h.x + 32, y - 58, 6, 0, 7); c.fill();
                        } else {
                            box(c, h.x - 31, y - 58, 62, 90, 28, h.kind === 'gold' ? COLOR.gold : '#A1683F');
                            c.fillStyle = COLOR.ink; c.beginPath(); c.arc(h.x - 11, y - 34, 4, 0, 7); c.arc(h.x + 11, y - 34, 4, 0, 7); c.fill();
                            c.fillStyle = COLOR.red; c.beginPath(); c.ellipse(h.x, y - 23, 7, 5, 0, 0, 7); c.fill();
                        }
                        c.restore();
                    }
                    c.fillStyle = '#A56A3A'; c.beginPath(); c.ellipse(h.x, h.y + 9, 50, 14, 0, 0, Math.PI); c.fill();
                });
                c.textAlign = 'center';
                c.font = '700 24px "Noto Sans KR", sans-serif';
                pops.forEach(o => { c.globalAlpha = 1 - o.a / 0.7; c.fillStyle = o.bad ? '#C62828' : '#fff'; c.fillText(o.text, o.x, o.y - o.a * 40); });
                c.globalAlpha = 1;
            }
        };
        return g;
    }

    /* ---------- 숫자 순서대로 누르기 ---------- */
    function numberGame() {
        const TIME = 30, S = 62, X = 21, Y = 150;
        let cells, want, t = 0, bad = -1, badFor = 0;
        const deal = () => {
            cells = Array.from({ length: 25 }, (_, i) => i + 1);
            for (let i = 24; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cells[i], cells[j]] = [cells[j], cells[i]]; }
            want = 1;
        };
        deal();
        const g = {
            score: 0, over: false,
            input(_, px, py) {
                const col = Math.floor((px - X) / (S + 2)), row = Math.floor((py - Y) / (S + 2));
                if (g.over || col < 0 || col > 4 || row < 0 || row > 4) return;
                const i = row * 5 + col;
                if (cells[i] < want) return;   // 이미 누른 칸
                if (cells[i] !== want) { bad = i; badFor = 0.25; t += 1; return; }
                g.score++;
                if (++want > 25) deal();
            },
            update(dt) {
                t += dt;
                badFor -= dt;
                if (t >= TIME) { t = TIME; g.over = true; }
            },
            draw(c) {
                sky(c, '#FFB74D', '#FFF3E0');
                timeBar(c, TIME - t, TIME);
                c.textAlign = 'center';
                c.fillStyle = COLOR.ink;
                c.font = '700 20px "Noto Sans KR", sans-serif';
                c.fillText(`다음 숫자  ${want}`, W / 2, 122);
                cells.forEach((n, i) => {
                    const x = X + (i % 5) * (S + 2), y = Y + Math.floor(i / 5) * (S + 2), gone = n < want;
                    box(c, x, y, S, S, 14, gone ? 'rgba(255,255,255,.3)' : i === bad && badFor > 0 ? '#EF5350' : COLOR.white);
                    if (gone) return;
                    c.fillStyle = i === bad && badFor > 0 ? '#fff' : COLOR.deep;
                    c.font = '700 24px "Noto Sans KR", sans-serif';
                    c.fillText(n, x + S / 2, y + S / 2 + 9);
                });
            }
        };
        return g;
    }

    const GAMES = [
        { id: 'stairs', name: '계단 오르기', unit: '계단', make: stairsGame, how: '다음 계단이 보는 쪽이면 [오르기],\n반대쪽이면 [방향 바꾸기]를 누르세요.\n막대가 다 줄어들면 끝나요.\n화면 왼쪽·오른쪽 아무 데나 눌러도 돼요.' },
        { id: 'stack', name: '블록 쌓기', unit: '층', make: stackGame, how: '움직이는 블록이 딱 맞을 때 누르세요.\n어긋난 만큼 잘려 나가요.' },
        { id: 'runner', name: '점프 달리기', unit: '점', make: runnerGame, how: '눌러서 장애물을 뛰어넘으세요.\n공중에서 한 번 더 뛸 수 있어요.' },
        { id: 'memory', name: '순서 기억하기', unit: '단계', make: memoryGame, how: '불이 켜지는 순서를 기억했다가\n그대로 누르세요. 갈수록 길어져요.' },
        { id: 'fly', name: '하늘 날기', unit: '개', make: flyGame, how: '누를 때마다 한 번 날아올라요.\n기둥 사이를 지나가세요.' },
        { id: 'dodge', name: '돌 피하기', unit: '점', make: dodgeGame, how: '손가락을 댄 쪽으로 움직여요.\n떨어지는 돌을 오래 피하세요.' },
        { id: 'mole', name: '두더지 잡기', unit: '점', make: moleGame, how: '30초 동안 두더지를 잡으세요.\n금색은 +3점, 폭탄은 -3점이에요.' },
        { id: 'number', name: '숫자 누르기', unit: '개', make: numberGame, how: '30초 동안 1부터 순서대로 누르세요.\n틀리면 시간이 1초 줄어요.' }
    ];
    // 누른 자리가 중요한 게임은 키보드로 하지 않는다
    const TOUCH_ONLY = ['memory', 'mole', 'number'];

    /* ---------- 키 설정 ----------
       키는 글자가 아니라 자판 자리(code)로 기억한다. 그래서 한글 자판이 켜져 있어도 그대로 된다.
       바꾼 설정은 이 기기에 계정마다 따로 저장된다 */
    const KEY_GROUPS = [
        { id: 'stairs', name: '계단 오르기', games: ['stairs'], actions: [
            { id: 'climb', name: '오르기', keys: ['KeyJ', 'KeyI', 'KeyO'] }, { id: 'turn', name: '방향 바꾸기', keys: ['KeyE', 'KeyF'] }] },
        { id: 'tap', name: '블록 쌓기 · 점프 달리기 · 하늘 날기', games: ['stack', 'runner', 'fly'], actions: [
            { id: 'tap', name: '누르기', keys: ['Space', 'ArrowUp'] }] },
        { id: 'dodge', name: '돌 피하기', games: ['dodge'], actions: [
            { id: 'left', name: '왼쪽', keys: ['ArrowLeft'] }, { id: 'right', name: '오른쪽', keys: ['ArrowRight'] }] }
    ];
    const KEY_OK = /^(Key[A-Z]|Digit\d|Numpad(\d|Add|Subtract|Multiply|Divide|Decimal)|Arrow(Left|Right|Up|Down)|Space|Comma|Period|Slash|Semicolon|Quote|BracketLeft|BracketRight|Minus|Equal|Backslash|Backquote)$/;
    const KEY_MAX = 5;
    const KEY_NAMES = { Space: '스페이스', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backslash: '\\', Backquote: '`',
        NumpadAdd: '숫자판 +', NumpadSubtract: '숫자판 -', NumpadMultiply: '숫자판 *', NumpadDivide: '숫자판 /', NumpadDecimal: '숫자판 .' };
    const keyName = code => KEY_NAMES[code] || code.replace(/^Key|^Digit/, '').replace(/^Numpad/, '숫자판 ');
    // 자판 자리를 알려주지 않는 기기에서는 글자로 알아낸다
    const JAMO = { 'ㅂ': 'Q', 'ㅈ': 'W', 'ㄷ': 'E', 'ㄱ': 'R', 'ㅅ': 'T', 'ㅛ': 'Y', 'ㅕ': 'U', 'ㅑ': 'I', 'ㅐ': 'O', 'ㅔ': 'P', 'ㅁ': 'A', 'ㄴ': 'S', 'ㅇ': 'D', 'ㄹ': 'F', 'ㅎ': 'G', 'ㅗ': 'H', 'ㅓ': 'J', 'ㅏ': 'K', 'ㅣ': 'L', 'ㅋ': 'Z', 'ㅌ': 'X', 'ㅊ': 'C', 'ㅍ': 'V', 'ㅠ': 'B', 'ㅜ': 'N', 'ㅡ': 'M', 'ㅃ': 'Q', 'ㅉ': 'W', 'ㄸ': 'E', 'ㄲ': 'R', 'ㅆ': 'T', 'ㅒ': 'O', 'ㅖ': 'P' };
    function codeOf(e) {
        if (e.code) return e.code;
        const k = String(e.key || '');
        if (k === ' ') return 'Space';
        if (/^[a-z]$/i.test(k)) return 'Key' + k.toUpperCase();
        if (/^\d$/.test(k)) return 'Digit' + k;
        return JAMO[k] ? 'Key' + JAMO[k] : k;
    }

    const keyStore = () => `ygclass23_game_keys_${currentUser}`;
    const defaultKeys = () => Object.fromEntries(KEY_GROUPS.flatMap(g => g.actions.map(a => [a.id, [...a.keys]])));
    // 저장된 설정을 읽는다. 망가졌거나 빠진 것은 처음 키로 채운다
    function loadKeys() {
        const keys = defaultKeys();
        let saved = null;
        try { saved = JSON.parse(localStorage.getItem(keyStore())); } catch (error) { /* 저장을 못 쓰는 브라우저 */ }
        if (!saved || typeof saved !== 'object') return keys;
        KEY_GROUPS.forEach(g => {
            const used = new Set();
            const next = g.actions.map(a => (Array.isArray(saved[a.id]) ? saved[a.id] : []).filter(c => typeof c === 'string' && KEY_OK.test(c) && !used.has(c) && used.add(c)).slice(0, KEY_MAX));
            if (next.every(list => list.length)) g.actions.forEach((a, i) => { keys[a.id] = next[i]; });
        });
        return keys;
    }
    function saveKeys(keys) {
        try { localStorage.setItem(keyStore(), JSON.stringify(keys)); return true; } catch (error) { return false; }
    }
    // 이 게임에서 이 키가 하는 일 (없으면 undefined)
    function actionOf(keys, gameId, code) {
        const g = KEY_GROUPS.find(x => x.games.includes(gameId));
        const a = g && g.actions.find(x => keys[x.id].includes(code));
        return a && a.id;
    }
    // 키를 더한다. 같은 게임의 다른 동작이 쓰던 키면 옮겨 온다. 안 되면 이유를 돌려준다
    function addKey(keys, actionId, code) {
        if (!KEY_OK.test(code)) return '그 키는 쓸 수 없어요. 글자, 숫자, 방향키, 스페이스 중에서 골라 주세요.';
        const g = KEY_GROUPS.find(x => x.actions.some(a => a.id === actionId));
        if (keys[actionId].includes(code)) return '';
        if (keys[actionId].length >= KEY_MAX) return `키는 ${KEY_MAX}개까지 정할 수 있어요.`;
        const other = g.actions.find(a => a.id !== actionId && keys[a.id].includes(code));
        if (other && keys[other.id].length === 1) return `[${keyName(code)}]는 '${other.name}'의 하나뿐인 키예요. 그쪽에 다른 키를 먼저 더해 주세요.`;
        if (other) keys[other.id] = keys[other.id].filter(c => c !== code);
        keys[actionId].push(code);
        return '';
    }
    function keysText(gameId) {
        const g = KEY_GROUPS.find(x => x.games.includes(gameId));
        if (!g) return '';
        const keys = loadKeys();
        return '키보드: ' + g.actions.map(a => `${g.actions.length > 1 ? a.name + ' ' : ''}${keys[a.id].map(keyName).join(' · ')}`).join(', ');
    }

    function openKeySettings(onClose) {
        const keys = loadKeys();
        let waiting = null, note = '';
        const root = document.createElement('div');
        root.className = 'game-overlay key-overlay';
        document.body.appendChild(root);
        const paint = () => {
            root.innerHTML = `<div class="key-box" role="dialog" aria-label="키 설정">
                <h4>키 설정</h4>
                <p class="muted">컴퓨터 키보드로 할 때 쓰는 키예요. 이 기기에 내 계정으로 저장돼요.</p>
                ${KEY_GROUPS.map(g => `<section><b>${g.name}</b>${g.actions.map(a => `
                    <div class="key-row"><span>${a.name}</span><div>${keys[a.id].map(c => `<button type="button" class="key-chip" data-del="${a.id}" data-code="${c}" aria-label="${esc(keyName(c))} 지우기" ${keys[a.id].length === 1 ? 'disabled' : ''}>${esc(keyName(c))}<i>×</i></button>`).join('')}<button type="button" class="key-add ${waiting === a.id ? 'on' : ''}" data-add="${a.id}">${waiting === a.id ? '키를 누르세요…' : '+ 추가'}</button></div></div>`).join('')}</section>`).join('')}
                <p class="key-note" role="status">${esc(note)}</p>
                <div class="key-foot"><button type="button" class="small-btn" data-reset>처음 키로</button><button type="button" data-done>완료</button></div></div>`;
        };
        const save = () => { if (!saveKeys(keys)) note = '이 브라우저에서는 저장할 수 없어요. 지금 창에서도 바뀌지 않아요.'; };
        const close = () => { document.removeEventListener('keydown', onKey, true); root.remove(); if (onClose) onClose(); };
        // 뒤에 있는 게임 창보다 먼저 받아서, 여기서 누른 키가 게임으로 가지 않게 한다
        function onKey(e) {
            e.stopPropagation();
            if (e.key === 'Escape') { e.preventDefault(); if (waiting) { waiting = null; note = ''; paint(); } else close(); return; }
            if (!waiting) return;
            e.preventDefault();
            if (e.repeat) return;
            note = addKey(keys, waiting, codeOf(e));
            if (!note) { waiting = null; save(); }
            paint();
        }
        root.addEventListener('click', e => {
            if (e.target === root) { close(); return; }
            const b = e.target.closest('button');
            if (!b) return;
            note = '';
            if ('done' in b.dataset) { close(); return; }
            if ('reset' in b.dataset) { Object.assign(keys, defaultKeys()); waiting = null; save(); note = note || '처음 키로 되돌렸어요.'; }
            else if (b.dataset.add) waiting = waiting === b.dataset.add ? null : b.dataset.add;
            else if (b.dataset.del && keys[b.dataset.del].length > 1) { keys[b.dataset.del] = keys[b.dataset.del].filter(c => c !== b.dataset.code); waiting = null; save(); }
            paint();
        });
        document.addEventListener('keydown', onKey, true);
        paint();
    }

    const gameOf = id => GAMES.find(g => g.id === id);

    /* ---------- 서버와 주고받기 ---------- */
    async function api(mode, body) {
        const res = await fetch(`${DATA_ENDPOINT}?game=${mode}`, {
            method: body ? 'POST' : 'GET', cache: 'no-store',
            headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...auditHeaders() },
            ...(body ? { body: JSON.stringify(body) } : {})
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data) {
            const error = new Error((data && data.error) || '서버에 연결하지 못했어요.');
            error.practice = !!(data && data.practice);
            throw error;
        }
        return data;
    }

    /* ---------- 게임 창 ---------- */
    let playing = null;
    const party = () => { if (window.fxConfetti) window.fxConfetti(innerWidth / 2, innerHeight * 0.4); };   // 색종이 (index.html 의 화면 효과)

    function makeStage(title) {
        const root = document.createElement('div');
        root.className = 'game-overlay';
        root.innerHTML = `<div class="game-box" role="dialog" aria-label="${title}">
            <canvas></canvas>
            <div class="game-hud"><span class="game-score">0</span><button type="button" data-act="close">그만하기</button></div>
            <div class="game-panel"></div></div>`;
        document.body.appendChild(root);
        const canvas = root.querySelector('canvas'), c = canvas.getContext('2d');
        const dpr = Math.min(3, window.devicePixelRatio || 1);
        canvas.width = W * dpr;
        canvas.height = H * dpr;
        canvas.style.aspectRatio = `${W} / ${H}`;
        c.scale(dpr, dpr);
        return { root, canvas, c, panel: root.querySelector('.game-panel'), scoreEl: root.querySelector('.game-score') };
    }
    // 게임 입력은 그림 위뿐 아니라 화면 전체에서 받는다 (버튼 위쪽이나 바깥을 눌러도 되게). 진짜 버튼만 빼고
    const onControl = e => !!e.target.closest('button, .game-panel');
    function drawButtons(c, game) {
        (game.buttons || []).forEach((label, i) => {
            box(c, 12 + i * 172, 506, 164, 82, 20, i ? COLOR.deep : COLOR.orange);
            box(c, 12 + i * 172, 506, 164, 10, 10, 'rgba(255,255,255,.25)');
            c.fillStyle = '#fff';
            c.textAlign = 'center';
            c.font = '700 19px "Noto Sans KR", sans-serif';
            c.fillText(label, 94 + i * 172, 554);
        });
    }

    function openGame(id) {
        if (playing) return;
        const info = gameOf(id);
        const user = currentUser;
        const { root, canvas, panel, scoreEl, c } = makeStage(info.name);

        let game = info.make(), state = 'ready', token = null, last = 0, frame = 0, shown = -1;
        const paint = () => {
            c.save();
            game.draw(c);
            c.restore();
            drawButtons(c, game);
            if (game.score !== shown) { shown = game.score; scoreEl.textContent = shown; }
        };
        const showPanel = html => { panel.innerHTML = html; panel.hidden = false; };
        const ready = () => showPanel(`<h4>${info.name}</h4><p>${info.how}</p>${keysText(id) ? `<p><small>${esc(keysText(id))}</small></p>` : ''}<button type="button" data-act="start">시작</button>${keysText(id) ? '<button type="button" class="small-btn" data-act="keys">키 바꾸기</button>' : ''}`);

        async function start() {
            if (state === 'starting' || state === 'play' || state === 'saving') return;
            state = 'starting';
            showPanel('<p>준비 중…</p>');
            let practice = false;
            try {
                token = (await api('start', { game: id })).token;
            } catch (error) {
                token = null;
                practice = error.practice;
                if (!practice) { state = 'ready'; showPanel(`<h4>시작할 수 없어요</h4><p>${esc(error.message)}</p><button type="button" data-act="start">다시 시도</button>`); return; }
            }
            if (!playing) return;
            keys = loadKeys();
            down.clear();
            game = info.make();
            shown = -1;
            panel.hidden = true;
            state = 'play';
        }

        async function finish() {
            state = 'saving';
            const score = game.score, used = token;
            token = null;
            const head = `<h4>끝!</h4><div class="final">${score}</div>`;
            const again = '<button type="button" data-act="start">다시 하기</button><button type="button" class="small-btn" data-act="close">랭킹 보기</button>';
            await new Promise(r => setTimeout(r, 350));
            if (!used) { state = 'done'; showPanel(`${head}<p>연습이라 랭킹에는 오르지 않아요.</p>${again}`); return; }
            showPanel(`${head}<p>기록하는 중…</p>`);
            let note;
            try {
                const r = await api('submit', { token: used, score });
                note = r.rank ? `내 최고 기록 ${r.best}${info.unit}\n지금 이 게임 ${r.rank}등이에요!` : '한 번만 더 해 볼까요?';
            } catch (error) {
                note = error.message;
            }
            state = 'done';
            showPanel(`${head}<p>${esc(note)}</p>${again}`);
        }

        function close() {
            if (state === 'play' && game.score > 0 && !confirm('그만하면 이번 점수는 기록되지 않아요. 나갈까요?')) return;
            cancelAnimationFrame(frame);
            document.removeEventListener('keydown', onKey);
            document.removeEventListener('keyup', onKeyUp);
            document.body.style.overflow = '';
            root.remove();
            playing = null;
            if (currentUser === user) refreshRanks();
        }

        function onKey(e) {
            if (e.key === 'Escape') { close(); return; }
            if (state !== 'play' || TOUCH_ONLY.includes(id)) return;
            const code = codeOf(e), act = actionOf(keys, id, code);
            if (!act) return;
            e.preventDefault();
            // 다른 키를 누른 채 눌러도 받는다. 꾹 누르고 있어서 되풀이되는 신호만 거른다
            const fresh = !e.repeat || !down.has(code);
            down.delete(code);
            down.add(code);
            if (id === 'dodge') game.key(heading());
            else if (fresh) game.input(act === 'turn' ? 0 : 1, 0, 0);
        }
        const down = new Set();   // 누르고 있는 키 (나중에 누른 것이 뒤에)
        let keys = loadKeys();
        // 돌 피하기: 양쪽을 다 누르고 있으면 나중에 누른 쪽으로
        const heading = () => { const c = [...down].pop(); return c ? (actionOf(keys, id, c) === 'left' ? -1 : 1) : 0; };
        function onKeyUp(e) {
            if (down.delete(codeOf(e)) && game.key) game.key(heading());
        }

        root.addEventListener('pointerdown', e => {
            if (state !== 'play' || onControl(e)) return;
            e.preventDefault();
            const [x, y] = spot(e);
            if (game.pointer) game.pointer(x);
            game.input(x < W / 2 ? 0 : 1, x, y);
        });
        const spot = e => {
            const r = canvas.getBoundingClientRect();
            return [(e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H];
        };
        root.addEventListener('pointermove', e => { if (state === 'play' && game.pointer && e.buttons) game.pointer(spot(e)[0]); });
        ['pointerup', 'pointercancel'].forEach(type => root.addEventListener(type, () => { if (game.pointer) game.pointer(null); }));
        root.addEventListener('click', e => {
            const act = e.target.closest('[data-act]');
            if (!act) return;
            if (act.dataset.act === 'start') start();
            else if (act.dataset.act === 'keys') openKeySettings(ready);
            else close();
        });
        document.addEventListener('keydown', onKey);
        document.addEventListener('keyup', onKeyUp);
        document.body.style.overflow = 'hidden';

        const loop = now => {
            // 탭을 벗어났다 돌아와도 한 번에 많이 흐르지 않게 한다
            const dt = Math.min(0.04, (now - last) / 1000 || 0);
            last = now;
            if (state === 'play') {
                game.update(dt);
                if (game.over) finish();
            }
            paint();
            frame = requestAnimationFrame(loop);
        };
        playing = { close, get game() { return game; }, get state() { return state; } };
        ready();
        frame = requestAnimationFrame(loop);
    }

    /* ---------- 1:1 대결 (계단 오르기) ----------
       모두 같은 계단을 오른다. 가끔 내 점수를 보내고 상대 점수를 받는다. 승패는 서버가 정한다.
       간격을 줄이면 상대가 더 매끄럽게 보이지만, 반 전체가 하면 하루 서버 요청 한도에 금방 닿는다 */
    const DUEL_TICK_MS = 1200, ROOM_TICK_MS = 2000;
    const DUEL_WAIT_SEC = 90;

    // opts: {} 아무나, { target } 그 친구에게 신청, { id } 받은 신청 수락, { room: true } 여럿이
    function openDuel(opts) {
        if (playing) return;
        const user = currentUser, room = !!opts.room, kind = room ? 'room' : 'pvp';
        const { root, canvas, panel, scoreEl, c } = makeStage('계단 오르기 대결');
        const keys = loadKeys(), down = new Set();
        let game = stairsGame(), state = 'join', view = null, startAt = 0, endAt = 0, last = 0, frame = 0, timer = 0, fails = 0, waitedFrom = 0, closed = false;
        const showPanel = html => { panel.innerHTML = html; panel.hidden = false; };
        const face = skin => `<canvas width="120" height="120" data-skin="${esc(skin)}"></canvas>`;
        const versus = v => `<div class="versus"><div>${face(mySkin())}<b>나</b></div><i>VS</i><div>${face(v.rival.skin)}<b>${esc(v.rival.name)}</b></div></div>`;
        const crew = v => `<div class="crew">${v.players.map(p => `<div class="${p.account === user ? 'me' : ''}">${face(p.account === user ? mySkin() : p.skin)}<b>${esc(p.name)}</b></div>`).join('')}</div>`;
        const show = html => { showPanel(html); panel.querySelectorAll('canvas[data-skin]').forEach(paintSkin); };

        function begin(v) {
            startAt = performance.now() + (v.startAt - v.now);
            endAt = startAt + (v.endAt - v.startAt);
            game = stairsGame(false, v.seed);
            state = 'count';
            show(`${room ? crew(v) : versus(v)}<div class="final" data-count></div><p>같은 계단이에요. 60초 동안 더 높이!</p>`);
        }
        function apply(v) {
            view = v;
            if (v.state === 'gone') { stop(opts.target ? '상대가 지금은 할 수 없대요.' : '대결이 끝났어요.'); return; }
            if (v.state === 'wait' && room) { lobby(v); return; }
            if (v.state === 'wait') {
                if (state !== 'wait') {
                    state = 'wait';
                    waitedFrom = performance.now();
                    showPanel(`<div class="duel-spin"></div><h4>${opts.target ? '대답을 기다리는 중' : '상대를 찾는 중'}</h4><p>${opts.target ? `${esc(userOf(opts.target).name || opts.target)}에게 신청했어요.\n친구가 게임 화면을 열면 보여요.` : '다른 친구도 [바로 대결]을 누르면 시작해요.'}</p><button type="button" class="small-btn" data-act="close">취소</button>`);
                }
                return;
            }
            if (state === 'join' || state === 'wait') begin(v);
            game.rivals = room ? v.players.filter(p => p.account !== user) : [v.rival];
            if (v.state === 'done') finish(v);
        }
        // 방에서 기다리는 화면. 바뀐 것이 있을 때만 다시 그린다
        let lobbyKey = '', autoAt = 0;
        function lobby(v) {
            if (state !== 'wait' || v.players.length > 1) waitedFrom = performance.now();
            state = 'wait';
            autoAt = v.autoAt ? performance.now() + (v.autoAt - v.now) : 0;
            const key = v.host + v.players.map(p => p.account + p.skin).join();
            if (key === lobbyKey) return;
            lobbyKey = key;
            const host = v.players.find(p => p.account === v.host), many = v.players.length > 1;
            show(`<h4>${v.players.length}명 모였어요</h4>${crew(v)}<p data-auto>${many ? '' : '친구를 기다리는 중이에요. 최대 ' + v.max + '명까지 함께해요.'}</p>
                ${many ? (v.host === user ? '<button type="button" data-act="go">지금 시작</button>' : `<p>${esc(host.name)}이(가) 시작할 수 있어요.</p>`) : '<div class="duel-spin"></div>'}<button type="button" class="small-btn" data-act="close">나가기</button>`);
        }
        async function go() {
            try { await api('room_start', { id: view.id }); } catch (error) { /* 다음 차례에 상태를 다시 받는다 */ }
            if (!closed && state === 'wait') tick();
        }
        function podium(v) {
            state = 'done';
            const mine = v.players.find(p => p.account === user);
            const shared = v.players.filter(p => p.place === mine.place).length > 1;
            show(`<h4>${shared ? '공동 ' : ''}${mine.place}등!</h4><ol class="rank-list podium">${v.players.map(p => `<li class="${p.account === user ? 'me' : ''}"><span class="rank-no">${p.place}</span>${face(p.account === user ? mySkin() : p.skin)}<span class="rank-name">${esc(p.name)}</span><span class="rank-score">${p.left ? '나감' : p.score}</span></li>`).join('')}</ol><button type="button" data-act="again">다시 모이기</button><button type="button" class="small-btn" data-act="close">닫기</button>`);
            scoreEl.textContent = mine.score;
            if (mine.place === 1 && mine.score > 0) party();
        }
        function stop(message) {
            state = 'done';
            showPanel(`<h4>대결을 할 수 없어요</h4><p>${esc(message)}</p><button type="button" data-act="close">닫기</button>`);
        }
        function finish(v) {
            if (room) { podium(v); return; }
            state = 'done';
            const text = { win: '이겼어요!', lose: '아쉽게 졌어요', draw: '비겼어요!' }[v.result];
            // 화면이 앞서 보여준 점수와 결과가 어긋나 보이지 않게, 서버가 인정한 점수를 보여준다
            show(`<h4>${text}</h4>${versus(v)}<div class="final">${v.me.score} : ${v.rival.score}</div><button type="button" data-act="again">다시 대결</button><button type="button" class="small-btn" data-act="close">닫기</button>`);
            scoreEl.textContent = `${v.me.score} : ${v.rival.score}`;
            if (v.result === 'win') party();
        }
        // 서버와 한 번 주고받고 다음 차례를 잡는다. 앞의 것이 끝나야 다음 것을 보내서 겹치지 않는다
        async function tick() {
            clearTimeout(timer);
            if (closed || state === 'done') return;
            if (state === 'wait' && performance.now() - waitedFrom > DUEL_WAIT_SEC * 1000) {
                api(kind + '_leave', { id: view.id }).catch(() => {});
                stop('아직 상대가 없어요. 잠시 뒤에 다시 해 보세요.');
                return;
            }
            try {
                const v = view ? await api(kind + '_tick', { id: view.id, score: game.score, done: state === 'watch' }) : await api(kind + '_join', opts);
                fails = 0;
                if (closed) { if (v.id) api(kind + '_leave', { id: v.id }).catch(() => {}); return; }
                apply(v);
            } catch (error) {
                if (closed) return;
                if (!view || ++fails >= 6) { stop(error.message); return; }
            }
            clearTimeout(timer);
            timer = setTimeout(tick, room ? ROOM_TICK_MS : DUEL_TICK_MS);
        }
        function over() {
            state = 'watch';
            clearTimeout(timer);
            timer = setTimeout(tick, 60);
        }
        function press(side) { if (state === 'play') game.input(side); }

        function close() {
            if (state === 'play' && !confirm(room ? '지금 나가면 꼴찌가 돼요. 나갈까요?' : '지금 나가면 진 것으로 돼요. 나갈까요?')) return;
            closed = true;
            clearTimeout(timer);
            cancelAnimationFrame(frame);
            document.removeEventListener('keydown', onKey);
            document.removeEventListener('keyup', onKeyUp);
            document.body.style.overflow = '';
            if (view && view.id && state !== 'done') api(kind + '_leave', { id: view.id }).catch(() => {});
            root.remove();
            playing = null;
            if (currentUser === user) refreshRanks();
        }
        function onKey(e) {
            if (e.key === 'Escape') { close(); return; }
            const code = codeOf(e), act = actionOf(keys, 'stairs', code);
            if (!act || state === 'done') return;
            e.preventDefault();
            if (!e.repeat || !down.has(code)) press(act === 'turn' ? 0 : 1);
            down.add(code);
        }
        function onKeyUp(e) { down.delete(codeOf(e)); }
        root.addEventListener('pointerdown', e => {
            if (state !== 'play' || onControl(e)) return;
            e.preventDefault();
            const r = canvas.getBoundingClientRect();
            press(e.clientX - r.left < r.width / 2 ? 0 : 1);
        });
        root.addEventListener('click', e => {
            const act = e.target.closest('[data-act]');
            if (!act) return;
            if (act.dataset.act === 'go') { act.disabled = true; go(); return; }
            const again = act.dataset.act === 'again' && view && (room || view.rival);
            const next = room ? { room: true } : again && (opts.target || opts.id) ? { target: view.rival.account } : {};
            close();
            if (again) openDuel(next);
        });
        document.addEventListener('keydown', onKey);
        document.addEventListener('keyup', onKeyUp);
        document.body.style.overflow = 'hidden';

        const loop = now => {
            const dt = Math.min(0.04, (now - last) / 1000 || 0);
            last = now;
            if (state === 'count') {
                const left = Math.ceil((startAt - now) / 1000), el = panel.querySelector('[data-count]');
                if (el) el.textContent = left > 3 ? '준비' : left;
                if (now >= startAt) { state = 'play'; panel.hidden = true; }
            }
            if (state === 'wait' && autoAt) {
                const el = panel.querySelector('[data-auto]');
                if (el) el.textContent = `${Math.max(0, Math.ceil((autoAt - now) / 1000))}초 뒤 저절로 시작해요`;
            }
            if (state === 'play') {
                game.update(dt);
                if (game.over || now >= endAt) over();
            } else if (state === 'watch') game.follow(dt);
            c.save();
            game.draw(c);
            c.restore();
            if (game.rivals.length && state !== 'done') {
                const alive = game.rivals.filter(r => !r.done).length;
                scoreEl.textContent = room ? game.score : `${game.score} : ${game.rivals[0].score}`;
                c.fillStyle = COLOR.ink;
                c.textAlign = 'center';
                c.font = '700 14px "Noto Sans KR", sans-serif';
                const left = Math.max(0, Math.ceil((endAt - now) / 1000));
                c.fillText(state === 'watch' ? (room ? `${alive}명이 아직 오르고 있어요` : '상대가 끝나기를 기다려요') : `남은 시간 ${Math.min(60, left)}초${alive ? '' : room ? ' · 모두 떨어졌어요!' : ' · 상대가 떨어졌어요!'}`, W / 2, 98);
                if (room && state !== 'count') board(c, [...game.rivals, { account: user, name: '나', score: game.score, done: state === 'watch' }]);
            }
            drawButtons(c, game);
            frame = requestAnimationFrame(loop);
        };
        playing = { close, get game() { return game; }, get state() { return state; }, get view() { return view; } };
        showPanel('<p>준비 중…</p>');
        frame = requestAnimationFrame(loop);
        tick();
    }

    // 대결 중에 왼쪽 위에 보이는 순위 (4등까지, 내가 그 밖이면 마지막 줄에 나)
    function board(c, list) {
        const all = list.filter(p => !p.left).sort((a, b) => b.score - a.score);
        const rows = all.slice(0, 4), me = all.find(p => p.name === '나');
        if (me && !rows.includes(me)) rows[3] = me;
        box(c, 10, 110, 128, rows.length * 20 + 10, 12, 'rgba(255,255,255,.72)');
        c.font = '700 12px "Noto Sans KR", sans-serif';
        rows.forEach((p, i) => {
            const y = 129 + i * 20;
            c.fillStyle = p === me ? COLOR.deep : p.done ? '#A1887F' : COLOR.ink;
            c.textAlign = 'left';
            c.fillText(`${1 + all.filter(o => o.score > p.score).length}  ${p.name.slice(0, 7)}`, 20, y);
            c.textAlign = 'right';
            c.fillText(p.score, 128, y);
        });
    }

    // 대결할 친구 고르기
    function pickRival() {
        const list = Object.entries(db.users).filter(([id, u]) => u && u.role === 'student' && id !== currentUser).sort((a, b) => Number(a[0]) - Number(b[0]));
        const root = document.createElement('div');
        root.className = 'game-overlay key-overlay';
        root.innerHTML = `<div class="key-box" role="dialog" aria-label="대결할 친구"><h4>누구와 겨룰까요?</h4><p class="muted">친구가 게임 화면을 열어 두면 신청이 보여요.</p>
            <div class="rival-list">${list.map(([id, u]) => `<button type="button" data-rival="${esc(id)}"><canvas width="96" height="96" data-skin="${wornBy(id)}"></canvas><span>${esc(u.name)}</span></button>`).join('')}</div>
            <div class="key-foot"><span></span><button type="button" data-done>닫기</button></div></div>`;
        document.body.appendChild(root);
        root.querySelectorAll('canvas[data-skin]').forEach(paintSkin);
        root.addEventListener('click', e => {
            const b = e.target.closest('button');
            if (e.target !== root && !b) return;
            root.remove();
            if (b && b.dataset.rival) openDuel({ target: b.dataset.rival });
        });
    }

    /* ---------- 스킨 상점 ---------- */
    function paintSkin(canvas) {
        const c = canvas.getContext('2d'), k = canvas.width / 64;
        c.setTransform(k, 0, 0, k, 0, 0);
        c.clearRect(0, 0, 64, 64);
        hero(c, 32, 58, 1, 0, 0, canvas.dataset.skin);
    }
    async function takeSkin(id) {
        const skin = skinOf(id), who = currentUser;
        const have = ownedBy(userOf(who)).includes(id);
        if (!have) {
            if (blockedByOverdue()) return false;
            if (!confirm(`'${skin.name}' 스킨을 ${skin.price}π에 살까요?\n지금 ${userOf(who).pi}π가 있어요.`)) return false;
        }
        const done = await runAction(() => {
            const user = db.users[who];
            if (ownedBy(user).includes(id)) { user.skin = id; return { ok: '' }; }   // 이미 있으면 갈아입기만
            const locked = overdueMessage(who);
            if (locked) return { stop: locked };
            if (user.pi < skin.price) return { stop: `파이가 부족해요. (${skin.price}π, 지금 ${user.pi}π)` };
            user.pi -= skin.price;
            user.skins = [...(Array.isArray(user.skins) ? user.skins : []), id];
            user.skin = id;
            const promoted = addExp(who, skin.price, '스킨 구매');
            return { ok: `'${skin.name}' 스킨을 샀어요! (${skin.price}π · 경험치 +${skin.price})` + promotionText(promoted) };
        });
        if (!done) return false;
        if (typeof updateHeader === 'function') updateHeader();
        if (done.ok) { party(); alert(done.ok); }
        return true;
    }
    function openSkins() {
        const root = document.createElement('div');
        root.className = 'game-overlay key-overlay';
        document.body.appendChild(root);
        const paint = () => {
            const user = userOf(currentUser), have = ownedBy(user), worn = mySkin();
            root.innerHTML = `<div class="key-box" role="dialog" aria-label="스킨"><h4>스킨</h4><p class="muted">모든 게임과 대결에서 입어요. 점수에는 영향이 없어요. · 내 파이 <b>${user.pi}π</b></p>
                <div class="skin-list">${SKINS.map(s => `<button type="button" class="${s.id === worn ? 'on' : ''}" data-skin-id="${s.id}" ${s.id === worn ? 'disabled' : ''}><canvas width="160" height="160" data-skin="${s.id}"></canvas><b>${s.name}</b><small>${s.id === worn ? '입는 중' : have.includes(s.id) ? '입기' : `${s.price}π`}</small></button>`).join('')}</div>
                <div class="key-foot"><span></span><button type="button" data-done>닫기</button></div></div>`;
            root.querySelectorAll('canvas[data-skin]').forEach(paintSkin);
        };
        let busy = false;
        root.addEventListener('click', async e => {
            const b = e.target.closest('button');
            if (busy || (e.target !== root && !b)) return;
            if (!b || 'done' in b.dataset) { root.remove(); paintRanks(); return; }
            busy = true;
            const scroll = root.firstElementChild.scrollTop;
            try { await takeSkin(b.dataset.skinId); } finally { busy = false; }
            if (!root.isConnected) return;
            paint();
            root.firstElementChild.scrollTop = scroll;
        });
        paint();
        const spin = () => { if (!root.isConnected) return; root.querySelectorAll('canvas[data-skin]').forEach(paintSkin); requestAnimationFrame(spin); };
        requestAnimationFrame(spin);
    }

    /* ---------- 받은 대결 신청 ---------- */
    let invites = [], openRoom = null, hiddenRoom = '';
    const watching = () => {
        const el = document.getElementById(target);
        return target === 'gamesContent' && !!el && !!el.offsetParent && !!currentUser && !playing;
    };
    // 화면을 내려도 보이도록 맨 바깥에 띄운다
    function paintInvites() {
        let slot = document.getElementById('duelInvites');
        if (!slot) {
            slot = document.createElement('div');
            slot.id = 'duelInvites';
            slot.setAttribute('role', 'status');
            slot.addEventListener('click', e => {
                if (e.target.closest('[data-enter]')) { openRoom = null; openDuel({ room: true }); paintInvites(); return; }
                if (e.target.closest('[data-hide]')) { hiddenRoom = openRoom ? openRoom.id : ''; openRoom = null; paintInvites(); return; }
                const b = e.target.closest('button'), id = b && (b.dataset.accept || b.dataset.refuse);
                if (!id) return;
                invites = invites.filter(v => v.id !== id);
                if (b.dataset.accept) openDuel({ id }); else api('pvp_leave', { id }).catch(() => {});
                paintInvites();
            });
            document.body.appendChild(slot);
        }
        if (!watching()) { invites = []; openRoom = null; }
        slot.innerHTML = (openRoom ? `<div class="invite"><span>친구 <b>${Number(openRoom.count)}명</b>이 여럿이 대결을 기다려요!</span><button type="button" data-enter>들어가기</button><button type="button" class="small-btn" data-hide>닫기</button></div>` : '') + invites.map(v => `<div class="invite"><span><b>${esc(v.name)}</b>이(가) 대결을 신청했어요!</span><button type="button" data-accept="${esc(v.id)}">받기</button><button type="button" class="small-btn" data-refuse="${esc(v.id)}">거절</button></div>`).join('');
    }
    // 게임 화면을 보고 있는 학생만 확인한다 (서버 요청을 아끼려고)
    async function checkInvites() {
        if (!watching()) { if (invites.length || openRoom) paintInvites(); return; }
        if (document.visibilityState !== 'visible') return;
        const who = currentUser;
        try {
            const fresh = await api('invites');
            if (who !== currentUser) return;
            invites = fresh.invites;
            openRoom = fresh.room && fresh.room.id !== hiddenRoom ? fresh.room : null;
            paintInvites();
        } catch (error) { /* 다음 차례에 다시 */ }
    }
    if (document.body) {
        setInterval(checkInvites, 7000);
        document.addEventListener('click', () => setTimeout(() => { if ((invites.length || openRoom) && !watching()) paintInvites(); }, 0));
    }

    /* ---------- 맨 위의 움직이는 계단 ---------- */
    function heroShow(canvas) {
        const c = canvas.getContext('2d'), k = canvas.width / W;
        const game = stairsGame();
        const still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
        let last = 0, wait = 0.6;
        const frame = now => {
            if (!canvas.isConnected) return;
            const dt = Math.min(0.04, (now - last) / 1000 || 0);
            last = now;
            if (canvas.offsetParent && !playing) {
                wait -= dt;
                if (!still && wait <= 0) { game.auto(); wait = 0.32; }
                game.update(dt);
                c.setTransform(k, 0, 0, k, 0, -k * 235);
                game.draw(c);
            }
            if (!still || wait > 0.5) requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
    }

    /* ---------- 랭킹 화면 ---------- */
    let target = null, data = null, dataFor = null, tab = 'stairs', asked = 0;

    function leftText(ms) {
        const m = Math.max(0, Math.ceil(ms / 60000));
        const d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60);
        return d ? `${d}일 ${h}시간` : h ? `${h}시간 ${m % 60}분` : `${m}분`;
    }

    function rankRows(rows, value, admin) {
        if (rows.length === 0) return '<p class="muted">아직 기록이 없어요. 첫 번째 주인공이 되어 보세요!</p>';
        return `<ol class="rank-list">${rows.map((r, i) => `
            <li class="${r.account === currentUser ? 'me' : ''}"><span class="rank-no">${i + 1}</span><span class="rank-name">${esc(r.name)}</span><span class="rank-score">${value(r)}</span>${
                admin ? `<button class="danger-btn" data-remove="${esc(r.account)}">지우기</button>` : ''}</li>`).join('')}</ol>`;
    }

    function paintRanks() {
        const el = document.getElementById(target);
        if (!el || !data) return;
        const staff = target === 'adminGamesContent';
        const info = gameOf(tab);
        const duel = tab === 'pvp';
        const rows = duel ? data.pvp : info ? data.games[tab] : data.overall;
        const mine = duel ? data.myPvp : info ? data.mine[tab] : data.myOverall;
        const best = data.mine.stairs;
        const inTop = rows.some(r => r.account === currentUser);
        el.innerHTML = `
            <div class="stairs-main">
                <canvas width="720" height="420" data-hero></canvas>
                <div class="stairs-info"><div><b>계단 오르기</b><small>${best ? `내 최고 ${best.score}계단 · ${best.rank}등` : staff ? '연습해 보기' : '첫 기록을 세워 보세요'}</small></div>
                <button type="button" data-play="stairs">혼자 오르기</button></div>
                ${staff ? '' : `<div class="stairs-menu"><button type="button" data-duel>1:1 바로 대결</button><button type="button" data-pick>친구와 대결</button><button type="button" data-room>여럿이 대결</button><button type="button" data-skins>스킨</button></div>`}
            </div>
            <div class="game-prizes">${data.prizes.map((p, i) => `<div>${i + 1}등<b>${p}π</b></div>`).join('')}</div>
            <p class="game-left">랭킹 초기화까지 <b>${leftText(data.endsAt - Date.now())}</b> · 상금은 종합 랭킹으로 줘요</p>
            <p class="game-tools"><button type="button" class="small-btn" data-keys>키 설정</button></p>
            <h4 class="game-more">다른 게임</h4>
            <div class="game-list">${GAMES.filter(g => g.id !== 'stairs').map(g => `
                <button type="button" class="game-card" data-play="${g.id}"><canvas width="320" height="200" data-preview="${g.id}"></canvas>
                    <span><b>${g.name}</b><small>${data.mine[g.id] ? `${data.mine[g.id].score}${g.unit} · ${data.mine[g.id].rank}등` : staff ? '연습해 보기' : '아직 기록 없음'}</small></span></button>`).join('')}</div>
            <div class="card">
                <div class="tab-bar">${[GAMES[0], { id: 'pvp', name: '대결' }, { id: 'all', name: '종합' }, ...GAMES.slice(1)].map(g => `<button type="button" class="tab-btn ${tab === g.id ? 'active' : ''}" data-rank="${g.id}">${g.name}</button>`).join('')}</div>
                ${rankRows(rows, duel ? r => `${r.wins}승 ${r.losses}패` : info ? r => `${r.score}${info.unit}` : r => `${r.points}점`, staff && !!info)}
                ${mine && !inTop ? `<p class="muted">나는 지금 ${mine.rank}등이에요.</p>` : ''}
                ${duel ? '<p class="muted">이번 회차에 많이 이긴 순서예요. 여럿이 대결은 1등이 1승이에요. 대결에는 파이가 걸려 있지 않아요.</p>' : info ? '' : '<p class="muted">게임마다 1등 10점, 2등 8점, 3등 6점, 4등 5점… 순으로 점수를 받아 모두 더해요. 여러 게임을 골고루 잘하면 유리해요.</p>'}
            </div>
            ${data.last && data.last.winners.length ? `<div class="card"><h4>지난 랭킹 수상자</h4>${rankRows(data.last.winners, r => `+${r.prize}π`)}</div>` : ''}`;
        el.querySelectorAll('canvas[data-preview]').forEach(preview);
        heroShow(el.querySelector('[data-hero]'));
    }

    // 게임 카드의 그림: 진짜 게임의 첫 화면을 그려서 가운데만 보여준다
    function preview(canvas) {
        const c = canvas.getContext('2d');
        const id = canvas.dataset.preview;
        const game = gameOf(id).make(true);
        const k = 320 / W;
        c.scale(k, k);
        c.translate(0, -({ stairs: 235, stack: 330, runner: 262, memory: 205, fly: 205, dodge: 320, mole: 120, number: 150 }[id]));
        if (id === 'stack') for (let i = 0; i < 60; i++) game.update(0.02);
        try { game.draw(c); } catch (error) { console.error(error); }
    }

    async function refreshRanks() {
        const el = document.getElementById(target);
        if (!el || !currentUser) return;
        const mine = ++asked, who = currentUser;
        try {
            const fresh = await api('ranks');
            if (mine !== asked || who !== currentUser) return;
            fresh.endsAt += Date.now() - fresh.now;   // 기기 시계가 틀려도 남은 시간이 맞게
            data = fresh;
            dataFor = who;
            paintRanks();
        } catch (error) {
            if (mine !== asked) return;
            if (dataFor !== who) el.innerHTML = `<p class="muted">랭킹을 불러오지 못했어요: ${esc(error.message)}</p>`;
        }
    }

    window.renderGames = id => {
        target = id;
        const el = document.getElementById(id);
        if (!el) return;
        if (!el.dataset.wired) {
            el.dataset.wired = '1';
            el.addEventListener('click', async e => {
                const b = e.target.closest('button');
                if (!b) return;
                if (b.dataset.play) openGame(b.dataset.play);
                else if ('keys' in b.dataset) openKeySettings();
                else if ('duel' in b.dataset) openDuel({});
                else if ('pick' in b.dataset) pickRival();
                else if ('room' in b.dataset) openDuel({ room: true });
                else if ('skins' in b.dataset) openSkins();
                else if (b.dataset.rank) { tab = b.dataset.rank; paintRanks(); }
                else if (b.dataset.remove && confirm('이 기록을 지울까요?')) {
                    try { await api('remove', { game: tab, account: b.dataset.remove }); } catch (error) { alert(error.message); }
                    refreshRanks();
                }
            });
        }
        if (dataFor !== currentUser) { data = null; invites = []; el.innerHTML = '<p class="muted">불러오는 중…</p>'; }
        else paintRanks();
        refreshRanks();
        checkInvites();
    };
    window.__games = { make: Object.fromEntries(GAMES.map(g => [g.id, g.make])), playing: () => playing, keys: { loadKeys, saveKeys, addKey, actionOf, codeOf }, skins: { list: SKINS, wornBy } };
})();
