const Udhaar = {
    cache: {
        customers: []
    },
    _listenersAttached: false,

    async init() {
        this.setupListeners();
        await this.hydrateFromLocalDB();
        await this.pullFromCloud();
    },

    async hydrateFromLocalDB() {
        if (!window.LocalDB) return;
        try {
            await LocalDB.init();
            const [customers, transactions] = await Promise.all([
                LocalDB.getAll('customers'),
                LocalDB.getAll('udhaar_transactions')
            ]);
            this._rebuildCacheFromRows(customers || [], transactions || [], {});
            this.renderLedger();
            if (window.POS && window.POS.populateCustomerDropdown) {
                window.POS.populateCustomerDropdown();
            }
        } catch (e) {
            console.warn('Udhaar LocalDB hydrate notice:', e.message);
        }
    },

    _rebuildCacheFromRows(customers, transactions, serverBalanceMap = {}) {
        const customersMap = {};
        (customers || []).forEach(c => {
            if (!c || !c.id) return;
            customersMap[c.id] = {
                id: c.id,
                name: c.name,
                phone: c.phone || '',
                address: c.address || '',
                notes: c.notes || '',
                shop_id: c.shop_id,
                created_at: c.created_at || new Date().toISOString(),
                balance: 0,
                transactions: []
            };
        });

        const sortedTxns = [...(transactions || [])].sort((a, b) =>
            new Date(b.created_at || b.date || 0) - new Date(a.created_at || a.date || 0)
        );

        sortedTxns.forEach(t => {
            if (customersMap[t.customer_id]) {
                const amt = parseFloat(t.amount || 0);
                customersMap[t.customer_id].transactions.push({
                    id: t.id,
                    date: t.created_at || t.date || new Date().toISOString(),
                    type: t.type,
                    amount: amt,
                    note: t.note || '',
                    _local_pending: Boolean(t._local_pending)
                });
                customersMap[t.customer_id].balance += (t.type === 'credit' ? amt : -amt);
            }
        });

        Object.values(customersMap).forEach(c => {
            const hasPending = c.transactions.some(t => t._local_pending);
            if (!hasPending && serverBalanceMap[c.id] !== undefined) {
                c.balance = serverBalanceMap[c.id];
            }
            c.balance = Math.round(c.balance * 100) / 100;
        });

        this.cache.customers = Object.values(customersMap).sort((a, b) =>
            new Date(b.created_at || 0) - new Date(a.created_at || 0)
        );
    },

    async refresh() {
        await this.hydrateFromLocalDB();
        await this.pullFromCloud();
    },

    async pullFromCloud() {
        if (!window.supabaseClient || (typeof navigator !== 'undefined' && !navigator.onLine)) return;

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

            if (custErr || txErr) {
                console.warn('Udhaar cloud pull notice:', custErr?.message || txErr?.message);
                return;
            }
            if (cbErr) console.warn('customer_balances notice:', cbErr.message);

            const balanceMap = {};
            (customerBalances || []).forEach(b => {
                balanceMap[b.customer_id] = parseFloat(b.balance_due || 0);
            });

            let mergedCustomers = customers || [];
            let mergedTransactions = transactions || [];

            if (window.LocalDB) {
                await LocalDB.replaceStorePreservingPending('customers', mergedCustomers);
                await LocalDB.replaceStorePreservingPending('udhaar_transactions', mergedTransactions);
                mergedCustomers = await LocalDB.getAll('customers');
                mergedTransactions = await LocalDB.getAll('udhaar_transactions');
            }

            this._rebuildCacheFromRows(mergedCustomers, mergedTransactions, balanceMap);
            this.renderLedger();
            if (window.POS && window.POS.populateCustomerDropdown) {
                window.POS.populateCustomerDropdown();
            }
        } catch (e) {
            console.warn('Udhaar cloud pull error (staying on local cache):', e.message);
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
            const nowIso = new Date().toISOString();

            const customerRow = {
                id: customerId,
                shop_id: shopId,
                name: customerData.name,
                phone: customerData.phone || null,
                address: customerData.address || null,
                notes: customerData.notes || null,
                created_at: nowIso
            };

            const atomicOps = [
                { store: 'customers', action: 'put', data: { ...customerRow, _local_pending: true } }
            ];

            let openingTx = null;
            if (customerData.openingBalance > 0) {
                let actorId = await Store.getCurrentActorId(shopId);
                if (!actorId && window.LocalDB) {
                    const prof = await LocalDB.getSetting('offline_user_profile');
                    if (prof?.userId) actorId = prof.userId;
                }
                openingTx = {
                    id: crypto.randomUUID(),
                    customer_id: customerId,
                    shop_id: shopId,
                    type: 'credit',
                    amount: customerData.openingBalance,
                    note: 'Opening Balance',
                    created_by: actorId,
                    created_at: nowIso
                };
                atomicOps.push({ store: 'udhaar_transactions', action: 'put', data: { ...openingTx, _local_pending: true } });
            }

            // 1. Atomic Local-First save
            if (window.LocalDB) await LocalDB.atomicWrite(atomicOps);
            await this.hydrateFromLocalDB();

            // 2. Enqueue for automatic Supabase sync
            if (window.SyncEngine) {
                await SyncEngine.enqueue('customer', 'insert', { id: customerId, dbPayload: customerRow }, `customer:insert:${customerId}`);
                if (openingTx) {
                    await SyncEngine.enqueue('udhaar_transaction', 'insert', { id: openingTx.id, dbPayload: openingTx }, `udhaar:${openingTx.id}`);
                }
            }

            const onlineNow = typeof navigator !== 'undefined' ? navigator.onLine : true;
            UI.showToast(
                onlineNow
                    ? `Customer "${customerData.name}" saved locally & syncing.`
                    : `Customer "${customerData.name}" saved offline — queued for sync.`,
                'success'
            );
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
            const existing = this.cache.customers.find(c => c.id === customerId);
            if (!existing) throw new Error('Customer not found.');

            const dbPayload = {
                name: updates.name,
                phone: updates.phone || null,
                address: updates.address || null,
                notes: updates.notes || null
            };

            const localRec = {
                id: customerId,
                shop_id: existing.shop_id,
                created_at: existing.created_at,
                ...dbPayload,
                _local_pending: true
            };

            if (window.LocalDB) await LocalDB.put('customers', localRec);
            await this.hydrateFromLocalDB();

            if (window.SyncEngine) {
                await SyncEngine.enqueue('customer', 'update', { id: customerId, dbPayload }, `customer:update:${customerId}:${Date.now()}`);
            }

            UI.showToast('Customer updated locally & queued for sync.', 'success');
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
            let actorId = await Store.getCurrentActorId(shopId);
            if (!actorId && window.LocalDB) {
                const prof = await LocalDB.getSetting('offline_user_profile');
                if (prof?.userId) actorId = prof.userId;
            }

            const txId = crypto.randomUUID();
            const nowIso = new Date().toISOString();
            const txPayload = {
                id: txId,
                customer_id: customerId,
                shop_id: shopId,
                type: type,
                amount: amount,
                note: note || null,
                created_by: actorId,
                created_at: nowIso
            };

            // 1. Save immediately in LocalDB (never wait for Supabase)
            if (window.LocalDB) {
                await LocalDB.put('udhaar_transactions', { ...txPayload, _local_pending: true });
            }
            await this.hydrateFromLocalDB();

            // 2. Enqueue for guaranteed idempotent sync
            if (window.SyncEngine) {
                await SyncEngine.enqueue('udhaar_transaction', 'insert', {
                    id: txId,
                    dbPayload: txPayload
                }, `udhaar:${txId}`);
            }

            const onlineNow = typeof navigator !== 'undefined' ? navigator.onLine : true;
            UI.showToast(
                onlineNow
                    ? 'Udhaar transaction saved locally & syncing.'
                    : 'Udhaar transaction saved offline — queued for sync.',
                'success'
            );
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
            if (window.LocalDB) {
                await LocalDB.delete('customers', customerId);
            }
            this.cache.customers = this.cache.customers.filter(c => c.id !== customerId);
            this.renderLedger();
            if (window.POS && window.POS.populateCustomerDropdown) {
                window.POS.populateCustomerDropdown();
            }

            if (window.SyncEngine) {
                await SyncEngine.enqueue('customer', 'delete', { id: customerId }, `customer:delete:${customerId}`);
            }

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
