/* CanteenGo — Figma prototype builder
 *
 * Rebuilds the v2 low-fidelity prototype as native Figma frames and wires the
 * click-through prototype links, so the result is a shareable Figma prototype
 * rather than a set of flat screenshots.
 *
 * Deliberately wireframe-grade: greyscale, boxy, placeholder image blocks, no
 * brand colour. That is the point at this stage — a prototype that looks
 * finished collects opinions about the visuals instead of about the flow.
 *
 * Screens and copy are kept in step with prototype/index.html + app.js.
 * Back buttons use Figma's BACK action, which pops the prototype history the
 * same way the app's goBack() pops its nav stack.
 */

// ---------- Palette (from prototype/styles.css) ----------
const INK = '#1a1a1a';
const LINE = '#222222';
const PHONE_BG = '#f4f4f4';
const BAR = '#e4e4e4';
const WHITE = '#ffffff';
const IMG_BG = '#e2e2e2';
const MUTED = '#555555';
const FAINT = '#777777';
const PANEL = '#ededed';
const SOFT = '#f0f0f0';
const VEG = '#2e6b2e';
const DANGER = '#a10000';

const W = 380;
const H = 720;
const PAD = 14;
const CONTENT_W = W - PAD * 2;

// ---------- Font handling ----------
const FONT_CANDIDATES = [
  { family: 'Inter', style: 'Regular' },
  { family: 'Inter', style: 'Medium' },
  { family: 'Inter', style: 'Semi Bold' },
  { family: 'Inter', style: 'Bold' },
];
const fonts = {};

async function loadFonts() {
  for (const f of FONT_CANDIDATES) {
    try {
      await figma.loadFontAsync(f);
      fonts[f.style] = f;
    } catch (e) {
      /* style unavailable in this editor — fall back below */
    }
  }
  if (!fonts['Regular']) {
    const fallback = { family: 'Roboto', style: 'Regular' };
    await figma.loadFontAsync(fallback);
    fonts['Regular'] = fallback;
  }
}

function font(style) {
  return fonts[style] || fonts['Semi Bold'] || fonts['Medium'] || fonts['Regular'];
}

// ---------- Small helpers ----------
function rgb(hex) {
  const h = hex.replace('#', '');
  return {
    r: parseInt(h.slice(0, 2), 16) / 255,
    g: parseInt(h.slice(2, 4), 16) / 255,
    b: parseInt(h.slice(4, 6), 16) / 255,
  };
}

function solid(hex) {
  return [{ type: 'SOLID', color: rgb(hex) }];
}

/** Auto-layout frame. dir: 'VERTICAL' | 'HORIZONTAL' | null (plain frame). */
function F(name, opts) {
  const o = opts || {};
  const f = figma.createFrame();
  f.name = name;
  f.fills = o.fill ? solid(o.fill) : [];
  f.clipsContent = o.clip !== false;

  if (o.dir) {
    f.layoutMode = o.dir;
    // A HORIZONTAL frame's primary axis is its width — the same dimension
    // `stretch` uses to fill the parent. Leaving primaryAxisSizingMode as
    // 'AUTO' (hug) while also stretching that same axis is a contradiction:
    // Figma renders the frame at the stretched (full) width, but lays out
    // its OWN children as if still hugging, so any child relying on
    // layoutGrow (or SPACE_BETWEEN) to claim the freed-up space gets zero
    // and collapses to its minimum size instead. Any HORIZONTAL row in this
    // file that stretches is always meant to actually fill that width, so
    // stretch implies FIXED here unless mainSize says otherwise.
    const primaryFixed = o.mainSize === 'FIXED' || (o.dir === 'HORIZONTAL' && o.stretch);
    f.primaryAxisSizingMode = primaryFixed ? 'FIXED' : 'AUTO';
    f.counterAxisSizingMode = o.crossSize === 'AUTO' ? 'AUTO' : 'FIXED';
    f.itemSpacing = o.gap || 0;
    const p = o.pad || 0;
    f.paddingLeft = o.padX != null ? o.padX : p;
    f.paddingRight = o.padX != null ? o.padX : p;
    f.paddingTop = o.padY != null ? o.padY : p;
    f.paddingBottom = o.padY != null ? o.padY : p;
    if (o.align) f.counterAxisAlignItems = o.align;
    if (o.justify) f.primaryAxisAlignItems = o.justify;
  }

  if (o.stroke) {
    f.strokes = solid(o.stroke);
    f.strokeWeight = o.strokeW || 1;
    if (o.dashed) f.dashPattern = [4, 3];
  }
  if (o.radius) f.cornerRadius = o.radius;
  if (o.w && o.h) f.resize(o.w, o.h);
  else if (o.w) f.resize(o.w, f.height);
  else if (o.h) f.resize(f.width, o.h);
  if (o.stretch) f.layoutAlign = 'STRETCH';
  if (o.grow) f.layoutGrow = 1;
  return f;
}

/** Text node. */
function T(chars, opts) {
  const o = opts || {};
  const t = figma.createText();
  t.fontName = font(o.style || 'Regular');
  t.fontSize = o.size || 13;
  t.characters = chars;
  t.fills = solid(o.color || INK);
  if (o.lh) t.lineHeight = { value: o.lh, unit: 'PIXELS' };
  if (o.align) t.textAlignHorizontal = o.align;
  t.textAutoResize = 'HEIGHT';
  if (o.w) t.resize(o.w, t.height);
  if (o.stretch !== false) t.layoutAlign = 'STRETCH';
  if (o.grow) t.layoutGrow = 1;
  return t;
}

function add(parent, children) {
  for (const c of children) if (c) parent.appendChild(c);
  return parent;
}

function spacer(h) {
  const s = F('spacer', { h: h, w: 1 });
  s.layoutAlign = 'STRETCH';
  return s;
}

// ---------- Reusable components ----------
function statusBar() {
  const bar = F('Status bar', {
    dir: 'HORIZONTAL', fill: INK, padX: 14, padY: 5,
    justify: 'SPACE_BETWEEN', align: 'CENTER', stretch: true,
  });
  return add(bar, [
    T('9:41', { size: 11, color: WHITE, stretch: false }),
    T('CanteenGo Prototype v2', { size: 11, color: WHITE, stretch: false }),
  ]);
}

/** Top bar. Returns {node, back} — back is the tappable back button or null. */
function topBar(title, withBack) {
  const bar = F('Top bar', {
    dir: 'HORIZONTAL', fill: BAR, padX: 12, padY: 10, gap: 8,
    align: 'CENTER', stretch: true,
  });
  bar.strokes = solid(LINE);
  bar.strokeWeight = 2;
  bar.strokeAlign = 'INSIDE';
  bar.strokeTopWeight = 0;
  bar.strokeLeftWeight = 0;
  bar.strokeRightWeight = 0;

  let back = null;
  if (withBack) {
    back = F('Back button', {
      w: 28, h: 28, dir: 'HORIZONTAL', stroke: LINE, radius: 4,
      align: 'CENTER', justify: 'CENTER', crossSize: 'FIXED', mainSize: 'FIXED',
    });
    add(back, [T('←', { size: 14, stretch: false })]);
    bar.appendChild(back);
  }
  const t = T(title, { size: 16, style: 'Bold', stretch: false });
  t.layoutGrow = 1;
  bar.appendChild(t);
  return { node: bar, back: back };
}

/** Bottom tab bar. Returns {node, tabs:{home,cart,orders,profile}}. */
function bottomNav(activeTab) {
  const nav = F('Bottom nav', {
    dir: 'HORIZONTAL', fill: BAR, padX: 0, padY: 0, stretch: true, h: 56,
    mainSize: 'FIXED',
  });
  nav.strokes = solid(LINE);
  nav.strokeWeight = 2;
  nav.strokeAlign = 'INSIDE';
  nav.strokeBottomWeight = 0;
  nav.strokeLeftWeight = 0;
  nav.strokeRightWeight = 0;

  const tabs = {};
  const defs = [['home', 'Home'], ['cart', 'Cart'], ['orders', 'Orders'], ['profile', 'Profile']];
  for (const [key, label] of defs) {
    const isActive = key === activeTab;
    const tab = F('Tab / ' + label, {
      dir: 'VERTICAL', padY: 9, gap: 3, align: 'CENTER', justify: 'CENTER',
      mainSize: 'FIXED', crossSize: 'FIXED',
    });
    tab.layoutGrow = 1;
    tab.layoutAlign = 'STRETCH';
    const icon = F('icon', { w: 14, h: 14, stroke: isActive ? INK : FAINT, radius: 2 });
    add(tab, [
      icon,
      T(label, {
        size: 10, align: 'CENTER', stretch: false,
        style: isActive ? 'Bold' : 'Regular',
        color: isActive ? INK : MUTED,
      }),
    ]);
    tabs[key] = tab;
    nav.appendChild(tab);
  }
  return { node: nav, tabs: tabs };
}

/** Screen shell: status bar + optional top bar + scroll body + optional nav. */
function screen(name, opts) {
  const o = opts || {};
  const f = F(name, {
    w: W, h: H, fill: PHONE_BG, dir: 'VERTICAL',
    mainSize: 'FIXED', crossSize: 'FIXED',
  });
  f.appendChild(statusBar());

  let bar = { node: null, back: null };
  if (o.title) {
    bar = topBar(o.title, o.back);
    f.appendChild(bar.node);
  }

  const body = F('Body', {
    dir: 'VERTICAL', padX: PAD, padY: PAD, gap: o.gap != null ? o.gap : 8,
    mainSize: 'FIXED', crossSize: 'FIXED',
  });
  body.layoutGrow = 1;
  body.layoutAlign = 'STRETCH';
  f.appendChild(body);

  let nav = { node: null, tabs: {} };
  if (o.tab) {
    nav = bottomNav(o.tab);
    f.appendChild(nav.node);
  }

  return { frame: f, body: body, back: bar.back, tabs: nav.tabs };
}

function button(label, kind) {
  const isPrimary = kind !== 'secondary';
  const b = F('Button / ' + label, {
    dir: 'HORIZONTAL', fill: isPrimary ? LINE : WHITE, stroke: LINE, radius: 3,
    padY: 11, padX: 12, align: 'CENTER', justify: 'CENTER', stretch: true,
  });
  add(b, [T(label, {
    size: 14, style: 'Bold', align: 'CENTER', stretch: false,
    color: isPrimary ? WHITE : INK,
  })]);
  return b;
}

function sectionLabel(txt) {
  return T(txt.toUpperCase(), { size: 11, style: 'Bold', color: FAINT });
}

function vegBadge() {
  const b = F('Veg badge', {
    dir: 'HORIZONTAL', stroke: VEG, radius: 2, padX: 4, padY: 1,
    crossSize: 'AUTO', align: 'CENTER',
  });
  add(b, [T('● VEG', { size: 9, style: 'Bold', color: VEG, stretch: false })]);
  return b;
}

function pill(txt) {
  const p = F('Pill / ' + txt, {
    dir: 'HORIZONTAL', stroke: '#bbbbbb', radius: 3, padX: 5, padY: 2,
    crossSize: 'AUTO', align: 'CENTER',
  });
  add(p, [T(txt, { size: 10.5, color: '#333333', stretch: false })]);
  return p;
}

function imageBox(h, soldOut) {
  const box = F('Image placeholder', {
    fill: IMG_BG, stroke: '#999999', h: h, dir: 'VERTICAL',
    justify: 'CENTER', align: 'CENTER', stretch: true, mainSize: 'FIXED',
  });
  if (soldOut) {
    const ribbon = F('Sold out ribbon', {
      fill: INK, dir: 'HORIZONTAL', padY: 3, padX: 0,
      justify: 'CENTER', align: 'CENTER', stretch: true,
    });
    add(ribbon, [T('× SOLD OUT', {
      size: 10, style: 'Bold', color: WHITE, align: 'CENTER', stretch: false,
    })]);
    box.appendChild(ribbon);
  } else {
    box.appendChild(T('IMG', { size: 10, color: FAINT, align: 'CENTER', stretch: false }));
  }
  return box;
}

/** Menu card for the browse grid. */
function itemCard(item, cardW) {
  const card = F('Card / ' + item.name, {
    w: cardW, dir: 'VERTICAL', fill: item.soldOut ? PANEL : WHITE,
    stroke: LINE, dashed: item.soldOut, radius: 4, pad: 8, gap: 4,
    crossSize: 'FIXED',
  });
  add(card, [
    imageBox(56, item.soldOut),
    T(item.name, { size: 12.5, style: 'Bold', lh: 15 }),
    vegBadge(),
    T('₹' + item.price, { size: 13 }),
  ]);
  if (item.soldOut) {
    card.appendChild(T('Back tomorrow · tap for alternatives', {
      size: 10, color: '#333333', lh: 13,
    }));
  } else {
    card.appendChild(pill('~' + item.prep + ' min'));
  }
  return card;
}

function summaryRow(label, value, isTotal) {
  const r = F('Row / ' + label, {
    dir: 'HORIZONTAL', justify: 'SPACE_BETWEEN', align: 'CENTER',
    padY: 4, stretch: true,
  });
  add(r, [
    T(label, { size: isTotal ? 14 : 13, style: isTotal ? 'Bold' : 'Regular', stretch: false }),
    T(value, { size: isTotal ? 14 : 13, style: isTotal ? 'Bold' : 'Regular', stretch: false }),
  ]);
  return r;
}

function menuRow(title, sub) {
  const row = F('Menu row / ' + title, {
    dir: 'HORIZONTAL', fill: WHITE, pad: 12, gap: 8, align: 'CENTER', stretch: true,
  });
  const icon = F('icon', { w: 18, h: 18, stroke: LINE, radius: 3 });
  const textCol = F('text', { dir: 'VERTICAL', gap: 1, crossSize: 'FIXED' });
  textCol.layoutGrow = 1;
  add(textCol, [
    T(title, { size: 13, style: 'Bold' }),
    sub ? T(sub, { size: 10.5, color: MUTED, lh: 13 }) : null,
  ]);
  add(row, [icon, textCol, T('›', { size: 14, color: FAINT, stretch: false })]);
  return row;
}

function bulletList(lines) {
  const wrap = F('List', { dir: 'VERTICAL', gap: 7, stretch: true });
  for (const line of lines) {
    const row = F('Bullet', { dir: 'HORIZONTAL', gap: 6, stretch: true });
    const dot = T('•', { size: 12, stretch: false });
    const body = T(line, { size: 11.5, lh: 15 });
    body.layoutGrow = 1;
    add(row, [dot, body]);
    wrap.appendChild(row);
  }
  return wrap;
}

// ---------- Menu data (mirrors app.js) ----------
const MENU = [
  { name: 'Paneer Butter Masala Thali', price: 120, prep: 14, soldOut: false },
  { name: 'Dal Makhani Roll', price: 60, prep: 8, soldOut: false },
  { name: 'Chole Bhature', price: 80, prep: 12, soldOut: true },
  { name: 'Butter Naan', price: 30, prep: 6, soldOut: false },
  { name: 'Masala Dosa', price: 70, prep: 10, soldOut: false },
  { name: 'Idli Sambar', price: 50, prep: 5, soldOut: false },
];

// ---------- Screens ----------
function buildLogin() {
  const s = screen('01 Login', { gap: 6 });
  const sso = button('Continue with Campus SSO');
  const login = button('Log In', 'secondary');
  const guest = F('Button / Continue as Guest', {
    dir: 'HORIZONTAL', padY: 8, justify: 'CENTER', stretch: true,
  });
  add(guest, [T('Continue as Guest', { size: 13, align: 'CENTER', stretch: false })]);

  function field(label, placeholder) {
    const wrap = F('Field / ' + label, { dir: 'VERTICAL', gap: 4, stretch: true });
    const input = F('input', {
      dir: 'HORIZONTAL', fill: WHITE, stroke: LINE, radius: 3, padX: 8, padY: 8, stretch: true,
    });
    add(input, [T(placeholder, { size: 13, color: FAINT })]);
    add(wrap, [T(label, { size: 12, style: 'Bold' }), input]);
    return wrap;
  }

  add(s.body, [
    T('CanteenGo', { size: 20, style: 'Bold' }),
    T('Campus canteen ordering — skip the line, order ahead.', { size: 13, lh: 18 }),
    spacer(4),
    sso,
    T('Signs you in through the university portal. CanteenGo never sees your portal password. Data is stored on campus servers.',
      { size: 11, color: '#444444', lh: 15 }),
    spacer(6),
    T('——  or use a Student/Staff ID  ——', { size: 11, color: MUTED, align: 'CENTER' }),
    spacer(2),
    field('Student / Staff ID', 'e.g. 21BCS045'),
    field('PIN (4 digits)', '••••'),
    login,
    guest,
  ]);
  return { s: s, sso: sso, login: login, guest: guest };
}

function buildHome() {
  const s = screen('02 Home / Browse', { title: 'CanteenGo', tab: 'home', gap: 8 });

  // Top bar gets a cart button on the right.
  const cartBtn = F('Cart button', {
    dir: 'HORIZONTAL', fill: WHITE, stroke: LINE, radius: 4, padX: 8, padY: 6,
    align: 'CENTER', crossSize: 'AUTO',
  });
  add(cartBtn, [T('Cart', { size: 12, stretch: false })]);
  s.frame.children[1].appendChild(cartBtn);

  const searchRow = F('Search row', { dir: 'HORIZONTAL', gap: 6, stretch: true });
  const searchInput = F('input', {
    dir: 'HORIZONTAL', fill: WHITE, stroke: LINE, radius: 3, padX: 8, padY: 8, crossSize: 'FIXED',
  });
  searchInput.layoutGrow = 1;
  add(searchInput, [T('Search menu...', { size: 13, color: FAINT })]);
  const filterBtn = F('Filter button', {
    w: 56, dir: 'HORIZONTAL', fill: WHITE, stroke: LINE, radius: 3,
    padY: 8, justify: 'CENTER', align: 'CENTER', crossSize: 'FIXED',
  });
  add(filterBtn, [T('Filter', { size: 11, stretch: false })]);
  add(searchRow, [searchInput, filterBtn]);

  const tabsRow = F('Stall tabs', { dir: 'HORIZONTAL', gap: 6, stretch: true });
  const stalls = ['All', 'Tandoori Treats', 'Dosa Corner'];
  stalls.forEach((name, i) => {
    const chip = F('Chip / ' + name, {
      dir: 'HORIZONTAL', fill: i === 0 ? LINE : WHITE, stroke: LINE, radius: 12,
      padX: 11, padY: 6, align: 'CENTER', crossSize: 'AUTO',
    });
    add(chip, [T(name, { size: 11.5, color: i === 0 ? WHITE : INK, stretch: false })]);
    tabsRow.appendChild(chip);
  });

  const cardW = Math.floor((CONTENT_W - 10) / 2);
  const grid = F('Item grid', { dir: 'VERTICAL', gap: 10, stretch: true });
  const cardRefs = {};
  for (let i = 0; i < MENU.length; i += 2) {
    const row = F('Grid row', { dir: 'HORIZONTAL', gap: 10, stretch: true });
    for (const item of MENU.slice(i, i + 2)) {
      const card = itemCard(item, cardW);
      cardRefs[item.name] = card;
      row.appendChild(card);
    }
    grid.appendChild(row);
  }

  add(s.body, [searchRow, tabsRow, grid]);
  return { s: s, cartBtn: cartBtn, cards: cardRefs };
}

function buildItemDetail() {
  const s = screen('03 Item detail', { title: 'Dosa Corner', back: true, gap: 8 });
  const addBtn = button('Add to Cart — ₹70');

  const stepper = F('Stepper', { dir: 'HORIZONTAL', stroke: LINE, radius: 3, crossSize: 'AUTO' });
  [['−', BAR], ['1', WHITE], ['+', BAR]].forEach(([ch, bg]) => {
    const cell = F('cell', {
      w: 30, h: 28, fill: bg, dir: 'HORIZONTAL',
      justify: 'CENTER', align: 'CENTER', mainSize: 'FIXED', crossSize: 'FIXED',
    });
    add(cell, [T(ch, { size: 13, align: 'CENTER', stretch: false })]);
    stepper.appendChild(cell);
  });

  add(s.body, [
    imageBox(120, false),
    T('Masala Dosa', { size: 16, style: 'Bold' }),
    vegBadge(),
    T('₹70', { size: 14, style: 'Bold' }),
    pill('Usually ready in ~10 min'),
    T('Crisp rice crepe filled with spiced potato masala, served with sambar and chutney.',
      { size: 12.5, lh: 17 }),
    T('Contains: none listed', { size: 11, color: MUTED }),
    spacer(2),
    sectionLabel('Quantity'),
    stepper,
    addBtn,
  ]);
  return { s: s, addBtn: addBtn };
}

function buildItemSoldOut() {
  const s = screen('04 Item detail — sold out', { title: 'Tandoori Treats', back: true, gap: 8 });

  const panel = F('Sold out panel', {
    dir: 'VERTICAL', fill: PANEL, stroke: LINE, strokeW: 2, radius: 4, pad: 12, gap: 6, stretch: true,
  });
  const notify = button("Notify me when it's back", 'secondary');
  add(panel, [
    T('× Sold out for today', { size: 14, style: 'Bold' }),
    T('This stall expects it back tomorrow from 11:00 AM. You can’t order it right now.',
      { size: 12.5, lh: 17 }),
    notify,
  ]);

  const alts = F('Alternatives', { dir: 'VERTICAL', stroke: LINE, radius: 4, stretch: true });
  const altRefs = [];
  [['Dal Makhani Roll', 60, 8], ['Butter Naan', 30, 6], ['Paneer Thali', 120, 14]].forEach(([n, p, m]) => {
    const row = F('Alt / ' + n, {
      dir: 'HORIZONTAL', fill: WHITE, pad: 10, gap: 8, align: 'CENTER', stretch: true,
    });
    const nameT = T(n, { size: 12.5, style: 'Bold', stretch: false });
    nameT.layoutGrow = 1;
    add(row, [
      nameT,
      T('₹' + p + ' · ~' + m + ' min', { size: 11.5, color: '#444444', stretch: false }),
      T('›', { size: 13, color: FAINT, stretch: false }),
    ]);
    altRefs.push(row);
    alts.appendChild(row);
  });

  add(s.body, [
    imageBox(100, true),
    T('Chole Bhature', { size: 16, style: 'Bold' }),
    vegBadge(),
    T('₹80', { size: 14, style: 'Bold' }),
    panel,
    sectionLabel('Available now at this stall'),
    alts,
  ]);
  return { s: s, alt: altRefs[0] };
}

function buildCart() {
  const s = screen('05 Cart', { title: 'Your Cart', tab: 'cart', gap: 8 });
  const checkoutBtn = button('Proceed to Checkout');

  function line(name, price, prep, qty) {
    const row = F('Cart line / ' + name, {
      dir: 'HORIZONTAL', padY: 8, gap: 8, align: 'CENTER', stretch: true,
    });
    const col = F('col', { dir: 'VERTICAL', gap: 2, crossSize: 'FIXED' });
    col.layoutGrow = 1;
    add(col, [
      T(name, { size: 13, style: 'Bold' }),
      T('₹' + price + ' each · ~' + prep + ' min', { size: 11, color: MUTED }),
    ]);
    const qtyBox = F('qty', {
      dir: 'HORIZONTAL', stroke: LINE, radius: 3, padX: 8, padY: 4, crossSize: 'AUTO',
    });
    add(qtyBox, [T('−  ' + qty + '  +', { size: 12, stretch: false })]);
    add(row, [col, qtyBox, T('remove', { size: 11, color: DANGER, stretch: false })]);
    return row;
  }

  add(s.body, [
    line('Masala Dosa', 70, 10, 2),
    line('Filter Coffee', 25, 3, 1),
    spacer(4),
    summaryRow('Estimated ready time', '~10 min'),
    summaryRow('Subtotal', '₹165', true),
    checkoutBtn,
  ]);
  return { s: s, checkoutBtn: checkoutBtn };
}

function buildCheckout() {
  const s = screen('06 Checkout', { title: 'Checkout', back: true, gap: 8 });
  const payBtn = button('Continue to Payment');

  function radio(label, checked) {
    const row = F('Radio / ' + label, { dir: 'HORIZONTAL', gap: 8, align: 'CENTER', stretch: true });
    const dot = F('dot', { w: 14, h: 14, stroke: LINE, radius: 7, fill: checked ? LINE : WHITE });
    add(row, [dot, T(label, { size: 13, stretch: false })]);
    return row;
  }

  const notes = F('Notes', {
    dir: 'VERTICAL', fill: WHITE, stroke: LINE, radius: 3, pad: 8, h: 52,
    stretch: true, mainSize: 'FIXED',
  });
  add(notes, [T('e.g. no onions', { size: 12, color: FAINT })]);

  add(s.body, [
    sectionLabel('Order Summary'),
    summaryRow('Masala Dosa × 2', '₹140'),
    summaryRow('Filter Coffee × 1', '₹25'),
    summaryRow('Total', '₹165', true),
    spacer(4),
    sectionLabel('Pickup Time'),
    radio('ASAP (~10 min)', true),
    radio('Choose a slot', false),
    spacer(4),
    sectionLabel('Special instructions (optional)'),
    notes,
    payBtn,
  ]);
  return { s: s, payBtn: payBtn };
}

function buildPayment() {
  const s = screen('07 Payment', { title: 'Payment', back: true, gap: 8 });
  const confirmBtn = button('Pay & Confirm Order');

  function payOption(name, tag, lines, selected) {
    const opt = F('Pay option / ' + name, {
      dir: 'VERTICAL', fill: selected ? BAR : WHITE, stroke: LINE, radius: 4,
      pad: 10, gap: 4, stretch: true,
    });
    const head = F('head', {
      dir: 'HORIZONTAL', justify: 'SPACE_BETWEEN', align: 'CENTER', stretch: true,
    });
    const left = F('left', { dir: 'HORIZONTAL', gap: 8, align: 'CENTER', crossSize: 'AUTO' });
    const dot = F('dot', { w: 14, h: 14, stroke: LINE, radius: 7, fill: selected ? LINE : WHITE });
    add(left, [dot, T(name, { size: 13, style: 'Bold', stretch: false })]);
    head.appendChild(left);
    if (tag) {
      const tagBox = F('tag', {
        dir: 'HORIZONTAL', stroke: LINE, radius: 8, padX: 6, padY: 1, crossSize: 'AUTO',
      });
      add(tagBox, [T(tag, { size: 9.5, style: 'Bold', stretch: false })]);
      head.appendChild(tagBox);
    }
    opt.appendChild(head);
    for (const l of lines) {
      opt.appendChild(T(l.text, { size: l.strong ? 12 : 10.5, color: l.strong ? INK : '#666666', lh: 14 }));
    }
    return opt;
  }

  const privacyLink = F('Link / Data & Privacy', {
    dir: 'HORIZONTAL', gap: 4, padY: 8, stretch: true, align: 'CENTER',
  });
  add(privacyLink, [
    T('What happens to this order’s data?', { size: 11.5, color: '#333333', stretch: false }),
    T('Data & Privacy ›', { size: 11.5, style: 'Bold', stretch: false }),
  ]);

  add(s.body, [
    summaryRow('Total to pay', '₹165', true),
    spacer(2),
    payOption('UPI', 'MOST USED', [
      { text: 'You’ll be redirected to your UPI app to approve the payment. CanteenGo never sees or stores your UPI PIN, card number or CVV.' },
    ], true),
    payOption('Campus Wallet', null, [
      { text: 'Balance ₹450 — covers this order (₹285 left after)', strong: true },
      { text: 'Pre-loaded from the Student Portal. Deducted immediately on confirmation.' },
    ], false),
    payOption('Cash on Pickup', null, [
      { text: 'Pay at the counter when you collect. Nothing is stored.' },
    ], false),
    privacyLink,
    confirmBtn,
  ]);
  return { s: s, confirmBtn: confirmBtn, privacyLink: privacyLink };
}

function buildConfirmation() {
  const s = screen('08 Order confirmed', { title: 'Order Placed', gap: 8 });
  const trackBtn = button('Track Order');
  const homeBtn = button('Back to Home', 'secondary');

  const tokenBox = F('Token box', {
    dir: 'VERTICAL', stroke: LINE, strokeW: 2, radius: 6, pad: 18, gap: 6,
    align: 'CENTER', stretch: true,
  });
  add(tokenBox, [
    T('PICKUP TOKEN', { size: 11, color: '#444444', align: 'CENTER' }),
    T('#482', { size: 34, style: 'Bold', align: 'CENTER' }),
    T('Dosa Corner — Counter 2', { size: 12, align: 'CENTER' }),
  ]);

  const receipt = F('Receipt', {
    dir: 'VERTICAL', fill: SOFT, stroke: LINE, radius: 3, pad: 10, stretch: true,
  });
  add(receipt, [T('₹165 paid via UPI. No card number or PIN was stored.', { size: 12.5, lh: 17 })]);

  add(s.body, [
    T('Your order is confirmed', { size: 16, style: 'Bold' }),
    tokenBox,
    receipt,
    T('Estimated ready in ~10 minutes. We’ll alert you when it’s ready — you don’t need to listen for your number.',
      { size: 12.5, lh: 17 }),
    trackBtn,
    homeBtn,
  ]);
  return { s: s, trackBtn: trackBtn, homeBtn: homeBtn };
}

function buildTracking() {
  const s = screen('09 Order tracking', { title: 'Orders', tab: 'orders', gap: 8 });

  const banner = F('Ready banner', {
    dir: 'VERTICAL', fill: LINE, stroke: LINE, strokeW: 2, radius: 4, pad: 12, gap: 4,
    align: 'CENTER', stretch: true,
  });
  add(banner, [
    T('READY FOR PICKUP', { size: 15, style: 'Bold', color: WHITE, align: 'CENTER' }),
    T('Collect token #482 at Counter 2', { size: 12, color: WHITE, align: 'CENTER' }),
  ]);

  const tokenBox = F('Token box', {
    dir: 'VERTICAL', stroke: LINE, strokeW: 3, radius: 6, pad: 14, gap: 4,
    align: 'CENTER', stretch: true,
  });
  add(tokenBox, [
    T('PICKUP TOKEN', { size: 11, color: '#444444', align: 'CENTER' }),
    T('#482', { size: 30, style: 'Bold', align: 'CENTER' }),
  ]);

  const steps = F('Status stepper', { dir: 'VERTICAL', gap: 0, stretch: true });
  [['Placed', 'done'], ['Preparing', 'done'], ['Ready for Pickup', 'current'], ['Picked Up', '']]
    .forEach(([label, state]) => {
      const row = F('Step / ' + label, {
        dir: 'HORIZONTAL', gap: 10, padY: 8, align: 'CENTER', stretch: true,
      });
      const isDone = state === 'done';
      const isCur = state === 'current';
      const dot = F('dot', {
        w: 16, h: 16, radius: 8, stroke: isDone || isCur ? LINE : '#999999',
        strokeW: 2, fill: isDone ? LINE : WHITE,
      });
      add(row, [dot, T(label, {
        size: 13, stretch: false,
        style: isCur ? 'Bold' : 'Regular',
        color: isDone || isCur ? INK : '#999999',
      })]);
      steps.appendChild(row);
    });

  const privacyLink = F('Link / Manage history', {
    dir: 'VERTICAL', gap: 2, padY: 8, stretch: true,
  });
  add(privacyLink, [
    T('Order history is kept for 90 days.', { size: 11.5, color: '#333333' }),
    T('Manage or clear it ›', { size: 11.5, style: 'Bold' }),
  ]);

  add(s.body, [banner, tokenBox, steps, sectionLabel('Past Orders'),
    T('#356 — Dosa Corner — ₹95   Yesterday, 1:04 PM', { size: 12, color: '#444444', lh: 16 }),
    privacyLink,
  ]);
  return { s: s, privacyLink: privacyLink };
}

function buildProfile() {
  const s = screen('10 Profile', { title: 'Profile', tab: 'profile', gap: 8 });
  const list = F('Menu list', { dir: 'VERTICAL', stroke: LINE, radius: 4, stretch: true });
  const rowPay = menuRow('Payment Methods & Security', 'UPI IDs, wallet, saved methods');
  const rowPrivacy = menuRow('Data & Privacy', 'What’s stored, for how long, who sees it');
  const rowHistory = menuRow('Order History', 'Past and active orders');
  const rowLogout = menuRow('Log Out', null);
  add(list, [rowPay, rowPrivacy, rowHistory, rowLogout]);

  add(s.body, [
    T('Logged in as Campus SSO account', { size: 12, color: '#444444' }),
    spacer(2),
    list,
  ]);
  return { s: s, rowPay: rowPay, rowPrivacy: rowPrivacy, rowHistory: rowHistory };
}

function buildPayments() {
  const s = screen('11 Payment methods & security', {
    title: 'Payment Methods', back: true, gap: 8,
  });
  const viewPrivacy = button('View Data & Privacy ›', 'secondary');

  function saved(title, sub, action, danger) {
    const row = F('Saved / ' + title, {
      dir: 'HORIZONTAL', fill: WHITE, stroke: LINE, radius: 4, pad: 10, gap: 8,
      align: 'CENTER', stretch: true,
    });
    const col = F('col', { dir: 'VERTICAL', gap: 2, crossSize: 'FIXED' });
    col.layoutGrow = 1;
    add(col, [
      T(title, { size: 12.5, style: 'Bold' }),
      T(sub, { size: 11, color: '#444444' }),
    ]);
    const btn = F('action', {
      dir: 'HORIZONTAL', stroke: danger ? DANGER : '#999999', radius: 3,
      padX: 8, padY: 5, crossSize: 'AUTO',
    });
    add(btn, [T(action, { size: 11, color: danger ? DANGER : MUTED, stretch: false })]);
    add(row, [col, btn]);
    return row;
  }

  add(s.body, [
    sectionLabel('Saved methods'),
    saved('UPI', 'student@upi', 'Remove', true),
    saved('Campus Wallet', 'Balance ₹450', 'Student Portal', false),
    spacer(4),
    bulletList([
      'No card numbers or CVV are stored. Card payments, if used, go through the gateway only.',
      'UPI payments are approved in your own UPI app — CanteenGo never receives your PIN.',
    ]),
    viewPrivacy,
  ]);
  return { s: s, viewPrivacy: viewPrivacy };
}

function buildPrivacy() {
  const s = screen('12 Data & privacy', { title: 'Data & Privacy', back: true, gap: 6 });
  add(s.body, [
    sectionLabel('How long we keep things'),
    bulletList([
      'Order history: 90 days, then permanently deleted. Not carried over between semesters.',
      'Payment records: 90 days for refund and dispute handling, then deleted.',
    ]),
    sectionLabel('Who can see your orders'),
    bulletList([
      'The stall preparing your order sees your token number, the items, and the pickup time — not your name or phone number.',
      'Canteen vendors cannot see your transaction history or personal details.',
      'Campus administrators see anonymised totals only.',
    ]),
    sectionLabel('What we never collect'),
    bulletList([
      'Location is never collected — not in the background, and not at pickup.',
      'No spending profile is built, and nothing is sold or shared with advertisers.',
    ]),
    spacer(2),
    sectionLabel('Your controls'),
    button('Clear Order History Now', 'secondary'),
    button('Download My Data', 'secondary'),
  ]);
  return { s: s };
}

// ---------- Prototype wiring ----------
async function setReactions(node, reactions) {
  if (typeof node.setReactionsAsync === 'function') {
    await node.setReactionsAsync(reactions);
  } else {
    node.reactions = reactions;
  }
}

async function link(node, destFrame) {
  if (!node || !destFrame) return;
  await setReactions(node, [{
    trigger: { type: 'ON_CLICK' },
    actions: [{
      type: 'NODE',
      destinationId: destFrame.id,
      navigation: 'NAVIGATE',
      transition: null,
      preserveScrollPosition: false,
    }],
  }]);
}

/** Figma's BACK action pops the prototype history, mirroring app.js goBack(). */
async function linkBack(node) {
  if (!node) return;
  await setReactions(node, [{
    trigger: { type: 'ON_CLICK' },
    actions: [{ type: 'BACK' }],
  }]);
}

async function wireTabs(tabs, dest) {
  if (!tabs) return;
  await link(tabs.home, dest.home);
  await link(tabs.cart, dest.cart);
  await link(tabs.orders, dest.tracking);
  await link(tabs.profile, dest.profile);
}

// ---------- Main ----------
async function main() {
  await loadFonts();

  const login = buildLogin();
  const home = buildHome();
  const item = buildItemDetail();
  const soldOut = buildItemSoldOut();
  const cart = buildCart();
  const checkout = buildCheckout();
  const payment = buildPayment();
  const confirmation = buildConfirmation();
  const tracking = buildTracking();
  const profile = buildProfile();
  const payments = buildPayments();
  const privacy = buildPrivacy();

  const screens = [login, home, item, soldOut, cart, checkout,
    payment, confirmation, tracking, profile, payments, privacy];
  const frames = screens.map(x => x.s.frame);

  // Lay the frames out in a grid on the canvas.
  const startX = figma.viewport.center.x - (4 * (W + 60)) / 2;
  const startY = figma.viewport.center.y - (3 * (H + 90)) / 2;
  frames.forEach((f, i) => {
    f.x = Math.round(startX + (i % 4) * (W + 60));
    f.y = Math.round(startY + Math.floor(i / 4) * (H + 90));
    figma.currentPage.appendChild(f);
  });

  const dest = {
    home: home.s.frame,
    cart: cart.s.frame,
    tracking: tracking.s.frame,
    profile: profile.s.frame,
  };

  // Login
  await link(login.sso, home.s.frame);
  await link(login.login, home.s.frame);
  await link(login.guest, home.s.frame);

  // Home
  await link(home.cards['Masala Dosa'], item.s.frame);
  await link(home.cards['Idli Sambar'], item.s.frame);
  await link(home.cards['Chole Bhature'], soldOut.s.frame);
  await link(home.cartBtn, cart.s.frame);
  await wireTabs(home.s.tabs, dest);

  // Item detail
  await linkBack(item.s.back);
  await link(item.addBtn, cart.s.frame);

  // Sold-out detail
  await linkBack(soldOut.s.back);
  await link(soldOut.alt, item.s.frame);

  // Cart
  await link(cart.checkoutBtn, checkout.s.frame);
  await wireTabs(cart.s.tabs, dest);

  // Checkout / payment
  await linkBack(checkout.s.back);
  await link(checkout.payBtn, payment.s.frame);
  await linkBack(payment.s.back);
  await link(payment.privacyLink, privacy.s.frame);
  await link(payment.confirmBtn, confirmation.s.frame);

  // Confirmation
  await link(confirmation.trackBtn, tracking.s.frame);
  await link(confirmation.homeBtn, home.s.frame);

  // Tracking
  await link(tracking.privacyLink, privacy.s.frame);
  await wireTabs(tracking.s.tabs, dest);

  // Profile branch
  await link(profile.rowPay, payments.s.frame);
  await link(profile.rowPrivacy, privacy.s.frame);
  await link(profile.rowHistory, tracking.s.frame);
  await wireTabs(profile.s.tabs, dest);
  await linkBack(payments.s.back);
  await link(payments.viewPrivacy, privacy.s.frame);
  await linkBack(privacy.s.back);

  // Prototype entry point.
  try {
    figma.currentPage.flowStartingPoints = [
      { nodeId: login.s.frame.id, name: 'CanteenGo v2' },
    ];
  } catch (e) {
    /* older editors: the user can set the starting point by hand */
  }

  figma.currentPage.selection = frames;
  figma.viewport.scrollAndZoomIntoView(frames);
  figma.closePlugin('Built ' + frames.length + ' screens with prototype links wired.');
}

main().catch(err => {
  figma.closePlugin('Error: ' + (err && err.message ? err.message : String(err)));
});
