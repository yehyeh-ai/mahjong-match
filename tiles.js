/**
 * 麻將配對 — 高清晰度自繪 SVG 麻將牌組
 * 包含：萬 (1-9)、筒 (1-9)、條 (1-9)、三元牌 (中發白)、花牌 (春夏秋冬、梅蘭竹菊)
 */
(function (global) {
  'use strict';

  const CN_NUMS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

  const COLORS = {
    red: '#c62828',
    redLight: '#ef5350',
    green: '#147a48',
    greenLight: '#2e9e66',
    blue: '#164684',
    blueLight: '#2d6ab8',
    ink: '#1a2533',
    gold: '#c88719',
    goldLight: '#eab64d',
    pink: '#c83e6b',
    purple: '#6a3d9a',
    teal: '#0e7c7b',
    orange: '#d46218',
    sky: '#1c7db8'
  };

  // 建立完整牌組資料
  const ALL_TILES = [];

  for (let v = 1; v <= 9; v++) {
    ALL_TILES.push({
      id: `wan-${v}`,
      suit: 'wan',
      value: v,
      name: `${CN_NUMS[v]}萬`,
      distinctTier: 1
    });
  }

  for (let v = 1; v <= 9; v++) {
    ALL_TILES.push({
      id: `tong-${v}`,
      suit: 'tong',
      value: v,
      name: `${CN_NUMS[v]}筒`,
      distinctTier: v === 1 ? 1 : 2
    });
  }

  for (let v = 1; v <= 9; v++) {
    ALL_TILES.push({
      id: `tiao-${v}`,
      suit: 'tiao',
      value: v,
      name: `${CN_NUMS[v]}條`,
      distinctTier: v === 1 ? 1 : 2
    });
  }

  const WINDS = [
    { id: 'wind-dong', suit: 'wind', value: 1, name: '東風', char: '東', distinctTier: 1 },
    { id: 'wind-nan', suit: 'wind', value: 2, name: '南風', char: '南', distinctTier: 1 },
    { id: 'wind-xi', suit: 'wind', value: 3, name: '西風', char: '西', distinctTier: 1 },
    { id: 'wind-bei', suit: 'wind', value: 4, name: '北風', char: '北', distinctTier: 1 }
  ];

  WINDS.forEach((w) => ALL_TILES.push(w));

  ALL_TILES.push(
    { id: 'dragon-zhong', suit: 'dragon', value: 1, name: '紅中', char: '中', distinctTier: 1 },
    { id: 'dragon-fa', suit: 'dragon', value: 2, name: '青發', char: '發', distinctTier: 1 },
    { id: 'dragon-bai', suit: 'dragon', value: 3, name: '白板', char: '白', distinctTier: 1 }
  );

  const FLOWERS = [
    { id: 'flower-chun', value: 1, char: '春', name: '春花', group: 'season', color: COLORS.pink, accent: '#f48fb1' },
    { id: 'flower-xia', value: 2, char: '夏', name: '夏花', group: 'season', color: COLORS.orange, accent: '#ffb74d' },
    { id: 'flower-qiu', value: 3, char: '秋', name: '秋花', group: 'season', color: COLORS.red, accent: '#e57373' },
    { id: 'flower-dong', value: 4, char: '冬', name: '冬花', group: 'season', color: COLORS.sky, accent: '#64b5f6' },
    { id: 'flower-mei', value: 1, char: '梅', name: '梅花', group: 'plant', color: COLORS.red, accent: '#f06292' },
    { id: 'flower-lan', value: 2, char: '蘭', name: '蘭花', group: 'plant', color: COLORS.purple, accent: '#ba68c8' },
    { id: 'flower-zhu', value: 3, char: '竹', name: '竹花', group: 'plant', color: COLORS.green, accent: '#66bb6a' },
    { id: 'flower-ju', value: 4, char: '菊', name: '菊花', group: 'plant', color: COLORS.gold, accent: '#ffd54f' }
  ];

  FLOWERS.forEach((f) => {
    ALL_TILES.push({
      id: f.id,
      suit: 'flower',
      value: f.value,
      name: f.name,
      char: f.char,
      group: f.group,
      color: f.color,
      accent: f.accent,
      distinctTier: 1
    });
  });

  const TILE_MAP = Object.fromEntries(ALL_TILES.map((t) => [t.id, t]));
  const BASIC_TILES = ALL_TILES.filter((t) => t.suit !== 'wind');
  const SUIT_ORDER = { wan: 1, tong: 2, tiao: 3, wind: 4, dragon: 5, flower: 6 };

  function compareTiles(a, b) {
    const sa = SUIT_ORDER[a.suit] || 99;
    const sb = SUIT_ORDER[b.suit] || 99;
    if (sa !== sb) return sa - sb;
    if (a.suit === 'flower' && b.suit === 'flower') {
      if (a.group !== b.group) return a.group === 'season' ? -1 : 1;
    }
    return a.value - b.value;
  }

  function createProDeck() {
    const deck = [];
    let uid = 1;
    ALL_TILES.forEach((tile) => {
      const copies = tile.suit === 'flower' ? 1 : 4;
      for (let i = 0; i < copies; i++) {
        deck.push({ uid: `p-${uid++}`, tile });
      }
    });
    return deck;
  }

  // ---------------- SVG 繪製輔助函式 ----------------

  function renderCornerIndex(text, color) {
    return `<text x="15" y="25" font-family="'Noto Sans TC', 'Microsoft JhengHei', sans-serif" font-size="19" font-weight="900" fill="${color}" opacity="0.88">${text}</text>`;
  }

  function drawCirclePip(cx, cy, r, mainColor, ringColor) {
    const innerR = r * 0.58;
    const coreR = r * 0.28;
    return `
      <g>
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="${mainColor}" />
        <circle cx="${cx}" cy="${cy}" r="${innerR}" fill="#fffdf7" />
        <circle cx="${cx}" cy="${cy}" r="${coreR}" fill="${ringColor || mainColor}" />
      </g>
    `;
  }

  function renderTong(value) {
    let body = '';
    if (value === 1) {
      // 華麗清晰的一筒大花餅
      const petals = [];
      for (let i = 0; i < 8; i++) {
        const angle = (i * 45) * (Math.PI / 180);
        const px = 60 + Math.cos(angle) * 27;
        const py = 84 + Math.sin(angle) * 27;
        petals.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="7.5" fill="${i % 2 === 0 ? COLORS.green : COLORS.blue}" />`);
      }
      body = `
        <circle cx="60" cy="84" r="44" fill="${COLORS.blue}" />
        <circle cx="60" cy="84" r="39" fill="#fffdf7" />
        <circle cx="60" cy="84" r="35" fill="${COLORS.green}" opacity="0.16" />
        ${petals.join('')}
        <circle cx="60" cy="84" r="19" fill="${COLORS.red}" />
        <circle cx="60" cy="84" r="11.5" fill="#fffdf7" />
        <circle cx="60" cy="84" r="6" fill="${COLORS.gold}" />
      `;
    } else if (value === 2) {
      body =
        drawCirclePip(60, 52, 23, COLORS.green, COLORS.green) +
        drawCirclePip(60, 114, 23, COLORS.blue, COLORS.blue);
    } else if (value === 3) {
      body =
        drawCirclePip(36, 46, 18.5, COLORS.green, COLORS.green) +
        drawCirclePip(60, 84, 18.5, COLORS.red, COLORS.red) +
        drawCirclePip(84, 122, 18.5, COLORS.blue, COLORS.blue);
    } else if (value === 4) {
      body =
        drawCirclePip(38, 54, 18.5, COLORS.blue, COLORS.blue) +
        drawCirclePip(82, 54, 18.5, COLORS.green, COLORS.green) +
        drawCirclePip(38, 112, 18.5, COLORS.green, COLORS.green) +
        drawCirclePip(82, 112, 18.5, COLORS.blue, COLORS.blue);
    } else if (value === 5) {
      body =
        drawCirclePip(35, 48, 16, COLORS.blue, COLORS.blue) +
        drawCirclePip(85, 48, 16, COLORS.green, COLORS.green) +
        drawCirclePip(60, 84, 16.5, COLORS.red, COLORS.red) +
        drawCirclePip(35, 120, 16, COLORS.green, COLORS.green) +
        drawCirclePip(85, 120, 16, COLORS.blue, COLORS.blue);
    } else if (value === 6) {
      body =
        drawCirclePip(40, 44, 15.5, COLORS.green, COLORS.green) +
        drawCirclePip(80, 44, 15.5, COLORS.green, COLORS.green) +
        drawCirclePip(40, 88, 15.5, COLORS.red, COLORS.red) +
        drawCirclePip(80, 88, 15.5, COLORS.red, COLORS.red) +
        drawCirclePip(40, 124, 15.5, COLORS.red, COLORS.red) +
        drawCirclePip(80, 124, 15.5, COLORS.red, COLORS.red);
    } else if (value === 7) {
      body =
        drawCirclePip(32, 39, 13.5, COLORS.green, COLORS.green) +
        drawCirclePip(60, 49, 13.5, COLORS.green, COLORS.green) +
        drawCirclePip(88, 59, 13.5, COLORS.green, COLORS.green) +
        drawCirclePip(39, 93, 14.5, COLORS.red, COLORS.red) +
        drawCirclePip(81, 93, 14.5, COLORS.red, COLORS.red) +
        drawCirclePip(39, 127, 14.5, COLORS.red, COLORS.red) +
        drawCirclePip(81, 127, 14.5, COLORS.red, COLORS.red);
    } else if (value === 8) {
      const ys = [40, 69, 98, 127];
      ys.forEach((y) => {
        body += drawCirclePip(39, y, 13, COLORS.blue, COLORS.blue);
        body += drawCirclePip(81, y, 13, COLORS.blue, COLORS.blue);
      });
    } else if (value === 9) {
      const rows = [
        { y: 45, c: COLORS.green },
        { y: 84, c: COLORS.red },
        { y: 123, c: COLORS.blue }
      ];
      const xs = [29, 60, 91];
      rows.forEach((row) => {
        xs.forEach((x) => {
          body += drawCirclePip(x, row.y, 13.5, row.c, row.c);
        });
      });
    }
    return renderCornerIndex(String(value), COLORS.blue) + body;
  }

  function drawBambooStick(x, y, h, color, rotateDeg) {
    const w = 13;
    const halfW = w / 2;
    const halfH = h / 2;
    const transform = rotateDeg ? ` transform="rotate(${rotateDeg} ${x} ${y})"` : '';
    return `
      <g${transform}>
        <rect x="${x - halfW}" y="${y - halfH}" width="${w}" height="${h}" rx="6.5" fill="${color}" />
        <rect x="${x - halfW + 3.2}" y="${y - halfH + 3}" width="3" height="${h - 6}" rx="1.5" fill="#ffffff" opacity="0.32" />
        <rect x="${x - halfW - 1.2}" y="${y - 2.3}" width="${w + 2.4}" height="4.6" rx="2.3" fill="#fffdf7" />
        <rect x="${x - halfW}" y="${y - 1.2}" width="${w}" height="2.4" rx="1.2" fill="${color}" opacity="0.65" />
      </g>
    `;
  }

  function renderTiao(value) {
    let body = '';
    if (value === 1) {
      // 鮮明可愛的一條（翠鳥）
      body = `
        <g transform="translate(0, 6)">
          <!-- 尾羽 -->
          <path d="M58 96 L36 130 L52 124 L60 135 L68 124 L84 130 L64 96 Z" fill="${COLORS.blue}" />
          <path d="M54 98 L45 123 L60 116 L75 123 L66 98 Z" fill="${COLORS.green}" />
          <!-- 身體 -->
          <ellipse cx="60" cy="80" rx="22" ry="26" fill="${COLORS.green}" />
          <!-- 翅膀 -->
          <path d="M40 72 C32 82, 36 96, 48 96 C46 86, 48 78, 52 72 Z" fill="${COLORS.red}" />
          <path d="M80 72 C88 82, 84 96, 72 96 C74 86, 72 78, 68 72 Z" fill="${COLORS.red}" />
          <!-- 腹羽紋 -->
          <ellipse cx="60" cy="84" rx="11" ry="14" fill="#fffdf7" opacity="0.88" />
          <path d="M54 81 Q60 86 66 81 M54 89 Q60 94 66 89" stroke="${COLORS.green}" stroke-width="2.4" fill="none" stroke-linecap="round" />
          <!-- 頭部與羽冠 -->
          <circle cx="60" cy="48" r="15" fill="${COLORS.green}" />
          <path d="M54 35 Q60 22 66 35 Q63 28 60 34 Q57 28 54 35 Z" fill="${COLORS.red}" />
          <!-- 眼睛與鳥喙 -->
          <circle cx="55" cy="46" r="3" fill="#fffdf7" />
          <circle cx="55" cy="46" r="1.6" fill="${COLORS.ink}" />
          <path d="M68 45 L84 49 L68 53 Z" fill="${COLORS.gold}" />
          <!-- 腳爪 -->
          <path d="M53 104 L48 113 M67 104 L72 113" stroke="${COLORS.gold}" stroke-width="3.2" stroke-linecap="round" />
        </g>
      `;
    } else if (value === 2) {
      body =
        drawBambooStick(60, 56, 46, COLORS.blue) +
        drawBambooStick(60, 114, 46, COLORS.green);
    } else if (value === 3) {
      body =
        drawBambooStick(60, 52, 42, COLORS.blue) +
        drawBambooStick(39, 112, 44, COLORS.green) +
        drawBambooStick(81, 112, 44, COLORS.green);
    } else if (value === 4) {
      body =
        drawBambooStick(39, 54, 44, COLORS.blue) +
        drawBambooStick(81, 54, 44, COLORS.green) +
        drawBambooStick(39, 112, 44, COLORS.green) +
        drawBambooStick(81, 112, 44, COLORS.blue);
    } else if (value === 5) {
      body =
        drawBambooStick(32, 52, 42, COLORS.green) +
        drawBambooStick(88, 52, 42, COLORS.blue) +
        drawBambooStick(60, 84, 42, COLORS.red) +
        drawBambooStick(32, 116, 42, COLORS.blue) +
        drawBambooStick(88, 116, 42, COLORS.green);
    } else if (value === 6) {
      const xs = [32, 60, 88];
      xs.forEach((x) => {
        body += drawBambooStick(x, 54, 42, COLORS.green);
        body += drawBambooStick(x, 114, 42, COLORS.green);
      });
    } else if (value === 7) {
      body =
        drawBambooStick(60, 42, 32, COLORS.red) +
        drawBambooStick(32, 82, 34, COLORS.green) +
        drawBambooStick(60, 82, 34, COLORS.green) +
        drawBambooStick(88, 82, 34, COLORS.green) +
        drawBambooStick(32, 124, 34, COLORS.blue) +
        drawBambooStick(60, 124, 34, COLORS.blue) +
        drawBambooStick(88, 124, 34, COLORS.blue);
    } else if (value === 8) {
      // 經典對稱八條造型
      body =
        drawBambooStick(28, 54, 42, COLORS.green) +
        drawBambooStick(92, 54, 42, COLORS.green) +
        drawBambooStick(49, 55, 38, COLORS.green, -26) +
        drawBambooStick(71, 55, 38, COLORS.green, 26) +
        drawBambooStick(28, 114, 42, COLORS.blue) +
        drawBambooStick(92, 114, 42, COLORS.blue) +
        drawBambooStick(49, 113, 38, COLORS.blue, 26) +
        drawBambooStick(71, 113, 38, COLORS.blue, -26);
    } else if (value === 9) {
      const ys = [45, 84, 123];
      ys.forEach((y) => {
        body += drawBambooStick(32, y, 31, COLORS.green);
        body += drawBambooStick(60, y, 31, COLORS.red);
        body += drawBambooStick(88, y, 31, COLORS.blue);
      });
    }
    return renderCornerIndex(String(value), COLORS.green) + body;
  }

  function renderWan(value) {
    return `
      ${renderCornerIndex(String(value), COLORS.red)}
      <text x="60" y="72" text-anchor="middle" font-family="'Noto Serif TC', 'KaiTi', 'DFKai-SB', serif" font-size="54" font-weight="900" fill="${COLORS.ink}">${CN_NUMS[value]}</text>
      <text x="60" y="133" text-anchor="middle" font-family="'Noto Serif TC', 'KaiTi', 'DFKai-SB', serif" font-size="56" font-weight="900" fill="${COLORS.red}">萬</text>
    `;
  }

  function renderWind(tile) {
    return `
      <text x="60" y="110" text-anchor="middle" font-family="'Noto Serif TC', 'KaiTi', 'DFKai-SB', serif" font-size="84" font-weight="900" fill="${COLORS.ink}">${tile.char}</text>
    `;
  }

  function renderDragon(tile) {
    if (tile.id === 'dragon-zhong') {
      return `
        <text x="60" y="112" text-anchor="middle" font-family="'Noto Serif TC', 'KaiTi', 'DFKai-SB', serif" font-size="88" font-weight="900" fill="${COLORS.red}">中</text>
      `;
    }
    if (tile.id === 'dragon-fa') {
      return `
        <text x="60" y="110" text-anchor="middle" font-family="'Noto Serif TC', 'KaiTi', 'DFKai-SB', serif" font-size="84" font-weight="900" fill="${COLORS.green}">發</text>
      `;
    }
    // 白板：經典深藍雕花雙框 + 柔和清晰大字「白」，讓初學者一眼認出
    return `
      <rect x="18" y="20" width="84" height="120" rx="10" fill="none" stroke="${COLORS.blue}" stroke-width="5.5" />
      <rect x="26" y="28" width="68" height="104" rx="6" fill="none" stroke="${COLORS.blue}" stroke-width="2" stroke-dasharray="6 4" />
      <circle cx="26" cy="28" r="3.5" fill="${COLORS.blue}" />
      <circle cx="94" cy="28" r="3.5" fill="${COLORS.blue}" />
      <circle cx="26" cy="132" r="3.5" fill="${COLORS.blue}" />
      <circle cx="94" cy="132" r="3.5" fill="${COLORS.blue}" />
      <text x="60" y="102" text-anchor="middle" font-family="'Noto Serif TC', 'KaiTi', 'DFKai-SB', serif" font-size="58" font-weight="900" fill="${COLORS.blue}" opacity="0.28">白</text>
    `;
  }

  function renderFlowerIcon(id, color, accent) {
    switch (id) {
      case 'flower-chun':
        // 桃花五瓣
        return `
          <g transform="translate(60, 121)">
            <circle cx="0" cy="-10" r="7" fill="${accent}" />
            <circle cx="9.5" cy="-3" r="7" fill="${accent}" />
            <circle cx="6" cy="8" r="7" fill="${accent}" />
            <circle cx="-6" cy="8" r="7" fill="${accent}" />
            <circle cx="-9.5" cy="-3" r="7" fill="${accent}" />
            <circle cx="0" cy="0" r="5" fill="${color}" />
          </g>
        `;
      case 'flower-xia':
        // 暖陽
        return `
          <g transform="translate(60, 121)">
            <circle cx="0" cy="0" r="10.5" fill="${color}" />
            <g stroke="${accent}" stroke-width="3.2" stroke-linecap="round">
              <line x1="0" y1="-19" x2="0" y2="-14" />
              <line x1="0" y1="14" x2="0" y2="19" />
              <line x1="-19" y1="0" x2="-14" y2="0" />
              <line x1="14" y1="0" x2="19" y2="0" />
              <line x1="-13.5" y1="-13.5" x2="-10" y2="-10" />
              <line x1="10" y1="10" x2="13.5" y2="13.5" />
              <line x1="13.5" y1="-13.5" x2="10" y2="-10" />
              <line x1="-10" y1="10" x2="-13.5" y2="13.5" />
            </g>
          </g>
        `;
      case 'flower-qiu':
        // 楓葉
        return `
          <g transform="translate(60, 122)">
            <path d="M0 -18 L5 -7 L16 -10 L10 1 L17 7 L5 8 L2 16 L-2 16 L-5 8 L-17 7 L-10 1 L-16 -10 L-5 -7 Z" fill="${color}" />
            <line x1="0" y1="-10" x2="0" y2="15" stroke="#fffdf7" stroke-width="1.8" opacity="0.65" />
          </g>
        `;
      case 'flower-dong':
        // 雪花
        return `
          <g transform="translate(60, 121)" stroke="${color}" stroke-width="3" stroke-linecap="round">
            <line x1="0" y1="-17" x2="0" y2="17" />
            <line x1="-15" y1="-8.5" x2="15" y2="8.5" />
            <line x1="-15" y1="8.5" x2="15" y2="-8.5" />
            <circle cx="0" cy="0" r="4.5" fill="${accent}" stroke="none" />
          </g>
        `;
      case 'flower-mei':
        // 紅梅
        return `
          <g transform="translate(60, 121)">
            <circle cx="0" cy="-9.5" r="6.8" fill="${color}" />
            <circle cx="9" cy="-2.8" r="6.8" fill="${color}" />
            <circle cx="5.5" cy="7.8" r="6.8" fill="${color}" />
            <circle cx="-5.5" cy="7.8" r="6.8" fill="${color}" />
            <circle cx="-9" cy="-2.8" r="6.8" fill="${color}" />
            <circle cx="0" cy="0" r="4.6" fill="#ffd54f" />
          </g>
        `;
      case 'flower-lan':
        // 紫蘭
        return `
          <g transform="translate(60, 123)">
            <ellipse cx="0" cy="-8" rx="6.5" ry="12" fill="${accent}" />
            <ellipse cx="-11" cy="2" rx="10" ry="5.5" transform="rotate(-24 -11 2)" fill="${color}" />
            <ellipse cx="11" cy="2" rx="10" ry="5.5" transform="rotate(24 11 2)" fill="${color}" />
            <circle cx="0" cy="3" r="4.5" fill="#ffd54f" />
          </g>
        `;
      case 'flower-zhu':
        // 翠竹葉
        return `
          <g transform="translate(60, 121)">
            <rect x="-3" y="-16" width="6" height="32" rx="3" fill="${color}" />
            <path d="M-2 -4 Q-18 -14 -20 -2 Q-10 4 -2 1 Z" fill="${accent}" />
            <path d="M2 -8 Q18 -18 20 -6 Q10 0 2 -3 Z" fill="${color}" />
            <path d="M2 5 Q16 0 18 10 Q8 13 2 9 Z" fill="${accent}" />
          </g>
        `;
      default:
        // 金菊
        return `
          <g transform="translate(60, 121)">
            <g fill="${accent}">
              <ellipse cx="0" cy="-11" rx="4" ry="8" />
              <ellipse cx="0" cy="11" rx="4" ry="8" />
              <ellipse cx="-11" cy="0" rx="8" ry="4" />
              <ellipse cx="11" cy="0" rx="8" ry="4" />
              <ellipse cx="-8" cy="-8" rx="4" ry="8" transform="rotate(-45 -8 -8)" />
              <ellipse cx="8" cy="8" rx="4" ry="8" transform="rotate(-45 8 8)" />
              <ellipse cx="8" cy="-8" rx="4" ry="8" transform="rotate(45 8 -8)" />
              <ellipse cx="-8" cy="8" rx="4" ry="8" transform="rotate(45 -8 8)" />
            </g>
            <circle cx="0" cy="0" r="6" fill="${color}" />
          </g>
        `;
    }
  }

  function renderFlower(tile) {
    const badgeColor = tile.group === 'season' ? COLORS.red : COLORS.blue;
    return `
      ${renderCornerIndex(String(tile.value), badgeColor)}
      <text x="102" y="25" text-anchor="end" font-family="'Noto Sans TC', sans-serif" font-size="14" font-weight="800" fill="${badgeColor}" opacity="0.72">花</text>
      <text x="60" y="84" text-anchor="middle" font-family="'Noto Serif TC', 'KaiTi', 'DFKai-SB', serif" font-size="56" font-weight="900" fill="${tile.color}">${tile.char}</text>
      ${renderFlowerIcon(tile.id, tile.color, tile.accent)}
    `;
  }

  function renderTileSVG(tile) {
    let inner = '';
    if (tile.suit === 'wan') inner = renderWan(tile.value);
    else if (tile.suit === 'tong') inner = renderTong(tile.value);
    else if (tile.suit === 'tiao') inner = renderTiao(tile.value);
    else if (tile.suit === 'wind') inner = renderWind(tile);
    else if (tile.suit === 'dragon') inner = renderDragon(tile);
    else if (tile.suit === 'flower') inner = renderFlower(tile);

    return `
      <svg class="tile-svg" viewBox="0 0 120 160" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="3" y="3" width="114" height="154" rx="13" fill="#fffdf7" stroke="#e4dcc8" stroke-width="2" />
        ${inner}
      </svg>
    `;
  }

  function createTileElement(tile, options = {}) {
    const el = document.createElement(options.tag || 'button');
    if ((options.tag || 'button') === 'button') {
      el.type = 'button';
    }
    el.className = `mahjong-tile ${options.extraClass || ''}`.trim();
    el.dataset.tileId = tile.id;
    el.setAttribute('aria-label', tile.name);
    el.innerHTML = `<span class="mahjong-tile__face">${renderTileSVG(tile)}</span>`;
    return el;
  }

  global.MahjongTiles = {
    ALL_TILES,
    BASIC_TILES,
    TILE_MAP,
    CN_NUMS,
    getById: (id) => TILE_MAP[id],
    getBySuit: (suit) => ALL_TILES.filter((t) => t.suit === suit),
    compareTiles,
    createProDeck,
    renderTileSVG,
    createTileElement
  };
})(window);
