/**
 * IHM Shop POS — Automatic Two-Way Supabase Synchronization Engine
 * Features: Persistent Sync Queue, Idempotency Keys, Exponential Backoff,
 * Multi-Device Conflict Detection & Stock Reconciliation, Sync History & Dashboard.
 */
const SyncEngine = {
    isSyncing: false,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    state: 'online', // online | offline | syncing | synced | pending | failed | conflict
    lastSuccessAt: null,
    lastAttemptAt: null,
    deviceId: null,
    activeTab: 'queue',
    _intervalId: null,
    _retryTimer: null,

    async init() {
        await LocalDB.init();
        this.deviceId = await LocalDB.getDeviceId();
        this.lastSuccessAt = await LocalDB.getSetting('last_sync_success_at', null);
        this.lastAttemptAt = await LocalDB.getSetting('last_sync_attempt_at', null);
        this.isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

        this.setupListeners();
        await this.refreshStatusUI();

        // Automatically resume any pending queue surviving refresh/shutdown
        if (this.isOnline) {
            setTimeout(() => this.syncNow({ silent: true }), 1200);
        }

        // Background sync loop every 15 seconds when online
        if (!this._intervalId) {
            this._intervalId = setInterval(() => {
                if (this.isOnline && !this.isSyncing) {
                    this.syncNow({ silent: true, onlyIfPending: true });
                }
            }, 15000);
        }
    },

    setupListeners() {
        window.addEventListener('online', () => {
            this.isOnline = true;
            if (window.UI) UI.showToast('Internet reconnected — starting automatic sync...', 'info');
            this.refreshStatusUI();
            this.syncNow({ silent: false });
        });

        window.addEventListener('offline', () => {
            this.isOnline = false;
            if (window.UI) UI.showToast('Offline mode active — all transactions are saved locally.', 'info');
            this.refreshStatusUI();
        });

        window.addEventListener('pageShow', (e) => {
            if (e.detail.page === 'sync') {
                this.renderDashboard();
            }
        });
    },

    async enqueue(entityType, operation, payload, idempotencyKey = null) {
        await LocalDB.init();
        const deviceId = this.deviceId || await LocalDB.getDeviceId();
        const key = idempotencyKey || `${entityType}:${operation}:${payload?.id || crypto.randomUUID()}`;

        // Prevent duplicate queue entries with identical idempotency key
        const existingQueue = await LocalDB.getAll('sync_queue');
        const dup = existingQueue.find(q => q.idempotency_key === key && q.status !== 'synced');
        if (dup) {
            dup.payload = payload;
            dup.updated_at = new Date().toISOString();
            await LocalDB.put('sync_queue', dup);
            await this.refreshStatusUI();
            return dup;
        }

        const entry = {
            id: crypto.randomUUID(),
            idempotency_key: key,
            entity_type: entityType,
            operation: operation,
            payload: payload,
            device_id: deviceId,
            version: 1,
            status: 'pending',
            attempts: 0,
            next_retry_at: null,
            error_message: '',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
        };

        await LocalDB.put('sync_queue', entry);
        await this.refreshStatusUI();

        // Trigger immediate background upload if online
        if (this.isOnline && !this.isSyncing) {
            setTimeout(() => this.syncNow({ silent: true }), 150);
        }

        return entry;
    },

    async logEvent(level, message, details = {}) {
        const logEntry = {
            id: crypto.randomUUID(),
            timestamp: new Date().toISOString(),
            level: level, // success | error | conflict | info
            message: message,
            device_id: this.deviceId || 'LOCAL',
            details: details
        };
        await LocalDB.put('sync_logs', logEntry);

        // Trim sync_logs to latest 200 entries to preserve storage quota
        const allLogs = await LocalDB.getAll('sync_logs');
        if (allLogs.length > 200) {
            allLogs.sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
            const toDelete = allLogs.slice(0, allLogs.length - 200);
            for (const old of toDelete) {
                await LocalDB.delete('sync_logs', old.id);
            }
        }
    },

    async recordConflict({ entityType, recordId, title, description, localData, serverData }) {
        const conflict = {
            id: crypto.randomUUID(),
            entity_type: entityType,
            record_id: recordId,
            title: title,
            description: description,
            local_data: localData,
            server_data: serverData,
            device_id: this.deviceId || 'LOCAL',
            status: 'open',
            created_at: new Date().toISOString()
        };
        await LocalDB.put('conflicts', conflict);
        await this.logEvent('conflict', title, { description, recordId });
        return conflict;
    },

    async resolveConflict(conflictId) {
        const conflict = await LocalDB.get('conflicts', conflictId);
        if (!conflict) return;
        conflict.status = 'resolved';
        conflict.resolved_at = new Date().toISOString();
        await LocalDB.put('conflicts', conflict);
        await this.refreshStatusUI();
        this.renderDashboard();
        if (window.UI) UI.showToast('Conflict marked as resolved.', 'success');
    },

    isDuplicateKeyError(error) {
        if (!error) return false;
        const code = String(error.code || '');
        const msg = String(error.message || '').toLowerCase();
        return code === '23505' || msg.includes('duplicate key') || msg.includes('already exists');
    },

    isNetworkError(error) {
        if (!error) return false;
        const msg = String(error.message || error).toLowerCase();
        return !navigator.onLine || msg.includes('failed to fetch') || msg.includes('network') || msg.includes('timeout') || msg.includes('load failed');
    },

    async syncNow({ silent = false, onlyIfPending = false, forceRetryFailed = false } = {}) {
        if (this.isSyncing) return { skipped: true };
        this.isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

        const queue = await LocalDB.getAll('sync_queue');
        const now = Date.now();

        const actionable = queue
            .filter(item => {
                if (item.status === 'synced') return false;
                if (forceRetryFailed) return true;
                if (item.status === 'failed' && item.next_retry_at && new Date(item.next_retry_at).getTime() > now) {
                    return false;
                }
                return true;
            })
            .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));

        if (onlyIfPending && actionable.length === 0) {
            return { uploaded: 0, failed: 0 };
        }

        if (!this.isOnline || !window.supabaseClient) {
            await this.refreshStatusUI();
            if (!silent && window.UI) UI.showToast('Offline — changes stay safely queued until internet returns.', 'info');
            return { uploaded: 0, failed: 0, offline: true };
        }

        // Verify authenticated Supabase session before syncing
        try {
            const session = await window.SupabaseAuth?.getSession();
            if (!session) {
                await this.refreshStatusUI();
                return { uploaded: 0, failed: 0, unauthenticated: true };
            }
        } catch (e) {
            await this.refreshStatusUI();
            return { uploaded: 0, failed: 0, offline: true };
        }

        this.isSyncing = true;
        this.state = 'syncing';
        this.lastAttemptAt = new Date().toISOString();
        await LocalDB.setSetting('last_sync_attempt_at', this.lastAttemptAt);
        await this.refreshStatusUI();

        let uploaded = 0;
        let failed = 0;
        let conflictsDetected = 0;

        try {
            for (const item of actionable) {
                item.status = 'syncing';
                item.attempts = (item.attempts || 0) + 1;
                item.updated_at = new Date().toISOString();
                await LocalDB.put('sync_queue', item);

                try {
                    const res = await this._uploadQueueItem(item);
                    if (res && res.conflict) conflictsDetected++;

                    // Verified server confirmation — mark synced and remove from active queue
                    await LocalDB.delete('sync_queue', item.id);
                    await this._markBusinessRecordSynced(item);
                    await this.logEvent('success', `Synced ${item.entity_type} (${item.operation})`, {
                        idempotency_key: item.idempotency_key,
                        record_id: item.payload?.id
                    });
                    uploaded++;
                } catch (err) {
                    failed++;
                    const backoffSec = Math.min(60, Math.pow(2, Math.min(item.attempts, 6)));
                    item.status = 'failed';
                    item.error_message = err.message || String(err);
                    item.next_retry_at = new Date(Date.now() + backoffSec * 1000).toISOString();
                    item.updated_at = new Date().toISOString();
                    await LocalDB.put('sync_queue', item);
                    await this.logEvent('error', `Sync failed for ${item.entity_type} (${item.operation}): ${item.error_message}`, {
                        attempts: item.attempts,
                        next_retry_at: item.next_retry_at
                    });

                    // Stop batch immediately if network dropped mid-sync
                    if (this.isNetworkError(err)) {
                        this.isOnline = false;
                        break;
                    }
                }
            }

            // Pull fresh remote updates from Supabase into LocalDB (two-way sync!)
            if (this.isOnline) {
                if (window.Store && Store.pullFromCloud) {
                    await Store.pullFromCloud();
                }
                if (window.Udhaar && Udhaar.pullFromCloud) {
                    await Udhaar.pullFromCloud();
                }
                if (window.Employees && Employees.refresh) {
                    await Employees.refresh();
                }
            }

            if (failed === 0 && this.isOnline) {
                this.lastSuccessAt = new Date().toISOString();
                await LocalDB.setSetting('last_sync_success_at', this.lastSuccessAt);
            }

            if (!silent && window.UI) {
                if (conflictsDetected > 0) {
                    UI.showToast(`Synced ${uploaded} record(s) with ${conflictsDetected} stock conflict(s) flagged for Admin.`, 'error');
                } else if (failed > 0) {
                    UI.showToast(`Synced ${uploaded} record(s); ${failed} failed and scheduled for retry.`, 'error');
                } else if (uploaded > 0) {
                    UI.showToast(`Synchronized ${uploaded} pending record(s) to Supabase.`, 'success');
                } else {
                    UI.showToast('All local and cloud data are up to date.', 'success');
                }
            }
        } finally {
            this.isSyncing = false;
            await this.refreshStatusUI();
            const syncPage = document.getElementById('sync-page');
            if (syncPage && syncPage.style.display !== 'none') {
                this.renderDashboard();
            }
        }

        return { uploaded, failed, conflictsDetected };
    },

    async _markBusinessRecordSynced(item) {
        const map = {
            sale: 'sales',
            product: 'products',
            category: 'categories',
            customer: 'customers',
            udhaar_transaction: 'udhaar_transactions',
            attendance: 'employee_attendance',
            return: 'returns',
            expense: 'expenses'
        };
        const storeName = map[item.entity_type];
        if (!storeName || !item.payload?.id) return;
        const rec = await LocalDB.get(storeName, item.payload.id);
        if (rec) {
            rec.sync_status = 'synced';
            rec._local_pending = false;
            rec.synced_at = new Date().toISOString();
            await LocalDB.put(storeName, rec);
        }
    },

    async _uploadQueueItem(item) {
        const sb = window.supabaseClient;
        const p = item.payload;

        if (item.entity_type === 'sale' && item.operation === 'insert') {
            return await this._syncOfflineSale(sb, p, item);
        }
        if (item.entity_type === 'sale' && item.operation === 'void') {
            const { error } = await sb.from('sales').update({ status: 'voided' }).eq('id', p.id);
            if (error) throw new Error(error.message);
            if (Array.isArray(p.restoreItems)) {
                for (const ri of p.restoreItems) {
                    const { data: prod } = await sb.from('products').select('quantity').eq('id', ri.id).single();
                    if (prod) {
                        await sb.from('products').update({ quantity: Number(prod.quantity || 0) + Number(ri.quantity || 0) }).eq('id', ri.id);
                    }
                }
            }
            return { ok: true };
        }
        if (item.entity_type === 'product' && item.operation === 'insert') {
            const { error } = await sb.from('products').insert(p.dbPayload);
            if (error && !this.isDuplicateKeyError(error)) throw new Error(error.message);
            return { ok: true };
        }
        if (item.entity_type === 'product' && item.operation === 'update') {
            // Conflict check on updated_at if another device edited the product
            if (p.base_updated_at) {
                const { data: serverRow } = await sb.from('products').select('updated_at, name, quantity, sale_price').eq('id', p.id).single();
                if (serverRow && serverRow.updated_at && new Date(serverRow.updated_at) > new Date(p.base_updated_at)) {
                    await this.recordConflict({
                        entityType: 'product',
                        recordId: p.id,
                        title: `Concurrent Product Edit: ${serverRow.name}`,
                        description: `Product was modified on another device while this device was offline. Latest change applied and both versions logged.`,
                        localData: p.dbPayload,
                        serverData: serverRow
                    });
                }
            }
            const { error } = await sb.from('products').update(p.dbPayload).eq('id', p.id);
            if (error) throw new Error(error.message);
            return { ok: true };
        }
        if (item.entity_type === 'product' && item.operation === 'soft_delete') {
            const { error } = await sb.from('products').update({ name: p.deletedName, quantity: 0, is_active: false }).eq('id', p.id);
            if (error) throw new Error(error.message);
            return { ok: true };
        }
        if (item.entity_type === 'category' && item.operation === 'insert') {
            const { error } = await sb.from('categories').insert(p.dbPayload);
            if (error && !this.isDuplicateKeyError(error)) throw new Error(error.message);
            return { ok: true };
        }
        if (item.entity_type === 'category' && item.operation === 'update') {
            const { error } = await sb.from('categories').update(p.dbPayload).eq('id', p.id);
            if (error) throw new Error(error.message);
            return { ok: true };
        }
        if (item.entity_type === 'category' && item.operation === 'delete') {
            const { error } = await sb.from('categories').delete().eq('id', p.id);
            if (error) throw new Error(error.message);
            return { ok: true };
        }
        if (item.entity_type === 'customer' && item.operation === 'insert') {
            const { error } = await sb.from('customers').insert(p.dbPayload);
            if (error && !this.isDuplicateKeyError(error)) throw new Error(error.message);
            return { ok: true };
        }
        if (item.entity_type === 'customer' && item.operation === 'update') {
            const { error } = await sb.from('customers').update(p.dbPayload).eq('id', p.id);
            if (error) throw new Error(error.message);
            return { ok: true };
        }
        if (item.entity_type === 'customer' && item.operation === 'delete') {
            const { error } = await sb.from('customers').delete().eq('id', p.id);
            if (error) throw new Error(error.message);
            return { ok: true };
        }
        if (item.entity_type === 'udhaar_transaction' && item.operation === 'insert') {
            const payload = { ...p.dbPayload, idempotency_key: item.idempotency_key, device_id: item.device_id };
            const { error } = await sb.from('udhaar_transactions').insert(payload);
            if (error && !this.isDuplicateKeyError(error)) throw new Error(error.message);
            return { ok: true };
        }
        if (item.entity_type === 'attendance' && item.operation === 'upsert') {
            const payload = { ...p.dbPayload, device_id: item.device_id };
            const { error } = await sb.from('employee_attendance').upsert(payload, { onConflict: 'employee_id,attendance_date' });
            if (error) throw new Error(error.message);
            return { ok: true };
        }
        if (item.entity_type === 'return' && item.operation === 'insert') {
            let saleItemId = p.dbPayload.sale_item_id;
            if (!saleItemId && p.saleId && p.productId) {
                const { data: dbItems } = await sb
                    .from('sale_items')
                    .select('id')
                    .eq('sale_id', p.saleId)
                    .eq('product_id', p.productId)
                    .limit(1);
                if (dbItems && dbItems[0]) saleItemId = dbItems[0].id;
            }
            const payload = {
                ...p.dbPayload,
                sale_item_id: saleItemId,
                idempotency_key: item.idempotency_key,
                device_id: item.device_id
            };
            const { error } = await sb.from('returns').insert(payload);
            if (error && !this.isDuplicateKeyError(error)) throw new Error(error.message);
            if (p.saleStatus) {
                await sb.from('sales').update({ status: p.saleStatus }).eq('id', p.saleId);
            }
            return { ok: true };
        }
        return { ok: true };
    },

    /**
     * Uploads an offline sale with idempotency protection and multi-device stock conflict detection.
     * Never deletes either device's sale; reconciles stock & flags Admin alert on oversell conflict.
     */
    async _syncOfflineSale(sb, p, queueItem) {
        let conflictDetected = false;

        // 1. Check if sale already exists on server (idempotency verification)
        const { data: existingSale } = await sb
            .from('sales')
            .select('id')
            .eq('id', p.saleHeader.id)
            .maybeSingle();

        if (existingSale) {
            return { ok: true, alreadySynced: true };
        }

        // 2. Check server stock for every sold item BEFORE inserting sale_items to detect offline oversell conflicts
        for (const line of (p.saleItems || [])) {
            const { data: serverProd } = await sb
                .from('products')
                .select('id, name, quantity')
                .eq('id', line.product_id)
                .maybeSingle();

            if (serverProd && Number(serverProd.quantity) < Number(line.quantity)) {
                conflictDetected = true;
                const shortage = Number(line.quantity) - Number(serverProd.quantity);

                // Record conflict alert for Admin — do NOT delete either offline sale!
                await this.recordConflict({
                    entityType: 'stock',
                    recordId: serverProd.id,
                    title: `Offline Stock Conflict: ${serverProd.name}`,
                    description: `Device ${queueItem.device_id} sold ${line.quantity} unit(s) offline while server only had ${serverProd.quantity} unit(s) remaining (shortage: ${shortage}). Sale preserved and stock reconciled to 0 — Admin should verify physical count.`,
                    localData: { sale_id: p.saleHeader.id, sold_qty: line.quantity, device_id: queueItem.device_id },
                    serverData: { server_stock_before_sync: serverProd.quantity, shortage }
                });

                // Reconcile server stock temporarily so the sale_items trigger deducts cleanly to 0 without rejecting the valid sale
                await sb.from('products').update({ quantity: Number(line.quantity) }).eq('id', serverProd.id);
            }
        }

        // 3. Insert Sale header with idempotency_key & device_id
        const headerPayload = {
            ...p.saleHeader,
            idempotency_key: queueItem.idempotency_key,
            device_id: queueItem.device_id
        };
        const { error: saleErr } = await sb.from('sales').insert(headerPayload);
        if (saleErr && !this.isDuplicateKeyError(saleErr)) {
            throw new Error(saleErr.message);
        }

        // 4. Insert Sale Items
        if (p.saleItems && p.saleItems.length > 0) {
            const { error: itemsErr } = await sb.from('sale_items').insert(p.saleItems);
            if (itemsErr && !this.isDuplicateKeyError(itemsErr)) {
                await sb.from('sales').update({ status: 'voided' }).eq('id', p.saleHeader.id);
                throw new Error(itemsErr.message);
            }
        }

        // 5. If Udhaar sale, insert credit transaction idempotently
        if (p.udhaarTx) {
            const udhPayload = {
                ...p.udhaarTx,
                idempotency_key: `${queueItem.idempotency_key}:udhaar`,
                device_id: queueItem.device_id
            };
            const { error: uErr } = await sb.from('udhaar_transactions').insert(udhPayload);
            if (uErr && !this.isDuplicateKeyError(uErr)) {
                console.error('Udhaar sync warning:', uErr);
            }
        }

        return { ok: true, conflict: conflictDetected };
    },

    async getSummary() {
        await LocalDB.init();
        const queue = await LocalDB.getAll('sync_queue');
        const conflicts = await LocalDB.getAll('conflicts');
        const pending = queue.filter(q => q.status === 'pending' || q.status === 'syncing').length;
        const failed = queue.filter(q => q.status === 'failed').length;
        const openConflicts = conflicts.filter(c => c.status === 'open').length;

        let status = 'synced';
        let label = 'Online · Synced';
        if (this.isSyncing) {
            status = 'syncing';
            label = `Syncing (${pending + failed})...`;
        } else if (!this.isOnline) {
            status = 'offline';
            label = (pending + failed) > 0 ? `Offline · ${pending + failed} Pending` : 'Offline Mode';
        } else if (openConflicts > 0) {
            status = 'conflict';
            label = `Conflict Detected (${openConflicts})`;
        } else if (failed > 0) {
            status = 'failed';
            label = `Sync Failed (${failed})`;
        } else if (pending > 0) {
            status = 'pending';
            label = `Pending Changes (${pending})`;
        }

        return {
            status,
            label,
            isOnline: this.isOnline,
            pendingCount: pending + failed,
            failedCount: failed,
            openConflicts,
            lastSuccessAt: this.lastSuccessAt,
            lastAttemptAt: this.lastAttemptAt,
            deviceId: this.deviceId || await LocalDB.getDeviceId()
        };
    },

    async refreshStatusUI() {
        const s = await this.getSummary();
        this.state = s.status;

        ['sync-status', 'sync-indicator'].forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            const text = el.querySelector('span');
            if (text) text.textContent = s.label;
            el.dataset.syncState = s.status;
            el.title = `Device: ${s.deviceId} · Click to open Sync Dashboard`;
        });

        const badge = document.getElementById('nav-sync-badge');
        if (badge) {
            const count = s.pendingCount + s.openConflicts;
            badge.textContent = count > 0 ? String(count) : '';
            badge.style.display = count > 0 ? 'inline-flex' : 'none';
        }
    },

    switchTab(tab) {
        this.activeTab = tab;
        document.querySelectorAll('[data-sync-tab]').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.syncTab === tab);
        });
        document.querySelectorAll('.sync-tab-panel').forEach(p => {
            p.style.display = p.id === `sync-panel-${tab}` ? 'block' : 'none';
        });
        this.renderDashboard();
    },

    async renderDashboard() {
        const s = await this.getSummary();
        const storage = await LocalDB.getStorageStats();
        const queue = await LocalDB.getAll('sync_queue');
        const logs = await LocalDB.getAll('sync_logs');
        const conflicts = await LocalDB.getAll('conflicts');

        const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
        set('sync-kpi-state', s.label);
        set('sync-kpi-device', `Device: ${s.deviceId}`);
        set('sync-kpi-pending', String(s.pendingCount));
        set('sync-kpi-failed', `${s.failedCount} failed · ${s.openConflicts} conflicts`);
        set('sync-kpi-last-success', s.lastSuccessAt ? new Date(s.lastSuccessAt).toLocaleString() : 'Never');
        set('sync-kpi-last-attempt', s.lastAttemptAt ? `Last attempt: ${new Date(s.lastAttemptAt).toLocaleTimeString()}` : 'No attempts yet');
        set('sync-kpi-storage', `${storage.usageMB} MB`);
        set('sync-kpi-quota', `${storage.percent}% of ${storage.quotaMB} MB · ${storage.isPersistent ? 'Persistent' : 'Standard'}`);

        const warnBanner = document.getElementById('sync-storage-warning');
        if (warnBanner) warnBanner.style.display = storage.warning ? 'block' : 'none';

        // Render Queue Table
        const qBody = document.getElementById('sync-queue-tbody');
        if (qBody) {
            const sortedQ = [...queue].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
            qBody.innerHTML = sortedQ.length === 0
                ? '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:2rem;">All local changes are synchronized with Supabase. Queue is empty.</td></tr>'
                : sortedQ.map(q => `
                    <tr>
                        <td class="font-mono" style="font-size:0.75rem;">${UI.escapeHtml(q.entity_type)}:${UI.escapeHtml(q.operation)}</td>
                        <td class="font-mono" style="font-size:0.72rem;">${UI.escapeHtml(String(q.idempotency_key).slice(0, 22))}</td>
                        <td><span class="badge ${q.status === 'failed' ? 'badge-solid' : ''}">${UI.escapeHtml(q.status.toUpperCase())}</span></td>
                        <td>${q.attempts || 0}</td>
                        <td style="font-size:0.76rem;color:var(--text-secondary);">${UI.escapeHtml(q.error_message || 'Waiting for sync')}</td>
                        <td style="font-size:0.75rem;color:var(--text-muted);">${new Date(q.created_at).toLocaleString()}</td>
                    </tr>
                `).join('');
        }

        // Render History Logs
        const lBody = document.getElementById('sync-logs-tbody');
        if (lBody) {
            const sortedL = [...logs].sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp))).slice(0, 80);
            lBody.innerHTML = sortedL.length === 0
                ? '<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:2rem;">No synchronization history recorded yet.</td></tr>'
                : sortedL.map(l => `
                    <tr>
                        <td style="font-size:0.76rem;color:var(--text-muted);white-space:nowrap;">${new Date(l.timestamp).toLocaleString()}</td>
                        <td><span class="badge ${l.level === 'error' || l.level === 'conflict' ? 'badge-solid' : ''}">${UI.escapeHtml(l.level.toUpperCase())}</span></td>
                        <td style="font-size:0.82rem;">${UI.escapeHtml(l.message)}</td>
                        <td class="font-mono" style="font-size:0.72rem;">${UI.escapeHtml(l.device_id || '-')}</td>
                    </tr>
                `).join('');
        }

        // Render Conflicts
        const cBody = document.getElementById('sync-conflicts-tbody');
        if (cBody) {
            const sortedC = [...conflicts].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
            cBody.innerHTML = sortedC.length === 0
                ? '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:2rem;">No multi-device conflicts detected.</td></tr>'
                : sortedC.map(c => `
                    <tr>
                        <td style="font-weight:700;">${UI.escapeHtml(c.title)}</td>
                        <td style="font-size:0.8rem;">${UI.escapeHtml(c.description)}</td>
                        <td><span class="badge ${c.status === 'open' ? 'badge-solid' : ''}">${UI.escapeHtml(c.status.toUpperCase())}</span></td>
                        <td style="font-size:0.75rem;color:var(--text-muted);">${new Date(c.created_at).toLocaleString()}</td>
                        <td style="text-align:right;">
                            ${c.status === 'open' ? `<button type="button" class="btn btn-sm btn-primary" onclick="SyncEngine.resolveConflict('${c.id}')">Mark Resolved</button>` : 'Resolved'}
                        </td>
                    </tr>
                `).join('');
        }
    }
};

window.SyncEngine = SyncEngine;
