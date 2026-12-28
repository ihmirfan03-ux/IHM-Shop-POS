const Dashboard = {
    init() {
        this.setupListeners();
    },

    setupListeners() {
        window.addEventListener('pageShow', (e) => {
            if (e.detail.page === 'dashboard') {
                this.renderAll();
            }
        });

        window.addEventListener('inventoryUpdate', () => {
            this.renderAll();
        });
    },

    renderAll() {
        this.renderKPIs();
        this.renderShopCards();
        this.renderRecentSales();
        this.renderBestSellers();
        this.renderLowStockPreview();
    },

    renderKPIs() {
        const products = Store.getFilteredAllProducts();
        const sales = Store.getFilteredSales();
        const activeShop = localStorage.getItem('active_shop') || 'All Shops';

        const subtitleEl = document.getElementById('dash-branch-subtitle');
        if (subtitleEl) {
            subtitleEl.textContent = activeShop === 'All Shops'
                ? 'Real-time retail performance across all connected branches.'
                : `Live retail overview filtered to ${activeShop}.`;
        }

        const todayStr = new Date().toDateString();
        const todaySales = sales.filter(s => s.timestamp && new Date(s.timestamp).toDateString() === todayStr);
        const todayRevenue = todaySales.reduce((sum, s) => sum + Number(s.netTotal || s.total || 0), 0);
        const totalRevenue = sales.reduce((sum, s) => sum + Number(s.netTotal || s.total || 0), 0);

        const totalProducts = products.length;
        const totalUnits = products.reduce((sum, p) => sum + (Number(p.quantity) || 0), 0);

        const allowedCost = window.isCostPriceAllowed && window.isCostPriceAllowed();
        const inventoryValue = products.reduce((sum, p) => {
            const unitVal = allowedCost && p.costPrice > 0 ? p.costPrice : p.price;
            return sum + (Number(unitVal || 0) * Number(p.quantity || 0));
        }, 0);

        const lowStockCount = products.filter(p => Number(p.quantity || 0) <= Number(p.lowStock || 5)).length;

        const totalCostSold = sales.reduce((sum, sale) => {
            return sum + (sale.items || []).reduce((iSum, item) => {
                const fallback = products.find(p => p.id === item.id);
                const cost = Number(item.costPrice ?? fallback?.costPrice ?? 0);
                return iSum + (cost * Number(item.quantity || 0));
            }, 0);
        }, 0);
        const netProfit = totalRevenue - totalCostSold;
        const margin = totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : 0;

        this.setText('dash-today-sales', UI.formatCurrency(todayRevenue));
        this.setText('dash-today-orders', `${todaySales.length} ${todaySales.length === 1 ? 'order' : 'orders'} today`);
        this.setText('dash-total-revenue', UI.formatCurrency(totalRevenue));
        this.setText('dash-total-orders', `${sales.length} completed ${sales.length === 1 ? 'sale' : 'sales'}`);
        this.setText('dash-total-products', totalProducts.toLocaleString());
        this.setText('dash-total-units', `${totalUnits.toLocaleString()} units in stock`);
        this.setText('dash-inventory-value', UI.formatCurrency(inventoryValue));
        this.setText('dash-inventory-value-note', allowedCost ? 'Stock cost / retail valuation' : 'Retail stock valuation');
        this.setText('dash-low-stock-count', lowStockCount.toLocaleString());
        this.setText('dash-net-profit', UI.formatCurrency(netProfit));
        this.setText('dash-profit-margin', `${margin.toFixed(1)}% overall margin`);
    },

    renderShopCards() {
        const allProducts = Store.getAllProducts();
        const allSales = Store.getSales();
        const activeShop = localStorage.getItem('active_shop') || 'All Shops';

        const shops = ['Wholesale Shop', 'Shop 2', 'Shop 3'];
        const ids = ['dash-wholesale-count', 'dash-shop2-count', 'dash-shop3-count'];
        const todayStr = new Date().toDateString();

        document.querySelectorAll('.shop-branch-card').forEach(card => {
            card.classList.toggle('active-branch', card.dataset.branch === activeShop);
        });

        shops.forEach((shopName, i) => {
            const el = document.getElementById(ids[i]);
            if (!el) return;

            const shopProds = allProducts.filter(p => p.shop === shopName);
            const prodCount = shopProds.length;
            const totalStock = shopProds.reduce((sum, p) => sum + (Number(p.quantity) || 0), 0);
            const shopSales = allSales.filter(s => s.shop === shopName);
            const todayTotal = shopSales
                .filter(s => s.timestamp && new Date(s.timestamp).toDateString() === todayStr)
                .reduce((sum, s) => sum + Number(s.netTotal || s.total || 0), 0);

            el.innerHTML = `${prodCount} ${prodCount === 1 ? 'product' : 'products'} &middot; ${totalStock} ${totalStock === 1 ? 'unit' : 'units'}<br>` +
                `<strong style="color: var(--text-main);">Today: ${UI.formatCurrency(todayTotal)}</strong>`;
        });
    },

    renderRecentSales() {
        const sales = Store.getFilteredSales() || [];
        const sortedSales = [...sales].sort((a, b) => {
            const timeA = a?.timestamp ? new Date(a.timestamp).getTime() : 0;
            const timeB = b?.timestamp ? new Date(b.timestamp).getTime() : 0;
            return (isNaN(timeB) ? 0 : timeB) - (isNaN(timeA) ? 0 : timeA);
        });
        const recentSales = sortedSales.slice(0, 8);
        const container = document.getElementById('recent-sales-list');
        if (!container) return;

        if (recentSales.length === 0) {
            container.innerHTML = '<tr><td colspan="6" style="text-align:center; color: var(--text-muted); padding: 2rem;">No sales recorded yet.</td></tr>';
            return;
        }

        container.innerHTML = recentSales.map(sale => {
            const units = (sale.items || []).reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
            const timeStr = sale.timestamp
                ? new Date(sale.timestamp).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
                : 'N/A';

            return `
                <tr style="cursor: pointer;" onclick="window.viewReceipt('${sale.id}')">
                    <td><span class="font-mono" style="font-weight: 700;">#${UI.escapeHtml(sale.displayId || sale.id.substring(0, 8))}</span></td>
                    <td>
                        <div style="font-weight: 600;">${UI.escapeHtml(sale.customerName || 'Walk-in')}</div>
                        <div style="font-size: 0.72rem; color: var(--text-muted);">${UI.escapeHtml(sale.shop)}</div>
                    </td>
                    <td>${units} ${units === 1 ? 'unit' : 'units'}</td>
                    <td><span class="badge" style="text-transform: uppercase;">${UI.escapeHtml(sale.paymentMethod || 'cash')}</span></td>
                    <td style="text-align: right; font-weight: 700;" data-numeric="true">${UI.formatCurrency(sale.netTotal || sale.total)}</td>
                    <td style="text-align: right; color: var(--text-muted); font-size: 0.78rem;">${timeStr}</td>
                </tr>
            `;
        }).join('');
    },

    renderBestSellers() {
        const container = document.getElementById('dash-best-sellers');
        if (!container) return;

        const sales = Store.getFilteredSales() || [];
        const stats = {};
        sales.forEach(sale => {
            (sale.items || []).forEach(item => {
                const name = String(item.name || 'Unknown').replace(/^\[DELETED\]\s*/i, '');
                const key = item.id || name;
                if (!stats[key]) stats[key] = { name, qty: 0, revenue: 0 };
                stats[key].qty += Number(item.quantity || 0);
                stats[key].revenue += Number(item.price || 0) * Number(item.quantity || 0);
            });
        });

        const top = Object.values(stats).sort((a, b) => b.qty - a.qty || b.revenue - a.revenue).slice(0, 4);
        if (top.length === 0) {
            container.innerHTML = '<div class="empty-state">No sales recorded yet.</div>';
            return;
        }

        container.innerHTML = top.map((item, idx) => `
            <div class="analytics-list-item">
                <div class="analytics-rank">${idx + 1}</div>
                <div class="analytics-list-main">
                    <div class="analytics-list-title">${UI.escapeHtml(item.name)}</div>
                    <div class="analytics-list-meta">${item.qty} units sold</div>
                </div>
                <div class="analytics-list-value">
                    <strong>${UI.formatCurrency(item.revenue)}</strong>
                </div>
            </div>
        `).join('');
    },

    renderLowStockPreview() {
        const container = document.getElementById('dash-low-stock-preview');
        if (!container) return;

        const products = Store.getFilteredAllProducts();
        const low = products
            .filter(p => Number(p.quantity || 0) <= Number(p.lowStock || 5))
            .sort((a, b) => Number(a.quantity || 0) - Number(b.quantity || 0))
            .slice(0, 4);

        if (low.length === 0) {
            container.innerHTML = '<div class="empty-state">All stocked items are above alert thresholds.</div>';
            return;
        }

        container.innerHTML = low.map(p => `
            <div class="analytics-list-item">
                <div class="analytics-rank">${p.quantity}</div>
                <div class="analytics-list-main">
                    <div class="analytics-list-title">${UI.escapeHtml(p.name)}</div>
                    <div class="analytics-list-meta">${UI.escapeHtml(p.shop)} &middot; ${UI.escapeHtml(p.type)}</div>
                </div>
                <div class="analytics-list-value">
                    <span class="badge ${p.quantity <= 0 ? 'badge-solid' : 'badge-warning'}">${p.quantity <= 0 ? 'Out' : 'Low'}</span>
                </div>
            </div>
        `).join('');
    },

    setText(id, val) {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
    }
};

window.Dashboard = Dashboard;
