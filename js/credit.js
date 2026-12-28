const Udhaar = {
    cache: {
        customers: []
    },
    _listenersAttached: false,

    async init() {
        this.setupListeners();
        await this.refresh();
    },

    async refresh() {
        if (!window.supabaseClient) return;

        try {
            const [
                { data: customers, error: custErr },
                { data: customerBalances, error: cbErr },
                { data: transactions, error: txErr }
            ] = await Promise.all([
                window.supabaseClient.from('customers').select('*').order('created_at', { ascending: false }),
                window.supabaseClient.from('customer_balances').select('*'),
                window.supabaseClient.from('udhaar_transactions').select('*').order('created_at', { ascending: false })
            ]);

            if (custErr) console.error('Error fetching customers:', custErr);
            if (cbErr) console.error('Error fetching customer_balances:', cbErr);
            if (txErr) console.error('Error fetching udhaar_transactions:', txErr);

            const balanceMap = {};
            (customerBalances || []).forEach(b => {
                balanceMap[b.customer_id] = parseFloat(b.balance_due || 0);
            });

            const customersMap = {};
            (customers || []).forEach(c => {
                customersMap[c.id] = {
                    id: c.id,
                    name: c.name,
                    phone: c.phone || '',
                    address: c.address || '',
                    notes: c.notes || '',
                    shop_id: c.shop_id,
                    balance: balanceMap[c.id] !== undefined ? balanceMap[c.id] : 0,
                    transactions: []
                };
            });

            (transactions || []).forEach(t => {
                if (customersMap[t.customer_id]) {
                    customersMap[t.customer_id].transactions.push({
                        id: t.id,
                        date: t.created_at,
                        type: t.type,
                        amount: parseFloat(t.amount || 0),
                        note: t.note || ''
                    });
                }
            });

            this.cache.customers = Object.values(customersMap);
            this.renderLedger();
            if (window.POS && window.POS.populateCustomerDropdown) {
                window.POS.populateCustomerDropdown();
            }
        } catch (e) {
            console.error('Udhaar refresh error:', e);
        }
    },

    setupListeners() {
        if (this._listenersAttached) return;
        this._listenersAttached = true;

        const customerForm = document.getElementById('udhaar-customer-form');
        if (customerForm) {
            customerForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const fd = new FormData(customerForm);
                const ok = await this.addCustomer({
                    name: String(fd.get('name') || '').trim(),
                    phone: String(fd.get('phone') || '').trim(),
                    address: String(fd.get('address') || '').trim(),
                    notes: String(fd.get('notes') || '').trim(),
                    openingBalance: parseFloat(fd.get('openingBalance')) || 0
                });
                if (ok) {
                    UI.hideModal('udhaar-customer-modal');
                    customerForm.reset();
                }
            });
        }

        const editCustomerForm = document.getElementById('udhaar-edit-customer-form');
        if (editCustomerForm) {
            editCustomerForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const fd = new FormData(editCustomerForm);
                const ok = await this.updateCustomer(fd.get('id'), {
                    name: String(fd.get('name') || '').trim(),
                    phone: String(fd.get('phone') || '').trim(),
                    address: String(fd.get('address') || '').trim(),
                    notes: String(fd.get('notes') || '').trim()
                });
                if (ok) {
                    UI.hideModal('udhaar-edit-customer-modal');
                }
            });
        }

        const transactionForm = document.getElementById('udhaar-transaction-form');
        if (transactionForm) {
            transactionForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const fd = new FormData(transactionForm);
                const ok = await this.addTransaction(
                    fd.get('customerId'),
                    fd.get('type'),
                    parseFloat(fd.get('amount')) || 0,
                    String(fd.get('note') || '').trim()
                );
                if (ok) {
                    UI.hideModal('udhaar-transaction-modal');
                    transactionForm.reset();
                }
            });
        }

        const searchInput = document.getElementById('udhaar-search');
        if (searchInput) {
            const debouncedSearch = UI.debounce((val) => this.renderLedger(val), 200);
            searchInput.addEventListener('input', (e) => debouncedSearch(e.target.value));
        }

        window.addEventListener('pageShow', (e) => {
            if (e.detail.page === 'udhaar') {
                this.refresh();
            }
        });
    },

    async addCustomer(customerData) {
        if (!customerData.name) {
            UI.showToast('Customer name is required.', 'error');
            return false;
        }

        try {
            const activeShop = localStorage.getItem('active_shop') || 'Wholesale Shop';
            const shopId = await Store._getShopIdByName(activeShop === 'All Shops' ? 'Wholesale Shop' : activeShop);
            const customerId = crypto.randomUUID();

            const { error: custErr } = await window.supabaseClient.from('customers').insert({
                id: customerId,
                shop_id: shopId,
                name: customerData.name,
                phone: customerData.phone || null,
                address: customerData.address || null,
                notes: customerData.notes || null
            });

            if (custErr) throw new Error(custErr.message || 'Failed to save customer.');

            if (customerData.openingBalance > 0) {
                const actorId = await Store.getCurrentActorId(shopId);
                const { error: txErr } = await window.supabaseClient.from('udhaar_transactions').insert({
                    id: crypto.randomUUID(),
                    customer_id: customerId,
                    shop_id: shopId,
                    type: 'credit',
                    amount: customerData.openingBalance,
                    note: 'Opening Balance',
                    created_by: actorId
                });
                if (txErr) throw new Error(txErr.message || 'Customer created, but opening balance failed.');
            }

            await this.refresh();
            UI.showToast(`Customer "${customerData.name}" added.`, 'success');
            return true;
        } catch (err) {
            console.error('Add customer error:', err);
            UI.showToast(err.message || 'Failed to add customer.', 'error');
            return false;
        }
    },

    openEditCustomerModal(customerId) {
        const customer = this.cache.customers.find(c => c.id === customerId);
        if (!customer) return;
        const form = document.getElementById('udhaar-edit-customer-form');
        if (!form) return;

        form.elements['id'].value = customer.id;
        form.elements['name'].value = customer.name || '';
        form.elements['phone'].value = customer.phone || '';
        form.elements['address'].value = customer.address || '';
        form.elements['notes'].value = customer.notes || '';
        UI.showModal('udhaar-edit-customer-modal');
    },

    async updateCustomer(customerId, updates) {
        try {
            const { error } = await window.supabaseClient
                .from('customers')
                .update({
                    name: updates.name,
                    phone: updates.phone || null,
                    address: updates.address || null,
                    notes: updates.notes || null
                })
                .eq('id', customerId);

            if (error) throw new Error(error.message || 'Failed to update customer.');

            await this.refresh();
            UI.showToast('Customer updated successfully.', 'success');
            return true;
        } catch (err) {
            UI.showToast(err.message || 'Failed to update customer.', 'error');
            return false;
        }
    },

    async addTransaction(customerId, type, amount, note) {
        const customer = this.cache.customers.find(c => c.id === customerId);
        if (!customer || amount <= 0) {
            UI.showToast('Enter a valid amount greater than 0.', 'error');
            return false;
        }

        try {
            const activeShop = localStorage.getItem('active_shop') || 'Wholesale Shop';
            const shopId = customer.shop_id || await Store._getShopIdByName(activeShop === 'All Shops' ? 'Wholesale Shop' : activeShop);
            const actorId = await Store.getCurrentActorId(shopId);

            const { error } = await window.supabaseClient.from('udhaar_transactions').insert({
                id: crypto.randomUUID(),
                customer_id: customerId,
                shop_id: shopId,
                type: type,
                amount: amount,
                note: note || null,
                created_by: actorId
            });

            if (error) throw new Error(error.message || 'Failed to record transaction.');

            await this.refresh();
            UI.showToast('Udhaar transaction saved.', 'success');
            return true;
        } catch (err) {
            console.error('Udhaar transaction error:', err);
            UI.showToast(err.message || 'Failed to save transaction.', 'error');
            return false;
        }
    },

    openAddCustomerModal() {
        const form = document.getElementById('udhaar-customer-form');
        if (form) form.reset();
        UI.showModal('udhaar-customer-modal');
    },

    openTransactionModal(customerId) {
        const form = document.getElementById('udhaar-transaction-form');
        if (form) {
            form.reset();
            form.elements['customerId'].value = customerId;
        }
        UI.showModal('udhaar-transaction-modal');
    },

    viewCustomerDetails(customerId) {
        const customer = this.cache.customers.find(c => c.id === customerId);
        if (!customer) return;

        const nameEl = document.getElementById('udhaar-detail-name');
        if (nameEl) nameEl.textContent = customer.name;

        const balEl = document.getElementById('udhaar-detail-balance');
        if (balEl) balEl.textContent = UI.formatCurrency(customer.balance);

        const phoneEl = document.getElementById('udhaar-detail-contact');
        if (phoneEl) phoneEl.textContent = customer.phone || 'No phone';

        const addrEl = document.getElementById('udhaar-detail-address');
        if (addrEl) {
            addrEl.textContent = [customer.address, customer.notes].filter(Boolean).join(' · ');
        }

        const historyTbody = document.getElementById('udhaar-detail-history');
        if (historyTbody) {
            const sortedTxns = [...customer.transactions].sort((a, b) => new Date(b.date) - new Date(a.date));
            historyTbody.innerHTML = sortedTxns.map(t => {
                const date = new Date(t.date).toLocaleDateString('en-PK', {
                    day: '2-digit', month: 'short', year: 'numeric',
                    hour: '2-digit', minute: '2-digit'
                });
                const isCredit = t.type === 'credit';
                return `
                    <tr>
                        <td style="font-size: 0.78rem; color: var(--text-muted);">${date}</td>
                        <td><span class="badge ${isCredit ? 'badge-solid' : ''}">${isCredit ? 'Credit' : 'Payment'}</span></td>
                        <td style="font-weight: 700;">${isCredit ? '+' : '-'}${UI.formatCurrency(t.amount)}</td>
                        <td style="font-size: 0.82rem;">${UI.escapeHtml(t.note || '-')}</td>
                    </tr>
                `;
            }).join('') || '<tr><td colspan="4" style="text-align: center; color: var(--text-muted); padding: 1.5rem;">No transactions recorded yet.</td></tr>';
        }

        UI.showModal('udhaar-details-modal');
    },

    async deleteCustomer(customerId) {
        const customer = this.cache.customers.find(c => c.id === customerId);
        if (!customer) return;
        if (!confirm(`Delete customer "${customer.name}" and all their Udhaar history?`)) return;

        try {
            const { error } = await window.supabaseClient.from('customers').delete().eq('id', customerId);
            if (error) throw new Error(error.message || 'Failed to delete customer.');

            await this.refresh();
            UI.showToast(`Customer "${customer.name}" deleted.`, 'success');
        } catch (err) {
            UI.showToast(err.message || 'Failed to delete customer.', 'error');
        }
    },

    renderLedger(searchQuery = null) {
        const tbody = document.getElementById('udhaar-customers-list');
        const totalEl = document.getElementById('udhaar-total-market');
        if (!tbody || !totalEl) return;

        const searchEl = document.getElementById('udhaar-search');
        const query = (searchQuery !== null ? searchQuery : (searchEl ? searchEl.value : '')).trim().toLowerCase();

        let filtered = [...this.cache.customers];
        const activeShop = localStorage.getItem('active_shop') || 'All Shops';
        if (activeShop !== 'All Shops' && Store.cache.shops.length > 0) {
            const activeShopObj = Store.cache.shops.find(s => s.name === activeShop);
            if (activeShopObj) {
                filtered = filtered.filter(c => !c.shop_id || c.shop_id === activeShopObj.id);
            }
        }

        if (query) {
            filtered = filtered.filter(c =>
                String(c.name || '').toLowerCase().includes(query) ||
                String(c.phone || '').toLowerCase().includes(query) ||
                String(c.address || '').toLowerCase().includes(query)
            );
        }

        let totalMarket = 0;

        tbody.innerHTML = filtered.map(c => {
            totalMarket += Number(c.balance || 0);

            // Transactions are sorted descending (newest at index 0)
            let lastTxnDate = 'No activity';
            if (c.transactions && c.transactions.length > 0) {
                const latest = c.transactions[0];
                lastTxnDate = new Date(latest.date).toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' });
            }

            return `
                <tr>
                    <td>
                        <div style="font-weight: 700;">${UI.escapeHtml(c.name)}</div>
                        ${c.address ? `<div style="font-size: 0.72rem; color: var(--text-muted);">${UI.escapeHtml(c.address)}</div>` : ''}
                    </td>
                    <td style="color: var(--text-secondary);">${UI.escapeHtml(c.phone || '-')}</td>
                    <td style="color: var(--text-muted); font-size: 0.82rem;">${lastTxnDate}</td>
                    <td style="text-align: right; font-weight: 700;" data-numeric="true">
                        <span class="badge ${c.balance > 0 ? 'badge-solid' : ''}">${UI.formatCurrency(c.balance)}</span>
                    </td>
                    <td style="text-align: right; white-space: nowrap;">
                        <button type="button" class="btn-icon" onclick="window.Udhaar.openTransactionModal('${c.id}')" title="Add Entry">
                            <i class="fas fa-plus"></i>
                        </button>
                        <button type="button" class="btn-icon" onclick="window.Udhaar.viewCustomerDetails('${c.id}')" title="View Ledger">
                            <i class="fas fa-eye"></i>
                        </button>
                        <button type="button" class="btn-icon" onclick="window.Udhaar.openEditCustomerModal('${c.id}')" title="Edit Customer">
                            <i class="fas fa-pen"></i>
                        </button>
                        <button type="button" class="btn-icon" onclick="window.Udhaar.deleteCustomer('${c.id}')" title="Delete Customer">
                            <i class="fas fa-trash-alt"></i>
                        </button>
                    </td>
                </tr>
            `;
        }).join('') || '<tr><td colspan="5" style="text-align: center; padding: 2.25rem; color: var(--text-muted);">No customers found.</td></tr>';

        totalEl.textContent = UI.formatCurrency(totalMarket);
    }
};

window.Udhaar = Udhaar;
