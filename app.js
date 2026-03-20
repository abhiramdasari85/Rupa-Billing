// Network API (used when backend is available)
const apiNet = {
  async listCustomers() {
    const r = await fetch('/api/customers');
    return r.json();
  },
  async saveCustomer(name) {
    const r = await fetch('/api/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });
    return r.json();
  },
  async listItems() {
    const r = await fetch('/api/items');
    return r.json();
  },
  async saveItem(description, price) {
    const r = await fetch('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description, price })
    });
    return r.json();
  },
  async listInvoices() {
    const r = await fetch('/api/invoices');
    return r.json();
  },
  async getInvoice(id) {
    const r = await fetch(`/api/invoices/${id}`);
    return r.json();
  },
  async createInvoice(payload) {
    const r = await fetch('/api/invoices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return r.json();
  }
};

const $ = sel => document.querySelector(sel);
const $$ = sel => Array.from(document.querySelectorAll(sel));

function formatMoney(n) {
  return Number(n).toFixed(2);
}

function setToday(input) {
  const d = new Date();
  const s = d.toISOString().slice(0, 10);
  input.value = s;
}

// Local "database" using localStorage for Masters (customers, items) and Invoices
const LS_KEYS = {
  customers: 'billing_customers',
  items: 'billing_items',
  invoices: 'billing_invoices',
  invoiceSeq: 'billing_invoice_seq',
  invoiceSeqMonth: 'billing_invoice_seq_month',
  operators: 'billing_operators',
  materialTypes: 'billing_material_types',
  persons: 'billing_persons',
  dealers: 'billing_dealers',
  itemEntries: 'billing_item_entries',
  publicCustomers: 'billing_public_customers',
  publicItems: 'billing_public_items',
  publicOperators: 'billing_public_operators',
  payments: 'billing_payments'
};

const SEC_KEYS = {
  adminPwd: 'billing_admin_pwd'
};

// --- Firebase / Cloud Sync Configuration ---
// Note: Users should replace this with their own Firebase config from Google Cloud Console.
const firebaseConfig = {
  apiKey: "REPLACE_WITH_YOUR_API_KEY",
  authDomain: "REPLACE_WITH_YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "REPLACE_WITH_YOUR_PROJECT_ID",
  storageBucket: "REPLACE_WITH_YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "REPLACE_WITH_YOUR_SENDER_ID",
  appId: "REPLACE_WITH_YOUR_APP_ID"
};

let dbCloud = null;
let currentUser = null;
let isSyncing = false;

function initCloudSync() {
  if (typeof firebase === 'undefined' || firebaseConfig.apiKey.startsWith('REPLACE_')) {
    console.log('Cloud Sync not configured.');
    return;
  }
  
  firebase.initializeApp(firebaseConfig);
  const auth = firebase.auth();
  dbCloud = firebase.firestore();

  const googleProvider = new firebase.auth.GoogleAuthProvider();

  const loginBtn = $('#google-login');
  const logoutBtn = $('#google-logout');
  const statusEl = $('#cloud-status');

  if (loginBtn) {
    loginBtn.addEventListener('click', () => {
      auth.signInWithPopup(googleProvider).catch(err => {
        alert('Login failed: ' + err.message);
      });
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener('click', () => {
      auth.signOut();
    });
  }

  auth.onAuthStateChanged(user => {
    currentUser = user;
    if (user) {
      if (loginBtn) loginBtn.style.display = 'none';
      if (logoutBtn) logoutBtn.style.display = 'inline-block';
      if (statusEl) statusEl.textContent = `Status: Synced as ${user.email}`;
      startRealtimeSync();
    } else {
      if (loginBtn) loginBtn.style.display = 'inline-block';
      if (logoutBtn) logoutBtn.style.display = 'none';
      if (statusEl) statusEl.textContent = 'Status: Offline (Local Only)';
    }
  });
}

async function cloudWrite(key, data) {
  if (!dbCloud || !currentUser) return;
  try {
    isSyncing = true;
    await dbCloud.collection('users').doc(currentUser.uid).collection('data').doc(key).set({
      content: JSON.stringify(data),
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    });
  } catch (err) {
    console.error('Cloud write failed:', err);
  } finally {
    isSyncing = false;
  }
}

function startRealtimeSync() {
  if (!dbCloud || !currentUser) return;
  
  // Listen to all keys in real-time
  Object.values(LS_KEYS).forEach(key => {
    dbCloud.collection('users').doc(currentUser.uid).collection('data').doc(key)
      .onSnapshot(doc => {
        if (isSyncing) return; // Ignore our own writes
        if (doc.exists) {
          const data = JSON.parse(doc.data().content);
          const local = lsRead(key, null);
          if (JSON.stringify(local) !== JSON.stringify(data)) {
            console.log(`Cloud sync update for ${key}`);
            lsWriteLocalOnly(key, data);
            // Trigger UI updates based on key
            refreshUIForKey(key);
          }
        }
      });
  });
}

function lsWriteLocalOnly(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function refreshUIForKey(key) {
  if (key === LS_KEYS.customers || key === LS_KEYS.items || key === LS_KEYS.operators) {
    refreshMasters();
    loadCustomerReport();
  } else if (key === LS_KEYS.invoices) {
    if (typeof loadInvoices === 'function') loadInvoices();
  } else if (key === LS_KEYS.payments) {
    if (typeof loadPayments === 'function') loadPayments();
  } else if (key === LS_KEYS.itemEntries) {
    if (typeof generateItemsReport === 'function') generateItemsReport();
  }
}

function lsRead(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const val = JSON.parse(raw);
    return Array.isArray(val) ? val : fallback;
  } catch {
    return fallback;
  }
}
function lsWrite(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    // Also write to cloud if available
    cloudWrite(key, value);
  } catch {}
}

function b64e(buf){const b=new Uint8Array(buf);let s='';for(let i=0;i<b.length;i++)s+=String.fromCharCode(b[i]);return btoa(s)}
function b64d(str){const s=atob(str);const b=new Uint8Array(s.length);for(let i=0;i<s.length;i++)b[i]=s.charCodeAt(i);return b.buffer}
async function deriveKey(p){
  const raw = new TextEncoder().encode(String(p||''));
  const digest = await crypto.subtle.digest('SHA-256', raw);
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt','decrypt']);
}
function sessionKey(){const k=window.__cryptoKey;const ex=window.__cryptoKeyExpires||0;return k&&Date.now()<ex?k:null}
async function ensureKey(){const k=sessionKey();if(k)return k;alert('Unlock Masters to proceed');return null}
async function encWriteArr(key,arr){const k=sessionKey();if(!k){lsWrite(key,arr);return}const iv=crypto.getRandomValues(new Uint8Array(12));const data=new TextEncoder().encode(JSON.stringify(arr));const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},k,data);const payload={iv:b64e(iv),ct:b64e(ct)};try{localStorage.setItem(key,JSON.stringify(payload))}catch{}}
async function encReadArr(key,fallback){try{const raw=localStorage.getItem(key);if(!raw)return fallback;const obj=JSON.parse(raw);if(obj&&obj.iv&&obj.ct){const k=sessionKey();if(!k)return fallback;const iv=new Uint8Array(b64d(obj.iv));const ct=b64d(obj.ct);const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv},k,ct);const text=new TextDecoder().decode(pt);const arr=JSON.parse(text);return Array.isArray(arr)?arr:fallback}const val=obj;return Array.isArray(val)?val:fallback}catch{return fallback}}
const localMasters = {
  async getCustomers(){
    const arr=lsRead(LS_KEYS.customers,[]);arr.sort((a,b)=>a.name.localeCompare(b.name));return arr
  },
  async saveCustomer(name){
    const arr=lsRead(LS_KEYS.customers,[]);const n=name.trim();let rec=arr.find(c=>c.name===n);if(!rec){rec={id:Date.now(),name:n};arr.push(rec)}arr.sort((a,b)=>a.name.localeCompare(b.name));lsWrite(LS_KEYS.customers,arr);lsWrite(LS_KEYS.publicCustomers,arr);return rec
  },
  async renameCustomer(oldName,newName){
    const arr=lsRead(LS_KEYS.customers,[]);const o=String(oldName||'').trim();const n=String(newName||'').trim();if(!o||!n||o===n)return null;if(arr.some(c=>c.name===n))return null;const idx=arr.findIndex(c=>c.name===o);if(idx===-1)return null;arr[idx].name=n;arr.sort((a,b)=>a.name.localeCompare(b.name));lsWrite(LS_KEYS.customers,arr);lsWrite(LS_KEYS.publicCustomers,arr);return arr[idx]
  },
  async removeCustomer(name){
    const arr=lsRead(LS_KEYS.customers,[]);const n=String(name||'').trim();const next=arr.filter(c=>c.name!==n);lsWrite(LS_KEYS.customers,next);lsWrite(LS_KEYS.publicCustomers,next);return true
  },
  async getItems(){
    const arr=await encReadArr(LS_KEYS.items,[]);arr.sort((a,b)=>a.description.localeCompare(b.description));return arr
  },
  async saveItem(description,price){
    const arr=await encReadArr(LS_KEYS.items,[]);const d=description.trim();const p=Number(price);let rec=arr.find(i=>i.description===d);if(rec){rec.price=p}else{rec={id:Date.now(),description:d,price:p};arr.push(rec)}arr.sort((a,b)=>a.description.localeCompare(b.description));await encWriteArr(LS_KEYS.items,arr);lsWrite(LS_KEYS.publicItems,arr);return rec
  },
  async renameItem(oldDesc,newDesc){
    const arr=await encReadArr(LS_KEYS.items,[]);const o=String(oldDesc||'').trim();const n=String(newDesc||'').trim();if(!o||!n||o===n)return null;if(arr.some(i=>i.description===n))return null;const idx=arr.findIndex(i=>i.description===o);if(idx===-1)return null;arr[idx].description=n;arr.sort((a,b)=>a.description.localeCompare(b.description));await encWriteArr(LS_KEYS.items,arr);lsWrite(LS_KEYS.publicItems,arr);return arr[idx]
  },
  async removeItem(desc){
    const arr=await encReadArr(LS_KEYS.items,[]);const d=String(desc||'').trim();const next=arr.filter(i=>i.description!==d);await encWriteArr(LS_KEYS.items,next);lsWrite(LS_KEYS.publicItems,next);return true
  },
  async getOperators(){
    const arr=await encReadArr(LS_KEYS.operators,[]);arr.sort((a,b)=>a.name.localeCompare(b.name));return arr
  },
  async saveOperator(name){
    const arr=await encReadArr(LS_KEYS.operators,[]);const n=String(name||'').trim();if(!n)return null;let rec=arr.find(o=>o.name===n);if(!rec){rec={id:Date.now(),name:n};arr.push(rec)}arr.sort((a,b)=>a.name.localeCompare(b.name));await encWriteArr(LS_KEYS.operators,arr);lsWrite(LS_KEYS.publicOperators,arr);return rec
  },
  async renameOperator(oldName,newName){
    const arr=await encReadArr(LS_KEYS.operators,[]);const o=String(oldName||'').trim();const n=String(newName||'').trim();if(!o||!n||o===n)return null;if(arr.some(x=>x.name===n))return null;const idx=arr.findIndex(x=>x.name===o);if(idx===-1)return null;arr[idx].name=n;arr.sort((a,b)=>a.name.localeCompare(b.name));await encWriteArr(LS_KEYS.operators,arr);lsWrite(LS_KEYS.publicOperators,arr);return arr[idx]
  },
  async removeOperator(name){
    const arr=await encReadArr(LS_KEYS.operators,[]);const n=String(name||'').trim();const next=arr.filter(x=>x.name!==n);await encWriteArr(LS_KEYS.operators,next);lsWrite(LS_KEYS.publicOperators,next);return true
  }
};

const localInvoices = {
  nextEstimationId(dateStr) {
    const d = dateStr ? new Date(dateStr) : new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yy = String(d.getFullYear() % 100).padStart(2, '0');
    const monthKey = String(d.getFullYear()) + mm;
    let seq = Number(localStorage.getItem(LS_KEYS.invoiceSeq) || '0');
    const storedMonth = localStorage.getItem(LS_KEYS.invoiceSeqMonth) || '';
    if (storedMonth !== monthKey) {
      seq = 0;
    }
    seq += 1;
    localStorage.setItem(LS_KEYS.invoiceSeq, String(seq));
    localStorage.setItem(LS_KEYS.invoiceSeqMonth, monthKey);
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mi = String(now.getMinutes()).padStart(2, '0');
    const serial = String(seq).padStart(4, '0');
    return `${dd}${mm}${yy}-S${serial}-${hh}${mi}`;
  },
  list() {
    const arr = lsRead(LS_KEYS.invoices, []);
    arr.sort((a, b) => {
      const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
      const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
      if (tb !== ta) return tb - ta;
      const ai = typeof a.id === 'number' ? a.id : 0;
      const bi = typeof b.id === 'number' ? b.id : 0;
      return bi - ai;
    });
    return arr;
  },
  get(id) {
    const arr = lsRead(LS_KEYS.invoices, []);
    return arr.find(i => i.id === id) || null;
  },
  save({ customerName, date, lines, paymentMode }) {
    const id = this.nextEstimationId(date);
    const createdAt = new Date().toISOString();
    let total = 0;
    const computed = lines.map(ln => {
      const price = Number(ln.price);
      const quantity = Number(ln.quantity);
      const amount = +(price * quantity).toFixed(2);
      total += amount;
      return {
        description: String(ln.description || '').trim(),
        price: +price.toFixed(2),
        quantity,
        amount
      };
    });
    total = +total.toFixed(2);
    const inv = { id, date, customerName, paymentMode: paymentMode || 'Cash', total, lines: computed, createdAt, partyType: arguments[0].partyType || 'Customer', operatorName: arguments[0].operatorName || '' };
    const arr = lsRead(LS_KEYS.invoices, []);
    arr.push(inv);
    lsWrite(LS_KEYS.invoices, arr);
    return inv;
  },
  update(id, { customerName, date, lines, paymentMode, partyType }) {
    const arr = lsRead(LS_KEYS.invoices, []);
    const idx = arr.findIndex(i => i.id === id);
    if (idx === -1) return null;
    let total = 0;
    const computed = lines.map(ln => {
      const price = Number(ln.price);
      const quantity = Number(ln.quantity);
      const amount = +(price * quantity).toFixed(2);
      total += amount;
      return {
        description: String(ln.description || '').trim(),
        price: +price.toFixed(2),
        quantity,
        amount
      };
    });
    total = +total.toFixed(2);
    const pm = paymentMode || arr[idx].paymentMode || 'Cash';
    arr[idx] = { id, date, customerName, paymentMode: pm, total, lines: computed, createdAt: arr[idx].createdAt || new Date().toISOString(), partyType: partyType || arr[idx].partyType || 'Customer', operatorName: arguments[1].operatorName || arr[idx].operatorName || '' };
    lsWrite(LS_KEYS.invoices, arr);
    return arr[idx];
  },
  remove(id) {
    const arr = lsRead(LS_KEYS.invoices, []);
    const next = arr.filter(i => i.id !== id);
    lsWrite(LS_KEYS.invoices, next);
    return true;
  }
};

const localPayments = {
  list() {
    const arr = lsRead(LS_KEYS.payments, []);
    arr.sort((a, b) => {
      const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
      const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
      if (tb !== ta) return tb - ta;
      const ai = typeof a.id === 'number' ? a.id : 0;
      const bi = typeof b.id === 'number' ? b.id : 0;
      return bi - ai;
    });
    return arr;
  },
  save({ customerName, date, paymentMode, amount, operatorName, notes }) {
    const id = Date.now();
    const createdAt = new Date().toISOString();
    const rec = { id, date, customerName, paymentMode, amount: +Number(amount).toFixed(2), operatorName, notes: String(notes || '').trim(), createdAt };
    const arr = lsRead(LS_KEYS.payments, []);
    arr.push(rec);
    lsWrite(LS_KEYS.payments, arr);
    return rec;
  },
  remove(id) {
    const arr = lsRead(LS_KEYS.payments, []);
    const next = arr.filter(p => p.id !== id);
    lsWrite(LS_KEYS.payments, next);
    return true;
  }
};

// Masters API that writes locally and optionally syncs to backend when reachable
const masters = {
  async listCustomers() {
    return localMasters.getCustomers();
  },
  async saveCustomer(name) {
    const rec = await localMasters.saveCustomer(name);
    // best-effort backend sync
    try { await apiNet.saveCustomer(name); } catch {}
    return rec;
  },
  async listItems() {
    return localMasters.getItems();
  },
  async saveItem(description, price) {
    await ensureKey();
    const rec = await localMasters.saveItem(description, price);
    // best-effort backend sync
    try { await apiNet.saveItem(description, price); } catch {}
    return rec;
  },
  async removeCustomer(name){
    return localMasters.removeCustomer(name);
  },
  async removeItem(description){
    await ensureKey();
    return localMasters.removeItem(description);
  },
  async listOperators() {
    return localMasters.getOperators();
  },
  async saveOperator(name) {
    await ensureKey();
    return localMasters.saveOperator(name);
  },
  async renameOperator(oldName,newName){
    await ensureKey();
    return localMasters.renameOperator(oldName,newName);
  },
  async removeOperator(name){
    await ensureKey();
    return localMasters.removeOperator(name);
  },
  // Optional one-shot sync pull from backend → local
  async syncFromBackend() {
    try {
      const [bc, bi] = await Promise.all([apiNet.listCustomers(), apiNet.listItems()]);
      if (Array.isArray(bc)) {
        bc.forEach(c => localMasters.saveCustomer(c.name));
      }
      if (Array.isArray(bi)) {
        bi.forEach(i => localMasters.saveItem(i.description, i.price));
      }
    } catch {
      // ignore if backend is not available
    }
  }
};

async function refreshMasters() {
  function isEncrypted(raw){try{const obj=JSON.parse(raw||'null');return !!(obj&&obj.iv&&obj.ct)}catch{return false}}
  const encC = isEncrypted(localStorage.getItem(LS_KEYS.customers));
  const encI = isEncrypted(localStorage.getItem(LS_KEYS.items));
  const encO = isEncrypted(localStorage.getItem(LS_KEYS.operators));
  const locked = !sessionKey() && (encC || encI || encO);
  const [customers, items] = await Promise.all([masters.listCustomers(), masters.listItems()]);
  // Customer list view
  const clist = $('#customer-list');
  clist.innerHTML = '';
  const customersForUI = locked ? [] : customers;
  customersForUI.forEach(c => {
    const li = document.createElement('li');
    li.innerHTML = `<span>${c.name}</span> <button class="small edit-cust">Edit</button> <button class="small del-cust">Delete</button>`;
    li.querySelector('.edit-cust').addEventListener('click', async () => {
      const next = prompt('Edit customer name', c.name);
      if (!next) return;
      const renamed = await localMasters.renameCustomer(c.name, next);
      if (!renamed) return;
      try { await apiNet.saveCustomer(renamed.name); } catch {}
      await refreshMasters();
    });
    li.querySelector('.del-cust').addEventListener('click', async () => {
      const ok = confirm(`Delete customer ${c.name}?`);
      if (!ok) return;
      await masters.removeCustomer(c.name);
      await refreshMasters();
    });
    clist.appendChild(li);
  });
  // Items list view
  const ilist = $('#item-list');
  ilist.innerHTML = '';
  const itemsForUI = locked ? [] : items;
  itemsForUI.forEach(i => {
    const li = document.createElement('li');
    li.innerHTML = `<span>${i.description} — ${formatMoney(i.price)}</span> <button class="small edit-item">Edit</button> <button class="small del-item">Delete</button>`;
    li.querySelector('.edit-item').addEventListener('click', async () => {
      const next = prompt('Edit item name', i.description);
      if (!next) return;
      if (!await ensureKey()) return;
      const renamed = await localMasters.renameItem(i.description, next);
      if (!renamed) return;
      try { await apiNet.saveItem(renamed.description, i.price); } catch {}
      await refreshMasters();
    });
    li.querySelector('.del-item').addEventListener('click', async () => {
      const ok = confirm(`Delete item ${i.description}?`);
      if (!ok) return;
      if (!await ensureKey()) return;
      await masters.removeItem(i.description);
      await refreshMasters();
    });
    ilist.appendChild(li);
  });
  // Populate selects
  const custList = $('#cust-datalist');
  if (custList) {
    if (locked && customers.length === 0) {
      const snap = lsRead(LS_KEYS.publicCustomers, []);
      custList.innerHTML = snap.map(c => `<option value="${c.name}"></option>`).join('');
    } else {
      custList.innerHTML = customers.map(c => `<option value="${c.name}"></option>`).join('');
    }
  }
  const invCustSel = document.getElementById('inv-customer');
  if (invCustSel) {
    const curType = document.getElementById('inv-type') ? document.getElementById('inv-type').value : 'Customer';
    if (curType === 'Partner') {
      if (locked && customers.length === 0) {
        const snapC = lsRead(LS_KEYS.publicCustomers, []);
        invCustSel.innerHTML = ['<option value="">Select Customer</option>'].concat(
          snapC.map(c => `<option value="${c.name}">${c.name}</option>`)
        ).join('');
      } else {
        invCustSel.innerHTML = ['<option value="">Select Customer</option>'].concat(
          customers.map(c => `<option value="${c.name}">${c.name}</option>`)
        ).join('');
      }
      invCustSel.removeAttribute('disabled');
    } else {
      invCustSel.innerHTML = ['<option value="">Walk-In</option>'].join('');
      invCustSel.removeAttribute('disabled');
    }
  }
  const itemSel = $('#line-item');
  if (locked && items.length === 0) {
    const snapI = lsRead(LS_KEYS.publicItems, []);
    itemSel.innerHTML = snapI.map(i => `<option data-price="${i.price}" value="${i.description}">${i.description}</option>`).join('');
  } else {
    itemSel.innerHTML = items.map(i => `<option data-price="${i.price}" value="${i.description}">${i.description}</option>`).join('');
    if (itemSel) itemSel.removeAttribute('disabled');
  }
  // Set price field to selected item price
  const selected = itemSel.options[itemSel.selectedIndex];
  $('#line-price').value = selected ? selected.dataset.price : 0;
  // Operators select
  const ops = await masters.listOperators();
  // Operators list view
  const olist = document.getElementById('operator-list');
  if (olist) {
    olist.innerHTML = '';
    ops.forEach(o => {
      const li = document.createElement('li');
      li.innerHTML = `<span>${o.name}</span> <button class="small edit-op">Edit</button> <button class="small del-op">Delete</button>`;
      li.querySelector('.edit-op').addEventListener('click', async () => {
        const next = prompt('Edit operator name', o.name);
        if (!next) return;
        if (!await ensureKey()) return;
        const renamed = await masters.renameOperator(o.name, next);
        if (!renamed) return;
        await refreshMasters();
      });
      li.querySelector('.del-op').addEventListener('click', async () => {
        const ok = confirm(`Delete operator ${o.name}?`);
        if (!ok) return;
        if (!await ensureKey()) return;
        await masters.removeOperator(o.name);
        await refreshMasters();
      });
      olist.appendChild(li);
    });
  }
  const opSel = document.getElementById('inv-operator');
  if (opSel) {
    if (locked && ops.length === 0) {
      const snapO = lsRead(LS_KEYS.publicOperators, []);
      opSel.innerHTML = ['<option value="">Select Operator</option>'].concat(
        snapO.map(o => `<option value="${o.name}">${o.name}</option>`)
      ).join('');
    } else {
      opSel.innerHTML = ['<option value="">Select Operator</option>'].concat(
        ops.map(o => `<option value="${o.name}">${o.name}</option>`)
      ).join('');
    }
  }
  const payCustSel = document.getElementById('pay-customer');
  if (payCustSel) {
    payCustSel.innerHTML = ['<option value="">Select Customer</option>'].concat(
      customers.map(c => `<option value="${c.name}">${c.name}</option>`)
    ).join('');
  }
  const payOpSel = document.getElementById('pay-operator');
  if (payOpSel) {
    if (locked && ops.length === 0) {
      const snapO = lsRead(LS_KEYS.publicOperators, []);
      payOpSel.innerHTML = ['<option value="">Select Operator</option>'].concat(
        snapO.map(o => `<option value="${o.name}">${o.name}</option>`)
      ).join('');
    } else {
      payOpSel.innerHTML = ['<option value="">Select Operator</option>'].concat(
        ops.map(o => `<option value="${o.name}">${o.name}</option>`)
      ).join('');
    }
  }
  const ieOpSel = document.getElementById('ie-operator');
  if (ieOpSel) {
    if (locked && ops.length === 0) {
      const snapO = lsRead(LS_KEYS.publicOperators, []);
      ieOpSel.innerHTML = ['<option value="">Select Operator</option>'].concat(
        snapO.map(o => `<option value="${o.name}">${o.name}</option>`)
      ).join('');
    } else {
      ieOpSel.innerHTML = ['<option value="">Select Operator</option>'].concat(
        ops.map(o => `<option value="${o.name}">${o.name}</option>`)
      ).join('');
    }
  }
  const crCustSel = document.getElementById('cr-customer');
  if (crCustSel) {
    crCustSel.innerHTML = ['<option value="">All Customers</option>', '<option value="Walk-In">Walk-In</option>']
      .concat(customers.map(c => `<option value="${c.name}">${c.name}</option>`)).join('');
  }
  const txCustSel = document.getElementById('tx-customer');
  if (txCustSel) {
    txCustSel.innerHTML = ['<option value="">All</option>']
      .concat(customers.map(c => `<option value="${c.name}">${c.name}</option>`)).join('');
  }
  const crOpSel = document.getElementById('cr-operator');
  if (crOpSel) {
    crOpSel.innerHTML = ['<option value="">All Operators</option>'].concat(
      ops.map(o => `<option value="${o.name}">${o.name}</option>`)
    ).join('');
  }
  const txOpSel = document.getElementById('tx-operator');
  if (txOpSel) {
    txOpSel.innerHTML = ['<option value="">All</option>'].concat(
      ops.map(o => `<option value="${o.name}">${o.name}</option>`)
    ).join('');
  }
}

function setupTabs() {
  function activateTab(tab) {
    $$('.tab').forEach(s => s.classList.remove('active'));
    const el = $('#' + tab);
    if (el) el.classList.add('active');
    if (tab === 'invoices') loadInvoices();
    if (tab === 'cust-report') loadCustomerReport();
    if (tab === 'item-usage') loadItemUsageFilters();
    if (tab === 'items-report') { setupItemsEntry(); generateItemsReport(); manageItemsEntryLists(); }
    if (tab === 'stock-statement') { generateStockStatement(); }
    if (tab === 'tx-report') { setToday($('#tx-date')); generateTxReport(); }
    if (tab === 'payments') { setToday($('#pay-date')); loadPayments(); }
    const selector = $('#tab-selector');
    if (selector) selector.value = tab;
    if (tab) location.hash = `tab=${tab}`;
  }
  window.__activateTab = activateTab;
  const buttons = $$('.tab-btn');
  if (buttons.length) {
    buttons.forEach(btn => {
      btn.addEventListener('click', () => {
        buttons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        window.__activateTab(btn.dataset.tab);
      });
    });
    buttons[0].classList.add('active');
  }
  const selector = $('#tab-selector');
  if (selector) {
    const onSel = () => window.__activateTab(selector.value);
    selector.addEventListener('change', onSel);
    selector.addEventListener('input', onSel);
    selector.value = 'invoice';
  }
  function syncFromHash() {
    const h = location.hash || '';
    const m = h.match(/tab=([a-z\-]+)/i);
    const t = m ? m[1] : null;
    window.__activateTab(t || 'invoice');
  }
  window.addEventListener('hashchange', syncFromHash);
  syncFromHash();
}

function setupMasters() {
  $('#customer-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#customer-name').value.trim();
    if (!name) return;
    await masters.saveCustomer(name);
    $('#customer-name').value = '';
    await refreshMasters();
  });
  $('#item-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const desc = $('#item-desc').value.trim();
    const price = Number($('#item-price').value);
    if (!desc || !Number.isFinite(price) || price < 0) return;
    if (!await ensureKey()) return;
    await masters.saveItem(desc, price);
    $('#item-desc').value = '';
    $('#item-price').value = '';
    await refreshMasters();
  });
  const pwdForm = document.getElementById('pwd-form');
  const pwdStatus = document.getElementById('pwd-status');
  if (pwdStatus) {
    pwdStatus.textContent = getAdminPwdHash() ? 'Password is set' : 'No password set';
  }
  if (pwdForm) {
    pwdForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const p1 = document.getElementById('pwd1') ? document.getElementById('pwd1').value : '';
      const p2 = document.getElementById('pwd2') ? document.getElementById('pwd2').value : '';
      if (!p1 || p1 !== p2) {
        if (pwdStatus) pwdStatus.textContent = 'Passwords do not match';
        return;
      }
      const hadPwd = !!getAdminPwdHash();
      let cust = [], items = [], ops = [];
      if (hadPwd) {
        if (!await ensureKey()) {
          if (pwdStatus) pwdStatus.textContent = 'Unlock Masters with current password first';
          return;
        }
        cust = await localMasters.getCustomers();
        items = await localMasters.getItems();
        ops = await localMasters.getOperators();
      }
      await setAdminPassword(p1);
      const newKey = await deriveKey(p1);
      window.__cryptoKey = newKey;
      window.__cryptoKeyExpires = Date.now() + 15 * 60 * 1000;
      if (hadPwd) {
        lsWrite(LS_KEYS.customers, cust);
        await encWriteArr(LS_KEYS.items, items);
        await encWriteArr(LS_KEYS.operators, ops);
        lsWrite(LS_KEYS.publicCustomers, cust);
        lsWrite(LS_KEYS.publicItems, items);
        lsWrite(LS_KEYS.publicOperators, ops);
        if (pwdStatus) pwdStatus.textContent = 'Password updated and data re-encrypted';
      } else {
        if (pwdStatus) pwdStatus.textContent = 'Password set';
      }
      if (document.getElementById('pwd1')) document.getElementById('pwd1').value = '';
      if (document.getElementById('pwd2')) document.getElementById('pwd2').value = '';
    });
  }
  const unlockBtn = document.getElementById('unlock-btn');
  const unlockStatus = document.getElementById('unlock-status');
  if (unlockBtn) {
    unlockBtn.addEventListener('click', async () => {
      const input = document.getElementById('unlock-pwd');
      const pwd = input ? input.value : '';
      if (!pwd) {
        if (unlockStatus) unlockStatus.textContent = 'Enter password to unlock';
        return;
      }
      const has = getAdminPwdHash();
      if (!has) {
        await setAdminPassword(pwd);
      } else {
        const ok = await verifyAdminPassword(pwd);
        if (!ok) {
          if (unlockStatus) unlockStatus.textContent = 'Incorrect password';
          return;
        }
      }
      const key = await deriveKey(pwd);
      window.__cryptoKey = key;
      window.__cryptoKeyExpires = Date.now() + 15 * 60 * 1000;
      try {
        const [custSnap, itemSnap, opSnap] = await Promise.all([
          localMasters.getCustomers(),
          localMasters.getItems(),
          localMasters.getOperators()
        ]);
        lsWrite(LS_KEYS.publicCustomers, custSnap);
        lsWrite(LS_KEYS.publicItems, itemSnap);
        lsWrite(LS_KEYS.publicOperators, opSnap);
      } catch {}
      if (unlockStatus) unlockStatus.textContent = 'Masters unlocked';
      if (input) input.value = '';
      await refreshMasters();
    });
  }
  const opForm = document.getElementById('operator-form');
  if (opForm) {
    opForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const nameInput = document.getElementById('operator-name');
      const name = nameInput ? nameInput.value.trim() : '';
      if (!name) return;
      if (!await ensureKey()) return;
      await masters.saveOperator(name);
      if (nameInput) nameInput.value = '';
      await refreshMasters();
    });
  }
}

function setupInvoice() {
  setToday($('#inv-date'));
  function updateCustomerBalance() {
    const typeEl = document.getElementById('inv-type');
    const custEl = document.getElementById('inv-customer');
    const outEl = document.getElementById('cust-balance');
    if (!typeEl || !custEl || !outEl) return;
    const type = typeEl.value || 'Customer';
    const name = custEl.value || '';
    if (type !== 'Partner' || !name) {
      outEl.textContent = '0.00';
      return;
    }
    const credit = localInvoices.list()
      .filter(inv => inv.customerName === name && (inv.paymentMode || 'Cash') === 'Credit')
      .reduce((s, inv) => s + Number(inv.total), 0);
    const paid = (typeof localPayments !== 'undefined' ? localPayments.list() : [])
      .filter(p => p.customerName === name)
      .reduce((s, p) => s + Number(p.amount), 0);
    const bal = +(credit - paid).toFixed(2);
    outEl.textContent = formatMoney(bal);
  }
  window.__updateCustomerBalance = updateCustomerBalance;
  function applyPricingMode() {
    const type = document.getElementById('inv-type') ? document.getElementById('inv-type').value : 'Customer';
    const priceInput = document.getElementById('line-price');
    const sel = document.getElementById('line-item') ? document.getElementById('line-item').options[document.getElementById('line-item').selectedIndex] : null;
    const itemPrice = sel ? sel.dataset.price : 0;
    const invCustSel = document.getElementById('inv-customer');
    (async () => {
      if (!invCustSel) return;
      if (type === 'Partner') {
        let arr = await masters.listCustomers();
        const isEnc = (raw)=>{try{const obj=JSON.parse(raw||'null');return !!(obj&&obj.iv&&obj.ct)}catch{return false}};
        const locked = !sessionKey() && isEnc(localStorage.getItem(LS_KEYS.customers));
        if (locked && (!arr || arr.length===0)) {
          arr = lsRead(LS_KEYS.publicCustomers, []);
        }
        const opts = ['<option value="">Select Customer</option>']
          .concat((arr||[]).map(c => `<option value="${c.name}">${c.name}</option>`))
          .concat('<option value="__add__">+ Add new customer…</option>');
        invCustSel.innerHTML = opts.join('');
        invCustSel.removeAttribute('disabled');
        setTimeout(updateCustomerBalance, 0);
      } else {
        invCustSel.innerHTML = ['<option value="">Walk-In</option>'].join('');
        invCustSel.removeAttribute('disabled');
        setTimeout(updateCustomerBalance, 0);
      }
    })();
    if (type === 'Partner') {
      if (priceInput) {
        priceInput.value = itemPrice;
        priceInput.setAttribute('readonly', 'true');
      }
    } else {
      if (priceInput) {
        priceInput.removeAttribute('readonly');
        if (!priceInput.value) priceInput.value = itemPrice;
      }
    }
  }
  $('#line-item').addEventListener('change', () => {
    const sel = $('#line-item').options[$('#line-item').selectedIndex];
    $('#line-price').value = sel ? sel.dataset.price : 0;
    applyPricingMode();
  });
  const typeSel = document.getElementById('inv-type');
  if (typeSel) typeSel.addEventListener('change', applyPricingMode);
  const custSel = document.getElementById('inv-customer');
  if (custSel) custSel.addEventListener('change', async () => {
    if (custSel.value === '__add__') {
      const next = prompt('Enter new customer name');
      if (!next) { custSel.value = ''; return; }
      try { await masters.saveCustomer(next); } catch {}
      await refreshMasters();
      applyPricingMode();
      const list = await masters.listCustomers();
      if (!list.some(c => c.name === next)) {
        alert('Unlock Masters to add customers.');
        custSel.value = '';
      } else {
        custSel.value = next;
      }
      updateCustomerBalance();
      return;
    }
    updateCustomerBalance();
  });
  const linesTBody = $('#lines-table tbody');
  function recalcTotal() {
    let t = 0;
    $$('#lines-table tbody tr').forEach(tr => {
      t += Number(tr.dataset.amount);
    });
    $('#total-cell').textContent = formatMoney(t);
  }
  $('#add-line').addEventListener('click', () => {
    const desc = $('#line-item').value;
    const price = Number($('#line-price').value);
    const qty = Number($('#line-qty').value);
    if (!desc || !Number.isFinite(price) || price < 0 || !Number.isInteger(qty) || qty <= 0) return;
    const amount = +(price * qty).toFixed(2);
    const tr = document.createElement('tr');
    tr.dataset.amount = String(amount);
    tr.innerHTML = `
      <td>${desc}</td>
      <td class="num">${formatMoney(price)}</td>
      <td class="num">${qty}</td>
      <td class="num">${formatMoney(amount)}</td>
      <td><button class="remove">Remove</button></td>
    `;
    tr.querySelector('.remove').addEventListener('click', () => {
      tr.remove();
      recalcTotal();
    });
    linesTBody.appendChild(tr);
    recalcTotal();
  });
  let editingInvoiceId = null;
  function fillEditorFromInvoice(inv) {
    $('#inv-date').value = inv.date;
    $('#inv-customer').value = inv.customerName;
    if (document.getElementById('inv-payment')) {
      document.getElementById('inv-payment').value = inv.paymentMode || 'Cash';
    }
    if (document.getElementById('inv-type')) {
      document.getElementById('inv-type').value = inv.partyType || 'Customer';
      setTimeout(applyPricingMode, 0);
    }
    if (document.getElementById('inv-operator')) {
      document.getElementById('inv-operator').value = inv.operatorName || '';
    }
    linesTBody.innerHTML = '';
    inv.lines.forEach(ln => {
      const amount = +(Number(ln.price) * Number(ln.quantity)).toFixed(2);
      const tr = document.createElement('tr');
      tr.dataset.amount = String(amount);
      tr.innerHTML = `
        <td>${ln.description}</td>
        <td class="num">${formatMoney(ln.price)}</td>
        <td class="num">${ln.quantity}</td>
        <td class="num">${formatMoney(amount)}</td>
        <td><button class="remove">Remove</button></td>
      `;
      tr.querySelector('.remove').addEventListener('click', () => {
        tr.remove();
        recalcTotal();
      });
      linesTBody.appendChild(tr);
    });
    recalcTotal();
    editingInvoiceId = inv.id;
    $('#save-invoice').textContent = 'Update Estimation';
    $('#cancel-edit').hidden = false;
    $('#edit-banner').hidden = false;
    $('#edit-banner').textContent = `Editing estimation #${inv.id}`;
  }
  function clearEditorState() {
    editingInvoiceId = null;
    $('#save-invoice').textContent = 'Save Estimation';
    $('#cancel-edit').hidden = true;
    $('#edit-banner').hidden = true;
    $('#edit-banner').textContent = '';
  }
  $('#cancel-edit').addEventListener('click', () => {
    clearEditorState();
    $('#lines-table tbody').innerHTML = '';
    $('#total-cell').textContent = '0.00';
  });
  $('#save-invoice').addEventListener('click', async () => {
    const date = $('#inv-date').value || new Date().toISOString().slice(0, 10);
    let customerName = $('#inv-customer').value;
    const paymentMode = $('#inv-payment') ? $('#inv-payment').value : 'Cash';
    const partyType = document.getElementById('inv-type') ? document.getElementById('inv-type').value : 'Customer';
    
    if (!customerName && partyType === 'Customer') customerName = 'Walk-In';

    const operatorName = document.getElementById('inv-operator') ? document.getElementById('inv-operator').value : '';
    const lines = $$('#lines-table tbody tr').map(tr => {
      const tds = tr.querySelectorAll('td');
      return {
        description: tds[0].textContent,
        price: Number(tds[1].textContent),
        quantity: Number(tds[2].textContent)
      };
    });
    if (!customerName || lines.length === 0 || !paymentMode || !operatorName) {
      $('#save-status').textContent = !customerName
        ? 'Customer is required.'
        : !paymentMode
          ? 'Payment Mode is required.'
          : !operatorName
            ? 'Operator is required.'
            : 'Add at least one line.';
      return;
    }
    const existing = await masters.listCustomers();
    if (customerName !== 'Walk-In' && !existing.some(c => c.name === customerName)) {
      await masters.saveCustomer(customerName);
      await refreshMasters();
    }
    const saved = editingInvoiceId
      ? localInvoices.update(editingInvoiceId, { customerName, date, lines, paymentMode, partyType, operatorName })
      : localInvoices.save({ customerName, date, lines, paymentMode, partyType, operatorName });
    // best-effort backend sync (ignore errors)
    try { await apiNet.createInvoice({ customerName, date, lines, paymentMode, partyType, operatorName }); } catch {}
    if (saved && saved.id) {
      $('#save-status').textContent = editingInvoiceId ? `Estimation #${saved.id} updated.` : `Estimation #${saved.id} saved locally.`;
      $('#lines-table tbody').innerHTML = '';
      $('#total-cell').textContent = '0.00';
      clearEditorState();
      const sel = document.getElementById('tab-selector');
      if (sel) sel.value = 'invoices';
      if (window.__activateTab) window.__activateTab('invoices');
      await loadInvoices();
    } else {
      $('#save-status').textContent = 'Failed to save invoice.';
    }
  });
  window.__editInvoiceFromDetail = invId => {
    const inv = localInvoices.get(invId);
    if (!inv) return;
    const sel = document.getElementById('tab-selector');
    if (sel) sel.value = 'invoice';
    if (window.__activateTab) window.__activateTab('invoice');
    fillEditorFromInvoice(inv);
  };
}

async function loadInvoices() {
  const list = localInvoices.list();
  const tbody = $('#invoices-table tbody');
  tbody.innerHTML = '';
  let grand = 0;
  list.forEach(inv => {
    grand += Number(inv.total);
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${inv.id}</td>
      <td>${inv.date}</td>
      <td>${inv.customerName}</td>
      <td>${inv.paymentMode || 'Cash'}</td>
      <td class="num">${formatMoney(inv.total)}</td>
      <td class="actions">
        <button class="view">View</button>
        <button class="edit">Edit</button>
        <button class="print">Print</button>
        <button class="delete">Delete</button>
      </td>
    `;
    tr.querySelector('.view').addEventListener('click', () => {
      const d = localInvoices.get(inv.id);
      if (!d) return;
      $('#invoice-detail').hidden = false;
      $('#invoice-header').textContent = `#${d.id} — ${d.date} — ${d.customerName} — ${d.paymentMode || 'Cash'} — ${d.operatorName ? 'Operator ' + d.operatorName + ' — ' : ''}Total ${formatMoney(d.total)}`;
      const linesEl = $('#invoice-lines');
      linesEl.innerHTML = '';
      d.lines.forEach(ln => {
        const trl = document.createElement('tr');
        trl.innerHTML = `
          <td>${ln.description}</td>
          <td class="num">${formatMoney(ln.price)}</td>
          <td class="num">${ln.quantity}</td>
          <td class="num">${formatMoney(ln.amount)}</td>
        `;
        linesEl.appendChild(trl);
      });
      const editBtn = $('#detail-edit');
      const delBtn = $('#detail-delete');
      const printBtn = $('#detail-print');
      if (editBtn) editBtn.onclick = () => window.__editInvoiceFromDetail(inv.id);
      if (delBtn) delBtn.onclick = async () => {
        const okPwd = await confirmDeleteWithPassword();
        if (!okPwd) return;
        const ok = confirm(`Delete invoice #${inv.id}?`);
        if (!ok) return;
        localInvoices.remove(inv.id);
        await loadInvoices();
        $('#invoice-detail').hidden = true;
      };
      if (printBtn) printBtn.onclick = () => {
        window.print();
      };
    });
    tr.querySelector('.edit').addEventListener('click', () => window.__editInvoiceFromDetail(inv.id));
    tr.querySelector('.delete').addEventListener('click', async () => {
      const okPwd = await confirmDeleteWithPassword();
      if (!okPwd) return;
      const ok = confirm(`Delete estimation #${inv.id}?`);
      if (!ok) return;
      localInvoices.remove(inv.id);
      await loadInvoices();
      $('#invoice-detail').hidden = true;
    });
    tr.querySelector('.print').addEventListener('click', () => {
      tr.querySelector('.view').click();
      setTimeout(() => window.print(), 50);
    });
    tbody.appendChild(tr);
  });
  const countEl = $('#invoices-count');
  const totalEl = $('#invoices-grand-total');
  if (countEl) countEl.textContent = `${list.length} estimations`;
  if (totalEl) totalEl.textContent = `Total: ${formatMoney(grand)}`;
}

function normalizeDate(s) {
  return (s || '').slice(0, 10);
}
function inRange(dateStr, fromStr, toStr) {
  const d = normalizeDate(dateStr);
  const f = normalizeDate(fromStr) || '0000-01-01';
  const t = normalizeDate(toStr) || '9999-12-31';
  return d >= f && d <= t;
}

async function hashText(s) {
  const enc = new TextEncoder();
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(s));
  const view = new DataView(buf);
  let hex = '';
  for (let i = 0; i < view.byteLength; i++) {
    const v = view.getUint8(i).toString(16).padStart(2, '0');
    hex += v;
  }
  return hex;
}
function getAdminPwdHash() {
  return localStorage.getItem(SEC_KEYS.adminPwd) || '';
}
async function setAdminPassword(plain) {
  const hash = await hashText(plain);
  localStorage.setItem(SEC_KEYS.adminPwd, hash);
}
async function verifyAdminPassword(plain) {
  const stored = getAdminPwdHash();
  if (!stored) return false;
  const h = await hashText(plain);
  return h === stored;
}
async function confirmDeleteWithPassword() {
  const stored = getAdminPwdHash();
  if (!stored) {
    alert('Set delete password in Masters → Security before deleting.');
    return false;
  }
  const input = prompt('Enter delete password');
  if (input == null) return false;
  const ok = await verifyAdminPassword(input);
  if (!ok) {
    alert('Incorrect password');
    return false;
  }
  return true;
}

async function loadCustomerReport() {
  const itemGrp = document.getElementById('cr-item-group');
  if (itemGrp) {
    let items = await masters.listItems();
    const isEnc = (raw)=>{try{const obj=JSON.parse(raw||'null');return !!(obj&&obj.iv&&obj.ct)}catch{return false}};
    const locked = !sessionKey() && isEnc(localStorage.getItem(LS_KEYS.items));
    if (locked && (!items || items.length===0)) items = lsRead(LS_KEYS.publicItems, []);
    itemGrp.innerHTML = (items||[]).map(i => `
      <label style="display:flex;align-items:center;gap:6px;white-space:nowrap;">
        <input type="checkbox" class="cr-item" value="${i.description}" />
        <span>${i.description}</span>
      </label>
    `).join('');
  }
}

function generateCustomerReport() {
  const name = $('#cr-customer') ? $('#cr-customer').value : '';
  const from = $('#cr-from') ? $('#cr-from').value : '';
  const to = $('#cr-to') ? $('#cr-to').value : '';
  const op = $('#cr-operator') ? $('#cr-operator').value : '';
  const selectedItems = Array.from(document.querySelectorAll('.cr-item:checked')).map(el => el.value);
  
  const allInvoices = localInvoices.list().filter(inv => {
    const invCust = inv.customerName || 'Walk-In';
    const matchesName = !name || invCust === name || (name === 'Walk-In' && invCust === 'Walk-In');
    const matchesItems = !selectedItems.length || (inv.lines || []).some(ln => selectedItems.includes(ln.description));
    const matchesOp = !op || inv.operatorName === op;
    return matchesName && matchesItems && matchesOp;
  });
  const allPayments = (typeof localPayments !== 'undefined' ? localPayments.list() : []).filter(p => {
    const payCust = p.customerName || 'Walk-In';
    const matchesName = !name || payCust === name || (name === 'Walk-In' && payCust === 'Walk-In');
    const matchesOp = !op || p.operatorName === op;
    return matchesName && matchesOp;
  });

  // Combine into a single ledger
  const rows = [];
  allInvoices.forEach(inv => {
    rows.push({
      date: inv.date,
      no: inv.id,
      customer: inv.customerName,
      desc: (inv.lines || []).map(ln => ln.description).join(' + '),
      op: inv.operatorName || '',
      mode: inv.paymentMode || 'Cash',
      amount: Number(inv.total),
      paid: 0,
      isCredit: (inv.paymentMode || 'Cash') === 'Credit',
      type: 'inv'
    });
  });
  allPayments.forEach(p => {
    rows.push({
      date: p.date,
      no: p.id,
      customer: p.customerName,
      desc: 'Payment In' + (p.notes ? ': ' + p.notes : ''),
      op: p.operatorName || '',
      mode: p.paymentMode || 'Cash',
      amount: 0,
      paid: Number(p.amount),
      isCredit: false,
      type: 'pay'
    });
  });

  // Sort by date, then by type (inv before pay on same date), then by id
  rows.sort((a, b) => {
    const d = a.date.localeCompare(b.date);
    if (d !== 0) return d;
    if (a.type !== b.type) return a.type === 'inv' ? -1 : 1;
    return String(a.no).localeCompare(String(b.no));
  });

  const tbody = document.querySelector('#cr-table tbody');
  if (!tbody) return;
  tbody.innerHTML = '';

  let totalEstimations = 0;
  let totalPaid = 0;
  let runningBalance = 0;

  rows.forEach(r => {
    // We only count inRange rows for display, but balance might need pre-range rows?
    // Let's just filter display rows for now as requested.
    if (!inRange(r.date, from, to)) return;

    if (r.isCredit) runningBalance += r.amount;
    runningBalance -= r.paid;

    if (r.type === 'inv') totalEstimations += r.amount;
    if (r.type === 'pay') totalPaid += r.paid;

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${r.date}</td>
      <td>${r.no}</td>
      <td>${r.customer}</td>
      <td>${r.desc}</td>
      <td>${r.op}</td>
      <td>${r.mode}</td>
      <td class="num">${r.amount > 0 ? formatMoney(r.amount) : '-'}</td>
      <td class="num">${r.paid > 0 ? formatMoney(r.paid) : '-'}</td>
      <td class="num">${formatMoney(runningBalance)}</td>
    `;
    tbody.appendChild(tr);
  });

  const countEl = $('#cr-count');
  const totalEl = $('#cr-total');
  if (countEl) countEl.textContent = `${rows.filter(r => inRange(r.date, from, to)).length} entries`;
  if (totalEl) totalEl.textContent = `Total Estimations: ${formatMoney(totalEstimations)} | Total Paid: ${formatMoney(totalPaid)} | Balance: ${formatMoney(runningBalance)}`;
}

function exportCustomerReportCSV() {
  const name = $('#cr-customer') ? $('#cr-customer').value : '';
  const from = $('#cr-from') ? $('#cr-from').value : '';
  const to = $('#cr-to') ? $('#cr-to').value : '';
  const op = $('#cr-operator') ? $('#cr-operator').value : '';
  const selectedItems = Array.from(document.querySelectorAll('.cr-item:checked')).map(el => el.value);
  
  const allInvoices = localInvoices.list().filter(inv => {
    const invCust = inv.customerName || 'Walk-In';
    const matchesName = !name || invCust === name || (name === 'Walk-In' && invCust === 'Walk-In');
    const matchesItems = !selectedItems.length || (inv.lines || []).some(ln => selectedItems.includes(ln.description));
    const matchesOp = !op || inv.operatorName === op;
    return matchesName && matchesItems && matchesOp;
  });
  const allPayments = (typeof localPayments !== 'undefined' ? localPayments.list() : []).filter(p => {
    const payCust = p.customerName || 'Walk-In';
    const matchesName = !name || payCust === name || (name === 'Walk-In' && payCust === 'Walk-In');
    const matchesOp = !op || p.operatorName === op;
    return matchesName && matchesOp;
  });

  const rows = [];
  allInvoices.forEach(inv => {
    rows.push({
      date: inv.date,
      no: inv.id,
      customer: inv.customerName,
      desc: (inv.lines || []).map(ln => ln.description).join(' + '),
      op: inv.operatorName || '',
      mode: inv.paymentMode || 'Cash',
      amount: Number(inv.total),
      paid: 0,
      isCredit: (inv.paymentMode || 'Cash') === 'Credit',
      type: 'inv'
    });
  });
  allPayments.forEach(p => {
    rows.push({
      date: p.date,
      no: p.id,
      customer: p.customerName,
      desc: 'Payment In' + (p.notes ? ': ' + p.notes : ''),
      op: p.operatorName || '',
      mode: p.paymentMode || 'Cash',
      amount: 0,
      paid: Number(p.amount),
      isCredit: false,
      type: 'pay'
    });
  });

  rows.sort((a, b) => {
    const d = a.date.localeCompare(b.date);
    if (d !== 0) return d;
    if (a.type !== b.type) return a.type === 'inv' ? -1 : 1;
    return String(a.no).localeCompare(String(b.no));
  });

  const header = ['Date', 'No', 'Customer', 'Item/Notes', 'Operator', 'Mode', 'Amount', 'Paid', 'Balance'];
  let runningBalance = 0;
  const csvRows = [];

  rows.forEach(r => {
    if (r.isCredit) runningBalance += r.amount;
    runningBalance -= r.paid;

    if (inRange(r.date, from, to)) {
      csvRows.push([
        r.date,
        r.no,
        r.customer,
        r.desc,
        r.op,
        r.mode,
        r.amount.toFixed(2),
        r.paid.toFixed(2),
        runningBalance.toFixed(2)
      ]);
    }
  });

  const fn = `customer_ledger_${name || 'all'}_${normalizeDate(from)}_${normalizeDate(to)}.csv`;
  downloadCSV(fn, header, csvRows);
}
function generateItemsReport() {
  const list = localItemEntries.list();
  const tbody = document.querySelector('#ir-table tbody');
  if (!tbody) return;
  tbody.innerHTML = '';
  let totalQty = 0;
  list.forEach(r => {
    totalQty += Number(r.qty);
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${r.date || ''}</td>
      <td>${r.time || ''}</td>
      <td>${r.dealer || ''}</td>
      <td>${r.material || ''}</td>
      <td class="num">${r.qty}</td>
      <td>${r.person || ''}</td>
      <td>${r.operatorName || ''}</td>
      <td>
        <button class="small edit">Edit</button>
        <button class="small delete">Delete</button>
      </td>
    `;
    tr.querySelector('.edit').addEventListener('click', () => {
      const nd = prompt('Date (YYYY-MM-DD)', r.date || '');
      const nt = prompt('Time (HH:MM)', r.time || '');
      const ndealer = prompt('Dealer', r.dealer || '');
      const nmat = prompt('Material', r.material || '');
      const nqtyStr = prompt('Quantity', String(r.qty || ''));
      const nperson = prompt('Person', r.person || '');
      const nop = prompt('Operator', r.operatorName || '');
      const nqty = Number(nqtyStr);
      if (!nmat || !Number.isFinite(nqty) || nqty <= 0) return;
      localItemEntries.update(r.id, { date: nd || r.date, time: nt || r.time, dealer: ndealer || '', material: nmat, qty: nqty, person: nperson || '', operatorName: nop || '' });
      generateItemsReport();
      manageItemsEntryLists();
    });
    tr.querySelector('.delete').addEventListener('click', () => {
      const ok = confirm('Delete this entry?');
      if (!ok) return;
      localItemEntries.remove(r.id);
      generateItemsReport();
      manageItemsEntryLists();
    });
    tbody.appendChild(tr);
  });
  const trTotal = document.createElement('tr');
  trTotal.innerHTML = `
    <td colspan="4"><strong>Total</strong></td>
    <td class="num"><strong>${totalQty}</strong></td>
    <td colspan="3"></td>
  `;
  tbody.appendChild(trTotal);
}

function exportItemsReportCSV() {
  const list = localItemEntries.list();
  const header = ['Date', 'Time', 'Dealer', 'Material', 'Qty', 'Person', 'Operator'];
  const rows = list.map(r => [r.date || '', r.time || '', r.dealer || '', r.material || '', r.qty, r.person || '', r.operatorName || '']);
  const fn = `items_entries_all.csv`;
  downloadCSV(fn, header, rows);
}

async function generateStockStatement() {
  const items = await masters.listItems();
  const stockInList = localItemEntries.list();
  const invoices = localInvoices.list();

  const stockInMap = new Map();
  stockInList.forEach(entry => {
    const mat = entry.material || 'Unknown';
    stockInMap.set(mat, (stockInMap.get(mat) || 0) + Number(entry.qty));
  });

  const stockUsedMap = new Map();
  invoices.forEach(inv => {
    (inv.lines || []).forEach(line => {
      const desc = line.description || 'Unknown';
      stockUsedMap.set(desc, (stockUsedMap.get(desc) || 0) + Number(line.quantity));
    });
  });

  // Get all unique item names from masters, stockInMap, and stockUsedMap
  const allItemNames = new Set([
    ...items.map(i => i.description),
    ...stockInMap.keys(),
    ...stockUsedMap.keys()
  ]);

  const tbody = document.querySelector('#ss-table tbody');
  if (!tbody) return;
  tbody.innerHTML = '';

  const statementData = Array.from(allItemNames).map(name => {
    const sin = stockInMap.get(name) || 0;
    const sout = stockUsedMap.get(name) || 0;
    return {
      name,
      in: sin,
      out: sout,
      rem: sin - sout
    };
  }).sort((a, b) => a.name.localeCompare(b.name));

  statementData.forEach(row => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${row.name}</td>
      <td class="num">${row.in}</td>
      <td class="num">${row.out}</td>
      <td class="num">${row.rem}</td>
    `;
    tbody.appendChild(tr);
  });
}

function exportStockStatementCSV() {
  // We can't easily call generateStockStatement to get data since it's async and updates UI
  // Better to just recalculate for CSV
  (async () => {
    const items = await masters.listItems();
    const stockInList = localItemEntries.list();
    const invoices = localInvoices.list();

    const stockInMap = new Map();
    stockInList.forEach(entry => {
      const mat = entry.material || 'Unknown';
      stockInMap.set(mat, (stockInMap.get(mat) || 0) + Number(entry.qty));
    });

    const stockUsedMap = new Map();
    invoices.forEach(inv => {
      (inv.lines || []).forEach(line => {
        const desc = line.description || 'Unknown';
        stockUsedMap.set(desc, (stockUsedMap.get(desc) || 0) + Number(line.quantity));
      });
    });

    const allItemNames = new Set([
      ...items.map(i => i.description),
      ...stockInMap.keys(),
      ...stockUsedMap.keys()
    ]);

    const header = ['Item Description', 'Stock In', 'Stock Used', 'Remaining Stock'];
    const rows = Array.from(allItemNames).map(name => {
      const sin = stockInMap.get(name) || 0;
      const sout = stockUsedMap.get(name) || 0;
      return [name, sin, sout, sin - sout];
    }).sort((a, b) => a[0].localeCompare(b[0]));

    downloadCSV('stock_statement.csv', header, rows);
  })();
}

async function loadItemUsageFilters() {
  const customers = await masters.listCustomers();
  const sel = $('#iu-customer');
  if (sel) {
    const opts = ['<option value="">All Customers</option>', '<option value="Walk-In">Walk-In</option>']
      .concat(customers.map(c => `<option value="${c.name}">${c.name}</option>`));
    sel.innerHTML = opts.join('');
  }
}

function generateItemUsageReport() {
  const name = $('#iu-customer') ? $('#iu-customer').value : '';
  const from = $('#iu-from') ? $('#iu-from').value : '';
  const to = $('#iu-to') ? $('#iu-to').value : '';
  
  const allInvoices = localInvoices.list().filter(inv => {
    const invCust = inv.customerName || 'Walk-In';
    const matchesName = !name || invCust === name || (name === 'Walk-In' && invCust === 'Walk-In');
    const matchesDate = inRange(inv.date, from, to);
    return matchesName && matchesDate;
  });

  const usageMap = new Map();
  allInvoices.forEach(inv => {
    (inv.lines || []).forEach(line => {
      const desc = line.description || 'Unknown';
      const qty = Number(line.quantity) || 0;
      usageMap.set(desc, (usageMap.get(desc) || 0) + qty);
    });
  });

  const tbody = document.querySelector('#iu-table tbody');
  if (!tbody) return;
  tbody.innerHTML = '';

  const sortedUsage = Array.from(usageMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  sortedUsage.forEach(([desc, qty]) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${desc}</td>
      <td class="num">${qty}</td>
    `;
    tbody.appendChild(tr);
  });
}

function exportItemUsageCSV() {
  const name = $('#iu-customer') ? $('#iu-customer').value : '';
  const from = $('#iu-from') ? $('#iu-from').value : '';
  const to = $('#iu-to') ? $('#iu-to').value : '';
  
  const allInvoices = localInvoices.list().filter(inv => {
    const invCust = inv.customerName || 'Walk-In';
    const matchesName = !name || invCust === name || (name === 'Walk-In' && invCust === 'Walk-In');
    const matchesDate = inRange(inv.date, from, to);
    return matchesName && matchesDate;
  });

  const usageMap = new Map();
  allInvoices.forEach(inv => {
    (inv.lines || []).forEach(line => {
      const desc = line.description || 'Unknown';
      const qty = Number(line.quantity) || 0;
      usageMap.set(desc, (usageMap.get(desc) || 0) + qty);
    });
  });

  const header = ['Item Description', 'Total Quantity Used'];
  const rows = Array.from(usageMap.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([desc, qty]) => [desc, qty]);
  const fn = `item_usage_${name || 'all'}_${normalizeDate(from)}_${normalizeDate(to)}.csv`;
  downloadCSV(fn, header, rows);
}

const localItemEntries = {
  list() {
    const arr = lsRead(LS_KEYS.itemEntries, []);
    arr.sort((a, b) => {
      const ta = Date.parse(`${a.date}T${a.time||'00:00'}`) || 0;
      const tb = Date.parse(`${b.date}T${b.time||'00:00'}`) || 0;
      return tb - ta;
    });
    return arr;
  },
  save({ date, time, dealer, material, qty, person }) {
    const arr = lsRead(LS_KEYS.itemEntries, []);
    const rec = { id: Date.now(), date, time, dealer, material, qty: Number(qty), person };
    arr.push(rec);
    lsWrite(LS_KEYS.itemEntries, arr);
    return rec;
  },
  update(id, fields) {
    const arr = lsRead(LS_KEYS.itemEntries, []);
    const idx = arr.findIndex(r => r.id === id);
    if (idx === -1) return null;
    arr[idx] = { ...arr[idx], ...fields, qty: Number(fields.qty ?? arr[idx].qty) };
    lsWrite(LS_KEYS.itemEntries, arr);
    return arr[idx];
  },
  remove(id) {
    const arr = lsRead(LS_KEYS.itemEntries, []);
    const next = arr.filter(r => r.id !== id);
    lsWrite(LS_KEYS.itemEntries, next);
    return true;
  }
};
const materialDb = {
  list() {
    const arr = lsRead(LS_KEYS.materialTypes, []);
    arr.sort((a, b) => String(a || '').localeCompare(String(b || '')));
    return arr;
  },
  save(name) {
    const n = String(name || '').trim();
    if (!n) return null;
    const arr = lsRead(LS_KEYS.materialTypes, []);
    if (!arr.includes(n)) arr.push(n);
    arr.sort((a, b) => a.localeCompare(b));
    lsWrite(LS_KEYS.materialTypes, arr);
    return n;
  },
  remove(name) {
    const n = String(name || '').trim();
    const arr = lsRead(LS_KEYS.materialTypes, []);
    const next = arr.filter(x => x !== n);
    lsWrite(LS_KEYS.materialTypes, next);
    return true;
  }
};
const personsDb = {
  list() {
    const arr = lsRead(LS_KEYS.persons, []);
    arr.sort((a, b) => String(a || '').localeCompare(String(b || '')));
    return arr;
  },
  save(name) {
    const n = String(name || '').trim();
    if (!n) return null;
    const arr = lsRead(LS_KEYS.persons, []);
    if (!arr.includes(n)) arr.push(n);
    arr.sort((a, b) => a.localeCompare(b));
    lsWrite(LS_KEYS.persons, arr);
    return n;
  },
  remove(name) {
    const n = String(name || '').trim();
    const arr = lsRead(LS_KEYS.persons, []);
    const next = arr.filter(x => x !== n);
    lsWrite(LS_KEYS.persons, next);
    return true;
  }
};
const dealersDb = {
  list() {
    const arr = lsRead(LS_KEYS.dealers, []);
    arr.sort((a, b) => String(a || '').localeCompare(String(b || '')));
    return arr;
  },
  save(name) {
    const n = String(name || '').trim();
    if (!n) return null;
    const arr = lsRead(LS_KEYS.dealers, []);
    if (!arr.includes(n)) arr.push(n);
    arr.sort((a, b) => a.localeCompare(b));
    lsWrite(LS_KEYS.dealers, arr);
    return n;
  },
  remove(name) {
    const n = String(name || '').trim();
    const arr = lsRead(LS_KEYS.dealers, []);
    const next = arr.filter(x => x !== n);
    lsWrite(LS_KEYS.dealers, next);
    return true;
  }
};
function setupItemsEntry() {
  const d = document.getElementById('ie-date');
  if (d) setToday(d);
  const t = document.getElementById('ie-time');
  if (t) {
    const now = new Date();
    t.value = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
  }
  const mat = document.getElementById('ie-material');
  if (mat) {
    const list = materialDb.list();
    mat.innerHTML = ['<option value="">Select Material</option>']
      .concat(list.map(n => `<option value="${n}">${n}</option>`))
      .concat('<option value="__add__">+ Add new material…</option>')
      .join('');
    mat.addEventListener('change', () => {
      if (mat.value === '__add__') {
        const next = prompt('Enter new material type');
        if (!next) { mat.value = ''; return; }
        const saved = materialDb.save(next);
        const latest = materialDb.list();
        mat.innerHTML = ['<option value="">Select Material</option>']
          .concat(latest.map(n => `<option value="${n}">${n}</option>`))
          .concat('<option value="__add__">+ Add new material…</option>')
          .join('');
        mat.value = saved || '';
      }
    });
  }
  const per = document.getElementById('ie-person');
  if (per) {
    const list = personsDb.list();
    per.innerHTML = ['<option value="">Select Person</option>']
      .concat(list.map(n => `<option value="${n}">${n}</option>`))
      .concat('<option value="__add__">+ Add new person…</option>')
      .join('');
    per.addEventListener('change', () => {
      if (per.value === '__add__') {
        const next = prompt('Enter person name');
        if (!next) { per.value = ''; return; }
        const saved = personsDb.save(next);
        const latest = personsDb.list();
        per.innerHTML = ['<option value="">Select Person</option>']
          .concat(latest.map(n => `<option value="${n}">${n}</option>`))
          .concat('<option value="__add__">+ Add new person…</option>')
          .join('');
        per.value = saved || '';
      }
    });
  }
  const dealerSel = document.getElementById('ie-dealer');
  if (dealerSel) {
    const list = dealersDb.list();
    dealerSel.innerHTML = ['<option value="">Select Dealer</option>']
      .concat(list.map(n => `<option value="${n}">${n}</option>`))
      .concat('<option value="__add__">+ Add new dealer…</option>')
      .join('');
    dealerSel.addEventListener('change', () => {
      if (dealerSel.value === '__add__') {
        const next = prompt('Enter dealer name');
        if (!next) { dealerSel.value = ''; return; }
        const saved = dealersDb.save(next);
        const latest = dealersDb.list();
        dealerSel.innerHTML = ['<option value="">Select Dealer</option>']
          .concat(latest.map(n => `<option value="${n}">${n}</option>`))
          .concat('<option value="__add__">+ Add new dealer…</option>')
          .join('');
        dealerSel.value = saved || '';
      }
    });
  }
  const btn = document.getElementById('ie-save');
  if (btn) btn.addEventListener('click', () => {
    let date = document.getElementById('ie-date') ? document.getElementById('ie-date').value : '';
    let time = document.getElementById('ie-time') ? document.getElementById('ie-time').value : '';
    const dealer = document.getElementById('ie-dealer') ? document.getElementById('ie-dealer').value : '';
    const material = document.getElementById('ie-material') ? document.getElementById('ie-material').value : '';
    const qty = Number(document.getElementById('ie-qty') ? document.getElementById('ie-qty').value : '0');
    const person = document.getElementById('ie-person') ? document.getElementById('ie-person').value : '';
    const operatorName = document.getElementById('ie-operator') ? document.getElementById('ie-operator').value : '';
    if (!material || !Number.isFinite(qty) || qty <= 0) return;
    if (!date) date = new Date().toISOString().slice(0,10);
    if (!time) {
      const now = new Date();
      time = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
    }
    localItemEntries.save({ date, time, dealer, material, qty, person, operatorName });
    // no datalist maintenance; dealer stored in dealersDb
    if (document.getElementById('ie-qty')) document.getElementById('ie-qty').value = '';
    generateItemsReport();
  });
}
function loadItemEntries() {
  const tbody = document.querySelector('#ie-table tbody');
  if (!tbody) return;
  tbody.innerHTML = '';
  localItemEntries.list().forEach(r => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${r.date || ''}</td>
      <td>${r.time || ''}</td>
      <td>${r.dealer || ''}</td>
      <td>${r.material || ''}</td>
      <td class="num">${r.qty}</td>
      <td>${r.person || ''}</td>
      <td><button class="delete">Delete</button></td>
    `;
    tr.querySelector('.delete').addEventListener('click', () => {
      const ok = confirm('Delete this entry?');
      if (!ok) return;
      localItemEntries.remove(r.id);
      loadItemEntries();
    });
    tbody.appendChild(tr);
  });
}
function manageItemsEntryLists() {
  const ml = document.getElementById('ie-material-list');
  if (ml) {
    ml.innerHTML = '';
    materialDb.list().forEach(n => {
      const li = document.createElement('li');
      li.innerHTML = `<span>${n}</span> <button class="small edit">Edit</button> <button class="small del">Delete</button>`;
      li.querySelector('.edit').addEventListener('click', () => {
        const next = prompt('Edit material type', n);
        if (!next || next === n) return;
        materialDb.remove(n);
        const saved = materialDb.save(next);
        const all = lsRead(LS_KEYS.itemEntries, []);
        all.forEach(r => { if (r.material === n) r.material = saved; });
        lsWrite(LS_KEYS.itemEntries, all);
        setupItemsEntry();
        loadItemEntries();
        manageItemsEntryLists();
      });
      li.querySelector('.del').addEventListener('click', () => {
        const ok = confirm(`Delete material type ${n}?`);
        if (!ok) return;
        materialDb.remove(n);
        setupItemsEntry();
        manageItemsEntryLists();
      });
      ml.appendChild(li);
    });
    const addBtn = document.getElementById('ie-material-add');
    if (addBtn && !addBtn.__bound) {
      addBtn.__bound = true;
      addBtn.addEventListener('click', () => {
        const next = prompt('New material type');
        if (!next) return;
        materialDb.save(next);
        setupItemsEntry();
        manageItemsEntryLists();
      });
    }
  }
  const pl = document.getElementById('ie-person-list');
  if (pl) {
    pl.innerHTML = '';
    personsDb.list().forEach(n => {
      const li = document.createElement('li');
      li.innerHTML = `<span>${n}</span> <button class="small edit">Edit</button> <button class="small del">Delete</button>`;
      li.querySelector('.edit').addEventListener('click', () => {
        const next = prompt('Edit person', n);
        if (!next || next === n) return;
        personsDb.remove(n);
        const saved = personsDb.save(next);
        const all = lsRead(LS_KEYS.itemEntries, []);
        all.forEach(r => { if (r.person === n) r.person = saved; });
        lsWrite(LS_KEYS.itemEntries, all);
        setupItemsEntry();
        loadItemEntries();
        manageItemsEntryLists();
      });
      li.querySelector('.del').addEventListener('click', () => {
        const ok = confirm(`Delete person ${n}?`);
        if (!ok) return;
        personsDb.remove(n);
        setupItemsEntry();
        manageItemsEntryLists();
      });
      pl.appendChild(li);
    });
    const addBtn = document.getElementById('ie-person-add');
    if (addBtn && !addBtn.__bound) {
      addBtn.__bound = true;
      addBtn.addEventListener('click', () => {
        const next = prompt('New person');
        if (!next) return;
        personsDb.save(next);
        setupItemsEntry();
        manageItemsEntryLists();
      });
    }
  }
  const dl = document.getElementById('ie-dealer-list');
  if (dl) {
    dl.innerHTML = '';
    dealersDb.list().forEach(n => {
      const li = document.createElement('li');
      li.innerHTML = `<span>${n}</span> <button class="small edit">Edit</button> <button class="small del">Delete</button>`;
      li.querySelector('.edit').addEventListener('click', () => {
        const next = prompt('Edit dealer', n);
        if (!next || next === n) return;
        dealersDb.remove(n);
        const saved = dealersDb.save(next);
        const all = lsRead(LS_KEYS.itemEntries, []);
        all.forEach(r => { if (r.dealer === n) r.dealer = next; });
        lsWrite(LS_KEYS.itemEntries, all);
        setupItemsEntry();
        loadItemEntries();
        manageItemsEntryLists();
      });
      li.querySelector('.del').addEventListener('click', () => {
        const ok = confirm(`Delete dealer ${n}?`);
        if (!ok) return;
        dealersDb.remove(n);
        setupItemsEntry();
        loadItemEntries();
        manageItemsEntryLists();
      });
      dl.appendChild(li);
    });
    const addBtn = document.getElementById('ie-dealer-add');
    if (addBtn && !addBtn.__bound) {
      addBtn.__bound = true;
      addBtn.addEventListener('click', () => {
        const next = prompt('New dealer');
        if (!next) return;
        dealersDb.save(next);
        setupItemsEntry();
        manageItemsEntryLists();
      });
    }
  }
}
function loadExportTab() {
  const sel = document.getElementById('ex-customer');
  if (!sel) return;
  const customers = masters.listCustomers();
  Promise.resolve(customers).then(arr => {
    const opts = ['<option value="">All Customers</option>'].concat(
      arr.map(c => `<option value="${c.name}">${c.name}</option>`)
    );
    sel.innerHTML = opts.join('');
  });
}

function csvEscape(v) {
  const s = String(v ?? '');
  if (/[",\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function downloadCSV(filename, header, rows) {
  const lines = [];
  if (header && header.length) lines.push(header.map(csvEscape).join(','));
  rows.forEach(r => lines.push(r.map(csvEscape).join(',')));
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function generateExportCSV() {
  const from = document.getElementById('ex-from') ? document.getElementById('ex-from').value : '';
  const to = document.getElementById('ex-to') ? document.getElementById('ex-to').value : '';
  const name = document.getElementById('ex-customer') ? document.getElementById('ex-customer').value : '';
  const type = document.getElementById('ex-type') ? document.getElementById('ex-type').value : 'invoices';
  const invoices = localInvoices.list().filter(inv => inRange(inv.date, from, to) && (!name || inv.customerName === name));
  if (type === 'invoices') {
    const header = ['ID', 'Date', 'Customer', 'Payment', 'Total'];
    const rows = invoices.map(i => [i.id, i.date, i.customerName, i.paymentMode || 'Cash', Number(i.total).toFixed(2)]);
    const fn = `invoices_${normalizeDate(from)}_${normalizeDate(to)}.csv`;
    downloadCSV(fn, header, rows);
    return;
  }
  if (type === 'lines') {
    const header = ['InvoiceID', 'Date', 'Customer', 'Payment', 'Description', 'Price', 'Quantity', 'Amount'];
    const rows = [];
    invoices.forEach(i => {
      i.lines.forEach(ln => {
        rows.push([i.id, i.date, i.customerName, i.paymentMode || 'Cash', ln.description, Number(ln.price).toFixed(2), ln.quantity, Number(ln.amount).toFixed(2)]);
      });
    });
    const fn = `invoice_lines_${normalizeDate(from)}_${normalizeDate(to)}.csv`;
    downloadCSV(fn, header, rows);
    return;
  }
  if (type === 'items') {
    const map = new Map();
    invoices.forEach(i => {
      i.lines.forEach(ln => {
        const prev = map.get(ln.description) || { qty: 0, amount: 0 };
        prev.qty += Number(ln.quantity);
        prev.amount += Number(ln.amount);
        map.set(ln.description, prev);
      });
    });
    const header = ['Description', 'TotalQty', 'TotalAmount'];
    const rows = Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]))
      .map(([desc, agg]) => [desc, agg.qty, agg.amount.toFixed(2)]);
    const fn = `items_summary_${normalizeDate(from)}_${normalizeDate(to)}.csv`;
    downloadCSV(fn, header, rows);
    return;
  }
}

function dateStr(d) {
  return new Date(d).toISOString().slice(0, 10);
}
function rangeFor(type, anchor) {
  const dt = anchor ? new Date(anchor) : new Date();
  const y = dt.getFullYear();
  const m = dt.getMonth();
  if (type === 'daily') {
    const s = new Date(y, m, dt.getDate());
    const e = new Date(y, m, dt.getDate());
    return [dateStr(s), dateStr(e)];
  }
  if (type === 'weekly') {
    const day = dt.getDay();
    const offset = (day + 6) % 7;
    const start = new Date(dt);
    start.setDate(dt.getDate() - offset);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    return [dateStr(start), dateStr(end)];
  }
  if (type === 'monthly') {
    const start = new Date(y, m, 1);
    const end = new Date(y, m + 1, 0);
    return [dateStr(start), dateStr(end)];
  }
  if (type === 'yearly') {
    const start = new Date(y, 0, 1);
    const end = new Date(y, 11, 31);
    return [dateStr(start), dateStr(end)];
  }
  return ['0000-01-01', '9999-12-31'];
}
function generateTxReport() {
  const typeEl = document.getElementById('tx-type');
  const dateEl = document.getElementById('tx-date');
  const custEl = document.getElementById('tx-customer');
  const payEl = document.getElementById('tx-payment');
  const opEl = document.getElementById('tx-operator');
  const type = typeEl ? typeEl.value : 'daily';
  const anchor = dateEl ? dateEl.value : '';
  const [from, to] = rangeFor(type, anchor);
  const cust = custEl ? custEl.value : '';
  const pay = payEl ? payEl.value : '';
  const op = opEl ? opEl.value : '';
  const invoices = localInvoices.list().filter(inv =>
    inRange(inv.date, from, to) &&
    (!cust || inv.customerName === cust) &&
    (!pay || (inv.paymentMode || 'Cash') === pay) &&
    (!op || inv.operatorName === op)
  );
  const payments = (typeof localPayments !== 'undefined' ? localPayments.list() : []).filter(p =>
    inRange(p.date, from, to) &&
    (!cust || p.customerName === cust) &&
    (!pay || (p.paymentMode || 'Cash') === pay) &&
    (!op || p.operatorName === op)
  );
  const byPay = new Map();
  let grand = 0;
  invoices.forEach(inv => {
    const pm = inv.paymentMode || 'Cash';
    const prev = byPay.get(pm) || { count: 0, total: 0 };
    prev.count += 1;
    prev.total += Number(inv.total);
    byPay.set(pm, prev);
    grand += Number(inv.total);
  });
  const tbodySum = document.querySelector('#tx-summary tbody');
  if (tbodySum) {
    tbodySum.innerHTML = '';
    Array.from(byPay.entries()).forEach(([pm, agg]) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${pm}</td>
        <td class="num">${agg.count}</td>
        <td class="num">${formatMoney(agg.total)}</td>
      `;
      tbodySum.appendChild(tr);
    });
    const trTotal = document.createElement('tr');
    trTotal.innerHTML = `
      <td><strong>Total</strong></td>
      <td class="num">${invoices.length}</td>
      <td class="num">${formatMoney(grand)}</td>
    `;
    tbodySum.appendChild(trTotal);
  }
  const tbody = document.querySelector('#tx-table tbody');
  if (tbody) {
    tbody.innerHTML = '';
    const rows = []
      .concat(invoices.map(inv => ({
        type: 'Estimation',
        id: inv.id,
        date: inv.date,
        customerName: inv.customerName,
        item: (inv.lines || []).map(ln => ln.description).join(' + '),
        paymentMode: inv.paymentMode || 'Cash',
        amount: Number(inv.total)
      })))
      .concat(payments.map(p => ({
        type: 'Payment In',
        id: p.id,
        date: p.date,
        customerName: p.customerName,
        item: 'Payment In',
        paymentMode: p.paymentMode || 'Cash',
        amount: Number(p.amount)
      })))
      .sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
    rows.forEach(r => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${r.id}</td>
        <td>${r.date}</td>
        <td>${r.customerName}</td>
        <td>${r.item}</td>
        <td>${r.paymentMode}</td>
        <td class="num">${formatMoney(r.amount)}</td>
      `;
      tbody.appendChild(tr);
    });
  }
}

function exportTxSummaryCSV() {
  const type = document.getElementById('tx-type') ? document.getElementById('tx-type').value : 'daily';
  const anchor = document.getElementById('tx-date') ? document.getElementById('tx-date').value : '';
  const cust = document.getElementById('tx-customer') ? document.getElementById('tx-customer').value : '';
  const pay = document.getElementById('tx-payment') ? document.getElementById('tx-payment').value : '';
  const op = document.getElementById('tx-operator') ? document.getElementById('tx-operator').value : '';
  const [from, to] = rangeFor(type, anchor);
  const invoices = localInvoices.list().filter(inv =>
    inRange(inv.date, from, to) &&
    (!cust || inv.customerName === cust) &&
    (!pay || (inv.paymentMode || 'Cash') === pay) &&
    (!op || inv.operatorName === op)
  );
  const byPay = new Map();
  invoices.forEach(inv => {
    const pm = inv.paymentMode || 'Cash';
    const prev = byPay.get(pm) || { count: 0, total: 0 };
    prev.count += 1;
    prev.total += Number(inv.total);
    byPay.set(pm, prev);
  });
  const header = ['Payment', 'Count', 'Total'];
  const rows = Array.from(byPay.entries()).map(([pm, agg]) => [pm, agg.count, agg.total.toFixed(2)]);
  const fn = `tx_summary_${type}_${normalizeDate(from)}_${normalizeDate(to)}.csv`;
  downloadCSV(fn, header, rows);
}

function exportTxInvoicesCSV() {
  const type = document.getElementById('tx-type') ? document.getElementById('tx-type').value : 'daily';
  const anchor = document.getElementById('tx-date') ? document.getElementById('tx-date').value : '';
  const cust = document.getElementById('tx-customer') ? document.getElementById('tx-customer').value : '';
  const pay = document.getElementById('tx-payment') ? document.getElementById('tx-payment').value : '';
  const op = document.getElementById('tx-operator') ? document.getElementById('tx-operator').value : '';
  const [from, to] = rangeFor(type, anchor);
  const invoices = localInvoices.list().filter(inv =>
    inRange(inv.date, from, to) &&
    (!cust || inv.customerName === cust) &&
    (!pay || (inv.paymentMode || 'Cash') === pay) &&
    (!op || inv.operatorName === op)
  );
  const payments = (typeof localPayments !== 'undefined' ? localPayments.list() : []).filter(p =>
    inRange(p.date, from, to) &&
    (!cust || p.customerName === cust) &&
    (!pay || (p.paymentMode || 'Cash') === pay) &&
    (!op || p.operatorName === op)
  );
  const header = ['Type','ID','Date','Customer','Item','Payment','Amount'];
  const rows = []
    .concat(invoices.map(i => ['Estimation', i.id, i.date, i.customerName, (i.lines || []).map(ln => ln.description).join(' + '), i.paymentMode || 'Cash', Number(i.total).toFixed(2)]))
    .concat(payments.map(p => ['Payment In', p.id, p.date, p.customerName, 'Payment In', p.paymentMode || 'Cash', Number(p.amount).toFixed(2)]));
  const fn = `tx_invoices_${type}_${normalizeDate(from)}_${normalizeDate(to)}.csv`;
  downloadCSV(fn, header, rows);
}
document.addEventListener('DOMContentLoaded', async () => {
  initCloudSync();
  setupTabs();
  setupMasters();
  setupInvoice();
  setupItemsEntry();
  const exportBtn = $('#export-json');
  const importInput = $('#import-json');
  const importStatus = $('#import-status');
  if (exportBtn) {
    exportBtn.addEventListener('click', async () => {
      const data = {
        customers: await masters.listCustomers(),
        items: await masters.listItems(),
        operators: await masters.listOperators(),
        invoices: lsRead(LS_KEYS.invoices, []),
        invoiceSeq: Number(localStorage.getItem(LS_KEYS.invoiceSeq) || '0')
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'billing-backup.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    });
  }
  if (importInput) {
    importInput.addEventListener('change', async () => {
      const file = importInput.files && importInput.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const json = JSON.parse(text);
        const ok = confirm('Import will replace existing data. Continue?');
        if (!ok) return;
        if (Array.isArray(json.customers)) { lsWrite(LS_KEYS.customers, json.customers); lsWrite(LS_KEYS.publicCustomers, json.customers); }
        if (Array.isArray(json.items)) { await encWriteArr(LS_KEYS.items, json.items); lsWrite(LS_KEYS.publicItems, json.items); }
        if (Array.isArray(json.operators)) { await encWriteArr(LS_KEYS.operators, json.operators); lsWrite(LS_KEYS.publicOperators, json.operators); }
        if (Array.isArray(json.invoices)) lsWrite(LS_KEYS.invoices, json.invoices);
        if (typeof json.invoiceSeq === 'number') localStorage.setItem(LS_KEYS.invoiceSeq, String(json.invoiceSeq));
        importStatus.textContent = 'Import completed.';
        await refreshMasters();
        await loadInvoices();
      } catch (e) {
        importStatus.textContent = 'Import failed.';
      } finally {
        importInput.value = '';
      }
    });
  }
  // reports wiring
  const crGen = document.getElementById('cr-generate');
  const crPrint = document.getElementById('cr-print');
  const irGen = document.getElementById('ir-generate');
  const irPrint = document.getElementById('ir-print');
  const txGen = document.getElementById('tx-generate');
  const txPrint = document.getElementById('tx-print');
  const crExport = document.getElementById('cr-export');
  const irExport = document.getElementById('ir-export');
  const txExportSummary = document.getElementById('tx-export-summary');
  const txExportInvoices = document.getElementById('tx-export-invoices');
  if (crGen) crGen.addEventListener('click', generateCustomerReport);
  if (crPrint) crPrint.addEventListener('click', () => window.print());
  if (irGen) irGen.addEventListener('click', generateItemsReport);
  if (irPrint) irPrint.addEventListener('click', () => window.print());
  if (txGen) txGen.addEventListener('click', generateTxReport);
  if (txPrint) txPrint.addEventListener('click', () => window.print());
  if (crExport) crExport.addEventListener('click', exportCustomerReportCSV);
  if (irExport) irExport.addEventListener('click', exportItemsReportCSV);
  if (txExportSummary) txExportSummary.addEventListener('click', exportTxSummaryCSV);
  if (txExportInvoices) txExportInvoices.addEventListener('click', exportTxInvoicesCSV);
  const ssGen = document.getElementById('ss-generate');
  const ssExport = document.getElementById('ss-export');
  if (ssGen) ssGen.addEventListener('click', generateStockStatement);
  if (ssExport) ssExport.addEventListener('click', exportStockStatementCSV);
  const iuGen = document.getElementById('iu-generate');
  const iuExport = document.getElementById('iu-export');
  if (iuGen) iuGen.addEventListener('click', generateItemUsageReport);
  if (iuExport) iuExport.addEventListener('click', exportItemUsageCSV);
  const txType = document.getElementById('tx-type');
  const txDate = document.getElementById('tx-date');
  const txCust = document.getElementById('tx-customer');
  const txPay = document.getElementById('tx-payment');
  const txOp = document.getElementById('tx-operator');
  const autoGen = () => generateTxReport();
  if (txType) txType.addEventListener('change', autoGen);
  if (txDate) txDate.addEventListener('change', autoGen);
  if (txCust) txCust.addEventListener('change', autoGen);
  if (txPay) txPay.addEventListener('change', autoGen);
  if (txOp) txOp.addEventListener('change', autoGen);

  const crCust = document.getElementById('cr-customer');
  const crFrom = document.getElementById('cr-from');
  const crTo = document.getElementById('cr-to');
  const crOp = document.getElementById('cr-operator');
  const autoGenCr = () => generateCustomerReport();
  if (crCust) crCust.addEventListener('change', autoGenCr);
  if (crFrom) crFrom.addEventListener('change', autoGenCr);
  if (crTo) crTo.addEventListener('change', autoGenCr);
  if (crOp) crOp.addEventListener('change', autoGenCr);
  const paySaveBtn = document.getElementById('pay-save');
  if (paySaveBtn) {
    paySaveBtn.addEventListener('click', () => {
      const date = document.getElementById('pay-date') ? document.getElementById('pay-date').value : new Date().toISOString().slice(0, 10);
      const customerName = document.getElementById('pay-customer') ? document.getElementById('pay-customer').value : '';
      const paymentMode = document.getElementById('pay-payment') ? document.getElementById('pay-payment').value : '';
      const operatorName = document.getElementById('pay-operator') ? document.getElementById('pay-operator').value : '';
      const amount = document.getElementById('pay-amount') ? Number(document.getElementById('pay-amount').value) : 0;
      const notes = document.getElementById('pay-notes') ? document.getElementById('pay-notes').value : '';
      const statusEl = document.getElementById('pay-status');
      if (!customerName || !paymentMode || !operatorName || !Number.isFinite(amount) || amount <= 0) {
        if (statusEl) statusEl.textContent = !customerName ? 'Customer is required.' : !paymentMode ? 'Payment Mode is required.' : !operatorName ? 'Operator is required.' : 'Amount must be greater than 0.';
        return;
      }
      const saved = localPayments.save({ customerName, date, paymentMode, amount, operatorName, notes });
      if (saved && saved.id) {
        if (statusEl) statusEl.textContent = `Payment #${saved.id} saved.`;
        loadPayments();
        setTimeout(() => { if (window.__updateCustomerBalance) window.__updateCustomerBalance(); }, 50);
        if (document.getElementById('pay-amount')) document.getElementById('pay-amount').value = '';
        if (document.getElementById('pay-notes')) document.getElementById('pay-notes').value = '';
        location.hash = 'tab=payments';
        setTimeout(() => location.reload(), 50);
      } else {
        if (statusEl) statusEl.textContent = 'Failed to save payment.';
      }
    });
  }
  const paymentsTable = document.getElementById('payments-table');
  if (paymentsTable) {
    paymentsTable.addEventListener('click', (e) => {
      const t = e.target;
      if (t && t.matches && t.matches('button.delete')) {
        const id = Number(t.dataset.id || 'NaN');
        if (!Number.isInteger(id)) return;
        localPayments.remove(id);
        loadPayments();
        setTimeout(() => { if (window.__updateCustomerBalance) window.__updateCustomerBalance(); }, 50);
      }
    });
  }
  await loadCustomerReport();
  await refreshMasters();
  setToday($('#tx-date'));
  generateTxReport();
  await loadPayments();
});

async function loadPayments() {
  const tbody = document.querySelector('#payments-table tbody');
  if (!tbody) return;
  const list = localPayments.list();
  tbody.innerHTML = '';
  list.forEach(p => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${p.id}</td>
      <td>${p.date}</td>
      <td>${p.customerName}</td>
      <td>${p.paymentMode || 'Cash'}</td>
      <td>${p.operatorName || ''}</td>
      <td class="num">${formatMoney(p.amount)}</td>
      <td class="actions"><button class="delete" data-id="${p.id}">Delete</button></td>
    `;
    tbody.appendChild(tr);
  });
}
