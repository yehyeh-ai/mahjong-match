/**
 * 麻將配對 — 核心遊戲邏輯（初階：找一樣 / 進階：找順子・碰牌）
 */
(function (global) {
  'use strict';

  const Tiles = global.MahjongTiles;
  const AudioFX = global.MahjongAudio;

  const QUESTIONS_PER_ROUND = 8;

  // ---------------- 共用工具 ----------------
  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function pickRandom(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  // ---------------- 慶祝紙花粒子 ----------------
  const Confetti = (() => {
    let canvas, ctx, particles = [], rafId = null;

    function init() {
      canvas = document.getElementById('confetti-canvas');
      if (!canvas) return;
      ctx = canvas.getContext('2d');
      resize();
      window.addEventListener('resize', resize);
    }

    function resize() {
      if (!canvas) return;
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    }

    function burst() {
      if (!canvas || !ctx) return;
      resize();
      const colors = ['#ffd966', '#6ee7b7', '#f59e0b', '#f87171', '#93c5fd', '#fffdf7'];
      particles = [];
      for (let i = 0; i < 85; i++) {
        particles.push({
          x: canvas.width * (0.2 + Math.random() * 0.6),
          y: canvas.height * 0.35 + (Math.random() - 0.5) * 90,
          vx: (Math.random() - 0.5) * 10,
          vy: -4 - Math.random() * 8,
          size: 7 + Math.random() * 7,
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.25,
          color: colors[i % colors.length],
          life: 1
        });
      }
      if (rafId) cancelAnimationFrame(rafId);
      animate();
    }

    function animate() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let alive = false;
      for (const p of particles) {
        if (p.life <= 0) continue;
        alive = true;
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.24;
        p.rot += p.vRot;
        p.life -= 0.011;

        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.62);
        ctx.restore();
      }
      if (alive) {
        rafId = requestAnimationFrame(animate);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        rafId = null;
      }
    }

    function stop() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (ctx && canvas) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }

    return { init, burst, stop };
  })();

  // ---------------- 遊戲狀態 ----------------
  const state = {
    screen: 'home', // 'home' | 'beginner' | 'advanced'

    // 初階狀態
    beginner: {
      tileCount: 12, // 12 or 16
      level: 1,
      cards: [], // { uid, tile, matched, el }
      selectedUids: [],
      matchedPairs: 0,
      totalPairs: 6,
      locked: false,
      hintsUsed: 0,
      sessionToken: 0
    },

    // 進階狀態
    advanced: {
      subMode: 'mixed', // 'mixed' | 'pong' | 'chow'
      questionIndex: 0, // 0 .. QUESTIONS_PER_ROUND - 1
      roundNumber: 1,
      currentQuestion: null, // { type: 'pong'|'chow', targetTile, candidates: [{ uid, tile, isSolution }] }
      selectedUids: [],
      locked: false,
      hintsUsed: 0,
      nextTimer: null,
      questionToken: 0
    },

    // 專業對弈預設變體
    proVariant: 'duel' // 'duel' | 'solo' | 'four'
  };

  // ---------------- DOM 參照 ----------------
  const dom = {};

  function cacheDom() {
    dom.screens = {
      home: document.getElementById('home-screen'),
      beginner: document.getElementById('beginner-screen'),
      advanced: document.getElementById('advanced-screen'),
      pro: document.getElementById('pro-screen')
    };

    dom.heroTiles = document.getElementById('hero-tiles');

    // 初階
    dom.beginnerLevelText = document.getElementById('beginner-level-text');
    dom.beginnerProgressText = document.getElementById('beginner-progress-text');
    dom.beginnerProgressFill = document.getElementById('beginner-progress-fill');
    dom.beginnerCountToggle = document.getElementById('beginner-count-toggle');
    dom.beginnerCountLabel = document.getElementById('beginner-count-label');
    dom.beginnerStatusBanner = document.getElementById('beginner-status-banner');
    dom.beginnerBoardWrap = document.getElementById('beginner-board-wrap');
    dom.beginnerBoard = document.getElementById('beginner-board');
    dom.beginnerHintBtn = document.getElementById('beginner-hint-btn');
    dom.beginnerRestartBtn = document.getElementById('beginner-restart-btn');

    // 進階
    dom.advancedModeLabel = document.getElementById('advanced-mode-label');
    dom.advancedTypeBtnText = document.getElementById('advanced-type-btn-text');
    dom.advancedTypeCycle = document.getElementById('advanced-type-cycle');
    dom.advancedProgressText = document.getElementById('advanced-progress-text');
    dom.advancedProgressFill = document.getElementById('advanced-progress-fill');
    dom.advancedGoalBadge = document.getElementById('advanced-goal-badge');
    dom.advancedGoalDesc = document.getElementById('advanced-goal-desc');
    dom.meldTray = document.getElementById('meld-tray');
    dom.meldSlot0 = document.getElementById('meld-slot-0');
    dom.meldSlot1 = document.getElementById('meld-slot-1');
    dom.meldSlot2 = document.getElementById('meld-slot-2');
    dom.targetTileHolder = document.getElementById('target-tile-holder');
    dom.pickSlot1 = document.getElementById('pick-slot-1');
    dom.pickSlot2 = document.getElementById('pick-slot-2');
    dom.advancedFeedback = document.getElementById('advanced-feedback');
    dom.advancedClearBtn = document.getElementById('advanced-clear-btn');
    dom.candidateBoardWrap = document.getElementById('candidate-board-wrap');
    dom.candidateBoard = document.getElementById('candidate-board');
    dom.advancedHintBtn = document.getElementById('advanced-hint-btn');
    dom.advancedRestartBtn = document.getElementById('advanced-restart-btn');

    // 慶祝視窗
    dom.modal = document.getElementById('celebration-modal');
    dom.modalTitle = document.getElementById('modal-title');
    dom.modalDesc = document.getElementById('modal-desc');
    dom.modalStats = document.getElementById('modal-stats');
    dom.modalNextBtn = document.getElementById('modal-next-btn');
    dom.modalSecondaryBtn = document.getElementById('modal-secondary-btn');
    dom.modalHomeBtn = document.getElementById('modal-home-btn');
  }

  // ---------------- 畫面切換 ----------------
  function showScreen(name) {
    if (state.advanced.nextTimer) {
      clearTimeout(state.advanced.nextTimer);
      state.advanced.nextTimer = null;
    }
    if (name !== 'pro' && global.ProMahjong) {
      global.ProMahjong.stop();
    }
    hideModal();
    state.screen = name;

    Object.entries(dom.screens).forEach(([key, el]) => {
      el.classList.toggle('screen--active', key === name);
    });

    requestAnimationFrame(() => {
      if (name === 'beginner') layoutBeginnerGrid();
      if (name === 'advanced') layoutAdvancedArea();
    });
  }

  // ---------------- 首頁裝飾麻將牌 ----------------
  function renderHeroTiles() {
    const sampleIds = ['dragon-zhong', 'wan-3', 'tong-1', 'flower-chun'];
    dom.heroTiles.innerHTML = '';
    sampleIds.forEach((id) => {
      const tile = Tiles.getById(id);
      const el = Tiles.createTileElement(tile, { tag: 'div', extraClass: 'mahjong-tile--static' });
      dom.heroTiles.appendChild(el);
    });
  }

  // ---------------- 全螢幕與音效 ----------------
  function syncSoundUI() {
    const on = AudioFX.enabled;
    document.querySelectorAll('[data-sound-icon]').forEach((el) => {
      el.textContent = on ? '🔊' : '🔇';
    });
    document.querySelectorAll('[data-sound-label]').forEach((el) => {
      el.textContent = on ? '音效開' : '靜音';
    });
    document.querySelectorAll('[data-action="toggle-sound"]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(on));
    });
  }

  function syncFullscreenUI() {
    const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    document.querySelectorAll('[data-fs-icon]').forEach((el) => {
      el.textContent = isFs ? '🗗' : '⛶';
    });
    document.querySelectorAll('[data-fs-label]').forEach((el) => {
      el.textContent = isFs ? '退出全螢幕' : '全螢幕';
    });
  }

  function toggleFullscreen() {
    const docEl = document.documentElement;
    const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    if (!isFs) {
      const req = docEl.requestFullscreen || docEl.webkitRequestFullscreen;
      if (req) {
        Promise.resolve(req.call(docEl)).catch(() => {});
      }
    } else {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) {
        Promise.resolve(exit.call(document)).catch(() => {});
      }
    }
  }

  // ========================================================================
  // 初階模式：找一樣（12 或 16 張）
  // ========================================================================
  function pickBeginnerTileSet(pairCount, level) {
    const dragons = Tiles.getBySuit('dragon');
    const flowers = Tiles.getBySuit('flower');
    const wans = Tiles.getBySuit('wan');
    const tongs = Tiles.getBySuit('tong');
    const tiaos = Tiles.getBySuit('tiao');

    let pool = [];
    if (level === 1) {
      // 第一關：特徵鮮明、一眼易辨
      pool = shuffle([
        ...shuffle(dragons).slice(0, 2),
        ...shuffle(flowers).slice(0, 2),
        ...shuffle(wans).slice(0, 3),
        Tiles.getById('tong-1'),
        Tiles.getById('tiao-1'),
        ...shuffle(tongs.slice(1)).slice(0, 1),
        ...shuffle(tiaos.slice(1)).slice(0, 1)
      ]);
    } else if (level === 2) {
      // 第二關：五類均衡
      pool = shuffle([
        ...shuffle(dragons).slice(0, 2),
        ...shuffle(flowers).slice(0, 2),
        ...shuffle(wans).slice(0, 3),
        ...shuffle(tongs).slice(0, 3),
        ...shuffle(tiaos).slice(0, 3)
      ]);
    } else {
      // 第三關以上：全牌組隨機並保留適度筒條視覺辨識挑戰
      pool = shuffle([
        ...shuffle(tongs).slice(0, 4),
        ...shuffle(tiaos).slice(0, 4),
        ...shuffle(wans).slice(0, 3),
        ...shuffle(dragons).slice(0, 2),
        ...shuffle(flowers).slice(0, 2)
      ]);
    }

    // 去重並取足 pairCount 張
    const unique = [];
    const seen = new Set();
    for (const t of pool) {
      if (t && !seen.has(t.id)) {
        seen.add(t.id);
        unique.push(t);
      }
      if (unique.length === pairCount) break;
    }

    // 保底補齊
    if (unique.length < pairCount) {
      for (const t of shuffle(Tiles.BASIC_TILES)) {
        if (!seen.has(t.id)) {
          seen.add(t.id);
          unique.push(t);
        }
        if (unique.length === pairCount) break;
      }
    }

    return unique;
  }

  function startBeginnerGame(resetLevel = false) {
    if (resetLevel) {
      state.beginner.level = 1;
    }
    const b = state.beginner;
    b.sessionToken += 1;
    const pairCount = b.tileCount / 2;
    b.totalPairs = pairCount;
    b.matchedPairs = 0;
    b.selectedUids = [];
    b.locked = false;
    b.hintsUsed = 0;

    const chosenTiles = pickBeginnerTileSet(pairCount, b.level);
    const deck = [];
    let uidCounter = 1;
    chosenTiles.forEach((tile) => {
      deck.push({ uid: `b-${uidCounter++}`, tile, matched: false, el: null });
      deck.push({ uid: `b-${uidCounter++}`, tile, matched: false, el: null });
    });

    b.cards = shuffle(deck);
    renderBeginnerBoard();
    updateBeginnerHeader();
    setBeginnerBanner('點選兩張一模一樣的麻將牌即可配對消除');
    showScreen('beginner');
  }

  function renderBeginnerBoard() {
    const b = state.beginner;
    dom.beginnerBoard.innerHTML = '';

    b.cards.forEach((card) => {
      const slot = document.createElement('div');
      slot.className = 'tile-slot';
      const tileEl = Tiles.createTileElement(card.tile);
      tileEl.dataset.uid = card.uid;
      tileEl.addEventListener('click', () => handleBeginnerTileClick(card.uid));
      card.el = tileEl;
      slot.appendChild(tileEl);
      dom.beginnerBoard.appendChild(slot);
    });

    layoutBeginnerGrid();
  }

  function layoutBeginnerGrid() {
    if (!dom.beginnerBoardWrap || state.screen !== 'beginner') return;
    const rect = dom.beginnerBoardWrap.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const count = state.beginner.tileCount;
    const isLandscape = rect.width >= rect.height;

    // 候選網格方案，選擇能讓麻將牌面積最大的排列
    const candidates = count === 12
      ? (isLandscape ? [[4, 3], [6, 2]] : [[3, 4]])
      : (isLandscape ? [[4, 4], [8, 2]] : [[4, 4]]);

    const gap = Math.max(10, Math.min(20, Math.round(Math.min(rect.width, rect.height) * 0.025)));
    const depthPad = 14; // 預留立體牌底陰影高度

    let best = { cols: 4, rows: count / 4, w: 90, h: 120 };
    let bestScore = 0;

    for (const [cols, rows] of candidates) {
      const availW = rect.width - gap * (cols - 1) - 12;
      const availH = rect.height - gap * (rows - 1) - depthPad * rows - 10;
      const maxW = availW / cols;
      const maxH = availH / rows;
      // 麻將牌比例 3 : 4
      const tileH = Math.min(maxH, maxW * (4 / 3));
      const tileW = tileH * (3 / 4);
      // 優先給較方正易掃視的 4x3 / 4x4 些微加權，除非寬排大很多
      const balanceBias = cols <= 4 ? 1.08 : 1.0;
      const score = tileH * balanceBias;
      if (score > bestScore && tileH > 40) {
        bestScore = score;
        best = { cols, rows, w: Math.floor(tileW), h: Math.floor(tileH) };
      }
    }

    dom.beginnerBoard.style.gridTemplateColumns = `repeat(${best.cols}, ${best.w}px)`;
    dom.beginnerBoard.style.gap = `${gap}px`;
    document.documentElement.style.setProperty('--tile-w', `${best.w}px`);
    document.documentElement.style.setProperty('--tile-h', `${best.h}px`);
  }

  function updateBeginnerHeader() {
    const b = state.beginner;
    dom.beginnerLevelText.textContent = `第 ${b.level} 關`;
    dom.beginnerCountLabel.textContent = `${b.tileCount} 張`;
    dom.beginnerProgressText.textContent = `${b.matchedPairs} / ${b.totalPairs} 對`;
    const pct = Math.round((b.matchedPairs / b.totalPairs) * 100);
    dom.beginnerProgressFill.style.width = `${pct}%`;
  }

  function setBeginnerBanner(text, variant = '') {
    dom.beginnerStatusBanner.textContent = text;
    dom.beginnerStatusBanner.className = 'status-banner' + (variant ? ` status-banner--${variant}` : '');
  }

  function clearBeginnerHints() {
    state.beginner.cards.forEach((c) => {
      if (c.el) c.el.classList.remove('is-hint');
    });
  }

  function handleBeginnerTileClick(uid) {
    const b = state.beginner;
    if (b.locked) return;

    const card = b.cards.find((c) => c.uid === uid);
    if (!card || card.matched) return;

    clearBeginnerHints();

    // 再次點選已選牌 → 取消選取
    if (b.selectedUids.includes(uid)) {
      b.selectedUids = b.selectedUids.filter((id) => id !== uid);
      card.el.classList.remove('is-selected');
      AudioFX.playDeselect();
      return;
    }

    b.selectedUids.push(uid);
    card.el.classList.add('is-selected');
    AudioFX.playSelect();

    if (b.selectedUids.length < 2) {
      setBeginnerBanner(`已選「${card.tile.name}」，再找一張相同的牌`);
      return;
    }

    // 比對兩張牌
    b.locked = true;
    const token = b.sessionToken;
    const [first, second] = b.selectedUids.map((id) => b.cards.find((c) => c.uid === id));

    if (first.tile.id === second.tile.id) {
      // 配對成功
      AudioFX.playMatch();
      first.matched = true;
      second.matched = true;
      b.matchedPairs += 1;
      updateBeginnerHeader();
      setBeginnerBanner(`配對成功！找到一對「${first.tile.name}」`, 'success');

      first.el.classList.remove('is-selected');
      second.el.classList.remove('is-selected');
      first.el.classList.add('is-matching');
      second.el.classList.add('is-matching');

      setTimeout(() => {
        if (b.sessionToken !== token) return;
        first.el.classList.remove('is-matching');
        second.el.classList.remove('is-matching');
        first.el.classList.add('is-matched');
        second.el.classList.add('is-matched');
        first.el.disabled = true;
        second.el.disabled = true;
        b.selectedUids = [];
        b.locked = false;

        if (b.matchedPairs >= b.totalPairs) {
          handleBeginnerWin();
        }
      }, 320);
    } else {
      // 配對不同：柔和晃動提示，不扣分
      AudioFX.playMismatch();
      setBeginnerBanner(`「${first.tile.name}」與「${second.tile.name}」不太一樣，再找找看！`, 'gentle');
      first.el.classList.add('is-mismatch');
      second.el.classList.add('is-mismatch');

      setTimeout(() => {
        if (b.sessionToken !== token) return;
        first.el.classList.remove('is-selected', 'is-mismatch');
        second.el.classList.remove('is-selected', 'is-mismatch');
        b.selectedUids = [];
        b.locked = false;
      }, 560);
    }
  }

  function showBeginnerHint() {
    const b = state.beginner;
    if (b.locked) return;
    clearBeginnerHints();

    const remaining = b.cards.filter((c) => !c.matched);
    if (remaining.length < 2) return;

    // 若已選了一張，優先提示它的配對對象
    let pair = null;
    if (b.selectedUids.length === 1) {
      const picked = remaining.find((c) => c.uid === b.selectedUids[0]);
      if (picked) {
        const mate = remaining.find((c) => c.uid !== picked.uid && c.tile.id === picked.tile.id);
        if (mate) pair = [picked, mate];
      }
    }

    if (!pair) {
      const first = remaining[0];
      const mate = remaining.find((c) => c.uid !== first.uid && c.tile.id === first.tile.id);
      if (mate) pair = [first, mate];
    }

    if (pair) {
      b.hintsUsed += 1;
      AudioFX.playHint();
      pair.forEach((c) => c.el.classList.add('is-hint'));
      setBeginnerBanner(`提示：試著看看發亮的這兩張「${pair[0].tile.name}」`);
    }
  }

  function handleBeginnerWin() {
    const b = state.beginner;
    AudioFX.playWin();
    Confetti.burst();

    const altCount = b.tileCount === 12 ? 16 : 12;
    showModal({
      title: `第 ${b.level} 關完成！`,
      desc: '所有麻將牌都順利配對完畢，眼力與專注度都很棒！',
      stats: [`完成 ${b.totalPairs} 對`, `${b.tileCount} 張模式`],
      nextLabel: `挑戰第 ${b.level + 1} 關`,
      secondaryLabel: `改玩 ${altCount} 張模式`,
      onNext: () => {
        b.level += 1;
        startBeginnerGame(false);
      },
      onSecondary: () => {
        b.tileCount = altCount;
        syncHomeOptionPills();
        startBeginnerGame(false);
      }
    });
  }

  // ========================================================================
  // 進階模式：找順子／碰牌
  // ========================================================================
  const SUBMODE_LABELS = {
    mixed: '混合出題',
    pong: '只玩碰牌',
    chow: '只玩順子'
  };

  const SUBMODE_SHORT = {
    mixed: '混合',
    pong: '碰牌',
    chow: '順子'
  };

  function generateAdvancedQuestion(qIndex) {
    const subMode = state.advanced.subMode;
    let type = subMode;
    if (subMode === 'mixed') {
      // 混合出題：前兩題各一題碰牌與順子，之後交替且帶變化
      type = qIndex % 2 === 0 ? 'pong' : 'chow';
    }

    // 前 4 題 6 張候選牌，後 4 題 8 張候選牌，循序漸進
    const candidateCount = qIndex < 4 ? 6 : 8;
    const numericSuits = ['wan', 'tong', 'tiao'];

    if (type === 'pong') {
      const pongPool = Tiles.BASIC_TILES.filter((t) => t.suit !== 'flower');
      const targetTile = pickRandom(pongPool);

      const candidates = [
        { uid: 'c-sol-1', tile: targetTile, isSolution: true },
        { uid: 'c-sol-2', tile: targetTile, isSolution: true }
      ];

      // 挑干擾牌：2~3 張同花色相近牌 + 其他花色牌（絕不再多放第 3 張目標牌）
      const sameSuit = shuffle(pongPool.filter((t) => t.suit === targetTile.suit && t.id !== targetTile.id));
      const otherSuit = shuffle(pongPool.filter((t) => t.suit !== targetTile.suit));

      const distractorPool = [
        ...sameSuit.slice(0, Math.min(3, candidateCount - 2)),
        ...otherSuit
      ];

      const usedDistractorIds = new Set();
      let dIdx = 1;
      for (const t of distractorPool) {
        if (candidates.length >= candidateCount) break;
        if (t.id === targetTile.id || usedDistractorIds.has(t.id)) continue;
        usedDistractorIds.add(t.id);
        candidates.push({ uid: `c-d-${dIdx++}`, tile: t, isSolution: false });
      }

      return {
        type: 'pong',
        targetTile,
        candidates: shuffle(candidates)
      };
    }

    // 順子出題
    const suit = pickRandom(numericSuits);
    const targetValue = 1 + Math.floor(Math.random() * 9);
    const targetTile = Tiles.getById(`${suit}-${targetValue}`);

    // 找出所有包含 targetValue 的合法順子起點 (start, start+1, start+2)
    const validStarts = [];
    for (let s = Math.max(1, targetValue - 2); s <= Math.min(7, targetValue); s++) {
      validStarts.push(s);
    }
    const chosenStart = pickRandom(validStarts);
    const seqValues = [chosenStart, chosenStart + 1, chosenStart + 2];
    const neededValues = seqValues.filter((v) => v !== targetValue);

    const candidates = neededValues.map((v, idx) => ({
      uid: `c-sol-${idx + 1}`,
      tile: Tiles.getById(`${suit}-${v}`),
      isSolution: true
    }));

    const usedIds = new Set(candidates.map((c) => c.tile.id));
    usedIds.add(targetTile.id);

    // 干擾牌：優先放不同花色（避免無意間出現太多同花色歧義，同時放 1-2 張同花色不連續的數字）
    const sameSuitFar = shuffle(
      Tiles.getBySuit(suit).filter((t) => !usedIds.has(t.id) && Math.abs(t.value - targetValue) >= 3)
    );
    const otherNumeric = shuffle(
      Tiles.ALL_TILES.filter((t) => numericSuits.includes(t.suit) && t.suit !== suit)
    );
    const dragons = shuffle(Tiles.getBySuit('dragon'));

    const distractorPool = [
      ...sameSuitFar.slice(0, 2),
      ...otherNumeric.slice(0, 5),
      ...dragons
    ];

    let dIdx = 1;
    for (const t of distractorPool) {
      if (candidates.length >= candidateCount) break;
      if (usedIds.has(t.id)) continue;
      usedIds.add(t.id);
      candidates.push({ uid: `c-d-${dIdx++}`, tile: t, isSolution: false });
    }

    return {
      type: 'chow',
      targetTile,
      candidates: shuffle(candidates)
    };
  }

  function startAdvancedGame(resetRound = false) {
    const a = state.advanced;
    if (a.nextTimer) {
      clearTimeout(a.nextTimer);
      a.nextTimer = null;
    }
    if (resetRound) {
      a.roundNumber = 1;
    }
    a.questionIndex = 0;
    a.hintsUsed = 0;
    loadAdvancedQuestion();
    showScreen('advanced');
  }

  function loadAdvancedQuestion() {
    const a = state.advanced;
    if (a.nextTimer) {
      clearTimeout(a.nextTimer);
      a.nextTimer = null;
    }
    a.questionToken += 1;
    a.selectedUids = [];
    a.locked = false;
    a.currentQuestion = generateAdvancedQuestion(a.questionIndex);

    updateAdvancedHeader();
    renderAdvancedQuestion();
    layoutAdvancedArea();
  }

  function updateAdvancedHeader() {
    const a = state.advanced;
    dom.advancedModeLabel.textContent = SUBMODE_LABELS[a.subMode];
    dom.advancedTypeBtnText.textContent = SUBMODE_SHORT[a.subMode];
    dom.advancedProgressText.textContent = `第 ${a.questionIndex + 1} / ${QUESTIONS_PER_ROUND} 題`;
    const pct = Math.round((a.questionIndex / QUESTIONS_PER_ROUND) * 100);
    dom.advancedProgressFill.style.width = `${pct}%`;
  }

  function renderAdvancedQuestion() {
    const q = state.advanced.currentQuestion;
    dom.meldTray.classList.remove('is-success', 'is-error');
    dom.advancedClearBtn.hidden = true;

    if (q.type === 'pong') {
      dom.advancedGoalBadge.textContent = '本題目標：找碰牌';
      dom.advancedGoalBadge.className = 'goal-badge goal-badge--pong';
      dom.advancedGoalDesc.textContent = `請從下方選出 2 張「${q.targetTile.name}」，湊成三張一模一樣`;
    } else {
      dom.advancedGoalBadge.textContent = '本題目標：找順子';
      dom.advancedGoalBadge.className = 'goal-badge';
      dom.advancedGoalDesc.textContent = `請從下方選出 2 張牌，和「${q.targetTile.name}」湊成同花色連續三張`;
    }

    // 渲染題目牌並重設三個欄位標籤
    dom.meldSlot0.querySelector('.meld-slot__tag').textContent = '題目牌';
    dom.meldSlot1.querySelector('.meld-slot__tag').textContent = '選擇 1';
    dom.meldSlot2.querySelector('.meld-slot__tag').textContent = '選擇 2';
    dom.targetTileHolder.innerHTML = '';
    dom.targetTileHolder.appendChild(
      Tiles.createTileElement(q.targetTile, { tag: 'div', extraClass: 'mahjong-tile--static' })
    );

    renderMeldPickSlots();
    setAdvancedFeedback('');

    // 渲染下方候選牌
    dom.candidateBoard.innerHTML = '';
    q.candidates.forEach((cand) => {
      const slot = document.createElement('div');
      slot.className = 'candidate-slot';
      const el = Tiles.createTileElement(cand.tile);
      el.dataset.uid = cand.uid;
      el.addEventListener('click', () => handleCandidateClick(cand.uid));
      cand.el = el;
      slot.appendChild(el);
      dom.candidateBoard.appendChild(slot);
    });
  }

  function renderMeldPickSlots(sortedSuccessTiles = null) {
    const a = state.advanced;
    const q = a.currentQuestion;

    if (sortedSuccessTiles) {
      // 成功時，把三張牌依序（順子由小到大）展示在上方三格，並同步更新標籤
      const holders = [dom.targetTileHolder, dom.pickSlot1, dom.pickSlot2];
      const slots = [dom.meldSlot0, dom.meldSlot1, dom.meldSlot2];
      const successTags = q.type === 'pong'
        ? ['碰牌 1', '碰牌 2', '碰牌 3']
        : ['順子 1', '順子 2', '順子 3'];
      sortedSuccessTiles.forEach((tile, idx) => {
        holders[idx].innerHTML = '';
        holders[idx].appendChild(
          Tiles.createTileElement(tile, { tag: 'div', extraClass: 'mahjong-tile--static' })
        );
        slots[idx].querySelector('.meld-slot__tag').textContent = successTags[idx];
        slots[idx].classList.add('is-filled');
      });
      return;
    }

    // 一般狀態：題目牌在 slot 0，已選牌在 slot 1、2
    const picked = a.selectedUids.map((uid) => q.candidates.find((c) => c.uid === uid));
    const slots = [
      { box: dom.meldSlot1, holder: dom.pickSlot1, item: picked[0] },
      { box: dom.meldSlot2, holder: dom.pickSlot2, item: picked[1] }
    ];

    slots.forEach(({ box, holder, item }) => {
      holder.innerHTML = '';
      if (item) {
        box.classList.add('is-filled');
        holder.appendChild(
          Tiles.createTileElement(item.tile, { tag: 'div', extraClass: 'mahjong-tile--static' })
        );
      } else {
        box.classList.remove('is-filled');
        holder.innerHTML = '<span class="slot-placeholder">？</span>';
      }
    });

    dom.advancedClearBtn.hidden = a.selectedUids.length === 0;
  }

  function setAdvancedFeedback(text, variant = '') {
    dom.advancedFeedback.textContent = text;
    dom.advancedFeedback.className = 'feedback-bar' + (variant ? ` feedback-bar--${variant}` : '');
  }

  function clearAdvancedHints() {
    if (!state.advanced.currentQuestion) return;
    state.advanced.currentQuestion.candidates.forEach((c) => {
      if (c.el) c.el.classList.remove('is-hint');
    });
  }

  function validateAdvancedSelection(question, tileA, tileB) {
    const T = question.targetTile;
    if (question.type === 'pong') {
      const ok = tileA.id === T.id && tileB.id === T.id;
      return { ok, ordered: [T, tileA, tileB] };
    }
    // 順子：同花色（萬/筒/條）且三個數字相連
    if (tileA.suit === T.suit && tileB.suit === T.suit) {
      const trio = [T, tileA, tileB].sort((x, y) => x.value - y.value);
      const ok = trio[1].value === trio[0].value + 1 && trio[2].value === trio[1].value + 1;
      return { ok, ordered: trio };
    }
    return { ok: false, ordered: [T, tileA, tileB] };
  }

  function handleCandidateClick(uid) {
    const a = state.advanced;
    if (a.locked || !a.currentQuestion) return;

    const cand = a.currentQuestion.candidates.find((c) => c.uid === uid);
    if (!cand) return;

    clearAdvancedHints();

    if (a.selectedUids.includes(uid)) {
      a.selectedUids = a.selectedUids.filter((id) => id !== uid);
      cand.el.classList.remove('is-selected');
      AudioFX.playDeselect();
      renderMeldPickSlots();
      setAdvancedFeedback('');
      return;
    }

    if (a.selectedUids.length >= 2) return;

    a.selectedUids.push(uid);
    cand.el.classList.add('is-selected');
    AudioFX.playSelect();
    renderMeldPickSlots();

    if (a.selectedUids.length === 1) {
      setAdvancedFeedback(`已選「${cand.tile.name}」，請再選 1 張牌`);
      return;
    }

    // 選滿 2 張 → 驗證
    a.locked = true;
    const qToken = a.questionToken;
    const [pick1, pick2] = a.selectedUids.map((id) => a.currentQuestion.candidates.find((c) => c.uid === id));
    const result = validateAdvancedSelection(a.currentQuestion, pick1.tile, pick2.tile);

    if (result.ok) {
      AudioFX.playMatch();
      dom.meldTray.classList.add('is-success');
      renderMeldPickSlots(result.ordered);

      if (a.currentQuestion.type === 'pong') {
        setAdvancedFeedback(`碰！組合完成：三張「${a.currentQuestion.targetTile.name}」`, 'success');
      } else {
        const seqNames = result.ordered.map((t) => t.name).join('・');
        setAdvancedFeedback(`順子完成！${seqNames}`, 'success');
      }

      const nextPct = Math.round(((a.questionIndex + 1) / QUESTIONS_PER_ROUND) * 100);
      dom.advancedProgressFill.style.width = `${nextPct}%`;

      a.nextTimer = setTimeout(() => {
        if (a.questionToken !== qToken) return;
        a.nextTimer = null;
        a.questionIndex += 1;
        if (a.questionIndex >= QUESTIONS_PER_ROUND) {
          handleAdvancedWin();
        } else {
          loadAdvancedQuestion();
        }
      }, 1350);
    } else {
      AudioFX.playMismatch();
      dom.meldTray.classList.add('is-error');
      pick1.el.classList.add('is-mismatch');
      pick2.el.classList.add('is-mismatch');

      if (a.currentQuestion.type === 'pong') {
        setAdvancedFeedback(`再試試看喔！碰牌需要兩張都和「${a.currentQuestion.targetTile.name}」一樣`, 'gentle');
      } else {
        setAdvancedFeedback(`差一點點！順子需要同花色、數字連在一起的三張牌`, 'gentle');
      }

      setTimeout(() => {
        if (a.questionToken !== qToken) return;
        dom.meldTray.classList.remove('is-error');
        pick1.el.classList.remove('is-selected', 'is-mismatch');
        pick2.el.classList.remove('is-selected', 'is-mismatch');
        a.selectedUids = [];
        a.locked = false;
        renderMeldPickSlots();
      }, 950);
    }
  }

  function showAdvancedHint() {
    const a = state.advanced;
    if (a.locked || !a.currentQuestion) return;

    const solutionCands = a.currentQuestion.candidates.filter((c) => c.isSolution);
    const unpickedSolutions = solutionCands.filter((c) => !a.selectedUids.includes(c.uid));
    const unhinted = unpickedSolutions.filter((c) => !c.el.classList.contains('is-hint'));

    const targetToHint = unhinted[0] || unpickedSolutions[0] || solutionCands[0];
    if (targetToHint) {
      a.hintsUsed += 1;
      AudioFX.playHint();
      targetToHint.el.classList.add('is-hint');
      setAdvancedFeedback(`提示：可以試試看發亮的「${targetToHint.tile.name}」`);
    }
  }

  function handleAdvancedWin() {
    const a = state.advanced;
    AudioFX.playWin();
    Confetti.burst();

    showModal({
      title: '太棒了！本輪全部完成！',
      desc: `您順利完成了 ${QUESTIONS_PER_ROUND} 題組合練習，思緒清晰又專注！`,
      stats: [`完成 ${QUESTIONS_PER_ROUND} 題`, SUBMODE_LABELS[a.subMode]],
      nextLabel: '再玩一輪新題目',
      secondaryLabel: '切換初階《找一樣》',
      onNext: () => {
        a.roundNumber += 1;
        startAdvancedGame(false);
      },
      onSecondary: () => {
        startBeginnerGame(false);
      }
    });
  }

  function layoutAdvancedArea() {
    if (state.screen !== 'advanced' || !dom.candidateBoardWrap) return;

    // 1. 計算上方題目牌尺寸（隨視窗高度平滑縮放，確保上下不擠壓）
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const targetH = Math.max(88, Math.min(152, Math.round(vh * 0.195), Math.round((vw - 120) / 3 * (4 / 3))));
    const targetW = Math.round(targetH * (3 / 4));
    document.documentElement.style.setProperty('--adv-target-w', `${targetW}px`);
    document.documentElement.style.setProperty('--adv-target-h', `${targetH}px`);

    // 2. 等上方高度確定後再計算下方候選牌最佳排布
    requestAnimationFrame(() => {
      if (state.screen !== 'advanced') return;
      const rect = dom.candidateBoardWrap.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const count = state.advanced.currentQuestion ? state.advanced.currentQuestion.candidates.length : 6;
      const gap = Math.max(10, Math.min(22, Math.round(Math.min(rect.width, rect.height) * 0.04)));
      const depthPad = 14;

      const layouts = count === 6
        ? [[6, 1], [3, 2]]
        : [[8, 1], [4, 2]];

      let best = { cols: count === 6 ? 6 : 4, rows: count === 6 ? 1 : 2, w: 96, h: 128 };
      let bestH = 0;

      for (const [cols, rows] of layouts) {
        const availW = rect.width - gap * (cols - 1) - 16;
        const availH = rect.height - gap * (rows - 1) - depthPad * rows - 8;
        const maxW = availW / cols;
        const maxH = availH / rows;
        const tileH = Math.min(maxH, maxW * (4 / 3), 186);
        const tileW = tileH * (3 / 4);
        if (tileH > bestH && tileH > 44) {
          bestH = tileH;
          best = { cols, rows, w: Math.floor(tileW), h: Math.floor(tileH) };
        }
      }

      dom.candidateBoard.style.gridTemplateColumns = `repeat(${best.cols}, ${best.w}px)`;
      dom.candidateBoard.style.gap = `${gap}px`;
      document.documentElement.style.setProperty('--adv-cand-w', `${best.w}px`);
      document.documentElement.style.setProperty('--adv-cand-h', `${best.h}px`);
    });
  }

  // ---------------- 慶祝視窗控制 ----------------
  let modalHandlers = { onNext: null, onSecondary: null };

  function showModal({ title, desc, stats, nextLabel, secondaryLabel, onNext, onSecondary }) {
    dom.modalTitle.textContent = title;
    dom.modalDesc.textContent = desc;
    dom.modalStats.innerHTML = stats.map((s) => `<span class="stat-pill">${s}</span>`).join('');
    dom.modalNextBtn.textContent = nextLabel;
    dom.modalSecondaryBtn.textContent = secondaryLabel;
    modalHandlers = { onNext, onSecondary };
    dom.modal.hidden = false;
  }

  function hideModal() {
    dom.modal.hidden = true;
    Confetti.stop();
  }

  // ---------------- 首頁選項同步 ----------------
  function syncHomeOptionPills() {
    document.querySelectorAll('[data-beginner-count]').forEach((btn) => {
      const val = Number(btn.dataset.beginnerCount);
      btn.classList.toggle('pill-btn--active', val === state.beginner.tileCount);
    });
    document.querySelectorAll('[data-advanced-type]').forEach((btn) => {
      btn.classList.toggle('pill-btn--active', btn.dataset.advancedType === state.advanced.subMode);
    });
    document.querySelectorAll('[data-pro-variant]').forEach((btn) => {
      btn.classList.toggle('pill-btn--active', btn.dataset.proVariant === state.proVariant);
    });
  }

  // ---------------- 綁定事件 ----------------
  function bindEvents() {
    // 首頁選項按鈕
    document.querySelectorAll('[data-beginner-count]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.beginner.tileCount = Number(btn.dataset.beginnerCount);
        AudioFX.playSelect();
        syncHomeOptionPills();
      });
    });

    document.querySelectorAll('[data-advanced-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.advanced.subMode = btn.dataset.advancedType;
        AudioFX.playSelect();
        syncHomeOptionPills();
      });
    });

    document.querySelectorAll('[data-pro-variant]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.proVariant = btn.dataset.proVariant;
        AudioFX.playSelect();
        syncHomeOptionPills();
      });
    });

    document.getElementById('start-beginner-btn').addEventListener('click', () => {
      AudioFX.playSelect();
      startBeginnerGame(true);
    });

    document.getElementById('start-advanced-btn').addEventListener('click', () => {
      AudioFX.playSelect();
      startAdvancedGame(true);
    });

    document.getElementById('start-pro-btn').addEventListener('click', () => {
      AudioFX.playSelect();
      showScreen('pro');
      if (global.ProMahjong) {
        global.ProMahjong.startNewMatch(state.proVariant);
      }
    });

    // 全域按鈕（回首頁、音效、全螢幕）
    document.querySelectorAll('[data-action="go-home"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        AudioFX.playSelect();
        showScreen('home');
      });
    });

    document.querySelectorAll('[data-action="toggle-sound"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        AudioFX.toggle();
        syncSoundUI();
      });
    });

    document.querySelectorAll('[data-action="toggle-fullscreen"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        AudioFX.playSelect();
        toggleFullscreen();
      });
    });

    document.addEventListener('fullscreenchange', syncFullscreenUI);
    document.addEventListener('webkitfullscreenchange', syncFullscreenUI);

    // 初階控制
    dom.beginnerCountToggle.addEventListener('click', () => {
      AudioFX.playSelect();
      state.beginner.tileCount = state.beginner.tileCount === 12 ? 16 : 12;
      syncHomeOptionPills();
      startBeginnerGame(false);
    });

    dom.beginnerHintBtn.addEventListener('click', showBeginnerHint);
    dom.beginnerRestartBtn.addEventListener('click', () => {
      AudioFX.playSelect();
      startBeginnerGame(false);
    });

    // 進階控制
    dom.advancedTypeCycle.addEventListener('click', () => {
      AudioFX.playSelect();
      const order = ['mixed', 'pong', 'chow'];
      const nextIdx = (order.indexOf(state.advanced.subMode) + 1) % order.length;
      state.advanced.subMode = order[nextIdx];
      syncHomeOptionPills();
      startAdvancedGame(false);
    });

    dom.advancedHintBtn.addEventListener('click', showAdvancedHint);
    dom.advancedRestartBtn.addEventListener('click', () => {
      AudioFX.playSelect();
      startAdvancedGame(false);
    });

    dom.advancedClearBtn.addEventListener('click', () => {
      const a = state.advanced;
      if (a.locked || !a.currentQuestion) return;
      a.selectedUids = [];
      a.currentQuestion.candidates.forEach((c) => c.el.classList.remove('is-selected'));
      AudioFX.playDeselect();
      renderMeldPickSlots();
      setAdvancedFeedback('');
    });

    // 慶祝視窗按鈕
    dom.modalNextBtn.addEventListener('click', () => {
      AudioFX.playSelect();
      hideModal();
      if (modalHandlers.onNext) modalHandlers.onNext();
    });

    dom.modalSecondaryBtn.addEventListener('click', () => {
      AudioFX.playSelect();
      hideModal();
      if (modalHandlers.onSecondary) modalHandlers.onSecondary();
    });

    dom.modalHomeBtn.addEventListener('click', () => {
      AudioFX.playSelect();
      showScreen('home');
    });

    // 視窗與容器尺寸變化時自動重算大字麻將尺寸
    window.addEventListener('resize', () => {
      if (state.screen === 'beginner') layoutBeginnerGrid();
      if (state.screen === 'advanced') layoutAdvancedArea();
    });

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => {
        if (state.screen === 'beginner') layoutBeginnerGrid();
        if (state.screen === 'advanced') layoutAdvancedArea();
      });
      ro.observe(dom.beginnerBoardWrap);
      ro.observe(dom.candidateBoardWrap);
    }

    // 停用長按／右鍵選單與圖片拖曳，避免手機／平板誤觸系統選單
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('dragstart', (e) => e.preventDefault());
  }

  // ---------------- 啟動 ----------------
  function init() {
    cacheDom();
    Confetti.init();
    renderHeroTiles();
    syncHomeOptionPills();
    syncSoundUI();
    syncFullscreenUI();
    if (global.ProMahjong) {
      global.ProMahjong.init();
    }
    bindEvents();
  }

  global.MahjongApp = {
    goHome: () => showScreen('home'),
    syncProVariant: (v) => {
      state.proVariant = v;
      syncHomeOptionPills();
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
