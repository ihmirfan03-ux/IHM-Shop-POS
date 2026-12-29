const Employees = {
    STORAGE_KEY: 'ihm_hr_data_v1',
    useCloud: false,
    activeTab: 'directory',
    selectedDate: new Date().toLocaleDateString('en-CA'),
    selectedMonth: new Date().toLocaleDateString('en-CA').slice(0, 7),
    activeSlipData: null,

    cache: {
        employees: [],
        attendance: [],
        adjustments: [],
        payroll: []
    },

    async init() {
        this.setupListeners();
        await this.refresh();
    },

    async _loadLocal() {
        if (window.LocalDB) {
            try {
                await LocalDB.init();
                const [emps, att, adj, pay] = await Promise.all([
                    LocalDB.getAll('employees'),
                    LocalDB.getAll('employee_attendance'),
                    LocalDB.getAll('employee_adjustments'),
                    LocalDB.getAll('employee_payroll')
                ]);
                if (emps.length || att.length || adj.length || pay.length) {
                    this.cache.employees = emps;
                    this.cache.attendance = att;
                    this.cache.adjustments = adj;
                    this.cache.payroll = pay;
                    return;
                }
            } catch (e) {
                console.warn('Employees IndexedDB load notice:', e.message);
            }
        }
        try {
            const raw = localStorage.getItem(this.STORAGE_KEY);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            this.cache.employees = Array.isArray(parsed.employees) ? parsed.employees : [];
            this.cache.attendance = Array.isArray(parsed.attendance) ? parsed.attendance : [];
            this.cache.adjustments = Array.isArray(parsed.adjustments) ? parsed.adjustments : [];
            this.cache.payroll = Array.isArray(parsed.payroll) ? parsed.payroll : [];
        } catch (e) {
            console.warn('Employees local load notice:', e.message);
        }
    },

    async _saveLocal() {
        try {
            localStorage.setItem(this.STORAGE_KEY, JSON.stringify(this.cache));
        } catch (e) {
            console.warn('Employees localStorage save notice:', e.message);
        }
        if (window.LocalDB) {
            try {
                await LocalDB.init();
                await Promise.all([
                    LocalDB.bulkPut('employees', this.cache.employees || []),
                    LocalDB.bulkPut('employee_attendance', this.cache.attendance || []),
                    LocalDB.bulkPut('employee_adjustments', this.cache.adjustments || []),
                    LocalDB.bulkPut('employee_payroll', this.cache.payroll || [])
                ]);
            } catch (e) {
                console.warn('Employees IndexedDB save notice:', e.message);
            }
        }
    },

    _getShopNameById(shopId) {
        if (!shopId || !window.Store || !Store.cache.shops) return 'Wholesale Shop';
        const shop = Store.cache.shops.find(s => s.id === shopId);
        return shop ? shop.name : 'Wholesale Shop';
    },

    async _getShopId(shopName) {
        if (window.Store && Store._getShopIdByName) {
            return await Store._getShopIdByName(shopName || 'Wholesale Shop');
        }
        return null;
    },

    async refresh() {
        await this._loadLocal();
        this.useCloud = false;
        const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

        if (isOnline && window.supabaseClient) {
            try {
                const [empRes, attRes, adjRes, payRes] = await Promise.all([
                    window.supabaseClient.from('employees').select('*').order('created_at', { ascending: false }),
                    window.supabaseClient.from('employee_attendance').select('*').order('attendance_date', { ascending: false }).limit(1500),
                    window.supabaseClient.from('employee_adjustments').select('*').order('entry_date', { ascending: false }).limit(1000),
                    window.supabaseClient.from('employee_payroll').select('*').order('salary_month', { ascending: false }).limit(500)
                ]);

                if (!empRes.error && !attRes.error && !adjRes.error && !payRes.error) {
                    this.useCloud = true;
                    const cloudEmps = (empRes.data || []).map(e => ({
                        ...e,
                        shop: this._getShopNameById(e.shop_id),
                        monthly_salary: Number(e.monthly_salary) || 0
                    }));
                    const cloudAtt = attRes.data || [];
                    const cloudAdj = (adjRes.data || []).map(a => ({ ...a, amount: Number(a.amount) || 0 }));
                    const cloudPay = (payRes.data || []).map(p => ({
                        ...p,
                        base_salary: Number(p.base_salary) || 0,
                        leave_deduction: Number(p.leave_deduction) || 0,
                        total_advances: Number(p.total_advances) || 0,
                        total_deductions: Number(p.total_deductions) || 0,
                        total_bonuses: Number(p.total_bonuses) || 0,
                        net_payable: Number(p.net_payable) || 0
                    }));

                    if (window.LocalDB) {
                        await Promise.all([
                            LocalDB.replaceStorePreservingPending('employees', cloudEmps),
                            LocalDB.replaceStorePreservingPending('employee_attendance', cloudAtt),
                            LocalDB.replaceStorePreservingPending('employee_adjustments', cloudAdj),
                            LocalDB.replaceStorePreservingPending('employee_payroll', cloudPay)
                        ]);
                        await this._loadLocal();
                    } else {
                        this.cache.employees = cloudEmps;
                        this.cache.attendance = cloudAtt;
                        this.cache.adjustments = cloudAdj;
                        this.cache.payroll = cloudPay;
                    }
                    await this._saveLocal();
                }
            } catch (err) {
                console.warn('Employees cloud refresh fallback to LocalDB:', err.message);
            }
        }

        this.updateSyncBadge();
        this.render();
    },

    updateSyncBadge() {
        const badge = document.getElementById('emp-sync-badge');
        if (!badge) return;
        const pendingAtt = (this.cache.attendance || []).filter(a => a._local_pending).length;
        if (!navigator.onLine) {
            badge.innerHTML = `<i class="fas fa-database"></i> Offline Local Mode${pendingAtt > 0 ? ` (${pendingAtt} Pending)` : ''}`;
        } else if (pendingAtt > 0) {
            badge.innerHTML = `<i class="fas fa-sync-alt"></i> Local-First (${pendingAtt} Queued)`;
        } else if (this.useCloud) {
            badge.innerHTML = '<i class="fas fa-cloud"></i> Local + Supabase Synced';
        } else {
            badge.innerHTML = '<i class="fas fa-database"></i> Local Mode';
        }
    },

    getFilteredEmployees(includeInactive = true) {
        const activeShop = localStorage.getItem('active_shop') || 'All Shops';
        let list = [...(this.cache.employees || [])];
        if (activeShop !== 'All Shops') {
            list = list.filter(e => !e.shop || e.shop === activeShop);
        }
        if (!includeInactive) {
            list = list.filter(e => e.status !== 'inactive');
        }
        return list;
    },

    setupListeners() {
        window.addEventListener('pageShow', (e) => {
            if (e.detail.page === 'employees') {
                this.render();
            }
        });

        const addForm = document.getElementById('employee-form');
        if (addForm) {
            addForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.handleSaveEmployee(addForm);
            });
        }

        const adjForm = document.getElementById('employee-adjustment-form');
        if (adjForm) {
            adjForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.handleSaveAdjustment(adjForm);
            });
        }

        const dateInput = document.getElementById('emp-attendance-date');
        if (dateInput) {
            dateInput.value = this.selectedDate;
            dateInput.addEventListener('change', (e) => {
                this.selectedDate = e.target.value || new Date().toISOString().split('T')[0];
                this.renderAttendanceTab();
            });
        }

        const monthInput = document.getElementById('emp-payroll-month');
        if (monthInput) {
            monthInput.value = this.selectedMonth;
            monthInput.addEventListener('change', (e) => {
                this.selectedMonth = e.target.value || new Date().toISOString().slice(0, 7);
                this.renderPayrollTab();
                this.renderHistoryTab();
            });
        }

        const historyMonthInput = document.getElementById('emp-history-month');
        if (historyMonthInput) {
            historyMonthInput.value = this.selectedMonth;
            historyMonthInput.addEventListener('change', (e) => {
                this.selectedMonth = e.target.value || new Date().toISOString().slice(0, 7);
                if (monthInput) monthInput.value = this.selectedMonth;
                this.renderHistoryTab();
                this.renderPayrollTab();
            });
        }

        const historyEmpSelect = document.getElementById('emp-history-employee');
        if (historyEmpSelect) {
            historyEmpSelect.addEventListener('change', () => this.renderHistoryTab());
        }

        const searchInput = document.getElementById('emp-search-input');
        if (searchInput) {
            const debounced = UI.debounce(() => this.renderDirectoryTab(), 200);
            searchInput.addEventListener('input', debounced);
        }
    },

    switchTab(tab) {
        this.activeTab = tab;
        document.querySelectorAll('[data-emp-tab]').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.empTab === tab);
        });
        document.querySelectorAll('.emp-tab-panel').forEach(panel => {
            panel.style.display = panel.id === `emp-panel-${tab}` ? 'block' : 'none';
        });
        this.render();
    },

    render() {
        this.renderKPIs();
        this.populateHistoryEmployeeDropdown();
        if (this.activeTab === 'directory') this.renderDirectoryTab();
        else if (this.activeTab === 'attendance') this.renderAttendanceTab();
        else if (this.activeTab === 'history') this.renderHistoryTab();
        else if (this.activeTab === 'payroll') this.renderPayrollTab();
    },

    renderKPIs() {
        const activeEmps = this.getFilteredEmployees(false);
        const todayStr = UI.getLocalDateString(new Date());
        const activeIds = new Set(activeEmps.map(e => e.id));

        const todayRecords = (this.cache.attendance || []).filter(a => a.attendance_date === todayStr && activeIds.has(a.employee_id));
        const presentToday = todayRecords.filter(a => a.status === 'present' || a.status === 'half_day').length;
        const absentOrLeaveToday = todayRecords.filter(a => a.status === 'absent' || a.status === 'paid_leave' || a.status === 'unpaid_leave').length;
        const totalMonthlyBase = activeEmps.reduce((sum, e) => sum + (Number(e.monthly_salary) || 0), 0);

        const elCount = document.getElementById('emp-kpi-total');
        const elPresent = document.getElementById('emp-kpi-present');
        const elLeave = document.getElementById('emp-kpi-leave');
        const elPayroll = document.getElementById('emp-kpi-payroll');

        if (elCount) elCount.textContent = activeEmps.length;
        if (elPresent) elPresent.textContent = presentToday;
        if (elLeave) elLeave.textContent = absentOrLeaveToday;
        if (elPayroll) elPayroll.textContent = UI.formatCurrency(totalMonthlyBase);
    },

    renderDirectoryTab() {
        const tbody = document.getElementById('emp-directory-tbody');
        if (!tbody) return;

        const query = (document.getElementById('emp-search-input')?.value || '').trim().toLowerCase();
        let emps = this.getFilteredEmployees(true);
        if (query) {
            emps = emps.filter(e =>
                String(e.full_name || '').toLowerCase().includes(query) ||
                String(e.employee_code || '').toLowerCase().includes(query) ||
                String(e.designation || '').toLowerCase().includes(query) ||
                String(e.phone || '').toLowerCase().includes(query) ||
                String(e.shop || '').toLowerCase().includes(query)
            );
        }

        if (emps.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--text-muted); padding: 2.5rem;">No employees found. Click "+ Add Employee" to create a staff account.</td></tr>`;
            return;
        }

        const isAdmin = localStorage.getItem('user_role') === 'admin';

        tbody.innerHTML = emps.map(e => {
            const summary = this.calculateMonthlyPayroll(e, this.selectedMonth);
            const statusBadge = e.status === 'inactive'
                ? '<span class="badge">Inactive</span>'
                : '<span class="badge badge-solid">Active</span>';
            return `
                <tr>
                    <td>
                        <div style="font-weight: 700; color: var(--text-main);">${UI.escapeHtml(e.full_name)}</div>
                        <div class="font-mono" style="font-size: 0.72rem; color: var(--text-muted);">${UI.escapeHtml(e.employee_code)}${e.cnic ? ' · CNIC: ' + UI.escapeHtml(e.cnic) : ''}</div>
                    </td>
                    <td>
                        <div>${UI.escapeHtml(e.designation || 'Staff')}</div>
                        <div style="font-size: 0.72rem; color: var(--text-muted);">${UI.escapeHtml(e.phone || 'No phone')}</div>
                    </td>
                    <td><span class="badge">${UI.escapeHtml(e.shop || 'Wholesale Shop')}</span></td>
                    <td style="text-align: right; font-weight: 700;" data-numeric="true">${isAdmin ? UI.formatCurrency(e.monthly_salary) : '••••'}</td>
                    <td style="font-size: 0.78rem;">
                        <span title="Present">P: <strong>${summary.presentDays}</strong></span> &middot;
                        <span title="Leaves">L: <strong>${summary.paidLeaves + summary.unpaidLeaves}</strong></span> &middot;
                        <span title="Absent">A: <strong>${summary.absentDays}</strong></span>
                    </td>
                    <td>${statusBadge}</td>
                    <td style="text-align: right; white-space: nowrap;">
                        ${isAdmin ? `
                            <button type="button" class="btn-icon" onclick="Employees.openAdjustmentModal('${e.id}')" title="Add Advance / Bonus / Deduction">
                                <i class="fas fa-hand-holding-usd"></i>
                            </button>
                            <button type="button" class="btn-icon" onclick="Employees.openSalarySlip('${e.id}')" title="Generate Salary Slip">
                                <i class="fas fa-file-invoice-dollar"></i>
                            </button>
                            <button type="button" class="btn-icon" onclick="Employees.openEmployeeModal('${e.id}')" title="Edit Employee">
                                <i class="fas fa-pen"></i>
                            </button>
                            <button type="button" class="btn-icon" onclick="Employees.deleteEmployee('${e.id}')" title="Delete Employee">
                                <i class="fas fa-trash-alt"></i>
                            </button>
                        ` : `
                            <button type="button" class="btn btn-sm btn-secondary" onclick="Employees.viewEmployeeHistory('${e.id}')">Record</button>
                        `}
                    </td>
                </tr>
            `;
        }).join('');
    },

    renderAttendanceTab() {
        const tbody = document.getElementById('emp-attendance-tbody');
        if (!tbody) return;

        const dateStr = this.selectedDate || new Date().toISOString().split('T')[0];
        const emps = this.getFilteredEmployees(false);

        if (emps.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--text-muted); padding: 2.5rem;">No active employees to mark attendance for.</td></tr>`;
            return;
        }

        const statuses = [
            { key: 'present', label: 'Present' },
            { key: 'half_day', label: 'Half Day' },
            { key: 'paid_leave', label: 'Paid Leave' },
            { key: 'unpaid_leave', label: 'Unpaid Leave' },
            { key: 'absent', label: 'Absent' }
        ];

        tbody.innerHTML = emps.map(e => {
            const rec = (this.cache.attendance || []).find(a => a.employee_id === e.id && a.attendance_date === dateStr);
            const curStatus = rec ? rec.status : '';
            const curNote = rec ? (rec.note || '') : '';

            const buttonsHtml = statuses.map(s => `
                <button type="button"
                    class="att-pill ${curStatus === s.key ? 'active' : ''}"
                    onclick="Employees.markAttendance('${e.id}', '${s.key}')">
                    ${s.label}
                </button>
            `).join('');

            const hasIn = Boolean(rec?.check_in_at || (curNote && curNote.includes('IN ')));
            const hasOut = Boolean(rec?.check_out_at || (curNote && curNote.includes('OUT ')));

            return `
                <tr>
                    <td>
                        <div style="font-weight: 700;">${UI.escapeHtml(e.full_name)}</div>
                        <div style="font-size: 0.72rem; color: var(--text-muted);">${UI.escapeHtml(e.employee_code)} &middot; ${UI.escapeHtml(e.designation || 'Staff')}</div>
                    </td>
                    <td><span class="badge">${UI.escapeHtml(e.shop || 'Wholesale Shop')}</span></td>
                    <td>
                        <div style="display: flex; gap: 0.35rem; flex-wrap: wrap; margin-bottom: 0.35rem;">
                            <button type="button" class="att-pill ${hasIn ? 'active' : ''}" onclick="Employees.checkIn('${e.id}')" title="Record Check-In timestamp locally & sync">
                                <i class="fas fa-sign-in-alt"></i> Check In
                            </button>
                            <button type="button" class="att-pill ${hasOut ? 'active' : ''}" onclick="Employees.checkOut('${e.id}')" title="Record Check-Out timestamp locally & sync">
                                <i class="fas fa-sign-out-alt"></i> Check Out
                            </button>
                        </div>
                        <div style="display: flex; gap: 0.35rem; flex-wrap: wrap;">${buttonsHtml}</div>
                    </td>
                    <td>
                        <input type="text"
                            class="att-note-input"
                            id="att-note-${e.id}"
                            value="${UI.escapeHtml(curNote)}"
                            placeholder="Reason / check-in note..."
                            onchange="Employees.updateAttendanceNote('${e.id}', this.value)"
                            style="padding: 0.35rem 0.55rem; font-size: 0.78rem; width: 100%; min-width: 150px;">
                    </td>
                    <td style="text-align: right;">
                        <span class="badge ${curStatus ? 'badge-solid' : ''}" style="font-size: 0.7rem;">
                            ${curStatus ? curStatus.replace('_', ' ').toUpperCase() : 'NOT MARKED'}
                        </span>
                        ${rec?._local_pending ? '<div style="font-size:0.65rem;color:var(--text-muted);margin-top:2px;">Queued</div>' : ''}
                    </td>
                </tr>
            `;
        }).join('');
    },

    async checkIn(employeeId) {
        const emp = this.cache.employees.find(e => e.id === employeeId);
        if (!emp) return;
        const now = new Date();
        const dateStr = this.selectedDate || UI.getLocalDateString(now);
        const timeStr = now.toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit', hour12: true });
        const existing = this.cache.attendance.find(a => a.employee_id === employeeId && a.attendance_date === dateStr);
        const prevOut = existing?.check_out_at ? ` | OUT ${new Date(existing.check_out_at).toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit', hour12: true })}` : '';
        const note = `[IN ${timeStr}${prevOut}]`;
        return await this.markAttendance(employeeId, existing?.status || 'present', {
            check_in_at: existing?.check_in_at || now.toISOString(),
            check_out_at: existing?.check_out_at || null,
            overrideNote: note
        });
    },

    async checkOut(employeeId) {
        const emp = this.cache.employees.find(e => e.id === employeeId);
        if (!emp) return;
        const now = new Date();
        const dateStr = this.selectedDate || UI.getLocalDateString(now);
        const timeStr = now.toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit', hour12: true });
        const existing = this.cache.attendance.find(a => a.employee_id === employeeId && a.attendance_date === dateStr);
        const inLabel = existing?.check_in_at
            ? `IN ${new Date(existing.check_in_at).toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit', hour12: true })} | `
            : '';
        const note = `[${inLabel}OUT ${timeStr}]`;
        return await this.markAttendance(employeeId, existing?.status || 'present', {
            check_in_at: existing?.check_in_at || null,
            check_out_at: now.toISOString(),
            overrideNote: note
        });
    },

    async markAttendance(employeeId, status, extra = {}) {
        const emp = this.cache.employees.find(e => e.id === employeeId);
        if (!emp) return;

        const dateStr = this.selectedDate || UI.getLocalDateString(new Date());
        const noteEl = document.getElementById(`att-note-${employeeId}`);
        const note = extra.overrideNote !== undefined ? extra.overrideNote : (noteEl ? noteEl.value.trim() : '');
        const shopId = emp.shop_id || await this._getShopId(emp.shop);
        const nowIso = new Date().toISOString();

        const existingIdx = this.cache.attendance.findIndex(a => a.employee_id === employeeId && a.attendance_date === dateStr);
        const existingRec = existingIdx !== -1 ? this.cache.attendance[existingIdx] : null;
        const recordId = existingRec ? existingRec.id : crypto.randomUUID();

        const dbPayload = {
            id: recordId,
            employee_id: employeeId,
            shop_id: shopId,
            attendance_date: dateStr,
            status: status,
            note: note,
            updated_at: nowIso
        };

        const localRecord = {
            ...dbPayload,
            check_in_at: extra.check_in_at !== undefined ? extra.check_in_at : (existingRec?.check_in_at || null),
            check_out_at: extra.check_out_at !== undefined ? extra.check_out_at : (existingRec?.check_out_at || null),
            _local_pending: true
        };

        // 1. Local-First save (works offline & survives restart)
        if (existingIdx !== -1) {
            this.cache.attendance[existingIdx] = localRecord;
        } else {
            this.cache.attendance.unshift(localRecord);
        }
        await this._saveLocal();

        // 2. Enqueue deterministic attendance upsert (no duplicates by employee_id + attendance_date)
        if (window.SyncEngine) {
            await SyncEngine.enqueue('attendance', 'upsert', {
                id: recordId,
                dbPayload
            }, `attendance:${employeeId}:${dateStr}`);
        } else if (this.useCloud && window.supabaseClient) {
            await window.supabaseClient
                .from('employee_attendance')
                .upsert(dbPayload, { onConflict: 'employee_id,attendance_date' });
        }

        this.updateSyncBadge();
        this.renderKPIs();
        this.renderAttendanceTab();
        const onlineNow = typeof navigator !== 'undefined' ? navigator.onLine : true;
        UI.showToast(
            onlineNow
                ? `${emp.full_name} marked ${status.replace('_', ' ')} (saved locally & syncing).`
                : `${emp.full_name} marked ${status.replace('_', ' ')} offline — queued for sync.`,
            'success'
        );
        return localRecord;
    },

    async updateAttendanceNote(employeeId, noteValue) {
        const dateStr = this.selectedDate || UI.getLocalDateString(new Date());
        const existing = this.cache.attendance.find(a => a.employee_id === employeeId && a.attendance_date === dateStr);
        await this.markAttendance(employeeId, existing?.status || 'present', {
            overrideNote: String(noteValue || '').trim()
        });
    },

    async markAllPresent() {
        const emps = this.getFilteredEmployees(false);
        if (emps.length === 0) return;
        for (const emp of emps) {
            const existing = this.cache.attendance.find(a => a.employee_id === emp.id && a.attendance_date === this.selectedDate);
            if (!existing) {
                await this.markAttendance(emp.id, 'present');
            }
        }
        UI.showToast(`All unmarked staff marked Present for ${this.selectedDate}.`, 'success');
    },

    populateHistoryEmployeeDropdown() {
        const select = document.getElementById('emp-history-employee');
        if (!select) return;
        const current = select.value || 'all';
        const emps = this.getFilteredEmployees(true);
        select.innerHTML = `<option value="all">All Employees</option>` +
            emps.map(e => `<option value="${e.id}">${UI.escapeHtml(e.full_name)} (${UI.escapeHtml(e.employee_code)})</option>`).join('');
        if ([...select.options].some(o => o.value === current)) {
            select.value = current;
        }
    },

    viewEmployeeHistory(employeeId) {
        this.switchTab('history');
        const sel = document.getElementById('emp-history-employee');
        if (sel) sel.value = employeeId;
        this.renderHistoryTab();
    },

    renderHistoryTab() {
        const tbody = document.getElementById('emp-history-tbody');
        const summaryEl = document.getElementById('emp-history-summary');
        if (!tbody) return;

        const month = this.selectedMonth || new Date().toISOString().slice(0, 7);
        const empFilter = document.getElementById('emp-history-employee')?.value || 'all';
        const emps = this.getFilteredEmployees(true);
        const empMap = Object.fromEntries(emps.map(e => [e.id, e]));

        let records = (this.cache.attendance || []).filter(a =>
            String(a.attendance_date || '').startsWith(month) &&
            empMap[a.employee_id] &&
            (empFilter === 'all' || a.employee_id === empFilter)
        );
        records.sort((a, b) => String(b.attendance_date).localeCompare(String(a.attendance_date)));

        const counts = { present: 0, half_day: 0, paid_leave: 0, unpaid_leave: 0, absent: 0 };
        records.forEach(r => { if (counts[r.status] !== undefined) counts[r.status]++; });

        if (summaryEl) {
            summaryEl.innerHTML = `
                <span class="badge badge-solid">Present: ${counts.present}</span>
                <span class="badge">Half Day: ${counts.half_day}</span>
                <span class="badge">Paid Leave: ${counts.paid_leave}</span>
                <span class="badge">Unpaid Leave: ${counts.unpaid_leave}</span>
                <span class="badge">Absent: ${counts.absent}</span>
            `;
        }

        if (records.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--text-muted); padding: 2rem;">No attendance or leave entries recorded for ${UI.escapeHtml(month)}.</td></tr>`;
            return;
        }

        tbody.innerHTML = records.map(r => {
            const emp = empMap[r.employee_id];
            const label = String(r.status || '').replace('_', ' ').toUpperCase();
            return `
                <tr>
                    <td class="font-mono">${UI.escapeHtml(r.attendance_date)}</td>
                    <td style="font-weight: 600;">${UI.escapeHtml(emp?.full_name || 'Unknown')}</td>
                    <td><span class="badge">${UI.escapeHtml(emp?.shop || '-')}</span></td>
                    <td><span class="badge ${r.status === 'present' ? 'badge-solid' : ''}">${UI.escapeHtml(label)}</span></td>
                    <td style="color: var(--text-secondary);">${UI.escapeHtml(r.note || '—')}</td>
                </tr>
            `;
        }).join('');
    },

    calculateMonthlyPayroll(employee, monthStr) {
        const baseSalary = Number(employee.monthly_salary) || 0;
        const perDayRate = baseSalary / 30;

        const monthAtt = (this.cache.attendance || []).filter(a =>
            a.employee_id === employee.id && String(a.attendance_date || '').startsWith(monthStr)
        );

        const presentDays = monthAtt.filter(a => a.status === 'present').length;
        const halfDays = monthAtt.filter(a => a.status === 'half_day').length;
        const paidLeaves = monthAtt.filter(a => a.status === 'paid_leave').length;
        const unpaidLeaves = monthAtt.filter(a => a.status === 'unpaid_leave').length;
        const absentDays = monthAtt.filter(a => a.status === 'absent').length;

        const deductibleUnits = absentDays + unpaidLeaves + (halfDays * 0.5);
        const leaveDeduction = Math.round(perDayRate * deductibleUnits);

        const monthAdj = (this.cache.adjustments || []).filter(a =>
            a.employee_id === employee.id && String(a.salary_month || '') === monthStr
        );

        const totalAdvances = monthAdj.filter(a => a.type === 'advance').reduce((s, a) => s + Number(a.amount || 0), 0);
        const totalBonuses = monthAdj.filter(a => a.type === 'bonus').reduce((s, a) => s + Number(a.amount || 0), 0);
        const totalDeductions = monthAdj.filter(a => a.type === 'deduction').reduce((s, a) => s + Number(a.amount || 0), 0);

        const netPayable = Math.max(0, Math.round(baseSalary + totalBonuses - leaveDeduction - totalAdvances - totalDeductions));
        const paidRecord = (this.cache.payroll || []).find(p => p.employee_id === employee.id && p.salary_month === monthStr);

        return {
            employee,
            month: monthStr,
            baseSalary,
            perDayRate: Math.round(perDayRate),
            presentDays,
            halfDays,
            paidLeaves,
            unpaidLeaves,
            absentDays,
            leaveDeduction,
            totalAdvances,
            totalBonuses,
            totalDeductions,
            netPayable,
            adjustments: monthAdj,
            paidRecord: paidRecord || null
        };
    },

    renderPayrollTab() {
        const tbody = document.getElementById('emp-payroll-tbody');
        if (!tbody) return;

        const emps = this.getFilteredEmployees(false);
        const month = this.selectedMonth || new Date().toISOString().slice(0, 7);

        if (emps.length === 0) {
            tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; color: var(--text-muted); padding: 2.5rem;">No active employees found for payroll.</td></tr>`;
            return;
        }

        tbody.innerHTML = emps.map(e => {
            const p = this.calculateMonthlyPayroll(e, month);
            const isPaid = p.paidRecord && p.paidRecord.payment_status === 'paid';
            return `
                <tr>
                    <td>
                        <div style="font-weight: 700;">${UI.escapeHtml(e.full_name)}</div>
                        <div style="font-size: 0.72rem; color: var(--text-muted);">${UI.escapeHtml(e.employee_code)} &middot; ${UI.escapeHtml(e.shop || 'Wholesale Shop')}</div>
                    </td>
                    <td style="text-align: right;" data-numeric="true">${UI.formatCurrency(p.baseSalary)}</td>
                    <td style="font-size: 0.76rem;">
                        P:${p.presentDays} · H:${p.halfDays} · L:${p.paidLeaves + p.unpaidLeaves} · A:${p.absentDays}
                    </td>
                    <td style="text-align: right;" data-numeric="true">${p.leaveDeduction > 0 ? '-' + UI.formatCurrency(p.leaveDeduction) : 'Rs. 0'}</td>
                    <td style="text-align: right;" data-numeric="true">${(p.totalAdvances + p.totalDeductions) > 0 ? '-' + UI.formatCurrency(p.totalAdvances + p.totalDeductions) : 'Rs. 0'}</td>
                    <td style="text-align: right;" data-numeric="true">${p.totalBonuses > 0 ? '+' + UI.formatCurrency(p.totalBonuses) : 'Rs. 0'}</td>
                    <td style="text-align: right; font-weight: 800;" data-numeric="true">${UI.formatCurrency(p.netPayable)}</td>
                    <td style="text-align: right; white-space: nowrap;">
                        <span class="badge ${isPaid ? 'badge-solid' : ''}" style="margin-right: 0.35rem;">${isPaid ? 'PAID' : 'PENDING'}</span>
                        <button type="button" class="btn btn-sm btn-primary" onclick="Employees.openSalarySlip('${e.id}')">
                            <i class="fas fa-file-invoice"></i> Slip
                        </button>
                    </td>
                </tr>
            `;
        }).join('');
    },

    openEmployeeModal(employeeId = null) {
        const form = document.getElementById('employee-form');
        if (!form) return;
        form.reset();

        const title = document.getElementById('employee-modal-title');
        const activeShop = localStorage.getItem('active_shop') || 'All Shops';

        if (employeeId) {
            const emp = this.cache.employees.find(e => e.id === employeeId);
            if (!emp) return;
            if (title) title.textContent = 'Edit Employee Account';
            form.elements['id'].value = emp.id;
            form.elements['fullName'].value = emp.full_name || '';
            form.elements['employeeCode'].value = emp.employee_code || '';
            form.elements['designation'].value = emp.designation || 'Salesman';
            form.elements['phone'].value = emp.phone || '';
            form.elements['cnic'].value = emp.cnic || '';
            form.elements['shop'].value = emp.shop || 'Wholesale Shop';
            form.elements['monthlySalary'].value = emp.monthly_salary || 0;
            form.elements['joiningDate'].value = emp.joining_date || new Date().toISOString().split('T')[0];
            form.elements['status'].value = emp.status || 'active';
            form.elements['notes'].value = emp.notes || '';
        } else {
            if (title) title.textContent = 'Add Employee Account';
            form.elements['id'].value = '';
            const nextNum = (this.cache.employees.length + 1).toString().padStart(3, '0');
            form.elements['employeeCode'].value = `EMP-${nextNum}`;
            form.elements['joiningDate'].value = new Date().toISOString().split('T')[0];
            form.elements['shop'].value = activeShop !== 'All Shops' ? activeShop : 'Wholesale Shop';
            form.elements['status'].value = 'active';
        }

        UI.showModal('employee-modal');
    },

    async handleSaveEmployee(form) {
        const fd = new FormData(form);
        const existingId = String(fd.get('id') || '').trim();
        const fullName = String(fd.get('fullName') || '').trim();
        const employeeCode = String(fd.get('employeeCode') || '').trim() || `EMP-${Date.now().toString().slice(-4)}`;
        const shopName = String(fd.get('shop') || 'Wholesale Shop');

        if (!fullName) {
            UI.showToast('Employee full name is required.', 'error');
            return;
        }

        const shopId = await this._getShopId(shopName);
        const record = {
            id: existingId || crypto.randomUUID(),
            shop_id: shopId,
            employee_code: employeeCode,
            full_name: fullName,
            designation: String(fd.get('designation') || 'Salesman').trim(),
            phone: String(fd.get('phone') || '').trim(),
            cnic: String(fd.get('cnic') || '').trim(),
            monthly_salary: Math.max(0, parseFloat(fd.get('monthlySalary')) || 0),
            joining_date: String(fd.get('joiningDate') || new Date().toISOString().split('T')[0]),
            status: String(fd.get('status') || 'active'),
            notes: String(fd.get('notes') || '').trim()
        };

        if (this.useCloud && window.supabaseClient) {
            const { error } = existingId
                ? await window.supabaseClient.from('employees').update(record).eq('id', existingId)
                : await window.supabaseClient.from('employees').insert(record);
            if (error) {
                UI.showToast(error.message || 'Failed to save employee.', 'error');
                return;
            }
        }

        const cacheObj = { ...record, shop: shopName };
        const idx = this.cache.employees.findIndex(e => e.id === record.id);
        if (idx !== -1) this.cache.employees[idx] = cacheObj;
        else this.cache.employees.unshift(cacheObj);

        this._saveLocal();
        UI.hideModal('employee-modal');
        this.render();
        UI.showToast(`Employee "${fullName}" saved.`, 'success');
    },

    async deleteEmployee(employeeId) {
        const emp = this.cache.employees.find(e => e.id === employeeId);
        if (!emp) return;
        if (!confirm(`Delete employee "${emp.full_name}" and their attendance/payroll records?`)) return;

        if (this.useCloud && window.supabaseClient) {
            const { error } = await window.supabaseClient.from('employees').delete().eq('id', employeeId);
            if (error) {
                UI.showToast(error.message || 'Failed to delete employee.', 'error');
                return;
            }
        }

        this.cache.employees = this.cache.employees.filter(e => e.id !== employeeId);
        this.cache.attendance = this.cache.attendance.filter(a => a.employee_id !== employeeId);
        this.cache.adjustments = this.cache.adjustments.filter(a => a.employee_id !== employeeId);
        this.cache.payroll = this.cache.payroll.filter(p => p.employee_id !== employeeId);
        this._saveLocal();
        this.render();
        UI.showToast(`Employee "${emp.full_name}" deleted.`, 'success');
    },

    openAdjustmentModal(employeeId) {
        const emp = this.cache.employees.find(e => e.id === employeeId);
        if (!emp) return;
        const form = document.getElementById('employee-adjustment-form');
        if (!form) return;
        form.reset();
        form.elements['employeeId'].value = emp.id;
        form.elements['salaryMonth'].value = this.selectedMonth;
        form.elements['entryDate'].value = new Date().toISOString().split('T')[0];

        const subtitle = document.getElementById('emp-adj-employee-name');
        if (subtitle) subtitle.textContent = `${emp.full_name} (${emp.employee_code})`;

        UI.showModal('employee-adjustment-modal');
    },

    async handleSaveAdjustment(form) {
        const fd = new FormData(form);
        const employeeId = String(fd.get('employeeId') || '');
        const emp = this.cache.employees.find(e => e.id === employeeId);
        if (!emp) return;

        const amount = parseFloat(fd.get('amount')) || 0;
        if (amount <= 0) {
            UI.showToast('Amount must be greater than zero.', 'error');
            return;
        }

        const shopId = emp.shop_id || await this._getShopId(emp.shop);
        const record = {
            id: crypto.randomUUID(),
            employee_id: employeeId,
            shop_id: shopId,
            entry_date: String(fd.get('entryDate') || new Date().toISOString().split('T')[0]),
            salary_month: String(fd.get('salaryMonth') || this.selectedMonth),
            type: String(fd.get('type') || 'advance'),
            amount: amount,
            note: String(fd.get('note') || '').trim()
        };

        if (this.useCloud && window.supabaseClient) {
            const { error } = await window.supabaseClient.from('employee_adjustments').insert(record);
            if (error) {
                UI.showToast(error.message || 'Failed to save entry.', 'error');
                return;
            }
        }

        this.cache.adjustments.unshift(record);
        this._saveLocal();
        UI.hideModal('employee-adjustment-modal');
        this.render();
        UI.showToast(`${record.type.toUpperCase()} of ${UI.formatCurrency(amount)} recorded.`, 'success');
    },

    openSalarySlip(employeeId) {
        const emp = this.cache.employees.find(e => e.id === employeeId);
        if (!emp) return;

        const month = this.selectedMonth || new Date().toISOString().slice(0, 7);
        const data = this.calculateMonthlyPayroll(emp, month);
        this.activeSlipData = data;

        const body = document.getElementById('salary-slip-modal-body');
        if (!body) return;

        const isPaid = data.paidRecord && data.paidRecord.payment_status === 'paid';
        const monthLabel = new Date(`${month}-01T00:00:00`).toLocaleDateString('en-PK', { month: 'long', year: 'numeric' });

        const adjRows = data.adjustments.length > 0
            ? data.adjustments.map(a => `
                <div style="display: flex; justify-content: space-between; font-size: 0.78rem; padding: 0.25rem 0; border-bottom: 1px dashed var(--border-color);">
                    <span>${UI.escapeHtml(a.entry_date)} · ${UI.escapeHtml(a.type.toUpperCase())}${a.note ? ' (' + UI.escapeHtml(a.note) + ')' : ''}</span>
                    <strong>${a.type === 'bonus' ? '+' : '-'}${UI.formatCurrency(a.amount)}</strong>
                </div>
            `).join('')
            : '<div style="font-size: 0.78rem; color: var(--text-muted);">No advances, bonuses, or extra deductions this month.</div>';

        body.innerHTML = `
            <div style="text-align: center; padding-bottom: 0.85rem; border-bottom: 2px solid var(--text-main); margin-bottom: 0.9rem;">
                <div style="font-size: 1.15rem; font-weight: 800; letter-spacing: 0.08em;">IHM SHOP</div>
                <div style="font-size: 0.75rem; color: var(--text-muted); text-transform: uppercase;">Employee Salary Slip &middot; ${UI.escapeHtml(monthLabel)}</div>
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.45rem 1rem; font-size: 0.82rem; margin-bottom: 0.9rem; background: var(--bg-subtle); padding: 0.75rem; border-radius: var(--radius-md); border: 1px solid var(--border-color);">
                <div><span style="color: var(--text-muted);">Employee:</span> <strong>${UI.escapeHtml(emp.full_name)}</strong></div>
                <div><span style="color: var(--text-muted);">ID:</span> <strong class="font-mono">${UI.escapeHtml(emp.employee_code)}</strong></div>
                <div><span style="color: var(--text-muted);">Role:</span> <strong>${UI.escapeHtml(emp.designation || 'Staff')}</strong></div>
                <div><span style="color: var(--text-muted);">Branch:</span> <strong>${UI.escapeHtml(emp.shop || 'Wholesale Shop')}</strong></div>
                <div><span style="color: var(--text-muted);">Phone:</span> <strong>${UI.escapeHtml(emp.phone || '-')}</strong></div>
                <div><span style="color: var(--text-muted);">Status:</span> <strong>${isPaid ? 'PAID' : 'PENDING'}</strong></div>
            </div>

            <div style="display: flex; gap: 0.4rem; flex-wrap: wrap; margin-bottom: 0.9rem;">
                <span class="badge badge-solid">Present: ${data.presentDays}</span>
                <span class="badge">Half Day: ${data.halfDays}</span>
                <span class="badge">Paid Leave: ${data.paidLeaves}</span>
                <span class="badge">Unpaid Leave: ${data.unpaidLeaves}</span>
                <span class="badge">Absent: ${data.absentDays}</span>
            </div>

            <div style="border-top: 1px solid var(--border-color); padding-top: 0.65rem; font-size: 0.85rem;">
                <div style="display: flex; justify-content: space-between; margin-bottom: 0.35rem;">
                    <span>Basic Monthly Salary</span>
                    <strong>${UI.formatCurrency(data.baseSalary)}</strong>
                </div>
                <div style="display: flex; justify-content: space-between; margin-bottom: 0.35rem;">
                    <span>Bonuses / Commission</span>
                    <strong>+${UI.formatCurrency(data.totalBonuses)}</strong>
                </div>
                <div style="display: flex; justify-content: space-between; margin-bottom: 0.35rem; color: var(--text-secondary);">
                    <span>Absent / Unpaid Leave Deduction (${UI.formatCurrency(data.perDayRate)}/day)</span>
                    <strong>-${UI.formatCurrency(data.leaveDeduction)}</strong>
                </div>
                <div style="display: flex; justify-content: space-between; margin-bottom: 0.35rem; color: var(--text-secondary);">
                    <span>Salary Advances</span>
                    <strong>-${UI.formatCurrency(data.totalAdvances)}</strong>
                </div>
                <div style="display: flex; justify-content: space-between; margin-bottom: 0.5rem; color: var(--text-secondary);">
                    <span>Other Deductions</span>
                    <strong>-${UI.formatCurrency(data.totalDeductions)}</strong>
                </div>
                <div style="display: flex; justify-content: space-between; font-size: 1.05rem; font-weight: 800; border-top: 2px dashed var(--text-main); padding-top: 0.55rem; margin-top: 0.35rem;">
                    <span>NET PAYABLE SALARY</span>
                    <span>${UI.formatCurrency(data.netPayable)}</span>
                </div>
            </div>

            <div style="margin-top: 0.9rem; padding-top: 0.65rem; border-top: 1px solid var(--border-color);">
                <div style="font-size: 0.72rem; font-weight: 700; text-transform: uppercase; color: var(--text-muted); margin-bottom: 0.35rem;">Month Adjustments Breakdown</div>
                ${adjRows}
            </div>
        `;

        const markPaidBtn = document.getElementById('emp-mark-paid-btn');
        if (markPaidBtn) {
            markPaidBtn.innerHTML = isPaid ? '<i class="fas fa-check-circle"></i> Paid (Update)' : '<i class="fas fa-check"></i> Mark Salary Paid';
        }

        UI.showModal('salary-slip-modal');
    },

    async markSalaryPaid() {
        if (!this.activeSlipData) return;
        const d = this.activeSlipData;
        const shopId = d.employee.shop_id || await this._getShopId(d.employee.shop);

        const record = {
            id: d.paidRecord ? d.paidRecord.id : crypto.randomUUID(),
            employee_id: d.employee.id,
            shop_id: shopId,
            salary_month: d.month,
            base_salary: d.baseSalary,
            present_days: d.presentDays,
            half_days: d.halfDays,
            absent_days: d.absentDays,
            paid_leaves: d.paidLeaves,
            unpaid_leaves: d.unpaidLeaves,
            leave_deduction: d.leaveDeduction,
            total_advances: d.totalAdvances,
            total_deductions: d.totalDeductions,
            total_bonuses: d.totalBonuses,
            net_payable: d.netPayable,
            payment_status: 'paid',
            payment_method: 'cash',
            paid_at: new Date().toISOString()
        };

        if (this.useCloud && window.supabaseClient) {
            const { error } = await window.supabaseClient
                .from('employee_payroll')
                .upsert(record, { onConflict: 'employee_id,salary_month' });
            if (error) {
                UI.showToast(error.message || 'Failed to record payroll payment.', 'error');
                return;
            }
        }

        const idx = this.cache.payroll.findIndex(p => p.employee_id === record.employee_id && p.salary_month === record.salary_month);
        if (idx !== -1) this.cache.payroll[idx] = record;
        else this.cache.payroll.unshift(record);

        this._saveLocal();
        this.openSalarySlip(d.employee.id);
        this.renderPayrollTab();
        UI.showToast(`Salary marked PAID for ${d.employee.full_name} (${d.month}).`, 'success');
    },

    printSalarySlip(format = 'a4') {
        if (!this.activeSlipData) return;
        const d = this.activeSlipData;
        const emp = d.employee;
        const logoUrl = new URL('assets/ihm_logo.jpg', window.location.href).href;
        const monthLabel = new Date(`${d.month}-01T00:00:00`).toLocaleDateString('en-PK', { month: 'long', year: 'numeric' });
        const isThermal = format === 'thermal';

        let printFrame = document.getElementById('salary-print-frame');
        if (!printFrame) {
            printFrame = document.createElement('iframe');
            printFrame.id = 'salary-print-frame';
            printFrame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
            document.body.appendChild(printFrame);
        }

        const doc = printFrame.contentWindow.document;
        doc.open();
        doc.write(`
            <html>
            <head>
                <title>Salary Slip - ${UI.escapeHtml(emp.full_name)} (${UI.escapeHtml(d.month)})</title>
                <style>
                    * { box-sizing: border-box; margin: 0; padding: 0; }
                    @page { size: ${isThermal ? '80mm auto' : 'A4 portrait'}; margin: ${isThermal ? '0' : '14mm'}; }
                    body {
                        width: ${isThermal ? '72mm' : '100%'};
                        padding: ${isThermal ? '3mm 2mm' : '0'};
                        font-family: Arial, Helvetica, sans-serif;
                        color: #000;
                        background: #fff;
                        font-size: ${isThermal ? '10px' : '13px'};
                        line-height: 1.4;
                    }
                    .slip { max-width: ${isThermal ? '68mm' : '680px'}; margin: 0 auto; border: ${isThermal ? 'none' : '1.5px solid #000'}; padding: ${isThermal ? '0' : '22px'}; }
                    .header { text-align: center; border-bottom: 1.5px solid #000; padding-bottom: 8px; margin-bottom: 10px; }
                    .header img { max-height: ${isThermal ? '40px' : '54px'}; filter: grayscale(100%); margin-bottom: 4px; }
                    table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
                    td, th { padding: ${isThermal ? '3px 0' : '6px 8px'}; text-align: left; }
                    .num { text-align: right; font-weight: 700; }
                    .bordered td, .bordered th { border-bottom: 1px dashed #000; }
                    .total-row td { border-top: 2px solid #000; border-bottom: 2px solid #000; font-weight: 900; font-size: ${isThermal ? '12px' : '15px'}; padding: 6px 0; }
                    .sigs { display: flex; justify-content: space-between; margin-top: ${isThermal ? '18px' : '40px'}; font-size: ${isThermal ? '9px' : '12px'}; }
                    .sig-line { width: 42%; border-top: 1px solid #000; padding-top: 4px; text-align: center; }
                </style>
            </head>
            <body>
                <div class="slip">
                    <div class="header">
                        <img src="${logoUrl}"><br>
                        <h1 style="font-size: ${isThermal ? '16px' : '22px'}; letter-spacing: 1px;">IHM SHOP</h1>
                        <div style="font-weight: 700;">EMPLOYEE SALARY SLIP</div>
                        <div>${UI.escapeHtml(monthLabel)} &middot; ${UI.escapeHtml(emp.shop || 'Wholesale Shop')}</div>
                    </div>
                    <table>
                        <tr><td>Employee:</td><td class="num">${UI.escapeHtml(emp.full_name)}</td></tr>
                        <tr><td>Emp Code:</td><td class="num">${UI.escapeHtml(emp.employee_code)}</td></tr>
                        <tr><td>Designation:</td><td class="num">${UI.escapeHtml(emp.designation || 'Staff')}</td></tr>
                        <tr><td>Phone / CNIC:</td><td class="num">${UI.escapeHtml(emp.phone || '-')}${emp.cnic ? ' / ' + UI.escapeHtml(emp.cnic) : ''}</td></tr>
                        <tr><td>Attendance:</td><td class="num">P:${d.presentDays} H:${d.halfDays} PL:${d.paidLeaves} UL:${d.unpaidLeaves} A:${d.absentDays}</td></tr>
                    </table>
                    <table class="bordered">
                        <thead><tr style="border-bottom: 1.5px solid #000;"><th>Description</th><th class="num">Amount</th></tr></thead>
                        <tbody>
                            <tr><td>Basic Monthly Salary</td><td class="num">${UI.formatCurrency(d.baseSalary)}</td></tr>
                            <tr><td>Bonuses / Commission</td><td class="num">+${UI.formatCurrency(d.totalBonuses)}</td></tr>
                            <tr><td>Absent / Unpaid Leave Deduction</td><td class="num">-${UI.formatCurrency(d.leaveDeduction)}</td></tr>
                            <tr><td>Salary Advances</td><td class="num">-${UI.formatCurrency(d.totalAdvances)}</td></tr>
                            <tr><td>Other Deductions</td><td class="num">-${UI.formatCurrency(d.totalDeductions)}</td></tr>
                            <tr class="total-row"><td>NET PAYABLE SALARY</td><td class="num">${UI.formatCurrency(d.netPayable)}</td></tr>
                        </tbody>
                    </table>
                    <div style="font-size: ${isThermal ? '9px' : '11px'}; margin-top: 6px;">
                        Generated: ${new Date().toLocaleString()} &middot; Status: ${d.paidRecord?.payment_status === 'paid' ? 'PAID' : 'PENDING'}
                    </div>
                    <div class="sigs">
                        <div class="sig-line">Employer Signature</div>
                        <div class="sig-line">Employee Signature</div>
                    </div>
                </div>
            </body>
            </html>
        `);
        doc.close();
        printFrame.contentWindow.focus();
        setTimeout(() => printFrame.contentWindow.print(), 300);
    }
};

window.Employees = Employees;
