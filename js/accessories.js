const Accessories = {
    init() {
        this.setupListeners();
        this.render();
    },

    render(filter = '') {
        const accessories = Store.getFilteredAccessories();
        let filtered = accessories;

        if (filter) {
            const q = filter.trim().toLowerCase();
            filtered = filtered.filter(a =>
                String(a.name || '').toLowerCase().includes(q) ||
                String(a.type || '').toLowerCase().includes(q) ||
                String(a.barcode || '').toLowerCase().includes(q)
            );
        }

        const tbody = document.querySelector('#accessories-table tbody');
        if (!tbody) return;

        if (filtered.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--text-muted); padding: 2.5rem;">No accessories found.</td></tr>`;
            return;
        }

        tbody.innerHTML = filtered.map(a => {
            const qty = Number(a.quantity || 0);
            const badgeClass = qty <= 0 ? 'badge-solid' : (qty <= (a.lowStock || 5) ? 'badge-warning' : 'badge-success');
            return `
                <tr>
                    <td style="font-weight: 700;">${UI.escapeHtml(a.name)}</td>
                    <td><span class="badge">${UI.escapeHtml(a.type || 'Accessory')}</span></td>
                    <td><span class="font-mono" style="font-size: 0.78rem;">${UI.escapeHtml(a.barcode || a.id.substring(0, 8))}</span></td>
                    <td style="color: var(--text-muted);">${UI.escapeHtml(a.shop || 'Wholesale Shop')}</td>
                    <td><span class="badge ${badgeClass}">${qty} units</span></td>
                    <td style="text-align: right; font-weight: 700;">${UI.formatCurrency(a.price)}</td>
                </tr>
            `;
        }).join('');
    },

    setupListeners() {
        const searchInput = document.getElementById('accessories-search');
        if (searchInput) {
            const debouncedSearch = UI.debounce((val) => this.render(val), 200);
            searchInput.addEventListener('input', (e) => debouncedSearch(e.target.value));
        }

        window.addEventListener('pageShow', (e) => {
            if (e.detail.page === 'accessories') this.render();
        });

        window.addEventListener('inventoryUpdate', () => {
            this.render();
        });
    }
};

window.Accessories = Accessories;
