/* CanteenGo — Low-Fidelity Prototype v2
   Plain JS, in-memory state (no backend). Built to support the task flow in
   protocol/study_protocol.md (T1-T6).

   v2 changes are driven by the September 2026 interview round (n=7); each is
   marked [Theme N] against the theme in research/04_qualitative_analysis.md.
*/

// ---------- Data ----------
const vendors = [
  { id: 'all', name: 'All' },
  { id: 'tandoori', name: 'Tandoori Treats' },
  { id: 'dosa', name: 'Dosa Corner' },
  { id: 'wok', name: 'Wok This Way' },
  { id: 'brew', name: 'Brew & Bake' },
];

// prep = minutes to prepare, surfaced before ordering [Theme 5]
const items = [
  { id: 'i1', vendor: 'tandoori', name: 'Paneer Butter Masala Thali', price: 120, veg: true, soldOut: false, prep: 14, allergens: ['Dairy'], desc: 'Cottage cheese simmered in a rich tomato-butter gravy, served with rice.' },
  { id: 'i2', vendor: 'tandoori', name: 'Dal Makhani Roll', price: 60, veg: true, soldOut: false, prep: 8, allergens: ['Dairy', 'Gluten'], desc: 'Slow-cooked black lentils wrapped in a soft roti roll.' },
  { id: 'i3', vendor: 'tandoori', name: 'Chole Bhature', price: 80, veg: true, soldOut: true, prep: 12, allergens: ['Gluten'], desc: 'Spiced chickpea curry with fried bread.' },
  { id: 'i4', vendor: 'tandoori', name: 'Butter Naan', price: 30, veg: true, soldOut: false, prep: 6, allergens: ['Gluten', 'Dairy'], desc: 'Tandoor-baked leavened bread brushed with butter.' },
  { id: 'i5', vendor: 'dosa', name: 'Masala Dosa', price: 70, veg: true, soldOut: false, prep: 10, allergens: [], desc: 'Crisp rice crepe filled with spiced potato masala, served with sambar and chutney.' },
  { id: 'i6', vendor: 'dosa', name: 'Idli Sambar', price: 50, veg: true, soldOut: false, prep: 5, allergens: [], desc: 'Steamed rice cakes served with lentil sambar and coconut chutney.' },
  { id: 'i7', vendor: 'dosa', name: 'Filter Coffee', price: 25, veg: true, soldOut: false, prep: 3, allergens: ['Dairy'], desc: 'South Indian style filter coffee.' },
  { id: 'i8', vendor: 'dosa', name: 'Rava Upma', price: 55, veg: true, soldOut: false, prep: 7, allergens: ['Gluten'], desc: 'Savoury semolina porridge with vegetables and curry leaves.' },
  { id: 'i9', vendor: 'wok', name: 'Veg Hakka Noodles', price: 90, veg: true, soldOut: false, prep: 11, allergens: ['Gluten', 'Soy'], desc: 'Stir-fried noodles with mixed vegetables in a light soy sauce.' },
  { id: 'i10', vendor: 'wok', name: 'Chilli Paneer', price: 100, veg: true, soldOut: false, prep: 13, allergens: ['Dairy', 'Soy'], desc: 'Crispy cottage cheese tossed in a spicy Indo-Chinese sauce.' },
  { id: 'i11', vendor: 'wok', name: 'Spring Rolls', price: 70, veg: true, soldOut: true, prep: 9, allergens: ['Gluten'], desc: 'Crispy rolls stuffed with vegetables.' },
  { id: 'i12', vendor: 'brew', name: 'Cold Coffee', price: 60, veg: true, soldOut: false, prep: 4, allergens: ['Dairy'], desc: 'Blended chilled coffee with milk.' },
  { id: 'i13', vendor: 'brew', name: 'Blueberry Muffin', price: 45, veg: true, soldOut: false, prep: 2, allergens: ['Gluten', 'Egg', 'Dairy'], desc: 'Freshly baked muffin with blueberries.' },
  { id: 'i14', vendor: 'brew', name: 'Veg Sandwich', price: 65, veg: true, soldOut: false, prep: 6, allergens: ['Gluten'], desc: 'Grilled sandwich with mixed vegetables and chutney.' },
  { id: 'i15', vendor: 'brew', name: 'Choco Croissant', price: 55, veg: true, soldOut: false, prep: 3, allergens: ['Gluten', 'Egg', 'Dairy'], desc: 'Flaky croissant filled with chocolate.' },
];

const PRICE_CAPS = [
  { label: 'Any', value: 0 },
  { label: '≤ ₹50', value: 50 },
  { label: '≤ ₹75', value: 75 },
  { label: '≤ ₹100', value: 100 },
];

// ---------- State ----------
let cart = [];
let activeVendor = 'all';
let currentDetailItem = null;
let detailQty = 1;
let selectedPayMethod = 'upi';   // [Theme 3] UPI is the default, not the wallet
let maxPrice = 0;                // [Theme 6] discrete cap, not a slider
let currentOrder = null;
let orderCounter = 481;
let walletBalance = 450;
let savedUpi = 'student@upi';
let statusStages = ['Placed', 'Preparing', 'Ready for Pickup', 'Picked Up'];
let statusIndex = 0;
let statusTimer = null;
let notifyList = [];             // [Theme 1] restock notification requests
let pastOrders = [
  { token: '#356', vendor: 'Dosa Corner', total: 95, when: 'Yesterday, 1:04 PM' },
];
let orderHistoryCleared = false;
let isGuest = true;

// ---------- Navigation ----------
// The four bottom-nav tabs are root screens: landing on one always starts a
// fresh back-stack for whatever you drill into next from there.
const TAB_SCREENS = ['home', 'cart', 'tracking', 'profile'];
let navStack = [];

function activateScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById('screen-' + id).classList.add('active');

  const nav = document.getElementById('bottomNav');
  if (TAB_SCREENS.includes(id)) {
    nav.style.display = 'flex';
    document.querySelectorAll('.nav-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === id);
    });
  } else {
    nav.style.display = 'none';
  }

  if (id === 'home') renderItems();
  if (id === 'cart') renderCart();
  if (id === 'tracking') renderTracking();
  if (id === 'profile') renderProfile();
  if (id === 'payments') renderPayments();
  if (id === 'checkout') renderCheckout();
  if (id === 'payment') renderPayment();
}

function showScreen(id, isTab) {
  const activeEl = document.querySelector('.screen.active');
  const fromId = activeEl ? activeEl.id.replace('screen-', '') : null;

  if (fromId && fromId !== id) {
    // Jumping to a tab root (Home/Cart/Orders/Profile) starts a clean
    // back-stack. Any other move records where we came from, so the
    // topbar back button can return to the real previous screen instead
    // of a single hardcoded destination.
    navStack = TAB_SCREENS.includes(id) ? [] : [...navStack, fromId];
  }

  activateScreen(id);
}

// Used by every topbar back button. Pops the actual screen the user
// arrived from (falls back to Home if the stack is empty, e.g. on a
// hard refresh mid-flow).
function goBack() {
  activateScreen(navStack.pop() || 'home');
}

// ---------- Login ----------
function handleSSO() {
  // [Theme 3] Simulated institute single sign-on, requested by P2 and P7.
  isGuest = false;
  showToast('Signed in via Campus SSO');
  showScreen('home', true);
}

function handleLogin() {
  const idVal = document.getElementById('loginId').value.trim();
  const pin = document.getElementById('loginPin').value.trim();
  const err = document.getElementById('loginError');
  if (!idVal || !/^\d{4}$/.test(pin)) {
    err.textContent = !idVal ? 'Please enter your Student/Staff ID.' : 'PIN must be exactly 4 digits.';
    err.classList.add('show');
    return;
  }
  err.classList.remove('show');
  isGuest = false;
  showScreen('home', true);
}

function handleLogout() {
  isGuest = true;
  cart = [];
  navStack = [];
  updateCartBadge();
  document.getElementById('loginId').value = '';
  document.getElementById('loginPin').value = '';
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById('screen-login').classList.add('active');
  document.getElementById('bottomNav').style.display = 'none';
}

// ---------- Home / browse ----------
function renderVendorTabs() {
  const wrap = document.getElementById('vendorTabs');
  wrap.innerHTML = '';
  vendors.forEach(v => {
    const btn = document.createElement('button');
    btn.className = 'vendor-tab' + (v.id === activeVendor ? ' active' : '');
    btn.textContent = v.name;
    btn.onclick = () => { activeVendor = v.id; renderVendorTabs(); renderItems(); };
    wrap.appendChild(btn);
  });
}

function renderPriceChips() {
  const wrap = document.getElementById('priceChips');
  wrap.innerHTML = '';
  PRICE_CAPS.forEach(c => {
    const btn = document.createElement('button');
    btn.className = 'chip' + (c.value === maxPrice ? ' active' : '');
    btn.textContent = c.label;
    btn.onclick = () => { maxPrice = c.value; renderPriceChips(); renderItems(); };
    wrap.appendChild(btn);
  });
}

function toggleFilterPanel() {
  document.getElementById('filterPanel').classList.toggle('show');
}

function renderItems() {
  renderVendorTabs();
  renderPriceChips();
  const search = (document.getElementById('searchInput').value || '').toLowerCase();
  const vegOnly = document.getElementById('vegOnly').checked;
  const hideSoldOut = document.getElementById('hideSoldOut').checked;
  const sort = document.getElementById('sortSelect').value;

  let list = items.filter(it => {
    if (activeVendor !== 'all' && it.vendor !== activeVendor) return false;
    if (search && !it.name.toLowerCase().includes(search)) return false;
    if (vegOnly && !it.veg) return false;
    if (maxPrice && it.price > maxPrice) return false;
    if (hideSoldOut && it.soldOut) return false;   // [Theme 1] P7's request
    return true;
  });

  if (sort === 'low') list = [...list].sort((a, b) => a.price - b.price);
  if (sort === 'high') list = [...list].sort((a, b) => b.price - a.price);

  const grid = document.getElementById('itemGrid');
  grid.innerHTML = '';
  if (list.length === 0) {
    grid.innerHTML = '<p style="grid-column:1/-1;color:#555;">No items match your search/filters.</p>';
    return;
  }
  list.forEach(it => {
    const card = document.createElement('div');
    card.className = 'item-card' + (it.soldOut ? ' soldout' : '');
    card.onclick = () => openItemDetail(it.id);
    // [Theme 1] Availability is now legible on the grid, before any tap:
    // a ribbon over the image plus an icon + text label, not grey shading.
    card.innerHTML = `
      <div class="item-img">IMG
        ${it.soldOut ? '<span class="soldout-ribbon"><span class="soldout-icon">&#10005;</span> SOLD OUT</span>' : ''}
      </div>
      <div class="item-name">${it.name}</div>
      <div class="veg-badge">VEG</div>
      <div class="item-price">₹${it.price}</div>
      ${it.soldOut
        ? '<div class="soldout-sub">Back tomorrow · tap for alternatives</div>'
        : `<div class="prep-badge">&#9201; ~${it.prep} min</div>
           <button class="item-add-btn" data-add>Add</button>`}
    `;
    if (!it.soldOut) {
      card.querySelector('[data-add]').onclick = (e) => {
        e.stopPropagation();
        addToCart(it.id, 1);
        showToast(it.name + ' added to cart');
      };
    }
    grid.appendChild(card);
  });
}

// ---------- Item detail ----------
function openItemDetail(itemId) {
  const it = items.find(x => x.id === itemId);
  currentDetailItem = it;
  detailQty = 1;
  const vendorName = vendors.find(v => v.id === it.vendor).name;
  document.getElementById('itemVendorName').textContent = vendorName;
  document.getElementById('itemName').textContent = it.name;
  document.getElementById('itemPrice').textContent = '₹' + it.price;
  document.getElementById('itemDesc').textContent = it.desc;
  document.getElementById('itemAllergens').textContent = it.allergens.length ? 'Contains: ' + it.allergens.join(', ') : '';
  document.getElementById('detailQty').textContent = detailQty;
  document.getElementById('itemPrep').innerHTML = it.soldOut
    ? ''
    : `&#9201; Usually ready in <strong>~${it.prep} min</strong>`;

  const soldOutBlock = document.getElementById('itemSoldOutBlock');
  const availBlock = document.getElementById('itemAvailableBlock');
  if (it.soldOut) {
    soldOutBlock.style.display = 'block';
    availBlock.style.display = 'none';
    renderNotifyBtn();
    renderAlternatives(it);
  } else {
    soldOutBlock.style.display = 'none';
    availBlock.style.display = 'block';
    updateAddBtnLabel();
  }
  showScreen('item');
}

// [Theme 1] P4 asked for a "Suggest Similar" affordance on unavailable items.
function renderAlternatives(it) {
  const wrap = document.getElementById('altItems');
  const alts = items.filter(x => x.vendor === it.vendor && !x.soldOut).slice(0, 3);
  wrap.innerHTML = alts.map(a => `
    <div class="alt-row" onclick="openItemDetail('${a.id}')">
      <span class="alt-name">${a.name}</span>
      <span class="alt-meta">₹${a.price} · ~${a.prep} min</span>
      <span class="chev">&rsaquo;</span>
    </div>`).join('');
}

// [Theme 1] P4/P7 asked for a restock notification instead of a dead end.
function toggleNotify() {
  const id = currentDetailItem.id;
  const i = notifyList.indexOf(id);
  if (i === -1) {
    notifyList.push(id);
    showToast("We'll notify you when " + currentDetailItem.name + ' is back');
  } else {
    notifyList.splice(i, 1);
    showToast('Notification cancelled');
  }
  renderNotifyBtn();
}

function renderNotifyBtn() {
  const btn = document.getElementById('notifyBtn');
  const on = notifyList.includes(currentDetailItem.id);
  btn.textContent = on ? "✓ We'll notify you — tap to cancel" : "Notify me when it's back";
  btn.classList.toggle('active', on);
}

function changeDetailQty(delta) {
  detailQty = Math.max(1, detailQty + delta);
  document.getElementById('detailQty').textContent = detailQty;
  updateAddBtnLabel();
}

function updateAddBtnLabel() {
  if (!currentDetailItem) return;
  document.getElementById('addToCartBtn').textContent = `Add to Cart — ₹${currentDetailItem.price * detailQty}`;
}

function addDetailToCart() {
  addToCart(currentDetailItem.id, detailQty);
  showToast(currentDetailItem.name + ' added to cart');
  showScreen('home', true);
}

// ---------- Cart ----------
function addToCart(itemId, qty) {
  const existing = cart.find(c => c.itemId === itemId);
  if (existing) existing.qty += qty;
  else cart.push({ itemId, qty });
  updateCartBadge();
}

function changeCartQty(itemId, delta) {
  const line = cart.find(c => c.itemId === itemId);
  if (!line) return;
  line.qty = Math.max(1, line.qty + delta);
  renderCart();
  updateCartBadge();
}

function removeFromCart(itemId) {
  cart = cart.filter(c => c.itemId !== itemId);
  renderCart();
  updateCartBadge();
}

function updateCartBadge() {
  const count = cart.reduce((s, c) => s + c.qty, 0);
  const badge = document.getElementById('cartBadge');
  if (count > 0) {
    badge.style.display = 'inline-block';
    badge.textContent = count;
  } else {
    badge.style.display = 'none';
  }
}

function cartTotal() {
  return cart.reduce((sum, c) => {
    const it = items.find(x => x.id === c.itemId);
    return sum + it.price * c.qty;
  }, 0);
}

// [Theme 5] Prep estimate for the whole cart = the slowest item in it.
function cartPrepMinutes() {
  if (cart.length === 0) return 0;
  return Math.max(...cart.map(c => items.find(x => x.id === c.itemId).prep));
}

function renderCart() {
  const wrap = document.getElementById('cartContent');
  if (cart.length === 0) {
    wrap.innerHTML = `
      <div class="empty-state">
        <p>Your cart is empty.</p>
        <p>Browse the menu to add items.</p>
        <button class="btn" onclick="showScreen('home', true)">Browse Menu</button>
      </div>`;
    return;
  }
  let html = '';
  cart.forEach(c => {
    const it = items.find(x => x.id === c.itemId);
    html += `
      <div class="cart-line">
        <div>
          <div class="cart-line-name">${it.name}</div>
          <div class="cart-line-sub">₹${it.price} each · ~${it.prep} min</div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <div class="stepper">
            <button onclick="changeCartQty('${it.id}', -1)">&minus;</button>
            <span class="qty">${c.qty}</span>
            <button onclick="changeCartQty('${it.id}', 1)">+</button>
          </div>
          <button class="remove-link" onclick="removeFromCart('${it.id}')">remove</button>
        </div>
      </div>`;
  });
  const total = cartTotal();
  html += `
    <div class="summary-row"><span>Estimated ready time</span><span>~${cartPrepMinutes()} min</span></div>
    <div class="summary-row total"><span>Subtotal</span><span>₹${total}</span></div>
    <button class="btn" onclick="showScreen('checkout')">Proceed to Checkout</button>`;
  wrap.innerHTML = html;
}

// ---------- Checkout ----------
function renderCheckout() {
  const wrap = document.getElementById('checkoutSummary');
  let html = '';
  cart.forEach(c => {
    const it = items.find(x => x.id === c.itemId);
    html += `<div class="summary-row"><span>${it.name} × ${c.qty}</span><span>₹${it.price * c.qty}</span></div>`;
  });
  html += `<div class="summary-row total"><span>Total</span><span>₹${cartTotal()}</span></div>`;
  wrap.innerHTML = html;
  document.getElementById('checkoutEta').textContent = `~${cartPrepMinutes()} min`;
}

// ---------- Payment ----------
function renderPayment() {
  const total = cartTotal();
  document.getElementById('paymentTotal').textContent = '₹' + total;
  // [Theme 3] Balance and whether it covers this order, visible without
  // selecting the method first (P2, P5, P7 all had to go looking).
  const covers = walletBalance >= total;
  document.getElementById('walletLine').innerHTML = covers
    ? `Balance ₹${walletBalance} — <strong>covers this order</strong> (₹${walletBalance - total} left after)`
    : `Balance ₹${walletBalance} — <strong>not enough</strong> for this ₹${total} order`;
}

function selectPayment(method) {
  selectedPayMethod = method;
  document.querySelectorAll('.pay-option').forEach(el => {
    const isSel = el.dataset.method === method;
    el.classList.toggle('selected', isSel);
    el.querySelector('input[type=radio]').checked = isSel;
  });
}

function openConfirmModal() {
  if (cart.length === 0) { showToast('Your cart is empty'); return; }
  const methodLabel = { upi: 'UPI', wallet: 'Campus Wallet', cash: 'Cash on Pickup' }[selectedPayMethod];
  const total = cartTotal();
  let extra = '';
  if (selectedPayMethod === 'wallet') extra = ` Your wallet balance will go from ₹${walletBalance} to ₹${walletBalance - total}.`;
  if (selectedPayMethod === 'upi') extra = ' You will approve this in your UPI app.';
  if (selectedPayMethod === 'cash') extra = ' You will pay at the counter on pickup.';
  document.getElementById('modalText').textContent =
    `Confirm your order for ₹${total} using ${methodLabel}?` + extra;
  document.getElementById('confirmModal').classList.add('show');
}

function closeConfirmModal() {
  document.getElementById('confirmModal').classList.remove('show');
}

function confirmPayment() {
  closeConfirmModal();
  const total = cartTotal();
  const vendorIds = [...new Set(cart.map(c => items.find(x => x.id === c.itemId).vendor))];
  const vendorName = vendorIds.length === 1 ? vendors.find(v => v.id === vendorIds[0]).name : 'Multiple Vendors';
  const prep = cartPrepMinutes();
  orderCounter += 1;

  let receipt;
  if (selectedPayMethod === 'wallet') {
    walletBalance -= total;
    receipt = `₹${total} deducted from Campus Wallet. New balance: ₹${walletBalance}.`;
  } else if (selectedPayMethod === 'upi') {
    receipt = `₹${total} paid via UPI. No card number or PIN was stored.`;
  } else {
    receipt = `₹${total} due in cash at the counter. Nothing has been charged.`;
  }

  currentOrder = {
    token: '#' + orderCounter,
    vendor: vendorName,
    total,
    prep,
    counter: vendorIds.length === 1 ? (vendorIds[0] === 'tandoori' ? 1 : vendorIds[0] === 'dosa' ? 2 : vendorIds[0] === 'wok' ? 3 : 4) : '—',
  };
  statusIndex = 0;
  cart = [];
  updateCartBadge();

  document.getElementById('confTokenNum').textContent = currentOrder.token;
  document.getElementById('confVendorCounter').textContent = `${currentOrder.vendor} — Counter ${currentOrder.counter}`;
  document.getElementById('confReceipt').textContent = receipt;
  document.getElementById('confEta').textContent = `Estimated ready in ~${prep} minutes. We'll alert you when it's ready — you don't need to listen for your number.`;
  showScreen('confirmation');

  if (statusTimer) clearInterval(statusTimer);
  statusTimer = setInterval(() => {
    if (statusIndex < statusStages.length - 1) {
      statusIndex += 1;
      if (statusIndex === 2) showToast('Order ' + currentOrder.token + ' is READY — Counter ' + currentOrder.counter);
      if (document.getElementById('screen-tracking').classList.contains('active')) renderTracking();
    } else {
      clearInterval(statusTimer);
    }
  }, 10000);
}

// ---------- Tracking ----------
function renderTracking() {
  const wrap = document.getElementById('trackingContent');
  let html = '';
  if (currentOrder) {
    const isReady = statusIndex === 2;
    // [Theme 5] P6's frustration is the noisy pickup counter, not the queue:
    // the ready state has to be unmissable on the user's own screen.
    if (isReady) {
      html += `<div class="ready-banner">
        <div class="ready-title">&#9989; READY FOR PICKUP</div>
        <div class="ready-sub">Collect token ${currentOrder.token} at Counter ${currentOrder.counter}</div>
      </div>`;
    }
    html += `
      <div class="token-box${isReady ? ' ready' : ''}">
        <div style="font-size:11px;color:#444;">PICKUP TOKEN</div>
        <div class="token-num">${currentOrder.token}</div>
        <div style="font-size:12px;margin-top:6px;">${currentOrder.vendor} — Counter ${currentOrder.counter}</div>
      </div>
      <div class="status-stepper">`;
    statusStages.forEach((stage, i) => {
      const cls = i < statusIndex ? 'done' : (i === statusIndex ? 'current' : '');
      html += `<div class="status-step ${cls}"><span class="dot"></span>${stage}</div>`;
    });
    html += `</div>
      <button class="btn secondary sim-btn" onclick="advanceOrderStatus()">Simulate next stage →</button>
      <div class="hint">(Prototype control — advances status for demo purposes; updates automatically every 10s in a real session.)</div>`;
  } else {
    html += `<div class="empty-state"><p>No active orders.</p><button class="btn" onclick="showScreen('home', true)">Place an Order</button></div>`;
  }

  html += `<div class="section-label">Past Orders</div>`;
  if (orderHistoryCleared || pastOrders.length === 0) {
    html += `<p style="font-size:12px;color:#555;">No past orders.</p>`;
  } else {
    pastOrders.forEach(o => {
      html += `<div class="past-order">${o.token} — ${o.vendor} — ₹${o.total} <br>${o.when}</div>`;
    });
  }
  // [Theme 4] Three participants looked for privacy controls in Order History
  // before finding Profile, so the link is placed where they actually go.
  html += `<div class="privacy-inline">Order history is kept for 90 days.
    <button class="btn link inline" onclick="showScreen('privacy', true)">Manage or clear it &rsaquo;</button></div>`;
  wrap.innerHTML = html;
}

function advanceOrderStatus() {
  if (!currentOrder) return;
  if (statusIndex < statusStages.length - 1) statusIndex += 1;
  if (statusIndex === statusStages.length - 1) {
    pastOrders.unshift({ token: currentOrder.token, vendor: currentOrder.vendor, total: currentOrder.total, when: 'Just now' });
  }
  renderTracking();
}

// ---------- Profile / payments / privacy ----------
function renderProfile() {
  document.getElementById('profileAccountLine').textContent = isGuest
    ? 'Guest session'
    : 'Logged in as ' + (document.getElementById('loginId').value || 'Campus SSO account');
}

function renderPayments() {
  document.getElementById('savedUpiLine').textContent = savedUpi || 'No UPI ID saved';
  document.getElementById('savedWalletBal').textContent = walletBalance;
}

function removeUpi() {
  savedUpi = '';
  renderPayments();
  showToast('Saved UPI ID removed');
}

function clearHistory() {
  orderHistoryCleared = true;
  pastOrders = [];
  showToast('Order history cleared');
}

function downloadData() {
  showToast('Your data summary has been prepared (prototype)');
}

// ---------- Toast ----------
let toastTimer = null;
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

// ---------- Init ----------
document.getElementById('bottomNav').style.display = 'none';
renderVendorTabs();
renderPriceChips();
