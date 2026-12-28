const Receipts = {
    activeSale: null,

    init() {
        this.setupListeners();
    },

    setupListeners() {
        window.addEventListener('pageShow', (e) => {
            if (e.detail.page === 'receipts') this.render();
        });

        window.addEventListener('inventoryUpdate', () => {
            this.render();
        });

        const searchInput = document.getElementById('receipts-search');
        if (searchInput) {
            const debounced = UI.debounce((val) => this.render(val), 200);
            searchInput.addEventListener('input', (e) => debounced(e.target.value));
        }

        const reprintBtn = document.getElementById('reprint-receipt-btn');
        if (reprintBtn) {
            reprintBtn.addEventListener('click', () => {
                if (this.activeSale) POS.generateReceipt(this.activeSale);
            });
        }
    },

    render(filter = null) {
        const searchEl = document.getElementById('receipts-search');
        const query = (filter !== null ? filter : (searchEl ? searchEl.value : '')).trim().toLowerCase();

        const sales = Store.getFilteredAllSales() || [];
        const container = document.getElementById('receipts-list');
        if (!container) return;

        let sortedSales = [...sales].sort((a, b) => {
            const timeA = a?.timestamp ? new Date(a.timestamp).getTime() : 0;
            const timeB = b?.timestamp ? new Date(b.timestamp).getTime() : 0;
            return (isNaN(timeB) ? 0 : timeB) - (isNaN(timeA) ? 0 : timeA);
        });

        if (query) {
            sortedSales = sortedSales.filter(sale => {
                if (!sale) return false;
                const saleId = String(sale.id || '').toLowerCase();
                const displayId = String(sale.displayId || '').toLowerCase();
                const customer = String(sale.customerName || '').toLowerCase();
                const saleDate = sale.timestamp ? new Date(sale.timestamp).toLocaleString().toLowerCase() : '';
                const itemMatch = (sale.items || []).some(i => String(i.name || '').toLowerCase().includes(query));
                return saleId.includes(query) || displayId.includes(query) || customer.includes(query) || saleDate.includes(query) || itemMatch;
            });
        }

        if (sortedSales.length === 0) {
            container.innerHTML = `<tr><td colspan="8" style="text-align: center; padding: 2.5rem; color: var(--text-muted);">No receipts found.</td></tr>`;
            return;
        }

        container.innerHTML = sortedSales.map(sale => {
            const itemsCount = (sale.items || []).reduce((sum, item) => sum + Number(item?.quantity || 0), 0);
            const statusLabel = String(sale.status || 'completed').replace(/_/g, ' ');
            const isVoided = sale.status === 'voided';

            return `
                <tr style="${isVoided ? 'opacity: 0.55;' : ''}">
                    <td><span class="font-mono" style="font-weight: 700;">#${UI.escapeHtml(sale.displayId || String(sale.id).substring(0, 8))}</span></td>
                    <td style="color: var(--text-muted); font-size: 0.8rem;">${sale.timestamp ? new Date(sale.timestamp).toLocaleString() : 'N/A'}</td>
                    <td>
                        <div style="font-weight: 600;">${UI.escapeHtml(sale.customerName || 'Walk-in')}</div>
                        <div style="font-size: 0.72rem; color: var(--text-muted);">${UI.escapeHtml(sale.shop || '')}</div>
                    </td>
                    <td>${itemsCount} ${itemsCount === 1 ? 'item' : 'items'}</td>
                    <td><span class="badge" style="text-transform: uppercase;">${UI.escapeHtml(sale.paymentMethod || 'cash')}</span></td>
                    <td><span class="badge ${isVoided ? 'badge-solid' : ''}" style="text-transform: capitalize;">${UI.escapeHtml(statusLabel)}</span></td>
                    <td style="text-align: right; font-weight: 700;" data-numeric="true">${UI.formatCurrency(sale.netTotal || sale.total || 0)}</td>
                    <td style="text-align: right; white-space: nowrap;">
                        <button type="button" class="btn-icon" onclick="window.viewReceipt('${sale.id}')" title="View Receipt">
                            <i class="fas fa-eye"></i>
                        </button>
                        ${!isVoided ? `
                        <button type="button" class="btn-icon" onclick="window.deleteReceipt('${sale.id}')" title="Void Receipt & Restore Stock">
                            <i class="fas fa-ban"></i>
                        </button>` : ''}
                    </td>
                </tr>
            `;
        }).join('');
    },

    viewReceipt(saleId) {
        const sales = Store.getAllSalesIncludingVoided() || [];
        const sale = sales.find(s => s && s.id === saleId);
        if (!sale) return;

        this.activeSale = sale;
        const modalBody = document.getElementById('receipt-modal-body');
        if (!modalBody) return;

        const itemsHtml = (sale.items || []).map(item => {
            const displayName = String(item.name || 'Item').replace(/^\[DELETED\]\s*/i, '');
            const price = Number(item.price || 0);
            const qty = Number(item.quantity || 0);
            return `
                <div style="display: flex; justify-content: space-between; font-size: 0.82rem; padding: 0.35rem 0; border-bottom: 1px dashed var(--border-strong); gap: 0.5rem;">
                    <div>
                        <div style="font-weight: 600;">${UI.escapeHtml(displayName)} &times; ${qty}</div>
                        ${item.barcode ? `<div class="font-mono" style="font-size: 0.7rem; color: var(--text-muted);">IMEI/SKU: ${UI.escapeHtml(item.barcode)}</div>` : ''}
                    </div>
                    <strong style="white-space: nowrap;">${UI.formatCurrency(price * qty)}</strong>
                </div>
            `;
        }).join('');

        modalBody.innerHTML = `
            <div style="text-align: center; margin-bottom: 1rem;">
                <img src="assets/ihm_logo.jpg" alt="IHM Shop" style="max-height: 48px; margin-bottom: 6px; border-radius: 6px; filter: grayscale(100%);"><br>
                <div style="font-size: 1.2rem; font-weight: 800; letter-spacing: 0.08em;">IHM SHOP</div>
                <div style="font-size: 0.72rem; color: var(--text-muted);">${UI.escapeHtml(sale.shop || 'Wholesale Shop')} &middot; Mobile Retail &amp; Accessories</div>
            </div>
            <div style="font-size: 0.75rem; border-top: 1px solid var(--border-strong); border-bottom: 1px solid var(--border-strong); padding: 0.45rem 0; margin-bottom: 0.85rem; display: flex; justify-content: space-between; color: var(--text-muted);">
                <span class="font-mono">INVOICE: #${UI.escapeHtml(sale.displayId || String(sale.id).substring(0, 8))}</span>
                <span>${sale.timestamp ? new Date(sale.timestamp).toLocaleString() : ''}</span>
            </div>
            <div style="font-size: 0.78rem; margin-bottom: 0.75rem; display: flex; justify-content: space-between;">
                <span style="color: var(--text-muted);">Customer:</span>
                <strong>${UI.escapeHtml(sale.customerName || 'Walk-in')}</strong>
            </div>
            <div style="margin-bottom: 0.85rem;">${itemsHtml}</div>
            <div style="font-size: 0.85rem; border-top: 1px solid var(--border-strong); padding-top: 0.5rem;">
                <div style="display: flex; justify-content: space-between; margin-bottom: 0.25rem;">
                    <span style="color: var(--text-muted);">Subtotal</span>
                    <span>${UI.formatCurrency(sale.subtotal || sale.total)}</span>
                </div>
                ${sale.discount > 0 ? `
                <div style="display: flex; justify-content: space-between; margin-bottom: 0.25rem;">
                    <span style="color: var(--text-muted);">Discount</span>
                    <strong>-${UI.formatCurrency(sale.discount)}</strong>
                </div>` : ''}
                <div style="display: flex; justify-content: space-between; font-weight: 800; font-size: 1rem; border-top: 1.5px dashed var(--border-strong); padding-top: 0.45rem; margin-top: 0.4rem;">
                    <span>TOTAL</span>
                    <span>${UI.formatCurrency(sale.netTotal || sale.total)}</span>
                </div>
                <div style="display: flex; justify-content: space-between; font-size: 0.75rem; color: var(--text-muted); margin-top: 0.4rem;">
                    <span>PAYMENT MODE</span>
                    <strong style="text-transform: uppercase; color: var(--text-main);">${UI.escapeHtml(sale.paymentMethod || 'cash')}</strong>
                </div>
            </div>
        `;
        UI.showModal('view-receipt-modal');
    },

    async deleteReceipt(saleId) {
        const sale = Store.getAllSalesIncludingVoided().find(s => s.id === saleId);
        const label = sale ? `#${sale.displayId}` : saleId;
        if (!confirm(`Void receipt ${label}? This will mark the invoice as voided in Supabase and restore product stock.`)) {
            return;
        }

        try {
            const success = await Store.deleteSale(saleId);
            if (!success) {
                UI.showToast('Receipt not found.', 'error');
                return;
            }
            UI.showToast(`Receipt ${label} voided and stock restored.`, 'success');
        } catch (error) {
            UI.showToast(error.message || 'Failed to void receipt.', 'error');
        }
    }
};

window.Receipts = Receipts;
window.viewReceipt = (saleId) => Receipts.viewReceipt(saleId);
window.deleteReceipt = (saleId) => Receipts.deleteReceipt(saleId);
