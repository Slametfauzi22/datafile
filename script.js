const monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Ags', 'Sep', 'Okt', 'Nov', 'Des'];
let fishNames = ['guppy', 'molly', 'cupang', 'cawangBlack', 'cawangWhite'];
const fishLabels = {
    guppy: 'Guppy',
    molly: 'Molly',
    cupang: 'Cupang',
    cawangBlack: 'Cawang Black',
    cawangWhite: 'Cawang White'
};
const STORAGE_KEY = 'SHehati';
const LOGIN_KEY = 'chommellFarmLoggedIn';
const whatsappNumber = '6287727114562';

function createEmptyDailyItems() {
    return Object.fromEntries(fishNames.map((name) => [name, { income: 0, expense: 0, sold: 0 }]));
}

function safeNumber(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeDailyEntry(entry = {}) {
    const items = entry.items && typeof entry.items === 'object' ? entry.items : {};
    const normalizedItems = createEmptyDailyItems();
    fishNames.forEach((name) => {
        const item = items[name] || {};
        normalizedItems[name] = {
            income: Math.max(0, safeNumber(item.income)),
            expense: Math.max(0, safeNumber(item.expense)),
            sold: Math.max(0, safeNumber(item.sold))
        };
    });
    return { date: String(entry.date || ''), items: normalizedItems };
}

function createDefaultData() {
    return {
        monthly: monthLabels.map((month) => ({ month, income: 0, expense: 0, stock: 0 })),
        fish: Object.fromEntries(fishNames.map((name) => [name, {
            stock: 0,
            pricePerHundred: 0,
            pricePerFish: 0,
            label: fishLabels[name]
        }])),
        daily: [],
        transactions: [],
        receipt: null,
        receiptHistory: [],
        customers: [],
        queueCounter: 0,
        queueDate: ''
    };
}

function formatRupiah(value) {
    return new Intl.NumberFormat('id-ID', {
        style: 'currency',
        currency: 'IDR',
        maximumFractionDigits: 0
    }).format(Number(value) || 0);
}

function localDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function formatDateValue(dateValue, options = { day: '2-digit', month: 'long', year: 'numeric' }) {
    const parsed = new Date(`${dateValue}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return '';
    return parsed.toLocaleDateString('id-ID', options);
}

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);
}

function loadState() {
    const defaults = createDefaultData();
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return defaults;

    try {
        const parsed = JSON.parse(saved);
        const savedFishNames = parsed.fish && typeof parsed.fish === 'object'
            ? Object.keys(parsed.fish).filter((name) => typeof name === 'string' && name)
            : [];
        fishNames = Array.from(new Set([...fishNames, ...savedFishNames]));
        savedFishNames.forEach((name) => {
            if (!fishLabels[name]) fishLabels[name] = String(parsed.fish[name].label || name);
        });
        const fish = Object.fromEntries(fishNames.map((name) => [
            name,
            {
                stock: Math.max(0, safeNumber(parsed.fish?.[name]?.stock)),
                pricePerHundred: Math.max(0, safeNumber(parsed.fish?.[name]?.pricePerHundred)),
                pricePerFish: Math.max(0, safeNumber(parsed.fish?.[name]?.pricePerFish ?? safeNumber(parsed.fish?.[name]?.pricePerHundred) / 100)),
                label: String(parsed.fish?.[name]?.label || fishLabels[name] || name)
            }
        ]));
        const dailyByDate = new Map();
        (Array.isArray(parsed.daily) ? parsed.daily : []).forEach((entry) => {
            const normalized = normalizeDailyEntry(entry);
            if (!normalized.date) return;
            const existing = dailyByDate.get(normalized.date);
            if (existing) {
                fishNames.forEach((name) => {
                    ['income', 'expense', 'sold'].forEach((field) => {
                        existing.items[name][field] += normalized.items[name][field];
                    });
                });
            } else {
                dailyByDate.set(normalized.date, normalized);
            }
        });
        let daily = Array.from(dailyByDate.values())
            .filter((entry) => {
                const totals = getDailyTotals([entry]);
                return totals.income || totals.expense || totals.sold;
            })
            .sort((a, b) => a.date.localeCompare(b.date));
        const dailyTotals = getDailyTotals(daily);
        const legacyMonthly = Array.isArray(parsed.monthly) ? parsed.monthly : [];
        if (!dailyTotals.income && !dailyTotals.expense && legacyMonthly.some((month) => safeNumber(month.income) || safeNumber(month.expense))) {
            const year = new Date().getFullYear();
            daily = legacyMonthly.slice(0, 12).flatMap((month, index) => {
                const income = Math.max(0, safeNumber(month.income));
                const expense = Math.max(0, safeNumber(month.expense));
                if (!income && !expense) return [];
                const items = createEmptyDailyItems();
                fishNames.forEach((name, fishIndex) => {
                    items[name].income = Math.floor(income / fishNames.length) + (fishIndex < income % fishNames.length ? 1 : 0);
                    items[name].expense = Math.floor(expense / fishNames.length) + (fishIndex < expense % fishNames.length ? 1 : 0);
                });
                return [{ date: localDateKey(new Date(year, index, 1)), items }];
            });
        } else if (!dailyTotals.income && !dailyTotals.expense) {
            const items = createEmptyDailyItems();
            fishNames.forEach((name) => {
                items[name].income = Math.max(0, safeNumber(parsed.fish?.[name]?.income));
                items[name].expense = Math.max(0, safeNumber(parsed.fish?.[name]?.expense));
            });
            if (getDailyTotals([{ items }]).income || getDailyTotals([{ items }]).expense) {
                daily = [{ date: localDateKey(new Date(new Date().getFullYear(), new Date().getMonth(), 1)), items }];
            }
        }
        return {
            ...defaults,
            fish,
            daily,
            transactions: Array.isArray(parsed.transactions)
                ? parsed.transactions.filter((transaction) => transaction && fishNames.includes(transaction.fish) && /^\d{4}-\d{2}-\d{2}$/.test(transaction.date))
                    .map((transaction, index) => ({
                        id: String(transaction.id || `tx-${Date.now()}-${index}`),
                        date: transaction.date,
                        fish: transaction.fish,
                        sold: Math.max(0, safeNumber(transaction.sold)),
                        unitPrice: Math.max(0, safeNumber(transaction.unitPrice)),
                        income: Math.max(0, safeNumber(transaction.income)),
                        expense: Math.max(0, safeNumber(transaction.expense)),
                        createdAt: Math.max(0, safeNumber(transaction.createdAt))
                    }))
                : [],
            customers: Array.isArray(parsed.customers)
                ? parsed.customers.filter((customer) => customer && typeof customer.name === 'string')
                    .map((customer) => ({ name: customer.name, address: String(customer.address || '') }))
                : [],
            receipt: parsed.receipt && typeof parsed.receipt === 'object' ? parsed.receipt : null,
            receiptHistory: Array.isArray(parsed.receiptHistory) ? parsed.receiptHistory : [],
            queueCounter: Math.max(0, Math.floor(safeNumber(parsed.queueCounter))),
            queueDate: typeof parsed.queueDate === 'string' ? parsed.queueDate : ''
        };
    } catch (error) {
        console.error('Data tersimpan tidak dapat dibaca. Dashboard dimulai dengan data kosong.', error);
        return defaults;
    }
}

const state = loadState();
let activeEditor = 'daily';
const analyticsTableBody = document.getElementById('analyticsTableBody');
const dailyLedgerBody = document.getElementById('dailyLedgerBody');
const editorForm = document.getElementById('editorForm');
const toast = document.getElementById('toast');

function saveState() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
        console.error('Data gagal disimpan ke penyimpanan browser.', error);
        notify('Data gagal disimpan. Periksa ruang penyimpanan browser.');
        throw error;
    }
}

function notify(message) {
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(notify.timeoutId);
    notify.timeoutId = setTimeout(() => toast.classList.remove('visible'), 2600);
}

function vibrateAction() {
    if ('vibrate' in navigator) navigator.vibrate([35, 20, 45]);
}

function getDailyTotals(entries) {
    return entries.reduce((totals, entry) => {
        fishNames.forEach((name) => {
            const item = entry.items[name];
            totals.income += item.income;
            totals.expense += item.expense;
            totals.sold += item.sold;
        });
        return totals;
    }, { income: 0, expense: 0, sold: 0 });
}

function reportEntries() {
    const byDate = new Map(state.daily.map((entry) => [entry.date, normalizeDailyEntry(entry)]));
    state.transactions.forEach((transaction) => {
        if (!byDate.has(transaction.date)) {
            byDate.set(transaction.date, { date: transaction.date, items: createEmptyDailyItems() });
        }
        const item = byDate.get(transaction.date).items[transaction.fish];
        item.income += transaction.income;
        item.expense += transaction.expense;
        item.sold += transaction.sold;
    });
    return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

function currentMonthEntries() {
    const currentMonth = localDateKey(new Date()).slice(0, 7);
    return reportEntries().filter((entry) => entry.date.startsWith(currentMonth));
}

function updateSummaryCards() {
    const entries = currentMonthEntries();
    const totals = getDailyTotals(entries);
    const stock = fishNames.reduce((sum, name) => sum + state.fish[name].stock, 0);
    document.getElementById('incomeTotal').textContent = formatRupiah(totals.income);
    document.getElementById('expenseTotal').textContent = formatRupiah(totals.expense);
    document.getElementById('netTotal').textContent = formatRupiah(totals.income - totals.expense);
    document.getElementById('stockTotal').textContent = stock.toLocaleString('id-ID');

    const cardIds = {
        guppy: ['guppyStock', 'guppyIncome', 'guppyExpense'],
        molly: ['mollyStock', 'mollyIncome', 'mollyExpense'],
        cupang: ['cupangStock', 'cupangIncome', 'cupangExpense'],
        cawangWhite: ['channaStock', 'channaIncome', 'channaExpense'],
        cawangBlack: ['blackCawangStock', 'blackCawangIncome', 'blackCawangExpense']
    };
    const priceIds = {
        guppy: ['guppyPriceHundred', 'guppyPriceEach'],
        molly: ['mollyPriceHundred', 'mollyPriceEach'],
        cupang: ['cupangPriceHundred', 'cupangPriceEach'],
        cawangWhite: ['cawangWhitePriceHundred', 'cawangWhitePriceEach'],
        cawangBlack: ['cawangBlackPriceHundred', 'cawangBlackPriceEach']
    };
    const pillOrder = ['guppy', 'molly', 'cupang', 'cawangWhite', 'cawangBlack'];
    pillOrder.forEach((name) => {
        const fishTotals = entries.reduce((sum, entry) => ({
            income: sum.income + entry.items[name].income,
            expense: sum.expense + entry.items[name].expense
        }), { income: 0, expense: 0 });
        const [stockId, incomeId, expenseId] = cardIds[name];
        document.getElementById(stockId).textContent = state.fish[name].stock.toLocaleString('id-ID');
        document.getElementById(incomeId).textContent = formatRupiah(fishTotals.income);
        document.getElementById(expenseId).textContent = formatRupiah(fishTotals.expense);
        const [hundredId, eachId] = priceIds[name];
        document.getElementById(hundredId).textContent = formatRupiah(state.fish[name].pricePerHundred);
        document.getElementById(eachId).textContent = formatRupiah(state.fish[name].pricePerFish);
    });
    document.querySelectorAll('.species-grid > .fish-card .pill').forEach((pill, index) => {
        const name = pillOrder[index];
        const income = entries.reduce((sum, entry) => sum + entry.items[name].income, 0);
        pill.textContent = formatRupiah(income);
    });
    renderCustomSpeciesCards(entries);
}

function renderCustomSpeciesCards(entries) {
    const container = document.getElementById('customSpeciesGrid');
    if (!container) return;
    const builtIn = ['guppy', 'molly', 'cupang', 'cawangBlack', 'cawangWhite'];
    const customNames = fishNames.filter((name) => !builtIn.includes(name));
    container.innerHTML = customNames.map((name) => {
        const fish = state.fish[name];
        const label = fishLabels[name] || fish?.label || name;
        const totals = entries.reduce((sum, entry) => {
            const item = entry.items[name] || { income: 0, expense: 0, sold: 0 };
            return { income: sum.income + item.income, expense: sum.expense + item.expense, sold: sum.sold + item.sold };
        }, { income: 0, expense: 0, sold: 0 });
        return `<article class="fish-card glass-panel">
            <div class="fish-info">
                <div class="fish-title-row"><h4>${escapeHTML(label)}</h4><span class="pill neutral">${formatRupiah(totals.income)}</span></div>
                <ul>
                    <li>Stok: <strong>${safeNumber(fish?.stock).toLocaleString('id-ID')}</strong></li>
                    <li>Harga / 100 ekor: <strong>${formatRupiah(fish?.pricePerHundred)}</strong></li>
                    <li>Harga / ekor: <strong>${formatRupiah(fish?.pricePerFish)}</strong></li>
                    <li>Pemasukan: <strong>${formatRupiah(totals.income)}</strong></li>
                    <li>Pengeluaran: <strong>${formatRupiah(totals.expense)}</strong></li>
                    <li>Terjual: <strong>${totals.sold.toLocaleString('id-ID')} ekor</strong></li>
                </ul>
            </div>
        </article>`;
    }).join('');
}

function renderMonthlyTable() {
    const year = new Date().getFullYear();
    const monthlyTotals = monthLabels.map((month, monthIndex) => {
        const entries = reportEntries().filter((entry) => {
            const date = new Date(`${entry.date}T00:00:00`);
            return date.getFullYear() === year && date.getMonth() === monthIndex;
        });
        return { month, ...getDailyTotals(entries) };
    });
    analyticsTableBody.innerHTML = monthlyTotals.map((month) => `
        <tr>
            <td>${month.month} ${year}</td>
            <td class="month-income">${formatRupiah(month.income)}</td>
            <td class="month-expense">${formatRupiah(month.expense)}</td>
            <td class="month-net">${formatRupiah(month.income - month.expense)}</td>
        </tr>
    `).join('');
}

function getRecordedYears() {
    const years = new Set(reportEntries().map((entry) => Number(entry.date.slice(0, 4))));
    years.add(new Date().getFullYear());
    return Array.from(years).filter(Number.isFinite).sort((a, b) => b - a);
}

function renderAnnualReceiptHistory() {
    const container = document.getElementById('annualReceiptHistory');
    if (!container) return;
    const select = document.getElementById('annualYearSelect');
    const year = Number(select?.value) || new Date().getFullYear();
    const rows = (state.receiptHistory || []).filter((receipt) => String(receipt.date || '').startsWith(`${year}-`));
    const grouped = new Map();
    rows.forEach((receipt) => {
        const date = receipt.date || '';
        if (!grouped.has(date)) grouped.set(date, []);
        grouped.get(date).push(receipt);
    });
    container.innerHTML = grouped.size
        ? Array.from(grouped.entries()).sort((a, b) => b[0].localeCompare(a[0])).map(([date, receipts]) => `<details class="receipt-history-group">
            <summary><strong>${escapeHTML(formatDateValue(date))}</strong><span>${receipts.length} resi</span></summary>
            <div class="receipt-history-list">${receipts.map((receipt) => `<details class="receipt-history-item"><summary><strong>${escapeHTML(receipt.customerName || receipt.receiverName || '-')}</strong><span>${formatRupiah(receipt.payment)}</span></summary><div><p><strong>Alamat:</strong> ${escapeHTML(receipt.customerAddress || receipt.receiverAddress || '-')}</p><p><strong>Barang:</strong><br>${escapeHTML(receipt.itemName || '-').replace(/\n/g, '<br>')}</p><p><strong>Jumlah:</strong> ${safeNumber(receipt.quantity).toLocaleString('id-ID')}</p><button class="ghost-btn delete-receipt-btn" type="button" data-receipt-id="${escapeHTML(receipt.id)}">Hapus resi</button></div></details>`).join('')}</div>
        </details>`).join('')
        : '<p class="empty-customers">Belum ada riwayat resi pada tahun ini.</p>';
}

function renderAnnualRecap() {
    const select = document.getElementById('annualYearSelect');
    const years = getRecordedYears();
    const selectedYear = Number(select.value) || new Date().getFullYear();
    select.innerHTML = years.map((year) => `<option value="${year}">${year}</option>`).join('');
    select.value = String(years.includes(selectedYear) ? selectedYear : years[0]);
    const entries = reportEntries();
    document.getElementById('annualComparisonBody').innerHTML = years.map((year) => {
        const totals = getDailyTotals(entries.filter((entry) => entry.date.startsWith(`${year}-`)));
        return `<tr>
            <td>${year}</td>
            <td class="month-income">${formatRupiah(totals.income)}</td>
            <td class="month-expense">${formatRupiah(totals.expense)}</td>
            <td class="month-net">${formatRupiah(totals.income - totals.expense)}</td>
            <td>${totals.sold.toLocaleString('id-ID')} ekor</td>
        </tr>`;
    }).join('');

    const year = Number(select.value);
    const headers = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
    const entriesByDate = new Map(entries.filter((entry) => entry.date.startsWith(`${year}-`)).map((entry) => [entry.date, entry]));
    renderAnnualReceiptHistory();
    document.getElementById('annualCalendar').innerHTML = monthLabels.map((month, monthIndex) => {
        const days = new Date(year, monthIndex + 1, 0).getDate();
        const offset = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
        const cells = Array.from({ length: offset }, () => '<div class="calendar-cell calendar-empty" aria-hidden="true"></div>');
        for (let day = 1; day <= days; day += 1) {
            const date = localDateKey(new Date(year, monthIndex, day));
            const totals = getDailyTotals(entriesByDate.has(date) ? [entriesByDate.get(date)] : []);
            cells.push(`<div class="calendar-cell${totals.income || totals.expense || totals.sold ? ' has-activity' : ''}">
                <strong>${day}</strong>
                <span>Masuk ${formatRupiah(totals.income)}</span>
                <span>Keluar ${formatRupiah(totals.expense)}</span>
                <span>Untung ${formatRupiah(totals.income - totals.expense)}</span>
                <span>Terjual ${totals.sold}</span>
            </div>`);
        }
        return `<article class="calendar-month">
            <h4>${month} ${year}</h4>
            <div class="calendar-grid">${headers.map((header) => `<strong class="calendar-weekday">${header}</strong>`).join('')}${cells.join('')}</div>
        </article>`;
    }).join('');
}

function renderDailyLedger() {
    const entries = currentMonthEntries().sort((a, b) => a.date.localeCompare(b.date));
    if (!entries.length) {
        dailyLedgerBody.innerHTML = '<tr><td colspan="5">Belum ada catatan harian untuk bulan ini.</td></tr>';
        return;
    }
    const totals = getDailyTotals(entries);
    dailyLedgerBody.innerHTML = entries.map((entry) => {
        const dayTotals = getDailyTotals([entry]);
        return `<tr>
            <td>${formatDateValue(entry.date)}</td>
            <td class="month-income">${formatRupiah(dayTotals.income)}</td>
            <td class="month-expense">${formatRupiah(dayTotals.expense)}</td>
            <td class="month-net">${formatRupiah(dayTotals.income - dayTotals.expense)}</td>
            <td>${dayTotals.sold.toLocaleString('id-ID')} ekor</td>
        </tr>`;
    }).join('') + `<tr>
        <td><strong>Total bulan ini</strong></td>
        <td class="month-income"><strong>${formatRupiah(totals.income)}</strong></td>
        <td class="month-expense"><strong>${formatRupiah(totals.expense)}</strong></td>
        <td class="month-net"><strong>${formatRupiah(totals.income - totals.expense)}</strong></td>
        <td><strong>${totals.sold.toLocaleString('id-ID')} ekor</strong></td>
    </tr>`;
}

function renderTransactions() {
    const list = document.getElementById('transactionList');
    if (!state.transactions.length) {
        list.innerHTML = '<p class="empty-customers">Belum ada transaksi. Tambahkan transaksi di atas.</p>';
        return;
    }
    list.innerHTML = state.transactions.slice().sort((a, b) => b.date.localeCompare(a.date)).map((transaction) => `
        <form class="transaction-row" data-transaction-id="${escapeHTML(transaction.id)}">
            <label class="field">Tanggal<input name="date" type="date" required value="${transaction.date}" /></label>
            <label class="field">Ikan<select name="fish">${fishNames.map((name) => `<option value="${name}"${transaction.fish === name ? ' selected' : ''}>${fishLabels[name]}</option>`).join('')}</select></label>
            <label class="field">Terjual<input name="sold" type="number" min="0" step="1" required value="${transaction.sold}" /></label>
            <label class="field">Harga / ekor<input name="unitPrice" type="number" min="0" step="any" required value="${transaction.unitPrice}" /></label>
            <label class="field">Pendapatan<input name="income" type="number" min="0" step="1" required value="${transaction.income}" /></label>
            <label class="field">Pengeluaran<input name="expense" type="number" min="0" step="1" required value="${transaction.expense}" /></label>
            <div class="customer-actions">
                <button class="mini-btn" type="submit">Simpan</button>
                <button class="ghost-btn delete-transaction-btn" type="button" data-id="${escapeHTML(transaction.id)}">Hapus</button>
            </div>
        </form>
    `).join('');
}

function renderEditor() {
    document.querySelectorAll('.editor-tab').forEach((tab) => {
        tab.classList.toggle('active', tab.dataset.editor === activeEditor);
    });
    if (activeEditor === 'daily') {
        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth();
        const days = new Date(year, month + 1, 0).getDate();
        editorForm.innerHTML = Array.from({ length: days }, (_, index) => {
            const date = localDateKey(new Date(year, month, index + 1));
            const entry = state.daily.find((item) => item.date === date) || { date, items: createEmptyDailyItems() };
            const formattedDate = formatDateValue(date, { weekday: 'long', day: 'numeric', month: 'long' });
            return `<div class="field month-field">
                <label>${formattedDate}</label>
                <div class="item-daily-grid">
                    ${fishNames.map((name) => `<div class="item-input-box">
                        <span class="sub-label">${fishLabels[name]}</span>
                        <div class="item-input-stack">
                            <label>Pemasukan
                                <input data-scope="daily" data-date="${date}" data-fish="${name}" data-field="income" type="number" min="0" step="1" value="${entry.items[name].income}" />
                            </label>
                            <label>Pengeluaran
                                <input data-scope="daily" data-date="${date}" data-fish="${name}" data-field="expense" type="number" min="0" step="1" value="${entry.items[name].expense}" />
                            </label>
                            <label>Jumlah terjual (ekor)
                                <input data-scope="daily" data-date="${date}" data-fish="${name}" data-field="sold" type="number" min="0" step="1" value="${entry.items[name].sold}" />
                            </label>
                        </div>
                    </div>`).join('')}
                </div>
            </div>`;
        }).join('');
        return;
    }

    const fishName = activeEditor;
    const fish = state.fish[fishName];
    editorForm.innerHTML = `<div class="field">
        <label for="fishStockInput">Stok ${fishLabels[fishName]} (ekor)</label>
        <input id="fishStockInput" data-scope="fish" data-fish="${fishName}" data-field="stock" type="number" min="0" step="1" value="${fish.stock}" />
        <label for="fishPriceHundred">Harga per 100 ekor (Rp)</label>
        <input id="fishPriceHundred" data-scope="fish" data-fish="${fishName}" data-field="pricePerHundred" type="number" min="0" step="1" value="${fish.pricePerHundred}" />
        <label for="fishPriceEach">Harga perekor (Rp)</label>
        <input id="fishPriceEach" data-scope="fish" data-fish="${fishName}" data-field="pricePerFish" type="number" min="0" step="any" value="${fish.pricePerFish}" />
    </div>
    <p class="editor-help">Pemasukan transaksi dihitung dari jumlah terjual dan harga perekor. Harga per 100 ekor dan perekor saling mengikuti.</p>`;
}

function saveCurrentEditor() {
    if (activeEditor === 'daily') {
        const editedEntries = new Map();
        editorForm.querySelectorAll('[data-scope="daily"]').forEach((input) => {
            const { date, fish: fishName, field } = input.dataset;
            if (!editedEntries.has(date)) {
                const existing = state.daily.find((entry) => entry.date === date);
                editedEntries.set(date, existing ? normalizeDailyEntry(existing) : {
                    date,
                    items: createEmptyDailyItems()
                });
            }
            editedEntries.get(date).items[fishName][field] = Math.max(0, safeNumber(input.value));
        });
        state.daily = state.daily.filter((entry) => !editedEntries.has(entry.date))
            .concat(Array.from(editedEntries.values()))
            .filter((entry) => {
                const totals = getDailyTotals([entry]);
                return totals.income || totals.expense || totals.sold;
            })
            .sort((a, b) => a.date.localeCompare(b.date));
    } else {
        editorForm.querySelectorAll('[data-scope="fish"]').forEach((input) => {
            const field = input.dataset.field;
            const value = Math.max(0, safeNumber(input.value));
            if (field === 'stock') state.fish[activeEditor].stock = Math.floor(value);
            if (field === 'pricePerHundred') {
                state.fish[activeEditor].pricePerHundred = value;
                state.fish[activeEditor].pricePerFish = value / 100;
            }
            if (field === 'pricePerFish') {
                state.fish[activeEditor].pricePerFish = value;
                state.fish[activeEditor].pricePerHundred = value * 100;
            }
        });
    }
    saveState();
    renderMonthlyTable();
    renderDailyLedger();
    renderAnnualRecap();
    updateSummaryCards();
    notify('Data berhasil disimpan');
}

function renderCustomers() {
    const customerList = document.getElementById('customerPageList') || document.getElementById('customerList');
    if (!state.customers.length) {
        customerList.innerHTML = '<p class="empty-customers">Belum ada pelanggan. Tambahkan nama toko dan alamatnya.</p>';
        return;
    }
    customerList.innerHTML = state.customers.map((customer, index) => {
        const mapQuery = encodeURIComponent(`${customer.name} ${customer.address}`);
        const mapUrl = `https://www.google.com/maps/search/?api=1&query=${mapQuery}`;
        const embedUrl = `https://www.google.com/maps?q=${encodeURIComponent(customer.address)}&output=embed`;
        return `<article class="customer-card customer-card-closed">
            <details class="customer-details">
                <summary>
                    <span><strong>${escapeHTML(customer.name)}</strong><small>${escapeHTML(customer.address)}</small></span>
                    <span class="details-chevron" aria-hidden="true">Buka</span>
                </summary>
                <div class="customer-details-content">
                    <form class="customer-row" data-customer-index="${index}">
                        <label class="field">Nama toko
                            <input name="name" maxlength="100" required value="${escapeHTML(customer.name)}" />
                        </label>
                        <label class="field">Alamat toko
                            <input name="address" maxlength="240" required value="${escapeHTML(customer.address)}" />
                        </label>
                        <div class="customer-actions">
                            <button class="mini-btn" type="submit">Simpan</button>
                            <button class="ghost-btn delete-customer-btn" type="button" data-index="${index}">Hapus</button>
                        </div>
                    </form>
                    <a class="map-link" href="${mapUrl}" target="_blank" rel="noopener noreferrer">Buka alamat di Google Maps</a>
                    <iframe class="customer-map" src="${embedUrl}" title="Peta ${escapeHTML(customer.name)}" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>
                </div>
            </details>
        </article>`;
    }).join('');
}

function renderLoginFishManager() {
    const list = document.getElementById('loginCustomFishList');
    if (!list) return;
    const builtIn = ['guppy', 'molly', 'cupang', 'cawangBlack', 'cawangWhite'];
    const customNames = fishNames.filter((name) => !builtIn.includes(name));
    list.innerHTML = customNames.length
        ? customNames.map((name) => `<div class="login-fish-row"><span>${escapeHTML(fishLabels[name] || name)}</span><button class="delete-fish-btn" type="button" data-fish="${escapeHTML(name)}">Hapus</button></div>`).join('')
        : '<p class="login-fish-empty">Belum ada jenis ikan tambahan.</p>';
}

function getReceiptCluster(transactionId) {
    const selected = state.transactions.find((item) => item.id === transactionId);
    if (!selected) return null;
    const selectedTime = selected.createdAt || 0;
    const cluster = state.transactions.filter((transaction) => {
        if (transaction.date !== selected.date) return false;
        if (!selectedTime || !transaction.createdAt) return true;
        return Math.abs(transaction.createdAt - selectedTime) <= 30000;
    });
    return {
        date: selected.date,
        items: cluster,
        itemName: cluster.map((transaction) => {
            const label = fishLabels[transaction.fish] || state.fish[transaction.fish]?.label || transaction.fish;
            return `${label} ${transaction.sold} ekor`;
        }).join(', '),
        quantity: cluster.reduce((sum, transaction) => sum + transaction.sold, 0)
    };
}

function printTransaction(transactionId) {
    const cluster = getReceiptCluster(transactionId);
    if (!cluster) return;
    document.getElementById('dashboardApp').hidden = true;
    document.getElementById('customerPage').hidden = true;
    document.getElementById('receiptPage').hidden = false;
    document.getElementById('receiptItemName').value = cluster.itemName;
    document.getElementById('receiptQuantity').value = String(cluster.quantity);
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function loadReceiptDraft() {
    const draft = state.receipt || {};
    const today = localDateKey(new Date());
    const todayEntries = reportEntries().filter((entry) => entry.date === today);
    const dailyFishRows = fishNames.map((name) => {
        const sold = todayEntries.reduce((sum, entry) => sum + safeNumber(entry.items[name]?.sold), 0);
        return sold > 0 ? `${fishLabels[name]} - ${sold.toLocaleString('id-ID')} ekor` : '';
    }).filter(Boolean);
    const todayIncome = getDailyTotals(todayEntries).income;
    const todayQuantity = getDailyTotals(todayEntries).sold;
    const receiptItems = document.getElementById('receiptItems');
    receiptItems.innerHTML = '';
    if (Array.isArray(draft.itemLines) && draft.itemLines.length) {
        draft.itemLines.forEach((item) => addReceiptItem(item));
    } else {
        const dailyItems = fishNames.map((name) => {
            const quantity = todayEntries.reduce((sum, entry) => sum + safeNumber(entry.items[name]?.sold), 0);
            return quantity > 0 ? { fish: name, quantity, mode: 'each' } : null;
        }).filter(Boolean);
        (dailyItems.length ? dailyItems : [{}]).forEach((item) => addReceiptItem(item));
    }
    updateReceiptPayment();
    const selectedCustomerIndex = document.getElementById('receiptCustomerSelect')?.value;
    const selectedCustomer = selectedCustomerIndex !== '' ? state.customers[Number(selectedCustomerIndex)] : null;
    document.getElementById('receiptReceiverName').value = selectedCustomer?.name || draft.receiverName || '';
    document.getElementById('receiptReceiverPhone').value = draft.receiverPhone || '';
    document.getElementById('receiptReceiverAddress').value = selectedCustomer?.address || draft.receiverAddress || '';
    document.getElementById('receiptSenderAddress').value = draft.senderAddress || 'Jl. Kyai Syarif Hidayatullah, Desa Kendaldoyong, Pejalaran, Kecamatan Petarukan, Kabupaten Pemalang, Jawa Tengah';
    document.getElementById('receiptSenderPhone').value = draft.senderPhone || '087727114562';
}

function renderStockInventory() {
    const list = document.getElementById('stockInventoryList');
    if (!list) return;
    list.innerHTML = `<div class="stock-inventory-table-head">
        <strong>Jenis Ikan</strong><strong>Stok</strong><strong>Harga / Ekor</strong><strong>Harga / 100</strong><strong>Aksi</strong>
    </div>` + fishNames.map((name) => {
        const fish = state.fish[name];
        return `<form class="stock-inventory-row" data-fish="${escapeHTML(name)}">
            <strong>${escapeHTML(fishLabels[name] || fish?.label || name)}</strong>
            <label>Stok<input name="stock" type="number" min="0" step="1" value="${safeNumber(fish?.stock)}" /></label>
            <label>Harga / ekor<input name="pricePerFish" type="number" min="0" step="1" value="${safeNumber(fish?.pricePerFish)}" /></label>
            <label>Harga / 100 ekor<input name="pricePerHundred" type="number" min="0" step="1" value="${safeNumber(fish?.pricePerHundred)}" /></label>
            <button class="mini-btn" type="submit">Simpan</button>
        </form>`;
    }).join('');
}

function renderReceiptFishSelector() {
    const select = document.getElementById('receiptFishSelect');
    if (!select) return;
    select.innerHTML = '<option value="">Pilih jenis ikan</option>' + fishNames.map((name) => `<option value="${escapeHTML(name)}">${escapeHTML(fishLabels[name] || state.fish[name]?.label || name)}</option>`).join('');
}

function receiptItemOptions(selectedName = '') {
    return '<option value="">Pilih jenis ikan</option>' + fishNames.map((name) => `<option value="${escapeHTML(name)}"${name === selectedName ? ' selected' : ''}>${escapeHTML(fishLabels[name] || state.fish[name]?.label || name)}</option>`).join('');
}

function addReceiptItem(item = {}) {
    const container = document.getElementById('receiptItems');
    if (!container) return;
    const row = document.createElement('div');
    row.className = 'receipt-item-row';
    row.innerHTML = `<select name="fish" aria-label="Nama barang">${receiptItemOptions(item.fish)}</select>
        <input name="quantity" type="number" min="1" step="1" value="${Math.max(1, Math.floor(safeNumber(item.quantity) || 1))}" aria-label="Jumlah barang" />
        <select name="mode" aria-label="Jenis harga"><option value="each"${item.mode !== 'hundred' ? ' selected' : ''}>Harga per ekor</option><option value="hundred"${item.mode === 'hundred' ? ' selected' : ''}>Harga per 100 ekor</option></select>
        <button class="ghost-btn remove-receipt-item" type="button">Hapus</button>`;
    container.appendChild(row);
    row.querySelectorAll('select,input').forEach((control) => control.addEventListener('input', updateReceiptPayment));
    row.querySelectorAll('select,input').forEach((control) => control.addEventListener('change', updateReceiptPayment));
    updateReceiptPayment();
}

function updateReceiptPayment() {
    const rows = Array.from(document.querySelectorAll('.receipt-item-row'));
    let totalQuantity = 0;
    let totalPayment = 0;
    const itemLines = [];
    rows.forEach((row) => {
        const fishName = row.querySelector('[name="fish"]')?.value;
        const quantity = Math.max(0, Math.floor(safeNumber(row.querySelector('[name="quantity"]')?.value)));
        const mode = row.querySelector('[name="mode"]')?.value || 'each';
        if (!fishName || quantity <= 0) return;
        const fish = state.fish[fishName];
        const unitPrice = mode === 'hundred' ? safeNumber(fish?.pricePerHundred) / 100 : safeNumber(fish?.pricePerFish);
        totalQuantity += quantity;
        totalPayment += quantity * unitPrice;
        itemLines.push(`${fishLabels[fishName] || fish?.label || fishName} - ${quantity.toLocaleString('id-ID')}`);
    });
    document.getElementById('receiptQuantity').value = String(totalQuantity || 1);
    document.getElementById('receiptPayment').value = String(Math.round(totalPayment));
    document.getElementById('receiptItemName').value = itemLines.join('\n');
}

function renderReceiptCustomers() {
    const select = document.getElementById('receiptCustomerSelect');
    if (!select) return;
    const current = select.value;
    select.innerHTML = '<option value="">Pilih toko pelanggan</option>' + state.customers.map((customer, index) => `<option value="${index}">${escapeHTML(customer.name)} - ${escapeHTML(customer.address)}</option>`).join('');
    if (current && state.customers[Number(current)]) {
        select.value = current;
    } else if (state.customers.length === 1) {
        select.value = '0';
        document.getElementById('receiptCustomerPreview').innerHTML = `<strong>${escapeHTML(state.customers[0].name)}</strong><span>${escapeHTML(state.customers[0].address)}</span>`;
        document.getElementById('receiptReceiverName').value = state.customers[0].name;
        document.getElementById('receiptReceiverAddress').value = state.customers[0].address;
    }
}

function saveReceiptDraft() {
    state.receipt = {
        date: document.getElementById('receiptDate')?.value || localDateKey(new Date()),
        customerIndex: document.getElementById('receiptCustomerSelect')?.value !== '' ? Number(document.getElementById('receiptCustomerSelect').value) : null,
        itemName: document.getElementById('receiptItemName').value.trim(),
        quantity: Math.max(1, Math.floor(safeNumber(document.getElementById('receiptQuantity').value))),
        payment: Math.max(0, safeNumber(document.getElementById('receiptPayment').value)),
        itemLines: Array.from(document.querySelectorAll('.receipt-item-row')).map((row) => ({
            fish: row.querySelector('[name="fish"]')?.value || '',
            quantity: Math.max(1, Math.floor(safeNumber(row.querySelector('[name="quantity"]')?.value))),
            mode: row.querySelector('[name="mode"]')?.value || 'each'
        })),
        receiverName: document.getElementById('receiptReceiverName').value.trim(),
        receiverPhone: document.getElementById('receiptReceiverPhone').value.trim(),
        receiverAddress: document.getElementById('receiptReceiverAddress').value.trim(),
        senderAddress: document.getElementById('receiptSenderAddress').value.trim(),
        senderPhone: document.getElementById('receiptSenderPhone').value.trim()
    };
    saveState();
}

function saveReceiptToHistory() {
    saveReceiptDraft();
    const draft = state.receipt;
    if (!draft || !draft.date) return;
    const customer = draft.customerIndex !== null ? state.customers[draft.customerIndex] : null;
    const entry = { ...draft, customerName: customer?.name || draft.receiverName || '', customerAddress: customer?.address || draft.receiverAddress || '' };
    const key = `${draft.date}-${Date.now()}`;
    state.receiptHistory.push({ ...entry, id: key });
    saveState();
    renderAnnualReceiptHistory();
    notify('Resi tersimpan pada data evaluasi tanggal');
}

function printReceiptPage() {
    saveReceiptDraft();
    const draft = state.receipt;
    if (!draft.itemName || !draft.receiverName || !draft.receiverPhone || !draft.receiverAddress) {
        notify('Lengkapi nama barang, penerima, nomor HP, dan alamat penerima.');
        return;
    }
    const popup = window.open('', '_blank', 'width=720,height=900');
    if (!popup) {
        notify('Izinkan pop-up browser untuk mencetak resi.');
        return;
    }
    popup.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Resi Chommell Farm</title><style>
        body{margin:0;font-family:Arial,sans-serif;color:#173b32;background:#fff}.receipt{position:relative;width:680px;margin:24px auto;padding:28px;border:2px solid #173b32;box-sizing:border-box}.receipt:before{content:"CHOMMELL FARM";position:absolute;left:50%;top:48%;transform:translate(-50%,-50%) rotate(-28deg);font-size:72px;font-weight:800;color:rgba(35,109,75,.09);white-space:nowrap}.header{position:relative;display:flex;align-items:center;gap:16px;border-bottom:2px solid #173b32;padding-bottom:14px}.header img{width:76px;height:76px;object-fit:cover}.header h1{margin:0;font-size:24px}.field-grid{position:relative;display:grid;grid-template-columns:1fr 1fr;border:1px solid #173b32;margin-top:18px}.field-grid div{padding:10px;border-right:1px solid #173b32;border-bottom:1px solid #173b32}.field-grid div:nth-child(2n){border-right:0}.full{grid-column:1/-1;border-right:0!important}.watermark-footer{position:relative;margin-top:24px;text-align:center;font-size:12px}@media print{body{margin:0}.receipt{margin:0;width:100%;border:2px solid #173b32}}
    </style></head><body><article class="receipt"><div class="header"><img src="Logo Chommell Farm_ Alam, Ikan, Keindahan.png" alt="Logo"><div><h1>CHOMMELL FARM</h1><div>Resi Pengiriman</div></div></div><div class="field-grid"><div><strong>Jenis Ikan</strong><br>${escapeHTML(draft.itemName).replace(/\n/g,'<br>')}</div><div><strong>Jumlah</strong><br>${draft.quantity}</div><div><strong>Jumlah Pembayaran</strong><br>${formatRupiah(draft.payment)}</div><div><strong>Nama Penerima</strong><br>${escapeHTML(draft.receiverName)}</div><div><strong>Nomor HP Penerima</strong><br>${escapeHTML(draft.receiverPhone)}</div><div class="full"><strong>Alamat Penerima</strong><br>${escapeHTML(draft.receiverAddress)}</div><div class="full"><strong>Alamat Pengirim</strong><br>${escapeHTML(draft.senderAddress)}</div><div class="full"><strong>Nomor HP Pengirim</strong><br>${escapeHTML(draft.senderPhone)}</div></div><div class="watermark-footer"><strong>CHOMMELL FARM</strong><br>Terima kasih atas kepercayaan Anda kepada Chommell Farm.</div></article></body></html>`);
    popup.document.close();
    popup.focus();
    popup.onload = () => popup.print();
}


function generateWhatsAppMessage() {
    const entries = currentMonthEntries();
    const totals = getDailyTotals(entries);
    const summary = [
        `Laporan Chommell Farm - ${formatDateValue(localDateKey(new Date()), { month: 'long', year: 'numeric' })}`,
        `Pemasukan bulan ini: ${formatRupiah(totals.income)}`,
        `Pengeluaran bulan ini: ${formatRupiah(totals.expense)}`,
        `Keuntungan bulan ini: ${formatRupiah(totals.income - totals.expense)}`,
        `Ikan terjual: ${totals.sold} ekor`,
        `Stok aktif: ${fishNames.reduce((sum, name) => sum + state.fish[name].stock, 0)} ekor`,
        ...fishNames.map((name) => `${fishLabels[name]}: stok ${state.fish[name].stock} ekor`)
    ].join('\n');
    const url = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(summary)}`;
    const popup = window.open(url, '_blank');
    if (!popup) notify('Izinkan pop-up browser untuk membuka WhatsApp.');
    else {
        popup.opener = null;
        notify('Membuka WhatsApp');
    }
}

function resetData() {
    if (!window.confirm('Hapus seluruh catatan, stok, pelanggan, dan transaksi? Tindakan ini tidak dapat dibatalkan.')) return;
    const freshData = createDefaultData();
    state.monthly = freshData.monthly;
    state.fish = freshData.fish;
    state.daily = freshData.daily;
    state.transactions = freshData.transactions;
    state.customers = freshData.customers;
    state.receipt = freshData.receipt;
    state.receiptHistory = [];
    state.queueCounter = 0;
    state.queueDate = '';
    saveState();
    renderMonthlyTable();
    renderDailyLedger();
    renderAnnualRecap();
    updateSummaryCards();
    renderEditor();
    renderTransactions();
    renderCustomers();
    notify('Semua data berhasil direset');
}

function exportSummary() {
    const years = getRecordedYears();
    const entries = reportEntries();
    const cellStyle = 'border:1px solid #cbd5e1;padding:8px;text-align:left;';
    const header = (labels) => labels.map((label) => `<th style="${cellStyle};background:#e8f1eb">${label}</th>`).join('');
    const monthlyRows = years.flatMap((year) => monthLabels.map((month, index) => {
        const totals = getDailyTotals(entries.filter((entry) => {
            const date = new Date(`${entry.date}T00:00:00`);
            return date.getFullYear() === year && date.getMonth() === index;
        }));
        return `<tr><td style="${cellStyle}">${year}</td><td style="${cellStyle}">${month}</td><td style="${cellStyle}">${totals.income}</td><td style="${cellStyle}">${totals.expense}</td><td style="${cellStyle}">${totals.income - totals.expense}</td><td style="${cellStyle}">${totals.sold}</td></tr>`;
    }));
    const dailyRows = entries.map((entry) => {
        const totals = getDailyTotals([entry]);
        return `<tr>${[
            formatDateValue(entry.date),
            ...fishNames.map((name) => entry.items[name].income),
            ...fishNames.map((name) => entry.items[name].expense),
            ...fishNames.map((name) => entry.items[name].sold),
            totals.income, totals.expense, totals.income - totals.expense, totals.sold
        ].map((value) => `<td style="${cellStyle}">${value}</td>`).join('')}</tr>`;
    });
    const transactionRows = state.transactions.slice().sort((a, b) => a.date.localeCompare(b.date)).map((transaction) => `
        <tr>${[
            formatDateValue(transaction.date),
            fishLabels[transaction.fish],
            transaction.sold,
            transaction.unitPrice,
            transaction.income,
            transaction.expense,
            transaction.income - transaction.expense
        ].map((value) => `<td style="${cellStyle}">${value}</td>`).join('')}</tr>
    `);
    const fishHeadings = [
        ...fishNames.map((name) => `Pemasukan ${fishLabels[name]} (Rp)`),
        ...fishNames.map((name) => `Pengeluaran ${fishLabels[name]} (Rp)`),
        ...fishNames.map((name) => `Terjual ${fishLabels[name]} (ekor)`)
    ];
    const tableStyle = 'border-collapse:collapse;width:100%;margin-bottom:24px;';
    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="UTF-8"><style>body{font-family:Arial,sans-serif;color:#173b32}td,th{border:1px solid #cbd5e1;padding:8px;text-align:left}caption{text-align:left;font-size:18px;font-weight:bold;padding:10px}</style></head><body>
        <table style="${tableStyle}"><caption>Rekap keuangan tahunan Chommell Farm</caption><thead><tr>${header(['Tahun', 'Bulan', 'Pemasukan (Rp)', 'Pengeluaran (Rp)', 'Keuntungan (Rp)', 'Terjual (ekor)'])}</tr></thead><tbody>${monthlyRows.join('')}</tbody></table>
        <table style="${tableStyle}"><caption>Rekap keuangan per tanggal</caption><thead><tr>${header(['Tanggal', ...fishHeadings, 'Total pemasukan (Rp)', 'Total pengeluaran (Rp)', 'Keuntungan (Rp)', 'Total terjual (ekor)'])}</tr></thead><tbody>${dailyRows.join('')}</tbody></table>
        <table style="${tableStyle}"><caption>Rincian transaksi</caption><thead><tr>${header(['Tanggal', 'Jenis ikan', 'Jumlah terjual (ekor)', 'Harga perekor (Rp)', 'Pendapatan (Rp)', 'Pengeluaran (Rp)', 'Keuntungan (Rp)'])}</tr></thead><tbody>${transactionRows.join('')}</tbody></table></body></html>`;
    const blob = new Blob(['\ufeff', html], { type: 'application/vnd.ms-excel;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `chommell-farm-rekap-${years[0]}-${years[years.length - 1]}.xls`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('Rekap Excel berhasil diekspor');
}

document.getElementById('loginForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const username = document.getElementById('loginUsername').value.trim();
    const password = document.getElementById('loginPassword').value;
    const error = document.getElementById('loginError');
    if (username !== 'slamet' || password !== 'slm') {
        error.textContent = 'Nama user atau password tidak sesuai.';
        return;
    }
    sessionStorage.setItem(LOGIN_KEY, 'true');
    document.getElementById('loginScreen').hidden = true;
    document.getElementById('dashboardApp').hidden = false;
    error.textContent = '';
});

document.getElementById('logoutBtn').addEventListener('click', () => {
    sessionStorage.removeItem(LOGIN_KEY);
    document.getElementById('dashboardApp').hidden = true;
    document.getElementById('loginScreen').hidden = false;
    document.getElementById('loginPassword').value = '';
});

document.getElementById('dailyReceiptDate').value = localDateKey(new Date());

document.getElementById('dailyReceiptBtn').addEventListener('click', () => {
    saveCurrentEditor();
    const date = document.getElementById('dailyReceiptDate').value;
    if (!date) return;
    const entries = reportEntries().filter((entry) => entry.date === date);
    const totals = getDailyTotals(entries);
    const fishRows = fishNames.map((name) => {
        const sold = entries.reduce((sum, entry) => sum + safeNumber(entry.items[name]?.sold), 0);
        return sold > 0 ? `${fishLabels[name]} - ${sold.toLocaleString('id-ID')} ekor` : '';
    }).filter(Boolean);
    const customer = state.customers[state.customers.length - 1];
    document.getElementById('dashboardApp').hidden = true;
    document.getElementById('customerPage').hidden = true;
    document.getElementById('receiptPage').hidden = false;
    document.getElementById('receiptItemName').value = fishRows.join('\n') || 'Jenis ikan belum tersedia';
    document.getElementById('receiptQuantity').value = String(totals.sold || 1);
    document.getElementById('receiptPayment').value = String(totals.income || 0);
    document.getElementById('receiptReceiverName').value = customer?.name || '';
    document.getElementById('receiptReceiverPhone').value = '';
    document.getElementById('receiptReceiverAddress').value = customer?.address || '';
    document.getElementById('receiptSenderAddress').value = 'Jl. Kyai Syarif Hidayatullah, Desa Kendaldoyong, Pejalaran, Kecamatan Petarukan, Kabupaten Pemalang, Jawa Tengah';
    document.getElementById('receiptSenderPhone').value = '087727114562';
    window.scrollTo({ top: 0, behavior: 'smooth' });
    notify(`Resi data harian ${formatDateValue(date)} siap dicetak`);
});

document.getElementById('saveDataBtn').addEventListener('click', () => {
    vibrateAction();
    saveCurrentEditor();
});
document.getElementById('sendWhatsAppBtn').addEventListener('click', () => {
    vibrateAction();
    generateWhatsAppMessage();
});
document.getElementById('downloadSummaryBtn').addEventListener('click', () => {
    vibrateAction();
    exportSummary();
});
document.getElementById('resetDataBtn').addEventListener('click', () => {
    vibrateAction();
    resetData();
});
document.getElementById('annualRecapBtn').addEventListener('click', () => {
    const annualPanel = document.getElementById('annualPanel');
    annualPanel.hidden = !annualPanel.hidden;
    if (!annualPanel.hidden) {
        renderAnnualRecap();
        annualPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        document.getElementById('annualRecapBtn').textContent = 'Tutup rekap tahunan';
    } else {
        document.getElementById('annualRecapBtn').textContent = 'Rekap tahunan';
    }
});
document.getElementById('annualYearSelect').addEventListener('change', renderAnnualRecap);
document.querySelectorAll('.editor-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
        vibrateAction();
        activeEditor = tab.dataset.editor;
        renderEditor();
    });
});
editorForm.addEventListener('change', (event) => {
    if (event.target instanceof HTMLInputElement && event.target.dataset.scope) {
        event.target.value = String(Math.max(0, safeNumber(event.target.value)));
        if (event.target.dataset.field === 'pricePerHundred') {
            editorForm.querySelector('[data-field="pricePerFish"]').value = String(safeNumber(event.target.value) / 100);
        }
        if (event.target.dataset.field === 'pricePerFish') {
            editorForm.querySelector('[data-field="pricePerHundred"]').value = String(safeNumber(event.target.value) * 100);
        }
        saveCurrentEditor();
    }
});
const transactionDateInput = document.getElementById('transactionDate');
const transactionFishInput = document.getElementById('transactionFish');
const transactionSoldInput = document.getElementById('transactionSold');
const transactionUnitPriceInput = document.getElementById('transactionUnitPrice');
const transactionIncomeInput = document.getElementById('transactionIncome');
transactionDateInput.value = localDateKey(new Date());
transactionUnitPriceInput.value = String(state.fish[transactionFishInput.value].pricePerFish);
const updateTransactionEstimate = () => {
    transactionIncomeInput.value = String(
        Math.round(safeNumber(transactionSoldInput.value) * safeNumber(transactionUnitPriceInput.value))
    );
};
transactionFishInput.addEventListener('change', () => {
    transactionUnitPriceInput.value = String(state.fish[transactionFishInput.value].pricePerFish);
    updateTransactionEstimate();
});
transactionSoldInput.addEventListener('input', updateTransactionEstimate);
transactionUnitPriceInput.addEventListener('input', updateTransactionEstimate);
document.getElementById('transactionForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const date = String(formData.get('date') || '');
    const fish = String(formData.get('fish') || '');
    if (!date || !fishNames.includes(fish)) return;
    state.transactions.push({
        id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        date,
        fish,
        sold: Math.max(0, Math.floor(safeNumber(formData.get('sold')))),
        unitPrice: Math.max(0, safeNumber(formData.get('unitPrice'))),
        income: Math.max(0, safeNumber(formData.get('income'))),
        expense: Math.max(0, safeNumber(formData.get('expense'))),
        createdAt: Date.now()
    });
    saveState();
    renderTransactions();
    renderDailyLedger();
    renderMonthlyTable();
    renderAnnualRecap();
    updateSummaryCards();
    event.currentTarget.reset();
    transactionDateInput.value = localDateKey(new Date());
    transactionFishInput.value = 'guppy';
    transactionUnitPriceInput.value = String(state.fish.guppy.pricePerFish);
    transactionSoldInput.value = '0';
    transactionIncomeInput.value = '0';
    document.getElementById('transactionExpense').value = '0';
    notify('Transaksi berhasil ditambahkan ke rekap tanggal');
});
document.getElementById('transactionList').addEventListener('submit', (event) => {
    if (!event.target.matches('.transaction-row')) return;
    event.preventDefault();
    const transaction = state.transactions.find((item) => item.id === event.target.dataset.transactionId);
    if (!transaction) return;
    const formData = new FormData(event.target);
    const fish = String(formData.get('fish') || '');
    const date = String(formData.get('date') || '');
    if (!fishNames.includes(fish) || !date) return;
    Object.assign(transaction, {
        date,
        fish,
        sold: Math.max(0, Math.floor(safeNumber(formData.get('sold')))),
        unitPrice: Math.max(0, safeNumber(formData.get('unitPrice'))),
        income: Math.max(0, safeNumber(formData.get('income'))),
        expense: Math.max(0, safeNumber(formData.get('expense')))
    });
    saveState();
    renderTransactions();
    renderDailyLedger();
    renderMonthlyTable();
    renderAnnualRecap();
    updateSummaryCards();
    notify('Transaksi berhasil diperbarui');
});
document.getElementById('transactionList').addEventListener('click', (event) => {
    const button = event.target.closest('.delete-transaction-btn');
    if (!button) return;
    const transaction = state.transactions.find((item) => item.id === button.dataset.id);
    if (!transaction || !window.confirm('Hapus transaksi ini? Rekap harian dan tahunan akan diperbarui.')) return;
    state.transactions = state.transactions.filter((item) => item.id !== transaction.id);
    saveState();
    renderTransactions();
    renderDailyLedger();
    renderMonthlyTable();
    renderAnnualRecap();
    updateSummaryCards();
    notify('Transaksi berhasil dihapus');
});
document.getElementById('customerForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const name = document.getElementById('customerName').value.trim();
    const address = document.getElementById('customerAddress').value.trim();
    if (!name || !address) return;
    state.customers.push({ name, address });
    saveState();
    event.currentTarget.reset();
    renderCustomers();
    notify('Pelanggan berhasil ditambahkan');
});
document.getElementById('customerList').addEventListener('submit', (event) => {
    if (!event.target.matches('.customer-row')) return;
    event.preventDefault();
    const index = Number(event.target.dataset.customerIndex);
    if (!state.customers[index]) return;
    const formData = new FormData(event.target);
    state.customers[index] = {
        name: String(formData.get('name') || '').trim(),
        address: String(formData.get('address') || '').trim()
    };
    saveState();
    renderCustomers();
    notify('Data pelanggan berhasil diperbarui');
});
document.getElementById('customerList').addEventListener('click', (event) => {
    const button = event.target.closest('.delete-customer-btn');
    if (!button) return;
    const index = Number(button.dataset.index);
    if (!state.customers[index] || !window.confirm(`Hapus pelanggan "${state.customers[index].name}"?`)) return;
    state.customers.splice(index, 1);
    saveState();
    renderCustomers();
    notify('Pelanggan berhasil dihapus');
});
function slugifyFishName(value) {
    const slug = String(value).toLowerCase().trim()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return slug || `ikan-${Date.now()}`;
}

function renderFishManager() {
    renderLoginFishManager();
    const list = document.getElementById('customFishList') || document.getElementById('loginCustomFishList');
    const customNames = fishNames.filter((name) => !['guppy', 'molly', 'cupang', 'cawangBlack', 'cawangWhite'].includes(name));
    if (!customNames.length) {
        list.innerHTML = '<p class="empty-customers">Belum ada jenis ikan tambahan.</p>';
        return;
    }
    list.innerHTML = customNames.map((name) => `
        <div class="custom-fish-row">
            <strong>${escapeHTML(fishLabels[name] || state.fish[name]?.label || name)}</strong>
            <button class="ghost-btn delete-fish-btn" type="button" data-fish="${escapeHTML(name)}">Hapus jenis</button>
        </div>
    `).join('');
}

function syncFishSelectors() {
    const transactionFish = document.getElementById('transactionFish');
    transactionFish.innerHTML = fishNames.map((name) => `<option value="${escapeHTML(name)}">${escapeHTML(fishLabels[name] || state.fish[name]?.label || name)}</option>`).join('');
}

function addDynamicFishTab(name) {
    if (document.querySelector(`.editor-tab[data-editor="${name}"]`)) return;
    const tab = document.createElement('button');
    tab.className = 'editor-tab';
    tab.dataset.editor = name;
    tab.type = 'button';
    tab.textContent = fishLabels[name] || state.fish[name]?.label || name;
    tab.addEventListener('click', () => {
        activeEditor = name;
        renderEditor();
    });
    document.querySelector('.editor-tab-group').appendChild(tab);
}

document.getElementById('toggleLoginFishManager').addEventListener('click', () => {
    const manager = document.getElementById('loginFishManager');
    manager.hidden = !manager.hidden;
    document.getElementById('toggleLoginFishManager').textContent = manager.hidden ? 'Edit jenis ikan' : 'Tutup edit jenis ikan';
    renderLoginFishManager();
});

document.getElementById('loginFishAddBtn').addEventListener('click', () => {
    const label = document.getElementById('loginNewFishName').value.trim();
    if (!label) return;
    let name = slugifyFishName(label);
    while (fishNames.includes(name)) name = `${name}-${Date.now()}`;
    fishNames.push(name);
    fishLabels[name] = label;
    state.fish[name] = { stock: 0, pricePerHundred: 0, pricePerFish: 0, label };
    fishNames.forEach((fishName) => {
        if (!state.daily.length) return;
    });
    saveState();
    document.getElementById('loginNewFishName').value = '';
    syncFishSelectors();
    addDynamicFishTab(name);
    renderFishManager();
    renderEditor();
    updateSummaryCards();
    notify(`Jenis ikan ${label} berhasil ditambahkan`);
});

function deleteFishType(name) {
    const label = fishLabels[name] || name;
    if (!window.confirm(`Hapus jenis ikan "${label}" beserta stoknya?`)) return;
    fishNames = fishNames.filter((fishName) => fishName !== name);
    delete fishLabels[name];
    delete state.fish[name];
    state.transactions = state.transactions.filter((transaction) => transaction.fish !== name);
    state.daily.forEach((entry) => delete entry.items[name]);
    if (activeEditor === name) activeEditor = 'daily';
    const tab = document.querySelector(`.editor-tab[data-editor="${name}"]`);
    if (tab) tab.remove();
    saveState();
    syncFishSelectors();
    renderFishManager();
    renderEditor();
    renderTransactions();
    renderDailyLedger();
    renderMonthlyTable();
    renderAnnualRecap();
    updateSummaryCards();
    notify(`Jenis ikan ${label} berhasil dihapus`);
}

document.getElementById('loginCustomFishList').addEventListener('click', (event) => {
    const button = event.target.closest('.delete-fish-btn');
    if (!button) return;
    deleteFishType(button.dataset.fish);
});

document.getElementById('customFishList').addEventListener('click', (event) => {
    const button = event.target.closest('.delete-fish-btn');
    if (!button) return;
    deleteFishType(button.dataset.fish);
});

document.getElementById('customerAddressBtn').addEventListener('click', () => {
    document.getElementById('dashboardApp').hidden = true;
    document.getElementById('receiptPage').hidden = true;
    document.getElementById('customerPage').hidden = false;
    renderCustomers();
    window.scrollTo({ top: 0, behavior: 'smooth' });
});

document.getElementById('stockInventoryList').addEventListener('submit', (event) => {
    event.preventDefault();
    const name = event.target.dataset.fish;
    if (!name || !state.fish[name]) return;
    const formData = new FormData(event.target);
    state.fish[name].stock = Math.max(0, Math.floor(safeNumber(formData.get('stock'))));
    state.fish[name].pricePerFish = Math.max(0, safeNumber(formData.get('pricePerFish')));
    state.fish[name].pricePerHundred = Math.max(0, safeNumber(formData.get('pricePerHundred')));
    saveState();
    updateSummaryCards();
    renderEditor();
    syncFishSelectors();
    notify(`Stok ${fishLabels[name] || name} berhasil diperbarui`);
});

document.getElementById('addReceiptItemBtn').addEventListener('click', () => addReceiptItem());
document.getElementById('receiptItems').addEventListener('click', (event) => {
    const button = event.target.closest('.remove-receipt-item');
    if (!button) return;
    button.closest('.receipt-item-row')?.remove();
    updateReceiptPayment();
});

document.getElementById('annualReceiptHistory').addEventListener('click', (event) => {
    const button = event.target.closest('.delete-receipt-btn');
    if (!button) return;
    if (!window.confirm('Hapus resi ini dari riwayat?')) return;
    state.receiptHistory = (state.receiptHistory || []).filter((receipt) => receipt.id !== button.dataset.receiptId);
    saveState();
    renderAnnualReceiptHistory();
    notify('Resi berhasil dihapus');
});

document.getElementById('receiptCustomerSelect').addEventListener('change', (event) => {
    const customer = state.customers[Number(event.target.value)];
    if (!customer) return;
    document.getElementById('receiptReceiverName').value = customer.name;
    document.getElementById('receiptReceiverAddress').value = customer.address;
    const preview = document.getElementById('receiptCustomerPreview');
    if (preview) preview.innerHTML = `<strong>${escapeHTML(customer.name)}</strong><span>${escapeHTML(customer.address)}</span>`;
});

document.getElementById('saveReceiptBtn').addEventListener('click', () => {
    saveReceiptToHistory();
    notify('Data resi berhasil disimpan');
});

document.getElementById('printReceiptBtn').addEventListener('click', () => {
    saveReceiptToHistory();
    printReceiptPage();
});

document.getElementById('receiptPageBtn').addEventListener('click', () => {
    document.getElementById('dashboardApp').hidden = true;
    document.getElementById('customerPage').hidden = true;
    document.getElementById('receiptPage').hidden = false;
    renderReceiptCustomers();
    loadReceiptDraft();
    window.scrollTo({ top: 0, behavior: 'smooth' });
});

document.getElementById('backToDashboardFromReceiptBtn').addEventListener('click', () => {
    document.getElementById('receiptPage').hidden = true;
    document.getElementById('dashboardApp').hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
});

document.getElementById('backToDashboardBtn').addEventListener('click', () => {
    document.getElementById('customerPage').hidden = true;
    document.getElementById('dashboardApp').hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
});

document.getElementById('customerPageForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const name = document.getElementById('customerPageName').value.trim();
    const address = document.getElementById('customerPageAddress').value.trim();
    if (!name || !address) return;
    state.customers.push({ name, address });
    saveState();
    event.currentTarget.reset();
    renderCustomers();
    notify('Pelanggan berhasil ditambahkan');
});

document.getElementById('customerPageList').addEventListener('submit', (event) => {
    if (!event.target.matches('.customer-row')) return;
    event.preventDefault();
    const index = Number(event.target.dataset.customerIndex);
    if (!state.customers[index]) return;
    const formData = new FormData(event.target);
    state.customers[index] = {
        name: String(formData.get('name') || '').trim(),
        address: String(formData.get('address') || '').trim()
    };
    saveState();
    renderCustomers();
    notify('Data pelanggan berhasil diperbarui');
});

document.getElementById('customerPageList').addEventListener('click', (event) => {
    const button = event.target.closest('.delete-customer-btn');
    if (!button) return;
    const index = Number(button.dataset.index);
    if (!state.customers[index] || !window.confirm(`Hapus pelanggan "${state.customers[index].name}"?`)) return;
    state.customers.splice(index, 1);
    saveState();
    renderCustomers();
    notify('Pelanggan berhasil dihapus');
});

document.getElementById('receiptDate').value = localDateKey(new Date());
renderReceiptCustomers();
renderReceiptFishSelector();
renderStockInventory();
syncFishSelectors();
renderMonthlyTable();
renderDailyLedger();
renderAnnualRecap();
updateSummaryCards();
renderEditor();
renderTransactions();
renderCustomers();
renderFishManager();
fishNames.filter((name) => !['guppy', 'molly', 'cupang', 'cawangBlack', 'cawangWhite'].includes(name)).forEach(addDynamicFishTab);
if (sessionStorage.getItem(LOGIN_KEY) === 'true') {
    document.getElementById('loginScreen').hidden = true;
    document.getElementById('dashboardApp').hidden = false;
}
