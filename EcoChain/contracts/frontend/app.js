/* EcoChain client. All application records come from the connected Sepolia contract. */
const TARGET_CHAIN_ID = 11155111n;
const TARGET_CHAIN_HEX = '0xaa36a7';
const WASTE_TYPES = ['Plastic', 'Paper', 'Metal', 'Glass', 'E-Waste', 'Organic', 'Other'];
const TYPE_CLASSES = ['plastic', 'paper', 'metal', 'plastic', 'ewaste', 'green', 'other'];
const state = {
  provider: null,
  signer: null,
  contract: null,
  account: null,
  chainId: null,
  contractVersion: 0,
  collector: false,
  owner: false,
  selectedRequestId: null,
  selectedRequest: null,
  selectedCitizenApprovedCount: 0,
  rewardRates: []
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const text = (selector, value) => { const node = $(selector); if (node) node.textContent = String(value); };
const amountKg = (grams) => Number(grams) / 1000;
const shortAddress = (address) => `${address.slice(0, 6)}...${address.slice(-4)}`;
const formatKg = (grams) => `${amountKg(grams).toLocaleString(undefined, { maximumFractionDigits: 3 })} kg`;
const rateFor = (type) => Number(state.rewardRates[Number(type)] || 0);

function showToast(message, kind = 'info') {
  const node = $('#toast');
  if (!node) return;
  node.textContent = message;
  node.dataset.kind = kind;
  node.classList.add('show');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => node.classList.remove('show'), 5000);
}

function setTxStatus(message = '', hash = '') {
  const node = $('#tx-status');
  if (!node) return;
  node.replaceChildren(document.createTextNode(message));
  if (hash) {
    node.append(document.createTextNode(' '));
    const link = document.createElement('a');
    link.href = `https://sepolia.etherscan.io/tx/${hash}`;
    link.target = '_blank';
    link.rel = 'noreferrer';
    link.textContent = 'View transaction';
    node.append(link);
  }
}

function readableError(error) {
  const message = error?.shortMessage || error?.reason || error?.info?.error?.message || error?.message || 'Unknown wallet or contract error.';
  if (/user rejected|user denied|ACTION_REJECTED/i.test(message)) return 'Transaction rejected in MetaMask.';
  if (/insufficient funds|intrinsic gas/i.test(message)) return 'Insufficient Sepolia ETH for gas.';
  if (/only authorized collectors/i.test(message)) return 'This wallet is not an authorized collector.';
  if (/only owner/i.test(message)) return 'This wallet is not the contract owner.';
  if (/verified weight required/i.test(message)) return 'This deployed contract needs the v3 upgrade before detailed verification is available.';
  return message.replace(/^execution reverted: /i, '');
}

function setMode() {
  const connected = Boolean(state.account && state.chainId === TARGET_CHAIN_ID);
  const current = connected && state.contractVersion >= 3;
  $('#mode-bar')?.classList.toggle('live-mode', connected);
  text('#mode-message', !connected
    ? 'Connect MetaMask on Sepolia to load contract records.'
    : current
      ? 'Sepolia connected · EcoChain v3 · on-chain records'
      : 'Pre-v3 contract detected · reads are available; detailed submissions and verification require v3.');
  text('#profile-role', connected ? (state.owner ? 'Contract owner' : state.collector ? 'Authorized collector' : 'Connected wallet') : 'No wallet connected');
  const formEnabled = Boolean(current);
  $$('#submission-form input, #submission-form select, #submission-form textarea, #submission-form button').forEach((control) => { control.disabled = !formEnabled; });
  $('#submit-status') && (text('#submit-status', current ? 'SEPOLIA V3' : connected ? 'V3 CONTRACT REQUIRED' : 'WALLET REQUIRED'));
  $('#approve-btn') && ($('#approve-btn').disabled = !current || !state.collector || !state.selectedRequest);
  $('#reject-btn') && ($('#reject-btn').disabled = !current || !state.collector || !state.selectedRequest);
  $('#manage-rates-btn') && ($('#manage-rates-btn').disabled = !current || !state.owner);
  $('#manage-co2-btn') && ($('#manage-co2-btn').disabled = !current || !state.owner);
  $('#manage-collectors-btn') && ($('#manage-collectors-btn').disabled = !current || !state.owner);
  $('#redemption-form button') && ($('#redemption-form button').disabled = !connected);
}

async function refreshNetwork() {
  if (!state.provider) return;
  const network = await state.provider.getNetwork();
  state.chainId = network.chainId;
  text('#network-label', state.chainId === TARGET_CHAIN_ID ? 'Ethereum Sepolia' : `Wrong network · ${state.chainId}`);
  $('#network-pill')?.classList.toggle('wrong-network', state.chainId !== TARGET_CHAIN_ID);
  updateWalletButton();
  setMode();
}

function updateWalletButton() {
  const button = $('#wallet-btn');
  if (!button) return;
  if (!state.account) {
    button.textContent = 'Connect wallet';
    button.classList.remove('switch-button');
  } else if (state.chainId !== TARGET_CHAIN_ID) {
    button.textContent = 'Switch to Sepolia';
    button.classList.add('switch-button');
  } else {
    button.textContent = 'Disconnect';
    button.classList.remove('switch-button');
  }
}

async function connectWallet() {
  if (!window.ethereum) return showToast('MetaMask was not detected in this browser.', 'error');
  if (!window.ethers || !window.ECOCHAIN_ABI || !window.ECOCHAIN_ADDRESS) return showToast('The ethers.js library or contract configuration did not load.', 'error');
  try {
    state.provider = new ethers.BrowserProvider(window.ethereum);
    const accounts = await state.provider.send('eth_requestAccounts', []);
    state.account = accounts[0] || null;
    if (!state.account) return showToast('No wallet account was returned.', 'error');
    state.signer = await state.provider.getSigner();
    state.contract = new ethers.Contract(window.ECOCHAIN_ADDRESS, window.ECOCHAIN_ABI, state.signer);
    try { state.contractVersion = Number(await state.contract.version()); }
    catch { state.contractVersion = 0; }
    await refreshNetwork();
    if (state.chainId !== TARGET_CHAIN_ID) {
      showToast('Wallet connected. Switch to Ethereum Sepolia to read EcoChain data.', 'error');
      return;
    }
    text('#account-avatar', shortAddress(state.account));
    text('#profile-initials', state.account.slice(2, 4).toUpperCase());
    text('#profile-name', shortAddress(state.account));
    text('#live-account', `Connected wallet ${shortAddress(state.account)} · ${state.contractVersion >= 3 ? 'EcoChain v3' : 'pre-v3 contract'}`);
    state.collector = Boolean(await state.contract.collectors(state.account).catch(() => false));
    const ownerAddress = await state.contract.owner().catch(() => '');
    state.owner = Boolean(ownerAddress && ownerAddress.toLowerCase() === state.account.toLowerCase());
    setMode();
    await refreshLiveData();
    if (state.contractVersion < 3) showToast('Pre-v3 contract: existing chain records are readable, but v3 is required for descriptions and measured weights.', 'error');
    else showToast(`Connected to EcoChain v${state.contractVersion} on Sepolia.`);
  } catch (error) {
    showToast(readableError(error), 'error');
  }
}

function disconnectWallet() {
  state.provider = null;
  state.signer = null;
  state.contract = null;
  state.account = null;
  state.chainId = null;
  state.contractVersion = 0;
  state.collector = false;
  state.owner = false;
  state.selectedRequestId = null;
  state.selectedRequest = null;
  state.selectedCitizenApprovedCount = 0;
  state.rewardRates = [];
  text('#account-avatar', '--');
  text('#profile-initials', '--');
  text('#profile-name', 'Wallet not connected');
  text('#profile-role', 'No wallet connected');
  text('#live-account', 'Connect a Sepolia wallet to load your on-chain activity.');
  text('#mode-message', 'Connect MetaMask on Sepolia to load contract records.');
  text('#points-value', 'N/A');
  text('#citizen-waste-value', 'N/A');
  text('#approved-value', 'N/A');
  text('#co2-value', 'N/A');
  text('#balance-value', 'N/A');
  text('#global-waste-value', 'N/A');
  text('#global-completed-value', 'N/A');
  text('#global-citizen-value', 'N/A');
  text('#global-co2-value', 'N/A');
  text('#admin-citizen-count', 'N/A');
  text('#admin-collector-count', 'N/A');
  text('#admin-completed-count', 'N/A');
  text('#admin-points-issued', 'N/A');
  $('#rate-list').innerHTML = '<p class="empty-state">Connect the contract owner wallet to view settings.</p>';
  $('#co2-factor-list').innerHTML = '<p class="empty-state">Connect the contract owner wallet to view CO2 factors.</p>';
  $('#collector-list').innerHTML = '<p class="empty-state">Connect the contract owner wallet to view collector access.</p>';
  $('#category-breakdown').innerHTML = '<p class="empty-state">Connect wallet to load verified category totals.</p>';
  $('#impact-svg').hidden = true;
  $('#chart-empty').hidden = false;
  text('#chart-empty', 'Connect a Sepolia wallet to load verified activity.');
  $('#history-body').innerHTML = '<tr><td colspan="6" class="empty-state">Connect a wallet to load your on-chain recycling history.</td></tr>';
  $('#request-list').innerHTML = '<p class="empty-state">Connect an authorized Sepolia collector wallet to load pending requests.</p>';
  $('#collector-history').innerHTML = '<p class="empty-state">Connect an authorized collector wallet to load processed requests.</p>';
  $('#reward-ledger').innerHTML = '<p class="empty-state">Connect wallet to load reward transactions.</p>';
  text('#review-id', '--');
  text('#review-citizen', 'Select a pending request');
  text('#review-category', '--');
  text('#review-description', '--');
  text('#review-quantity', '--');
  text('#review-hash', '--');
  text('#review-status', 'Awaiting selection');
  text('#calculated-points', '--');
  text('#queue-count', 'N/A');
  setTxStatus('No blockchain transaction has been submitted.');
  setMode();
  updateWalletButton();
}

async function switchToSepolia() {
  try {
    await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: TARGET_CHAIN_HEX }] });
    await refreshNetwork();
    if (state.chainId === TARGET_CHAIN_ID) await connectWalletReadCurrentAccount();
  } catch (error) { showToast(readableError(error), 'error'); }
}

async function connectWalletReadCurrentAccount() {
  if (!state.account) return;
  state.signer = await state.provider.getSigner();
  state.contract = new ethers.Contract(window.ECOCHAIN_ADDRESS, window.ECOCHAIN_ABI, state.signer);
  try { state.contractVersion = Number(await state.contract.version()); } catch { state.contractVersion = 0; }
  state.collector = Boolean(await state.contract.collectors(state.account).catch(() => false));
  const ownerAddress = await state.contract.owner().catch(() => '');
  state.owner = Boolean(ownerAddress && ownerAddress.toLowerCase() === state.account.toLowerCase());
  setMode();
  await refreshLiveData();
}

async function ensureV3() {
  if (!state.account || !state.contract) {
    showToast('Connect a Sepolia wallet before submitting a transaction.', 'error');
    return false;
  }
  if (state.chainId !== TARGET_CHAIN_ID) {
    await switchToSepolia();
    return false;
  }
  if (state.contractVersion < 3) {
    showToast('This deployed contract is legacy. Deploy EcoChain v3 and update ECOCHAIN_ADDRESS before writing.', 'error');
    return false;
  }
  return true;
}

function requestValue(request, name, index) {
  return request?.[name] !== undefined ? request[name] : request?.[index];
}

async function getRequest(id) {
  const raw = state.contractVersion >= 3
    ? await state.contract.getRequestDetails(id)
    : await state.contract.getRequest(id);
  return {
    id: requestValue(raw, 'id', 0),
    citizen: requestValue(raw, 'citizen', 1),
    wasteType: Number(requestValue(raw, 'wasteType', 2)),
    quantityGrams: requestValue(raw, 'quantityGrams', 3),
    evidenceHash: requestValue(raw, 'evidenceHash', 4),
    status: Number(requestValue(raw, 'status', 5)),
    pointsAwarded: requestValue(raw, 'pointsAwarded', 6),
    qualityScore: Number(requestValue(raw, 'qualityScore', 7)),
    submittedAt: Number(requestValue(raw, 'submittedAt', 8)),
    verifiedAt: Number(requestValue(raw, 'verifiedAt', 9)),
    rejectionReason: requestValue(raw, 'rejectionReason', 10) || '',
    description: requestValue(raw, 'description', 11) || '',
    verifiedWasteType: Number(requestValue(raw, 'verifiedWasteType', 12) ?? requestValue(raw, 'wasteType', 2)),
    verifiedDescription: requestValue(raw, 'verifiedDescription', 13) || '',
    verifiedQuantityGrams: requestValue(raw, 'verifiedQuantityGrams', 14) || 0
  };
}

async function loadLatestRequests(limit = 200) {
  const count = Number(await state.contract.requestCount());
  const first = Math.max(1, count - limit + 1);
  const records = [];
  const ids = [];
  for (let id = count; id >= first; id--) ids.push(id);
  for (let start = 0; start < ids.length; start += 10) {
    const batch = await Promise.all(ids.slice(start, start + 10).map(async (id) => {
      try { return await getRequest(id); } catch (error) { console.warn(`Request ${id} could not be read`, error); return null; }
    }));
    records.push(...batch.filter(Boolean));
  }
  return { records, count, partial: count > limit };
}

function renderHistory(records) {
  const own = records.filter((request) => request.citizen.toLowerCase() === state.account.toLowerCase()).slice(0, 10);
  const body = $('#history-body');
  if (!own.length) {
    body.innerHTML = '<tr><td colspan="6" class="empty-state">No submissions found in the loaded on-chain records.</td></tr>';
    return;
  }
  body.innerHTML = own.map((request) => {
    const completed = request.status === 1;
    const rejected = request.status === 2;
    const label = completed ? (state.contractVersion >= 3 ? 'Completed' : 'Approved · legacy') : rejected ? 'Rejected' : 'Pending';
    const css = completed ? 'approved' : rejected ? 'rejected' : 'pending';
    const type = completed && state.contractVersion >= 3 ? request.verifiedWasteType : request.wasteType;
    const quantity = completed && state.contractVersion >= 3 ? request.verifiedQuantityGrams : request.quantityGrams;
    const category = `${WASTE_TYPES[type] || 'Unknown'}${type === 6 ? `: ${request.verifiedDescription || request.description}` : ''}`;
    return `<tr><td><span class="submission-id">#EC-${String(request.id).padStart(4, '0')}</span></td><td>${esc(category)}</td><td>${esc(formatKg(quantity))}</td><td>${request.submittedAt ? new Date(request.submittedAt * 1000).toLocaleDateString() : '—'}</td><td class="reward">${completed ? `+${esc(request.pointsAwarded)} pts` : '—'}</td><td><span class="status ${css}">${esc(label)}</span></td></tr>`;
  }).join('');
}

function renderCollectorHistory(records) {
  const processed = records.filter((request) => request.status === 1 || request.status === 2).slice(0, 8);
  $('#collector-history').innerHTML = processed.length ? processed.map((request) => {
    const completed = request.status === 1;
    const category = completed && state.contractVersion >= 3 ? request.verifiedWasteType : request.wasteType;
    const weight = completed && state.contractVersion >= 3 ? request.verifiedQuantityGrams : request.quantityGrams;
    const detail = completed && state.contractVersion >= 3 ? ` · ${esc(formatKg(weight))} · +${esc(request.pointsAwarded)} pts` : ` · ${esc(formatKg(weight))}`;
    const label = completed ? (state.contractVersion >= 3 ? 'Completed' : 'Approved · legacy') : 'Rejected';
    const description = category === 6 ? `: ${request.verifiedDescription || request.description || 'Other material'}` : '';
    return `<div class="collector-history-row"><span>#EC-${String(request.id).padStart(4, '0')} · ${esc(WASTE_TYPES[category] || 'Unknown')}${esc(description)}${detail}</span><strong class="status ${completed ? 'approved' : 'rejected'}">${esc(label)}</strong></div>`;
  }).join('') : '<p class="empty-state">No processed requests in the loaded records.</p>';
}

function renderQueue(records, partial) {
  const list = $('#request-list');
  if (!state.collector) {
    text('#queue-status', state.contractVersion < 3 ? 'LEGACY READ-ONLY' : 'COLLECTOR REQUIRED');
    text('#queue-count', '0');
    list.innerHTML = '<p class="empty-state">This wallet is not an authorized collector.</p>';
    $('#collector-history').innerHTML = '<p class="empty-state">Authorized collector wallet required.</p>';
    return;
  }
  renderCollectorHistory(records);
  const pending = records.filter((request) => request.status === 0);
  text('#queue-count', String(pending.length));
  text('#queue-status', partial ? 'LATEST REQUESTS' : 'ON-CHAIN RECORDS');
  if (!pending.length) {
    list.innerHTML = `<p class="empty-state">${partial ? 'No pending requests among the latest records loaded.' : 'No pending requests.'}</p>`;
    return;
  }
  list.innerHTML = pending.map((request) => `<button class="request-item${Number(request.id) === Number(state.selectedRequestId) ? ' selected' : ''}" data-request-id="${esc(request.id)}"><span class="category-badge ${TYPE_CLASSES[request.wasteType] || 'plastic'}">●</span><span class="request-copy"><strong>#EC-${String(request.id).padStart(4, '0')} · ${esc(WASTE_TYPES[request.wasteType] || 'Unknown')}</strong><small>${esc(shortAddress(request.citizen))} · est. ${esc(formatKg(request.quantityGrams))}</small></span><span class="request-arrow">→</span></button>`).join('');
  list.querySelectorAll('.request-item').forEach((button) => button.addEventListener('click', () => selectRequest(button.dataset.requestId)));
}

async function selectRequest(id) {
  try {
    state.selectedRequest = await getRequest(id);
    state.selectedRequestId = Number(id);
    state.selectedCitizenApprovedCount = state.contractVersion >= 3
      ? Number(await state.contract.approvedSubmissions(state.selectedRequest.citizen))
      : 0;
    const request = state.selectedRequest;
    text('#review-id', `#EC-${String(id).padStart(4, '0')}`);
    text('#review-citizen', shortAddress(request.citizen));
    text('#review-category', `${WASTE_TYPES[request.wasteType] || 'Unknown'}${request.wasteType === 6 && request.description ? ` · ${request.description}` : ''}`);
    text('#review-description', request.description || 'No citizen description supplied.');
    text('#review-quantity', formatKg(request.quantityGrams));
    text('#review-hash', `${request.evidenceHash.slice(0, 10)}...${request.evidenceHash.slice(-8)}`);
    text('#classification-status', 'Unavailable · manual collector review only');
    text('#review-status', request.status === 0 ? 'Pending' : request.status === 1 ? 'Completed' : 'Rejected');
    $('#verified-waste-type').value = String(request.wasteType);
    $('#verified-quantity').value = state.contractVersion >= 3 && request.verifiedQuantityGrams > 0
      ? amountKg(request.verifiedQuantityGrams)
      : amountKg(request.quantityGrams);
    $('#verified-other-material').value = request.wasteType === 6 ? request.description : '';
    $('#quality-score').value = '';
    text('#calculated-points', '--');
    text('#review-note', state.contractVersion >= 3 ? 'Enter the actual category, measured weight and manual quality score.' : 'Legacy record view only. Upgrade the contract to record verified weight.');
    $('#verified-other-field').hidden = Number($('#verified-waste-type').value) !== 6;
    setMode();
    calculateReward();
    $$('.request-item').forEach((button) => button.classList.toggle('selected', Number(button.dataset.requestId) === Number(id)));
  } catch (error) { showToast(`Unable to load request: ${readableError(error)}`, 'error'); }
}

function renderCategoryBreakdown() {
  if (state.contractVersion < 3) {
    $('#category-breakdown').innerHTML = '<p class="empty-state">Category totals require the v3 contract aggregate fields.</p>';
    return;
  }
  const values = [];
  for (let type = 0; type < WASTE_TYPES.length; type++) {
    values.push(state.contract.wasteGramsByType(type).then((grams) => ({ type, grams: BigInt(grams) })));
  }
  Promise.all(values).then((items) => {
    const nonzero = items.filter((item) => item.grams > 0n);
    $('#category-breakdown').innerHTML = nonzero.length
      ? nonzero.map(({ type, grams }) => `<div class="category-row"><span>${esc(WASTE_TYPES[type])}</span><strong>${esc(formatKg(grams))}</strong></div>`).join('')
      : '<p class="empty-state">No completed collections have been recorded.</p>';
  }).catch((error) => {
    console.warn('Category totals unavailable', error);
    $('#category-breakdown').innerHTML = '<p class="empty-state">Category totals could not be read from this contract.</p>';
  });
}

function renderMonthlyChart(records) {
  const completed = records.filter((request) => request.status === 1 && request.verifiedAt > 0);
  const svg = $('#impact-svg');
  const empty = $('#chart-empty');
  if (!completed.length) {
    svg.hidden = true;
    $('#monthly-labels').innerHTML = '';
    $('#monthly-area').setAttribute('d', '');
    $('#monthly-line').setAttribute('d', '');
    empty.hidden = false;
    empty.textContent = 'No verified monthly records are available in the loaded on-chain history.';
    return;
  }
  const now = new Date();
  const months = [];
  for (let offset = 5; offset >= 0; offset--) {
    const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    months.push({ date, grams: 0n });
  }
  completed.forEach((request) => {
    const date = new Date(request.verifiedAt * 1000);
    const month = months.find((entry) => entry.date.getFullYear() === date.getFullYear() && entry.date.getMonth() === date.getMonth());
    if (month) month.grams += BigInt(state.contractVersion >= 3 ? request.verifiedQuantityGrams : request.quantityGrams);
  });
  if (months.every(({ grams }) => grams === 0n)) {
    svg.hidden = true;
    $('#monthly-labels').innerHTML = '';
    $('#monthly-area').setAttribute('d', '');
    $('#monthly-line').setAttribute('d', '');
    empty.hidden = false;
    empty.textContent = 'No completed collections in the most recent six calendar months.';
    return;
  }
  const max = Math.max(1, ...months.map(({ grams }) => Number(grams)));
  const points = months.map(({ grams }, index) => ({ x: index * 120, y: 180 - (Number(grams) / max) * 145 }));
  const line = points.map(({ x, y }, index) => `${index ? 'L' : 'M'}${x},${y.toFixed(1)}`).join(' ');
  const area = `${line} L600,210 L0,210 Z`;
  $('#monthly-line').setAttribute('d', line);
  $('#monthly-area').setAttribute('d', area);
  $('#monthly-labels').innerHTML = months.map(({ date }) => `<span>${esc(date.toLocaleDateString(undefined, { month: 'short' }))}</span>`).join('');
  empty.hidden = true;
  svg.hidden = false;
}

async function renderRewardLedger() {
  const node = $('#reward-ledger');
  if (state.contractVersion < 3) {
    node.innerHTML = '<p class="empty-state">Reward transaction history requires EcoChain v3.</p>';
    return;
  }
  try {
    const count = Number(await state.contract.rewardTransactionCount(state.account));
    const first = Math.max(0, count - 20);
    const recent = await Promise.all(Array.from({ length: count - first }, (_, offset) => state.contract.getRewardTransaction(state.account, count - 1 - offset)));
    node.innerHTML = recent.length ? recent.map((entry) => {
      const delta = entry.pointsDelta ?? entry[1];
      const code = entry.rewardCode ?? entry[2];
      const time = Number(entry.timestamp ?? entry[3]);
      const isRedeem = BigInt(delta) < 0n;
      return `<div class="ledger-row"><span>${isRedeem ? 'Redeemed' : 'Earned'}${code ? ` · ${esc(code)}` : ''}</span><strong class="${isRedeem ? 'muted' : 'reward'}">${isRedeem ? '' : '+'}${esc(delta.toString())} pts</strong><small>${time ? new Date(time * 1000).toLocaleDateString() : ''}</small></div>`;
    }).join('') : '<p class="empty-state">No reward transactions recorded.</p>';
  } catch (error) {
    console.warn('Reward ledger unavailable', error);
    node.innerHTML = '<p class="empty-state">Reward transaction history could not be read.</p>';
  }
}

async function renderAdmin(records) {
  if (!state.owner) {
    text('#admin-role', 'Owner wallet required');
    for (const id of ['#admin-citizen-count', '#admin-collector-count', '#admin-completed-count', '#admin-points-issued']) text(id, '—');
    $('#rate-list').innerHTML = '<p class="empty-state">Connect the contract owner wallet to view settings.</p>';
    $('#co2-factor-list').innerHTML = '<p class="empty-state">Connect the contract owner wallet to view CO2 factors.</p>';
    $('#collector-list').innerHTML = '<p class="empty-state">Connect the contract owner wallet to view collector access.</p>';
    return;
  }
  text('#admin-role', 'Owner wallet connected');
  if (state.contractVersion >= 3) {
    const [citizens, collectors, completed, issued, redeemed] = await Promise.all([
      state.contract.totalCitizenCount(), state.contract.totalCollectorCount(), state.contract.totalCompletedCollections(),
      state.contract.totalPointsIssued(), state.contract.totalPointsRedeemed()
    ]);
    text('#admin-citizen-count', citizens.toString());
    text('#admin-collector-count', collectors.toString());
    text('#admin-completed-count', completed.toString());
    text('#admin-points-issued', (BigInt(issued) - BigInt(redeemed)).toString());
  } else {
    for (const id of ['#admin-citizen-count', '#admin-collector-count', '#admin-completed-count', '#admin-points-issued']) text(id, 'Not exposed by legacy contract');
  }
  const rateRows = await Promise.all(WASTE_TYPES.map(async (name, type) => {
    try { const rate = await state.contract.rewardRate(type); state.rewardRates[type] = Number(rate); return `<div><strong>${esc(name)}</strong><span>${rate.toString()} pts / kg</span></div>`; }
    catch { return `<div><strong>${esc(name)}</strong><span>Not configured</span></div>`; }
  }));
  $('#rate-list').innerHTML = rateRows.join('');
  const factorRows = await Promise.all(WASTE_TYPES.map(async (name, type) => {
    try {
      const factor = await state.contract.co2Factor(type);
      return `<div><strong>${esc(name)}</strong><span>${BigInt(factor) > 0n ? `${factor.toString()} g CO2 / kg (estimate)` : 'Not configured'}</span></div>`;
    } catch { return `<div><strong>${esc(name)}</strong><span>Not available in legacy contract</span></div>`; }
  }));
  $('#co2-factor-list').innerHTML = factorRows.join('');
  try {
    const events = await state.contract.queryFilter(state.contract.filters.CollectorUpdated());
    const latest = new Map();
    events.forEach((event) => latest.set(event.args.collector.toLowerCase(), Boolean(event.args.authorized)));
    const active = [...latest].filter(([, authorized]) => authorized).map(([address]) => address);
    $('#collector-list').innerHTML = active.length
      ? active.map((address) => `<div><span class="profile-initials">${esc(address.slice(2, 4).toUpperCase())}</span><span><strong>${esc(shortAddress(address))}</strong><small>Authorized on contract</small></span><span class="access-dot"></span></div>`).join('')
      : '<p class="empty-state">No collector addresses have been authorized.</p>';
  } catch (error) {
    console.warn('Collector event history unavailable', error);
    $('#collector-list').innerHTML = '<p class="empty-state">Collector event history could not be read from the current RPC.</p>';
  }
  void records;
}

async function refreshLiveData() {
  if (!state.contract || !state.account || state.chainId !== TARGET_CHAIN_ID) return;
  try {
    const [stats, totalWaste, totalPoints, recordsResult] = await Promise.all([
      state.contract.getCitizenStats(state.account),
      state.contract.totalWasteGrams(),
      state.contract.totalPointsIssued(),
      loadLatestRequests()
    ]);
    const { records, count, partial } = recordsResult;
    const completed = records.filter((request) => request.status === 1);
    const ownCompleted = completed.filter((request) => request.citizen.toLowerCase() === state.account.toLowerCase());
    const citizenWaste = state.contractVersion >= 3
      ? await state.contract.citizenWasteGrams(state.account)
      : partial ? null : ownCompleted.reduce((sum, request) => sum + BigInt(request.quantityGrams), 0n);
    state.rewardRates = await Promise.all(WASTE_TYPES.map(async (_, type) => {
      try { return Number(await state.contract.rewardRate(type)); } catch { return 0; }
    }));
    text('#points-value', BigInt(stats.points).toLocaleString());
    text('#balance-value', `${BigInt(stats.points).toLocaleString()} points`);
    text('#points-source', 'Live contract balance');
    text('#approved-value', BigInt(stats.approvedCount).toString());
    text('#approved-source', 'Completed on-chain requests');
    text('#citizen-waste-value', citizenWaste === null ? 'N/A' : formatKg(citizenWaste));
    text('#waste-source', state.contractVersion >= 3 ? 'Collector-measured weight' : partial ? 'Legacy weight total unavailable for partial record scan' : 'Legacy approved submitted weight');
    text('#global-waste-value', formatKg(totalWaste));
    text('#global-waste-label', state.contractVersion >= 3 ? 'collector-measured verified waste' : 'legacy approved submitted weight');
    text('#global-completed-value', state.contractVersion >= 3 ? (await state.contract.totalCompletedCollections()).toString() : partial ? 'N/A' : String(completed.length));
    text('#global-citizen-value', state.contractVersion >= 3 ? (await state.contract.totalCitizenCount()).toString() : 'N/A');
    const pointsRedeemed = state.contractVersion >= 3 ? await state.contract.totalPointsRedeemed() : 0n;
    if (state.contractVersion >= 3 && state.owner) text('#admin-points-issued', (BigInt(totalPoints) - BigInt(pointsRedeemed)).toString());

    let co2Configured = false;
    if (state.contractVersion >= 3) {
      const factors = await Promise.all(WASTE_TYPES.map((_, type) => state.contract.co2Factor(type)));
      co2Configured = factors.some((factor) => BigInt(factor) > 0n);
    }
    if (co2Configured) {
      const globalCO2 = await state.contract.totalCO2SavedGrams();
      const citizenCO2 = await state.contract.citizenCO2SavedGrams(state.account);
      text('#global-co2-value', `${(Number(globalCO2) / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} kg`);
      text('#co2-value', `${(Number(citizenCO2) / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} kg`);
      text('#co2-source', 'Estimate · owner-configured factors');
    } else {
      text('#global-co2-value', 'N/A');
      text('#co2-value', 'N/A');
      text('#co2-source', 'No conversion factors configured');
    }
    text('#reward-source', 'Live contract balance');
    text('#live-account', `Connected wallet ${shortAddress(state.account)} · ${count.toLocaleString()} on-chain submissions`);
    renderHistory(records);
    renderQueue(records, partial);
    const chartCaption = $('.activity-panel .panel-heading p');
    if (chartCaption) chartCaption.textContent = partial ? `Recent monthly totals from the latest ${records.length} contract requests` : 'Monthly totals from completed on-chain requests';
    renderMonthlyChart(records);
    renderCategoryBreakdown();
    await renderRewardLedger();
    await renderAdmin(records);
    setMode();
    if (partial) showToast(`Loaded the latest ${records.length} of ${count} requests; older requests are not included in lists.`, 'info');
  } catch (error) {
    showToast(`Contract read failed: ${readableError(error)}`, 'error');
    text('#live-account', `Connected wallet ${shortAddress(state.account)} · contract reads failed`);
  }
}

async function hashEvidence(file) {
  return ethers.keccak256(new Uint8Array(await file.arrayBuffer()));
}

async function submitWaste(event) {
  event.preventDefault();
  if (!(await ensureV3())) return;
  const formNode = event.currentTarget;
  const form = new FormData(formNode);
  const type = Number(form.get('wasteType'));
  const quantity = Number(form.get('quantity'));
  const description = String(form.get('description') || '').trim();
  const otherMaterial = String(form.get('otherMaterial') || '').trim();
  const file = $('#evidence').files[0];
  if (!Number.isFinite(quantity) || quantity <= 0) return showToast('Enter an estimated weight greater than zero.', 'error');
  if (!description) return showToast('Describe the submitted waste.', 'error');
  if (type === 6 && !otherMaterial) return showToast('Describe the specific Other material.', 'error');
  if (!file) return showToast('Select an evidence photo. This contract stores its hash, not the image itself.', 'error');
  try {
    const grams = BigInt(Math.round(quantity * 1000));
    const fullDescription = type === 6 ? `${otherMaterial}: ${description}` : description;
    if (fullDescription.length > 500) return showToast('Combined material and waste description must be 500 characters or fewer.', 'error');
    const evidenceHash = await hashEvidence(file);
    const tx = await state.contract.submitWasteWithDescription(type, grams, evidenceHash, fullDescription);
    setTxStatus(`Submission pending confirmation · ${tx.hash}`, tx.hash);
    showToast('Submission transaction sent. Waiting for Sepolia confirmation.');
    await tx.wait();
    setTxStatus('Submission confirmed on Sepolia.', tx.hash);
    showToast('Waste submission confirmed on Sepolia.');
    formNode.reset();
    $('#citizen-other-field').hidden = true;
    await refreshLiveData();
  } catch (error) {
    setTxStatus(`Submission failed: ${readableError(error)}`);
    showToast(readableError(error), 'error');
  }
}

function calculateReward() {
  const type = Number($('#verified-waste-type').value);
  const kg = Number($('#verified-quantity').value);
  const score = Number($('#quality-score').value);
  const rate = rateFor(type);
  if (!kg || kg <= 0 || !score || score < 1 || score > 100 || !rate) {
    text('#calculated-points', rate ? '--' : 'Rate not configured');
    return;
  }
  let points = Math.floor(Math.round(kg * 1000) * rate * score / 100000);
  if ((state.selectedCitizenApprovedCount + 1) % 5 === 0) points += 25;
  text('#calculated-points', `${points.toLocaleString()} pts`);
}

async function approveWaste() {
  if (!(await ensureV3()) || !state.collector) return showToast('An authorized v3 collector wallet is required.', 'error');
  if (!state.selectedRequest || state.selectedRequest.status !== 0) return showToast('Select a pending request first.', 'error');
  const type = Number($('#verified-waste-type').value);
  const quantity = Number($('#verified-quantity').value);
  const quality = Number($('#quality-score').value);
  const otherMaterial = String($('#verified-other-material').value || '').trim();
  if (!quantity || quantity <= 0) return showToast('Enter the actual measured weight.', 'error');
  if (!quality || quality < 1 || quality > 100) return showToast('Enter a manual collector quality score from 1 to 100.', 'error');
  if (type === 6 && !otherMaterial) return showToast('Describe the collector-verified Other material.', 'error');
  try {
    const grams = BigInt(Math.round(quantity * 1000));
    const verifiedDescription = type === 6 ? otherMaterial : '';
    const tx = await state.contract.verifyWasteDetailed(state.selectedRequestId, type, grams, verifiedDescription, quality);
    setTxStatus(`Collector verification pending · ${tx.hash}`, tx.hash);
    showToast('Verification submitted. Waiting for Sepolia confirmation.');
    await tx.wait();
    setTxStatus('Waste verification and reward confirmed on Sepolia.', tx.hash);
    showToast('Waste marked completed. Reward issued from measured weight and configured category rate.');
    state.selectedRequest = null;
    state.selectedRequestId = null;
    await refreshLiveData();
  } catch (error) {
    setTxStatus(`Verification failed: ${readableError(error)}`);
    showToast(readableError(error), 'error');
  }
}

async function rejectWaste() {
  if (!(await ensureV3()) || !state.collector) return showToast('An authorized v3 collector wallet is required.', 'error');
  if (!state.selectedRequest || state.selectedRequest.status !== 0) return showToast('Select a pending request first.', 'error');
  const reason = window.prompt('Reason for rejection:');
  if (!reason?.trim()) return;
  try {
    const tx = await state.contract.rejectWaste(state.selectedRequestId, reason.trim());
    setTxStatus(`Rejection pending confirmation · ${tx.hash}`, tx.hash);
    await tx.wait();
    setTxStatus('Rejection confirmed on Sepolia.', tx.hash);
    showToast('Waste request rejected on Sepolia.');
    state.selectedRequest = null;
    state.selectedRequestId = null;
    await refreshLiveData();
  } catch (error) {
    setTxStatus(`Rejection failed: ${readableError(error)}`);
    showToast(readableError(error), 'error');
  }
}

async function redeem(event) {
  event.preventDefault();
  if (!state.account || !state.contract || state.chainId !== TARGET_CHAIN_ID) return showToast('Connect a Sepolia wallet to redeem points.', 'error');
  const formNode = event.currentTarget;
  const points = BigInt($('#redeem-points').value || 0);
  const rewardCode = $('#reward-code').value.trim();
  if (points <= 0n || !rewardCode) return showToast('Enter a positive points amount and a configured fulfillment code.', 'error');
  try {
    const tx = await state.contract.redeemRewards(points, rewardCode);
    setTxStatus(`Redemption pending confirmation · ${tx.hash}`, tx.hash);
    await tx.wait();
    setTxStatus('Redemption recorded on Sepolia.', tx.hash);
    showToast('Redemption recorded on-chain. Fulfillment remains external to this contract.');
    formNode.reset();
    await refreshLiveData();
  } catch (error) {
    setTxStatus(`Redemption failed: ${readableError(error)}`);
    showToast(readableError(error), 'error');
  }
}

async function manageCollectors() {
  if (!(await ensureV3()) || !state.owner) return showToast('Connect the v3 contract owner wallet to manage collectors.', 'error');
  const address = window.prompt('Collector wallet address:');
  if (!address || !ethers.isAddress(address)) return showToast('Enter a valid Ethereum address.', 'error');
  try {
    const tx = await state.contract.setCollector(address, true);
    setTxStatus(`Collector authorization pending · ${tx.hash}`, tx.hash);
    await tx.wait();
    setTxStatus('Collector authorization confirmed on Sepolia.', tx.hash);
    await refreshLiveData();
  } catch (error) { showToast(readableError(error), 'error'); }
}

async function manageRates() {
  if (!(await ensureV3()) || !state.owner) return showToast('Connect the v3 contract owner wallet to manage rates.', 'error');
  const category = window.prompt(`Waste category (${WASTE_TYPES.join(', ')}):`, 'Plastic');
  const type = WASTE_TYPES.indexOf(category);
  if (type < 0) return showToast('Choose an exact category name from the list.', 'error');
  const rawRate = window.prompt('Configured points per kilogram (positive whole number):');
  if (!rawRate || !/^\d+$/.test(rawRate) || BigInt(rawRate) <= 0n) return showToast('Enter a positive whole-number rate.', 'error');
  try {
    const tx = await state.contract.setRewardRate(type, BigInt(rawRate));
    setTxStatus(`Reward rate update pending · ${tx.hash}`, tx.hash);
    await tx.wait();
    setTxStatus('Reward rate update confirmed on Sepolia.', tx.hash);
    await refreshLiveData();
  } catch (error) { showToast(readableError(error), 'error'); }
}

async function manageCO2Factors() {
  if (!(await ensureV3()) || !state.owner) return showToast('Connect the v3 contract owner wallet to configure factors.', 'error');
  const category = window.prompt(`Waste category (${WASTE_TYPES.join(', ')}):`, 'Plastic');
  const type = WASTE_TYPES.indexOf(category);
  if (type < 0) return showToast('Choose an exact category name from the list.', 'error');
  const rawFactor = window.prompt('Estimated CO2 grams avoided per kg. Enter 0 to disable; use a documented factor:');
  if (rawFactor === null || !/^\d+$/.test(rawFactor)) return showToast('Enter a non-negative whole-number factor.', 'error');
  try {
    const tx = await state.contract.setCO2Factor(type, BigInt(rawFactor));
    setTxStatus(`CO2 estimate factor update pending · ${tx.hash}`, tx.hash);
    await tx.wait();
    setTxStatus('CO2 estimate factor update confirmed on Sepolia.', tx.hash);
    showToast('Factor saved. Future completed requests use this estimate; past requests are unchanged.');
    await refreshLiveData();
  } catch (error) { showToast(readableError(error), 'error'); }
}

async function handleWalletButton() {
  if (!state.account) return connectWallet();
  if (state.chainId !== TARGET_CHAIN_ID) return switchToSepolia();
  disconnectWallet();
}

$('#wallet-btn')?.addEventListener('click', handleWalletButton);
$('#submission-form')?.addEventListener('submit', submitWaste);
$('#approve-btn')?.addEventListener('click', approveWaste);
$('#reject-btn')?.addEventListener('click', rejectWaste);
$('#redemption-form')?.addEventListener('submit', redeem);
$('#manage-collectors-btn')?.addEventListener('click', manageCollectors);
$('#manage-rates-btn')?.addEventListener('click', manageRates);
$('#manage-co2-btn')?.addEventListener('click', manageCO2Factors);
$('#waste-type')?.addEventListener('change', () => { $('#citizen-other-field').hidden = Number($('#waste-type').value) !== 6; });
$('#verified-waste-type')?.addEventListener('change', () => { $('#verified-other-field').hidden = Number($('#verified-waste-type').value) !== 6; calculateReward(); });
$('#verified-quantity')?.addEventListener('input', calculateReward);
$('#quality-score')?.addEventListener('input', calculateReward);
const menuToggle = $('.menu-toggle');
const mainNav = $('#main-nav');
menuToggle?.addEventListener('click', () => {
  const open = menuToggle.getAttribute('aria-expanded') === 'true';
  menuToggle.setAttribute('aria-expanded', String(!open));
  menuToggle.setAttribute('aria-label', open ? 'Open menu' : 'Close menu');
  mainNav?.classList.toggle('is-open', !open);
});
mainNav?.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => {
  menuToggle?.setAttribute('aria-expanded', 'false');
  menuToggle?.setAttribute('aria-label', 'Open menu');
  mainNav?.classList.remove('is-open');
}));
if (window.ethereum) {
  window.ethereum.on('accountsChanged', async (accounts) => {
    if (!accounts.length) return disconnectWallet();
    state.account = accounts[0];
    text('#account-avatar', shortAddress(state.account));
    text('#profile-initials', state.account.slice(2, 4).toUpperCase());
    text('#profile-name', shortAddress(state.account));
    await connectWalletReadCurrentAccount();
  });
  window.ethereum.on('chainChanged', async () => {
    if (!state.provider) return;
    await refreshNetwork();
    if (state.chainId === TARGET_CHAIN_ID) await connectWalletReadCurrentAccount();
  });
}
updateWalletButton();
setMode();

if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver((entries) => entries.forEach((entry) => {
    if (entry.isIntersecting) entry.target.classList.add('in-view');
  }), { threshold: 0.08 });
  $$('.step-card,.dashboard-stat,.panel,.reward-card').forEach((element) => {
    element.style.transition = 'opacity .5s ease, transform .5s ease';
    element.style.opacity = '0';
    element.style.transform = 'translateY(12px)';
    observer.observe(element);
  });
  const animationStyle = document.createElement('style');
  animationStyle.textContent = '.in-view{opacity:1!important;transform:none!important}';
  document.head.appendChild(animationStyle);
}
