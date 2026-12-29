/**
 * IHM Shop POS — Durable Local-First Database Layer (IndexedDB + SQLite Export + Persistent Storage)
 * Survives offline mode, page refresh, browser restart, electricity outage, and laptop shutdown.
 */
const LocalDB = {
    DB_NAME: 'IHM_Shop_LocalDB',
    DB_VERSION: 1,
    db: null,
    isPersistent: false,
    _initPromise: null,

    STORES: [
        { name: 'shops', keyPath: 'id', indexes: [{ name: 'name', keyPath: 'name', unique: false }] },
        { name: 'categories', keyPath: 'id', indexes: [{ name: 'parent_id', keyPath: 'parent_id', unique: false }] },
        { name: 'products', keyPath: 'id', indexes: [{ name: 'shop_id', keyPath: 'shop_id', unique: false }, { name: 'category_id', keyPath: 'category_id', unique: false }, { name: 'barcode', keyPath: 'barcode', unique: false }] },
        { name: 'sales', keyPath: 'id', indexes: [{ name: 'shop_id', keyPath: 'shop_id', unique: false }, { name: 'timestamp', keyPath: 'timestamp', unique: false }, { name: 'sync_status', keyPath: 'sync_status', unique: false }] },
        { name: 'returns', keyPath: 'id', indexes: [{ name: 'sale_id', keyPath: 'sale_id', unique: false }] },
        { name: 'customers', keyPath: 'id', indexes: [{ name: 'shop_id', keyPath: 'shop_id', unique: false }] },
        { name: 'udhaar_transactions', keyPath: 'id', indexes: [{ name: 'customer_id', keyPath: 'customer_id', unique: false }, { name: 'shop_id', keyPath: 'shop_id', unique: false }] },
        { name: 'purchases', keyPath: 'id', indexes: [{ name: 'shop_id', keyPath: 'shop_id', unique: false }] },
        { name: 'suppliers', keyPath: 'id', indexes: [{ name: 'shop_id', keyPath: 'shop_id', unique: false }] },
        { name: 'expenses', keyPath: 'id', indexes: [{ name: 'shop_id', keyPath: 'shop_id', unique: false }, { name: 'expense_date', keyPath: 'expense_date', unique: false }] },
        { name: 'employees', keyPath: 'id', indexes: [{ name: 'shop_id', keyPath: 'shop_id', unique: false }] },
        { name: 'employee_attendance', keyPath: 'id', indexes: [{ name: 'employee_id', keyPath: 'employee_id', unique: false }, { name: 'attendance_date', keyPath: 'attendance_date', unique: false }] },
        { name: 'employee_adjustments', keyPath: 'id', indexes: [{ name: 'employee_id', keyPath: 'employee_id', unique: false }] },
        { name: 'employee_payroll', keyPath: 'id', indexes: [{ name: 'employee_id', keyPath: 'employee_id', unique: false }, { name: 'salary_month', keyPath: 'salary_month', unique: false }] },
        { name: 'cash_drawer_sessions', keyPath: 'id', indexes: [{ name: 'shop_id', keyPath: 'shop_id', unique: false }, { name: 'status', keyPath: 'status', unique: false }] },
        { name: 'stock_movements', keyPath: 'id', indexes: [{ name: 'product_id', keyPath: 'product_id', unique: false }] },
        { name: 'settings', keyPath: 'key', indexes: [] },
        { name: 'sync_queue', keyPath: 'id', indexes: [{ name: 'status', keyPath: 'status', unique: false }, { name: 'idempotency_key', keyPath: 'idempotency_key', unique: true }, { name: 'created_at', keyPath: 'created_at', unique: false }] },
        { name: 'sync_logs', keyPath: 'id', indexes: [{ name: 'timestamp', keyPath: 'timestamp', unique: false }] },
        { name: 'conflicts', keyPath: 'id', indexes: [{ name: 'status', keyPath: 'status', unique: false }, { name: 'created_at', keyPath: 'created_at', unique: false }] }
    ],

    async init() {
        if (this.db) return this.db;
        if (this._initPromise) return this._initPromise;

        this._initPromise = (async () => {
            if (typeof indexedDB === 'undefined') {
                console.warn('IndexedDB unavailable in this environment; using memory fallback.');
                this._memoryFallback = {};
                this.STORES.forEach(s => { this._memoryFallback[s.name] = new Map(); });
                return null;
            }

            // Request persistent browser storage so OS never evicts POS records under disk pressure
            if (navigator.storage && navigator.storage.persist) {
                try {
                    this.isPersistent = await navigator.storage.persist();
                } catch (e) {
                    this.isPersistent = false;
                }
            }

            this.db = await new Promise((resolve, reject) => {
                const req = indexedDB.open(this.DB_NAME, this.DB_VERSION);

                req.onupgradeneeded = (event) => {
                    const db = event.target.result;
                    this.STORES.forEach(spec => {
                        let store;
                        if (!db.objectStoreNames.contains(spec.name)) {
                            store = db.createObjectStore(spec.name, { keyPath: spec.keyPath });
                        } else {
                            store = event.target.transaction.objectStore(spec.name);
                        }
                        spec.indexes.forEach(idx => {
                            if (!store.indexNames.contains(idx.name)) {
                                store.createIndex(idx.name, idx.keyPath, { unique: Boolean(idx.unique) });
                            }
                        });
                    });
                };

                req.onsuccess = () => resolve(req.result);
                req.onerror = () => reject(req.error || new Error('Failed to open LocalDB'));
            });

            // Ensure device_id is permanently initialized
            await this.getDeviceId();
            return this.db;
        })();

        return this._initPromise;
    },

    async getDeviceId() {
        const existing = await this.getSetting('device_id');
        if (existing) return existing;

        const lsId = (typeof localStorage !== 'undefined') ? localStorage.getItem('ihm_device_id') : null;
        const id = lsId || `DEV-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
        await this.setSetting('device_id', id);
        if (typeof localStorage !== 'undefined') localStorage.setItem('ihm_device_id', id);
        return id;
    },

    async getSetting(key, defaultValue = null) {
        const row = await this.get('settings', key);
        return row ? row.value : defaultValue;
    },

    async setSetting(key, value) {
        return this.put('settings', { key, value, updated_at: new Date().toISOString() });
    },

    async get(storeName, key) {
        await this.init();
        if (this._memoryFallback) return this._memoryFallback[storeName]?.get(key) || null;
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(storeName, 'readonly');
            const req = tx.objectStore(storeName).get(key);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
        });
    },

    async getAll(storeName) {
        await this.init();
        if (this._memoryFallback) return Array.from(this._memoryFallback[storeName]?.values() || []);
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(storeName, 'readonly');
            const req = tx.objectStore(storeName).getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
    },

    async put(storeName, record) {
        await this.init();
        if (this._memoryFallback) {
            const kp = this.STORES.find(s => s.name === storeName)?.keyPath || 'id';
            this._memoryFallback[storeName].set(record[kp], record);
            return record;
        }
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(storeName, 'readwrite');
            tx.objectStore(storeName).put(record);
            tx.oncomplete = () => resolve(record);
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
        });
    },

    async bulkPut(storeName, records = []) {
        await this.init();
        if (!Array.isArray(records) || records.length === 0) return;
        if (this._memoryFallback) {
            const kp = this.STORES.find(s => s.name === storeName)?.keyPath || 'id';
            records.forEach(r => this._memoryFallback[storeName].set(r[kp], r));
            return;
        }
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(storeName, 'readwrite');
            const store = tx.objectStore(storeName);
            records.forEach(r => store.put(r));
            tx.oncomplete = () => resolve(records.length);
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error || new Error('Bulk transaction aborted'));
        });
    },

    async replaceStorePreservingPending(storeName, cloudRecords = [], pendingIds = new Set()) {
        await this.init();
        const existing = await this.getAll(storeName);
        const preserved = existing.filter(r => pendingIds.has(r.id) || r._local_pending === true);

        const cloudMap = new Map((cloudRecords || []).map(r => [r.id, { ...r, _local_pending: false }]));
        preserved.forEach(p => {
            // Always preserve locally modified/pending records until server upload is confirmed
            cloudMap.set(p.id, p);
        });

        const merged = Array.from(cloudMap.values());
        if (this._memoryFallback) {
            const kp = this.STORES.find(s => s.name === storeName)?.keyPath || 'id';
            this._memoryFallback[storeName].clear();
            merged.forEach(r => this._memoryFallback[storeName].set(r[kp], r));
            return merged;
        }

        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(storeName, 'readwrite');
            const store = tx.objectStore(storeName);
            store.clear();
            merged.forEach(r => store.put(r));
            tx.oncomplete = () => resolve(merged);
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error || new Error('Replace transaction aborted'));
        });
    },

    async delete(storeName, key) {
        await this.init();
        if (this._memoryFallback) {
            this._memoryFallback[storeName]?.delete(key);
            return;
        }
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(storeName, 'readwrite');
            tx.objectStore(storeName).delete(key);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    },

    /**
     * Atomic multi-store transaction: commits all operations together or rolls back completely.
     * operations: [{ store: 'sales', action: 'put'|'delete', data: obj|key }, ...]
     */
    async atomicWrite(operations = []) {
        await this.init();
        if (!operations.length) return;

        if (this._memoryFallback) {
            operations.forEach(op => {
                const kp = this.STORES.find(s => s.name === op.store)?.keyPath || 'id';
                if (op.action === 'delete') this._memoryFallback[op.store].delete(op.data);
                else this._memoryFallback[op.store].set(op.data[kp], op.data);
            });
            return;
        }

        const storeNames = [...new Set(operations.map(o => o.store))];
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(storeNames, 'readwrite');
            operations.forEach(op => {
                const st = tx.objectStore(op.store);
                if (op.action === 'delete') st.delete(op.data);
                else st.put(op.data);
            });
            tx.oncomplete = () => {
                this._scheduleDesktopMirror();
                resolve(true);
            };
            tx.onerror = () => reject(tx.error || new Error('Atomic LocalDB write failed'));
            tx.onabort = () => reject(tx.error || new Error('Atomic LocalDB transaction aborted'));
        });
    },

    _scheduleDesktopMirror() {
        // When running under Electron main.js (127.0.0.1), atomically mirror snapshot to userData disk file
        if (typeof window === 'undefined' || !window.location?.hostname?.includes('127.0.0.1')) return;
        clearTimeout(this._mirrorTimer);
        this._mirrorTimer = setTimeout(async () => {
            try {
                const snap = await this.exportSnapshotObject();
                await fetch('/api/local-db-mirror', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(snap)
                });
            } catch (e) {
                // Non-Electron local web servers simply ignore this optional mirror endpoint
            }
        }, 1200);
    },

    async getStorageStats() {
        let usage = 0;
        let quota = 0;
        let percent = 0;
        if (navigator.storage && navigator.storage.estimate) {
            try {
                const est = await navigator.storage.estimate();
                usage = est.usage || 0;
                quota = est.quota || 0;
                percent = quota > 0 ? (usage / quota) * 100 : 0;
            } catch (e) {}
        }
        return {
            usageMB: (usage / (1024 * 1024)).toFixed(2),
            quotaMB: (quota / (1024 * 1024)).toFixed(0),
            percent: Number(percent.toFixed(1)),
            warning: percent >= 80,
            isPersistent: this.isPersistent
        };
    },

    async exportSnapshotObject() {
        await this.init();
        const data = {};
        for (const s of this.STORES) {
            data[s.name] = await this.getAll(s.name);
        }
        return {
            app: 'IHM Shop POS',
            schemaVersion: this.DB_VERSION,
            exportedAt: new Date().toISOString(),
            deviceId: await this.getDeviceId(),
            tables: data
        };
    },

    async downloadBackupJSON() {
        if (localStorage.getItem('user_role') !== 'admin') {
            UI.showToast('Only administrators can export full local database backups.', 'error');
            return;
        }
        const snap = await this.exportSnapshotObject();
        const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `IHM_LocalDB_Backup_${UI.getLocalDateString(new Date())}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        UI.showToast('Local database JSON backup exported.', 'success');
    },

    async downloadSQLiteDump() {
        if (localStorage.getItem('user_role') !== 'admin') {
            UI.showToast('Only administrators can export SQLite database dumps.', 'error');
            return;
        }
        const snap = await this.exportSnapshotObject();
        const esc = (v) => {
            if (v === null || v === undefined) return 'NULL';
            if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '0';
            if (typeof v === 'boolean') return v ? '1' : '0';
            const str = typeof v === 'object' ? JSON.stringify(v) : String(v);
            return `'${str.replace(/'/g, "''")}'`;
        };

        const lines = [
            `-- IHM Shop POS Local SQLite Dump`,
            `-- Exported: ${snap.exportedAt} | Device: ${snap.deviceId}`,
            `PRAGMA foreign_keys = OFF;`,
            `BEGIN TRANSACTION;`
        ];

        for (const [tableName, rows] of Object.entries(snap.tables)) {
            lines.push(`\n-- Table: ${tableName} (${rows.length} rows)`);
            lines.push(`CREATE TABLE IF NOT EXISTS "${tableName}" (id TEXT PRIMARY KEY, payload TEXT);`);
            rows.forEach(r => {
                const pk = r.id || r.key || crypto.randomUUID();
                lines.push(`INSERT OR REPLACE INTO "${tableName}" (id, payload) VALUES (${esc(pk)}, ${esc(r)});`);
            });
        }
        lines.push(`\nCOMMIT;`);

        const blob = new Blob([lines.join('\n')], { type: 'application/sql;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `IHM_Shop_database_${UI.getLocalDateString(new Date())}.sqlite.sql`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        UI.showToast('SQLite database dump (.sqlite.sql) exported.', 'success');
    },

    async restoreFromJSONFile(file) {
        if (localStorage.getItem('user_role') !== 'admin') {
            UI.showToast('Only administrators can restore local database backups.', 'error');
            return;
        }
        if (!file) return;
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed || !parsed.tables || typeof parsed.tables !== 'object') {
            throw new Error('Invalid IHM LocalDB backup file format.');
        }

        for (const spec of this.STORES) {
            const rows = parsed.tables[spec.name];
            if (Array.isArray(rows) && rows.length > 0) {
                await this.bulkPut(spec.name, rows);
            }
        }
        UI.showToast('Local database restored successfully. Reloading...', 'success');
        setTimeout(() => window.location.reload(), 900);
    }
};

window.LocalDB = LocalDB;
