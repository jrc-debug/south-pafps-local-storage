// --- LocalStorage CRUD for Orders ---
function getOrders() {
  return JSON.parse(localStorage.getItem('orders') || '[]');
}
function saveOrders(orders) {
  localStorage.setItem('orders', JSON.stringify(orders));
}

// Prevent ReferenceError for currentPage
var currentPage = null;
// API base used by POS modules (orders/products/sales/etc.)
// Keep this aligned with your Laravel routes under /public/api
var API_BASE_URL = '/SOUTH%20PAFPS-api/public/api';
// Used to prevent stale async renders from overwriting a newer page
var __navRenderId = 0;

function fetchJson(url, options) {
  return fetch(url, options).then(async (res) => {
    if (res.ok) return res.json();
    const contentType = res.headers.get('content-type') || '';
    const bodyText = await res.text().catch(() => '');
    const preview = (bodyText || '').slice(0, 1200);
    // Surface backend errors in console for easier debugging
    console.error('API request failed', {
      url,
      status: res.status,
      statusText: res.statusText,
      contentType,
      bodyPreview: preview,
    });
    throw new Error(`Request failed (${res.status})`);
  });
}

function getNavRenderId() {
  return __navRenderId;
}

function setPageHtml(page, navId, html) {
  // If user already navigated elsewhere, ignore late async results
  if (navId !== __navRenderId || currentPage !== page) return false;
  const el = document.getElementById('page-content');
  if (!el) return false;
  el.innerHTML = html;
  // Many pages inject inline SVG icons
  applySvgToElement(el);
  return true;
}

function setPageError(page, navId, html) {
  return setPageHtml(page, navId, html);
}
// Prevent ReferenceError for showOverview
function showOverview() {
  document.getElementById('overview-page').classList.remove('hidden');
  document.getElementById('login-page').classList.add('hidden');
  document.getElementById('app-page').classList.add('hidden');
}

// Prevent ReferenceError for expandedGroups
var expandedGroups = {};
// Prevent ReferenceError for showApp
function showApp() {
  // Hide login page, show app shell
  document.getElementById('login-page').classList.add('hidden');
  document.getElementById('app-page').classList.remove('hidden');
  document.getElementById('overview-page').classList.add('hidden');
  // Update sidebar and topbar with user info
  buildSidebar();
  // Show dashboard page by default
  navigateTo('dashboard');
}
// Return the global POS state object
function getState() {
  if (window.posState) return window.posState;
  window.posState = normalizeState(initState());
  return window.posState;
}

// Save the global POS state object to localStorage
function saveState(state) {
  try {
    window.posState = state;
    localStorage.setItem('pos_state', JSON.stringify(state));
  } catch (e) {
    console.error('Failed to save state:', e);
  }
}

// Prevent ReferenceError for bindOverviewClickFallback
function bindOverviewClickFallback() {}
// Show login page/modal when Access System button is clicked
function showLogin() {
  document.getElementById('overview-page').classList.add('hidden');
  document.getElementById('login-page').classList.remove('hidden');
}

function normalizeState(state) {
  if (!state || typeof state !== 'object') return initState();

  state.branches = Array.isArray(state.branches) ? state.branches : [];
  state.users = Array.isArray(state.users) ? state.users : [];
  state.products = Array.isArray(state.products) ? state.products : [];
  if (!state.products.length || isLegacyDefaultCatalog(state.products)) {
    state.products = getDefaultPosProducts();
  }
  applyDefaultCatalogPricing(state.products);
  state.shifts = Array.isArray(state.shifts) ? state.shifts : [];
  state.cashMovements = Array.isArray(state.cashMovements) ? state.cashMovements : [];
  state.sales = Array.isArray(state.sales) ? state.sales : [];
  state.cart = Array.isArray(state.cart) ? state.cart : [];
  state.shiftSchedules = state.shiftSchedules && typeof state.shiftSchedules === 'object' ? state.shiftSchedules : {};

  state.customers = Array.isArray(state.customers) ? state.customers : [];
  state.suppliers = Array.isArray(state.suppliers) ? state.suppliers : [];
  state.receivings = Array.isArray(state.receivings) ? state.receivings : [];
  state.reorderLogs = Array.isArray(state.reorderLogs) ? state.reorderLogs : [];
  state.promos = Array.isArray(state.promos) ? state.promos : [];
  state.orders = Array.isArray(state.orders) ? state.orders : [];
  state.arPayments = Array.isArray(state.arPayments) ? state.arPayments : [];
  state.auditLogs = Array.isArray(state.auditLogs) ? state.auditLogs : [];
  state.branchTransfers = Array.isArray(state.branchTransfers) ? state.branchTransfers : [];
  state.handoverNotes = Array.isArray(state.handoverNotes) ? state.handoverNotes : [];
  state.dashboardPrefs = state.dashboardPrefs && typeof state.dashboardPrefs === 'object' ? state.dashboardPrefs : {};
  state.posDraft = state.posDraft && typeof state.posDraft === 'object' ? state.posDraft : {};

  if (!state.scheduleView) state.scheduleView = 'daily';
  if (!state.scheduleDate) state.scheduleDate = toLocalDateString(new Date());
  if (!state.scheduleWeekStart) state.scheduleWeekStart = toLocalDateString(getMonday(new Date()));

  if (!Array.isArray(state.dashboardPrefs.pinnedKpis) || !state.dashboardPrefs.pinnedKpis.length) {
    state.dashboardPrefs.pinnedKpis = ['revenue', 'sales', 'activeShifts', 'lowStock'];
  }

  state.products.forEach(product => {
    (product.variants || []).forEach(variant => {
      if (typeof variant.reorderLevel !== 'number') variant.reorderLevel = 20;
      if (typeof variant.reserved !== 'number') variant.reserved = 0;
      if (!variant.branchStocks || typeof variant.branchStocks !== 'object') {
        const branchIds = state.branches.map(b => b.id);
        const split = Math.floor((variant.stock || 0) / Math.max(1, branchIds.length));
        let remainder = (variant.stock || 0) - split * branchIds.length;
        variant.branchStocks = {};
        branchIds.forEach((id, idx) => {
          variant.branchStocks[id] = split + (remainder > 0 ? 1 : 0);
          if (remainder > 0) remainder--;
        });
      } else {
        state.branches.forEach(branch => {
          if (typeof variant.branchStocks[branch.id] !== 'number') variant.branchStocks[branch.id] = 0;
        });
      }
      variant.stock = Object.values(variant.branchStocks).reduce((sum, qty) => sum + (parseInt(qty) || 0), 0);
    });
  });

  return state;
}

function isLegacyDefaultCatalog(products) {
  const legacyNames = ['Packaging Tape', 'Stretch Film', 'Bubble Wrap', 'Kraft Paper', 'Carton Box', 'Foam Sheet'];
  if (!Array.isArray(products) || products.length !== legacyNames.length) return false;
  return legacyNames.every((name, idx) => products[idx]?.name === name);
}

function skuPart(value, max = 6) {
  return ((value || '').match(/[A-Za-z0-9]+/g) || []).join('').toUpperCase().slice(0, max);
}

function buildVariantSku(productName, variantName, index) {
  const p = skuPart(productName, 4) || 'ITEM';
  const v = skuPart(variantName, 6) || String(index);
  return `${p}-${v}-${index}`;
}

function getDefaultPosProducts() {
  const catalog = [
    { name: 'Ripple Wall Cup (25s)', desc: '25s pack', variants: [
      { name: 'Black 8oz', price: 90 },
      { name: 'Black 12oz', price: 150 },
      { name: 'Black 16oz', price: 200 },
    ] },
    { name: 'Double Wall Cup (25s)', desc: '25s pack', variants: [
      { name: 'Kraft 8oz', price: 80 },
      { name: 'Kraft 12oz', price: 140 },
      { name: 'Kraft 16oz', price: 190 },
      { name: 'Black 8oz', price: 80 },
      { name: 'Black 12oz', price: 140 },
      { name: 'Black 16oz', price: 190 },
    ] },
    { name: 'Hard Cup (50s)', desc: '50s pack', variants: [
      { name: '16oz', price: 140 },
      { name: '22oz', price: 200 },
    ] },
    { name: 'Slim Cup (50s)', desc: '50s pack', variants: [
      { name: '16oz', price: 110 },
      { name: '22oz', price: 160 },
    ] },
    { name: 'PP Cup (50s)', desc: '50s pack', variants: [
      { name: 'T-Cup 12oz', price: 70 },
      { name: 'T-Cup 16oz', price: 90 },
      { name: 'T-Cup 22oz', price: 110 },
      { name: 'U-Cup 12oz', price: 90 },
      { name: 'U-Cup 16oz', price: 130 },
      { name: 'U-Cup 22oz', price: 170 },
    ] },
    { name: 'PET 98mm (50s)', desc: '50s pack', variants: [
      { name: '16oz', price: 120 },
      { name: '20oz', price: 180 },
    ] },
    { name: 'Dabba Cup (40s)', desc: '40s pack', variants: [
      { name: '12oz', price: 85 },
      { name: '16oz', price: 110 },
      { name: '20oz', price: 140 },
      { name: '22oz', price: 180 },
      { name: '24oz', price: 220 },
    ] },
    { name: 'Star Cup (100s)', desc: '100s pack', variants: [
      { name: '3oz', price: 15 },
      { name: '4oz', price: 18 },
      { name: '8oz', price: 23 },
      { name: '10oz', price: 26 },
      { name: '12oz', price: 30 },
      { name: '16oz', price: 38 },
      { name: '22oz', price: 46 },
      { name: '24oz', price: 54 },
    ] },
    { name: 'Greaseproof Paper (100s)', desc: '100s pack', variants: [
      { name: 'Plain', price: 85 },
      { name: 'Generic', price: 110 },
    ] },
    { name: 'Paper Cup (100s)', desc: '100s pack', variants: [
      { name: '3oz', price: 28 },
      { name: '6.5oz', price: 33 },
      { name: '8oz', price: 40 },
      { name: '12oz', price: 62 },
      { name: '16oz', price: 86 },
      { name: '20oz', price: 102 },
    ] },
    { name: 'Paper Bowl (50s)', desc: '50s pack', variants: [
      { name: '220cc', price: 52 },
      { name: '260cc', price: 62 },
      { name: '390cc', price: 70 },
      { name: '520cc', price: 85 },
      { name: '750cc', price: 110 },
      { name: '780cc', price: 120 },
      { name: '850cc', price: 135 },
      { name: '1000cc', price: 160 },
    ] },
    { name: 'Paper Boxes (10s)', desc: '10s pack', variants: [
      { name: 'Spaghetti Box', price: 30 },
      { name: 'Meal Box (Small)', price: 35 },
      { name: 'Meal Box (Medium)', price: 40 },
      { name: 'High Meal Box', price: 45 },
      { name: 'Chicken Box', price: 50 },
      { name: 'High Meal Box 1300cc', price: 60 },
    ] },
  ];

  let variantIndex = 1;
  return catalog.map((product, productIdx) => ({
    id: `p${productIdx + 1}`,
    name: product.name,
    desc: product.desc,
    active: true,
    variants: product.variants.map((variant) => {
      const sku = buildVariantSku(product.name, variant.name, variantIndex);
      const variantItem = {
        id: `v${variantIndex}`,
        name: variant.name,
        sku,
        price: variant.price,
        stock: 120,
      };
      variantIndex++;
      return variantItem;
    }),
  }));
}

function buildDefaultCatalogPriceMap() {
  const priceMap = new Map();
  getDefaultPosProducts().forEach(product => {
    const productKey = normalizeSearchText(product.name);
    const variantMap = new Map();
    (product.variants || []).forEach(variant => {
      variantMap.set(normalizeSearchText(variant.name), Number(variant.price) || 0);
    });
    priceMap.set(productKey, variantMap);
  });
  return priceMap;
}

function applyDefaultCatalogPricing(products) {
  const priceMap = buildDefaultCatalogPriceMap();
  (products || []).forEach(product => {
    const variantMap = priceMap.get(normalizeSearchText(product.name));
    if (!variantMap) return;
    (product.variants || []).forEach(variant => {
      const defaultPrice = variantMap.get(normalizeSearchText(variant.name));
      if (typeof defaultPrice !== 'number' || defaultPrice <= 0) return;
      const currentPrice = Number(variant.price);
      if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
        variant.price = defaultPrice;
      }
    });
  });
}

function normalizeSearchText(text) {
  return (text || '').toString().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function matchesSearchQuery(query, ...fields) {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return true;
  const haystack = fields.map(normalizeSearchText).join(' ');
  return normalizedQuery.split(' ').every(token => haystack.includes(token));
}

function initState() {
  const state = {
    branches: [
      { id: 'b1', name: 'Main Branch', address: 'San Pedro, Laguna', contact: '049-123-4567', active: true },
      { id: 'b2', name: 'South Branch', address: 'Biñan, Laguna', contact: '049-234-5678', active: true },
      { id: 'b3', name: 'North Branch', address: 'Calamba, Laguna', contact: '049-345-6789', active: true },
    ],
    users: [
      { id:'u1', name:'Administrator', username:'admin', password:'admin123', role:'admin', branchId:null },
    ],
    products: getDefaultPosProducts(),
    shifts: [],
    cashMovements: [],
    sales: [],
    cart: [],
    shiftSchedules: {},
    customers: [
      { id: 'c1', companyName: 'ABC Retail Supplies', contactPerson: 'Carlo Mendoza', phone: '0917-111-2233', email: '', address: 'San Pedro, Laguna', outstandingBalance: 0, notes: '' },
      { id: 'c2', companyName: 'Northlane Manufacturing', contactPerson: 'Liza Cruz', phone: '0918-204-8891', email: '', address: 'Calamba, Laguna', outstandingBalance: 0, notes: '' },
    ],
    suppliers: [
      { id: 'sup1', name: 'Packwell Industrial Supply', contact: '02-8123-4455' },
      { id: 'sup2', name: 'Laguna Packaging Source', contact: '049-998-7000' },
    ],
    receivings: [],
    reorderLogs: [],
    promos: [],
    orders: [],
    arPayments: [],
    auditLogs: [],
    branchTransfers: [],
    handoverNotes: [],
    dashboardPrefs: { pinnedKpis: ['revenue', 'sales', 'activeShifts', 'lowStock'] },
    posDraft: {
      customerId: '',
      discountType: 'none',
      discountValue: 0,
      discountReason: '',
      payMode: 'regular',
    },
    currentUser: null,
    scheduleView: 'daily',
    scheduleDate: toLocalDateString(new Date()),
    scheduleWeekStart: toLocalDateString(getMonday(new Date())),
  };
  return state;
}

function getMonday(d) {
  const dd = new Date(d);
  const day = dd.getDay();
  const diff = dd.getDate() - day + (day === 0 ? -6 : 1);
  dd.setDate(diff);
  return dd;
}

// FIX 1: toLocalDateString was missing its implementation body
function toLocalDateString(date) {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/* ══════════════════════════════════════════════════════
   AUTH
══════════════════════════════════════════════════════ */
function doLogin() {
  const s = getState();
  const u = document.getElementById('login-username').value.trim();
  const p = document.getElementById('login-password').value;
  const errEl = document.getElementById('login-error');
  let user = s.users.find(x => x.username === u && x.password === p);
  if (!user) {
    errEl.textContent = 'Invalid username or password. Please try again.';
    errEl.classList.add('show');
    return;
  }
  // Ensure user has a valid role
  if (!user.role) {
    // Default to 'admin' if username is 'admin', else 'user'
    user = { ...user, role: user.username === 'admin' ? 'admin' : 'user' };
  }
  errEl.classList.remove('show');
  s.currentUser = user;
  localStorage.setItem('pos_currentUser', JSON.stringify(user));
  recordAudit(s, { action: 'login', message: `User logged in: ${user.username}`, userId: user.id, branchId: user.branchId || null });
  showApp();
}

function doLogout() {
  closeAccountMenu();
  const s = getState();
  if (s.currentUser) recordAudit(s, { action: 'logout', message: `User logged out: ${s.currentUser.username}`, userId: s.currentUser.id, branchId: s.currentUser.branchId || null });
  s.currentUser = null;
  localStorage.removeItem('pos_currentUser');
  showOverview();
}

function toggleAccountMenu(event) {
  if (event) event.stopPropagation();
  const account = document.getElementById('topbar-account');
  if (!account) return;
  account.classList.toggle('open');
}

function closeAccountMenu() {
  const account = document.getElementById('topbar-account');
  if (!account) return;
  account.classList.remove('open');
}

/* ══════════════════════════════════════════════════════
   SIDEBAR
══════════════════════════════════════════════════════ */
function getNavItems() {
  const s = getState();
  const u = s.currentUser;
  if (!u) return [];
  if (u.role === 'admin') return [
    { type:'section', label:'Operations' },
    { type:'item', id:'pos', icon:'cart', label:'Point of Sale', page:'pos' },
    { type:'item', id:'customers', icon:'building', label:'Customers', page:'customers' },
    { type:'item', id:'orders', icon:'box', label:'Order Management', page:'orders' },
    { type:'group', id:'products', icon:'box', label:'Product Management', page:'product-mgmt', children:[
      { id:'inventory', icon:'chart', label:'Inventory Module', page:'inventory' },
    ]},
    { type:'group', id:'personnel', icon:'users', label:'Personnel Management', page:'personnel-mgmt', children:[
      { id:'schedule', icon:'calendar', label:'Shift Schedule', page:'shift-schedule' },
      { id:'payroll', icon:'money', label:'Payroll', page:'payroll' },
    ]},
    { type:'section', label:'Management' },
    { type:'item', id:'shift', icon:'clock', label:'Shift Management', page:'shift' },
    { type:'item', id:'reconcile', icon:'calculator', label:'Cash Reconciliation', page:'reconcile' },
    { type:'item', id:'reports', icon:'chart', label:'Reports', page:'reports' },
    { type:'item', id:'audit', icon:'clipboard', label:'Audit Log', page:'audit' },
    { type:'item', id:'transfers', icon:'transfer', label:'Branch Transfers', page:'transfers' },
    { type:'item', id:'users', icon:'key', label:'User Management', page:'users' },
    { type:'item', id:'branches', icon:'store', label:'Branch Management', page:'branches' },
  ];
  if (u.role === 'staff') return [
    { type:'section', label:'My Workspace' },
    { type:'item', id:'dashboard', icon:'home', label:'Dashboard', page:'dashboard' },
    { type:'item', id:'pos', icon:'cart', label:'Point of Sale', page:'pos' },
    { type:'item', id:'shift', icon:'clock', label:'My Shift', page:'shift' },
    { type:'item', id:'sales', icon:'receipt', label:'Sales History', page:'sales' },
  ];
  if (u.role === 'print') return [
    { type:'section', label:'Print Center' },
    { type:'item', id:'dashboard', icon:'printer', label:'Print Dashboard', page:'dashboard' },
    { type:'item', id:'receipts', icon:'receipt', label:'Receipts', page:'receipts' },
    { type:'item', id:'reports', icon:'chart', label:'Reports', page:'reports' },
  ];
  return [];
}

function buildSidebar() {
  const s = getState();
  const u = s.currentUser;
  if (!u) return;
  document.getElementById('sb-avatar').textContent = u.name[0].toUpperCase();
  document.getElementById('sb-name').textContent = u.name;
  document.getElementById('sb-role').textContent = u.role === 'admin' ? 'Administrator' : u.role === 'staff' ? 'Branch Staff' : 'Printing Personnel';
  const branch = s.branches.find(b => b.id === u.branchId);
  document.getElementById('topbar-branch').textContent = u.role === 'admin' ? 'All Branches' : (branch?.name || 'Unassigned');

  const nav = document.getElementById('sidebar-nav');
  nav.innerHTML = '';
  getNavItems().forEach(item => {
    if (item.type === 'section') {
      const el = document.createElement('div');
      el.className = 'nav-section-label';
      el.textContent = item.label;
      nav.appendChild(el);
    } else if (item.type === 'item') {
      const el = document.createElement('div');
      el.className = 'nav-item';
      el.dataset.page = item.page;
      el.dataset.id = item.id;
      el.innerHTML = `<span class="nav-icon">${iconSvg(item.icon)}</span>${item.label}`;
      el.onclick = () => navigateTo(item.page);
      nav.appendChild(el);
    } else if (item.type === 'group') {
      const el = document.createElement('div');
      el.className = 'nav-item' + (expandedGroups[item.id] ? ' expanded' : '');
      el.dataset.group = item.id;
      el.innerHTML = `<span class="nav-icon">${iconSvg(item.icon)}</span>${item.label}<span class="nav-chevron">›</span>`;
      el.onclick = (e) => { toggleGroup(item.id, item.page); };
      nav.appendChild(el);
      const sub = document.createElement('div');
      sub.className = 'nav-sub' + (expandedGroups[item.id] ? ' open' : '');
      sub.id = 'group-' + item.id;
      item.children.forEach(ch => {
        const ci = document.createElement('div');
        ci.className = 'nav-sub-item';
        ci.dataset.page = ch.page;
        ci.innerHTML = `<span class="nav-icon">${iconSvg(ch.icon)}</span>${ch.label}`;
        ci.onclick = () => navigateTo(ch.page);
        sub.appendChild(ci);
      });
      nav.appendChild(sub);
    }
  });
  updateNavActive();
}

function toggleGroup(id, page) {
  expandedGroups[id] = !expandedGroups[id];
  if (expandedGroups[id]) navigateTo(page);
  buildSidebar();
}

function updateNavActive() {
  document.querySelectorAll('.nav-item[data-page]').forEach(el => {
    el.classList.toggle('active', el.dataset.page === currentPage);
  });
  document.querySelectorAll('.nav-sub-item[data-page]').forEach(el => {
    el.classList.toggle('active', el.dataset.page === currentPage);
  });
}

/* ══════════════════════════════════════════════════════
   ROUTING
══════════════════════════════════════════════════════ */
function navigateTo(page) {
  currentPage = page;
  __navRenderId++;
  updateNavActive();
  const pageContent = document.getElementById('page-content');
  if (pageContent) {
    // Basic fade to mask innerHTML swaps (doesn't require CSS changes)
    if (!pageContent.dataset || pageContent.dataset.fadeInit !== '1') {
      pageContent.style.transition = 'opacity 140ms ease';
      if (pageContent.dataset) pageContent.dataset.fadeInit = '1';
    }
    pageContent.style.opacity = '0';
    requestAnimationFrame(() => { pageContent.style.opacity = '1'; });
  }
  const pages = {
    'dashboard': renderDashboard,
    'pos': renderPOS,
    'customers': renderCustomers,
    'orders': renderOrders,
    'shift': renderShift,
    'sales': renderSales,
    'product-mgmt': renderProductMgmt,
    'inventory': renderInventory,
    'receiving': renderReceiving,
    'personnel-mgmt': renderPersonnelMgmt,
    'shift-schedule': renderShiftSchedule,
    'payroll': renderPayroll,
    'reconcile': renderReconciliation,
    'reports': renderReports,
    'audit': renderAudit,
    'transfers': renderTransfers,
    'users': renderUsers,
    'branches': renderBranches,
    'receipts': renderReceipts,
  };
  const pageTitles = {
    'dashboard':'Dashboard','pos':'Point of Sale','customers':'Customers','orders':'Order Management','shift':'Shift Management','sales':'Sales History',
    'product-mgmt':'Product Management','inventory':'Inventory Module','personnel-mgmt':'Personnel Management',
    'receiving':'Supplier Receiving','shift-schedule':'Shift Schedule','payroll':'Payroll','reconcile':'Cash Reconciliation','reports':'Reports',
    'audit':'Audit Log','transfers':'Branch Transfers','users':'User Management','branches':'Branch Management','receipts':'Receipts',
  };
  document.getElementById('topbar-page').textContent = pageTitles[page] || page;
  document.getElementById('topbar-sub').textContent = '';
  const fn = pages[page];
  if (typeof fn === 'function') {
    // Fallback: If dashboard, check if function is empty
    if (page === 'dashboard') {
      const fnStr = fn.toString().replace(/\s+/g, '');
      if (fnStr === 'functionrenderDashboard(){}') {
        document.getElementById('page-content').innerHTML = '<h2>Dashboard</h2><p>Welcome to the dashboard!</p>';
        return;
      }
    }
    fn();
  } else {
    // Render placeholder content for each module
    const content = document.getElementById('page-content');
    switch (page) {
      case 'dashboard':
        content.innerHTML = '<h2>Dashboard</h2><p>Welcome to the dashboard!</p>';
        break;
      case 'pos':
        content.innerHTML = '<h2>Point of Sale</h2><p>POS module goes here.</p>';
        break;
      case 'sales':
        content.innerHTML = '<h2>Sales History</h2><p>Sales history module goes here.</p>';
        break;
      case 'shift':
        content.innerHTML = '<h2>My Shift</h2><p>Shift management module goes here.</p>';
        break;
      case 'receipts':
        content.innerHTML = '<h2>Receipts</h2><p>Receipts module goes here.</p>';
        break;
      case 'reconcile':
        content.innerHTML = '<h2>Cash Reconciliation</h2><p>Reconciliation module goes here.</p>';
        break;
      case 'reports':
        content.innerHTML = '<h2>Reports</h2><p>Reports module goes here.</p>';
        break;
      case 'audit':
        content.innerHTML = '<h2>Audit Log</h2><p>Audit log module goes here.</p>';
        break;
      case 'transfers':
        content.innerHTML = '<h2>Branch Transfers</h2><p>Branch transfers module goes here.</p>';
        break;
      case 'users':
        content.innerHTML = '<h2>User Management</h2><p>User management module goes here.</p>';
        break;
      case 'branches':
        content.innerHTML = '<h2>Branch Management</h2><p>Branch management module goes here.</p>';
        break;
      default:
        content.innerHTML = '<h2>Page not found</h2>';
    }
  }
  // For async pages, SVGs are applied inside setPageHtml()
  applySvgToElement(document.getElementById('page-content'));
}

/* ══════════════════════════════════════════════════════
   OVERVIEW BRANCHES
══════════════════════════════════════════════════════ */
function renderOverviewBranches() {
  const s = getState();
  const el = document.getElementById('ov-branches-list');
  if (!el) return;
  el.innerHTML = s.branches.map((b,i) => `
    <div class="ov-branch-card">
      <div class="ov-branch-badge">Branch ${i+1}</div>
      <div class="ov-branch-name">${b.name}</div>
      <div class="ov-branch-addr">📍 ${b.address}<br>📞 ${b.contact}</div>
      <div class="ov-branch-status">${b.active ? 'Active & Operational' : 'Inactive'}</div>
    </div>
  `).join('');
}

/* ══════════════════════════════════════════════════════
   DASHBOARD
══════════════════════════════════════════════════════ */
function renderDashboard() {
  const s = getState();
  const u = s.currentUser;
  if (!u) {
    document.getElementById('page-content').innerHTML = '<div class="page-header"><h1 class="page-title">Welcome</h1><p class="page-subtitle">Please log in to view the dashboard.</p></div>';
    return;
  }
  const today = new Date().toDateString();
  const todaySales = s.sales.filter(x => !x.voided && new Date(x.createdAt).toDateString() === today);
  const todayRevenue = todaySales.reduce((a,b) => a + b.total, 0);
  const activeShifts = s.shifts.filter(x => x.status === 'open');
  const totalProducts = s.products.filter(p => p.active).length;
  const lowStockItems = s.products.flatMap(p => (p.variants || []).filter(v => v.stock <= (v.reorderLevel ?? 20)).map(v => ({ productName: p.name, variantName: v.name, stock: v.stock, reorderLevel: v.reorderLevel ?? 20 })));
  const pinnedKpis = s.dashboardPrefs?.pinnedKpis || ['revenue', 'sales', 'activeShifts', 'lowStock'];

  if (u.role === 'print') {
    document.getElementById('page-content').innerHTML = `
      <div class="page-header"><h1 class="page-title">Print Dashboard</h1><p class="page-subtitle">Access receipts and reports for printing.</p></div>
      <div class="kpi-grid" style="grid-template-columns:repeat(3,1fr)">
        <div class="kpi-card"><div class="kpi-header"><div class="kpi-label">Total Sales Today</div><div class="kpi-icon green">🧾</div></div><div class="kpi-value">${todaySales.length}</div></div>
        <div class="kpi-card"><div class="kpi-header"><div class="kpi-label">Revenue Today</div><div class="kpi-icon gold">💰</div></div><div class="kpi-value">₱${fmt(todayRevenue)}</div></div>
        <div class="kpi-card"><div class="kpi-header"><div class="kpi-label">Active Shifts</div><div class="kpi-icon maroon">⏰</div></div><div class="kpi-value">${activeShifts.length}</div></div>
      </div>
      <div class="data-card"><div class="data-card-header"><span class="data-card-title">Quick Actions</span></div><div class="data-card-body">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
          <div class="print-card" onclick="navigateTo('receipts')"><div class="print-card-icon">🧾</div><div class="print-card-info"><strong>View Receipts</strong><span>Browse and print sale receipts</span></div><div class="print-card-action"><span class="badge badge-maroon">→</span></div></div>
          <div class="print-card" onclick="navigateTo('reports')"><div class="print-card-icon">📊</div><div class="print-card-info"><strong>Print Reports</strong><span>Daily and shift reports</span></div><div class="print-card-action"><span class="badge badge-maroon">→</span></div></div>
        </div>
      </div></div>`;
    return;
  }

  if (u.role === 'staff') {
    const myShift = s.shifts.find(x => x.userId === u.id && x.status === 'open');
    const mySales = s.sales.filter(x => !x.voided && x.userId === u.id && new Date(x.createdAt).toDateString() === today);
    const myRevenue = mySales.reduce((a,b) => a + b.total, 0);
    document.getElementById('page-content').innerHTML = `
      <div class="page-header"><h1 class="page-title">Good ${getGreeting()}, ${u.name.split(' ')[0]}!</h1><p class="page-subtitle">${today}</p></div>
      ${myShift ? `<div class="alert alert-success">✅ Shift is open — Started ${fmtTime(myShift.openedAt)} · Opening Cash: ₱${fmt(myShift.openingCash)}</div>` : `<div class="alert alert-warning">⚠️ No active shift. Open a shift before using the POS. <button class="btn btn-sm btn-gold" style="margin-left:12px" onclick="navigateTo('shift')">Open Shift</button></div>`}
      <div class="kpi-grid" style="grid-template-columns:repeat(3,1fr)">
        <div class="kpi-card"><div class="kpi-header"><div class="kpi-label">My Sales Today</div><div class="kpi-icon green">🛒</div></div><div class="kpi-value">${mySales.length}</div></div>
        <div class="kpi-card"><div class="kpi-header"><div class="kpi-label">My Revenue Today</div><div class="kpi-icon gold">💰</div></div><div class="kpi-value">₱${fmt(myRevenue)}</div></div>
        <div class="kpi-card"><div class="kpi-header"><div class="kpi-label">Shift Status</div><div class="kpi-icon maroon">⏰</div></div><div class="kpi-value" style="font-size:18px">${myShift ? '🟢 Open' : '🔴 Closed'}</div></div>
      </div>`;
    return;
  }

  // Admin
  const branchRevs = s.branches.map(b => {
    const bSales = todaySales.filter(x => x.branchId === b.id);
    const bShift = activeShifts.filter(x => x.branchId === b.id);
    const bStaff = s.users.filter(x => x.branchId === b.id && x.role === 'staff');
    return { ...b, sales: bSales.length, revenue: bSales.reduce((a,c) => a+c.total, 0), shifts: bShift.length, staff: bStaff.length };
  });

  const kpiDefs = {
    revenue: `<div class="kpi-card"><div class="kpi-header"><div class="kpi-label">Total Revenue Today</div><div class="kpi-icon gold">💰</div></div><div class="kpi-value">₱${fmt(todayRevenue)}</div></div>`,
    sales: `<div class="kpi-card"><div class="kpi-header"><div class="kpi-label">Total Sales Today</div><div class="kpi-icon green">🛒</div></div><div class="kpi-value">${todaySales.length}</div></div>`,
    activeShifts: `<div class="kpi-card"><div class="kpi-header"><div class="kpi-label">Active Shifts</div><div class="kpi-icon maroon">⏰</div></div><div class="kpi-value">${activeShifts.length}</div></div>`,
    products: `<div class="kpi-card"><div class="kpi-header"><div class="kpi-label">Active Products</div><div class="kpi-icon blue">📦</div></div><div class="kpi-value">${totalProducts}</div></div>`,
    lowStock: `<div class="kpi-card"><div class="kpi-header"><div class="kpi-label">Low Stock Alerts</div><div class="kpi-icon maroon">🔴</div></div><div class="kpi-value">${lowStockItems.length}</div></div>`,
  };

  const renderedKpis = pinnedKpis.filter(key => kpiDefs[key]).map(key => kpiDefs[key]).join('');

  document.getElementById('page-content').innerHTML = `
    <div class="page-header" style="display:flex;justify-content:space-between;align-items:flex-start">
      <div><h1 class="page-title">Admin Dashboard</h1><p class="page-subtitle">Multi-branch overview — ${today}</p></div>
      <button class="btn btn-sm btn-outline" onclick="dashboardPrefsModal()">⚙️ Dashboard KPIs</button>
    </div>
    <div class="kpi-grid">
      ${renderedKpis || `${kpiDefs.revenue}${kpiDefs.sales}${kpiDefs.activeShifts}${kpiDefs.lowStock}`}
    </div>
    ${lowStockItems.length ? `<div class="alert alert-error-box">🔴 ${lowStockItems.length} variant(s) reached reorder level. <button class="btn btn-sm btn-outline" style="margin-left:10px" onclick="navigateTo('inventory')">Open Inventory</button></div>` : ''}
    <div class="branch-overview-grid">
      ${branchRevs.map((b,i) => `
        <div class="branch-ov-card b${i+1}">
          <div class="branch-ov-name">🏪 ${b.name}</div>
          <div class="branch-ov-row"><span>Revenue Today</span><strong>₱${fmt(b.revenue)}</strong></div>
          <div class="branch-ov-row"><span>Sales Today</span><strong>${b.sales} txns</strong></div>
          <div class="branch-ov-row"><span>Active Shifts</span><strong>${b.shifts}</strong></div>
          <div class="branch-ov-row"><span>Staff Count</span><strong>${b.staff}</strong></div>
        </div>
      `).join('')}
    </div>
    <div class="data-card">
      <div class="data-card-header"><span class="data-card-title">Restock Recommendations (Daily)</span><button class="btn btn-sm btn-outline" onclick="navigateTo('receiving')">Log Receiving →</button></div>
      <div class="data-card-body no-pad">
        <table class="data-table">
          <thead><tr><th>Item</th><th>Current Stock</th><th>Reorder Level</th><th>Recommended Qty</th></tr></thead>
          <tbody>
            ${lowStockItems.length ? lowStockItems.slice(0, 12).map(item => `<tr><td>${item.productName} (${item.variantName})</td><td style="font-weight:700;color:var(--danger)">${item.stock}</td><td>${item.reorderLevel}</td><td>${Math.max(0, item.reorderLevel * 2 - item.stock)}</td></tr>`).join('') : '<tr><td colspan="4" style="text-align:center;padding:20px;color:var(--ink-60)">No restock recommendations today.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
    <div class="data-card">
      <div class="data-card-header"><span class="data-card-title">Recent Sales — All Branches</span><button class="btn btn-sm btn-outline" onclick="navigateTo('reports')">View Reports →</button></div>
      <div class="data-card-body no-pad">
        <table class="data-table">
          <thead><tr><th>Receipt #</th><th>Branch</th><th>Staff</th><th>Items</th><th>Total</th><th>Payment</th><th>Time</th><th>Status</th></tr></thead>
          <tbody>${renderSalesRows(todaySales, s)}</tbody>
        </table>
      </div>
    </div>`;
}

function renderSalesRows(sales, s) {
  if (!sales.length) return `<tr><td colspan="8" style="text-align:center;padding:28px;color:var(--ink-60)">No sales recorded yet.</td></tr>`;
  return [...sales].reverse().slice(0,15).map(sale => {
    const branch = s.branches.find(b => b.id === sale.branchId);
    const staff = s.users.find(u => u.id === sale.userId);
    const payLabel = sale.payments.map(p => `${p.method === 'cash' ? '💵' : '📱'} ₱${fmt(p.amount)}`).join(' + ');
    return `<tr>
      <td class="td-mono">${sale.id.slice(-6).toUpperCase()}</td>
      <td>${branch?.name || '-'}</td>
      <td>${staff?.name || '-'}</td>
      <td>${sale.items.length}</td>
      <td class="td-mono" style="font-weight:700;color:var(--maroon)">₱${fmt(sale.total)}</td>
      <td style="font-size:12px">${payLabel}</td>
      <td class="td-mono">${fmtTime(sale.createdAt)}</td>
      <td>${sale.voided ? '<span class="badge badge-danger">Voided</span>' : '<span class="badge badge-success">Complete</span>'}</td>
    </tr>`;
  }).join('');
}

/* ══════════════════════════════════════════════════════
   POS
══════════════════════════════════════════════════════ */
function renderPOS() {
  const s = getState();
  const u = s.currentUser;
  const myShift = u.role !== 'admin' ? s.shifts.find(x => x.userId === u.id && x.status === 'open') : true;
  if (u.role === 'staff' && !myShift) {
    document.getElementById('page-content').innerHTML = `
      <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:400px;gap:16px">
        <div style="font-size:48px">🔒</div>
        <h2 style="font-family:var(--font-head);font-size:22px;color:var(--ink)">Shift Required</h2>
        <p style="color:var(--ink-60);font-size:14px">You must open a shift before accessing the POS.</p>
        <button class="btn btn-maroon" onclick="navigateTo('shift')">Open Shift</button>
      </div>`;
    return;
  }
  const products = s.products.filter(p => p.active);
  const cart = s.cart || [];
  const draft = s.posDraft || {};
  const branchId = getActiveBranchId(s, u);
  const subtotal = cartSubtotal(cart);
  const discountInfo = computeDiscount(subtotal, cart, draft, s, branchId);
  const payable = Math.max(0, subtotal - discountInfo.amount);

  document.getElementById('page-content').innerHTML = `
    <div class="pos-layout">
      <div class="pos-products-panel">
        <div class="pos-products-header">
          <div class="pos-search">🔍 <input id="pos-search-input" placeholder="Search category or variant..." oninput="filterPosProducts(this.value)"></div>
          <span class="badge badge-neutral">${products.length} products</span>
        </div>
        <div class="pos-products-grid" id="pos-grid">${renderPosGrid(products, '')}</div>
      </div>
      <div class="pos-cart-panel">
        <div class="pos-cart-header">
          <span class="pos-cart-title">Cart</span>
          <span class="cart-count" id="cart-badge">${cart.length}</span>
          <button class="btn-cart-customer" title="Add Customer" onclick="showCustomerModal()" style="margin-left:8px;font-size:18px;background:none;border:none;cursor:pointer;outline:none;display:flex;align-items:center;justify-content:center;">
            <span style="font-size:20px;line-height:1;">+</span>
            <span style="margin-left:2px;font-size:18px;">👤</span>
          </button>
          ${cart.length ? `<button class="btn btn-sm btn-outline" style="margin-left:8px" onclick="clearCart()">Clear</button>` : ''}
        </div>

        <div class="pos-cart-controls">
          <div class="form-group" style="margin:0">
            <label>Customer Account (Optional)</label>
            <div class="form-select-wrap">
              <select class="form-control" onchange="setPosDraftField('customerId', this.value)">
                <option value="">Walk-in Customer</option>
                ${s.customers.map(c => `<option value="${c.id}" ${draft.customerId === c.id ? 'selected' : ''}>${c.companyName} (${c.contactPerson})</option>`).join('')}
              </select>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 100px;gap:8px">
            <div class="form-select-wrap">
              <select class="form-control" onchange="setPosDraftField('discountType', this.value)">
                <option value="none" ${draft.discountType === 'none' ? 'selected' : ''}>No Discount</option>
                <option value="percent" ${draft.discountType === 'percent' ? 'selected' : ''}>% Discount</option>
                <option value="fixed" ${draft.discountType === 'fixed' ? 'selected' : ''}>Fixed Discount</option>
              </select>
            </div>
            <input class="form-control" type="number" min="0" placeholder="0" value="${draft.discountValue || 0}" onchange="setPosDraftField('discountValue', this.value)">
          </div>
          <input class="form-control" placeholder="Discount reason (required if discount > 0)" value="${draft.discountReason || ''}" onchange="setPosDraftField('discountReason', this.value)">
          <div class="form-select-wrap">
            <select class="form-control" onchange="setPosDraftField('payMode', this.value)">
              <option value="regular" ${draft.payMode !== 'credit' ? 'selected' : ''}>Regular Payment</option>
              <option value="credit" ${draft.payMode === 'credit' ? 'selected' : ''}>Charge to Account (Credit Sale)</option>
            </select>
          </div>
        </div>
        <div class="pos-cart-items" id="cart-items-list">${renderCartItems(cart)}</div>
        <div class="pos-cart-footer">
          <div class="cart-subtotal"><span>Subtotal</span><span class="amount" id="cart-subtotal">₱${fmt(subtotal)}</span></div>
          <div class="cart-subtotal"><span>Discount</span><span class="amount" id="cart-discount">- ₱${fmt(discountInfo.amount)}</span></div>
          <div class="cart-subtotal"><span>Total</span><span class="amount" id="cart-total">₱${fmt(payable)}</span></div>
          ${discountInfo.note ? `<div class="text-xs text-muted" id="cart-discount-note">${discountInfo.note}</div>` : `<div class="text-xs text-muted" id="cart-discount-note"></div>`}
          <div class="payment-row"><span class="payment-label">💵 Cash</span><input type="number" id="pay-cash" class="payment-input" placeholder="0.00" min="0" oninput="updateChange()"></div>
          <div class="payment-row"><span class="payment-label">📱 GCash</span><input type="number" id="pay-gcash" class="payment-input" placeholder="0.00" min="0" oninput="updateChange()"></div>
          <div id="change-row" style="display:none;background:var(--success-l);border-radius:var(--radius-sm);padding:10px 12px;font-size:13.5px;font-weight:600;color:var(--success);margin-top:8px">
            💵 Change: <span id="change-amount">₱0.00</span>
          </div>
          <button class="btn-checkout" onclick="doCheckout()" id="checkout-btn" ${cart.length === 0 ? 'disabled' : ''}>
            Checkout — ₱${fmt(payable)}
          </button>
        </div>
      </div>
    </div>`;
}

function renderPosGrid(products, search) {
  const items = [];
  const query = (search || '').trim();
  products.forEach(p => {
    const productMatches = matchesSearchQuery(query, p.name, p.desc);
    p.variants.filter(v => {
      const available = v.stock - (v.reserved || 0);
      if (available <= 0) return false;
      if (!query) return true;
      return productMatches || matchesSearchQuery(query, v.name, v.sku);
    }).forEach(v => {
      const available = v.stock - (v.reserved || 0);
      items.push(`
        <div class="product-card" onclick="addToCart('${p.id}','${v.id}')">
          <div class="product-card-name">${p.name}</div>
          <div class="product-card-variant">${v.name} · SKU: ${v.sku}</div>
          <div class="product-card-price">₱${fmt(v.price)}</div>
          <div style="font-size:11px;color:var(--ink-60);margin-top:2px">Available: ${available} ${v.reserved ? `(Reserved: ${v.reserved})` : ''}</div>
        </div>`);
    });
  });
  return items.length ? items.join('') : '<div style="grid-column:1/-1;text-align:center;padding:40px;color:var(--ink-60)">No products found.</div>';
}

function filterPosProducts(v) {
  const s = getState();
  document.getElementById('pos-grid').innerHTML = renderPosGrid(s.products.filter(p => p.active), v);
}

function cartSubtotal(cart) { return cart.reduce((a,b) => a + b.price * b.qty, 0); }

function setPosDraftField(field, value) {
  const s = getState();
  s.posDraft = s.posDraft || {};
  if (field === 'discountValue') s.posDraft[field] = parseFloat(value) || 0;
  else s.posDraft[field] = value;
  saveState(s);
  refreshCart();
}

function computeDiscount(subtotal, cart, draft, state, branchId) {
  let amount = 0;
  let note = '';
  const type = draft.discountType || 'none';
  const val = parseFloat(draft.discountValue) || 0;

  if (type === 'percent' && val > 0) {
    amount += subtotal * (Math.min(val, 100) / 100);
    note = `Manual discount: ${Math.min(val, 100)}%`;
  } else if (type === 'fixed' && val > 0) {
    amount += Math.min(val, subtotal);
    note = `Manual discount: ₱${fmt(Math.min(val, subtotal))}`;
  }

  const promo = (state.promos || []).find(p => p.enabled && (!p.branchId || p.branchId === branchId) && p.type === 'bulk_item');
  const bulkSource = promo ? { minQty: promo.minQty || 10, percent: promo.percent || 10 } : { minQty: 10, percent: 10 };
  let bulkDiscount = 0;
  cart.forEach(item => {
    if (item.qty >= bulkSource.minQty) bulkDiscount += (item.price * item.qty) * (bulkSource.percent / 100);
  });
  if (bulkDiscount > 0) {
    amount += bulkDiscount;
    note = note ? `${note} + Bulk promo` : `Bulk promo applied (${bulkSource.percent}% for qty ≥ ${bulkSource.minQty})`;
  }

  amount = Math.min(amount, subtotal);
  return { amount, note };
}

function renderCartItems(cart) {
  if (!cart.length) return `<div class="cart-empty"><div class="cart-empty-icon">🛒</div><span>Cart is empty</span></div>`;
  return cart.map((item, idx) => `
    <div class="cart-item">
      <div class="cart-item-info">
        <div class="cart-item-name">${item.productName}</div>
        <div class="cart-item-variant">${item.variantName}</div>
      </div>
      <div class="cart-qty-controls">
        <div class="qty-btn" onclick="changeQty(${idx}, -1)">−</div>
        <div class="qty-val">${item.qty}</div>
        <div class="qty-btn" onclick="changeQty(${idx}, 1)">+</div>
      </div>
      <div class="cart-item-price">₱${fmt(item.price * item.qty)}</div>
    </div>`).join('');
}

function addToCart(pid, vid) {
  const s = getState();
  const p = s.products.find(x => x.id === pid);
  const v = p?.variants.find(x => x.id === vid);
  if (!p || !v) return;
  const available = v.stock - (v.reserved || 0);
  if (available <= 0) { showToast('No available stock for this variant.', 'error'); return; }
  const cart = s.cart || [];
  const existing = cart.find(x => x.variantId === vid);
  if (existing) {
    if (existing.qty + 1 > available) { showToast('Insufficient available stock.', 'error'); return; }
    existing.qty++;
  }
  else cart.push({ productId: pid, variantId: vid, productName: p.name, variantName: v.name, price: v.price, qty: 1 });
  s.cart = cart;
  saveState(s);
  refreshCart();
  showToast(`${p.name} (${v.name}) added to cart`, 'success');
}

function changeQty(idx, delta) {
  const s = getState();
  const cart = s.cart || [];
  if (!cart[idx]) return;
  cart[idx].qty += delta;
  if (cart[idx].qty <= 0) cart.splice(idx, 1);
  s.cart = cart;
  saveState(s);
  refreshCart();
}

function clearCart() {
  const s = getState();
  s.cart = [];
  saveState(s);
  refreshCart();
}

function refreshCart() {
  const s = getState();
  const cart = s.cart || [];
  const draft = s.posDraft || {};
  const subtotal = cartSubtotal(cart);
  const discountInfo = computeDiscount(subtotal, cart, draft, s, getActiveBranchId(s, s.currentUser));
  const total = Math.max(0, subtotal - discountInfo.amount);
  const listEl = document.getElementById('cart-items-list');
  const badgeEl = document.getElementById('cart-badge');
  const totalEl = document.getElementById('cart-total');
  const subtotalEl = document.getElementById('cart-subtotal');
  const discountEl = document.getElementById('cart-discount');
  const discountNoteEl = document.getElementById('cart-discount-note');
  const checkoutBtn = document.getElementById('checkout-btn');
  if (listEl) listEl.innerHTML = renderCartItems(cart);
  if (badgeEl) badgeEl.textContent = cart.reduce((a,b) => a+b.qty, 0);
  if (subtotalEl) subtotalEl.textContent = '₱' + fmt(subtotal);
  if (discountEl) discountEl.textContent = '- ₱' + fmt(discountInfo.amount);
  if (totalEl) totalEl.textContent = '₱' + fmt(total);
  if (discountNoteEl) discountNoteEl.textContent = discountInfo.note || '';
  if (checkoutBtn) { checkoutBtn.disabled = cart.length === 0; checkoutBtn.textContent = `Checkout — ₱${fmt(total)}`; }
  updateChange();
}

function updateChange() {
  const s = getState();
  const cart = s.cart || [];
  const subtotal = cartSubtotal(cart);
  const discountInfo = computeDiscount(subtotal, cart, s.posDraft || {}, s, getActiveBranchId(s, s.currentUser));
  const total = Math.max(0, subtotal - discountInfo.amount);
  const cash = parseFloat(document.getElementById('pay-cash')?.value) || 0;
  const gcash = parseFloat(document.getElementById('pay-gcash')?.value) || 0;
  const paid = cash + gcash;
  const changeEl = document.getElementById('change-row');
  const changeAmt = document.getElementById('change-amount');
  if (cash > 0 && paid >= total) {
    const change = cash - Math.max(0, total - gcash);
    if (changeEl) changeEl.style.display = 'block';
    if (changeAmt) changeAmt.textContent = '₱' + fmt(Math.max(0, change));
  } else {
    if (changeEl) changeEl.style.display = 'none';
  }
}

function doCheckout() {
  const s = getState();
  const u = s.currentUser;
  const cart = s.cart || [];
  if (!cart.length) return;
  const draft = s.posDraft || {};
  const branchId = getActiveBranchId(s, u);
  const subtotal = cartSubtotal(cart);
  const discountInfo = computeDiscount(subtotal, cart, draft, s, branchId);
  const total = Math.max(0, subtotal - discountInfo.amount);
  const cash = parseFloat(document.getElementById('pay-cash')?.value) || 0;
  const gcash = parseFloat(document.getElementById('pay-gcash')?.value) || 0;
  const isCredit = draft.payMode === 'credit';
  if (!isCredit && cash + gcash < total) { showToast('Insufficient payment amount!', 'error'); return; }
  if (isCredit && !draft.customerId) { showToast('Select a customer for credit sale.', 'error'); return; }
  if (discountInfo.amount > 0 && !(draft.discountReason || '').trim()) { showToast('Discount reason is required.', 'error'); return; }

  for (const item of cart) {
    const variant = findVariantById(s, item.variantId);
    if (!variant) { showToast('Some cart items are invalid.', 'error'); return; }
    const available = variant.stock - (variant.reserved || 0);
    if (item.qty > available) { showToast(`Insufficient stock: ${item.productName} (${item.variantName})`, 'error'); return; }
  }

  const myShift = s.shifts.find(x => x.userId === u.id && x.status === 'open');
  const sale = {
    id: 'sale_' + Date.now(),
    branchId,
    userId: u.id,
    shiftId: myShift?.id || null,
    customerId: draft.customerId || null,
    items: cart.map(c => ({ ...c })),
    payments: [],
    subtotal,
    discountAmount: discountInfo.amount,
    discountReason: (draft.discountReason || '').trim() || null,
    discountType: draft.discountType || 'none',
    discountValue: parseFloat(draft.discountValue) || 0,
    paymentMode: isCredit ? 'credit' : 'regular',
    total,
    voided: false,
    voidReason: null,
    createdAt: new Date().toISOString(),
  };
  if (!isCredit) {
    if (cash > 0) sale.payments.push({ method: 'cash', amount: cash });
    if (gcash > 0) sale.payments.push({ method: 'gcash', amount: gcash });
  } else {
    sale.payments.push({ method: 'credit', amount: total });
    const customer = s.customers.find(c => c.id === draft.customerId);
    if (customer) customer.outstandingBalance = (customer.outstandingBalance || 0) + total;
  }

  sale.items.forEach(item => {
    const variant = findVariantById(s, item.variantId);
    if (variant) adjustVariantBranchStock(variant, branchId, -item.qty);
  });

  fetch(`${API_BASE_URL}/sales`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      customer_id: sale.customerId,
      total: sale.total,
      paid: sale.payments.reduce((sum, p) => sum + (p.amount || 0), 0),
      status: sale.paymentMode === 'credit' ? 'credit' : 'paid',
      notes: sale.discountReason || '',
      items: sale.items.map(i => ({
        product_id: i.productId || i.product_id,
        variant_id: i.variantId || i.variant_id,
        quantity: i.qty,
        price: i.price,
        subtotal: i.price * i.qty
      }))
    }),
  })
    .then(res => {
      if (!res.ok) throw new Error('Failed to save sale');
      return res.json();
    })
    .then(apiSale => {
      s.cart = [];
      s.posDraft = { ...s.posDraft, discountReason: '', discountValue: 0, discountType: 'none', payMode: 'regular' };
      showReceiptModal(apiSale, s);
    })
    .catch(() => {
      showToast('Failed to save sale.', 'error');
    });
}

function showReceiptModal(sale, s) {
  const branch = s.branches.find(b => b.id === sale.branchId);
  const cashPaid = sale.payments.find(p => p.method === 'cash')?.amount || 0;
  const gcashPaid = sale.payments.find(p => p.method === 'gcash')?.amount || 0;
  const change = cashPaid - Math.max(0, sale.total - gcashPaid);
  const html = `
    <div class="modal-overlay" onclick="if(event.target===this){closeModal();renderPOS();}">
      <div class="modal">
        <div class="modal-header"><h2>🧾 Sale Complete</h2><button class="btn-close-modal" onclick="closeModal();renderPOS()">✕</button></div>
        <div class="modal-body">
          <div class="receipt">
            <div class="receipt-header"><strong>South Pafps Packaging Supplies</strong><span>${branch?.name || ''}</span><br><span>${new Date(sale.createdAt).toLocaleString()}</span></div>
            ${sale.items.map(i => `<div class="receipt-row"><span>${i.productName} (${i.variantName}) x${i.qty}</span><span>₱${fmt(i.price * i.qty)}</span></div>`).join('')}
            <div class="receipt-row total"><span>TOTAL</span><span>₱${fmt(sale.total)}</span></div>
            ${cashPaid > 0 ? `<div class="receipt-row"><span>Cash</span><span>₱${fmt(cashPaid)}</span></div>` : ''}
            ${gcashPaid > 0 ? `<div class="receipt-row"><span>GCash</span><span>₱${fmt(gcashPaid)}</span></div>` : ''}
            ${change > 0 ? `<div class="receipt-row bold"><span>Change</span><span>₱${fmt(change)}</span></div>` : ''}
            <div class="receipt-footer">Receipt # ${sale.id.slice(-6).toUpperCase()}<br>Thank you for your purchase!</div>
          </div>
        </div>
        <div class="modal-footer"><button class="btn btn-outline" onclick="window.print()">🖨️ Print</button><button class="btn btn-maroon" onclick="closeModal();renderPOS()">New Sale</button></div>
      </div>
    </div>`;
  document.getElementById('modal-container').innerHTML = html;
}

/* ══════════════════════════════════════════════════════
   SHIFT MANAGEMENT
══════════════════════════════════════════════════════ */
function renderShift() {
  const s = getState();
  const u = s.currentUser;
  const isAdmin = u.role === 'admin';
  const myShift = isAdmin ? null : s.shifts.find(x => x.userId === u.id && x.status === 'open');
  const allShifts = isAdmin ? s.shifts : s.shifts.filter(x => x.userId === u.id);
  const activeShifts = s.shifts.filter(x => x.status === 'open');
  const latestHandover = !isAdmin ? [...s.handoverNotes].reverse().find(n => n.branchId === (u.branchId || 'b1')) : null;

  let html = `<div class="page-header"><h1 class="page-title">${isAdmin ? 'Shift Management' : 'My Shift'}</h1><p class="page-subtitle">${isAdmin ? 'View and manage all branch shifts' : 'Manage your shift and cash drawer'}</p></div>`;

  if (isAdmin) {
    html += `<div class="kpi-grid" style="grid-template-columns:repeat(3,1fr)">
      <div class="kpi-card"><div class="kpi-header"><div class="kpi-label">Active Shifts</div><div class="kpi-icon green">🟢</div></div><div class="kpi-value">${activeShifts.length}</div></div>
      <div class="kpi-card"><div class="kpi-header"><div class="kpi-label">Total Shifts Today</div><div class="kpi-icon gold">📋</div></div><div class="kpi-value">${allShifts.filter(x => new Date(x.openedAt).toDateString() === new Date().toDateString()).length}</div></div>
      <div class="kpi-card"><div class="kpi-header"><div class="kpi-label">Force Closed</div><div class="kpi-icon maroon">⚠️</div></div><div class="kpi-value">${allShifts.filter(x => x.status === 'force_closed').length}</div></div>
    </div>`;
  } else {
    html += `<div class="shift-status-card">
      <div class="shift-status-icon ${myShift ? 'open' : 'closed'}">${myShift ? '🟢' : '⚪'}</div>
      <div class="shift-status-info">
        <h3>${myShift ? 'Shift Open' : 'No Active Shift'}</h3>
        <p>${myShift ? `Opened at ${fmtTime(myShift.openedAt)} · Opening Cash: ₱${fmt(myShift.openingCash)}` : 'Open a shift to start processing sales.'}</p>
      </div>
      <div class="shift-status-actions">
        ${!myShift ? `<button class="btn btn-maroon" onclick="openShiftModal()">Open Shift</button>` : `<button class="btn btn-outline" onclick="cashMoveModal()">Cash Movement</button><button class="btn btn-danger" onclick="closeShiftModal()">Close Shift</button>`}
      </div>
    </div>`;
    if (latestHandover) {
      html += `<div class="alert alert-info">📝 Latest handover note (${fmtTime(latestHandover.createdAt)}): ${latestHandover.note}</div>`;
    }
    if (myShift) {
      const shiftSales = s.sales.filter(x => !x.voided && x.shiftId === myShift.id);
      const cashSales = shiftSales.reduce((a,b) => a + (b.payments.find(p => p.method==='cash')?.amount || 0), 0);
      const gcashSales = shiftSales.reduce((a,b) => a + (b.payments.find(p => p.method==='gcash')?.amount || 0), 0);
      const payin = s.cashMovements.filter(c => c.shiftId === myShift.id && c.type === 'payin').reduce((a,b) => a+b.amount, 0);
      const payout = s.cashMovements.filter(c => c.shiftId === myShift.id && c.type === 'payout').reduce((a,b) => a+b.amount, 0);
      const expected = myShift.openingCash + cashSales + payin - payout;
      html += `<div class="shift-summary-grid">
        <div class="shift-summary-item"><div class="shift-summary-label">Cash Sales</div><div class="shift-summary-value positive">₱${fmt(cashSales)}</div></div>
        <div class="shift-summary-item"><div class="shift-summary-label">GCash Sales</div><div class="shift-summary-value">₱${fmt(gcashSales)}</div></div>
        <div class="shift-summary-item"><div class="shift-summary-label">Pay-Ins</div><div class="shift-summary-value positive">₱${fmt(payin)}</div></div>
        <div class="shift-summary-item"><div class="shift-summary-label">Expected Cash</div><div class="shift-summary-value">₱${fmt(expected)}</div></div>
      </div>`;
    }
  }

  html += `<div class="data-card"><div class="data-card-header"><span class="data-card-title">${isAdmin ? 'All Shifts' : 'My Shift History'}</span></div><div class="data-card-body no-pad">
    <table class="data-table"><thead><tr><th>Staff</th><th>Branch</th><th>Opened At</th><th>Closed At</th><th>Opening Cash</th><th>Status</th>${isAdmin ? '<th>Actions</th>' : ''}</tr></thead>
    <tbody>${[...allShifts].reverse().slice(0,20).map(sh => {
      const staff = s.users.find(u => u.id === sh.userId);
      const branch = s.branches.find(b => b.id === sh.branchId);
      return `<tr>
        <td>${staff?.name || '–'}</td>
        <td>${branch?.name || '–'}</td>
        <td class="td-mono">${fmtTime(sh.openedAt)}</td>
        <td class="td-mono">${sh.closedAt ? fmtTime(sh.closedAt) : '—'}</td>
        <td class="td-mono">₱${fmt(sh.openingCash)}</td>
        <td>${sh.status === 'open' ? '<span class="badge badge-success">Open</span>' : sh.status === 'force_closed' ? '<span class="badge badge-danger">Force Closed</span>' : '<span class="badge badge-neutral">Closed</span>'}</td>
        ${isAdmin ? `<td>${sh.status === 'open' ? `<button class="btn btn-sm btn-danger" onclick="forceCloseShift('${sh.id}')">Force Close</button>` : '—'}</td>` : ''}
      </tr>`;
    }).join('') || `<tr><td colspan="${isAdmin ? 7 : 6}" style="text-align:center;padding:28px;color:var(--ink-60)">No shifts recorded.</td></tr>`}</tbody>
    </table>
  </div></div>`;
  document.getElementById('page-content').innerHTML = html;
}

function openShiftModal() {
  showModal(`<div class="modal-header"><h2>Open Shift</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="form-group"><label>Opening Cash (₱)</label><input type="number" id="opening-cash" class="form-control" placeholder="e.g. 5000.00" min="0" step="0.01"></div>
      <p class="text-sm text-muted">Enter the amount of cash in the drawer at the start of this shift.</p>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="confirmOpenShift()">Open Shift</button></div>`);
}

function confirmOpenShift() {
  const s = getState();
  const u = s.currentUser;
  const cash = parseFloat(document.getElementById('opening-cash').value) || 0;
  if (cash < 0) { showToast('Invalid cash amount', 'error'); return; }
  const shift = { id: 'shift_' + Date.now(), userId: u.id, branchId: u.branchId || 'b1', openingCash: cash, closingCash: null, status: 'open', openedAt: new Date().toISOString(), closedAt: null };
  s.shifts.push(shift);
  recordAudit(s, { action: 'shift_opened', message: `Shift opened by ${u.name}`, referenceId: shift.id, branchId: shift.branchId, meta: { openingCash: cash } });
  saveState(s);
  closeModal();
  showToast('Shift opened successfully!', 'success');
  renderShift();
}

function closeShiftModal() {
  showModal(`<div class="modal-header"><h2>Close Shift</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="form-group"><label>Closing Cash (₱)</label><input type="number" id="closing-cash" class="form-control" placeholder="Physical cash in drawer" min="0" step="0.01"></div>
      <div class="form-group"><label>Shift Handover Note</label><textarea id="handover-note" class="form-control" rows="3" placeholder="Pending orders, low-stock observations, customer concerns, equipment issues..."></textarea></div>
      <div class="alert alert-warning">⚠️ Count all physical cash in the drawer and enter the total below.</div>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-danger" onclick="confirmCloseShift()">Close Shift</button></div>`);
}

function confirmCloseShift() {
  const s = getState();
  const u = s.currentUser;
  const myShift = s.shifts.find(x => x.userId === u.id && x.status === 'open');
  if (!myShift) return;
  const cash = parseFloat(document.getElementById('closing-cash').value) || 0;
  const handoverNote = document.getElementById('handover-note').value.trim();
  myShift.closingCash = cash;
  myShift.status = 'closed';
  myShift.closedAt = new Date().toISOString();
  if (handoverNote) {
    s.handoverNotes.push({ id: 'hn_' + Date.now(), branchId: myShift.branchId, shiftId: myShift.id, userId: u.id, note: handoverNote, createdAt: new Date().toISOString() });
  }
  recordAudit(s, { action: 'shift_closed', message: `Shift closed by ${u.name}`, referenceId: myShift.id, branchId: myShift.branchId, meta: { closingCash: cash, handoverNote: handoverNote || null } });
  saveState(s);
  closeModal();
  showToast('Shift closed. Thank you!', 'success');
  renderShift();
}

function forceCloseShift(shiftId) {
  const s = getState();
  const shift = s.shifts.find(x => x.id === shiftId);
  if (!shift) return;
  shift.status = 'force_closed';
  shift.closedAt = new Date().toISOString();
  recordAudit(s, { action: 'shift_force_closed', message: `Shift force-closed (${shift.id.slice(-6).toUpperCase()})`, referenceId: shift.id, branchId: shift.branchId });
  saveState(s);
  showToast('Shift force-closed by admin.', 'warning');
  renderShift();
}

function cashMoveModal() {
  showModal(`<div class="modal-header"><h2>Cash Movement</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="form-group"><label>Type</label><div class="form-select-wrap"><select id="cm-type" class="form-control"><option value="payin">Pay-In (add cash)</option><option value="payout">Pay-Out (remove cash)</option></select></div></div>
      <div class="form-group"><label>Amount (₱)</label><input type="number" id="cm-amount" class="form-control" placeholder="0.00" min="0" step="0.01"></div>
      <div class="form-group"><label>Reason</label><input type="text" id="cm-reason" class="form-control" placeholder="Describe the reason..."></div>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="confirmCashMove()">Confirm</button></div>`);
}

function confirmCashMove() {
  const s = getState();
  const u = s.currentUser;
  const myShift = s.shifts.find(x => x.userId === u.id && x.status === 'open');
  if (!myShift) return;
  const type = document.getElementById('cm-type').value;
  const amount = parseFloat(document.getElementById('cm-amount').value) || 0;
  const reason = document.getElementById('cm-reason').value;
  if (!amount || !reason) { showToast('Fill in all fields', 'error'); return; }
  s.cashMovements.push({ id: 'cm_' + Date.now(), shiftId: myShift.id, type, amount, reason, createdAt: new Date().toISOString() });
  recordAudit(s, { action: 'cash_movement', message: `Cash ${type} posted`, referenceId: myShift.id, branchId: myShift.branchId, meta: { amount, reason } });
  saveState(s);
  closeModal();
  showToast(`Cash ${type === 'payin' ? 'Pay-In' : 'Pay-Out'} of ₱${fmt(amount)} recorded.`, 'success');
  renderShift();
}

/* ══════════════════════════════════════════════════════
   SALES HISTORY
══════════════════════════════════════════════════════ */
function voidSaleModal(saleId) {
  showModal(`<div class="modal-header"><h2>Void Sale</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="alert alert-error-box">⚠️ This action cannot be undone. The sale will be marked as voided.</div>
      <div class="form-group"><label>Void Reason (Required)</label><input type="text" id="void-reason" class="form-control" placeholder="Enter reason for voiding..."></div>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-danger" onclick="confirmVoid('${saleId}')">Void Sale</button></div>`);
}

function confirmVoid(saleId) {
  const reason = document.getElementById('void-reason').value.trim();
  if (!reason) { showToast('Void reason is required!', 'error'); return; }
  fetch(`${API_BASE_URL}/sales/${saleId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'voided', notes: reason }),
  })
    .then(res => {
      if (!res.ok) throw new Error('Failed to void sale');
      return res.json();
    })
    .then(() => {
      closeModal();
      showToast('Sale voided.', 'warning');
      renderSales();
    })
    .catch(() => {
      showToast('Failed to void sale.', 'error');
    });
}

/* ══════════════════════════════════════════════════════
   PRODUCT MANAGEMENT
══════════════════════════════════════════════════════ */
function deleteProduct(pid) {
  if (!confirm('Delete this product? This cannot be undone.')) return;
  fetch(`${API_BASE_URL}/products/${pid}`, {
    method: 'DELETE',
  })
    .then(res => {
      if (!res.ok) throw new Error('Failed to delete product');
      showToast('Product deleted!', 'success');
      renderProductMgmt();
    })
    .catch(() => {
      showToast('Failed to delete product.', 'error');
    });
}

function renderProductMgmt() {
  const page = 'product-mgmt';
  const navId = getNavRenderId();
  fetchJson(`${API_BASE_URL}/products`)
    .then(data => {
      const products = Array.isArray(data) ? data : (data.data || []);
      setPageHtml(page, navId, `
        <div class="page-header" style="display:flex;justify-content:space-between;align-items:flex-start">
          <div><h1 class="page-title">Product Management</h1><p class="page-subtitle">${products.length} products · ${products.reduce((a,p) => a+(p.variants?p.variants.length:0),0)} variants</p></div>
          <button class="btn btn-maroon" onclick="addProductModal()">+ Add Product</button>
        </div>
        <div class="data-card"><div class="data-card-body no-pad">
          <table class="data-table"><thead><tr><th>Product</th><th>Variants</th><th>Price Range</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>${products.map(p => {
            const prices = (p.variants||[]).map(v => v.price);
            const min = prices.length ? Math.min(...prices) : 0, max = prices.length ? Math.max(...prices) : 0;
            return `<tr>
              <td><strong>${p.name}</strong><div style="font-size:12px;color:var(--ink-60)">${p.desc||''}</div></td>
              <td>${p.variants ? p.variants.length : 0} variant${p.variants && p.variants.length !== 1 ? 's' : ''}</td>
              <td class="td-mono">₱${fmt(min)}${min !== max ? ' – ₱'+fmt(max) : ''}</td>
              <td>${p.active ? '<span class="badge badge-success">Active</span>' : '<span class="badge badge-neutral">Inactive</span>'}</td>
              <td><button class="btn btn-sm btn-outline" onclick="editProductModal('${p.id}')">Edit</button>
              <button class="btn btn-sm btn-icon" onclick="toggleProduct('${p.id}')">${p.active ? '🔒' : '🔓'}</button>
              <button class="btn btn-sm btn-icon" onclick="deleteProduct('${p.id}')" title="Delete Product">🗑️</button></td>
            </tr>`;
          }).join('') || '<tr><td colspan="5" style="text-align:center;padding:28px;color:var(--ink-60)">No products found.</td></tr>'}
          </tbody>
          </table>
        </div></div>`);
    })
    .catch(() => {
      setPageError(page, navId, '<div class="alert alert-error">Failed to load products from server.</div>');
    });
}

function addProductModal() {
  showModal(`<div class="modal-header"><h2>Add Product</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="form-group"><label>Product Name</label><input id="np-name" class="form-control" placeholder="e.g. Packaging Tape"></div>
      <div class="form-group"><label>Description</label><input id="np-desc" class="form-control" placeholder="Short description..."></div>
      <hr class="divider">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><strong style="font-size:14px">Variants</strong><button class="btn btn-sm btn-outline" onclick="addVariantRow()">+ Add Variant</button></div>
      <div id="variant-rows"><div class="product-form-variant-row"><input class="form-control vn-name" placeholder="Variant name (e.g. Small)"><input class="form-control vn-sku" placeholder="SKU"><input class="form-control vn-price" type="number" placeholder="Price"><button class="btn-icon" onclick="this.closest('.product-form-variant-row').remove()">🗑️</button></div></div>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="confirmAddProduct()">Add Product</button></div>`, 'modal-lg');
}

function addVariantRow() {
  const html = `<div class="product-form-variant-row"><input class="form-control vn-name" placeholder="Variant name"><input class="form-control vn-sku" placeholder="SKU"><input class="form-control vn-price" type="number" placeholder="Price"><button class="btn-icon" onclick="this.closest('.product-form-variant-row').remove()">🗑️</button></div>`;
  document.getElementById('variant-rows').insertAdjacentHTML('beforeend', html);
}

function confirmAddProduct() {
  const name = document.getElementById('np-name').value.trim();
  const desc = document.getElementById('np-desc').value.trim();
  if (!name) { showToast('Product name required', 'error'); return; }
  const variants = [];
  document.querySelectorAll('.product-form-variant-row').forEach(row => {
    const vname = row.querySelector('.vn-name').value.trim();
    const sku = row.querySelector('.vn-sku').value.trim();
    const price = parseFloat(row.querySelector('.vn-price').value) || 0;
    if (vname) variants.push({ name: vname, sku, price, stock: 100 });
  });
  if (!variants.length) { showToast('At least one variant required', 'error'); return; }
  fetch(`${API_BASE_URL}/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, desc, active: true, variants }),
  })
    .then(res => {
      if (!res.ok) throw new Error('Failed to add product');
      return res.json();
    })
    .then(() => {
      closeModal();
      showToast('Product added!', 'success');
      renderProductMgmt();
    })
    .catch(() => {
      showToast('Failed to add product.', 'error');
    });
}

function toggleProduct(pid) {
  const s = getState();
  const p = s.products.find(x => x.id === pid);
  if (p) { p.active = !p.active; saveState(s); renderProductMgmt(); showToast(`Product ${p.active ? 'activated' : 'deactivated'}.`, 'success'); }
}

function editProductModal(pid) {
  const s = getState();
  const p = s.products.find(x => x.id === pid);
  if (!p) return;
  showModal(`<div class="modal-header"><h2>Edit Product</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="form-group"><label>Product Name</label><input id="ep-name" class="form-control" value="${p.name}"></div>
      <div class="form-group"><label>Description</label><input id="ep-desc" class="form-control" value="${p.desc}"></div>
      <hr class="divider">
      <div style="margin-bottom:12px"><strong style="font-size:14px">Variants</strong></div>
      <div id="ep-variant-rows">${p.variants.map(v => `<div class="product-form-variant-row" data-vid="${v.id}">
        <input class="form-control vn-name" value="${v.name}" placeholder="Variant name">
        <input class="form-control vn-sku" value="${v.sku}" placeholder="SKU">
        <input class="form-control vn-price" type="number" value="${v.price}" placeholder="Price">
        <input class="form-control vn-stock" type="number" value="${v.stock}" placeholder="Stock" style="width:80px">
      </div>`).join('')}</div>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="confirmEditProduct('${pid}')">Save</button></div>`);
}

function confirmEditProduct(pid) {
  const name = document.getElementById('ep-name').value.trim();
  const desc = document.getElementById('ep-desc').value.trim();
  const variants = [];
  document.querySelectorAll('#ep-variant-rows .product-form-variant-row').forEach(row => {
    const vname = row.querySelector('.vn-name').value.trim();
    const sku = row.querySelector('.vn-sku').value.trim();
    const price = parseFloat(row.querySelector('.vn-price').value) || 0;
    const stock = parseInt(row.querySelector('.vn-stock').value) || 0;
    const vid = row.getAttribute('data-vid');
    if (vname) variants.push({ id: vid, name: vname, sku, price, stock });
  });
  fetch(`${API_BASE_URL}/products/${pid}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, desc, variants }),
  })
    .then(res => {
      if (!res.ok) throw new Error('Failed to update product');
      return res.json();
    })
    .then(() => {
      closeModal();
      showToast('Product updated!', 'success');
      renderProductMgmt();
    })
    .catch(() => {
      showToast('Failed to update product.', 'error');
    });
}

/* ══════════════════════════════════════════════════════
   INVENTORY
══════════════════════════════════════════════════════ */
function renderInventory() {
  const s = getState();
  const lowStock = [];
  s.products.forEach(p => p.variants.forEach(v => {
    const reorderLevel = v.reorderLevel ?? 20;
    if (v.stock <= reorderLevel) {
      lowStock.push({ product: p.name, variant: v.name, stock: v.stock, sku: v.sku, reorderLevel });
    }
  }));
  document.getElementById('page-content').innerHTML = `
    <div class="page-header" style="display:flex;justify-content:space-between;align-items:flex-start">
      <div><h1 class="page-title">Inventory Module</h1><p class="page-subtitle">Stock monitoring across all variants</p></div>
    </div>
    ${lowStock.length ? `<div class="alert alert-error-box">🔴 ${lowStock.length} variant(s) reached reorder level.</div>` : ''}
    <div class="data-card"><div class="data-card-header"><span class="data-card-title">Stock Levels</span><span class="text-sm text-muted">${s.products.reduce((a,p) => a+p.variants.length,0)} variants tracked</span></div>
      <div class="data-card-body no-pad">
        <table class="data-table"><thead><tr><th>Product</th><th>Variant</th><th>SKU</th><th>Price</th><th>Stock</th><th>Reorder Level</th><th>Recommended Reorder</th><th>Level</th><th>Adjust</th></tr></thead>
        <tbody>${s.products.filter(p => p.active).flatMap(p => p.variants.map(v => {
          const reorderLevel = v.reorderLevel ?? 20;
          const pct = Math.min(100, (v.stock / 200) * 100);
          const lvl = v.stock <= reorderLevel ? 'low' : v.stock < 60 ? 'mid' : 'high';
          const recommended = Math.max(0, reorderLevel * 2 - v.stock);
          return `<tr>
            <td>${p.name}</td>
            <td>${v.name}</td>
            <td class="td-mono">${v.sku}</td>
            <td class="td-mono">₱${fmt(v.price)}</td>
            <td class="td-mono" style="font-weight:700;color:${lvl==='low'?'var(--danger)':lvl==='mid'?'var(--warning)':'var(--success)'}">${v.stock}</td>
            <td>${reorderLevel}</td>
            <td>${recommended}</td>
            <td style="width:140px"><div class="inventory-status-bar"><div class="inventory-fill ${lvl}" style="width:${pct}%"></div></div></td>
            <td><button class="btn btn-sm btn-outline" onclick="adjustStockModal('${p.id}','${v.id}')">Adjust</button></td>
          </tr>`;
        })).join('')}</tbody>
        </table>
      </div>
    </div>`;
}

function adjustStockModal(pid, vid) {
  const s = getState();
  const p = s.products.find(x => x.id === pid);
  const v = p?.variants.find(x => x.id === vid);
  if (!v) return;
  showModal(`<div class="modal-header"><h2>Adjust Stock — ${p.name} (${v.name})</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="alert alert-info">Current stock: <strong>${v.stock} units</strong></div>
      <div class="form-group"><label>Adjustment Type</label><div class="form-select-wrap"><select id="adj-type" class="form-control"><option value="add">Add Stock (+)</option><option value="remove">Remove Stock (−)</option><option value="set">Set Exact Value</option></select></div></div>
      <div class="form-group"><label>Quantity</label><input type="number" id="adj-qty" class="form-control" placeholder="0" min="0"></div>
      <div class="form-group"><label>Reorder Level</label><input type="number" id="adj-reorder" class="form-control" placeholder="20" min="1" value="${v.reorderLevel ?? 20}"></div>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="confirmAdjustStock('${pid}','${vid}')">Apply</button></div>`);
}

function confirmAdjustStock(pid, vid) {
  const type = document.getElementById('adj-type').value;
  const qty = parseInt(document.getElementById('adj-qty').value) || 0;
  const reorderLevel = parseInt(document.getElementById('adj-reorder').value) || 20;
  const newReorderLevel = Math.max(1, reorderLevel);

  fetch(`${API_BASE_URL}/variants/${vid}/adjust-stock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, qty, reorderLevel: newReorderLevel }),
  })
    .then(res => {
      if (!res.ok) throw new Error('Failed to update stock');
      return res.json();
    })
    .then(() => {
      closeModal();
      showToast('Stock updated.', 'success');
      renderInventory();
    })
    .catch(() => {
      showToast('Failed to update stock.', 'error');
    });
}

/* ══════════════════════════════════════════════════════
   PERSONNEL MANAGEMENT
══════════════════════════════════════════════════════ */
function renderPersonnelMgmt() {
  const s = getState();
  const staffUsers = s.users.filter(u => u.role === 'staff');
  document.getElementById('page-content').innerHTML = `
    <div class="page-header"><h1 class="page-title">Personnel Management</h1><p class="page-subtitle">Manage staff, schedules, and payroll.</p></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:24px">
      <div class="data-card" style="cursor:pointer" onclick="navigateTo('shift-schedule')">
        <div class="data-card-header"><span class="data-card-title">📅 Shift Schedule</span><span class="badge badge-maroon">→</span></div>
        <div class="data-card-body"><p class="text-sm text-muted">Assign Opening and Closing shifts to staff per day or week across all branches.</p></div>
      </div>
      <div class="data-card" style="cursor:pointer" onclick="navigateTo('payroll')">
        <div class="data-card-header"><span class="data-card-title">💰 Payroll</span><span class="badge badge-maroon">→</span></div>
        <div class="data-card-body"><p class="text-sm text-muted">View payroll estimates based on shift hours and assigned rates per branch.</p></div>
      </div>
    </div>
    <div class="data-card"><div class="data-card-header"><span class="data-card-title">All Staff</span><span class="badge badge-neutral">${staffUsers.length} staff members</span></div>
      <div class="data-card-body no-pad">
        <table class="data-table"><thead><tr><th>Name</th><th>Username</th><th>Branch</th><th>Active Shift</th><th>Shifts This Month</th></tr></thead>
        <tbody>${staffUsers.map(u => {
          const branch = s.branches.find(b => b.id === u.branchId);
          const myShift = s.shifts.find(x => x.userId === u.id && x.status === 'open');
          const monthShifts = s.shifts.filter(x => x.userId === u.id && new Date(x.openedAt).getMonth() === new Date().getMonth()).length;
          return `<tr>
            <td><strong>${u.name}</strong></td>
            <td class="td-mono">${u.username}</td>
            <td>${branch?.name || '–'}</td>
            <td>${myShift ? '<span class="badge badge-success">🟢 Open</span>' : '<span class="badge badge-neutral">Closed</span>'}</td>
            <td>${monthShifts}</td>
          </tr>`;
        }).join('')}</tbody>
        </table>
      </div>
    </div>`;
}

/* ══════════════════════════════════════════════════════
   SHIFT SCHEDULE
══════════════════════════════════════════════════════ */
function renderShiftSchedule() {
  const s = getState();
  const view = s.scheduleView || 'daily';
  const today = new Date();

  const branchCards = s.branches.map((b, i) => {
    const staffCount = s.users.filter(u => u.branchId === b.id && u.role === 'staff').length;
    const dateKey = s.scheduleDate;
    const assigned = s.users.filter(u => u.branchId === b.id && u.role === 'staff')
      .filter(u => s.shiftSchedules[`${u.id}_${dateKey}`] && s.shiftSchedules[`${u.id}_${dateKey}`] !== 'Off').length;
    return `<div class="branch-card-mini b${i+1}"><strong>🏪 ${b.name}</strong><span>${staffCount} staff · ${assigned} assigned on selected date</span></div>`;
  }).join('');

  let tableHtml = '';
  if (view === 'daily') {
    const dateLabel = new Date(s.scheduleDate + 'T00:00:00').toLocaleDateString('en-PH', { weekday:'long', month:'long', day:'numeric', year:'numeric' });
    tableHtml = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px">
        <div class="schedule-nav">
          <button class="btn btn-sm btn-outline" onclick="shiftDay(-1)">← Prev Day</button>
          <span class="schedule-date-label">${dateLabel}</span>
          <button class="btn btn-sm btn-outline" onclick="shiftDay(1)">Next Day →</button>
        </div>
        <button class="btn btn-sm btn-outline" onclick="goToday()">Today</button>
      </div>
      <div class="data-card">
        ${s.branches.map((branch, bi) => {
          const branchStaff = s.users.filter(u => u.branchId === branch.id && u.role === 'staff');
          return `<div class="branch-section-header"><h3>🏪 ${branch.name}</h3><span>${branch.address} · ${branchStaff.length} staff</span></div>
          <table class="data-table schedule-table">
            <thead><tr><th>Staff Member</th><th>Shift Assignment</th><th>Notes</th></tr></thead>
            <tbody>${branchStaff.map(u => {
              const key = `${u.id}_${s.scheduleDate}`;
              const val = s.shiftSchedules[key] || 'Off';
              const color = val === 'Opening' ? 'var(--success)' : val === 'Closing' ? 'var(--maroon)' : 'var(--ink-60)';
              return `<tr>
                <td><strong>${u.name}</strong><div class="text-xs text-muted">${u.username}</div></td>
                <td>
                  <select class="shift-select" style="color:${color};font-size:11.5px;padding:4px 22px 4px 8px" data-uid="${u.id}" data-date="${s.scheduleDate}" onchange="saveSchedule(this)">
                    <option ${val==='Off'?'selected':''}>Off</option>
                    <option ${val==='Opening'?'selected':''}>Opening</option>
                    <option ${val==='Closing'?'selected':''}>Closing</option>
                  </select>
                </td>
                <td class="text-xs text-muted">${val === 'Opening' ? '7:30 AM – 4:30 PM' : val === 'Closing' ? '10:30 AM – 7:30 PM' : '—'}</td>
              </tr>`;
            }).join('') || `<tr><td colspan="3" style="text-align:center;padding:20px;color:var(--ink-60)">No staff in this branch.</td></tr>`}
            </tbody>
          </table>`;
        }).join('')}
      </div>`;
  } else {
    // Weekly
    const weekStart = new Date(s.scheduleWeekStart + 'T00:00:00');
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(weekStart);
      d.setDate(weekStart.getDate() + i);
      return d;
    });
    const weekLabel = `${days[0].toLocaleDateString('en-PH', { month:'short', day:'numeric' })} – ${days[6].toLocaleDateString('en-PH', { month:'short', day:'numeric', year:'numeric' })}`;
    tableHtml = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px">
        <div class="schedule-nav">
          <button class="btn btn-sm btn-outline" onclick="shiftWeek(-1)">← Prev Week</button>
          <span class="schedule-date-label">${weekLabel}</span>
          <button class="btn btn-sm btn-outline" onclick="shiftWeek(1)">Next Week →</button>
        </div>
        <button class="btn btn-sm btn-outline" onclick="goToday()">This Week</button>
      </div>
      <div class="data-card">
        ${s.branches.map((branch, bi) => {
          const branchStaff = s.users.filter(u => u.branchId === branch.id && u.role === 'staff');
          return `<div class="branch-section-header"><h3>🏪 ${branch.name}</h3><span>${branch.address}</span></div>
          <table class="data-table schedule-table" style="font-size:12.5px">
            <thead><tr><th>Staff</th>${days.map(d => `<th style="text-align:center">${d.toLocaleDateString('en-PH',{weekday:'short'})}<br><span style="font-weight:400;color:var(--ink-60)">${d.toLocaleDateString('en-PH',{month:'short',day:'numeric'})}</span></th>`).join('')}<th>Summary</th></tr></thead>
            <tbody>${branchStaff.map(u => {
              const vals = days.map(d => {
                const key = `${u.id}_${toLocalDateString(d)}`;
                return s.shiftSchedules[key] || 'Off';
              });
              const opens = vals.filter(v => v === 'Opening').length;
              const closes = vals.filter(v => v === 'Closing').length;
              return `<tr>
                <td><strong>${u.name}</strong></td>
                ${days.map((d, di) => {
                  const dateStr = d.toISOString().slice(0, 10);
                  const key = `${u.id}_${dateStr}`;
                  const val = s.shiftSchedules[key] || 'Off';
                  const color = val === 'Opening' ? 'var(--success)' : val === 'Closing' ? 'var(--maroon)' : 'var(--ink-60)';
                  return `<td style="text-align:center">
                    <select class="shift-select" style="color:${color};font-size:11.5px;padding:4px 22px 4px 8px" data-uid="${u.id}" data-date="${dateStr}" onchange="saveSchedule(this)">
                      <option ${val==='Off'?'selected':''}>Off</option>
                      <option ${val==='Opening'?'selected':''}>Opening</option>
                      <option ${val==='Closing'?'selected':''}>Closing</option>
                    </select>
                  </td>`;
                }).join('')}
                <td><span class="badge badge-success" style="font-size:11px">${opens} Open</span> <span class="badge badge-maroon" style="font-size:11px">${closes} Close</span></td>
              </tr>`;
            }).join('') || `<tr><td colspan="${days.length+2}" style="text-align:center;padding:20px;color:var(--ink-60)">No staff in this branch.</td></tr>`}
            </tbody>
          </table>`;
        }).join('')}
      </div>`;
  }

  document.getElementById('page-content').innerHTML = `
    <div class="page-header" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px">
      <div><h1 class="page-title">Shift Schedule</h1><p class="page-subtitle">Assign Opening / Closing shifts per branch</p></div>
      <div style="display:flex;align-items:center;gap:10px">
        <button class="btn btn-sm btn-outline" onclick="autoAssignWeek()">Auto-Assign Week</button>
        <div class="schedule-view-toggle">
        <button class="view-toggle-btn ${view==='daily'?'active':''}" onclick="setScheduleView('daily')">📅 Daily</button>
        <button class="view-toggle-btn ${view==='weekly'?'active':''}" onclick="setScheduleView('weekly')">🗓️ Weekly</button>
        </div>
      </div>
    </div>
    <div style="display:flex;gap:12px;margin-bottom:20px">${branchCards}</div>
    ${tableHtml}`;

  applySvgToElement(document.getElementById('page-content'));
}

function saveSchedule(selectEl) {
  const s = getState();
  const uid = selectEl.dataset.uid;
  const date = selectEl.dataset.date;
  const val = selectEl.value;
  const allowed = ['Off', 'Opening', 'Closing'];
  const staffUser = s.users.find(u => u.id === uid && u.role === 'staff');
  if (!staffUser) { showToast('Invalid staff selected.', 'error'); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) { showToast('Invalid schedule date.', 'error'); return; }
  if (!allowed.includes(val)) { showToast('Invalid shift value.', 'error'); return; }
  s.shiftSchedules[`${uid}_${date}`] = val;
  const color = val === 'Opening' ? 'var(--success)' : val === 'Closing' ? 'var(--maroon)' : 'var(--ink-60)';
  selectEl.style.color = color;
  selectEl.style.borderColor = val === 'Opening' ? 'var(--success)' : val === 'Closing' ? 'var(--maroon)' : 'var(--ink-10)';
  selectEl.style.backgroundColor = val === 'Opening' ? 'var(--success-l)' : val === 'Closing' ? 'var(--maroon-xs)' : 'var(--white)';
  saveState(s);
  showToast(`Saved: ${selectEl.dataset.date} → ${val}`, 'success');
}

function setScheduleView(v) {
  const s = getState();
  s.scheduleView = v;
  saveState(s);
  renderShiftSchedule();
}
function shiftDay(delta) {
  const s = getState();
  const d = new Date(s.scheduleDate + 'T00:00:00');
  d.setDate(d.getDate() + delta);
  s.scheduleDate = toLocalDateString(d);
  saveState(s);
  renderShiftSchedule();
}
function shiftWeek(delta) {
  const s = getState();
  const d = new Date(s.scheduleWeekStart + 'T00:00:00');
  d.setDate(d.getDate() + delta * 7);
  s.scheduleWeekStart = toLocalDateString(d);
  saveState(s);
  renderShiftSchedule();
}
function goToday() {
  const s = getState();
  s.scheduleDate = toLocalDateString(new Date());
  s.scheduleWeekStart = toLocalDateString(getMonday(new Date()));
  saveState(s);
  renderShiftSchedule();
}

function autoAssignWeek() {
  const s = getState();
  const weekAnchor = s.scheduleView === 'weekly'
    ? new Date((s.scheduleWeekStart || toLocalDateString(getMonday(new Date()))) + 'T00:00:00')
    : getMonday(new Date((s.scheduleDate || toLocalDateString(new Date())) + 'T00:00:00'));

  if (!confirm('Auto-assign Opening/Closing shifts for this week? This will overwrite existing assignments for the week.')) return;

  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekAnchor);
    d.setDate(weekAnchor.getDate() + i);
    return d;
  });

  const branches = s.branches || [];
  let assignedCount = 0;

  branches.forEach(branch => {
    const staff = (s.users || []).filter(u => u.role === 'staff' && u.branchId === branch.id).sort((a, b) => a.id.localeCompare(b.id));
    if (!staff.length) return;

    days.forEach((day, dayIndex) => {
      const dateStr = toLocalDateString(day);

      staff.forEach(user => {
        s.shiftSchedules[`${user.id}_${dateStr}`] = 'Off';
      });

      if (staff.length === 1) {
        const only = staff[0];
        s.shiftSchedules[`${only.id}_${dateStr}`] = dayIndex % 2 === 0 ? 'Opening' : 'Closing';
        assignedCount += 1;
      } else {
        const openingUser = staff[dayIndex % staff.length];
        const closingUser = staff[(dayIndex + 1) % staff.length];
        s.shiftSchedules[`${openingUser.id}_${dateStr}`] = 'Opening';
        s.shiftSchedules[`${closingUser.id}_${dateStr}`] = 'Closing';
        assignedCount += 2;
      }
    });
  });

  s.scheduleWeekStart = toLocalDateString(getMonday(weekAnchor));
  saveState(s);
  renderShiftSchedule();
  showToast(`Auto-assigned ${assignedCount} shifts for the selected week.`, 'success');
}

/* ══════════════════════════════════════════════════════
   PAYROLL
══════════════════════════════════════════════════════ */
function renderPayroll() {
  const s = getState();
  const staffUsers = s.users.filter(u => u.role === 'staff');
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const DAILY_RATE = 600;
  const OT_RATE = 90;

  const payrollData = staffUsers.map(u => {
    const branch = s.branches.find(b => b.id === u.branchId);
    const monthShifts = s.shifts.filter(x => x.userId === u.id && new Date(x.openedAt) >= monthStart && x.status !== 'open');
    const openings = Object.entries(s.shiftSchedules).filter(([k,v]) => k.startsWith(u.id+'_') && v === 'Opening').length;
    const closings = Object.entries(s.shiftSchedules).filter(([k,v]) => k.startsWith(u.id+'_') && v === 'Closing').length;
    const totalDays = monthShifts.length;
    const gross = totalDays * DAILY_RATE;
    const sss = Math.round(gross * 0.045);
    const net = gross - sss;
    return { user: u, branch, totalDays, openings, closings, gross, sss, net };
  });

  const totalGross = payrollData.reduce((a,b) => a+b.gross, 0);
  const totalNet = payrollData.reduce((a,b) => a+b.net, 0);

  document.getElementById('page-content').innerHTML = `
    <div class="page-header"><h1 class="page-title">Payroll</h1><p class="page-subtitle">${now.toLocaleDateString('en-PH', { month:'long', year:'numeric' })} · Based on closed shifts</p></div>
    <div class="payroll-summary">
      <div class="payroll-item"><label>Total Gross Pay</label><strong>₱${fmt(totalGross)}</strong></div>
      <div class="payroll-item"><label>Total Deductions (SSS est.)</label><strong style="color:var(--danger)">₱${fmt(totalGross-totalNet)}</strong></div>
      <div class="payroll-item"><label>Total Net Pay</label><strong>₱${fmt(totalNet)}</strong></div>
    </div>
    <div class="data-card"><div class="data-card-header"><span class="data-card-title">Staff Payroll Breakdown</span><span class="text-sm text-muted">Daily rate: ₱${DAILY_RATE} · SSS: 4.5%</span></div>
      <div class="data-card-body no-pad">
        <table class="data-table"><thead><tr><th>Staff</th><th>Branch</th><th>Shifts (Month)</th><th>Opening</th><th>Closing</th><th>Gross</th><th>SSS Deduction</th><th>Net Pay</th></tr></thead>
        <tbody>${payrollData.map(row => `
          <tr>
            <td><strong>${row.user.name}</strong></td>
            <td>${row.branch?.name || '–'}</td>
            <td style="font-weight:700">${row.totalDays}</td>
            <td><span class="badge badge-success">${row.openings}</span></td>
            <td><span class="badge badge-maroon">${row.closings}</span></td>
            <td class="td-mono">₱${fmt(row.gross)}</td>
            <td class="td-mono" style="color:var(--danger)">– ₱${fmt(row.sss)}</td>
            <td class="td-mono" style="font-weight:700;color:var(--success)">₱${fmt(row.net)}</td>
          </tr>`).join('')}
        </tbody>
        </table>
      </div>
    </div>`;
}

/* ══════════════════════════════════════════════════════
   REPORTS  ← FIXED: renderReports was previously corrupted
══════════════════════════════════════════════════════ */
function renderReports() {
  const page = 'reports';
  const navId = getNavRenderId();
  const u = getState().currentUser;
  fetchJson(`${API_BASE_URL}/sales`)
    .then(data => {
      const sales = Array.isArray(data) ? data : (data.data || []);
      const today = new Date().toDateString();
      const filteredSales = u.role === 'admin' ? sales : sales.filter(x => x.user_id === u.id);
      const todaySales = filteredSales.filter(x => x.status !== 'voided' && new Date(x.created_at).toDateString() === today);
      const todayRevenue = todaySales.reduce((a, b) => a + (b.total || 0), 0);
      const cashRev = todaySales.reduce((a, b) => a + ((b.payments?.find?.(p => p.method === 'cash')?.amount) || 0), 0);
      const gcashRev = todaySales.reduce((a, b) => a + ((b.payments?.find?.(p => p.method === 'gcash')?.amount) || 0), 0);

      // Build last 7 days revenue chart data
      const last7 = Array.from({ length: 7 }, (_, i) => {
        const d = new Date();
        d.setDate(d.getDate() - (6 - i));
        const label = d.toLocaleDateString('en-PH', { weekday: 'short' });
        const dateStr = d.toDateString();
        const rev = filteredSales
          .filter(x => x.status !== 'voided' && new Date(x.created_at).toDateString() === dateStr)
          .reduce((sum, x) => sum + (x.total || 0), 0);
        return { label, rev };
      });
      const maxRev = Math.max(...last7.map(d => d.rev), 1);

      // Top products by revenue
      const productRevMap = {};
      filteredSales.forEach(sale => {
        if (sale.status === 'voided') return;
        (sale.items || []).forEach(item => {
          const key = item.product_name || item.productName || 'Unknown';
          productRevMap[key] = (productRevMap[key] || 0) + (item.subtotal || item.price * item.quantity || 0);
        });
      });
      const topProducts = Object.entries(productRevMap)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5);

      setPageHtml(page, navId, `
        <div>
          <div class="page-header" style="display:flex;justify-content:space-between;align-items:flex-start">
            <div><h1 class="page-title">Reports & Analytics</h1><p class="page-subtitle">${u.role === 'admin' ? 'All branches' : 'My transactions'}</p></div>
            ${u.role === 'admin' ? `
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button class="btn btn-outline" onclick="showDownpaymentReportModal()">50% Downpayment</button>
                <button class="btn btn-outline" onclick="showBalanceDueReportModal()">Balance Due</button>
                <button class="btn btn-outline" onclick="showPaidOrdersReportModal()">Paid Orders</button>
                <button class="btn btn-outline" onclick="showDiscountReportModal()">Discounts</button>
                <button class="btn btn-outline" onclick="showDiscountRulesModal()">Discount Rules</button>
              </div>` : ''}
          </div>
          <div class="kpi-grid">
            <div class="kpi-card"><div class="kpi-header"><div class="kpi-label">Today's Revenue</div><div class="kpi-icon gold">💰</div></div><div class="kpi-value">₱${fmt(todayRevenue)}</div></div>
            <div class="kpi-card"><div class="kpi-header"><div class="kpi-label">Today's Transactions</div><div class="kpi-icon green">🛒</div></div><div class="kpi-value">${todaySales.length}</div></div>
            <div class="kpi-card"><div class="kpi-header"><div class="kpi-label">Cash Revenue</div><div class="kpi-icon maroon">💵</div></div><div class="kpi-value">₱${fmt(cashRev)}</div></div>
            <div class="kpi-card"><div class="kpi-header"><div class="kpi-label">GCash Revenue</div><div class="kpi-icon blue">📱</div></div><div class="kpi-value">₱${fmt(gcashRev)}</div></div>
          </div>
          <div style="display:grid;grid-template-columns:2fr 1fr;gap:20px">
            <div class="data-card">
              <div class="data-card-header"><span class="data-card-title">Revenue — Last 7 Days</span></div>
              <div class="data-card-body">
                <div class="bar-chart">${last7.map(d => `<div class="bar" style="background:var(--maroon);height:${Math.max(6, (d.rev / maxRev) * 100)}%;opacity:${d.rev === 0 ? 0.2 : 1}" data-val="₱${fmt(d.rev)}"></div>`).join('')}</div>
                <div class="bar-labels">${last7.map(d => `<div class="bar-label">${d.label}</div>`).join('')}</div>
              </div>
            </div>
            <div class="data-card">
              <div class="data-card-header"><span class="data-card-title">Top Products</span></div>
              <div class="data-card-body">${topProducts.length ? topProducts.map((p, i) => `
                <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--ink-10)">
                  <div><span style="font-size:12px;color:var(--ink-60);margin-right:6px">#${i + 1}</span>${p[0]}</div>
                  <span class="td-mono" style="font-weight:700;color:var(--maroon)">₱${fmt(p[1])}</span>
                </div>`).join('') : '<p class="text-sm text-muted">No sales recorded yet.</p>'}
              </div>
            </div>
          </div>
          <div class="data-card"><div class="data-card-header"><span class="data-card-title">All Sales Log</span><button class="btn btn-sm btn-outline" onclick="window.print()">🖨️ Print</button></div>
            <div class="data-card-body no-pad">
              <table class="data-table"><thead><tr><th>Receipt #</th><th>Customer</th><th>Items</th><th>Total</th><th>Paid</th><th>Status</th><th>Time</th></tr></thead>
              <tbody>${[...filteredSales].reverse().slice(0, 30).map(sale => {
                const customer = sale.customer ? (sale.customer.company || sale.customer.contact || '-') : '-';
                return `<tr>
                  <td class="td-mono">${String(sale.id).padStart(6, '0')}</td>
                  <td>${customer}</td>
                  <td>${sale.items ? sale.items.length : 0}</td>
                  <td class="td-mono" style="font-weight:700;color:var(--maroon)">₱${fmt(sale.total)}</td>
                  <td class="td-mono">₱${fmt(sale.paid)}</td>
                  <td>${sale.status ? sale.status : '-'}</td>
                  <td class="td-mono">${sale.created_at ? fmtTime(sale.created_at) : ''}</td>
                </tr>`;
              }).join('') || '<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--ink-60)">No sales found.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>`);
    })
    .catch(() => {
      setPageError(page, navId, '<div class="alert alert-error">Failed to load reports from server.</div>');
    });
}

function showDiscountRulesModal() {
  showModal(`<div class='modal-header'><h2>Discount Rules Configuration</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>TODO: Configure discount thresholds, percentages, and rules here.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`);
}
function showDownpaymentReportModal() {
  showModal(`<div class='modal-header'><h2>50% Downpayment Report</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>TODO: Show all orders/payments with 50% downpayment.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`);
}
function showBalanceDueReportModal() {
  showModal(`<div class='modal-header'><h2>Balance Due Report</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>TODO: Show all orders with outstanding balance.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`);
}
function showPaidOrdersReportModal() {
  showModal(`<div class='modal-header'><h2>Paid Orders Report</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>TODO: Show all fully paid orders.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`);
}
function showDiscountReportModal() {
  showModal(`<div class='modal-header'><h2>Discount Report</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>TODO: Show all orders/transactions with discounts applied.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`);
}

function viewReceiptModal(saleId) {
  fetch(`${API_BASE_URL}/sales/${saleId}`)
    .then(res => res.json())
    .then(sale => {
      showReceiptModal(sale, getState());
    })
    .catch(() => {
      showToast('Failed to load receipt.', 'error');
    });
}

/* ══════════════════════════════════════════════════════
   RECEIPTS (Printing Role)
══════════════════════════════════════════════════════ */
function renderReceipts() {
  const page = 'receipts';
  const navId = getNavRenderId();
  fetchJson(`${API_BASE_URL}/sales`)
    .then(data => {
      const sales = Array.isArray(data) ? data : (data.data || []);
      setPageHtml(page, navId, `
        <div class="page-header"><h1 class="page-title">Receipts</h1><p class="page-subtitle">Browse and print sale receipts</p></div>
        <div class="data-card"><div class="data-card-body no-pad">
          <table class="data-table"><thead><tr><th>Receipt #</th><th>Customer</th><th>Total</th><th>Time</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>${[...sales].reverse().slice(0,50).map(sale => {
            const customer = sale.customer ? sale.customer.company || sale.customer.contact || '-' : '-';
            return `<tr>
              <td class="td-mono">${String(sale.id).padStart(6,'0')}</td>
              <td>${customer}</td>
              <td class="td-mono">₱${fmt(sale.total)}</td>
              <td class="td-mono">${sale.created_at ? fmtTime(sale.created_at) : ''}</td>
              <td>${sale.status ? sale.status : '-'}</td>
              <td><button class="btn btn-sm btn-outline" onclick="viewReceiptModal('${sale.id}')">View</button></td>
            </tr>`;
          }).join('') || '<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--ink-60)">No receipts found.</td></tr>'}
          </tbody>
          </table>
        </div></div>`);
    })
    .catch(() => {
      setPageError(page, navId, '<div class="alert alert-error">Failed to load receipts from server.</div>');
    });
}

/* ══════════════════════════════════════════════════════
   SALES HISTORY (staff view)
══════════════════════════════════════════════════════ */
function editSaleModal(saleId) {
  fetch(`${API_BASE_URL}/sales/${saleId}`)
    .then(res => res.json())
    .then(sale => {
      showModal(`<div class="modal-header"><h2>Edit Sale</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
        <div class="modal-body">
          <div class="form-group"><label>Notes</label><textarea id="edit-sale-notes" class="form-control">${sale.notes || ''}</textarea></div>
          <div class="form-group"><label>Paid Amount</label><input id="edit-sale-paid" class="form-control" type="number" value="${sale.paid}" min="0"></div>
        </div>
        <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="confirmEditSale('${sale.id}')">Save</button></div>`);
    })
    .catch(() => showToast('Failed to load sale.', 'error'));
}

function confirmEditSale(saleId) {
  const notes = document.getElementById('edit-sale-notes').value;
  const paid = parseFloat(document.getElementById('edit-sale-paid').value) || 0;
  fetch(`${API_BASE_URL}/sales/${saleId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ notes, paid }),
  })
    .then(res => {
      if (!res.ok) throw new Error('Failed to update sale');
      return res.json();
    })
    .then(() => {
      closeModal();
      showToast('Sale updated!', 'success');
      renderSales();
    })
    .catch(() => showToast('Failed to update sale.', 'error'));
}

function renderSales() {
  const page = 'sales';
  const navId = getNavRenderId();
  const s = getState();
  const u = s.currentUser;
  fetchJson(`${API_BASE_URL}/sales`)
    .then(data => {
      const sales = Array.isArray(data) ? data : (data.data || []);
      setPageHtml(page, navId, `
        <div class="page-header"><h1 class="page-title">Sales History</h1></div>
        <div class="data-card"><div class="data-card-body no-pad">
          <table class="data-table"><thead><tr><th>Receipt #</th><th>Customer</th><th>Items</th><th>Total</th><th>Paid</th><th>Status</th><th>Time</th>${u.role === 'admin' ? '<th>Actions</th>' : ''}</tr></thead>
          <tbody>${[...sales].reverse().slice(0,100).map(sale => {
            const customer = sale.customer ? sale.customer.company || sale.customer.contact || '-' : '-';
            return `<tr>
              <td class="td-mono">${String(sale.id).padStart(6,'0')}</td>
              <td>${customer}</td>
              <td>${sale.items ? sale.items.length : 0}</td>
              <td class="td-mono" style="font-weight:700;color:var(--maroon)">₱${fmt(sale.total)}</td>
              <td class="td-mono">₱${fmt(sale.paid)}</td>
              <td>${sale.status ? sale.status : '-'}</td>
              <td class="td-mono">${sale.created_at ? fmtTime(sale.created_at) : ''}</td>
              ${u.role === 'admin' ? `<td><button class="btn btn-sm btn-outline" onclick="editSaleModal('${sale.id}')">Edit</button></td>` : ''}
            </tr>`;
          }).join('') || `<tr><td colspan="${u.role === 'admin' ? 8 : 7}" style="text-align:center;padding:24px;color:var(--ink-60)">No sales found.</td></tr>`}
          </tbody>
          </table>
        </div></div>`);
    })
    .catch(() => {
      setPageError(page, navId, '<div class="alert alert-error">Failed to load sales from server.</div>');
    });
}

/* ══════════════════════════════════════════════════════
   CUSTOMERS / AR
══════════════════════════════════════════════════════ */
function renderCustomers() {
  const page = 'customers';
  const navId = getNavRenderId();
  fetchJson(`${API_BASE_URL}/customers`)
    .then(customers => {
      const s = getState();
      s.customers = customers.map(c => ({
        id: c.id,
        companyName: c.company_name,
        contactPerson: c.contact_person,
        phone: c.phone,
        email: c.email,
        address: c.address,
        outstandingBalance: c.outstanding_balance,
        notes: c.notes
      }));
      const salesByCustomer = {};
      s.sales.forEach(sale => {
        if (!sale.customerId || sale.voided) return;
        salesByCustomer[sale.customerId] = (salesByCustomer[sale.customerId] || 0) + sale.total;
      });
      const totalAR = s.customers.reduce((sum, c) => sum + (c.outstandingBalance || 0), 0);
      setPageHtml(page, navId, `
        <div class="page-header" style="display:flex;justify-content:space-between;align-items:flex-start">
          <div><h1 class="page-title">Customer Management</h1><p class="page-subtitle">B2B customer records, purchase history, and receivables</p></div>
          <div class="customers-actions">
            <button class="btn btn-maroon" onclick="addCustomerModal()">+ Add Customer</button>
            ${s.currentUser && s.currentUser.role === 'admin' ? `
              <button class="btn btn-outline" onclick="showMergeCustomersModal()">Merge Customers</button>
              <button class="btn btn-outline" onclick="showBlockCustomerModal()">Block Customer</button>
              <button class="btn btn-outline" onclick="showCustomerHistoryModal()">View History</button>
              <button class="btn btn-outline" onclick="showSystemConfigModal()">System Config</button>
            ` : ''}
          </div>
        </div>
        <div class="kpi-grid" style="grid-template-columns:repeat(3,1fr)">
          <div class="kpi-card"><div class="kpi-header"><div class="kpi-label">Customer Accounts</div><div class="kpi-icon blue">🏢</div></div><div class="kpi-value">${s.customers.length}</div></div>
          <div class="kpi-card"><div class="kpi-header"><div class="kpi-label">Total Receivables</div><div class="kpi-icon maroon">📒</div></div><div class="kpi-value">₱${fmt(totalAR)}</div></div>
          <div class="kpi-card"><div class="kpi-header"><div class="kpi-label">Credit Clients</div><div class="kpi-icon gold">💳</div></div><div class="kpi-value">${s.customers.filter(c => (c.outstandingBalance || 0) > 0).length}</div></div>
        </div>
        <div class="data-card"><div class="data-card-body no-pad">
          <table class="data-table"><thead><tr><th>Company</th><th>Contact</th><th>Address</th><th>Purchase Total</th><th>Outstanding</th><th>Actions</th></tr></thead>
          <tbody>${s.customers.map(c => `
            <tr>
              <td><strong>${c.companyName}</strong><div class="text-xs text-muted">${c.email || 'No email'}</div></td>
              <td>${c.contactPerson}<div class="td-mono text-xs">${c.phone || '—'}</div></td>
              <td>${c.address || '—'}</td>
              <td class="td-mono">₱${fmt(salesByCustomer[c.id] || 0)}</td>
              <td class="td-mono" style="font-weight:700;color:${(c.outstandingBalance || 0) > 0 ? 'var(--danger)' : 'var(--success)'}">₱${fmt(c.outstandingBalance || 0)}</td>
              <td>
                <button class="btn btn-sm btn-outline" onclick="editCustomerModal('${c.id}')">Edit</button>
                <button class="btn btn-sm btn-outline" onclick="postARPaymentModal('${c.id}')">Post Payment</button>
              </td>
            </tr>
          `).join('') || '<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--ink-60)">No customers found.</td></tr>'}</tbody>
          </table>
        </div></div>`);
    })
    .catch(() => {
      setPageError(page, navId, `<div class="page-header"><h1 class="page-title">Customer Management</h1></div><div class="alert alert-error-box">Failed to load customers from server.</div>`);
    });
}

function showSystemConfigModal() {
  showModal(`<div class='modal-header'><h2>System Configuration</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>System configuration UI coming soon.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`);
}
function showMergeCustomersModal() {
  showModal(`<div class='modal-header'><h2>Merge Customers</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>TODO: Select duplicate customers to merge.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`);
}
function showBlockCustomerModal() {
  showModal(`<div class='modal-header'><h2>Block Customer</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>TODO: Select customer to block.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`);
}
function showCustomerHistoryModal() {
  showModal(`<div class='modal-header'><h2>Customer History</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>TODO: Select customer to view history.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`);
}

function addCustomerModal() {
  showModal(`<div class="modal-header"><h2>Add Customer</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="form-group"><label>Company Name</label><input id="cust-company" class="form-control" placeholder="Company"></div>
      <div class="form-group"><label>Contact Person</label><input id="cust-contact" class="form-control" placeholder="Contact person"></div>
      <div class="form-group"><label>Phone</label><input id="cust-phone" class="form-control" placeholder="Phone"></div>
      <div class="form-group"><label>Address</label><input id="cust-address" class="form-control" placeholder="Address"></div>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="confirmAddCustomer()">Add</button></div>`);
}

function confirmAddCustomer(fromPOS = false) {
  const s = getState();
  const companyName = document.getElementById('cust-company').value.trim();
  const contactPerson = document.getElementById('cust-contact').value.trim();
  const phone = document.getElementById('cust-phone').value.trim();
  const address = document.getElementById('cust-address').value.trim();
  if (!companyName || !contactPerson) { showToast('Company and contact are required.', 'error'); return; }
  fetch('/SOUTH%20PAFPS-api/public/api/customers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({
      company_name: companyName,
      contact_person: contactPerson,
      phone,
      address
    })
  })
    .then(async res => {
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast(data.message || 'Failed to add customer', 'error');
        return;
      }
      showToast('Customer added.', 'success');
      closeModal();
      if (fromPOS) {
        renderPOS();
      } else {
        renderCustomers();
      }
    })
    .catch(() => {
      showToast('Failed to connect to server', 'error');
    });
}

function editCustomerModal(customerId) {
  const s = getState();
  const c = s.customers.find(x => x.id === customerId);
  if (!c) return;
  showModal(`<div class="modal-header"><h2>Edit Customer</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="form-group"><label>Company Name</label><input id="ec-company" class="form-control" value="${c.companyName}"></div>
      <div class="form-group"><label>Contact Person</label><input id="ec-contact" class="form-control" value="${c.contactPerson}"></div>
      <div class="form-group"><label>Phone</label><input id="ec-phone" class="form-control" value="${c.phone || ''}"></div>
      <div class="form-group"><label>Address</label><input id="ec-address" class="form-control" value="${c.address || ''}"></div>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="confirmEditCustomer('${customerId}')">Save</button></div>`);
}

function confirmEditCustomer(customerId) {
  const s = getState();
  const c = s.customers.find(x => x.id === customerId);
  if (!c) return;
  c.companyName = document.getElementById('ec-company').value.trim();
  c.contactPerson = document.getElementById('ec-contact').value.trim();
  c.phone = document.getElementById('ec-phone').value.trim();
  c.address = document.getElementById('ec-address').value.trim();
  recordAudit(s, { action: 'customer_updated', message: `Customer updated: ${c.companyName}`, referenceId: c.id });
  saveState(s);
  closeModal();
  renderCustomers();
  showToast('Customer updated.', 'success');
}

function postARPaymentModal(customerId) {
  const s = getState();
  const c = s.customers.find(x => x.id === customerId);
  if (!c) return;
  showModal(`<div class="modal-header"><h2>Post AR Payment</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="alert alert-info">Customer: <strong>${c.companyName}</strong><br>Outstanding: <strong>₱${fmt(c.outstandingBalance || 0)}</strong></div>
      <div class="form-group"><label>Payment Amount</label><input id="ar-amount" type="number" class="form-control" min="0" step="0.01"></div>
      <div class="form-group"><label>Reference Note</label><input id="ar-note" class="form-control" placeholder="Receipt/Reference"></div>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="confirmARPayment('${customerId}')">Post Payment</button></div>`);
}

function confirmARPayment(customerId) {
  const s = getState();
  const c = s.customers.find(x => x.id === customerId);
  if (!c) return;
  const amount = parseFloat(document.getElementById('ar-amount').value) || 0;
  if (amount <= 0) { showToast('Enter a valid payment amount.', 'error'); return; }
  c.outstandingBalance = Math.max(0, (c.outstandingBalance || 0) - amount);
  s.arPayments.push({ id: 'arp_' + Date.now(), customerId, amount, note: document.getElementById('ar-note').value.trim(), createdAt: new Date().toISOString(), postedBy: s.currentUser?.id || null });
  recordAudit(s, { action: 'ar_payment_posted', message: `AR payment posted for ${c.companyName}`, referenceId: customerId, meta: { amount } });
  saveState(s);
  closeModal();
  renderCustomers();
  showToast('AR payment posted.', 'success');
}

/* ══════════════════════════════════════════════════════
   SUPPLIER RECEIVING
══════════════════════════════════════════════════════ */
function renderReceiving() {
  const s = getState();
  document.getElementById('page-content').innerHTML = `
    <div class="page-header" style="display:flex;justify-content:space-between;align-items:flex-start">
      <div><h1 class="page-title">Supplier Receiving</h1><p class="page-subtitle">Log incoming deliveries and update inventory automatically</p></div>
      <button class="btn btn-maroon" onclick="receivingModal()">+ New Receiving</button>
    </div>
    <div class="data-card"><div class="data-card-body no-pad">
      <table class="data-table"><thead><tr><th>Date</th><th>Supplier</th><th>Branch</th><th>Item</th><th>Qty</th><th>Logged By</th></tr></thead>
      <tbody>${[...s.receivings].reverse().slice(0, 50).map(r => {
        const branch = s.branches.find(b => b.id === r.branchId);
        const user = s.users.find(u => u.id === r.createdBy);
        return `<tr><td class="td-mono">${fmtTime(r.receivedAt)}</td><td>${r.supplierName}</td><td>${branch?.name || '—'}</td><td>${r.productName} (${r.variantName})</td><td>${r.qty}</td><td>${user?.name || '—'}</td></tr>`;
      }).join('') || '<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--ink-60)">No receiving logs yet.</td></tr>'}</tbody>
      </table>
    </div></div>`;
}

function receivingModal() {
  const s = getState();
  const branchId = getActiveBranchId(s, s.currentUser);
  const variantOptions = s.products.flatMap(p => (p.variants || []).map(v => `<option value="${v.id}">${p.name} — ${v.name} (${v.sku})</option>`)).join('');
  showModal(`<div class="modal-header"><h2>Log Supplier Receiving</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="form-group"><label>Supplier Name</label><input id="recv-supplier" class="form-control" placeholder="Supplier"></div>
      <div class="form-group"><label>Branch</label><div class="form-select-wrap"><select id="recv-branch" class="form-control">${s.branches.map(b => `<option value="${b.id}" ${b.id === branchId ? 'selected' : ''}>${b.name}</option>`).join('')}</select></div></div>
      <div class="form-group"><label>Item Variant</label><div class="form-select-wrap"><select id="recv-variant" class="form-control">${variantOptions}</select></div></div>
      <div class="form-group"><label>Quantity Received</label><input id="recv-qty" type="number" class="form-control" min="1" value="1"></div>
      <div class="form-group"><label>Date Received</label><input id="recv-date" type="date" class="form-control" value="${new Date().toISOString().slice(0,10)}"></div>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="confirmReceiving()">Log Receiving</button></div>`);
}

function confirmReceiving() {
  const s = getState();
  const supplierName = document.getElementById('recv-supplier').value.trim();
  const variantId = document.getElementById('recv-variant').value;
  const qty = parseInt(document.getElementById('recv-qty').value) || 0;
  const branchId = document.getElementById('recv-branch').value;
  const dateStr = document.getElementById('recv-date').value;
  if (!supplierName || !variantId || qty <= 0) { showToast('Complete all required fields.', 'error'); return; }
  const found = findProductAndVariantByVariantId(s, variantId);
  if (!found) { showToast('Invalid variant selected.', 'error'); return; }
  adjustVariantBranchStock(found.variant, branchId, qty);
  s.receivings.push({
    id: 'recv_' + Date.now(),
    supplierName,
    branchId,
    productId: found.product.id,
    variantId,
    productName: found.product.name,
    variantName: found.variant.name,
    qty,
    receivedAt: new Date(dateStr + 'T08:00:00').toISOString(),
    createdBy: s.currentUser?.id || null,
  });
  recordAudit(s, { action: 'supplier_receiving_logged', message: `Receiving logged: ${supplierName}`, meta: { product: found.product.name, variant: found.variant.name, qty } });
  saveState(s);
  closeModal();
  renderReceiving();
  showToast('Receiving logged and stock updated.', 'success');
}

/* ══════════════════════════════════════════════════════
   ORDERS / FULFILLMENT
══════════════════════════════════════════════════════ */
function editOrderModal(orderId) {
  fetch(`${API_BASE_URL}/orders/${orderId}`)
    .then(res => res.json())
    .then(order => {
      showModal(`<div class="modal-header"><h2>Edit Order #${String(order.id).padStart(6,'0')}</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
        <div class="modal-body">
          <div class="form-group"><label>Due Date</label><input id="edit-order-due" class="form-control" type="date" value="${order.due_date || ''}"></div>
          <div class="form-group"><label>Notes</label><textarea id="edit-order-notes" class="form-control">${order.notes || ''}</textarea></div>
        </div>
        <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="confirmEditOrder('${order.id}')">Save</button></div>`);
    })
    .catch(() => showToast('Failed to load order.', 'error'));
}

function confirmEditOrder(orderId) {
  const due_date = document.getElementById('edit-order-due').value;
  const notes = document.getElementById('edit-order-notes').value;
  fetch(`${API_BASE_URL}/orders/${orderId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ due_date, notes }),
  })
    .then(res => {
      if (!res.ok) throw new Error('Failed to update order');
      return res.json();
    })
    .then(() => {
      closeModal();
      showToast('Order updated!', 'success');
      renderOrders();
    })
    .catch(() => showToast('Failed to update order.', 'error'));
}

function voidOrderModal(orderId) {
  showModal(`<div class="modal-header"><h2>Delete Order</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="alert alert-error-box">⚠️ This will cancel/delete the order. This cannot be undone.</div>
      <div class="form-group"><label>Reason</label><input type="text" id="void-order-reason" class="form-control" placeholder="Enter reason..."></div>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-danger" onclick="confirmVoidOrder('${orderId}')">Delete</button></div>`);
}

function confirmVoidOrder(orderId) {
  const reason = document.getElementById('void-order-reason').value.trim();
  if (!reason) { showToast('Reason is required.', 'error'); return; }
  fetch(`${API_BASE_URL}/orders/${orderId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'cancelled', notes: reason }),
  })
    .then(res => {
      if (!res.ok) throw new Error('Failed to cancel order');
      return res.json();
    })
    .then(() => {
      closeModal();
      showToast('Order cancelled.', 'warning');
      renderOrders();
    })
    .catch(() => showToast('Failed to cancel order.', 'error'));
}

function renderOrders() {
  const page = 'orders';
  const navId = getNavRenderId();
  const orders = getOrders();
  setPageHtml(page, navId, `
    <div class="page-header" style="display:flex;justify-content:space-between;align-items:flex-start">
      <div><h1 class="page-title">Order Management</h1><p class="page-subtitle">Manage all customer orders, production, payments, and dispatch in one place.</p></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-maroon" onclick="addOrderModal()">+ New Order</button>
      </div>
    </div>
    <div class="data-card"><div class="data-card-body no-pad">
      <table class="data-table"><thead><tr><th>Order #</th><th>Customer</th><th>Status</th><th>Total</th><th>Due Date</th><th>Created</th><th>Actions</th></tr></thead>
      <tbody>${[...orders].reverse().map(o => {
        const customer = o.customer_name || '-';
        return `<tr>
          <td class="td-mono">${String(o.id).padStart(6,'0')}</td>
          <td>${customer}</td>
          <td>${o.status === 'pending' ? '<span class="badge badge-warning">Pending</span>' : o.status === 'cancelled' ? '<span class="badge badge-danger">Cancelled</span>' : o.status === 'production' ? '<span class="badge badge-info">In Production</span>' : o.status === 'dispatch' ? '<span class="badge badge-primary">Dispatch</span>' : '<span class="badge badge-success">Completed</span>'}</td>
          <td class="td-mono">₱${fmt(o.total_amount || 0)}</td>
          <td>${o.due_date || '-'}</td>
          <td class="td-mono">${o.created_at ? fmtTime(o.created_at) : ''}</td>
          <td>
            ${o.status === 'pending' ? `<button class="btn btn-sm btn-maroon" onclick="fulfillOrder('${o.id}')">Start Production</button>` : ''}
            ${o.status === 'production' ? `<button class="btn btn-sm btn-maroon" onclick="dispatchOrder('${o.id}')">Dispatch</button>` : ''}
            <button class="btn btn-sm btn-outline" onclick="editOrderModal('${o.id}')">Edit</button>
            <button class="btn btn-sm btn-danger" onclick="voidOrderModal('${o.id}')">Delete</button>
          </td>
        </tr>`;
      }).join('') || '<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--ink-60)">No orders found.</td></tr>'}
      </tbody>
      </table>
    </div></div>`);
}

function addOrderModal() {
  const s = getState();
  const branchId = getActiveBranchId(s, s.currentUser);
  const variants = s.products.flatMap(p => (p.variants || []).map(v => {
    const available = v.stock - (v.reserved || 0);
    return `<option value="${v.id}">${p.name} — ${v.name} (Avail: ${available})</option>`;
  })).join('');
  showModal(`<div class="modal-header"><h2>Create Order</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="form-group"><label>Customer</label><div class="form-select-wrap"><select id="ord-customer" class="form-control"><option value="">Walk-in/Unlisted</option>${s.customers.map(c => `<option value="${c.id}">${c.business_name} (${c.contact_person})</option>`).join('')}</select></div></div>
      <div class="form-group"><label>Business Name</label><input id="ord-business" class="form-control"></div>
      <div class="form-group"><label>Contact Person</label><input id="ord-contact" class="form-control"></div>
      <div class="form-group"><label>Phone</label><input id="ord-phone" class="form-control"></div>
      <div class="form-group"><label>Email</label><input id="ord-email" class="form-control"></div>
      <div class="form-group"><label>Address</label><input id="ord-address" class="form-control"></div>
      <div class="form-group"><label>Mode of Payment</label><input id="ord-mop" class="form-control"></div>
      <div class="form-group"><label>Mode of Delivery</label><input id="ord-mod" class="form-control"></div>
      <div class="form-group"><label>Branch Staff in Charge</label><input id="ord-branch-staff" class="form-control"></div>
      <div class="form-group"><label>Notes</label><textarea id="ord-notes" class="form-control"></textarea></div>
      <hr class="divider">
      <div class="form-group"><label>Product Category</label><input id="ord-prod-cat" class="form-control"></div>
      <div class="form-group"><label>Product Type/Size</label><input id="ord-prod-type" class="form-control"></div>
      <div class="form-group"><label>Quantity</label><input id="ord-qty" type="number" class="form-control" min="1" value="1"></div>
      <div class="form-group"><label>Print Color</label><input id="ord-print-color" class="form-control"></div>
      <div class="form-group"><label>Plate Note</label><input id="ord-plate-note" class="form-control"></div>
      <div class="form-group"><label>Total Amount</label><input id="ord-total" type="number" class="form-control" min="0" value="0"></div>
      <div class="form-group"><label>Status</label><input id="ord-status" class="form-control" value="pending"></div>
      <hr class="divider">
      <div class="form-group"><label>Logo Upload</label><input id="ord-logo" type="file" class="form-control" multiple></div>
      <hr class="divider">
      <div style="font-weight:bold;margin-bottom:8px">Payment Details</div>
      <div class="form-group"><label>Downpayment</label><input id="ord-downpayment" type="number" class="form-control" min="0" value="0"></div>
      <div class="form-group"><label>Balance</label><input id="ord-balance" type="number" class="form-control" min="0" value="0"></div>
      <div class="form-group"><label>Mode of Payment</label>
        <select id="ord-payment-mode" class="form-control">
          <option value="Cash">Cash</option>
          <option value="GCash">GCash</option>
          <option value="Cash+GCash">Cash + GCash</option>
        </select>
      </div>
      <div class="form-group"><label>Payment Status</label>
        <select id="ord-payment-status" class="form-control">
          <option value="Pending">Pending</option>
          <option value="Partial">Partial</option>
          <option value="Fully Paid">Fully Paid</option>
        </select>
      </div>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="confirmOrder()">Create Order</button></div>`);
}

function confirmOrder() {
  const s = getState();
  const variantId = document.getElementById('ord-variant').value;
  const qty = parseInt(document.getElementById('ord-qty').value) || 0;
  const branchId = document.getElementById('ord-branch').value;
  const customerId = document.getElementById('ord-customer').value || null;
  if (!variantId || qty <= 0) { showToast('Invalid order details.', 'error'); return; }
  const found = findProductAndVariantByVariantId(s, variantId);
  if (!found) { showToast('Variant not found.', 'error'); return; }
  const available = found.variant.stock - (found.variant.reserved || 0);
  if (qty > available) { showToast('Insufficient available stock to reserve.', 'error'); return; }
  // Gather order data from modal fields
  const orders = getOrders();
  const newOrder = {
    id: (orders.length ? Math.max(...orders.map(o => o.id)) + 1 : 1),
    customer_name: document.getElementById('ord-business').value || '-',
    contact_person: document.getElementById('ord-contact').value || '',
    phone: document.getElementById('ord-phone').value || '',
    email: document.getElementById('ord-email').value || '',
    address: document.getElementById('ord-address').value || '',
    mode_of_payment: document.getElementById('ord-mop').value || '',
    mode_of_delivery: document.getElementById('ord-mod').value || '',
    branch_staff: document.getElementById('ord-branch-staff').value || '',
    notes: document.getElementById('ord-notes').value || '',
    product_category: document.getElementById('ord-prod-cat').value || '',
    product_type: document.getElementById('ord-prod-type').value || '',
    quantity: parseInt(document.getElementById('ord-qty').value) || 1,
    print_color: document.getElementById('ord-print-color').value || '',
    plate_note: document.getElementById('ord-plate-note').value || '',
    total_amount: parseFloat(document.getElementById('ord-total').value) || 0,
    status: document.getElementById('ord-status').value || 'pending',
    downpayment: parseFloat(document.getElementById('ord-downpayment').value) || 0,
    balance: parseFloat(document.getElementById('ord-balance').value) || 0,
    payment_mode: document.getElementById('ord-payment-mode').value || '',
    payment_status: document.getElementById('ord-payment-status').value || '',
    created_at: new Date().toISOString(),
    // Add more fields as needed
  };
  orders.push(newOrder);
  saveOrders(orders);
  closeModal();
  showToast('Order created and saved locally.', 'success');
  renderOrders();
}

function fulfillOrder(orderId) {
  fetch(`${API_BASE_URL}/orders/${orderId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'fulfilled' }),
  })
    .then(res => {
      if (!res.ok) throw new Error('Failed to fulfill order');
      return res.json();
    })
    .then(() => {
      renderOrders();
      showToast('Order marked fulfilled.', 'success');
    })
    .catch(() => {
      showToast('Failed to fulfill order.', 'error');
    });
}

function showReassignPersonnelModal() { showModal(`<div class='modal-header'><h2>Reassign Printing Personnel</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>TODO: Select order and assign new printing personnel.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`); }
function showMergeOrdersModal() { showModal(`<div class='modal-header'><h2>Merge Orders</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>TODO: Select duplicate orders to merge.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`); }
function showSplitOrderModal() { showModal(`<div class='modal-header'><h2>Split Order</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>TODO: Select order and split items.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`); }
function showHoldOrderModal() { showModal(`<div class='modal-header'><h2>Hold/Release Order</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>TODO: Select order to hold or release.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`); }
function showAdjustLeadTimeModal() { showModal(`<div class='modal-header'><h2>Adjust Lead Time</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>TODO: Select order and adjust lead time.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`); }
function showOverridePriceModal() { showModal(`<div class='modal-header'><h2>Override Price</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>TODO: Select order/item and override price.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`); }
function showOverrideDiscountModal() { showModal(`<div class='modal-header'><h2>Override Discount</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>TODO: Select order/item and override discount.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`); }
function showProductionQueueModal() { showModal(`<div class='modal-header'><h2>Production Queue & Progress</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>TODO: Monitor production queue, order statuses, and progress here.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`); }
function showReadyForPickupModal() { showModal(`<div class='modal-header'><h2>Ready for Pickup Workflow</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>Workflow for marking orders as ready for pickup coming soon.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`); }
function showDuplicateOrderModal() { showModal(`<div class='modal-header'><h2>Duplicate Order</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>Workflow for duplicating an order coming soon.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`); }
function showSaveDraftOrderModal() { showModal(`<div class='modal-header'><h2>Save Draft Order</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>Workflow for saving an order as draft coming soon.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`); }
function showProfitBreakdownModal() { showModal(`<div class='modal-header'><h2>Profit Calculation & Price Breakdown</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>Profit calculation and price breakdown UI coming soon.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`); }
function showStaffLevelReportModal() { showModal(`<div class='modal-header'><h2>Staff-Level Reporting</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>Staff-level reporting UI coming soon.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`); }
function showProductionDashboardModal() { showModal(`<div class='modal-header'><h2>Production Dashboard & Assignment</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>Production dashboard and assignment UI coming soon.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`); }
function showProductionManagementModal() { showModal(`<div class='modal-header'><h2>Production Management Workflow</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>Production management workflow UI coming soon.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`); }
function showQualityControlModal() { showModal(`<div class='modal-header'><h2>Quality Control Workflow</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>Quality control workflow UI coming soon.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`); }
function showMaterialsTrackingModal() { showModal(`<div class='modal-header'><h2>Materials Tracking</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>Materials tracking UI coming soon.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`); }
function showPrintQualityReportModal() { showModal(`<div class='modal-header'><h2>Print/Quality Reporting</h2><button class='btn-close-modal' onclick='closeModal()'>✕</button></div><div class='modal-body'>Print and quality reporting UI coming soon.</div><div class='modal-footer'><button class='btn btn-outline' onclick='closeModal()'>Close</button></div>`); }

/* ══════════════════════════════════════════════════════
   CASH RECONCILIATION
══════════════════════════════════════════════════════ */
function renderReconciliation() {
  const s = getState();
  const today = new Date().toDateString();
  const shifts = s.shifts.filter(sh => new Date(sh.openedAt).toDateString() === today);

  const rows = shifts.map(sh => {
    const branch = s.branches.find(b => b.id === sh.branchId);
    const staff = s.users.find(u => u.id === sh.userId);
    const shiftSales = s.sales.filter(x => !x.voided && x.shiftId === sh.id);
    const cashSales = shiftSales.reduce((sum, sale) => sum + (sale.payments.find(p => p.method === 'cash')?.amount || 0), 0);
    const gcashSales = shiftSales.reduce((sum, sale) => sum + (sale.payments.find(p => p.method === 'gcash')?.amount || 0), 0);
    const payins = s.cashMovements.filter(c => c.shiftId === sh.id && c.type === 'payin').reduce((a, b) => a + b.amount, 0);
    const payouts = s.cashMovements.filter(c => c.shiftId === sh.id && c.type === 'payout').reduce((a, b) => a + b.amount, 0);
    const expected = sh.openingCash + cashSales + payins - payouts;
    const actual = sh.closingCash || 0;
    const discrepancy = actual ? actual - expected : 0;
    return { branchName: branch?.name || '—', staffName: staff?.name || '—', opening: sh.openingCash || 0, cashSales, gcashSales, payins, payouts, expected, actual, discrepancy, status: sh.status };
  });

  document.getElementById('page-content').innerHTML = `
    <div class="page-header" style="display:flex;justify-content:space-between;align-items:flex-start">
      <div><h1 class="page-title">Daily Cash Reconciliation</h1><p class="page-subtitle">Printable end-of-day cash report (${new Date().toLocaleDateString('en-PH')})</p></div>
      <button class="btn btn-maroon" onclick="window.print()">🖨️ Print Report</button>
    </div>
    <div class="data-card"><div class="data-card-body no-pad">
      <table class="data-table"><thead><tr><th>Branch</th><th>Staff</th><th>Opening Cash</th><th>Cash Sales</th><th>GCash Sales</th><th>Pay-ins</th><th>Pay-outs</th><th>Expected Cash</th><th>Actual Cash</th><th>Discrepancy</th></tr></thead>
      <tbody>${rows.map(r => `<tr>
        <td>${r.branchName}</td><td>${r.staffName}</td>
        <td class="td-mono">₱${fmt(r.opening)}</td>
        <td class="td-mono">₱${fmt(r.cashSales)}</td>
        <td class="td-mono">₱${fmt(r.gcashSales)}</td>
        <td class="td-mono">₱${fmt(r.payins)}</td>
        <td class="td-mono">₱${fmt(r.payouts)}</td>
        <td class="td-mono" style="font-weight:700">₱${fmt(r.expected)}</td>
        <td class="td-mono">${r.actual ? `₱${fmt(r.actual)}` : '—'}</td>
        <td class="td-mono" style="color:${r.discrepancy === 0 ? 'var(--success)' : 'var(--danger)'}">${r.actual ? `₱${fmt(r.discrepancy)}` : '—'}</td>
      </tr>`).join('') || '<tr><td colspan="10" style="text-align:center;padding:24px;color:var(--ink-60)">No shift records for today.</td></tr>'}</tbody>
      </table>
    </div></div>`;
}

/* ══════════════════════════════════════════════════════
   AUDIT LOG
══════════════════════════════════════════════════════ */
function renderAudit() {
  const s = getState();
  document.getElementById('page-content').innerHTML = `
    <div class="page-header"><h1 class="page-title">Audit Log</h1><p class="page-subtitle">User activity and accountability trail</p></div>
    <div class="data-card"><div class="data-card-body no-pad">
      <table class="data-table"><thead><tr><th>Time</th><th>User</th><th>Branch</th><th>Action</th><th>Description</th></tr></thead>
      <tbody>${[...s.auditLogs].reverse().slice(0, 200).map(log => {
        const user = s.users.find(u => u.id === log.userId);
        const branch = s.branches.find(b => b.id === log.branchId);
        return `<tr><td class="td-mono">${fmtTime(log.createdAt)}</td><td>${user?.name || 'System'}</td><td>${branch?.name || 'All'}</td><td><span class="badge badge-neutral">${log.action}</span></td><td>${log.message}</td></tr>`;
      }).join('') || '<tr><td colspan="5" style="text-align:center;padding:24px;color:var(--ink-60)">No audit logs yet.</td></tr>'}</tbody>
      </table>
    </div></div>`;
}

/* ══════════════════════════════════════════════════════
   BRANCH TRANSFER
══════════════════════════════════════════════════════ */
function renderTransfers() {
  const s = getState();
  document.getElementById('page-content').innerHTML = `
    <div class="page-header" style="display:flex;justify-content:space-between;align-items:flex-start">
      <div><h1 class="page-title">Branch Transfer</h1><p class="page-subtitle">Move stock between branches with traceable logs</p></div>
      <button class="btn btn-maroon" onclick="branchTransferModal()">+ New Transfer</button>
    </div>
    <div class="data-card"><div class="data-card-body no-pad">
      <table class="data-table"><thead><tr><th>Date</th><th>From</th><th>To</th><th>Item</th><th>Qty</th><th>By</th></tr></thead>
      <tbody>${[...s.branchTransfers].reverse().map(t => {
        const from = s.branches.find(b => b.id === t.fromBranchId);
        const to = s.branches.find(b => b.id === t.toBranchId);
        const user = s.users.find(u => u.id === t.createdBy);
        return `<tr><td class="td-mono">${fmtTime(t.createdAt)}</td><td>${from?.name || '—'}</td><td>${to?.name || '—'}</td><td>${t.productName} (${t.variantName})</td><td>${t.qty}</td><td>${user?.name || '—'}</td></tr>`;
      }).join('') || '<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--ink-60)">No transfer logs yet.</td></tr>'}</tbody>
      </table>
    </div></div>`;
}

function branchTransferModal() {
  const s = getState();
  const variants = s.products.flatMap(p => (p.variants || []).map(v => `<option value="${v.id}">${p.name} — ${v.name} (Stock: ${v.stock})</option>`)).join('');
  showModal(`<div class="modal-header"><h2>Branch Stock Transfer</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="form-group"><label>From Branch</label><div class="form-select-wrap"><select id="tr-from" class="form-control">${s.branches.map(b => `<option value="${b.id}">${b.name}</option>`).join('')}</select></div></div>
      <div class="form-group"><label>To Branch</label><div class="form-select-wrap"><select id="tr-to" class="form-control">${s.branches.map(b => `<option value="${b.id}">${b.name}</option>`).join('')}</select></div></div>
      <div class="form-group"><label>Variant</label><div class="form-select-wrap"><select id="tr-variant" class="form-control">${variants}</select></div></div>
      <div class="form-group"><label>Quantity</label><input id="tr-qty" type="number" class="form-control" min="1" value="1"></div>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="confirmBranchTransfer()">Transfer</button></div>`);
}

function confirmBranchTransfer() {
  const s = getState();
  const fromBranchId = document.getElementById('tr-from').value;
  const toBranchId = document.getElementById('tr-to').value;
  const variantId = document.getElementById('tr-variant').value;
  const qty = parseInt(document.getElementById('tr-qty').value) || 0;
  if (fromBranchId === toBranchId) { showToast('Source and destination branches must be different.', 'error'); return; }
  if (qty <= 0) { showToast('Enter a valid transfer quantity.', 'error'); return; }
  const found = findProductAndVariantByVariantId(s, variantId);
  if (!found) { showToast('Invalid variant selected.', 'error'); return; }
  if (qty > found.variant.stock) { showToast('Insufficient stock for transfer.', 'error'); return; }
  adjustVariantBranchStock(found.variant, fromBranchId, -qty);
  adjustVariantBranchStock(found.variant, toBranchId, qty);
  s.branchTransfers.push({ id: 'tr_' + Date.now(), fromBranchId, toBranchId, productId: found.product.id, variantId, productName: found.product.name, variantName: found.variant.name, qty, createdAt: new Date().toISOString(), createdBy: s.currentUser?.id || null });
  recordAudit(s, { action: 'branch_transfer', message: `Branch transfer posted (${qty})`, meta: { fromBranchId, toBranchId, product: found.product.name, variant: found.variant.name } });
  saveState(s);
  closeModal();
  renderTransfers();
  showToast('Branch transfer logged.', 'success');
}

/* ══════════════════════════════════════════════════════
   USER MANAGEMENT
══════════════════════════════════════════════════════ */
function ensureAdminUserManagementAccess() {
  const s = getState();
  if (!s.currentUser || s.currentUser.role !== 'admin') {
    showToast('Only admins can manage staff accounts.', 'error');
    navigateTo('dashboard');
    return false;
  }
  return true;
}

function renderUsers() {
  if (!ensureAdminUserManagementAccess()) return;
  const s = getState();
  const staffUsers = s.users.filter(u => u.role !== 'admin');
  document.getElementById('page-content').innerHTML = `
    <div class="page-header" style="display:flex;justify-content:space-between;align-items:flex-start">
      <div><h1 class="page-title">Staff Account Management</h1><p class="page-subtitle">${staffUsers.length} staff accounts</p></div>
      <button class="btn btn-maroon" onclick="addStaffAccountModal()">+ Create Staff Account</button>
    </div>
    <div class="data-card"><div class="data-card-body no-pad">
      <table class="data-table"><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Branch</th><th>Actions</th></tr></thead>
      <tbody>${staffUsers.map(u => {
        const branch = s.branches.find(b => b.id === u.branchId);
        const roleBadge = u.role === 'staff' ? 'badge-success' : 'badge-info';
        const roleLabel = u.role === 'staff' ? 'Branch Staff' : 'Printing';
        return `<tr>
          <td><strong>${u.name}</strong></td>
          <td class="td-mono">${u.username}</td>
          <td><span class="badge ${roleBadge}">${roleLabel}</span></td>
          <td>${branch?.name || '—'}</td>
          <td><button class="btn btn-sm btn-outline" onclick="editUserModal('${u.id}')">Edit</button> <button class="btn btn-sm btn-outline" onclick="resetUserPasswordModal('${u.id}')">Reset Password</button> <button class="btn btn-sm btn-icon" onclick="deleteUser('${u.id}')">🗑️</button></td>
        </tr>`;
      }).join('') || '<tr><td colspan="5" class="text-center text-muted">No staff accounts yet. Create your first one.</td></tr>'}</tbody>
      </table>
    </div></div>`;
}

function addStaffAccountModal() {
  if (!ensureAdminUserManagementAccess()) return;
  const s = getState();
  showModal(`<div class="modal-header"><h2>Create Staff Account</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="form-group"><label>Full Name</label><input id="nu-name" class="form-control" placeholder="Full name"></div>
      <div class="form-group"><label>Username</label><input id="nu-uname" class="form-control" placeholder="Username (for login)"></div>
      <div class="form-group"><label>Password</label><input id="nu-pass" type="password" class="form-control" placeholder="Password"></div>
      <div class="form-group"><label>Role</label><div class="form-select-wrap"><select id="nu-role" class="form-control"><option value="staff">Branch Staff</option><option value="print">Printing Personnel</option></select></div></div>
      <div class="form-group"><label>Branch</label><div class="form-select-wrap"><select id="nu-branch" class="form-control">${s.branches.map(b => `<option value="${b.id}">${b.name}</option>`).join('')}</select></div></div>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="confirmAddStaffAccount()">Create Account</button></div>`);
}

function confirmAddStaffAccount() {
  if (!ensureAdminUserManagementAccess()) return;
  const s = getState();
  const name = document.getElementById('nu-name').value.trim();
  const username = document.getElementById('nu-uname').value.trim();
  const password = document.getElementById('nu-pass').value;
  const role = document.getElementById('nu-role').value;
  const branchId = document.getElementById('nu-branch')?.value;
  if (!name || !username || !password || !role || !branchId) { showToast('All fields required', 'error'); return; }
  if (password.length < 6) { showToast('Password must be at least 6 characters.', 'error'); return; }
  if (s.users.find(u => u.username.toLowerCase() === username.toLowerCase())) { showToast('Username already exists', 'error'); return; }
  fetch('/SOUTH%20PAFPS-api/public/api/staff', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({ name, username, password, role, branchId }),
  })
    .then(async res => {
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast(data.message || 'Failed to create staff account', 'error');
        return;
      }
      const data = await res.json();
      s.users.push({
        id: data.user.id,
        name: data.user.name,
        username: data.user.username,
        role: data.user.role,
        branchId: data.user.branchId,
      });
      recordAudit(s, {
        action: 'create_user',
        message: `Staff account created: ${username}`,
        userId: s.currentUser?.id || null,
        branchId,
        details: { createdRole: role, createdUsername: username },
      });
      saveState(s);
      closeModal();
      showToast('Staff account created!', 'success');
      renderUsers();
    })
    .catch(() => {
      showToast('Failed to connect to server', 'error');
    });
}

function editUserModal(uid) {
  if (!ensureAdminUserManagementAccess()) return;
  const s = getState();
  const u = s.users.find(x => x.id === uid);
  if (!u || u.role === 'admin') return;
  showModal(`<div class="modal-header"><h2>Edit User — ${u.name}</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="form-group"><label>Full Name</label><input id="eu-name" class="form-control" value="${u.name}"></div>
      <div class="form-group"><label>Branch</label><div class="form-select-wrap"><select id="eu-branch" class="form-control">${s.branches.map(b => `<option value="${b.id}" ${b.id===u.branchId?'selected':''}>${b.name}</option>`).join('')}</select></div></div>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="confirmEditUser('${uid}')">Save</button></div>`);
}

function confirmEditUser(uid) {
  if (!ensureAdminUserManagementAccess()) return;
  const s = getState();
  const u = s.users.find(x => x.id === uid);
  if (!u || u.role === 'admin') return;
  u.name = document.getElementById('eu-name').value.trim();
  u.branchId = document.getElementById('eu-branch').value;
  recordAudit(s, {
    action: 'update_user',
    message: `Staff account updated: ${u.username}`,
    userId: s.currentUser?.id || null,
    branchId: u.branchId || null,
    details: { updatedUserId: u.id },
  });
  saveState(s);
  closeModal();
  showToast('User updated!', 'success');
  renderUsers();
}

function deleteUser(uid) {
  if (!ensureAdminUserManagementAccess()) return;
  const s = getState();
  const userToDelete = s.users.find(u => u.id === uid);
  if (!userToDelete || userToDelete.role === 'admin') return;
  if (!confirm('Delete this user?')) return;
  s.users = s.users.filter(u => u.id !== uid);
  recordAudit(s, {
    action: 'delete_user',
    message: `Staff account deleted: ${userToDelete.username}`,
    userId: s.currentUser?.id || null,
    branchId: userToDelete.branchId || null,
    details: { deletedUserId: uid },
  });
  saveState(s);
  showToast('User deleted.', 'warning');
  renderUsers();
}

function resetUserPasswordModal(uid) {
  if (!ensureAdminUserManagementAccess()) return;
  const s = getState();
  const u = s.users.find(x => x.id === uid);
  if (!u || u.role === 'admin') return;
  showModal(`<div class="modal-header"><h2>Reset Password — ${u.name}</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="form-group"><label>New Password</label><input id="rp-pass" type="password" class="form-control" placeholder="Enter new password"></div>
      <div class="form-group"><label>Confirm Password</label><input id="rp-pass-confirm" type="password" class="form-control" placeholder="Confirm new password"></div>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="confirmResetUserPassword('${uid}')">Reset Password</button></div>`);
}

function confirmResetUserPassword(uid) {
  if (!ensureAdminUserManagementAccess()) return;
  const s = getState();
  const u = s.users.find(x => x.id === uid);
  if (!u || u.role === 'admin') return;
  const newPassword = document.getElementById('rp-pass')?.value || '';
  const confirmPassword = document.getElementById('rp-pass-confirm')?.value || '';
  if (!newPassword || !confirmPassword) { showToast('Both password fields are required.', 'error'); return; }
  if (newPassword.length < 6) { showToast('Password must be at least 6 characters.', 'error'); return; }
  if (newPassword !== confirmPassword) { showToast('Passwords do not match.', 'error'); return; }
  u.password = newPassword;
  recordAudit(s, {
    action: 'reset_password',
    message: `Password reset for staff account: ${u.username}`,
    userId: s.currentUser?.id || null,
    branchId: u.branchId || null,
    details: { resetUserId: u.id },
  });
  saveState(s);
  closeModal();
  showToast('Password reset successful.', 'success');
}

/* ══════════════════════════════════════════════════════
   BRANCHES
══════════════════════════════════════════════════════ */
function renderBranches() {
  const s = getState();
  document.getElementById('page-content').innerHTML = `
    <div class="page-header" style="display:flex;justify-content:space-between;align-items:flex-start">
      <div><h1 class="page-title">Branch Management</h1><p class="page-subtitle">${s.branches.length} branches registered</p></div>
      <button class="btn btn-maroon" onclick="addBranchModal()">+ Add Branch</button>
    </div>
    <div class="branch-overview-grid">${s.branches.map((b,i) => `
      <div class="branch-ov-card b${i+1}">
        <div class="branch-ov-name">🏪 ${b.name} ${b.active ? '' : '<span class="badge badge-neutral">Inactive</span>'}</div>
        <div class="branch-ov-row"><span>Address</span><strong style="font-family:var(--font-body)">${b.address}</strong></div>
        <div class="branch-ov-row"><span>Contact</span><strong style="font-family:var(--font-body)">${b.contact}</strong></div>
        <div class="branch-ov-row"><span>Staff</span><strong>${s.users.filter(u => u.branchId===b.id && u.role==='staff').length}</strong></div>
        <div style="margin-top:12px;display:flex;gap:8px">
          <button class="btn btn-sm btn-outline" onclick="editBranchModal('${b.id}')">Edit</button>
          <button class="btn btn-sm btn-outline" onclick="toggleBranch('${b.id}')">${b.active ? 'Deactivate' : 'Activate'}</button>
        </div>
      </div>`).join('')}
    </div>`;
}

function addBranchModal() {
  showModal(`<div class="modal-header"><h2>Add Branch</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="form-group"><label>Branch Name</label><input id="nb-name" class="form-control" placeholder="e.g. East Branch"></div>
      <div class="form-group"><label>Address</label><input id="nb-addr" class="form-control" placeholder="Full address"></div>
      <div class="form-group"><label>Contact Number</label><input id="nb-contact" class="form-control" placeholder="e.g. 049-000-0000"></div>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="confirmAddBranch()">Add Branch</button></div>`);
}

function confirmAddBranch() {
  const s = getState();
  const name = document.getElementById('nb-name').value.trim();
  const address = document.getElementById('nb-addr').value.trim();
  const contact = document.getElementById('nb-contact').value.trim();
  if (!name || !address) { showToast('Name and address required', 'error'); return; }
  s.branches.push({ id: 'b_' + Date.now(), name, address, contact, active: true });
  saveState(s);
  closeModal();
  showToast('Branch added!', 'success');
  renderBranches();
}

function editBranchModal(bid) {
  const s = getState();
  const b = s.branches.find(x => x.id === bid);
  if (!b) return;
  showModal(`<div class="modal-header"><h2>Edit Branch</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="form-group"><label>Branch Name</label><input id="eb-name" class="form-control" value="${b.name}"></div>
      <div class="form-group"><label>Address</label><input id="eb-addr" class="form-control" value="${b.address}"></div>
      <div class="form-group"><label>Contact Number</label><input id="eb-contact" class="form-control" value="${b.contact}"></div>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="confirmEditBranch('${bid}')">Save</button></div>`);
}

function confirmEditBranch(bid) {
  const s = getState();
  const b = s.branches.find(x => x.id === bid);
  if (!b) return;
  b.name = document.getElementById('eb-name').value.trim();
  b.address = document.getElementById('eb-addr').value.trim();
  b.contact = document.getElementById('eb-contact').value.trim();
  saveState(s);
  closeModal();
  showToast('Branch updated!', 'success');
  renderBranches();
  buildSidebar();
}

function toggleBranch(bid) {
  const s = getState();
  const b = s.branches.find(x => x.id === bid);
  if (b) { b.active = !b.active; saveState(s); renderBranches(); }
}

/* ══════════════════════════════════════════════════════
   DASHBOARD PREFERENCES
══════════════════════════════════════════════════════ */
function dashboardPrefsModal() {
  const s = getState();
  const selected = s.dashboardPrefs?.pinnedKpis || [];
  const options = [
    { key: 'revenue', label: 'Revenue Today' },
    { key: 'sales', label: 'Sales Today' },
    { key: 'activeShifts', label: 'Active Shifts' },
    { key: 'products', label: 'Active Products' },
    { key: 'lowStock', label: 'Low Stock Count' },
  ];
  showModal(`<div class="modal-header"><h2>Dashboard KPI Customization</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <p class="text-sm text-muted">Pin the KPI cards you want to show first on admin dashboard.</p>
      ${options.map(o => `<label style="display:flex;gap:10px;align-items:center;padding:6px 0"><input type="checkbox" class="kpi-pref" value="${o.key}" ${selected.includes(o.key) ? 'checked' : ''}> ${o.label}</label>`).join('')}
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="saveDashboardPrefs()">Save</button></div>`);
}

function saveDashboardPrefs() {
  const s = getState();
  const checked = [...document.querySelectorAll('.kpi-pref:checked')].map(x => x.value);
  if (!checked.length) { showToast('Select at least one KPI.', 'error'); return; }
  s.dashboardPrefs = s.dashboardPrefs || {};
  s.dashboardPrefs.pinnedKpis = checked;
  saveState(s);
  closeModal();
  renderDashboard();
  showToast('Dashboard preferences saved.', 'success');
}

/* ══════════════════════════════════════════════════════
   HELPERS
══════════════════════════════════════════════════════ */
function getActiveBranchId(state, user) {
  if (!user) return state.branches[0]?.id || 'b1';
  return user.branchId || state.branches[0]?.id || 'b1';
}

function findVariantById(state, variantId) {
  for (const product of state.products || []) {
    const variant = (product.variants || []).find(v => v.id === variantId);
    if (variant) return variant;
  }
  return null;
}

function findProductAndVariantByVariantId(state, variantId) {
  for (const product of state.products || []) {
    const variant = (product.variants || []).find(v => v.id === variantId);
    if (variant) return { product, variant };
  }
  return null;
}

function adjustVariantBranchStock(variant, branchId, delta) {
  if (!variant.branchStocks || typeof variant.branchStocks !== 'object') variant.branchStocks = {};
  if (typeof variant.branchStocks[branchId] !== 'number') variant.branchStocks[branchId] = 0;
  variant.branchStocks[branchId] = Math.max(0, (variant.branchStocks[branchId] || 0) + delta);
  variant.stock = Object.values(variant.branchStocks).reduce((sum, qty) => sum + (parseInt(qty) || 0), 0);
}

function recordAudit(state, entry) {
  const currentUser = state.currentUser;
  state.auditLogs = state.auditLogs || [];
  state.auditLogs.push({
    id: 'audit_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
    action: entry.action,
    message: entry.message,
    userId: entry.userId || currentUser?.id || null,
    branchId: entry.branchId || currentUser?.branchId || null,
    referenceId: entry.referenceId || null,
    meta: entry.meta || null,
    createdAt: new Date().toISOString(),
  });
}

function iconSvg(name) {
  const paths = {
    cart: '<path d="M3 4h2l1.2 7.2A2 2 0 0 0 8.2 13H16a2 2 0 0 0 1.9-1.4L20 6H6"/><circle cx="9" cy="18" r="1.5"/><circle cx="16" cy="18" r="1.5"/>',
    building: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h2M12 7h2M16 7h0M8 11h2M12 11h2M8 15h2M12 15h2"/><path d="M10 21v-3h4v3"/>',
    box: '<path d="M3 8 12 3l9 5-9 5-9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
    chart: '<path d="M4 19h16"/><path d="M7 15v-4"/><path d="M12 15V8"/><path d="M17 15v-6"/>',
    truck: '<path d="M3 7h10v8H3z"/><path d="M13 10h4l2 2v3h-6"/><circle cx="8" cy="18" r="1.5"/><circle cx="17" cy="18" r="1.5"/>',
    users: '<circle cx="9" cy="8" r="3"/><circle cx="16" cy="9" r="2.5"/><path d="M4 19a5 5 0 0 1 10 0"/><path d="M13 19a4 4 0 0 1 7 0"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 9h18"/><path d="M8 3v4M16 3v4"/>',
    money: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="3"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    calculator: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8"/><path d="M8 11h2M12 11h2M16 11h0M8 15h2M12 15h2M8 19h8"/>',
    clipboard: '<rect x="6" y="4" width="12" height="17" rx="2"/><rect x="9" y="2" width="6" height="4" rx="1"/>',
    transfer: '<path d="M4 7h13"/><path d="m14 4 3 3-3 3"/><path d="M20 17H7"/><path d="m10 14-3 3 3 3"/>',
    key: '<circle cx="8" cy="12" r="3"/><path d="M11 12h9"/><path d="M17 12v3M20 12v2"/>',
    store: '<path d="M4 9h16l-1-4H5z"/><path d="M5 9v10h14V9"/><path d="M9 19v-5h6v5"/>',
    home: '<path d="m3 11 9-7 9 7"/><path d="M5 10v10h14V10"/>',
    receipt: '<path d="M6 3h12v18l-2-1-2 1-2-1-2 1-2-1-2 1z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
    printer: '<rect x="6" y="3" width="12" height="5"/><rect x="4" y="9" width="16" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
    lock: '<rect x="6" y="10" width="12" height="10" rx="2"/><path d="M8 10V8a4 4 0 0 1 8 0v2"/>',
    lockOpen: '<rect x="6" y="10" width="12" height="10" rx="2"/><path d="M16 10V8a4 4 0 0 0-8 0"/>',
    shield: '<path d="M12 3 5 6v6c0 5 3.5 7.5 7 9 3.5-1.5 7-4 7-9V6l-7-3z"/>',
    card: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18"/><path d="M7 15h4"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4-4"/>',
    cash: '<path d="M3 7h18v10H3z"/><path d="M12 10v4"/><path d="M10 11.5h4"/>',
    phone: '<rect x="8" y="3" width="8" height="18" rx="2"/><path d="M11 6h2M12 18h0"/>',
    check: '<path d="m5 12 4 4 10-10"/>',
    error: '<path d="M6 6l12 12M18 6 6 18"/>',
    warning: '<path d="M12 3 2.8 20h18.4L12 3z"/><path d="M12 9v4M12 16h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 10v6M12 7h.01"/>',
    pin: '<path d="M12 21s7-6.5 7-12a7 7 0 1 0-14 0c0 5.5 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
    phoneCall: '<path d="M6.5 4.5c1.5 3 3.5 5.5 6 8s5 4.5 8 6l2-2c.5-.5.5-1.3 0-1.8l-2.3-2.3c-.4-.4-1-.5-1.5-.2l-1.8 1c-1.5-.8-2.9-2.2-3.7-3.7l1-1.8c.3-.5.2-1.1-.2-1.5L11.8 2.5c-.5-.5-1.3-.5-1.8 0l-3.5 2z"/>',
    statusOpen: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-5"/>',
    statusClosed: '<circle cx="12" cy="12" r="9"/><path d="M8 8l8 8M16 8l-8 8"/>',
    note: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 13h8M8 17h5"/>'
  };
  const d = paths[name] || paths.info;
  return `<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
}

const EMOJI_TO_ICON = {
  '🛒': 'cart', '🏢': 'building', '📦': 'box', '📊': 'chart', '🚚': 'truck', '👥': 'users', '📅': 'calendar', '💰': 'money',
  '⏰': 'clock', '🧮': 'calculator', '📜': 'clipboard', '🔁': 'transfer', '🔑': 'key', '🏪': 'store', '🏠': 'home', '🧾': 'receipt',
  '🖨️': 'printer', '🖨': 'printer', '🔒': 'lock', '🔍': 'search', '💵': 'cash', '📱': 'phone', '✅': 'check', '⚠️': 'warning',
  '⚠': 'warning', '✕': 'error', '🔴': 'warning', '📝': 'note', '📍': 'pin', '📞': 'phoneCall', '🟢': 'statusOpen',
  '⚪': 'statusClosed', '📋': 'clipboard', '🔓': 'lockOpen', '🔐': 'shield', '💳': 'card'
};

function applySvgToElement(element) {
  if (!element || typeof element.innerHTML !== 'string') return;
  let html = element.innerHTML;
  Object.entries(EMOJI_TO_ICON).forEach(([emoji, icon]) => {
    html = html.split(emoji).join(iconSvg(icon));
  });
  element.innerHTML = html;
}

function fmt(n) { return (Math.round(n * 100) / 100).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function fmtTime(iso) { return iso ? new Date(iso).toLocaleString('en-PH', { month:'short', day:'numeric', hour:'2-digit', minute:'2-digit' }) : '—'; }
function getGreeting() { const h = new Date().getHours(); return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'; }
function updateTopbarDate() { const el = document.getElementById('topbar-date'); if (el) el.textContent = new Date().toLocaleString('en-PH', { weekday:'short', month:'short', day:'numeric', hour:'2-digit', minute:'2-digit' }); }

function showModal(html, cls = '') {
  document.getElementById('modal-container').innerHTML = `<div class="modal-overlay" onclick="if(event.target===this)closeModal()"><div class="modal ${cls}">${html}</div></div>`;
  applySvgToElement(document.getElementById('modal-container'));
}
function closeModal() {
  const modalContainer = document.getElementById('modal-container');
  if (!modalContainer) return;
  modalContainer.innerHTML = '';
}

function showToast(msg, type = 'success') {
  const c = document.getElementById('toast-container');
  const t = document.createElement('div');
  t.className = `toast toast-${type}`;
  const iconKey = type === 'success' ? 'check' : type === 'error' ? 'error' : type === 'warning' ? 'warning' : 'info';
  t.innerHTML = `${iconSvg(iconKey)} ${msg}`;
  c.appendChild(t);
  setTimeout(() => { t.style.animation = 'toast-out 0.3s ease forwards'; setTimeout(() => t.remove(), 300); }, 3000);
}

/* ══════════════════════════════════════════════════════
   INIT
══════════════════════════════════════════════════════ */
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeModal();
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    const checkoutBtn = document.getElementById('checkout-btn');
    if (checkoutBtn && !checkoutBtn.disabled) doCheckout();
  }
});

document.addEventListener('click', e => {
  const account = document.getElementById('topbar-account');
  if (!account) return;
  if (!account.contains(e.target)) closeAccountMenu();
});

document.addEventListener('DOMContentLoaded', () => {
  bindOverviewClickFallback();
  let restoredUser = null;
  try {
    const u = localStorage.getItem('pos_currentUser');
    if (u) restoredUser = JSON.parse(u);
  } catch {}
  // Fallback: if role is missing, try to infer it
  if (restoredUser) {
    if (!restoredUser.role) {
      restoredUser.role = restoredUser.username === 'admin' ? 'admin' : 'user';
    }
    if (restoredUser.role) {
      const s = getState();
      s.currentUser = restoredUser;
      saveState(s);
      showApp();
    } else {
      showOverview();
    }
  } else {
    showOverview();
  }
  renderOverviewBranches();
});