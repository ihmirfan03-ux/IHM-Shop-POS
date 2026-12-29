const Ledger = {
    isAuthenticated: false,
    protectedPages: ['ledger', 'analytics'],
    pendingPage: 'ledger',
    currentTab: 'all',
    searchQuery: '',

    init() {
        this.setupListeners();
    },

    setupListeners() {
        window.addEventListener('pageShow', (e) => {
            if (this.protectedPages.includes(e.detail.page)) {
                this.pendingPage = e.detail.page;
                if (localStorage.getItem('user_role') === 'admin') {
                    this.isAuthenticated = true;
                    sessionStorage.setItem('unlocked_with_admin_pin', 'true');
                    this.hideAuth();
                    this.renderProtectedPage(e.detail.page);
                } else if (!this.isAuthenticated) {
                    this.showAuth();
                } else {
                    this.renderProtectedPage(e.detail.page);
                }
            } else {
                this.resetAuth();
                this.hideAuth();
            }
        });

        const authForm = document.getElementById('ledger-auth-form');
        if (authForm) {
            authForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.handleAuth();
            });
        }

        const cancelBtn = document.getElementById('ledger-auth-cancel-btn');
        if (cancelBtn) {
            cancelBtn.addEventListener('click', () => {
                this.hideAuth();
                const role = localStorage.getItem('user_role') || 'admin';
                UI.showPage(role === 'admin' ? 'dashboard' : 'pos');
            });
        }

        const forgotKeyBtn = document.getElementById('forgot-ledger-key-btn');
        if (forgotKeyBtn) {
            forgotKeyBtn.addEventListener('click', () => this.handleForgotKey());
        }

        const searchInput = document.getElementById('ledger-search');
        if (searchInput) {
            const debouncedSearch = UI.debounce((val) => {
                this.searchQuery = val;
                this.render(val);
            }, 200);
            searchInput.addEventListener('input', (e) => debouncedSearch(e.target.value));
        }

        window.addEventListener('inventoryUpdate', () => {
            if (this.isAuthenticated) this.render();
        });
    },

    handleForgotKey() {
        UI.showToast('Contact an Administrator to reset Security PINs from Settings.', 'info');
    },

    resetAuth() {
        this.isAuthenticated = false;
    },

    showAuth() {
        const overlay = document.getElementById('ledger-auth-overlay');
        if (overlay) overlay.style.display = 'flex';
    },

    hideAuth() {
        const overlay = document.getElementById('ledger-auth-overlay');
        if (overlay) overlay.style.display = 'none';
    },

    renderProtectedPage(page) {
        if (page === 'ledger') {
            this.render();
        } else if (page === 'analytics' && window.Analytics) {
            Analytics.render();
        }
    },

    async handleAuth() {
        const pwdInput = document.getElementById('ledger-password');
        const errorMsg = document.getElementById('ledger-error');
        const entered = pwdInput ? pwdInput.value.trim() : '';
        const role = localStorage.getItem('user_role') || 'shopkeeper';

        if (!entered) {
            if (errorMsg) {
                errorMsg.textContent = 'Please enter your Security PIN.';
                errorMsg.style.display = 'block';
            }
            return;
        }

        const enteredHash = await UI.hashSecret(entered);
        const adminPinHash = localStorage.getItem('ihm_admin_pin_hash');
        const shopPinHash = localStorage.getItem('ihm_shop_pin_hash');

        let isValid = false;
        if (adminPinHash && enteredHash === adminPinHash) {
            isValid = true;
            sessionStorage.setItem('unlocked_with_admin_pin', 'true');
            document.body.classList.remove('non-admin');
        } else if (role !== 'admin' && shopPinHash && enteredHash === shopPinHash) {
            isValid = true;
            sessionStorage.setItem('unlocked_with_admin_pin', 'false');
            document.body.classList.add('non-admin');
        } else if (!adminPinHash && !shopPinHash) {
            // If no PIN has been configured yet, verify active user's real Supabase password
            try {
                const email = localStorage.getItem('zyro_admin_email');
                if (email) {
                    await window.SupabaseAuth.signIn(email, entered);
                    isValid = true;
                    sessionStorage.setItem('unlocked_with_admin_pin', role === 'admin' ? 'true' : 'false');
                }
            } catch (e) {
                isValid = false;
            }
        }

        if (isValid) {
            this.isAuthenticated = true;
            this.hideAuth();
            this.renderProtectedPage(this.pendingPage);
            if (pwdInput) pwdInput.value = '';
            if (errorMsg) errorMsg.style.display = 'none';
        } else {
            if (errorMsg) {
                errorMsg.textContent = (!adminPinHash && !shopPinHash)
                    ? 'Verification failed. Enter your account password or configure PINs in Admin Settings.'
                    : 'Verification failed: Incorrect Security PIN.';
                errorMsg.style.display = 'block';
            }
            if (pwdInput) pwdInput.value = '';
        }
    },

    switchTab(tab) {
        this.currentTab = tab;
        document.querySelectorAll('.ledger-tab').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.tab === tab);
        });
        this.render();
    },

    render(filter = undefined) {
        this.renderFinancials();

        let items;
        if (this.currentTab === 'clothing') {
            items = Store.getFilteredInventory();
        } else if (this.currentTab === 'accessories') {
            items = Store.getFilteredAccessories();
        } else {
            items = Store.getFilteredAllProducts();
        }

        const query = (filter !== undefined ? filter : this.searchQuery || '').trim().toLowerCase();
        this.searchQuery = query;

        if (query) {
            items = items.filter(item => {
                const haystack = [item.name, item.type, item.barcode, item.shop]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();
                return haystack.includes(query);
            });
        }

        const container = document.getElementById('ledger-items-list');
        const totalValEl = document.getElementById('ledger-total-value');
        if (!container) return;

        const allowedCost = window.isCostPriceAllowed ? window.isCostPriceAllowed() : false;
        const totalInventoryCostValue = items.reduce((sum, item) => sum + ((Number(item.costPrice) || 0) * (Number(item.quantity) || 0)), 0);

        if (totalValEl) {
            totalValEl.textContent = UI.formatCurrency(totalInventoryCostValue);
        }

        const tableThead = document.querySelector('#ledger-page table thead tr');
        if (tableThead) {
            if (allowedCost) {
                tableThead.innerHTML = `
                    <th>Product &amp; IMEI/SKU</th>
                    <th>Stock</th>
                    <th>Cost Price</th>
                    <th>Sale Price</th>
                    <th>Min Floor</th>
                    <th>Margin / Potential</th>
                    <th style="text-align: right;">Actions</th>
                `;
            } else {
                tableThead.innerHTML = `
                    <th>Product &amp; IMEI/SKU</th>
                    <th>Stock</th>
                    <th>Sale Price</th>
                    <th>Min Floor</th>
                    <th style="text-align: right;">Actions</th>
                `;
            }
        }

        // Properly scoped ONLY to #ledger-page add button
        const addBtn = document.getElementById('ledger-add-stock-btn');
        if (addBtn) {
            addBtn.onclick = () => window.openAddModal(this.currentTab === 'accessories' ? 'accessories' : 'mobile');
        }

        const colSpan = allowedCost ? 7 : 5;
        if (items.length === 0) {
            container.innerHTML = `<tr><td colspan="${colSpan}" style="text-align: center; color: var(--text-muted); padding: 2.5rem;">No items found in this ledger view.</td></tr>`;
            return;
        }

        const sorted = [...items].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));

        container.innerHTML = sorted.map(v => {
            const cost = Number(v.costPrice) || 0;
            const price = Number(v.price) || 0;
            const minPrice = Number(v.minSellingPrice) || 0;
            const qty = Number(v.quantity) || 0;
            const grossProfit = price - cost;
            const totalPotential = grossProfit * qty;
            const code = UI.escapeHtml(v.barcode || v.model_code || v.id.substring(0, 8));

            return `
                <tr>
                    <td>
                        <div style="font-weight: 700;">${UI.escapeHtml(v.name)}</div>
                        <div style="font-size: 0.72rem; color: var(--text-muted); margin-top: 2px;">
                            <span class="badge" style="padding: 0.1rem 0.4rem; font-size: 0.68rem;">${UI.escapeHtml(v.type)}</span>
                            <span class="font-mono" style="margin-left: 0.35rem;">${code}</span>
                            <span style="margin-left: 0.35rem;">&middot; ${UI.escapeHtml(v.shop)}</span>
                        </div>
                    </td>
                    <td style="font-weight: 700;" data-numeric="true">${qty} ${qty === 1 ? 'unit' : 'units'}</td>
                    ${allowedCost ? `<td data-numeric="true">${UI.formatCurrency(cost)}</td>` : ''}
                    <td style="font-weight: 700;" data-numeric="true">${UI.formatCurrency(price)}</td>
                    <td style="color: var(--text-secondary);" data-numeric="true">${UI.formatCurrency(minPrice)}</td>
                    ${allowedCost ? `
                    <td data-numeric="true">
                        <div style="font-weight: 700;">${UI.formatCurrency(grossProfit)} / unit</div>
                        <div style="font-size: 0.72rem; color: var(--text-muted);">Pot: ${UI.formatCurrency(totalPotential)}</div>
                    </td>` : ''}
                    <td style="text-align: right; white-space: nowrap;">
                        <button type="button" class="btn-icon" onclick="window.quickAddStockById('${v.id}')" title="Quick Restock">
                            <i class="fas fa-plus"></i>
                        </button>
                        <button type="button" class="btn-icon" onclick="window.editProduct('${v.id}')" title="Edit">
                            <i class="fas fa-pen"></i>
                        </button>
                        <button type="button" class="btn-icon" onclick="window.deleteProduct('${v.id}')" title="Delete">
                            <i class="fas fa-trash-alt"></i>
                        </button>
                    </td>
                </tr>
            `;
        }).join('');
    },

    renderFinancials() {
        const sales = Store.getFilteredSales() || [];
        const now = new Date();
        const todayStr = now.toDateString();
        const yesterday = new Date();
        yesterday.setDate(now.getDate() - 1);
        const yesterdayStr = yesterday.toDateString();

        const totalRevenue = sales.reduce((sum, sale) => sum + Number(sale.netTotal || sale.total || 0), 0);
        const todaySalesList = sales.filter(s => s.timestamp && new Date(s.timestamp).toDateString() === todayStr);
        const todayRevenue = todaySalesList.reduce((sum, s) => sum + Number(s.netTotal || s.total || 0), 0);
        const yesterdayRevenue = sales
            .filter(s => s.timestamp && new Date(s.timestamp).toDateString() === yesterdayStr)
            .reduce((sum, s) => sum + Number(s.netTotal || s.total || 0), 0);

        let mostSoldItem = { name: '-', quantity: 0 };
        const itemSales = {};
        todaySalesList.forEach(sale => {
            (sale.items || []).forEach(item => {
                const cleanName = String(item.name || 'Item').replace(/^\[DELETED\]\s*/i, '');
                itemSales[cleanName] = (itemSales[cleanName] || 0) + Number(item.quantity || 0);
            });
        });
        for (const [name, qty] of Object.entries(itemSales)) {
            if (qty > mostSoldItem.quantity) mostSoldItem = { name, quantity: qty };
        }

        const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
        set('stat-revenue', UI.formatCurrency(totalRevenue));
        set('stat-today-sales', UI.formatCurrency(todayRevenue));
        set('stat-yesterday-sales', UI.formatCurrency(yesterdayRevenue));
        set('stat-most-sold', mostSoldItem.name);
        set('stat-most-sold-qty', `${mostSoldItem.quantity} units`);
    }
};

window.Ledger = Ledger;
