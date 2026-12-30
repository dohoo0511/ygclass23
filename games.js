// 게임 랭킹전: 미니게임 네 개와 랭킹 화면.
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
    // 네 게임에 모두 나오는 주인공 (x 는 가운데, y 는 발밑)
    function hero(c, x, y, face = 1, squash = 0, tilt = 0) {
        c.save();
        c.translate(x, y);
        c.rotate(tilt);
        c.scale(1 + squash, 1 - squash);
        box(c, -11, -6, 8, 7, 3, COLOR.ink);
        box(c, 3, -6, 8, 7, 3, COLOR.ink);
        box(c, -16, -36, 32, 32, 12, COLOR.gold);
        box(c, -16, -36, 32, 9, 8, COLOR.red);
        c.fillStyle = COLOR.ink;
        c.beginPath();
        c.arc(face * 3 - 4, -21, 2.6, 0, 7);
        c.arc(face * 3 + 6, -21, 2.6, 0, 7);
        c.fill();
        c.restore();
    }

    /* ---------- 계단 오르기 ---------- */
    function stairsGame() {
        const SX = 46, SY = 30;
        const xs = [0];
        let dir = 1, pos = 0, face = 1, energy = 1, camX = 0, camY = 0, hop = 0, fall = 0;
        const grow = () => {
            while (xs.length < pos + 30) {
                if (xs.length > 4 && Math.random() < 0.38) dir = -dir;
                xs.push(xs[xs.length - 1] + dir);
            }
        };
        grow();
        const g = {
            score: 0, over: false,
            buttons: ['방향 바꾸기', '오르기'],
            // side 0: 돌아서 오르기, 1: 보던 쪽으로 오르기
            input(side) {
                if (g.over || fall) return;
                if (side === 0) face = -face;
                const ok = xs[pos + 1] - xs[pos] === face;
                pos++;
                hop = 1;
                if (!ok) { fall = 0.01; g.missX = xs[pos - 1] + face; return; }
                g.score = pos;
                energy = Math.min(1, energy + 0.11);
                grow();
            },
            update(dt) {
                if (fall) { fall += dt; if (fall > 0.6) g.over = true; return; }
                if (pos > 0) energy -= dt * Math.min(0.62, 0.17 + pos * 0.0022);
                if (energy <= 0) fall = 0.01;
                hop = Math.max(0, hop - dt * 8);
                const k = Math.min(1, dt * 12);
                camX += (xs[pos] * SX - camX) * k;
                camY += (pos * SY - camY) * k;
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
                const x = fall && g.missX !== undefined ? W / 2 + g.missX * SX - camX : px(pos);
                hero(c, x, py(pos) - hop * 10 + fall * fall * 900, face, 0, fall * 5 * face);
                box(c, 60, 66, W - 120, 12, 6, 'rgba(78,52,46,.35)');
                if (energy > 0) box(c, 60, 66, Math.max(8, (W - 120) * energy), 12, 6, energy > 0.35 ? COLOR.orange : '#E53935');
            }
        };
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

    const GAMES = [
        { id: 'stairs', name: '계단 오르기', unit: '계단', make: stairsGame, how: '다음 계단이 보는 쪽이면 [오르기],\n반대쪽이면 [방향 바꾸기]를 누르세요.\n막대가 다 줄어들면 끝나요.', keys: '키보드: ← 방향 바꾸기, → 오르기' },
        { id: 'stack', name: '블록 쌓기', unit: '층', make: stackGame, how: '움직이는 블록이 딱 맞을 때 누르세요.\n어긋난 만큼 잘려 나가요.', keys: '키보드: 스페이스' },
        { id: 'runner', name: '점프 달리기', unit: '점', make: runnerGame, how: '눌러서 장애물을 뛰어넘으세요.\n공중에서 한 번 더 뛸 수 있어요.', keys: '키보드: 스페이스' },
        { id: 'memory', name: '순서 기억하기', unit: '단계', make: memoryGame, how: '불이 켜지는 순서를 기억했다가\n그대로 누르세요. 갈수록 길어져요.', keys: '' }
    ];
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

    function openGame(id) {
        if (playing) return;
        const info = gameOf(id);
        const user = currentUser;
        const root = document.createElement('div');
        root.className = 'game-overlay';
        root.innerHTML = `<div class="game-box" role="dialog" aria-label="${info.name}">
            <canvas></canvas>
            <div class="game-hud"><span class="game-score">0</span><button type="button" data-act="close">그만하기</button></div>
            <div class="game-panel"></div></div>`;
        document.body.appendChild(root);
        const canvas = root.querySelector('canvas'), panel = root.querySelector('.game-panel'), scoreEl = root.querySelector('.game-score');
        const c = canvas.getContext('2d');
        const dpr = Math.min(3, window.devicePixelRatio || 1);
        canvas.width = W * dpr;
        canvas.height = H * dpr;
        canvas.style.aspectRatio = `${W} / ${H}`;
        c.scale(dpr, dpr);

        let game = info.make(), state = 'ready', token = null, last = 0, frame = 0, shown = -1;
        const paint = () => {
            c.save();
            game.draw(c);
            c.restore();
            if (game.buttons) {
                game.buttons.forEach((label, i) => {
                    box(c, 12 + i * 172, 506, 164, 82, 20, i ? COLOR.deep : COLOR.orange);
                    box(c, 12 + i * 172, 506, 164, 10, 10, 'rgba(255,255,255,.25)');
                    c.fillStyle = '#fff';
                    c.textAlign = 'center';
                    c.font = '700 19px "Noto Sans KR", sans-serif';
                    c.fillText(label, 94 + i * 172, 554);
                });
            }
            if (game.score !== shown) { shown = game.score; scoreEl.textContent = shown; }
        };
        const showPanel = html => { panel.innerHTML = html; panel.hidden = false; };
        const ready = () => showPanel(`<h4>${info.name}</h4><p>${info.how}</p>${info.keys ? `<p><small>${info.keys}</small></p>` : ''}<button type="button" data-act="start">시작</button>`);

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
            document.body.style.overflow = '';
            root.remove();
            playing = null;
            if (currentUser === user) refreshRanks();
        }

        function onKey(e) {
            if (e.key === 'Escape') { close(); return; }
            if (state !== 'play') return;
            const side = e.key === 'ArrowLeft' ? 0 : ['ArrowRight', 'ArrowUp', ' '].includes(e.key) ? 1 : -1;
            if (side < 0) return;
            e.preventDefault();
            if (!e.repeat && id !== 'memory') game.input(side, 0, 0);
        }

        canvas.addEventListener('pointerdown', e => {
            e.preventDefault();
            if (state !== 'play') return;
            const r = canvas.getBoundingClientRect();
            const x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H;
            game.input(x < W / 2 ? 0 : 1, x, y);
        });
        root.addEventListener('click', e => {
            const act = e.target.closest('[data-act]');
            if (!act) return;
            if (act.dataset.act === 'start') start(); else close();
        });
        document.addEventListener('keydown', onKey);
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

    /* ---------- 랭킹 화면 ---------- */
    let target = null, data = null, dataFor = null, tab = 'all', asked = 0;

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
        const rows = info ? data.games[tab] : data.overall;
        const mine = info ? data.mine[tab] : data.myOverall;
        const inTop = rows.some(r => r.account === currentUser);
        el.innerHTML = `
            <div class="game-prizes">${data.prizes.map((p, i) => `<div>${i + 1}등<b>${p}π</b></div>`).join('')}</div>
            <p class="game-left">랭킹 초기화까지 <b>${leftText(data.endsAt - Date.now())}</b> · 상금은 종합 랭킹으로 줘요</p>
            <div class="game-list">${GAMES.map(g => `
                <button type="button" class="game-card" data-play="${g.id}"><canvas width="320" height="200" data-preview="${g.id}"></canvas>
                    <span><b>${g.name}</b><small>${data.mine[g.id] ? `${data.mine[g.id].score}${g.unit} · ${data.mine[g.id].rank}등` : staff ? '연습해 보기' : '아직 기록 없음'}</small></span></button>`).join('')}</div>
            <div class="card">
                <div class="tab-bar">${[{ id: 'all', name: '종합' }, ...GAMES].map(g => `<button type="button" class="tab-btn ${tab === g.id ? 'active' : ''}" data-rank="${g.id}">${g.name}</button>`).join('')}</div>
                ${rankRows(rows, info ? r => `${r.score}${info.unit}` : r => `${r.points}점`, staff && !!info)}
                ${mine && !inTop ? `<p class="muted">나는 지금 ${mine.rank}등이에요.</p>` : ''}
                ${info ? '' : '<p class="muted">게임마다 1등 10점, 2등 8점, 3등 6점, 4등 5점… 순으로 점수를 받아 모두 더해요. 여러 게임을 골고루 잘하면 유리해요.</p>'}
            </div>
            ${data.last && data.last.winners.length ? `<div class="card"><h4>지난 랭킹 수상자</h4>${rankRows(data.last.winners, r => `+${r.prize}π`)}</div>` : ''}`;
        el.querySelectorAll('canvas[data-preview]').forEach(preview);
    }

    // 게임 카드의 그림: 진짜 게임의 첫 화면을 그려서 가운데만 보여준다
    function preview(canvas) {
        const c = canvas.getContext('2d');
        const id = canvas.dataset.preview;
        const game = gameOf(id).make(true);
        const k = 320 / W;
        c.scale(k, k);
        c.translate(0, -({ stairs: 235, stack: 330, runner: 262, memory: 205 }[id]));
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
                else if (b.dataset.rank) { tab = b.dataset.rank; paintRanks(); }
                else if (b.dataset.remove && confirm('이 기록을 지울까요?')) {
                    try { await api('remove', { game: tab, account: b.dataset.remove }); } catch (error) { alert(error.message); }
                    refreshRanks();
                }
            });
        }
        if (dataFor !== currentUser) { data = null; el.innerHTML = '<p class="muted">불러오는 중…</p>'; }
        else paintRanks();
        refreshRanks();
    };
    window.__games = { make: Object.fromEntries(GAMES.map(g => [g.id, g.make])), playing: () => playing };
})();
