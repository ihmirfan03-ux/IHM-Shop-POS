const POS = {
    cart: [],
    discount: 0,
    customSellingPrice: 0,
    paymentMethod: 'cash',
    isProcessingSale: false,
    activeCategoryId: null,
    activeColorFilter: 'All',
    activeGradeFilter: 'All',

    init() {
        try {
            this.setupListeners();
            this.populateCategoryFilter();
            this.populateCustomerDropdown();
            this.renderProducts();
            this.updateSalesSummary();
            this.updateCartUI();
            this.initReturn();
        } catch (e) {
            console.error('POS Init Error:', e);
        }
    },

    populateCategoryFilter() {
        const select = document.getElementById('pos-category-filter');
        if (!select) return;
        const current = this.activeCategoryId || 'All';
        const nodes = Store.getAllCategoryNodes();
        select.innerHTML = `<option value="All">All Categories</option>` +
            nodes.map(n => `<option value="${n.id}">${UI.escapeHtml(n.path)} (${n.totalProductCount})</option>`).join('');
        if ([...select.options].some(o => o.value === current)) {
            select.value = current;
        }
    },

    navigateCategory(categoryId = null) {
        this.activeCategoryId = (categoryId && categoryId !== 'All') ? categoryId : null;
        this.activeColorFilter = 'All';
        this.activeGradeFilter = 'All';
        const sel = document.getElementById('pos-category-filter');
        if (sel) sel.value = this.activeCategoryId || 'All';
        const colorSel = document.getElementById('pos-color-filter');
        if (colorSel) colorSel.value = 'All';
        const gradeSel = document.getElementById('pos-grade-filter');
        if (gradeSel) gradeSel.value = 'All';
        this.renderProducts(document.getElementById('pos-search')?.value || '');
    },

    renderCategoryNav() {
        const bc = document.getElementById('pos-category-breadcrumb');
        const subBar = document.getElementById('pos-subcategory-bar');

        if (bc) {
            const trail = this.activeCategoryId ? Store.getCategoryBreadcrumb(this.activeCategoryId) : [];
            const parts = [
                `<button type="button" class="breadcrumb-btn ${!this.activeCategoryId ? 'active' : ''}" onclick="POS.navigateCategory(null)"><i class="fas fa-th-large"></i> All</button>`
            ];
            trail.forEach((node, idx) => {
                const isLast = idx === trail.length - 1;
                parts.push(`<span class="breadcrumb-sep"><i class="fas fa-chevron-right"></i></span>`);
                parts.push(`<button type="button" class="breadcrumb-btn ${isLast ? 'active' : ''}" onclick="POS.navigateCategory('${node.id}')">${UI.escapeHtml(node.name)}</button>`);
            });
            bc.innerHTML = parts.join('');
        }

        if (subBar) {
            const children = Store.getChildCategories(this.activeCategoryId);
            if (children.length === 0) {
                subBar.style.display = 'none';
                subBar.innerHTML = '';
            } else {
                subBar.style.display = 'flex';
                subBar.innerHTML = children.map(c => {
                    const thumb = c.image_url
                        ? `<img src="${UI.escapeHtml(c.image_url)}" alt="" style="width: 22px; height: 22px; border-radius: 4px; object-fit: cover;" onerror="this.style.display='none';">`
                        : `<i class="fas fa-folder" style="font-size: 0.78rem; opacity: 0.7;"></i>`;
                    return `
                        <button type="button" class="pos-subcat-chip" onclick="POS.navigateCategory('${c.id}')">
                            ${thumb}
                            <span>${UI.escapeHtml(c.name)}</span>
                            <span class="cat-pill-count">${c.totalProductCount}</span>
                        </button>
                    `;
                }).join('');
            }
        }
    },

    populateVariantFilters(categoryProducts) {
        const colorSel = document.getElementById('pos-color-filter');
        const gradeSel = document.getElementById('pos-grade-filter');

        if (colorSel) {
            const colors = [...new Set(categoryProducts.map(p => p.color).filter(Boolean))].sort();
            colorSel.style.display = colors.length > 0 ? 'inline-block' : 'none';
            colorSel.innerHTML = `<option value="All">All Colors</option>` +
                colors.map(c => `<option value="${UI.escapeHtml(c)}">${UI.escapeHtml(c)}</option>`).join('');
            if ([...colorSel.options].some(o => o.value === this.activeColorFilter)) {
                colorSel.value = this.activeColorFilter;
            }
        }

        if (gradeSel) {
            const grades = [...new Set(categoryProducts.map(p => p.grade).filter(Boolean))].sort();
            gradeSel.style.display = grades.length > 0 ? 'inline-block' : 'none';
            gradeSel.innerHTML = `<option value="All">All Quality / Class</option>` +
                grades.map(g => `<option value="${UI.escapeHtml(g)}">${UI.escapeHtml(g)}</option>`).join('');
            if ([...gradeSel.options].some(o => o.value === this.activeGradeFilter)) {
                gradeSel.value = this.activeGradeFilter;
            }
        }
    },

    addToCartWithQty(productId) {
        const qtyInput = document.getElementById(`pos-qty-${productId}`);
        const qtyToAdd = Math.max(1, parseInt(qtyInput?.value, 10) || 1);
        for (let i = 0; i < qtyToAdd; i++) {
            this.addToCart(productId);
        }
        if (qtyInput) qtyInput.value = 1;
    },

    populateCustomerDropdown() {
        const select = document.getElementById('pos-customer-select');
        if (!select || !window.Udhaar) return;
        const current = select.value;
        const customers = window.Udhaar.cache?.customers || [];
        select.innerHTML = `<option value="">Select customer...</option>` +
            customers.map(c => `<option value="${UI.escapeHtml(c.id)}">${UI.escapeHtml(c.name)}${c.phone ? ' (' + UI.escapeHtml(c.phone) + ')' : ''}</option>`).join('');
        if (current && [...select.options].some(o => o.value === current)) {
            select.value = current;
        }
    },

    setupListeners() {
        const searchInput = document.getElementById('pos-search');
        if (searchInput) {
            const debouncedSearch = UI.debounce((val) => this.renderProducts(val), 180);
            searchInput.addEventListener('input', (e) => debouncedSearch(e.target.value));
            searchInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    const val = searchInput.value.trim();
                    if (val.length > 1) {
                        const matched = this.processScannedBarcode(val);
                        if (matched) {
                            searchInput.value = '';
                            this.renderProducts('');
                        }
                    }
                }
            });
        }

        const categoryFilter = document.getElementById('pos-category-filter');
        if (categoryFilter) {
            categoryFilter.addEventListener('change', (e) => {
                this.navigateCategory(e.target.value);
            });
        }

        const colorFilter = document.getElementById('pos-color-filter');
        if (colorFilter) {
            colorFilter.addEventListener('change', (e) => {
                this.activeColorFilter = e.target.value || 'All';
                this.renderProducts(document.getElementById('pos-search')?.value || '');
            });
        }

        const gradeFilter = document.getElementById('pos-grade-filter');
        if (gradeFilter) {
            gradeFilter.addEventListener('change', (e) => {
                this.activeGradeFilter = e.target.value || 'All';
                this.renderProducts(document.getElementById('pos-search')?.value || '');
            });
        }

        const checkoutBtn = document.getElementById('checkout-btn');
        if (checkoutBtn) checkoutBtn.addEventListener('click', () => this.handleCheckout());

        const confirmPrintBtn = document.getElementById('confirm-print-btn');
        if (confirmPrintBtn) confirmPrintBtn.addEventListener('click', () => this.processSale(true));

        const confirmNoPrintBtn = document.getElementById('confirm-no-print-btn');
        if (confirmNoPrintBtn) confirmNoPrintBtn.addEventListener('click', () => this.processSale(false));

        const discountBtn = document.getElementById('add-discount-btn');
        if (discountBtn) discountBtn.addEventListener('click', () => this.handleDiscount());

        const customPriceBtn = document.getElementById('custom-price-btn');
        if (customPriceBtn) customPriceBtn.addEventListener('click', () => this.handleCustomPrice());

        const customPriceInput = document.getElementById('custom-price-input');
        if (customPriceInput) customPriceInput.addEventListener('input', () => this.previewCustomPrice());

        document.querySelectorAll('.payment-method').forEach(method => {
            method.addEventListener('click', () => {
                document.querySelectorAll('.payment-method').forEach(m => m.classList.remove('selected', 'active'));
                method.classList.add('selected');
                this.paymentMethod = method.dataset.method || 'cash';
                this.syncPaymentUI();
            });
        });

        const cashInput = document.getElementById('cash-received');
        if (cashInput) cashInput.addEventListener('input', () => this.updateBalance());

        // Global Hardware Barcode / IMEI Scanner Listener
        let barcodeBuffer = '';
        let barcodeTimer = null;

        window.addEventListener('keydown', (e) => {
            if (
                e.target.tagName === 'INPUT' ||
                e.target.tagName === 'TEXTAREA' ||
                e.target.tagName === 'SELECT' ||
                document.querySelector('.modal-overlay.active') ||
                document.getElementById('login-overlay')?.style.display !== 'none'
            ) {
                return;
            }

            if (barcodeTimer) clearTimeout(barcodeTimer);

            if (e.key === 'Enter') {
                if (barcodeBuffer.length > 2) {
                    e.preventDefault();
                    this.processScannedBarcode(barcodeBuffer);
                }
                barcodeBuffer = '';
            } else if (e.key.length === 1) {
                barcodeBuffer += e.key;
            }

            barcodeTimer = setTimeout(() => {
                barcodeBuffer = '';
            }, 120);
        });

        window.addEventListener('pageShow', (e) => {
            if (e.detail.page === 'pos') {
                this.populateCategoryFilter();
                this.populateCustomerDropdown();
                this.renderProducts(document.getElementById('pos-search')?.value || '');
                this.updateSalesSummary();
                this.updateCartUI();
            }
        });

        window.addEventListener('inventoryUpdate', () => {
            this.populateCategoryFilter();
            this.populateCustomerDropdown();
            this.renderProducts(document.getElementById('pos-search')?.value || '');
            this.updateSalesSummary();
        });
    },

    syncPaymentUI() {
        const customerGroup = document.getElementById('pos-customer-group');
        const cashCalc = document.getElementById('cash-calculator');
        if (customerGroup) {
            customerGroup.style.display = this.paymentMethod === 'udhaar' ? 'block' : 'none';
            if (this.paymentMethod === 'udhaar') this.populateCustomerDropdown();
        }
        if (cashCalc) {
            cashCalc.style.display = this.paymentMethod === 'cash' ? 'block' : 'none';
        }
    },

    updateSalesSummary() {
        const todaySalesEl = document.getElementById('pos-today-sales');
        const allSales = Store.getFilteredSales() || [];

        if (todaySalesEl) {
            const today = new Date().toDateString();
            const totalTodaySales = allSales
                .filter(sale => sale.timestamp && new Date(sale.timestamp).toDateString() === today)
                .reduce((sum, sale) => sum + Number(sale.netTotal || sale.total || 0), 0);
            todaySalesEl.textContent = UI.formatCurrency(totalTodaySales);
        }
    },

    processScannedBarcode(barcode) {
        const code = String(barcode || '').trim().toLowerCase();
        const products = Store.getFilteredAllProducts();
        const product = products.find(p =>
            String(p.barcode || '').toLowerCase() === code ||
            String(p.model_code || '').toLowerCase() === code ||
            String(p.id).toLowerCase() === code ||
            String(p.id).split('-')[0].toLowerCase() === code
        );

        if (product) {
            const posPage = document.getElementById('pos-page');
            if (posPage && posPage.style.display === 'none') {
                UI.showPage('pos');
            }
            this.addToCart(product.id);
            UI.showToast(`Added "${product.name}" to cart.`, 'success');
            return true;
        }

        UI.showToast(`No product found for barcode / IMEI "${barcode}".`, 'error');
        return false;
    },

    renderProducts(filter = '') {
        const grid = document.getElementById('pos-product-grid');
        if (!grid) return;

        try {
            this.renderCategoryNav();

            const categoryProducts = this.activeCategoryId
                ? Store.getProductsInCategory(this.activeCategoryId, true)
                : Store.getFilteredAllProducts();

            this.populateVariantFilters(categoryProducts);

            let filtered = categoryProducts;

            if (this.activeColorFilter && this.activeColorFilter !== 'All') {
                filtered = filtered.filter(p => String(p.color || '').toLowerCase() === this.activeColorFilter.toLowerCase());
            }

            if (this.activeGradeFilter && this.activeGradeFilter !== 'All') {
                filtered = filtered.filter(p => String(p.grade || '').toLowerCase() === this.activeGradeFilter.toLowerCase());
            }

            if (filter && filter.trim()) {
                const searchStr = filter.trim().toLowerCase();
                filtered = filtered.filter(p => {
                    const name = String(p.name || '').toLowerCase();
                    const base = String(p.baseName || '').toLowerCase();
                    const type = String(p.type || '').toLowerCase();
                    const grade = String(p.grade || '').toLowerCase();
                    const color = String(p.color || '').toLowerCase();
                    const design = String(p.design || '').toLowerCase();
                    const model = String(p.model || '').toLowerCase();
                    const code = String(p.barcode || p.model_code || '').toLowerCase();
                    return name.includes(searchStr) || base.includes(searchStr) || type.includes(searchStr) ||
                        grade.includes(searchStr) || color.includes(searchStr) || design.includes(searchStr) ||
                        model.includes(searchStr) || code.includes(searchStr);
                });
            }

            if (filtered.length === 0) {
                grid.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;">No products found in this category or filter.</div>`;
                return;
            }

            grid.innerHTML = filtered.map(product => {
                const cartQty = this.getCartQty(product.id);
                const stock = Number(product.quantity) || 0;
                const isOut = stock <= 0;
                const safeCode = UI.escapeHtml(product.barcode || product.model_code || product.id.substring(0, 8));
                const titleText = product.baseName || product.name;
                const variantTags = [
                    product.grade ? `<span class="badge badge-solid" style="font-size: 0.62rem; padding: 0.08rem 0.35rem;">${UI.escapeHtml(product.grade)}</span>` : '',
                    product.color ? `<span class="badge" style="font-size: 0.62rem; padding: 0.08rem 0.35rem;">${UI.escapeHtml(product.color)}</span>` : '',
                    product.design ? `<span class="badge" style="font-size: 0.62rem; padding: 0.08rem 0.35rem;">${UI.escapeHtml(product.design)}</span>` : '',
                    product.model ? `<span class="badge" style="font-size: 0.62rem; padding: 0.08rem 0.35rem;">${UI.escapeHtml(product.model)}</span>` : ''
                ].filter(Boolean).join(' ');

                return `
                    <div class="product-card ${isOut ? 'out-of-stock' : ''}" data-product-id="${product.id}">
                        <div class="product-card-img">
                            ${product.image
                        ? `<img src="${UI.escapeHtml(product.image)}" alt="${UI.escapeHtml(titleText)}" onerror="this.style.display='none';">`
                        : `<i class="fas fa-mobile-screen-button" style="font-size: 2rem; color: var(--text-muted); opacity: 0.4;"></i>`
                    }
                            ${cartQty > 0 ? `<div class="cart-qty-pill">${cartQty}</div>` : ''}
                        </div>
                        <div class="product-card-body">
                            <div class="product-card-name">${UI.escapeHtml(titleText)}</div>
                            ${variantTags ? `<div style="display: flex; gap: 0.25rem; flex-wrap: wrap; margin: 0.2rem 0;">${variantTags}</div>` : ''}
                            <div class="product-card-meta">
                                <span>${UI.escapeHtml(product.type || 'Item')}</span>
                                <span>${isOut ? 'Out' : `${stock} left`}</span>
                            </div>
                            <span class="product-card-sku">${safeCode}</span>
                        </div>
                        <div class="product-card-footer">
                            <div class="product-card-price-row">
                                <span class="product-card-price">${UI.formatCurrency(product.price)}</span>
                            </div>
                            <div style="display: flex; gap: 0.35rem; align-items: center;">
                                <input type="number" id="pos-qty-${product.id}" value="1" min="1" max="${Math.max(1, stock)}" ${isOut ? 'disabled' : ''} style="width: 48px; padding: 0.28rem 0.35rem; text-align: center; font-size: 0.78rem;" aria-label="Quantity">
                                <button type="button" class="btn btn-primary btn-sm" style="flex: 1;" ${isOut ? 'disabled' : ''} onclick="POS.addToCartWithQty('${product.id}')">
                                    <i class="fas fa-plus"></i> ${isOut ? 'Out' : 'Add'}
                                </button>
                            </div>
                        </div>
                    </div>
                `;
            }).join('');
        } catch (e) {
            console.error('Render Products Error:', e);
            grid.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;">Error loading products: ${UI.escapeHtml(e.message)}</div>`;
        }
    },

    getCartQty(id) {
        const item = this.cart.find(i => i.id === id);
        return item ? item.quantity : 0;
    },

    addToCart(productId) {
        const product = Store.getFilteredAllProducts().find(p => p.id === productId);
        if (!product || Number(product.quantity) <= 0) {
            UI.showToast('Product is out of stock.', 'error');
            return;
        }

        const cartItem = this.cart.find(item => item.id === productId);
        if (cartItem) {
            if (cartItem.quantity < Number(product.quantity)) {
                cartItem.quantity++;
            } else {
                UI.showToast(`Only ${product.quantity} unit(s) available in stock.`, 'error');
                return;
            }
        } else {
            this.cart.push({ ...product, quantity: 1 });
        }

        this.customSellingPrice = 0;
        this.updateCartUI();
        this.renderProducts(document.getElementById('pos-search')?.value || '');
    },

    updateCartQty(id, delta) {
        const item = this.cart.find(i => i.id === id);
        const product = Store.getFilteredAllProducts().find(p => p.id === id);
        if (!item) return;

        if (delta > 0) {
            const maxStock = product ? Number(product.quantity) : item.quantity;
            if (item.quantity < maxStock) {
                item.quantity++;
            } else {
                UI.showToast('Maximum available stock reached.', 'error');
                return;
            }
        } else {
            item.quantity--;
            if (item.quantity <= 0) {
                this.cart = this.cart.filter(i => i.id !== id);
            }
        }

        this.customSellingPrice = 0;
        this.updateCartUI();
        this.renderProducts(document.getElementById('pos-search')?.value || '');
    },

    clearCart() {
        if (this.cart.length === 0) return;
        if (!confirm('Clear all items from the current order?')) return;

        this.cart = [];
        this.discount = 0;
        this.customSellingPrice = 0;
        const cashInput = document.getElementById('cash-received');
        if (cashInput) cashInput.value = '';
        this.updateCartUI();
        this.renderProducts(document.getElementById('pos-search')?.value || '');
    },

    getCalculatedTotals() {
        const subtotal = this.cart.reduce((sum, item) => sum + (Number(item.price) * Number(item.quantity)), 0);
        let total = subtotal;
        let discountAmount = 0;
        let effectiveDiscountPercent = this.discount;

        if (this.customSellingPrice > 0 && subtotal > 0) {
            total = this.customSellingPrice;
            discountAmount = Math.max(0, subtotal - total);
            effectiveDiscountPercent = ((subtotal - total) / subtotal) * 100;
        } else {
            discountAmount = subtotal * (this.discount / 100);
            total = Math.max(0, subtotal - discountAmount);
        }

        return { subtotal, discountAmount, total, effectiveDiscountPercent };
    },

    updateCartUI() {
        const cartList = document.getElementById('cart-items');
        const countLabel = document.getElementById('cart-item-count-label');
        const mobileCount = document.getElementById('mobile-cart-count');
        const totalUnits = this.cart.reduce((s, i) => s + i.quantity, 0);

        if (countLabel) countLabel.textContent = `${totalUnits} ${totalUnits === 1 ? 'item' : 'items'} in cart`;
        if (mobileCount) mobileCount.textContent = totalUnits;

        if (!cartList) return;

        if (this.cart.length === 0) {
            cartList.innerHTML = `
                <div class="empty-state" style="margin-top: 1.5rem;">
                    <i class="fas fa-shopping-bag" style="font-size: 1.75rem; opacity: 0.35; display: block; margin-bottom: 0.5rem;"></i>
                    Select products or scan an IMEI / barcode to start.
                </div>`;
            this.updateTotals();
            return;
        }

        const { effectiveDiscountPercent } = this.getCalculatedTotals();

        cartList.innerHTML = this.cart.map(item => {
            const unitFinal = Number(item.price) * (1 - (effectiveDiscountPercent / 100));
            const code = item.barcode || item.model_code || '';
            return `
                <div class="cart-item">
                    <div style="flex: 1; min-width: 0;">
                        <div style="font-weight: 700; font-size: 0.86rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${UI.escapeHtml(item.name)}">${UI.escapeHtml(item.name)}</div>
                        <div style="font-size: 0.72rem; color: var(--text-muted);">
                            ${UI.escapeHtml(item.type || 'Item')}${code ? ` &middot; <span class="font-mono">${UI.escapeHtml(code)}</span>` : ''}
                        </div>
                        ${effectiveDiscountPercent > 0 ? `<div style="font-size: 0.7rem; color: var(--text-secondary); margin-top: 2px;">${effectiveDiscountPercent.toFixed(1)}% off (Orig: ${UI.formatCurrency(item.price)})</div>` : ''}
                    </div>
                    <div style="display: flex; align-items: center; gap: 0.65rem; flex-shrink: 0;">
                        <div class="cart-qty-control">
                            <button type="button" class="cart-item-qty-btn" onclick="window.updateCartQty('${item.id}', -1)">&minus;</button>
                            <span style="font-weight: 700; min-width: 20px; text-align: center; font-size: 0.82rem;">${item.quantity}</span>
                            <button type="button" class="cart-item-qty-btn" onclick="window.updateCartQty('${item.id}', 1)">+</button>
                        </div>
                        <span style="font-weight: 700; min-width: 72px; text-align: right; font-size: 0.86rem;">${UI.formatCurrency(unitFinal * item.quantity)}</span>
                    </div>
                </div>
            `;
        }).join('');

        this.updateTotals();
    },

    handleDiscount() {
        if (this.cart.length === 0) {
            UI.showToast('Add products to the cart first.', 'error');
            return;
        }
        const discountInput = document.getElementById('discount-input');
        if (discountInput) discountInput.value = this.discount || '';
        UI.showModal('discount-modal');
        setTimeout(() => discountInput && discountInput.focus(), 80);
    },

    applyDiscountFromModal() {
        const discountInput = document.getElementById('discount-input');
        if (!discountInput) return;

        let pct = parseFloat(discountInput.value) || 0;
        if (pct < 0) pct = 0;
        if (pct > 100) pct = 100;

        const violatingItem = this.cart.find(item => {
            const discountedPrice = Number(item.price) * (1 - (pct / 100));
            return discountedPrice < (Number(item.minSellingPrice) || 0);
        });

        if (violatingItem) {
            UI.showToast(`Cannot sell "${violatingItem.name}" below floor price ${UI.formatCurrency(violatingItem.minSellingPrice)}.`, 'error');
            return;
        }

        this.discount = pct;
        this.customSellingPrice = 0;
        this.updateCartUI();
        UI.hideModal('discount-modal');
    },

    handleCustomPrice() {
        if (this.cart.length === 0) {
            UI.showToast('Add products to the cart first.', 'error');
            return;
        }
        const subtotal = this.cart.reduce((sum, item) => sum + (Number(item.price) * Number(item.quantity)), 0);
        const origEl = document.getElementById('custom-price-original');
        if (origEl) origEl.textContent = UI.formatCurrency(subtotal);

        const totalMinPrice = this.cart.reduce((sum, item) => sum + ((Number(item.minSellingPrice) || 0) * Number(item.quantity)), 0);
        const minRow = document.getElementById('custom-price-min-row');
        const floorEl = document.getElementById('custom-price-floor');
        if (minRow && floorEl) {
            minRow.style.display = totalMinPrice > 0 ? 'flex' : 'none';
            floorEl.textContent = UI.formatCurrency(totalMinPrice);
        }

        const input = document.getElementById('custom-price-input');
        if (input) {
            input.value = this.customSellingPrice > 0 ? this.customSellingPrice : '';
            input.placeholder = `e.g. ${Math.round(subtotal * 0.9)}`;
        }

        const savingsEl = document.getElementById('custom-price-savings');
        const errorEl = document.getElementById('custom-price-error');
        if (savingsEl) savingsEl.style.display = 'none';
        if (errorEl) errorEl.style.display = 'none';

        UI.showModal('custom-price-modal');
        setTimeout(() => input && input.focus(), 80);
    },

    previewCustomPrice() {
        const input = document.getElementById('custom-price-input');
        const savingsEl = document.getElementById('custom-price-savings');
        const savingsAmountEl = document.getElementById('custom-price-savings-amount');
        const errorEl = document.getElementById('custom-price-error');
        if (!input) return;

        const price = parseFloat(input.value) || 0;
        const subtotal = this.cart.reduce((sum, item) => sum + (Number(item.price) * Number(item.quantity)), 0);
        const totalMinPrice = this.cart.reduce((sum, item) => sum + ((Number(item.minSellingPrice) || 0) * Number(item.quantity)), 0);

        if (price <= 0) {
            if (savingsEl) savingsEl.style.display = 'none';
            if (errorEl) errorEl.style.display = 'none';
            return;
        }

        if (totalMinPrice > 0 && price < totalMinPrice) {
            if (errorEl) {
                errorEl.style.display = 'block';
                errorEl.textContent = `Cannot sell below floor price of ${UI.formatCurrency(totalMinPrice)}.`;
            }
            if (savingsEl) savingsEl.style.display = 'none';
        } else if (price > subtotal) {
            if (errorEl) {
                errorEl.style.display = 'block';
                errorEl.textContent = 'Selling price cannot exceed original total.';
            }
            if (savingsEl) savingsEl.style.display = 'none';
        } else {
            if (errorEl) errorEl.style.display = 'none';
            const savings = subtotal - price;
            if (savingsEl && savingsAmountEl && savings > 0) {
                savingsEl.style.display = 'block';
                savingsAmountEl.textContent = UI.formatCurrency(savings);
            } else if (savingsEl) {
                savingsEl.style.display = 'none';
            }
        }
    },

    applyCustomPrice() {
        const input = document.getElementById('custom-price-input');
        if (!input) return;

        const price = parseFloat(input.value) || 0;
        const subtotal = this.cart.reduce((sum, item) => sum + (Number(item.price) * Number(item.quantity)), 0);
        const totalMinPrice = this.cart.reduce((sum, item) => sum + ((Number(item.minSellingPrice) || 0) * Number(item.quantity)), 0);

        if (price <= 0) {
            UI.showToast('Please enter a valid selling price.', 'error');
            return;
        }
        if (price > subtotal) {
            UI.showToast('Selling price cannot exceed original total.', 'error');
            return;
        }
        if (totalMinPrice > 0 && price < totalMinPrice) {
            UI.showToast(`Cannot sell below floor price of ${UI.formatCurrency(totalMinPrice)}.`, 'error');
            return;
        }

        // Verify no individual item violates its own unit_min_price under proportional discount
        const effectivePct = ((subtotal - price) / subtotal) * 100;
        const violating = this.cart.find(item => {
            const unitFinal = Number(item.price) * (1 - (effectivePct / 100));
            return unitFinal + 0.01 < (Number(item.minSellingPrice) || 0);
        });
        if (violating) {
            UI.showToast(`Proportional price for "${violating.name}" drops below its floor price (${UI.formatCurrency(violating.minSellingPrice)}).`, 'error');
            return;
        }

        this.customSellingPrice = price;
        this.discount = Math.round(effectivePct * 100) / 100;
        this.updateCartUI();
        UI.hideModal('custom-price-modal');
    },

    updateTotals() {
        const { subtotal, discountAmount, total } = this.getCalculatedTotals();

        const subEl = document.getElementById('cart-subtotal');
        if (subEl) subEl.textContent = UI.formatCurrency(subtotal);

        const discountRow = document.getElementById('discount-row');
        const discountEl = document.getElementById('cart-discount');
        if (discountRow && discountEl) {
            if (discountAmount > 0) {
                discountRow.style.display = 'flex';
                discountEl.textContent = `- ${UI.formatCurrency(discountAmount)}`;
            } else {
                discountRow.style.display = 'none';
            }
        }

        const totalEl = document.getElementById('cart-total');
        if (totalEl) totalEl.textContent = UI.formatCurrency(total);

        const totalMinPrice = this.cart.reduce((sum, item) => sum + ((Number(item.minSellingPrice) || 0) * Number(item.quantity)), 0);
        const minHintContainer = document.getElementById('cart-min-price-hint');
        const minHintValue = document.getElementById('cart-min-price-value');
        if (minHintContainer && minHintValue) {
            if (totalMinPrice > 0 && this.cart.length > 0) {
                minHintContainer.style.display = 'block';
                minHintValue.textContent = UI.formatCurrency(totalMinPrice);
            } else {
                minHintContainer.style.display = 'none';
            }
        }

        this.updateBalance();
    },

    updateBalance() {
        const { total } = this.getCalculatedTotals();
        const cashReceived = parseFloat(document.getElementById('cash-received')?.value || 0);
        const balanceEl = document.getElementById('cash-balance');
        const labelEl = document.getElementById('cash-balance-label');
        if (!balanceEl) return;

        if (cashReceived > 0 && cashReceived < total) {
            if (labelEl) labelEl.textContent = 'Remaining';
            balanceEl.textContent = UI.formatCurrency(total - cashReceived);
        } else {
            if (labelEl) labelEl.textContent = 'Change';
            balanceEl.textContent = UI.formatCurrency(Math.max(0, cashReceived - total));
        }
    },

    handleCheckout() {
        if (this.cart.length === 0) {
            UI.showToast('Cart is empty.', 'error');
            return;
        }

        const customerId = document.getElementById('pos-customer-select')?.value || null;
        if (this.paymentMethod === 'udhaar' && !customerId) {
            UI.showToast('Please select a customer for Udhaar (credit) sale.', 'error');
            return;
        }

        const { subtotal, discountAmount, total, effectiveDiscountPercent } = this.getCalculatedTotals();
        const cashReceived = parseFloat(document.getElementById('cash-received')?.value || 0);
        const change = Math.max(0, cashReceived - total);

        const customerName = customerId
            ? (window.Udhaar?.cache?.customers?.find(c => c.id === customerId)?.name || 'Customer')
            : 'Walk-in Customer';

        const itemsHtml = this.cart.map(item => {
            const unitFinal = Number(item.price) * (1 - (effectiveDiscountPercent / 100));
            return `
                <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.5rem 0; border-bottom: 1px dashed var(--border-strong); gap: 0.5rem;">
                    <div style="min-width: 0; flex: 1;">
                        <div style="font-weight: 700; font-size: 0.86rem;">${UI.escapeHtml(item.name)}</div>
                        <div style="font-size: 0.72rem; color: var(--text-muted);">
                            Qty: ${item.quantity}${item.barcode ? ` &middot; ${UI.escapeHtml(item.barcode)}` : ''}
                        </div>
                    </div>
                    <div style="display: flex; align-items: center; gap: 0.5rem;">
                        <strong>${UI.formatCurrency(unitFinal * item.quantity)}</strong>
                        <button type="button" class="btn-icon" style="width: 26px; height: 26px;" onclick="POS.removeFromConfirmation('${item.id}')" title="Remove item">
                            <i class="fas fa-times" style="font-size: 0.7rem;"></i>
                        </button>
                    </div>
                </div>
            `;
        }).join('');

        const detailsEl = document.getElementById('confirmation-details');
        if (detailsEl) {
            detailsEl.innerHTML = `
                <div style="max-height: 220px; overflow-y: auto; margin-bottom: 0.75rem;">${itemsHtml}</div>
                <div style="display: flex; flex-direction: column; gap: 0.35rem; font-size: 0.85rem;">
                    <div style="display: flex; justify-content: space-between;">
                        <span style="color: var(--text-muted);">Customer</span>
                        <strong>${UI.escapeHtml(customerName)}</strong>
                    </div>
                    <div style="display: flex; justify-content: space-between;">
                        <span style="color: var(--text-muted);">Subtotal</span>
                        <span>${UI.formatCurrency(subtotal)}</span>
                    </div>
                    ${discountAmount > 0 ? `
                    <div style="display: flex; justify-content: space-between;">
                        <span style="color: var(--text-muted);">Discount</span>
                        <strong>-${UI.formatCurrency(discountAmount)}</strong>
                    </div>` : ''}
                    <div style="display: flex; justify-content: space-between; font-size: 1.05rem; font-weight: 800; padding: 0.45rem 0; border-top: 1px solid var(--border-strong); border-bottom: 1px solid var(--border-strong); margin: 0.25rem 0;">
                        <span>Total Due</span>
                        <span>${UI.formatCurrency(total)}</span>
                    </div>
                    <div style="display: flex; justify-content: space-between;">
                        <span style="color: var(--text-muted);">Payment Method</span>
                        <strong style="text-transform: uppercase;">${UI.escapeHtml(this.paymentMethod)}</strong>
                    </div>
                    ${this.paymentMethod === 'cash' && cashReceived > 0 ? `
                    <div style="display: flex; justify-content: space-between;">
                        <span style="color: var(--text-muted);">Cash Received / Change</span>
                        <strong>${UI.formatCurrency(cashReceived)} / ${UI.formatCurrency(change)}</strong>
                    </div>` : ''}
                </div>
            `;
            UI.showModal('order-confirmation-modal');
        }
    },

    removeFromConfirmation(itemId) {
        this.cart = this.cart.filter(i => i.id !== itemId);
        if (this.cart.length === 0) {
            UI.hideModal('order-confirmation-modal');
            this.updateCartUI();
            this.renderProducts(document.getElementById('pos-search')?.value || '');
            return;
        }
        this.updateCartUI();
        this.handleCheckout();
    },

    async processSale(shouldPrint) {
        if (this.isProcessingSale) return;
        if (this.cart.length === 0) return;

        this.isProcessingSale = true;
        const btnPrint = document.getElementById('confirm-print-btn');
        const btnNoPrint = document.getElementById('confirm-no-print-btn');
        if (btnPrint) { btnPrint.disabled = true; btnPrint.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Processing...'; }
        if (btnNoPrint) btnNoPrint.disabled = true;

        try {
            const { subtotal, discountAmount, total, effectiveDiscountPercent } = this.getCalculatedTotals();

            const discountedItems = this.cart.map(item => {
                const unitFinal = Math.round((Number(item.price) * (1 - (effectiveDiscountPercent / 100))) * 100) / 100;
                return {
                    ...item,
                    originalPrice: Number(item.price),
                    price: unitFinal
                };
            });

            const customerId = this.paymentMethod === 'udhaar'
                ? (document.getElementById('pos-customer-select')?.value || null)
                : null;
            const customerName = customerId
                ? (window.Udhaar?.cache?.customers?.find(c => c.id === customerId)?.name || 'Customer')
                : 'Walk-in';

            const activeShop = localStorage.getItem('active_shop') || 'Wholesale Shop';
            const salePayload = {
                items: discountedItems,
                subtotal: subtotal,
                discountPercent: Math.round(effectiveDiscountPercent * 100) / 100,
                discount: discountAmount,
                total: total,
                netTotal: total,
                paymentMethod: this.paymentMethod,
                customer_id: customerId,
                customerName: customerName,
                shop: activeShop === 'All Shops' ? 'Wholesale Shop' : activeShop
            };

            const completedSale = await Store.addSale(salePayload);
            UI.hideModal('order-confirmation-modal');

            // Reset POS state only AFTER Supabase confirms success
            this.cart = [];
            this.discount = 0;
            this.customSellingPrice = 0;
            const cashInput = document.getElementById('cash-received');
            if (cashInput) cashInput.value = '';
            const posCartEl = document.getElementById('pos-cart-container');
            if (posCartEl) posCartEl.classList.remove('active');

            this.updateCartUI();
            this.renderProducts(document.getElementById('pos-search')?.value || '');
            this.updateSalesSummary();

            const onlineNow = typeof navigator !== 'undefined' ? navigator.onLine : true;
            UI.showToast(
                onlineNow
                    ? `Sale #${completedSale.displayId} saved locally & syncing to Supabase.`
                    : `Sale #${completedSale.displayId} saved offline — queued for auto-sync.`,
                'success'
            );
            if (shouldPrint) {
                this.generateReceipt(completedSale);
            }
        } catch (err) {
            console.error('Checkout error:', err);
            UI.showToast(err.message || 'Checkout failed. Transaction was not recorded.', 'error');
        } finally {
            this.isProcessingSale = false;
            if (btnPrint) { btnPrint.disabled = false; btnPrint.innerHTML = '<i class="fas fa-print"></i> Confirm &amp; Print Receipt'; }
            if (btnNoPrint) btnNoPrint.disabled = false;
        }
    },

    generateReceipt(sale) {
        let printFrame = document.getElementById('receipt-print-frame');
        if (!printFrame) {
            printFrame = document.createElement('iframe');
            printFrame.id = 'receipt-print-frame';
            printFrame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
            document.body.appendChild(printFrame);
        }

        const logoUrl = new URL('assets/ihm_logo.jpg', window.location.href).href;
        const itemsHtml = (sale.items || []).map(item => {
            const cleanName = String(item.name || 'Item').replace(/^\[DELETED\]\s*/i, '');
            const codeLine = item.barcode ? `<div style="font-size:9px;color:#000;font-family:monospace;">IMEI/SKU: ${UI.escapeHtml(item.barcode)}</div>` : '';
            return `
                <tr style="border-bottom: 1px dotted #000; vertical-align: top;">
                    <td style="padding: 3px 0; font-weight: 700; font-size: 11px; width: 24px;">${item.quantity}</td>
                    <td style="padding: 3px 4px; word-break: break-word;">
                        <div style="font-weight: 700; font-size: 11px; line-height: 1.2;">${UI.escapeHtml(cleanName)}</div>
                        ${codeLine}
                    </td>
                    <td style="padding: 3px 0; text-align: right; font-weight: 700; font-size: 11px; width: 76px; white-space: nowrap;">${UI.formatCurrency(Number(item.price || 0) * Number(item.quantity || 0))}</td>
                </tr>
            `;
        }).join('');

        const totalUnits = (sale.items || []).reduce((s, i) => s + Number(i.quantity || 0), 0);
        const subtotal = Number(sale.subtotal || sale.total || 0);
        const discount = Number(sale.discount || 0);
        const finalTotal = Number(sale.netTotal || sale.total || 0);

        const doc = printFrame.contentWindow.document;
        doc.open();
        doc.write(`
            <html>
                <head>
                    <title>Receipt #${UI.escapeHtml(sale.displayId || '')}</title>
                    <style>
                        * { box-sizing: border-box; margin: 0; padding: 0; }
                        @page { size: 80mm auto; margin: 0; }
                        html, body {
                            width: 72mm;
                            margin: 0;
                            padding: 2mm 1.5mm;
                            background: #fff;
                            color: #000;
                            font-family: Arial, Helvetica, sans-serif;
                            line-height: 1.3;
                            -webkit-print-color-adjust: exact;
                            print-color-adjust: exact;
                        }
                        .receipt { width: 100%; max-width: 69mm; margin: 0 auto; }
                        img { max-width: 100%; }
                    </style>
                </head>
                <body>
                    <div class="receipt">
                        <div style="text-align: center; margin-bottom: 6px;">
                            <img id="receipt-logo-img" src="${logoUrl}" style="max-height: 48px; margin-bottom: 4px; filter: grayscale(100%) contrast(140%);"><br>
                            <h1 style="font-size: 18px; font-weight: 900; letter-spacing: 1px; text-transform: uppercase;">IHM SHOP</h1>
                            <div style="font-size: 10px; font-weight: 700;">${UI.escapeHtml(sale.shop || 'Wholesale Shop')}</div>
                            <div style="font-size: 9.5px; font-weight: 600;">ihm.irfan@gmail.com | 03128106948</div>
                        </div>
                        <hr style="border: 0; border-top: 1px solid #000; margin: 5px 0;">
                        <table style="width: 100%; font-size: 10px; margin-bottom: 5px;">
                            <tr><td>INVOICE:</td><td style="text-align:right;font-weight:700;font-family:monospace;">#${UI.escapeHtml(sale.displayId || String(sale.id).substring(0, 8))}</td></tr>
                            <tr><td>CUSTOMER:</td><td style="text-align:right;font-weight:700;">${UI.escapeHtml(sale.customerName || 'Walk-in')}</td></tr>
                            <tr><td>DATE:</td><td style="text-align:right;">${new Date(sale.timestamp).toLocaleString()}</td></tr>
                        </table>
                        <hr style="border: 0; border-top: 1px solid #000; margin: 5px 0;">
                        <table style="width: 100%; border-collapse: collapse; margin-bottom: 6px;">
                            <thead>
                                <tr style="border-bottom: 1.5px solid #000; font-size: 10px;">
                                    <th style="text-align:left;padding-bottom:3px;">Qty</th>
                                    <th style="text-align:left;padding-bottom:3px;padding-left:4px;">Item</th>
                                    <th style="text-align:right;padding-bottom:3px;">Amount</th>
                                </tr>
                            </thead>
                            <tbody>${itemsHtml}</tbody>
                        </table>
                        <div style="text-align:center;font-size:10px;font-weight:700;border-bottom:1px solid #000;padding-bottom:4px;margin-bottom:5px;">
                            ${totalUnits} ${totalUnits === 1 ? 'ITEM' : 'ITEMS'} SOLD
                        </div>
                        <table style="width: 100%; font-size: 11px;">
                            <tr><td>Subtotal:</td><td style="text-align:right;font-weight:700;">${UI.formatCurrency(subtotal)}</td></tr>
                            ${discount > 0 ? `<tr><td>Discount:</td><td style="text-align:right;font-weight:700;">-${UI.formatCurrency(discount)}</td></tr>` : ''}
                            <tr style="font-size: 13px; font-weight: 900; border-top: 1.5px dashed #000; border-bottom: 1.5px dashed #000;">
                                <td style="padding: 4px 0;">TOTAL:</td>
                                <td style="text-align:right;padding: 4px 0;">${UI.formatCurrency(finalTotal)}</td>
                            </tr>
                            <tr style="font-size: 10px; font-weight: 700;">
                                <td style="padding-top: 4px;">PAYMENT:</td>
                                <td style="text-align:right;padding-top:4px;text-transform:uppercase;">${UI.escapeHtml(sale.paymentMethod || 'cash')}</td>
                            </tr>
                        </table>
                        <div style="text-align:center;font-size:9.5px;margin-top:8px;border-top:1px dashed #000;padding-top:5px;">
                            <div style="font-weight:800;">THANK YOU FOR SHOPPING AT IHM SHOP</div>
                            <div style="margin-top:2px;">Exchange possible within 3 days with original receipt.</div>
                        </div>
                    </div>
                </body>
            </html>
        `);
        doc.close();

        let printed = false;
        const triggerPrint = () => {
            if (printed) return;
            printed = true;
            printFrame.contentWindow.focus();
            printFrame.contentWindow.print();
        };

        const logoImg = doc.getElementById('receipt-logo-img');
        if (logoImg && !logoImg.complete) {
            logoImg.onload = triggerPrint;
            logoImg.onerror = triggerPrint;
            setTimeout(triggerPrint, 600);
        } else {
            setTimeout(triggerPrint, 200);
        }
    },

    initReturn() {
        const returnBtn = document.getElementById('pos-return-btn');
        if (returnBtn) {
            returnBtn.addEventListener('click', () => {
                const searchInput = document.getElementById('return-search-input');
                const errDiv = document.getElementById('return-search-error');
                const detailsDiv = document.getElementById('return-receipt-details');
                if (searchInput) searchInput.value = '';
                if (errDiv) { errDiv.style.display = 'none'; errDiv.textContent = ''; }
                if (detailsDiv) detailsDiv.style.display = 'none';
                this.renderReturnSearchResults('');
                UI.showModal('return-order-modal');
            });
        }

        const searchBtn = document.getElementById('return-search-btn');
        if (searchBtn) searchBtn.addEventListener('click', () => this.searchReturnInvoice());

        const searchInput = document.getElementById('return-search-input');
        if (searchInput) {
            const debounced = UI.debounce((val) => this.renderReturnSearchResults(val), 200);
            searchInput.addEventListener('input', (e) => debounced(e.target.value));
            searchInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    this.searchReturnInvoice();
                }
            });
        }
    },

    renderReturnSearchResults(filter = '') {
        const resultsDiv = document.getElementById('return-search-results');
        if (!resultsDiv) return;

        const sales = Store.getFilteredSales() || [];
        const sortedSales = [...sales].sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
        const query = filter.trim().toLowerCase();

        let matched = sortedSales;
        if (query) {
            matched = sortedSales.filter(sale => {
                const idMatch = String(sale.id || '').toLowerCase().includes(query) ||
                    String(sale.displayId || '').toLowerCase().includes(query);
                const itemMatch = (sale.items || []).some(i => String(i.name || '').toLowerCase().includes(query));
                return idMatch || itemMatch;
            });
        } else {
            matched = sortedSales.slice(0, 8);
        }

        if (matched.length === 0) {
            resultsDiv.innerHTML = `<div class="empty-state" style="padding: 1rem;">No matching receipts found.</div>`;
            return;
        }

        resultsDiv.innerHTML = matched.map(sale => {
            const units = (sale.items || []).reduce((s, i) => s + Number(i.quantity || 0), 0);
            return `
                <div class="analytics-list-item" style="cursor: pointer;" onclick="POS.selectReturnReceipt('${sale.id}')">
                    <div class="analytics-list-main">
                        <div class="analytics-list-title font-mono">#${UI.escapeHtml(sale.displayId || sale.id.substring(0, 8))}</div>
                        <div class="analytics-list-meta">${sale.timestamp ? new Date(sale.timestamp).toLocaleString() : 'N/A'} &middot; ${units} items</div>
                    </div>
                    <div class="analytics-list-value">
                        <strong>${UI.formatCurrency(sale.netTotal || sale.total)}</strong>
                    </div>
                </div>
            `;
        }).join('');
    },

    selectReturnReceipt(saleId) {
        const searchInput = document.getElementById('return-search-input');
        if (searchInput) searchInput.value = saleId;
        this.searchReturnInvoice();
        const resultsDiv = document.getElementById('return-search-results');
        if (resultsDiv) resultsDiv.innerHTML = '';
    },

    searchReturnInvoice() {
        const searchInput = document.getElementById('return-search-input');
        const errDiv = document.getElementById('return-search-error');
        const detailsDiv = document.getElementById('return-receipt-details');
        if (!searchInput || !errDiv || !detailsDiv) return;

        const query = searchInput.value.trim().toLowerCase();
        if (!query) {
            errDiv.textContent = 'Please enter an Invoice ID.';
            errDiv.style.display = 'block';
            detailsDiv.style.display = 'none';
            return;
        }

        const sales = Store.getFilteredSales() || [];
        const sale = sales.find(s =>
            String(s.id).toLowerCase() === query ||
            String(s.displayId || '').toLowerCase() === query ||
            String(s.id).toLowerCase().includes(query) ||
            String(s.displayId || '').toLowerCase().includes(query)
        );

        if (!sale) {
            errDiv.textContent = `Invoice "${searchInput.value.trim()}" not found.`;
            errDiv.style.display = 'block';
            detailsDiv.style.display = 'none';
            return;
        }

        errDiv.style.display = 'none';
        const receiptIdEl = document.getElementById('return-receipt-id');
        const receiptDateEl = document.getElementById('return-receipt-date');
        const itemsListEl = document.getElementById('return-receipt-items-list');

        if (receiptIdEl) receiptIdEl.textContent = `Invoice: #${sale.displayId || sale.id.substring(0, 8)}`;
        if (receiptDateEl) receiptDateEl.textContent = `Date: ${new Date(sale.timestamp).toLocaleDateString()}`;

        if (itemsListEl) {
            if (!sale.items || sale.items.length === 0) {
                itemsListEl.innerHTML = '<div class="empty-state">No items in this invoice.</div>';
            } else {
                itemsListEl.innerHTML = sale.items.map(item => {
                    const cleanName = String(item.name || 'Item').replace(/^\[DELETED\]\s*/i, '');
                    return `
                        <div class="analytics-list-item">
                            <div class="analytics-list-main">
                                <div class="analytics-list-title">${UI.escapeHtml(cleanName)}</div>
                                <div class="analytics-list-meta">Qty: ${item.quantity} &middot; Unit: ${UI.formatCurrency(item.price)}</div>
                            </div>
                            <button type="button" class="btn btn-sm btn-secondary" onclick="POS.returnItemClick('${sale.id}', '${item.id}', ${item.quantity})">
                                <i class="fas fa-undo"></i> Return
                            </button>
                        </div>
                    `;
                }).join('');
            }
        }
        detailsDiv.style.display = 'block';
    },

    returnItemClick(saleId, productId, currentQty) {
        const qtyStr = prompt(`How many units to return? (1 - ${currentQty}):`, '1');
        if (qtyStr === null) return;
        const qtyToReturn = parseInt(qtyStr, 10);
        if (isNaN(qtyToReturn) || qtyToReturn <= 0 || qtyToReturn > currentQty) {
            UI.showToast(`Enter a valid quantity between 1 and ${currentQty}.`, 'error');
            return;
        }
        if (confirm(`Return ${qtyToReturn} unit(s) to stock?`)) {
            this.processReturn(saleId, productId, qtyToReturn);
        }
    },

    async processReturn(saleId, productId, qtyToReturn) {
        try {
            const sale = Store.getSales().find(s => s.id === saleId);
            if (!sale) throw new Error('Sale not found.');
            const item = (sale.items || []).find(i => i.id === productId);
            if (!item) throw new Error('Item not found in sale.');

            let actorId = await Store.getCurrentActorId(sale.shop_id);
            if (!actorId && window.LocalDB) {
                const prof = await LocalDB.getSetting('offline_user_profile');
                if (prof?.userId) actorId = prof.userId;
            }
            if (!actorId) throw new Error('No active cashier profile found.');

            const returnId = crypto.randomUUID();
            const nowIso = new Date().toISOString();
            const refundAmount = Number(item.price || 0) * qtyToReturn;
            const saleItemId = item.sale_item_id || null;

            const returnPayload = {
                id: returnId,
                sale_item_id: saleItemId,
                sale_id: saleId,
                quantity: qtyToReturn,
                refund_amount: refundAmount,
                reason: 'Customer Return',
                processed_by: actorId,
                created_at: nowIso
            };

            // 1. Local-First atomic commit (Return record + Local Stock Restoration + Stock Movement)
            const atomicOps = [
                { store: 'returns', action: 'put', data: { ...returnPayload, product_id: productId, _local_pending: true } }
            ];
            const product = Store.getAllProducts().find(p => p.id === productId);
            if (product) {
                product.quantity = (parseInt(product.quantity, 10) || 0) + qtyToReturn;
                atomicOps.push({ store: 'products', action: 'put', data: { ...product } });
                atomicOps.push({
                    store: 'stock_movements',
                    action: 'put',
                    data: {
                        id: crypto.randomUUID(),
                        product_id: productId,
                        change_qty: qtyToReturn,
                        reason: 'return',
                        reference_id: returnId,
                        performed_by: actorId,
                        created_at: nowIso
                    }
                });
            }

            if (window.LocalDB) await LocalDB.atomicWrite(atomicOps);
            Store.cache.returns.unshift(returnPayload);
            Store.updateDiagnostics();
            window.dispatchEvent(new CustomEvent('inventoryUpdate'));

            // 2. Enqueue for guaranteed Supabase sync (DB trigger updates server stock on insert)
            if (window.SyncEngine) {
                await SyncEngine.enqueue('return', 'insert', {
                    id: returnId,
                    saleId: saleId,
                    productId: productId,
                    dbPayload: returnPayload
                }, `return:${returnId}`);
            }

            UI.hideModal('return-order-modal');
            const onlineNow = typeof navigator !== 'undefined' ? navigator.onLine : true;
            UI.showToast(
                onlineNow
                    ? `Returned ${qtyToReturn} unit(s) locally & syncing to Supabase.`
                    : `Returned ${qtyToReturn} unit(s) offline — queued for auto-sync.`,
                'success'
            );
        } catch (err) {
            console.error('Return error:', err);
            UI.showToast(err.message || 'Return failed.', 'error');
        }
    }
};

window.addToCart = (id) => POS.addToCart(id);
window.updateCartQty = (id, delta) => POS.updateCartQty(id, delta);
window.POS = POS;
