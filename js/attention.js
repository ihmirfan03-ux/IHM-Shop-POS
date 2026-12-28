const Attention = {
    init() {
        this.render();
        window.addEventListener('pageShow', (e) => {
            if (e.detail.page === 'attention') this.render();
        });
        window.addEventListener('inventoryUpdate', () => this.render());
    },

    render() {
        this.renderLowStock();
        this.renderTopSelling();
    },

    renderLowStock() {
        const tbody = document.getElementById('attention-low-stock-list');
        if (!tbody) return;

        const allProducts = Store.getFilteredAllProducts();
        const lowStockItems = allProducts
            .filter(p => Number(p.quantity || 0) <= Number(p.lowStock || 5))
            .sort((a, b) => Number(a.quantity || 0) - Number(b.quantity || 0));

        if (lowStockItems.length === 0) {
            tbody.innerHTML = `<tr><td colspan="4" style="text-align: center; color: var(--text-muted); padding: 2rem;">No low-stock alerts right now.</td></tr>`;
            return;
        }

        tbody.innerHTML = lowStockItems.map(item => {
            const qty = Number(item.quantity || 0);
            const threshold = Number(item.lowStock || 5);
            return `
                <tr>
                    <td>
                        <div style="font-weight: 700;">${UI.escapeHtml(item.name)}</div>
                        <div style="font-size: 0.72rem; color: var(--text-muted);">${UI.escapeHtml(item.type)}${item.barcode ? ` &middot; <span class="font-mono">${UI.escapeHtml(item.barcode)}</span>` : ''}</div>
                    </td>
                    <td style="color: var(--text-muted); font-size: 0.82rem;">${UI.escapeHtml(item.shop || 'Wholesale Shop')}</td>
                    <td style="text-align: center;">
                        <span class="badge ${qty <= 0 ? 'badge-solid' : 'badge-warning'}">${qty} / ${threshold}</span>
                    </td>
                    <td style="text-align: right;">
                        <button type="button" class="btn btn-sm btn-secondary" onclick="window.quickAddStockById('${item.id}')">
                            <i class="fas fa-plus"></i> Restock
                        </button>
                    </td>
                </tr>
            `;
        }).join('');
    },

    renderTopSelling() {
        const tbody = document.getElementById('attention-top-selling-list');
        if (!tbody) return;

        const sales = Store.getFilteredSales() || [];
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        const recentSales = sales.filter(s => s.timestamp && new Date(s.timestamp) >= thirtyDaysAgo);
        const productStats = {};

        recentSales.forEach(sale => {
            const shopName = sale.shop || 'Wholesale Shop';
            (sale.items || []).forEach(item => {
                const cleanName = String(item.name || 'Item').replace(/^\[DELETED\]\s*/i, '');
                const key = `${item.id}_${shopName}`;
                if (!productStats[key]) {
                    productStats[key] = { name: cleanName, shop: shopName, sold: 0 };
                }
                productStats[key].sold += Number(item.quantity || 0);
            });
        });

        const topProducts = Object.values(productStats)
            .sort((a, b) => b.sold - a.sold)
            .slice(0, 10);

        if (topProducts.length === 0) {
            tbody.innerHTML = `<tr><td colspan="3" style="text-align: center; color: var(--text-muted); padding: 2rem;">No sales in the last 30 days.</td></tr>`;
            return;
        }

        tbody.innerHTML = topProducts.map(item => `
            <tr>
                <td style="font-weight: 700;">${UI.escapeHtml(item.name)}</td>
                <td style="color: var(--text-muted); font-size: 0.82rem;">${UI.escapeHtml(item.shop)}</td>
                <td style="text-align: right; font-weight: 800;" data-numeric="true">${item.sold}</td>
            </tr>
        `).join('');
    }
};

window.Attention = Attention;
