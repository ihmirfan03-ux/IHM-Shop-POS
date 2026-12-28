const Backup = {
    _csvCell(value) {
        const str = String(value ?? '');
        if (/[",\n]/.test(str)) {
            return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
    },

    _downloadCSV(filename, headers, rows) {
        const csvContent = [
            headers.map(h => this._csvCell(h)).join(','),
            ...rows.map(r => r.map(c => this._csvCell(c)).join(','))
        ].join('\n');

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', filename);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    },

    exportToCSV() {
        const inventory = Store.getFilteredAllProducts();
        if (inventory.length === 0) {
            UI.showToast('No inventory data available to export.', 'error');
            return;
        }

        const allowedCost = window.isCostPriceAllowed && window.isCostPriceAllowed();
        const headers = allowedCost
            ? ['ID', 'Name', 'Category', 'IMEI/SKU', 'Branch', 'Quantity', 'Low Stock Threshold', 'Cost Price', 'Min Floor Price', 'Sale Price']
            : ['ID', 'Name', 'Category', 'IMEI/SKU', 'Branch', 'Quantity', 'Low Stock Threshold', 'Min Floor Price', 'Sale Price'];

        const rows = inventory.map(p => allowedCost
            ? [p.id, p.name, p.type, p.barcode || '', p.shop, p.quantity, p.lowStock, p.costPrice, p.minSellingPrice, p.price]
            : [p.id, p.name, p.type, p.barcode || '', p.shop, p.quantity, p.lowStock, p.minSellingPrice, p.price]
        );

        const timestamp = new Date().toISOString().split('T')[0];
        this._downloadCSV(`IHMShop_Inventory_${timestamp}.csv`, headers, rows);
        UI.showToast('Inventory CSV downloaded.', 'success');
    },

    exportSalesToCSV() {
        const sales = Store.getFilteredSales();
        if (sales.length === 0) {
            UI.showToast('No sales data available to export.', 'error');
            return;
        }

        const headers = ['Invoice ID', 'Date', 'Branch', 'Customer', 'Items Count', 'Payment Method', 'Subtotal', 'Discount', 'Final Total', 'Status'];
        const rows = sales.map(s => [
            s.displayId || s.id,
            s.timestamp ? new Date(s.timestamp).toLocaleString() : '',
            s.shop || '',
            s.customerName || 'Walk-in',
            (s.items || []).reduce((sum, i) => sum + Number(i.quantity || 0), 0),
            s.paymentMethod || 'cash',
            s.subtotal || s.total || 0,
            s.discount || 0,
            s.netTotal || s.total || 0,
            s.status || 'completed'
        ]);

        const timestamp = new Date().toISOString().split('T')[0];
        this._downloadCSV(`IHMShop_Sales_${timestamp}.csv`, headers, rows);
        UI.showToast('Sales report CSV downloaded.', 'success');
    }
};

window.Backup = Backup;
