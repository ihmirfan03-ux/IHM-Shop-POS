const Analytics = {
    isRendering: false,
    activeRange: 'daily',

    ranges: {
        daily: {
            label: 'Today',
            title: 'Daily Sales',
            subtitle: 'Showing completed sales from today.'
        },
        yesterday: {
            label: 'Yesterday',
            title: 'Yesterday Sales',
            subtitle: 'Showing completed sales from yesterday.'
        },
        weekly: {
            label: 'Last 7 Days',
            title: 'Weekly Sales',
            subtitle: 'Showing completed sales from the last 7 days.'
        },
        monthly: {
            label: 'This Month',
            title: 'Monthly Sales',
            subtitle: 'Showing completed sales from the current month.'
        },
        previousMonth: {
            label: 'Previous Month',
            title: 'Previous Month Sales',
            subtitle: 'Showing completed sales from the previous calendar month.'
        }
    },

    init() {
        this.setupListeners();
    },

    setupListeners() {
        window.addEventListener('pageShow', (e) => {
            if (e.detail.page === 'analytics') {
                requestAnimationFrame(() => this.render());
            }
        });

        window.addEventListener('inventoryUpdate', () => {
            this.render();
        });

        document.querySelectorAll('[data-analytics-range]').forEach(button => {
            button.addEventListener('click', () => {
                this.activeRange = button.dataset.analyticsRange || 'daily';
                document.querySelectorAll('[data-analytics-range]').forEach(tab => {
                    tab.classList.toggle('active', tab === button);
                });
                const reportRange = document.getElementById('analytics-report-range');
                if (reportRange && this.ranges[this.activeRange]) {
                    reportRange.value = this.activeRange;
                }
                this.clearCustomDateRange();
                this.render();
            });
        });

        ['analytics-date-from', 'analytics-date-to'].forEach(id => {
            const picker = document.getElementById(id);
            if (picker) {
                picker.addEventListener('change', () => {
                    if (this.hasCustomDateRange()) {
                        this.activeRange = 'custom';
                        const reportRange = document.getElementById('analytics-report-range');
                        if (reportRange) reportRange.value = 'custom';
                        document.querySelectorAll('[data-analytics-range]').forEach(tab => tab.classList.remove('active'));
                        this.render();
                    }
                });
            }
        });

        const reportRange = document.getElementById('analytics-report-range');
        if (reportRange) {
            reportRange.addEventListener('change', () => {
                const val = reportRange.value;
                if (val === 'custom') {
                    if (this.hasCustomDateRange()) {
                        this.activeRange = 'custom';
                        document.querySelectorAll('[data-analytics-range]').forEach(tab => tab.classList.remove('active'));
                        this.render();
                    }
                } else if (this.ranges[val]) {
                    this.activeRange = val;
                    document.querySelectorAll('[data-analytics-range]').forEach(tab => {
                        tab.classList.toggle('active', tab.dataset.analyticsRange === val);
                    });
                    this.clearCustomDateRange();
                    this.render();
                }
            });
        }

        const printButton = document.getElementById('analytics-print-pdf-btn');
        if (printButton) printButton.addEventListener('click', () => this.printPdfReport());

        const downloadButton = document.getElementById('analytics-download-pdf-btn');
        if (downloadButton) downloadButton.addEventListener('click', () => this.downloadPdfReport());
    },

    render() {
        if (this.isRendering) return;
        this.isRendering = true;

        try {
            const sales = Store.getFilteredSales() || [];
            const inventory = Store.getFilteredAllProducts();
            const filteredSales = this.getSalesForRange(sales, this.activeRange);

            this.updateRangeCopy();
            this.updateFinancialSummary(filteredSales);
            this.calculateMetrics(filteredSales, inventory);
            this.renderSalesAndAnalyticsSummaryTable(sales, inventory);
            this.renderTopSellers(filteredSales, inventory);
            this.renderLeastDemanded(filteredSales, inventory);
            this.renderDetailedPerformance(filteredSales, inventory);
            this.renderOrders(filteredSales);
        } finally {
            this.isRendering = false;
        }
    },

    renderSalesAndAnalyticsSummaryTable(sales, inventory) {
        const tbody = document.getElementById('sales-analytics-summary-body');
        if (!tbody) return;

        const now = new Date();
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
        const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

        const yesterdayStart = new Date(todayStart);
        yesterdayStart.setDate(yesterdayStart.getDate() - 1);
        const yesterdayEnd = new Date(todayEnd);
        yesterdayEnd.setDate(yesterdayEnd.getDate() - 1);

        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
        const prevMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
        const prevMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);

        const inRange = (s, start, end) => {
            const t = new Date(s.timestamp);
            return !isNaN(t.getTime()) && t >= start && (!end || t <= end);
        };

        const getStats = (periodSales) => {
            const revenue = this.getSalesRevenue(periodSales);
            const orders = periodSales.length;
            const units = this.getSalesUnits(periodSales);
            const cost = periodSales.reduce((sum, sale) => {
                return sum + this.getSaleItems(sale).reduce((itemSum, item) => {
                    const fallback = inventory.find(p => p.id === item.id);
                    const costPrice = Number(item.costPrice ?? fallback?.costPrice ?? 0);
                    return itemSum + (costPrice * Number(item.quantity || 0));
                }, 0);
            }, 0);
            const profit = revenue - cost;
            const margin = revenue > 0 ? (profit / revenue) * 100 : 0;
            return { revenue, orders, units, profit, margin };
        };

        const todayStats = getStats(sales.filter(s => inRange(s, todayStart, todayEnd)));
        const yesterdayStats = getStats(sales.filter(s => inRange(s, yesterdayStart, yesterdayEnd)));
        const monthStats = getStats(sales.filter(s => inRange(s, monthStart, null)));
        const previousMonthStats = getStats(sales.filter(s => inRange(s, prevMonthStart, prevMonthEnd)));
        const allTimeStats = getStats(sales);

        const rows = [
            { period: 'Today', stats: todayStats },
            { period: 'Yesterday', stats: yesterdayStats },
            { period: 'This Month', stats: monthStats },
            { period: 'Previous Month', stats: previousMonthStats },
            { period: 'All Time (Loaded)', stats: allTimeStats }
        ];

        const isEmployee = window.isCostPriceAllowed ? !window.isCostPriceAllowed() : (localStorage.getItem('user_role') !== 'admin');
        const thead = tbody.previousElementSibling;
        if (thead) {
            const headers = thead.querySelectorAll('th');
            if (headers.length >= 6) {
                headers[4].style.display = isEmployee ? 'none' : '';
                headers[5].style.display = isEmployee ? 'none' : '';
            }
        }

        tbody.innerHTML = rows.map(row => {
            const s = row.stats;
            return `
                <tr>
                    <td style="font-weight: 700;">${row.period}</td>
                    <td style="font-weight: 700;" data-numeric="true">${UI.formatCurrency(s.revenue)}</td>
                    <td data-numeric="true">${s.orders.toLocaleString()}</td>
                    <td data-numeric="true">${s.units.toLocaleString()}</td>
                    ${isEmployee ? '' : `<td style="font-weight: 700;" data-numeric="true">${UI.formatCurrency(s.profit)}</td>`}
                    ${isEmployee ? '' : `<td style="font-weight: 600;" data-numeric="true">${s.margin.toFixed(1)}%</td>`}
                </tr>
            `;
        }).join('');
    },

    getSalesForRange(sales, range) {
        const win = this.getRangeWindow(range);
        if (!win) return this.sortSales(sales);

        return this.sortSales(sales.filter(sale => {
            const timestamp = new Date(sale?.timestamp);
            return !Number.isNaN(timestamp.getTime()) && timestamp >= win.start && timestamp <= win.end;
        }));
    },

    getRangeWindow(range) {
        const now = new Date();

        if (range === 'custom') {
            return this.getCustomDateRange();
        }
        if (range === 'weekly') {
            const start = new Date(now);
            start.setDate(now.getDate() - 6);
            start.setHours(0, 0, 0, 0);
            return { start, end: now };
        }
        if (range === 'monthly') {
            return { start: new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0), end: now };
        }
        if (range === 'previousMonth') {
            return {
                start: new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0),
                end: new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999)
            };
        }
        if (range === 'yesterday') {
            const start = new Date(now);
            start.setDate(now.getDate() - 1);
            start.setHours(0, 0, 0, 0);
            const end = new Date(now);
            end.setDate(now.getDate() - 1);
            end.setHours(23, 59, 59, 999);
            return { start, end };
        }

        const start = new Date(now);
        start.setHours(0, 0, 0, 0);
        return { start, end: now };
    },

    sortSales(sales) {
        return [...sales].sort((a, b) => {
            const timeA = a?.timestamp ? new Date(a.timestamp).getTime() : 0;
            const timeB = b?.timestamp ? new Date(b.timestamp).getTime() : 0;
            return (Number.isNaN(timeB) ? 0 : timeB) - (Number.isNaN(timeA) ? 0 : timeA);
        });
    },

    hasCustomDateRange() {
        const from = document.getElementById('analytics-date-from');
        const to = document.getElementById('analytics-date-to');
        return Boolean(from?.value || to?.value);
    },

    clearCustomDateRange() {
        const from = document.getElementById('analytics-date-from');
        const to = document.getElementById('analytics-date-to');
        if (from) from.value = '';
        if (to) to.value = '';
    },

    getCustomDateRange() {
        const from = document.getElementById('analytics-date-from');
        const to = document.getElementById('analytics-date-to');
        const fromValue = from?.value || to?.value;
        const toValue = to?.value || from?.value;
        if (!fromValue || !toValue) return null;

        const start = this.parseDateInput(fromValue, false);
        const end = this.parseDateInput(toValue, true);
        if (!start || !end) return null;
        if (start > end) {
            return { start: this.parseDateInput(toValue, false), end: this.parseDateInput(fromValue, true) };
        }
        return { start, end };
    },

    parseDateInput(value, endOfDay = false) {
        const [year, month, day] = String(value || '').split('-').map(Number);
        if (!year || !month || !day) return null;
        return endOfDay
            ? new Date(year, month - 1, day, 23, 59, 59, 999)
            : new Date(year, month - 1, day, 0, 0, 0, 0);
    },

    updateRangeCopy() {
        if (this.activeRange === 'custom') {
            const win = this.getRangeWindow('custom');
            const dateStr = win ? this.formatDateRange(win.start, win.end) : 'Selected Date Range';
            this.setText('analytics-range-label', 'Custom Range');
            this.setText('analytics-range-title', dateStr);
            this.setText('analytics-range-subtitle', 'Showing completed sales within the selected date range.');
            return;
        }
        const config = this.ranges[this.activeRange] || this.ranges.daily;
        this.setText('analytics-range-label', config.label);
        this.setText('analytics-range-title', config.title);
        this.setText('analytics-range-subtitle', config.subtitle);
    },

    updateFinancialSummary(sales) {
        const totalRevenue = this.getSalesRevenue(sales);
        const totalOrders = sales.length;
        const totalUnits = this.getSalesUnits(sales);
        const averageOrder = totalOrders > 0 ? totalRevenue / totalOrders : 0;

        this.setText('analytic-total-revenue', UI.formatCurrency(totalRevenue));
        this.setText('analytic-order-count', totalOrders.toLocaleString());
        this.setText('analytic-items-sold', totalUnits.toLocaleString());
        this.setText('analytic-average-order', UI.formatCurrency(averageOrder));
    },

    calculateMetrics(sales, inventory) {
        const totalRevenue = this.getSalesRevenue(sales);
        const totalCost = sales.reduce((sum, sale) => {
            return sum + this.getSaleItems(sale).reduce((itemSum, item) => {
                const fallback = inventory.find(p => p.id === item.id);
                const cost = Number(item.costPrice ?? fallback?.costPrice ?? 0);
                return itemSum + (cost * Number(item.quantity || 0));
            }, 0);
        }, 0);

        const totalProfit = totalRevenue - totalCost;
        const margin = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;
        const isAllowedCost = window.isCostPriceAllowed && window.isCostPriceAllowed();

        const lowStockValue = inventory
            .filter(p => Number(p.quantity || 0) <= Number(p.lowStock || 5))
            .reduce((sum, p) => {
                const unit = isAllowedCost && p.costPrice > 0 ? p.costPrice : p.price;
                return sum + (Number(unit || 0) * Number(p.quantity || 0));
            }, 0);

        this.setText('analytic-total-profit', UI.formatCurrency(totalProfit));
        this.setText('analytic-margin', `${margin.toFixed(1)}%`);
        this.setText('analytic-loss', UI.formatCurrency(lowStockValue));
    },

    renderTopSellers(sales, inventory) {
        const container = document.getElementById('top-sellers-list');
        if (!container) return;

        const sorted = this.getItemStats(sales, inventory)
            .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)
            .slice(0, 6);

        if (sorted.length === 0) {
            container.innerHTML = this.getEmptyState('No items sold in this period.');
            return;
        }

        container.innerHTML = sorted.map((stat, index) => `
            <div class="analytics-list-item">
                <div class="analytics-rank">${index + 1}</div>
                <div class="analytics-list-main">
                    <div class="analytics-list-title">${this.escapeHtml(stat.name)}</div>
                    <div class="analytics-list-meta">${this.escapeHtml(stat.type)}</div>
                </div>
                <div class="analytics-list-value">
                    <strong>${stat.qty.toLocaleString()} units</strong>
                    <span>${UI.formatCurrency(stat.revenue)}</span>
                </div>
            </div>
        `).join('');
    },

    renderLeastDemanded(sales, inventory) {
        const container = document.getElementById('least-demanded-list');
        if (!container) return;

        const soldIds = new Set();
        sales.forEach(sale => this.getSaleItems(sale).forEach(item => soldIds.add(item.id)));

        const notSold = inventory
            .filter(product => !soldIds.has(product.id) && Number(product.quantity || 0) > 0)
            .sort((a, b) => Number(b.quantity || 0) - Number(a.quantity || 0))
            .slice(0, 6);

        if (notSold.length === 0) {
            container.innerHTML = this.getEmptyState('All in-stock items moved during this period.');
            return;
        }

        container.innerHTML = notSold.map(product => `
            <div class="analytics-list-item">
                <div class="analytics-rank"><i class="fas fa-box"></i></div>
                <div class="analytics-list-main">
                    <div class="analytics-list-title">${this.escapeHtml(product.name)}</div>
                    <div class="analytics-list-meta">${this.escapeHtml(product.type)} &middot; ${this.escapeHtml(product.shop)}</div>
                </div>
                <div class="analytics-list-value">
                    <strong>${Number(product.quantity || 0).toLocaleString()} in stock</strong>
                    <span>0 sold</span>
                </div>
            </div>
        `).join('');
    },

    renderDetailedPerformance(sales, inventory) {
        const container = document.getElementById('detailed-item-performance');
        if (!container) return;

        const isEmployee = window.isCostPriceAllowed ? !window.isCostPriceAllowed() : (localStorage.getItem('user_role') !== 'admin');
        const colCount = isEmployee ? 4 : 5;

        const sorted = this.getItemStats(sales, inventory)
            .sort((a, b) => b.revenue - a.revenue || b.qty - a.qty);

        if (sorted.length === 0) {
            container.innerHTML = `<tr><td colspan="${colCount}" style="text-align:center; padding: 2rem; color: var(--text-muted);">No items sold in this period.</td></tr>`;
            return;
        }

        container.innerHTML = sorted.map(item => `
            <tr>
                <td>
                    <div style="font-weight: 700;">${this.escapeHtml(item.name)}</div>
                    <div style="font-size: 0.72rem; color: var(--text-muted);">${this.escapeHtml(item.type)}</div>
                </td>
                <td style="font-weight: 700;" data-numeric="true">${item.qty.toLocaleString()}</td>
                <td style="font-weight: 700;" data-numeric="true">${UI.formatCurrency(item.revenue)}</td>
                ${isEmployee ? '' : `<td style="font-weight: 700;" data-numeric="true">${UI.formatCurrency(item.profit)}</td>`}
                <td style="font-size: 0.78rem; color: var(--text-muted);">${this.formatDate(item.lastSold)}</td>
            </tr>
        `).join('');
    },

    renderOrders(sales) {
        const container = document.getElementById('analytics-orders-list');
        if (!container) return;

        if (sales.length === 0) {
            container.innerHTML = this.getEmptyState('No orders found for this period.');
            return;
        }

        container.innerHTML = sales.slice(0, 15).map(sale => {
            const saleItems = this.getSaleItems(sale);
            const units = saleItems.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
            const itemPreview = saleItems
                .slice(0, 3)
                .map(item => `${this.escapeHtml(String(item.name || 'Item').replace(/^\[DELETED\]\s*/i, ''))} x${Number(item.quantity || 0)}`)
                .join(', ');
            const extraItems = saleItems.length > 3 ? ` +${saleItems.length - 3} more` : '';

            return `
                <div class="analytics-order-card" style="cursor: pointer;" onclick="window.viewReceipt('${sale.id}')">
                    <div class="analytics-order-main">
                        <div class="analytics-order-title font-mono">#${this.escapeHtml(sale.displayId || sale.id.substring(0, 8))}</div>
                        <div class="analytics-order-meta">${this.formatDateTime(sale.timestamp)} &middot; ${units} units &middot; ${this.escapeHtml(sale.paymentMethod || 'cash').toUpperCase()}</div>
                        <div class="analytics-order-meta">${itemPreview}${extraItems}</div>
                    </div>
                    <div class="analytics-order-value">
                        <strong>${UI.formatCurrency(Number(sale.netTotal || sale.total || 0))}</strong>
                        <span>${sale.discount > 0 ? `Disc ${UI.formatCurrency(sale.discount)}` : 'No discount'}</span>
                    </div>
                </div>
            `;
        }).join('');
    },

    printPdfReport() {
        const select = document.getElementById('analytics-report-range');
        const range = select?.value || this.activeRange || 'daily';

        if (range === 'custom' && !this.hasCustomDateRange()) {
            UI.showToast('Select a start and end date first.', 'error');
            return;
        }

        const sales = Store.getFilteredSales() || [];
        const inventory = Store.getFilteredAllProducts();
        const filteredSales = this.getSalesForRange(sales, range);
        const itemStats = this.getItemStats(filteredSales, inventory).sort((a, b) => b.revenue - a.revenue || b.qty - a.qty);
        const metrics = this.getReportMetrics(filteredSales, inventory);
        const periodLabel = this.getReportPeriodLabel(range);
        const report = this.getOrCreateReportContainer();

        report.innerHTML = this.buildReportHtml({ range, periodLabel, sales: filteredSales, itemStats, metrics });

        document.body.classList.add('printing-sales-report');
        window.addEventListener('afterprint', () => {
            document.body.classList.remove('printing-sales-report');
        }, { once: true });
        window.print();
    },

    downloadPdfReport() {
        if (typeof html2pdf === 'undefined') {
            UI.showToast('PDF library failed to load. Please refresh the page.', 'error');
            return;
        }

        const btn = document.getElementById('analytics-download-pdf-btn');
        const originalHtml = btn ? btn.innerHTML : '';
        if (btn) {
            btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Generating...';
            btn.disabled = true;
        }

        const select = document.getElementById('analytics-report-range');
        const range = select?.value || this.activeRange || 'daily';

        if (range === 'custom' && !this.hasCustomDateRange()) {
            UI.showToast('Select a start and end date first.', 'error');
            if (btn) { btn.innerHTML = originalHtml; btn.disabled = false; }
            return;
        }

        const sales = Store.getFilteredSales() || [];
        const inventory = Store.getFilteredAllProducts();
        const filteredSales = this.getSalesForRange(sales, range);
        const itemStats = this.getItemStats(filteredSales, inventory).sort((a, b) => b.revenue - a.revenue || b.qty - a.qty);
        const metrics = this.getReportMetrics(filteredSales, inventory);
        const periodLabel = this.getReportPeriodLabel(range);
        const reportHtml = this.buildReportHtml({ range, periodLabel, sales: filteredSales, itemStats, metrics });

        const opt = {
            margin: 10,
            filename: `IHM_Shop_Sales_Report_${periodLabel.replace(/[^a-z0-9]/gi, '_')}.pdf`,
            image: { type: 'jpeg', quality: 0.98 },
            html2canvas: { scale: 2, useCORS: true, logging: false },
            jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
        };

        html2pdf().set(opt).from(reportHtml).save().then(() => {
            if (btn) { btn.innerHTML = originalHtml; btn.disabled = false; }
        }).catch(err => {
            console.error('PDF Generation Error:', err);
            UI.showToast('Failed to generate PDF report.', 'error');
            if (btn) { btn.innerHTML = originalHtml; btn.disabled = false; }
        });
    },

    getOrCreateReportContainer() {
        let report = document.getElementById('printable-sales-report');
        if (!report) {
            report = document.createElement('div');
            report.id = 'printable-sales-report';
            document.body.appendChild(report);
        }
        return report;
    },

    getReportMetrics(sales, inventory) {
        const revenue = this.getSalesRevenue(sales);
        const orders = sales.length;
        const units = this.getSalesUnits(sales);
        const cost = sales.reduce((sum, sale) => {
            return sum + this.getSaleItems(sale).reduce((itemSum, item) => {
                const fallback = inventory.find(p => p.id === item.id);
                const itemCost = Number(item.costPrice ?? fallback?.costPrice ?? 0);
                return itemSum + (itemCost * Number(item.quantity || 0));
            }, 0);
        }, 0);
        const profit = revenue - cost;
        const margin = revenue > 0 ? (profit / revenue) * 100 : 0;
        const averageOrder = orders > 0 ? revenue / orders : 0;
        return { revenue, orders, units, cost, profit, margin, averageOrder };
    },

    getReportPeriodLabel(range) {
        const win = this.getRangeWindow(range);
        if (!win) return 'All Sales';
        return this.formatDateRange(win.start, win.end);
    },

    buildReportHtml({ range, periodLabel, sales, itemStats, metrics }) {
        const title = this.getReportTitle(range);
        const generatedAt = new Date().toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        const allowedCost = window.isCostPriceAllowed && window.isCostPriceAllowed();

        const itemRows = itemStats.length > 0
            ? itemStats.map(item => {
                const unitPrice = item.qty > 0 ? item.revenue / item.qty : 0;
                return `
                    <tr>
                        <td>${this.escapeHtml(item.name)}</td>
                        <td>${this.escapeHtml(item.type)}</td>
                        <td>${item.qty.toLocaleString()}</td>
                        <td>${UI.formatCurrency(unitPrice)}</td>
                        <td>${UI.formatCurrency(item.revenue)}</td>
                        ${allowedCost ? `<td>${UI.formatCurrency(item.profit)}</td>` : ''}
                        <td>${this.formatDate(item.lastSold)}</td>
                    </tr>
                `;
            }).join('')
            : `<tr><td colspan="${allowedCost ? 7 : 6}" class="sales-report-empty">No items sold in this period.</td></tr>`;

        const orderRows = sales.length > 0
            ? sales.map(sale => {
                const units = this.getSaleItems(sale).reduce((sum, item) => sum + Number(item.quantity || 0), 0);
                const items = this.getSaleItems(sale)
                    .map(item => `${this.escapeHtml(String(item.name || 'Item').replace(/^\[DELETED\]\s*/i, ''))} x${Number(item.quantity || 0)} @ ${UI.formatCurrency(item.price)}`)
                    .join('<br>');

                return `
                    <tr>
                        <td>#${this.escapeHtml(sale.displayId || String(sale.id).substring(0, 8))}</td>
                        <td>${this.formatDateTime(sale.timestamp)}</td>
                        <td>${units.toLocaleString()}</td>
                        <td>${items || '-'}</td>
                        <td>${this.escapeHtml(sale.paymentMethod || '-').toUpperCase()}</td>
                        <td>${UI.formatCurrency(Number(sale.discount || 0))}</td>
                        <td>${UI.formatCurrency(Number(sale.netTotal || sale.total || 0))}</td>
                    </tr>
                `;
            }).join('')
            : '<tr><td colspan="7" class="sales-report-empty">No orders found in this period.</td></tr>';

        return `
            <div class="sales-report-document">
                <header class="sales-report-header">
                    <div>
                        <p>IHM Shop &middot; Mobile Retail POS</p>
                        <h1>${this.escapeHtml(title)}</h1>
                        <span>${this.escapeHtml(periodLabel)}</span>
                    </div>
                    <div class="sales-report-generated">Generated: ${this.escapeHtml(generatedAt)}</div>
                </header>

                <section class="sales-report-summary">
                    <div><span>Net Sales</span><strong>${UI.formatCurrency(metrics.revenue)}</strong></div>
                    <div><span>Orders</span><strong>${metrics.orders.toLocaleString()}</strong></div>
                    <div><span>Units Sold</span><strong>${metrics.units.toLocaleString()}</strong></div>
                    ${allowedCost ? `<div><span>Net Profit</span><strong>${UI.formatCurrency(metrics.profit)}</strong></div>` : ''}
                    ${allowedCost ? `<div><span>Margin</span><strong>${metrics.margin.toFixed(1)}%</strong></div>` : ''}
                    <div><span>Average Order</span><strong>${UI.formatCurrency(metrics.averageOrder)}</strong></div>
                </section>

                <section class="sales-report-section">
                    <h2>Sold Item Breakdown</h2>
                    <table>
                        <thead>
                            <tr>
                                <th>Product</th>
                                <th>Category</th>
                                <th>Qty</th>
                                <th>Avg Price</th>
                                <th>Revenue</th>
                                ${allowedCost ? '<th>Profit</th>' : ''}
                                <th>Last Sold</th>
                            </tr>
                        </thead>
                        <tbody>${itemRows}</tbody>
                    </table>
                </section>

                <section class="sales-report-section">
                    <h2>Sales Orders</h2>
                    <table>
                        <thead>
                            <tr>
                                <th>Invoice</th>
                                <th>Date</th>
                                <th>Qty</th>
                                <th>Items</th>
                                <th>Payment</th>
                                <th>Discount</th>
                                <th>Total</th>
                            </tr>
                        </thead>
                        <tbody>${orderRows}</tbody>
                    </table>
                </section>
            </div>
        `;
    },

    getReportTitle(range) {
        if (range === 'custom') return 'Selected Range Sales Report';
        if (range === 'yesterday') return 'Yesterday Sales Report';
        if (range === 'weekly') return 'Weekly Sales Report';
        if (range === 'monthly') return 'This Month Sales Report';
        if (range === 'previousMonth') return 'Previous Month Sales Report';
        return 'Daily Sales Report';
    },

    getItemStats(sales, inventory) {
        const stats = {};

        sales.forEach(sale => {
            this.getSaleItems(sale).forEach(item => {
                const productId = item.id || item.product_id || '';
                const fallback = inventory.find(p => p.id === productId) || {};
                let productName = item.name || fallback.name || 'Unknown Product';
                productName = String(productName).replace(/^\[DELETED\]\s*/i, '');

                const quantity = Number(item.quantity || 0);
                const price = Number(item.price || item.unit_final_price || 0);
                const cost = Number(item.costPrice ?? fallback.costPrice ?? 0);
                const key = productId || productName;

                if (!stats[key]) {
                    stats[key] = {
                        id: productId,
                        name: productName,
                        type: item.type || fallback.type || 'Item',
                        qty: 0,
                        revenue: 0,
                        cost: 0,
                        profit: 0,
                        lastSold: sale.timestamp
                    };
                }

                stats[key].qty += quantity;
                stats[key].revenue += price * quantity;
                stats[key].cost += cost * quantity;
                stats[key].profit = stats[key].revenue - stats[key].cost;

                if (sale.timestamp && (!stats[key].lastSold || new Date(sale.timestamp) > new Date(stats[key].lastSold))) {
                    stats[key].lastSold = sale.timestamp;
                }
            });
        });

        return Object.values(stats).filter(s => s.qty > 0);
    },

    getSalesRevenue(sales) {
        return sales.reduce((sum, sale) => sum + Number(sale.netTotal || sale.total || 0), 0);
    },

    getSalesUnits(sales) {
        return sales.reduce((sum, sale) => {
            return sum + this.getSaleItems(sale).reduce((itemSum, item) => itemSum + Number(item.quantity || 0), 0);
        }, 0);
    },

    getSaleItems(sale) {
        return Array.isArray(sale?.items) ? sale.items : [];
    },

    setText(id, value) {
        const element = document.getElementById(id);
        if (element) element.textContent = value;
    },

    getEmptyState(message) {
        return `<div class="analytics-empty">${this.escapeHtml(message)}</div>`;
    },

    formatDate(timestamp) {
        if (!timestamp) return '-';
        const date = new Date(timestamp);
        if (Number.isNaN(date.getTime())) return '-';
        return date.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
    },

    formatDateLong(timestamp) {
        if (!timestamp) return '-';
        const date = new Date(timestamp);
        if (Number.isNaN(date.getTime())) return '-';
        return date.toLocaleDateString([], { year: 'numeric', month: 'long', day: 'numeric' });
    },

    formatDateRange(start, end) {
        const startDate = new Date(start);
        const endDate = new Date(end);
        if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return 'Selected Date Range';
        if (startDate.toDateString() === endDate.toDateString()) return this.formatDateLong(startDate);
        return `${this.formatDateLong(startDate)} to ${this.formatDateLong(endDate)}`;
    },

    formatDateTime(timestamp) {
        const date = new Date(timestamp);
        if (Number.isNaN(date.getTime())) return '-';
        return date.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    },

    escapeHtml(value) {
        return UI.escapeHtml(value);
    }
};

window.Analytics = Analytics;
