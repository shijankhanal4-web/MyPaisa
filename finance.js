const icons = {
  dashboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></svg>',
  transactions: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7h16M4 12h16M4 17h10"/></svg>',
  accounts: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18M7 16h4"/></svg>',
  people: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="3"/><path d="M3 19c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5c2 0 3 1 3 3s-1 3-3 3M18 14c2 0 3 1.5 3 4"/></svg>',
  budgets: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 7v10M15 9.5c0-1.4-1.3-2.5-3-2.5s-3 1-3 2.5 1.3 2.5 3 2.5 3 1.1 3 2.5-1.3 2.5-3 2.5-3-1.1-3-2.5"/></svg>',
  analytics: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a8 8 0 0 0 .1-6l2-1.4-2-3.4-2.3 1A8 8 0 0 0 12 3V1H8v2.5A8 8 0 0 0 3 6l-2-1.3-2 3.5L1 9.6a8 8 0 0 0 .1 6L-1 17l2 3.4 2.3-1A8 8 0 0 0 8 21.5V24h4v-2.5a8 8 0 0 0 5-2.8l2.3 1 2-3.4z"/></svg>'
};

document.querySelectorAll('[data-icon]').forEach(el => el.innerHTML = icons[el.dataset.icon] || '');

function dateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
const today = dateKey();
let customDateStart = dateKey(new Date(new Date().getFullYear(),new Date().getMonth(),1));
let customDateEnd = today;
const defaultState = {
  profile: { name: '', email: '', phone: '' },
  settings: { baseCurrency: 'INR', dateFormat: 'DD MMM YYYY', theme: 'light', nprPerInrRate: 1.6, exchangeRates: { INR: 1, NPR: 0.625 } },
  accounts: [
    { id: 'cash', name: 'Cash', provider: '', type: 'Cash', currency: 'INR', balance: 0, color: '#35a779' },
    { id: 'sbi', name: 'SBI Bank', provider: 'State Bank of India', type: 'Bank account', currency: 'NPR', balance: 0, color: '#315cdb' },
    { id: 'prime', name: 'Prime Bank', provider: 'Prime Commercial Bank', type: 'Bank account', currency: 'NPR', balance: 0, color: '#8b79cf' }
  ],
  people: [],
  categories: ['Food', 'Groceries', 'Rent', 'Transportation', 'Shopping', 'Education', 'Healthcare', 'Personal care', 'Entertainment', 'Bills', 'Other'],
  transactions: [],
  budgets: [],
  balanceSnapshots: []
};

let initialRateSnapshotNeeded = false;
let state = loadState();
let currentView = 'home';
const supabaseConfig = window.MYPAISA_SUPABASE_CONFIG || {};
const supabaseUrl = String(supabaseConfig.url || '').trim();
const supabaseAnonKey = String(supabaseConfig.anonKey || '').trim();
const cloudConfigured = Boolean(supabaseUrl && supabaseAnonKey);
let supabaseClient = null;
let cloudUserId = null;
let cloudUserEmail = '';
let cloudSaveQueue = Promise.resolve();
let pendingCloudAccount = null;
let pendingLocalState = null;
let authMode = 'signin';

function copyDefaultState() { return JSON.parse(JSON.stringify(defaultState)); }
function normalizeState(saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return copyDefaultState();
  const loaded = { ...copyDefaultState(), ...saved };
  loaded.profile = { ...defaultState.profile, ...(saved.profile || {}) };
  loaded.settings = { ...defaultState.settings, ...(saved.settings || {}), baseCurrency: 'INR' };
  loaded.settings.exchangeRates = { ...defaultState.settings.exchangeRates, ...(saved.settings?.exchangeRates || {}) };
  loaded.accounts = Array.isArray(saved.accounts) ? saved.accounts : copyDefaultState().accounts;
  loaded.people = Array.isArray(saved.people) ? saved.people : [];
  loaded.categories = Array.isArray(saved.categories) ? saved.categories : [...defaultState.categories];
  loaded.transactions = Array.isArray(saved.transactions) ? saved.transactions : [];
  loaded.budgets = Array.isArray(saved.budgets) ? saved.budgets : [];
  loaded.balanceSnapshots = Array.isArray(saved.balanceSnapshots) ? saved.balanceSnapshots : [];
  const oldDemo = loaded.transactions.length === 5 && loaded.transactions.every(t => /^t[1-5]$/.test(t.id));
  if (oldDemo) {
    loaded.accounts = copyDefaultState().accounts;
    loaded.people = [];
    loaded.transactions = [];
    loaded.budgets = [];
    loaded.settings.exchangeRates.NPR = null;
  }
  const nprToInr = Number(loaded.settings.exchangeRates.NPR);
  if (Number.isFinite(nprToInr) && nprToInr > 0) {
    loaded.settings.nprPerInrRate = 1 / nprToInr;
  } else {
    loaded.settings.nprPerInrRate = 1.6;
    loaded.settings.exchangeRates.NPR = 1 / 1.6;
    initialRateSnapshotNeeded = true;
  }
  return loaded;
}
function loadState() {
  try {
    const saved = localStorage.getItem('mypaisa-state');
    return saved ? normalizeState(JSON.parse(saved)) : copyDefaultState();
  } catch (_) {
    return copyDefaultState();
  }
}
function userStateKey(userId) { return `mypaisa-state:${userId}`; }
function saveState() {
  const serialized = JSON.stringify(state);
  if (!cloudConfigured) {
    localStorage.setItem('mypaisa-state', serialized);
    return Promise.resolve(true);
  }
  if (!cloudUserId) return Promise.resolve(false);
  const userId = cloudUserId;
  localStorage.setItem(userStateKey(userId), serialized);
  const snapshot = JSON.parse(serialized);
  cloudSaveQueue = cloudSaveQueue.then(async () => {
    const { error } = await supabaseClient.from('finance_states').upsert(
      { user_id: userId, state: snapshot, updated_at: new Date().toISOString() },
      { onConflict: 'user_id' }
    );
    if (error) throw error;
    setDatabaseStatus('All changes synced to your private account.', false);
    return true;
  }).catch(error => {
    const message = error?.message || 'Unknown database error';
    setDatabaseStatus(`Cloud sync failed. This device has a local copy. ${message}`, true);
    toast('Could not sync to the database. Your changes remain on this device.');
    return false;
  });
  return cloudSaveQueue;
}
function money(amount, currency) {
  const symbol = currency === 'NPR' ? 'रू' : '₹';
  return `${symbol}${Number(amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function convert(amount, from) {
  if(from==='INR')return Number(amount||0);
  const rate=Number(state.settings.exchangeRates[from]);
  return Number.isFinite(rate)&&rate>0?Number(amount||0)*rate:0;
}
function baseMoney(amount) { return money(amount, 'INR'); }
function hasNprRate() { return Number.isFinite(Number(state.settings.exchangeRates.NPR))&&Number(state.settings.exchangeRates.NPR)>0; }
function nprPerInr() { return hasNprRate()?1/state.settings.exchangeRates.NPR:null; }
function formatExchangeRate(rate) { return Number(rate).toLocaleString('en-IN',{maximumFractionDigits:6}); }
function transactionInr(t, amount=t.amount) {
  const rate=t.exchangeRate!==undefined?Number(t.exchangeRate):(t.currency==='INR'?1:Number(state.settings.exchangeRates[t.currency]));
  return Number.isFinite(rate)&&rate>0?Number(amount||0)*rate:0;
}
function account(id) { return state.accounts.find(a => a.id === id); }
function person(id) { return state.people.find(p => p.id === id); }
function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c])); }
function toast(message) { const el=document.getElementById('toast'); el.textContent=message; el.classList.add('show'); setTimeout(()=>el.classList.remove('show'),2200); }

function navigate(view) {
  currentView = view;
  document.querySelectorAll('[data-view]').forEach(el => el.classList.toggle('active', el.dataset.view === view));
  const titles = { home:'Home', cash:'Cash', sbi:'SBI Bank', prime:'Prime Bank', roommates:'Roommates', transactions:'Transactions', accounts:'Accounts', people:'Roommates', budgets:'Budgets', analytics:'Analytics', settings:'Settings' };
  document.getElementById('page-title').textContent = titles[view] || 'Home';
  document.querySelector('.sidebar').classList.remove('open');
  const fn = { home:renderDashboard, cash:()=>renderAccountPage('cash'), sbi:()=>renderAccountPage('sbi'), prime:()=>renderAccountPage('prime'), roommates:renderPeople, transactions:renderTransactions, accounts:renderAccounts, people:renderPeople, budgets:renderBudgets, analytics:renderAnalytics, settings:renderSettings }[view];
  if(fn)fn();
}

function totalBalance() { return ['cash','sbi','prime'].reduce((sum,id)=>{const a=account(id);return sum+(a?convert(a.balance,a.currency):0);},0); }
function monthTransactions() { const month=today.slice(0,7); return state.transactions.filter(t=>t.date?.startsWith(month)); }
function expenseInr(t) { return transactionInr(t, t.personalAmount ?? t.amount); }
function recordBalanceSnapshot(date=today) {
  const snapshot={date,totalInr:totalBalance(),exchangeRates:{...state.settings.exchangeRates},accounts:Object.fromEntries(state.accounts.map(a=>[a.id,{balance:a.balance,currency:a.currency}]))};
  state.balanceSnapshots=state.balanceSnapshots||[];
  const index=state.balanceSnapshots.findIndex(item=>item.date===date);
  if(index>=0)state.balanceSnapshots[index]=snapshot;else state.balanceSnapshots.push(snapshot);
  state.balanceSnapshots.sort((a,b)=>a.date.localeCompare(b.date));
}
function dateWindow(range) {
  const end=new Date(`${today}T23:59:59`), start=new Date(`${today}T00:00:00`);
  if(range==='custom')return [customDateStart,customDateEnd];
  if(range==='today') return [today,today];
  if(range==='this-week') start.setDate(start.getDate()-((start.getDay()+6)%7));
  if(range==='this-month') start.setDate(1);
  if(range==='last-month'){start.setDate(1);start.setMonth(start.getMonth()-1);end.setDate(0);}
  if(range==='last-three') start.setMonth(start.getMonth()-2,1);
  if(range==='this-year') start.setMonth(0,1);
  return [dateKey(start),dateKey(end)];
}
function filteredTransactions(range='this-month', source=state.transactions) {
  const [start,end]=dateWindow(range);
  return source.filter(t=>t.date>=start&&t.date<=end);
}
function filterControl(value='this-month') {
  const [start,end]=dateWindow('this-month');
  return `<div class="date-filter"><select id="date-filter" aria-label="Filter by date"><option value="today" ${value==='today'?'selected':''}>Today</option><option value="this-week" ${value==='this-week'?'selected':''}>This week</option><option value="this-month" ${value==='this-month'?'selected':''}>This month</option><option value="last-month" ${value==='last-month'?'selected':''}>Last month</option><option value="last-three" ${value==='last-three'?'selected':''}>Last 3 months</option><option value="this-year" ${value==='this-year'?'selected':''}>This year</option><option value="custom" ${value==='custom'?'selected':''}>Custom range</option></select><span class="custom-date-fields" ${value==='custom'?'':'hidden'}><input type="date" id="filter-start" value="${customDateStart||start}" aria-label="Start date"><input type="date" id="filter-end" value="${customDateEnd||today}" aria-label="End date"></span></div>`;
}
let activeDateFilter='this-month';
function bindDateFilter(render) {
  const select=document.getElementById('date-filter'); if(!select)return;
  select.onchange=()=>{activeDateFilter=select.value;render();};
  ['filter-start','filter-end'].forEach(id=>{const el=document.getElementById(id);if(el)el.onchange=()=>{customDateStart=document.getElementById('filter-start').value;customDateEnd=document.getElementById('filter-end').value;render();};});
}
function renderDashboard() {
  const period=filteredTransactions(activeDateFilter), month=monthTransactions();
  const income=month.filter(t=>t.type==='income').reduce((sum,t)=>sum+transactionInr(t),0);
  const expenses=month.filter(t=>t.type==='expense').reduce((sum,t)=>sum+expenseInr(t),0);
  const owedTo=state.people.filter(p=>p.balance>0).reduce((sum,p)=>sum+p.balance,0);
  const owe=state.people.filter(p=>p.balance<0).reduce((sum,p)=>sum+Math.abs(p.balance),0);
  const accounts=['cash','sbi','prime'].map(id=>account(id)).filter(Boolean);
  const recent=filteredTransactions(activeDateFilter).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,6);
  const total=totalBalance();
  document.getElementById('app-content').innerHTML=`
    <div class="home-filter-row"><p class="eyebrow">Your finances at a glance · INR</p>${filterControl(activeDateFilter)}</div>
    <section class="home-balance-card">
      <div><p class="eyebrow">Total available money · INR</p><h2>${money(total,'INR')}</h2><p class="balance-subtitle">Cash + SBI + Prime Bank · Roommate balances excluded</p>${!hasNprRate()?'<button class="rate-warning" data-go="settings">Enter INR → NPR rate to include bank balances</button>':''}</div>
      <div class="balance-decoration"><span>₹</span></div>
    </section>
    <section class="home-account-grid">${accounts.map(a=>{const value=convert(a.balance,a.currency),pct=total>0?Math.max(0,value/total*100):0;return `<button class="home-account-card" data-view="${a.id==='cash'?'cash':a.id}"><span class="home-account-top"><span class="account-dot" style="background:${a.color}"></span><strong>${escapeHtml(a.name)}</strong><span>${Math.round(pct)}%</span></span><b>${money(a.balance,a.currency)}</b><small>${a.currency==='NPR'?(hasNprRate()?`≈ ${money(value,'INR')} INR · `:'INR equivalent unavailable · '):''}${a.currency} balance</small><span class="account-progress"><i style="width:${pct}%;background:${a.color}"></i></span></button>`}).join('')}</section>
    <section class="home-metric-grid">
      ${[['Income this month',income,'income'],['Personal expenses this month',expenses,'expense'],['Roommates owe you',owedTo,'owed'],['You owe roommates',owe,'owing']].map(([title,value,kind])=>`<button class="home-metric-card" data-metric="${kind}"><span>${title}</span><b>${money(value,'INR')}</b><small>View records <span>↗</span></small></button>`).join('')}
    </section>
    <section class="home-section-head"><div><p class="eyebrow">Your money, your picture</p><h2>Financial analytics</h2></div><button class="text-button" data-go="analytics">Explore analytics <span>→</span></button></section>
    <section class="home-analytics-grid"><article class="card analytics-preview"><div class="card-header"><h3>Spending by category</h3><span>INR</span></div>${renderCategoryDonut(period)}</article><article class="card analytics-preview"><div class="card-header"><h3>Money distribution</h3><span>Live balances</span></div><div class="distribution">${renderDistribution()}</div></article></section>
    <section class="card recent-card"><div class="card-header"><div><p class="eyebrow">Latest activity</p><h3>Recent transactions</h3></div><button class="text-button" data-go="transactions">All activity →</button></div>${transactionTable(recent,true)}</section>`;
  bindViewButtons();bindDeleteTransactions();bindDateFilter(renderDashboard);
  document.querySelectorAll('[data-metric]').forEach(el=>el.onclick=()=>{currentView='transactions';renderTransactions(el.dataset.metric);});
  document.querySelectorAll('[data-view="cash"],[data-view="sbi"],[data-view="prime"]').forEach(el=>el.onclick=()=>navigate(el.dataset.view));
  document.querySelectorAll('[data-category]').forEach(el=>el.onclick=()=>{currentView='transactions';renderTransactions(`category:${el.dataset.category}`);});
  bindTransactionDetails();
}
function renderCategoryDonut(rows) {
  const totals={};
  rows.filter(t=>t.type==='expense').forEach(t=>{totals[t.category]=(totals[t.category]||0)+expenseInr(t);});
  const entries=Object.entries(totals).filter(([,amount])=>amount>0).sort((a,b)=>b[1]-a[1]);
  const total=entries.reduce((sum,[,v])=>sum+v,0);
  if(!total)return '<div class="empty-chart">No expenses recorded for this period.</div>';
  const colors=['#315cdb','#ef8d63','#35a779','#8b79cf','#e4ad46','#56a9b7','#dc6b7a','#718096','#b88a55','#6876cf','#9aa3af'];
  let offset=0;
  const gradient=entries.map(([,v],i)=>{const from=offset;offset+=v/total*100;return `${colors[i%colors.length]} ${from}% ${offset}%`;}).join(',');
  return `<div class="donut-area"><button class="donut-chart" style="background:conic-gradient(${gradient})" aria-label="Expenses doughnut chart"><span><b>${money(total,'INR')}</b><small>Total spent</small></span></button><div class="donut-legend">${entries.slice(0,6).map(([name,value],i)=>`<button data-category="${escapeHtml(name)}"><i style="background:${colors[i%colors.length]}"></i><span>${escapeHtml(name)}</span><b>${money(value,'INR')}</b></button>`).join('')}</div></div>`;
}
function renderDistribution() {
  const total=totalBalance();
  return ['cash','sbi','prime'].map(id=>account(id)).filter(Boolean).map(a=>{
    const val=convert(a.balance,a.currency),pct=total>0?Math.max(0,Math.round(val/total*100)):0;
    return `<div class="distribution-row"><div class="dist-icon" style="background:${a.color}">${a.currency==='INR'?'₹':'रू'}</div><div><strong>${escapeHtml(a.name)}</strong><small>${money(a.balance,a.currency)}${a.currency==='NPR'?` · ${hasNprRate()?money(val,'INR')+' INR':'rate not set'}`:''}</small><div class="progress"><span style="width:${pct}%;background:${a.color}"></span></div></div><strong>${pct}%</strong></div>`;
  }).join('');
}

function transactionTable(rows, compact=false) {
  if(!rows.length) return '<p style="color:var(--muted);padding:20px 0">No transactions yet.</p>';
  return `<table><thead><tr><th>Transaction</th><th>Category</th><th>Date</th><th style="text-align:right">Amount</th><th></th></tr></thead><tbody>${rows.map(t=>{
    const a=account(t.accountId);
    const incoming=t.type==='income'||(t.type==='repayment'&&t.repaymentDirection==='received');
    const sign=incoming?'+':t.type==='expense'||t.type==='transfer'||t.type==='repayment'?'−':'';
    const cls=t.type==='transfer'?'transfer-value':incoming?'amount-in':'amount-out';
    const destination=account(t.destinationAccountId);
    return `<tr class="transaction-row" data-transaction-detail="${t.id}"><td><div class="tx-name"><span class="tx-icon ${t.type==='transfer'?'transfer-mark':''}">${t.type==='income'?'↓':t.type==='transfer'?'↔':t.type==='repayment'?'⇄':'•'}</span><div><strong>${escapeHtml(t.title)}</strong><small style="display:block;color:var(--muted);margin-top:3px">${escapeHtml(a?.name||'Account')}${destination?` → ${escapeHtml(destination.name)}`:''}</small></div></div></td><td><span class="tag">${escapeHtml(t.type==='transfer'?'Transfer':`${t.type==='repayment'?'Repayment':t.type} · ${t.category}`)}</span></td><td>${formatDate(t.date)}</td><td style="text-align:right" class="${cls}"><strong>${sign}${money(t.amount,t.currency)}</strong></td><td style="text-align:right"><button class="icon-button delete-transaction" data-delete-transaction="${t.id}" aria-label="Delete transaction" style="width:32px;height:32px;margin-left:auto">×</button></td></tr>`;
  }).join('')}</tbody></table>`;
}
function bindTransactionDetails() {
  document.querySelectorAll('[data-transaction-detail]').forEach(row=>row.onclick=e=>{
    if(e.target.closest('[data-delete-transaction]'))return;
    const t=state.transactions.find(item=>item.id===row.dataset.transactionDetail);if(!t)return;
    const source=account(t.accountId),dest=account(t.destinationAccountId);
    const split=t.shares?.length?`Shared with: ${t.shares.map(s=>`${person(s.personId)?.name||'Roommate'} ${money(s.amount,t.currency)}`).join(', ')}`:'';
    const repayment=t.personId?`Person: ${person(t.personId)?.name||'Unknown'} · ${t.repaymentDirection||''}`:'';
    const moved=dest?`Received: ${money(t.destinationAmount,dest.currency)} in ${dest.name}`:'';
    alert([t.title,`${t.type.toUpperCase()} · ${formatDate(t.date)}`,`Amount: ${money(t.amount,t.currency)}`,`Category: ${t.category}`,`Account: ${source?.name||'Unknown'}${dest?` → ${dest.name}`:''}`,`INR value at recording: ${money(transactionInr(t),'INR')}`,moved,split,repayment,`Exchange rate at recording: ${t.exchangeRate??'Not recorded'}`,t.notes?`Notes: ${t.notes}`:''].filter(Boolean).join('\n'));
  });
}
function formatDate(date){ if(!date)return''; const d=new Date(date+'T00:00:00'); return d.toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'}); }
function bindDeleteTransactions(){
  document.querySelectorAll('[data-delete-transaction]').forEach(button=>{
    button.onclick=()=>{
      const id=button.dataset.deleteTransaction;
      if(!confirm('Delete this transaction? Account and balance changes will be reversed.'))return;
      const t=state.transactions.find(x=>x.id===id);
      if(t){
        const a=account(t.accountId);
        if(a){
          if(t.type==='expense')a.balance+=t.amount;
          if(t.type==='income')a.balance-=t.amount;
          if(t.type==='transfer'&&t.destinationAccountId){
            const dest=account(t.destinationAccountId);
            if(dest)dest.balance-=t.destinationAmount ?? t.amount;
            a.balance+=t.amount;
          }
          if(t.type==='repayment'){
            const p=person(t.personId);
            const amountInr=transactionInr(t);
            if(p)p.balance += t.repaymentDirection==='paid' ? -amountInr : amountInr;
            if(t.roommateItemId&&p?.items){const item=p.items.find(entry=>entry.id===t.roommateItemId);if(item)item.settledAt=null;}
            a.balance += t.repaymentDirection==='paid' ? t.amount : -t.amount;
          }
        }
        if(t.shares)t.shares.forEach(s=>{const p=person(s.personId);if(p)p.balance-=transactionInr(t,s.amount);});
        state.transactions=state.transactions.filter(x=>x.id!==id);
        recordBalanceSnapshot(today);
        saveState();navigate(currentView);toast('Transaction deleted');
      }
    };
  });
}

function renderTransactions(metric=null){
  let rows=[...state.transactions].sort((a,b)=>b.date.localeCompare(a.date));
  if(metric==='income')rows=rows.filter(t=>t.type==='income');
  if(metric==='expense')rows=rows.filter(t=>t.type==='expense');
  if(metric==='owed')rows=rows.filter(t=>t.shares?.length||t.type==='repayment'&&t.repaymentDirection==='received');
  if(metric==='owing')rows=rows.filter(t=>t.type==='repayment'&&t.repaymentDirection==='paid');
  if(metric?.startsWith('category:'))rows=rows.filter(t=>t.type==='expense'&&t.category===metric.slice(9));
  const label=metric==='income'?'Income':metric==='expense'?'Personal expenses':metric==='owed'?'Roommate balances':'Repayments';
  document.getElementById('app-content').innerHTML=`<div class="view-head"><div><p class="eyebrow">${rows.length} records</p><h2>${metric?label:'Transaction history'}</h2></div><button class="secondary-button" id="export-csv">Export CSV</button></div><article class="card table-card" style="margin:0;padding-top:0">${transactionTable(rows)}</article>`;
  document.getElementById('export-csv').onclick=exportCsv;
  bindDeleteTransactions();
  bindTransactionDetails();
}
function renderAccountPage(id) {
  const a=account(id);
  if(!a){document.getElementById('app-content').innerHTML='<p class="empty-state">Account not found. Add the account in Settings.</p>';return;}
  const records=state.transactions.filter(t=>t.accountId===id||t.destinationAccountId===id).sort((x,y)=>y.date.localeCompare(x.date));
  const converted=convert(a.balance,a.currency);
  document.getElementById('app-content').innerHTML=`<section class="account-hero" style="--account-color:${a.color}"><div><p class="eyebrow">${escapeHtml(a.type)} balance</p><h2>${money(a.balance,a.currency)}</h2><p>${escapeHtml(a.name)} · original ${a.currency} balance</p>${a.currency==='NPR'?`<small>${hasNprRate()?`Current equivalent ${money(converted,'INR')} INR · manual rate ₹1 = रू${formatExchangeRate(nprPerInr())}`:'Set the INR → NPR rate in Settings to view an equivalent.'}</small>`:''}</div><button class="primary-button" id="account-record">＋ Add transaction</button></section><div class="account-page-head"><div><p class="eyebrow">${records.length} records</p><h2>Account activity</h2></div>${filterControl(activeDateFilter)}</div><article class="card recent-card">${transactionTable(filteredTransactions(activeDateFilter,records))}</article>`;
  document.getElementById('account-record').onclick=()=>{openTransactionModal();document.getElementById('transaction-account').value=id;document.getElementById('transaction-account').dispatchEvent(new Event('change'));};
  bindDateFilter(()=>renderAccountPage(id));bindDeleteTransactions();bindTransactionDetails();
}
function renderAccounts(){
  document.getElementById('app-content').innerHTML=`<div class="view-head"><div><p class="eyebrow">${state.accounts.length} accounts</p><h2>Financial accounts</h2></div><button class="primary-button" id="add-account">＋ Add account</button></div><div class="accounts-grid">${state.accounts.map(a=>{
    const val=convert(a.balance,a.currency);
    return `<article class="card account-card"><div class="account-card-head"><div class="account-symbol" style="background:${a.color}">${a.type==='Cash'?'₹':'◆'}</div><button class="icon-button" data-edit-account="${a.id}" aria-label="Edit account">•••</button></div><h3>${escapeHtml(a.name)}</h3><p>${escapeHtml(a.provider||a.type)} · ${a.currency}</p><div class="balance">${money(a.balance,a.currency)}</div><small style="color:var(--muted)">≈ ${baseMoney(val)}</small></article>`;
  }).join('')}</div>`;
  document.getElementById('add-account').onclick=()=>openAccountModal();
  document.querySelectorAll('[data-edit-account]').forEach(b=>b.onclick=()=>openAccountModal(account(b.dataset.editAccount)));
}
function renderPeople(){
  const sharedThisMonth=monthTransactions().filter(t=>t.type==='expense'&&t.shares?.length).reduce((s,t)=>s+transactionInr(t),0);
  const repaidThisMonth=monthTransactions().filter(t=>t.type==='repayment'&&t.repaymentDirection==='received').reduce((s,t)=>s+transactionInr(t),0);
  const owed=state.people.filter(p=>p.balance>0).reduce((s,p)=>s+p.balance,0),owing=state.people.filter(p=>p.balance<0).reduce((s,p)=>s+Math.abs(p.balance),0);
  document.getElementById('app-content').innerHTML=`<div class="view-head"><div><p class="eyebrow">Shared expenses · INR</p><h2>Roommates</h2></div><button class="primary-button" id="add-person">＋ Add person</button></div><section class="roommate-summary-grid card"><div><span>They owe you</span><b>${money(owed,'INR')}</b></div><div><span>You owe them</span><b>${money(owing,'INR')}</b></div><div><span>Recovered this month</span><b>${money(repaidThisMonth,'INR')}</b></div><div><span>Shared expenses this month</span><b>${money(sharedThisMonth,'INR')}</b></div></section>${state.people.length?`<div class="people-grid">${state.people.map(p=>{
    const items=p.items||[];
    return `<article class="card person-card"><div class="person-top"><div class="person-avatar" style="background:${escapeHtml(p.color||'#315cdb')}">${escapeHtml(p.name.split(' ').map(x=>x[0]).join('').slice(0,2))}</div><div><h3>${escapeHtml(p.name)}</h3><p>${escapeHtml(p.contact||p.notes||'No details')}</p></div></div><div class="person-balance"><div><small>Balance</small><strong style="color:${p.balance>=0?'var(--green)':'#e36d66'}">${p.balance>=0?'Owes you':'You owe'} ${baseMoney(Math.abs(p.balance))}</strong></div>${p.balance&&!items.some(item=>!item.settledAt)?`<button class="icon-button" data-repay="${p.id}" aria-label="Record repayment">₹</button>`:''}</div><section class="roommate-items"><div class="roommate-items-header"><h4>Money list</h4><button class="text-button" data-add-roommate-item="${p.id}">＋ Add item</button></div>${items.length?`<div class="roommate-item-list">${items.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(item=>`<label class="roommate-item ${item.settledAt?'settled':''}"><input type="checkbox" data-settle-item="${p.id}:${item.id}" ${item.settledAt?'checked disabled':''}><span class="roommate-item-copy"><strong>${escapeHtml(item.title)}</strong><small>${item.direction==='owed'?'They owe you':'You owe them'} · ${formatDate(item.date)}${item.settledAt?` · Settled ${formatDate(item.settledAt)}`:''}</small></span><b class="${item.direction==='owed'?'amount-in':'amount-out'}">${item.direction==='owed'?'+':'−'}${money(item.amount,'INR')}</b></label>`).join('')}</div>`:'<p class="empty-state">No items yet. Add a cost to keep track of who owes whom.</p>'}</section></article>`;
  }).join('')}</div>`:'<p class="empty-state card">No roommates added yet. Add a person to start recording shared expenses and balances.</p>'}`;
  document.getElementById('add-person').onclick=addPerson;
  document.querySelectorAll('[data-add-roommate-item]').forEach(b=>b.onclick=()=>openRoommateItemModal(b.dataset.addRoommateItem));
  document.querySelectorAll('[data-settle-item]').forEach(check=>check.onchange=()=>settleRoommateItem(check));
  document.querySelectorAll('[data-repay]').forEach(b=>b.onclick=()=>recordRepayment(b.dataset.repay));
}
function addPerson(){
  const name=prompt('Person name'); if(!name?.trim())return;
  state.people.push({id:'p'+Date.now(),name:name.trim(),contact:'',notes:'',color:'#315cdb',balance:0,items:[]});saveState();navigate('people');toast('Person added');
}
function openRoommateItemModal(personId){
  const p=person(personId);if(!p)return;
  const form=document.getElementById('roommate-item-form');
  form.reset();form.elements.personId.value=personId;form.elements.date.value=today;
  document.getElementById('roommate-item-person-name').textContent=p.name;
  const modal=document.getElementById('roommate-item-modal');
  modal.classList.add('open');modal.setAttribute('aria-hidden','false');
  form.elements.title.focus();
}
function settleRoommateItem(check){
  const [personId,itemId]=check.dataset.settleItem.split(':');
  const p=person(personId),item=p?.items?.find(entry=>entry.id===itemId);
  if(!p||!item||item.settledAt){check.checked=Boolean(item?.settledAt);return;}
  const cash=account('cash');
  if(!cash){check.checked=false;return toast('Cash account not found');}
  const received=item.direction==='owed';
  if(!received&&cash.balance<item.amount){check.checked=false;return toast('Not enough cash available to pay this item');}
  if(received){cash.balance+=item.amount;p.balance-=item.amount;}
  else{cash.balance-=item.amount;p.balance+=item.amount;}
  item.settledAt=today;
  const transactionId='r'+Date.now();
  state.transactions.push({id:transactionId,title:`${received?'From':'To'} ${p.name} · ${item.title}`,amount:item.amount,currency:'INR',baseAmount:item.amount,exchangeRate:1,type:'repayment',accountId:'cash',category:'Repayment',date:today,personId:p.id,repaymentDirection:received?'received':'paid',personalAmount:0,shares:[],notes:`Settled roommate item: ${item.title}`,roommateItemId:item.id});
  recordBalanceSnapshot(today);saveState();navigate('people');
  toast(received?`Cash received from ${p.name}`:`Cash payment to ${p.name} recorded`);
}
function recordRepayment(personId){
  const p=person(personId); if(!p)return;
  if(p.items?.some(item=>!item.settledAt))return toast('Settle the outstanding items using their checkboxes first');
  if(!p.balance)return toast('There is no outstanding balance for this person');
  const amount=Number(prompt(`Repayment amount (${p.balance>=0?'they pay you':'you pay them'})`,Math.abs(p.balance))); if(!amount||amount<=0)return;
  const direction=p.balance>=0?'received':'paid';
  const acc=state.accounts.find(a=>a.currency===state.settings.baseCurrency)||state.accounts[0];
  if(!acc)return toast('Add an account before recording repayments');
  const amountInr=convert(amount,acc.currency);
  if(amountInr>Math.abs(p.balance))return toast('Repayment cannot exceed the outstanding balance');
  if(direction==='paid'&&acc.balance<amount)return toast('Not enough cash available for this repayment');
  if(direction==='received'){p.balance-=amountInr;acc.balance+=amount;}else{p.balance+=amountInr;acc.balance-=amount;}
  state.transactions.push({id:'r'+Date.now(),title:`${direction==='received'?'Repayment from':'Repayment to'} ${p.name}`,amount,currency:acc.currency,baseAmount:convert(amount,acc.currency),exchangeRate:state.settings.exchangeRates[acc.currency]||1,type:'repayment',accountId:acc.id,category:'Repayment',date:today,personId,repaymentDirection:direction,personalAmount:0,shares:[],notes:''});
  recordBalanceSnapshot(today);
  saveState();navigate('people');toast('Repayment recorded');
}
document.getElementById('roommate-item-form').onsubmit=e=>{
  e.preventDefault();
  const form=new FormData(e.target),p=person(String(form.get('personId')||'')),amount=Number(form.get('amount')),title=String(form.get('title')||'').trim(),direction=String(form.get('direction')||'owed');
  if(!p)return toast('Choose a roommate');
  if(!title||!Number.isFinite(amount)||amount<=0)return toast('Enter an item and a valid amount');
  if(direction!=='owed'&&direction!=='owing')return toast('Choose who owes this amount');
  p.items=p.items||[];
  p.items.push({id:'ri'+Date.now(),title,amount,direction,date:String(form.get('date')||today),settledAt:null});
  p.balance+=direction==='owed'?amount:-amount;
  saveState();closeModal('roommate-item-modal');navigate('people');toast('Item added to money list');
};
function renderBudgets(){
  document.getElementById('app-content').innerHTML=`<div class="view-head"><div><p class="eyebrow">December 2026</p><h2>Monthly budgets</h2></div><button class="primary-button" id="add-budget">＋ Add budget</button></div><div class="budget-grid">${state.budgets.map(b=>{
    const spent=state.transactions.filter(t=>t.type==='expense'&&t.category===b.category&&t.date.startsWith(b.month)).reduce((sum,t)=>sum+transactionInr(t,t.personalAmount||0),0);
    const budget=convert(b.amount,b.currency), pct=Math.min(100,Math.round(spent/budget*100));
    return `<article class="card budget-card"><div class="budget-card-head"><span class="tag">${b.category}</span><strong>${pct}%</strong></div><h3>${baseMoney(budget)}</h3><div class="progress"><span style="width:${pct}%;background:${pct>=100?'#e36d66':b.color}"></span></div><p><strong>${baseMoney(spent)}</strong> spent · ${baseMoney(Math.max(0,budget-spent))} left</p></article>`;
  }).join('')}</div>`;
  document.getElementById('add-budget').onclick=()=>{
    const category=prompt('Category', 'Groceries'); if(!category)return;
    const amount=Number(prompt('Monthly budget amount', '4000')); if(!amount)return;
    state.budgets.push({id:'b'+Date.now(),category,amount,currency:'INR',month:'2026-12',color:'#315cdb'});saveState();navigate('budgets');
  };
}
function renderAnalytics(){
  const rows=filteredTransactions(activeDateFilter), expenses=rows.filter(t=>t.type==='expense'), income=rows.filter(t=>t.type==='income');
  const totalExpense=expenses.reduce((s,t)=>s+expenseInr(t),0),totalIncome=income.reduce((s,t)=>s+transactionInr(t),0);
  const catTotals={};expenses.forEach(t=>catTotals[t.category]=(catTotals[t.category]||0)+expenseInr(t));
  const cats=Object.entries(catTotals).sort((a,b)=>b[1]-a[1]);
  const month=monthTransactions(),prevDate=new Date(`${today.slice(0,7)}-01T00:00:00`);prevDate.setMonth(prevDate.getMonth()-1);
  const prevPrefix=`${prevDate.getFullYear()}-${String(prevDate.getMonth()+1).padStart(2,'0')}`;
  const previous=state.transactions.filter(t=>t.date?.startsWith(prevPrefix));
  const atmFees=month.filter(t=>t.type==='expense'&&/atm fee/i.test(`${t.category} ${t.title}`)).reduce((s,t)=>s+expenseInr(t),0);
  const withdrawals=(id)=>month.filter(t=>t.type==='transfer'&&t.accountId===id&&t.transferPurpose==='atm-withdrawal').reduce((s,t)=>s+transactionInr(t),0);
  const highest=expenses.slice().sort((a,b)=>expenseInr(b)-expenseInr(a))[0];
  const mostExpensive=cats[0];
  const [rangeStart,rangeEnd]=dateWindow(activeDateFilter);
  const rangeDayCount=rangeStart&&rangeEnd?Math.max(1,Math.round((new Date(`${rangeEnd}T12:00:00`)-new Date(`${rangeStart}T12:00:00`))/86400000)+1):1;
  const dailyAverage=totalExpense/rangeDayCount;
  const monthlyAmounts=Object.values(state.transactions.filter(t=>t.type==='expense').reduce((acc,t)=>{const key=t.date.slice(0,7);acc[key]=(acc[key]||0)+expenseInr(t);return acc;},{}));
  const monthlyAverage=monthlyAmounts.length?monthlyAmounts.reduce((a,b)=>a+b,0)/monthlyAmounts.length:0;
  const previousTransportRows=previous.filter(t=>t.type==='expense'&&t.category==='Transportation');
  const prevTransport=previousTransportRows.reduce((s,t)=>s+expenseInr(t),0);
  const thisTransport=month.filter(t=>t.type==='expense'&&t.category==='Transportation').reduce((s,t)=>s+expenseInr(t),0);
  const insights=[];
  if(mostExpensive)insights.push(`Your highest personal spending category in this period is ${mostExpensive[0]} (${money(mostExpensive[1],'INR')}).`);
  if(atmFees)insights.push(`You've paid ${money(atmFees,'INR')} in ATM fees this month.`);
  if(previousTransportRows.length&&thisTransport>prevTransport)insights.push(`Transportation expenses increased by ${money(thisTransport-prevTransport,'INR')} compared with last month.`);
  if(highest)insights.push(`Your highest individual personal expense is ${escapeHtml(highest.title)} (${money(expenseInr(highest),'INR')}).`);
  const recovered=month.filter(t=>t.type==='repayment'&&t.repaymentDirection==='received').reduce((s,t)=>s+transactionInr(t),0);
  const shared=month.filter(t=>t.type==='expense'&&t.shares?.length).reduce((s,t)=>s+transactionInr(t),0);
  const owed=state.people.filter(p=>p.balance>0).reduce((s,p)=>s+p.balance,0),owing=state.people.filter(p=>p.balance<0).reduce((s,p)=>s+Math.abs(p.balance),0);
  document.getElementById('app-content').innerHTML=`
    <div class="view-head"><div><p class="eyebrow">All chart values in INR</p><h2>Financial analytics</h2></div>${filterControl(activeDateFilter)}</div>
    <section class="analytics-summary-grid"><article class="card metric-card"><span>Income</span><strong>${money(totalIncome,'INR')}</strong><small>Actual income · transfers excluded</small></article><article class="card metric-card"><span>Personal expenses</span><strong>${money(totalExpense,'INR')}</strong><small>Shared bills count your share only</small></article><article class="card metric-card"><span>Daily average</span><strong>${money(dailyAverage,'INR')}</strong><small>Across recorded spending days</small></article><article class="card metric-card"><span>Monthly average</span><strong>${money(monthlyAverage,'INR')}</strong><small>From recorded expense months</small></article></section>
    <section class="analytics-panels">
      <article class="card panel"><div class="card-header"><h3>Spending by category</h3><span>Personal share</span></div>${renderCategoryDonut(rows)}${cats.length?`<div class="analytics-category-list">${cats.map(([name,value])=>`<button data-category="${escapeHtml(name)}"><span>${escapeHtml(name)}</span><b>${money(value,'INR')}</b></button>`).join('')}</div>`:''}</article>
      <article class="card panel"><div class="card-header"><h3>Spending over time</h3><select id="series-granularity" class="small-select"><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly" selected>Monthly</option><option value="yearly">Yearly</option></select></div><div id="time-series-chart">${renderTimeSeries(rows,'monthly')}</div></article>
      <article class="card panel wide-panel"><div class="card-header"><h3>Income vs expenditure</h3><select id="comparison-range" class="small-select"><option value="month">Current month</option><option value="previous">Previous month</option><option value="three">Last 3 months</option><option value="six">Last 6 months</option><option value="year">Entire year</option></select></div><div id="income-expense-chart">${renderIncomeExpense('month')}</div></article>
      <article class="card panel"><div class="card-header"><h3>Spending insights</h3></div>${insights.length?`<ul class="insights-list">${insights.map(i=>`<li>${i}</li>`).join('')}</ul>`:'<p class="empty-state">Record expenses to see personalized insights. No sample values are shown.</p>'}<div class="insight-stat"><span>ATM fees this month</span><b>${money(atmFees,'INR')}</b></div><div class="insight-stat"><span>Withdrawn from SBI</span><b>${money(withdrawals('sbi'),'INR')}</b></div><div class="insight-stat"><span>Withdrawn from Prime</span><b>${money(withdrawals('prime'),'INR')}</b></div>${highest?`<div class="insight-stat"><span>Highest individual expense</span><b>${money(expenseInr(highest),'INR')}</b></div>`:''}</article>
      <article class="card panel"><div class="card-header"><h3>Available balance history</h3><select id="balance-granularity" class="small-select"><option value="daily">Daily</option><option value="monthly">Monthly</option></select></div><div id="balance-history-plot">${renderBalanceHistory('daily')}</div></article>
      <article class="card panel wide-panel"><div class="card-header"><h3>Roommate summary</h3><button class="text-button" data-go="roommates">Details →</button></div><div class="roommate-summary-grid"><div><span>They owe you</span><b>${money(owed,'INR')}</b></div><div><span>You owe them</span><b>${money(owing,'INR')}</b></div><div><span>Recovered this month</span><b>${money(recovered,'INR')}</b></div><div><span>Shared expenses this month</span><b>${money(shared,'INR')}</b></div></div><div class="roommate-analytics-list">${state.people.length?state.people.map(p=>`<div><span>${escapeHtml(p.name)}</span><b>${p.balance>=0?'Owes you':'You owe'} ${money(Math.abs(p.balance),'INR')}</b></div>`).join(''):'<p class="empty-state">Add roommates and record shared costs to see balances.</p>'}</div></article>
    </section>`;
  bindViewButtons();bindDateFilter(renderAnalytics);bindTransactionDetails();
  document.querySelectorAll('[data-category]').forEach(el=>el.onclick=()=>{currentView='transactions';renderTransactions(`category:${el.dataset.category}`);});
  document.getElementById('series-granularity').onchange=e=>document.getElementById('time-series-chart').innerHTML=renderTimeSeries(rows,e.target.value);
  document.getElementById('comparison-range').onchange=e=>document.getElementById('income-expense-chart').innerHTML=renderIncomeExpense(e.target.value);
  document.getElementById('balance-granularity').onchange=e=>document.getElementById('balance-history-plot').innerHTML=renderBalanceHistory(e.target.value);
}
function renderTimeSeries(rows,granularity){
  const groups={};
  rows.filter(t=>t.type==='expense').forEach(t=>{
    const d=new Date(`${t.date}T12:00:00`);let key=t.date;
    if(granularity==='weekly'){const start=new Date(d);start.setDate(d.getDate()-((d.getDay()+6)%7));key=dateKey(start);}
    if(granularity==='monthly')key=t.date.slice(0,7);
    if(granularity==='yearly')key=t.date.slice(0,4);
    groups[key]=(groups[key]||0)+expenseInr(t);
  });
  const points=Object.entries(groups).sort(([a],[b])=>a.localeCompare(b)).slice(-12);
  if(!points.length)return '<p class="empty-state">No expense records in this date range.</p>';
  const max=Math.max(...points.map(([,v])=>v),1);
  return `<div class="actual-bars">${points.map(([label,value])=>`<div class="actual-bar-col"><div title="${money(value,'INR')}" class="actual-bar" style="height:${Math.max(3,value/max*100)}%"></div><small>${label.length>7?label.slice(5):label.slice(5)||label}</small><em>${money(value,'INR')}</em></div>`).join('')}</div>`;
}
function renderIncomeExpense(range){
  let start,end;
  const now=new Date(`${today}T12:00:00`);
  if(range==='previous'){start=new Date(now.getFullYear(),now.getMonth()-1,1);end=new Date(now.getFullYear(),now.getMonth(),0,23,59,59);}
  else if(range==='year'){start=new Date(now.getFullYear(),0,1);end=now;}
  else {const months=range==='three'?3:range==='six'?6:1;start=new Date(now.getFullYear(),now.getMonth()-months+1,1);end=now;}
  const selected=state.transactions.filter(t=>{const d=new Date(`${t.date}T12:00:00`);return d>=start&&d<=end;});
  const inc=selected.filter(t=>t.type==='income').reduce((s,t)=>s+transactionInr(t),0);
  const exp=selected.filter(t=>t.type==='expense').reduce((s,t)=>s+expenseInr(t),0);
  const max=Math.max(inc,exp,1);
  return `<div class="compare-chart"><div class="compare-row"><span>Income</span><div><i class="income-bar" style="width:${inc/max*100}%"></i></div><b>${money(inc,'INR')}</b></div><div class="compare-row"><span>Personal expenses</span><div><i class="expense-bar" style="width:${exp/max*100}%"></i></div><b>${money(exp,'INR')}</b></div></div>`;
}
function renderBalanceHistory(granularity='daily'){
  let snapshots=(state.balanceSnapshots||[]).filter(s=>s.date>=dateWindow(activeDateFilter)[0]&&s.date<=dateWindow(activeDateFilter)[1]);
  if(granularity==='monthly'){
    const latestByMonth={};snapshots.forEach(s=>latestByMonth[s.date.slice(0,7)]=s);
    snapshots=Object.values(latestByMonth);
  }
  snapshots=snapshots.slice(-24);
  if(!snapshots.length)return '<p class="empty-state">Balance history starts when you record your first balance-changing transaction. Past snapshots are not available.</p>';
  const values=snapshots.map(s=>s.totalInr),min=Math.min(...values),max=Math.max(...values),spread=max-min||1;
  const points=values.map((value,index)=>`${index*(600/Math.max(snapshots.length-1,1))},${170-((value-min)/spread)*130}`).join(' ');
  return `<svg class="history-chart" viewBox="0 0 600 200" role="img" aria-label="${granularity} balance history"><line x1="0" y1="175" x2="600" y2="175" stroke="var(--line)"/><polyline points="${points}" fill="none" stroke="var(--blue)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>${values.map((v,i)=>`<circle cx="${i*(600/Math.max(values.length-1,1))}" cy="${170-((v-min)/spread)*130}" r="4" fill="var(--blue)"><title>${formatDate(snapshots[i].date)}: ${money(v,'INR')}</title></circle>`).join('')}</svg><div class="balance-history">${snapshots.slice(-6).map(s=>`<div><span>${formatDate(s.date)}</span><b>${money(s.totalInr,'INR')}</b></div>`).join('')}</div>`;
}
let cloudSyncMessage='Cloud sync is ready.';
let cloudSyncIsError=false;
function setDatabaseStatus(message,isError){
  cloudSyncMessage=message;cloudSyncIsError=isError;
  const status=document.getElementById('database-sync-status');
  if(status){status.textContent=message;status.classList.toggle('error',isError);}
}
function setAuthMessage(message,isError=false){
  const status=document.getElementById('auth-message');
  status.textContent=message;status.classList.toggle('error',isError);
}
function setAuthMode(mode){
  authMode=mode;
  const signup=mode==='signup';
  document.getElementById('auth-title').textContent=signup?'Create your MyPaisa account':'Sign in to MyPaisa';
  document.getElementById('auth-submit').textContent=signup?'Create account':'Sign in';
  document.getElementById('auth-mode-toggle').textContent=signup?'Already have an account? Sign in':'New to MyPaisa? Create an account';
  document.querySelector('#auth-form input[name="password"]').autocomplete=signup?'new-password':'current-password';
  setAuthMessage('');
}
function showAuthScreen(message=''){
  document.querySelector('.sidebar').hidden=true;
  document.querySelector('.main').hidden=true;
  document.querySelector('.mobile-nav').hidden=true;
  document.getElementById('auth-screen').hidden=false;
  document.getElementById('local-import-panel').hidden=true;
  setAuthMessage(message);
}
function showCloudApp(){
  document.getElementById('auth-screen').hidden=true;
  document.querySelector('.sidebar').hidden=false;
  document.querySelector('.main').hidden=false;
  document.querySelector('.mobile-nav').hidden=false;
  document.body.classList.toggle('dark',state.settings.theme==='dark');
  updateProfileDisplay();
  setDatabaseStatus('All changes synced to your private account.',false);
  navigate('home');
}
async function loadCloudAccount(user){
  showAuthScreen('Loading your private account…');
  try{
    const {data,error}=await supabaseClient.from('finance_states').select('state').eq('user_id',user.id).maybeSingle();
    if(error)throw error;
    cloudUserEmail=user.email||'';
    if(data){
      if(!data.state||typeof data.state!=='object'||Array.isArray(data.state))throw new Error('The saved finance data has an invalid format.');
      initialRateSnapshotNeeded=false;
      state=normalizeState(data.state);
      const needsSnapshot=initialRateSnapshotNeeded;
      initialRateSnapshotNeeded=false;
      cloudUserId=user.id;
      if(needsSnapshot)recordBalanceSnapshot(today);
      localStorage.setItem(userStateKey(user.id),JSON.stringify(state));
      showCloudApp();
      if(needsSnapshot)await saveState();
      return;
    }
    pendingCloudAccount={id:user.id,email:user.email||''};
    pendingLocalState=localStorage.getItem(userStateKey(user.id))||localStorage.getItem('mypaisa-state');
    if(pendingLocalState){
      showAuthScreen('Choose what to do with the data saved in this browser.');
      document.getElementById('local-import-panel').hidden=false;
      return;
    }
    initialRateSnapshotNeeded=false;
    state=copyDefaultState();
    cloudUserId=user.id;
    showCloudApp();
    await saveState();
  }catch(error){
    cloudUserId=null;
    setAuthMessage(`Could not load your private account: ${error?.message||'Unknown database error'}`,true);
  }
}
async function initializeCloudAuth(){
  showAuthScreen('Connecting to the private database…');
  try{
    if(!window.supabase||typeof window.supabase.createClient!=='function')throw new Error('The Supabase client could not be loaded. Check your internet connection and reload.');
    supabaseClient=window.supabase.createClient(supabaseUrl,supabaseAnonKey);
    const {data,error}=await supabaseClient.auth.getSession();
    if(error)throw error;
    if(data.session?.user)await loadCloudAccount(data.session.user);
    else showAuthScreen();
  }catch(error){
    setAuthMessage(`Database connection failed: ${error?.message||'Unknown error'}`,true);
  }
}
async function submitAuthForm(event){
  event.preventDefault();
  if(!supabaseClient)return setAuthMessage('The database client is not ready. Reload the page and try again.',true);
  const form=new FormData(event.currentTarget),email=String(form.get('email')||'').trim(),password=String(form.get('password')||'');
  const submit=document.getElementById('auth-submit');
  submit.disabled=true;setAuthMessage(authMode==='signup'?'Creating your account…':'Signing in…');
  try{
    if(authMode==='signup'){
      const {data,error}=await supabaseClient.auth.signUp({email,password,options:{emailRedirectTo:window.location.href}});
      if(error)throw error;
      if(data.session?.user)await loadCloudAccount(data.session.user);
      else setAuthMessage('Account created. Check your email to confirm it, then sign in.');
    }else{
      const {data,error}=await supabaseClient.auth.signInWithPassword({email,password});
      if(error)throw error;
      if(!data.session?.user)throw new Error('No authenticated session was returned.');
      await loadCloudAccount(data.session.user);
    }
  }catch(error){
    setAuthMessage(error?.message||'Could not authenticate with Supabase.',true);
  }finally{
    submit.disabled=false;
  }
}
async function chooseCloudAccountData(importExisting){
  if(!pendingCloudAccount)return;
  try{
    const sourceUserId=pendingCloudAccount.id;
    const clearLegacyCopy=importExisting&&!localStorage.getItem(userStateKey(sourceUserId))&&Boolean(localStorage.getItem('mypaisa-state'));
    initialRateSnapshotNeeded=false;
    state=importExisting?normalizeState(JSON.parse(pendingLocalState)):copyDefaultState();
    const needsSnapshot=initialRateSnapshotNeeded;
    initialRateSnapshotNeeded=false;
    cloudUserId=pendingCloudAccount.id;
    cloudUserEmail=pendingCloudAccount.email;
    pendingCloudAccount=null;pendingLocalState=null;
    if(needsSnapshot)recordBalanceSnapshot(today);
    showCloudApp();
    const synced=await saveState();
    if(synced&&clearLegacyCopy)localStorage.removeItem('mypaisa-state');
  }catch(error){
    setAuthMessage(`Could not prepare this account's data: ${error?.message||'Unknown error'}`,true);
  }
}
async function cancelCloudImport(){
  try{
    const {error}=await supabaseClient.auth.signOut();
    if(error)throw error;
    pendingCloudAccount=null;pendingLocalState=null;
    showAuthScreen('Signed out. The data in this browser was not changed.');
  }catch(error){
    setAuthMessage(`Could not sign out: ${error?.message||'Unknown error'}`,true);
  }
}
async function signOutCloudAccount(){
  try{
    await cloudSaveQueue;
    const {error}=await supabaseClient.auth.signOut();
    if(error)throw error;
    cloudUserId=null;cloudUserEmail='';state=copyDefaultState();
    document.getElementById('app-content').innerHTML='';
    showAuthScreen('You have signed out.');
  }catch(error){
    toast(`Could not sign out: ${error?.message||'Unknown error'}`);
  }
}
function databaseSettingsMarkup(){
  if(!cloudConfigured)return `<article class="card setting-card"><h3>Private cloud sync</h3><p class="empty-state">Not connected. Configure your Supabase project URL and public anon key in <code>supabase-config.js</code>, then run <code>supabase-schema.sql</code>. Until then, data stays in this browser only.</p></article>`;
  return `<article class="card setting-card"><h3>Private cloud account</h3><p class="empty-state">${cloudUserId?`Signed in as ${escapeHtml(cloudUserEmail)}. Your finance records are private to this account.`:'Supabase is configured, but no account is signed in.'}</p>${cloudUserId?`<p id="database-sync-status" class="database-sync-status ${cloudSyncIsError?'error':''}">${escapeHtml(cloudSyncMessage)}</p><button class="secondary-button" id="database-sign-out">Sign out</button>`:''}</article>`;
}
function renderSettings(){
  document.getElementById('app-content').innerHTML=`<div class="view-head"><div><p class="eyebrow">Preferences</p><h2>Settings</h2></div></div><div class="settings-grid"><article class="card setting-card"><h3>Currency &amp; display</h3><div class="setting-row"><span>Consolidated display currency</span><strong>INR</strong></div><div class="setting-row"><span>INR exchange rate</span><strong>₹1 = ₹1</strong></div><label class="field rate-field"><span>Manual exchange rate</span><span class="rate-input"><strong>₹1 =</strong><input id="inr-to-npr-rate" type="number" min="0.0001" step="0.0001" value="${hasNprRate()?formatExchangeRate(nprPerInr()):''}" placeholder="Enter NPR per INR"><strong>NPR</strong></span></label><p class="empty-state">Enter how many NPR equal ₹1. Current bank equivalents use the inverse rate. New transactions and saved historical rates are not changed.</p><div class="setting-row"><span>Custom categories</span><button class="secondary-button" id="add-category">Add category</button></div></article><article class="card setting-card"><h3>Personalisation &amp; data</h3><div class="setting-row"><span>Theme</span><button class="secondary-button" id="settings-theme">Toggle dark mode</button></div><div class="setting-row"><span>Export data</span><button class="secondary-button" id="settings-export">Download CSV</button></div><div class="setting-row"><span>Clear personal data</span><button class="secondary-button" id="reset-demo">Reset data</button></div><div class="setting-row"><span>Manage accounts</span><button class="secondary-button" id="manage-accounts">Open accounts</button></div></article><article class="card setting-card profile-settings-card" id="profile-settings"><h3>Personal profile</h3><p class="empty-state">${cloudUserId?'These details sync with your private account.':'These details are saved only in this browser and used to personalise your account.'}</p><form id="profile-form"><label class="field"><span>Full name</span><input name="name" autocomplete="name" required maxlength="80" value="${escapeHtml(state.profile.name)}" placeholder="Your name"></label><label class="field"><span>Email address</span><input name="email" type="email" autocomplete="email" maxlength="120" value="${escapeHtml(state.profile.email)}" placeholder="Optional"></label><label class="field"><span>Phone number</span><input name="phone" type="tel" autocomplete="tel" maxlength="40" value="${escapeHtml(state.profile.phone)}" placeholder="Optional"></label><button type="submit" class="primary-button">Save profile</button></form></article>${databaseSettingsMarkup()}</div>`;
  document.getElementById('inr-to-npr-rate').onchange=e=>{const rate=Number(e.target.value);if(!Number.isFinite(rate)||rate<=0){e.target.value=hasNprRate()?formatExchangeRate(nprPerInr()):'';return toast('Exchange rate must be greater than zero');}state.settings.nprPerInrRate=rate;state.settings.exchangeRates.NPR=1/rate;recordBalanceSnapshot(today);saveState();navigate('settings');toast('INR to NPR rate saved');};
  document.getElementById('profile-form').onsubmit=e=>{e.preventDefault();const form=new FormData(e.target);state.profile={name:String(form.get('name')||'').trim(),email:String(form.get('email')||'').trim(),phone:String(form.get('phone')||'').trim()};saveState();updateProfileDisplay();toast('Profile saved');};
  document.getElementById('settings-theme').onclick=toggleTheme;
  document.getElementById('settings-export').onclick=exportCsv;
  document.getElementById('add-category').onclick=()=>{const name=prompt('Category name');if(!name?.trim())return;const category=name.trim();if(!state.categories.some(c=>c.toLowerCase()===category.toLowerCase()))state.categories.push(category);saveState();navigate('settings');toast('Category added');};
  document.getElementById('reset-demo').onclick=()=>{if(confirm('Clear all saved personal finance data?')){if(cloudUserId){state=copyDefaultState();recordBalanceSnapshot(today);saveState();}else{localStorage.removeItem('mypaisa-state');state=loadState();}navigate('home');}};
  document.getElementById('manage-accounts').onclick=()=>navigate('accounts');
  const signOutButton=document.getElementById('database-sign-out');
  if(signOutButton)signOutButton.onclick=signOutCloudAccount;
}
function updateProfileDisplay(){
  const name=state.profile.name.trim();
  document.getElementById('profile-display-name').textContent=name||'Set up your profile';
  document.getElementById('profile-display-meta').textContent=state.profile.email||state.profile.phone||'Edit profile';
  document.getElementById('profile-avatar').textContent=name?name.split(/\s+/).slice(0,2).map(part=>part[0].toUpperCase()).join(''):'MP';
}
function toggleTheme(){document.body.classList.toggle('dark');state.settings.theme=document.body.classList.contains('dark')?'dark':'light';saveState();}
function bindViewButtons(){document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>navigate(b.dataset.go));}

function openTransactionModal(){
  const modal=document.getElementById('transaction-modal');
  document.getElementById('transaction-form').reset();
  modal.classList.add('open');modal.setAttribute('aria-hidden','false');
  document.querySelector('input[name="date"]').value=today;
  fillTransactionOptions();
  renderSplitPeople();
  document.getElementById('shared-check').checked=false;
  document.getElementById('split-panel').hidden=true;
  document.getElementById('destination-field').hidden=true;
  document.getElementById('transfer-purpose-field').hidden=true;
  document.getElementById('shared-controls').hidden=false;
  document.getElementById('transaction-account').dispatchEvent(new Event('change'));
}
function fillTransactionOptions(){
  const accountSelect=document.getElementById('transaction-account');
  const destination=document.getElementById('destination-account');
  accountSelect.innerHTML=state.accounts.map(a=>`<option value="${a.id}">${escapeHtml(a.name)} · ${a.currency}</option>`).join('');
  destination.innerHTML=accountSelect.innerHTML;
  document.getElementById('transaction-category').innerHTML=[...new Set([...state.categories,'ATM Fees','Salary'])].map(c=>`<option>${escapeHtml(c)}</option>`).join('');
  accountSelect.onchange=()=>{const a=account(accountSelect.value);if(a)document.querySelector('select[name="currency"]').value=a.currency;};
}
function renderSplitPeople(){
  document.getElementById('split-people').innerHTML=state.people.map(p=>`<div class="split-person"><label><input type="checkbox" value="${p.id}" class="split-person-check"><span>${escapeHtml(p.name)}</span></label><input type="number" min="0" step="0.01" class="split-person-value" value="0" placeholder="Amount"></div>`).join('');
}

document.getElementById('auth-form').onsubmit=submitAuthForm;
document.getElementById('auth-mode-toggle').onclick=()=>setAuthMode(authMode==='signin'?'signup':'signin');
document.getElementById('import-local-data').onclick=()=>chooseCloudAccountData(true);
document.getElementById('start-fresh').onclick=()=>chooseCloudAccountData(false);
document.getElementById('cancel-cloud-import').onclick=cancelCloudImport;
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=e=>{e.preventDefault(); navigate(b.dataset.view);});
document.querySelectorAll('[data-close-modal]').forEach(b=>b.onclick=()=>closeModal('transaction-modal'));
document.querySelectorAll('[data-close-account]').forEach(b=>b.onclick=()=>closeModal('account-modal'));
document.querySelectorAll('[data-close-roommate-item]').forEach(b=>b.onclick=()=>closeModal('roommate-item-modal'));
function closeModal(id){const m=document.getElementById(id);m.classList.remove('open');m.setAttribute('aria-hidden','true');}
document.getElementById('add-transaction-button').onclick=openTransactionModal;
document.getElementById('mobile-add').onclick=openTransactionModal;
document.getElementById('menu-button').onclick=()=>document.querySelector('.sidebar').classList.toggle('open');
document.getElementById('theme-button').onclick=toggleTheme;
document.getElementById('profile-button').onclick=()=>{navigate('settings');document.getElementById('profile-settings').scrollIntoView({behavior:'smooth',block:'start'});};
document.getElementById('shared-check').onchange=e=>document.getElementById('split-panel').hidden=!e.target.checked;
document.querySelectorAll('input[name="type"]').forEach(r=>r.onchange=()=>{
  const type=document.querySelector('input[name="type"]:checked').value;
  document.getElementById('destination-field').hidden=type!=='transfer';
  document.getElementById('transfer-purpose-field').hidden=type!=='transfer';
  document.getElementById('shared-controls').hidden=type!=='expense';
  document.getElementById('account-field-label').textContent=type==='income'?'Received to':type==='transfer'?'From account':'Paid from';
});

document.getElementById('transaction-form').onsubmit=e=>{
  e.preventDefault();
  const form=new FormData(e.target), type=form.get('type'), amount=Number(form.get('amount')), currency=form.get('currency');
  if(amount<=0)return toast('Enter a valid amount');
  const accountId=form.get('accountId'), destId=form.get('destinationAccountId');
  const rate=currency==='INR'?1:Number(state.settings.exchangeRates[currency]);
  if(!Number.isFinite(rate)||rate<=0)return toast(`Set a valid ${currency} to INR exchange rate in Settings first`);
  const baseAmount=amount*rate;
  let personalAmount=amount, shares=[];
  if(type==='expense'&&document.getElementById('shared-check').checked){
    const method=form.get('splitMethod');
    document.querySelectorAll('.split-person-check:checked').forEach((check)=>{
      const row=check.closest('.split-person');
      let share=Number(row.querySelector('.split-person-value').value);
      if(method==='percentage')share=amount*share/100;
      if(method==='equal'){
        const count=document.querySelectorAll('.split-person-check:checked').length;
        share=count?amount/(count+1):0;
      }
      if(share>0)shares.push({personId:check.value,amount:share});
    });
    personalAmount=Math.max(0,amount-shares.reduce((sum,s)=>sum+s.amount,0));
    if(shares.reduce((sum,s)=>sum+s.amount,0)>amount+0.000001)return toast('Roommate shares cannot exceed the total bill');
  }
  const source=account(accountId);
  if(!source)return toast('Choose an account');
  if(currency!==source.currency)return toast('Transaction currency must match the selected account');
  if(type==='income'){source.balance+=amount;}
  if(type==='expense'){if(source.balance<amount)return toast('Not enough available balance in this account');source.balance-=amount;}
  let destinationAmount;
  if(type==='transfer'){
    const dest=account(destId); if(!dest||dest.id===source.id)return toast('Choose a different destination account');
    if(source.balance<amount)return toast('Not enough available balance in this account');
    if(dest.currency==='NPR'&&!hasNprRate())return toast('Set an NPR to INR exchange rate before transferring to an NPR account');
    if(form.get('transferPurpose')==='atm-withdrawal'&&(!['sbi','prime'].includes(source.id)||dest.id!=='cash'))return toast('ATM withdrawals must move money from SBI or Prime Bank to Cash');
    destinationAmount=amount*rate/(state.settings.exchangeRates[dest.currency]||1);
    source.balance-=amount;dest.balance+=destinationAmount;personalAmount=0;
  }
  shares.forEach(s=>{const p=person(s.personId);if(p)p.balance+=s.amount*rate;});
  const txDate=form.get('date');
  state.transactions.push({id:'t'+Date.now(),title:form.get('title'),amount,currency,baseAmount,exchangeRate:rate,type,accountId,destinationAccountId:type==='transfer'?destId:undefined,destinationAmount,transferPurpose:type==='transfer'?form.get('transferPurpose'):undefined,category:type==='transfer'?'Transfer':form.get('category'),date:txDate,personalAmount:type==='expense'?personalAmount:type==='income'?amount:0,shares,notes:form.get('notes')});
  recordBalanceSnapshot(today);
  saveState();closeModal('transaction-modal');navigate(currentView);toast('Transaction saved');
};

function openAccountModal(a=null){
  const modal=document.getElementById('account-modal'), form=document.getElementById('account-form');
  ['name','type','currency'].forEach(key=>{form.elements[key].disabled=false;});
  form.reset();
  document.getElementById('account-modal-title').textContent=a?'Edit account':'Add account';
  if(a)for(const key of ['id','name','provider','type','currency','balance','color']){if(form.elements[key])form.elements[key].value=a[key]??'';}
  const coreAccount=a&&['cash','sbi','prime'].includes(a.id);
  if(coreAccount)['name','type','currency'].forEach(key=>{form.elements[key].disabled=true;});
  const actions=form.querySelector('.modal-actions');
  let deleteButton=document.getElementById('delete-account-button');
  if(deleteButton)deleteButton.remove();
  if(a&&!coreAccount){
    deleteButton=document.createElement('button');
    deleteButton.id='delete-account-button';
    deleteButton.type='button';
    deleteButton.className='secondary-button';
    deleteButton.style.marginRight='auto';
    deleteButton.style.color='#e36d66';
    deleteButton.textContent='Delete';
    deleteButton.onclick=()=>{
      if(!confirm(`Delete ${a.name}? Existing transactions will remain unchanged.`))return;
      if(state.transactions.some(t=>t.accountId===a.id||t.destinationAccountId===a.id))return toast('This account has transaction history and cannot be deleted.');
      state.accounts=state.accounts.filter(x=>x.id!==a.id);
      saveState();closeModal('account-modal');navigate('accounts');toast('Account deleted');
    };
    actions.prepend(deleteButton);
  }
  modal.classList.add('open');modal.setAttribute('aria-hidden','false');
}
document.getElementById('account-form').onsubmit=e=>{
  e.preventDefault();const f=new FormData(e.target), id=f.get('id');
  const existing=id?account(id):null, core=existing&&['cash','sbi','prime'].includes(existing.id);
  const data={name:core?existing.name:f.get('name'),provider:f.get('provider'),type:core?existing.type:f.get('type'),currency:core?existing.currency:f.get('currency'),balance:Number(f.get('balance')),color:f.get('color')};
  if(id){Object.assign(existing,data);}else{data.id='a'+Date.now();state.accounts.push(data);}
  ['name','type','currency'].forEach(key=>{if(f.elements[key])f.elements[key].disabled=false;});
  recordBalanceSnapshot(today);
  saveState();closeModal('account-modal');navigate('accounts');toast('Account saved');
};

function exportCsv(){
  const header=['Date','Title','Type','Amount','Currency','Account','Category','Notes'];
  const rows=state.transactions.map(t=>[t.date,t.title,t.type,t.amount,t.currency,account(t.accountId)?.name||'',t.category,t.notes||'']);
  const csv=[header,...rows].map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');
  const blob=new Blob([csv],{type:'text/csv'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='mypaisa-transfers.csv';a.click();URL.revokeObjectURL(url);toast('CSV exported');
}

document.getElementById('today-label').textContent=new Date().toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long'});
if(cloudConfigured){
  document.querySelector('.sidebar').hidden=true;
  document.querySelector('.main').hidden=true;
  document.querySelector('.mobile-nav').hidden=true;
  initializeCloudAuth();
}else{
  if(initialRateSnapshotNeeded){recordBalanceSnapshot(today);saveState();}
  if(state.settings.theme==='dark')document.body.classList.add('dark');
  updateProfileDisplay();
  navigate('home');
}
