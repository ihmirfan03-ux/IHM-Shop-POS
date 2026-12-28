const Inventory = {
    init() {
        this.setupListeners();
        this.render();
    },

    populateCategoryDropdowns() {
        const categories = Store.getCategories();

        const invFilter = document.getElementById('inventory-category-filter');
        if (invFilter) {
            const current = invFilter.value || 'All';
            invFilter.innerHTML = `<option value="All">All Categories</option>` +
                categories.map(c => `<option value="${UI.escapeHtml(c)}">${UI.escapeHtml(c)}</option>`).join('');
            if ([...invFilter.options].some(o => o.value === current)) {
                invFilter.value = current;
            }
        }

        ['add-category-type', 'edit-category-type'].forEach(selectId => {
            const sel = document.getElementById(selectId);
            if (!sel) return;
            const current = sel.value;
            sel.innerHTML = categories.map(c => `<option value="${UI.escapeHtml(c)}">${UI.escapeHtml(c)}</option>`).join('');
            if (current && [...sel.options].some(o => o.value === current)) {
                sel.value = current;
            }
        });
    },

    render(filter = null) {
        const searchEl = document.getElementById('inventory-search');
        const query = (filter !== null ? filter : (searchEl ? searchEl.value : '')).trim().toLowerCase();
        const categoryFilter = document.getElementById('inventory-category-filter')?.value || 'All';
        const stockFilter = document.getElementById('inventory-stock-filter')?.value || 'all';

        const products = Store.getFilteredAllProducts();
        this.populateCategoryDropdowns();
        this.populateProductSuggestions(products);

        let filtered = products;

        if (categoryFilter && categoryFilter !== 'All') {
            filtered = filtered.filter(p => (p.type || '').toLowerCase() === categoryFilter.toLowerCase());
        }

        if (stockFilter === 'out') {
            filtered = filtered.filter(p => Number(p.quantity || 0) <= 0);
        } else if (stockFilter === 'low') {
            filtered = filtered.filter(p => Number(p.quantity || 0) > 0 && Number(p.quantity || 0) <= Number(p.lowStock || 5));
        } else if (stockFilter === 'in') {
            filtered = filtered.filter(p => Number(p.quantity || 0) > Number(p.lowStock || 5));
        }

        if (query) {
            filtered = filtered.filter(p => {
                const name = String(p.name || '').toLowerCase();
                const base = String(p.baseName || '').toLowerCase();
                const type = String(p.type || '').toLowerCase();
                const grade = String(p.grade || '').toLowerCase();
                const color = String(p.color || '').toLowerCase();
                const code = String(p.barcode || p.model_code || '').toLowerCase();
                const shop = String(p.shop || '').toLowerCase();
                return name.includes(query) || base.includes(query) || type.includes(query) ||
                    grade.includes(query) || color.includes(query) || code.includes(query) || shop.includes(query);
            });
        }

        this.renderCategoryPills(products, categoryFilter);

        const tbody = document.querySelector('#inventory-table tbody');
        if (!tbody) return;

        if (filtered.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--text-muted); padding: 2.5rem;">No products match your search or filter.</td></tr>`;
            return;
        }

        const sorted = [...filtered].sort((a, b) => {
            const typeComp = String(a.type || '').localeCompare(String(b.type || ''));
            if (typeComp !== 0) return typeComp;
            const gradeComp = String(a.grade || '').localeCompare(String(b.grade || ''));
            return gradeComp !== 0 ? gradeComp : String(a.baseName || a.name || '').localeCompare(String(b.baseName || b.name || ''));
        });

        tbody.innerHTML = sorted.map(p => {
            const qty = Number(p.quantity) || 0;
            const threshold = Number(p.lowStock) || 5;
            let stockBadgeClass = 'badge-success';
            let stockLabel = `${qty} in stock`;
            if (qty <= 0) {
                stockBadgeClass = 'badge-solid';
                stockLabel = 'Out of stock';
            } else if (qty <= threshold) {
                stockBadgeClass = 'badge-warning';
                stockLabel = `${qty} low stock`;
            }

            const imgHtml = p.image
                ? `<img src="${p.image}" alt="" style="width: 44px; height: 44px; border-radius: 8px; object-fit: cover; border: 1px solid var(--border-color); flex-shrink: 0;">`
                : `<div style="width: 44px; height: 44px; border-radius: 8px; background: var(--bg-subtle); border: 1px solid var(--border-color); display: flex; align-items: center; justify-content: center; flex-shrink: 0;"><i class="fas fa-mobile-screen-button" style="color: var(--text-muted);"></i></div>`;

            const safeCode = UI.escapeHtml(p.barcode || p.model_code || p.id.substring(0, 8));
            const titleText = p.baseName || p.name;
            const variantBadges = [
                p.grade ? `<span class="badge badge-solid" style="font-size: 0.66rem; padding: 0.1rem 0.4rem;">${UI.escapeHtml(p.grade)}</span>` : '',
                p.color ? `<span class="badge" style="font-size: 0.66rem; padding: 0.1rem 0.4rem;">${UI.escapeHtml(p.color)}</span>` : ''
            ].filter(Boolean).join(' ');

            return `
                <tr>
                    <td>
                        <div style="display: flex; align-items: center; gap: 0.75rem;">
                            ${imgHtml}
                            <div style="min-width: 0;">
                                <div style="font-weight: 700; color: var(--text-main); display: flex; align-items: center; gap: 0.35rem; flex-wrap: wrap;">
                                    <span>${UI.escapeHtml(titleText)}</span>
                                    ${variantBadges}
                                </div>
                                ${p.minSellingPrice > 0 ? `<div style="font-size: 0.72rem; color: var(--text-muted);">Min Floor: ${UI.formatCurrency(p.minSellingPrice)}</div>` : ''}
                            </div>
                        </div>
                    </td>
                    <td><span class="badge">${UI.escapeHtml(p.type || 'Uncategorized')}</span></td>
                    <td>
                        <span class="font-mono" style="font-size: 0.78rem; padding: 0.2rem 0.45rem; background: var(--bg-subtle); border: 1px solid var(--border-color); border-radius: 4px;">
                            ${safeCode}
                        </span>
                    </td>
                    <td style="color: var(--text-secondary); font-size: 0.82rem;">${UI.escapeHtml(p.shop || 'Wholesale Shop')}</td>
                    <td><span class="badge ${stockBadgeClass}">${stockLabel}</span></td>
                    <td style="text-align: right; font-weight: 700;" data-numeric="true">${UI.formatCurrency(p.price)}</td>
                    <td style="text-align: right; white-space: nowrap;">
                        <button type="button" class="btn-icon" onclick="window.showBarcodeById('${p.id}')" title="Print / View Barcode">
                            <i class="fas fa-barcode"></i>
                        </button>
                        <button type="button" class="btn-icon" onclick="window.quickAddStockById('${p.id}')" title="Quick Restock">
                            <i class="fas fa-plus"></i>
                        </button>
                        <button type="button" class="btn-icon" onclick="window.editProduct('${p.id}')" title="Edit Product">
                            <i class="fas fa-pen"></i>
                        </button>
                        <button type="button" class="btn-icon" onclick="window.deleteProduct('${p.id}')" title="Delete Product">
                            <i class="fas fa-trash-alt"></i>
                        </button>
                    </td>
                </tr>
            `;
        }).join('');
    },

    renderCategoryPills(products, activeCategory = 'All') {
        const bar = document.getElementById('inventory-category-pills');
        if (!bar) return;

        const counts = {};
        (products || []).forEach(p => {
            const key = String(p.type || 'Uncategorized').trim();
            counts[key] = (counts[key] || 0) + 1;
        });

        const dbCats = (Store.cache.categories || []).map(c => c.name).filter(Boolean);
        const allKeys = [...new Set([...Object.keys(counts), ...dbCats])].sort((a, b) => a.localeCompare(b));

        const pills = [
            `<button type="button" class="cat-pill ${activeCategory === 'All' ? 'active' : ''}" onclick="Inventory.selectCategoryPill('All')">All (${products.length})</button>`,
            ...allKeys.map(cat => {
                const isActive = activeCategory.toLowerCase() === cat.toLowerCase();
                const safeCat = UI.escapeHtml(cat).replace(/'/g, '&#39;');
                return `<button type="button" class="cat-pill ${isActive ? 'active' : ''}" onclick="Inventory.selectCategoryPill('${safeCat}')">${UI.escapeHtml(cat)} <span class="cat-pill-count">${counts[cat] || 0}</span></button>`;
            })
        ];

        if (activeCategory && activeCategory !== 'All') {
            const safeActive = UI.escapeHtml(activeCategory).replace(/'/g, '&#39;');
            pills.push(`<button type="button" class="btn btn-sm btn-primary" style="margin-left: auto;" onclick="window.openAddModal('mobile', '${safeActive}')"><i class="fas fa-plus"></i> Add to ${UI.escapeHtml(activeCategory)}</button>`);
        }

        bar.innerHTML = pills.join('');
    },

    selectCategoryPill(categoryName) {
        const sel = document.getElementById('inventory-category-filter');
        if (sel) {
            if (categoryName !== 'All' && ![...sel.options].some(o => o.value === categoryName)) {
                const opt = document.createElement('option');
                opt.value = categoryName;
                opt.textContent = categoryName;
                sel.appendChild(opt);
            }
            sel.value = categoryName;
        }
        this.render();
    },

    openCategoryModal() {
        this.renderCategoryManager();
        UI.showModal('manage-categories-modal');
    },

    renderCategoryManager() {
        const listEl = document.getElementById('category-manager-list');
        if (!listEl) return;

        const cats = Store.getCategoryObjects();
        if (cats.length === 0) {
            listEl.innerHTML = `<div class="empty-state">No categories created yet. Add a mobile model like "iPhone 18 Pro Max" above.</div>`;
            return;
        }

        listEl.innerHTML = cats.map(c => {
            const safeName = UI.escapeHtml(c.name).replace(/'/g, '&#39;');
            return `
                <div class="analytics-list-item">
                    <div class="analytics-list-main">
                        <div class="analytics-list-title">${UI.escapeHtml(c.name)}</div>
                        <div class="analytics-list-meta">${c.count} ${c.count === 1 ? 'item / cover' : 'items / covers'} &middot; ${c.is_accessory ? 'Accessory' : 'Mobile / Covers'}</div>
                    </div>
                    <div style="display: flex; gap: 0.4rem; align-items: center;">
                        <button type="button" class="btn btn-sm btn-secondary" onclick="UI.hideModal('manage-categories-modal'); window.openAddModal('mobile', '${safeName}')" title="Add Cover / Item in this Category">
                            <i class="fas fa-plus"></i> Add Item
                        </button>
                        <button type="button" class="btn btn-sm btn-ghost" onclick="UI.hideModal('manage-categories-modal'); Inventory.selectCategoryPill('${safeName}')" title="Filter Inventory">
                            View
                        </button>
                        ${c.inDb && c.id ? `<button type="button" class="btn-icon" onclick="Inventory.handleDeleteCategory('${c.id}', '${safeName}', ${c.count})" title="Delete Category"><i class="fas fa-trash-alt"></i></button>` : ''}
                    </div>
                </div>
            `;
        }).join('');
    },

    async handleAddCategory(form) {
        const nameInput = form.elements['categoryName'];
        const typeSelect = form.elements['isAccessory'];
        const name = String(nameInput?.value || '').trim();
        if (!name) {
            UI.showToast('Please enter a Category / Mobile Model name.', 'error');
            return;
        }

        const btn = form.querySelector('button[type="submit"]');
        if (btn) btn.disabled = true;
        try {
            const isAcc = typeSelect ? typeSelect.value === 'true' : false;
            await Store.addCategory(name, isAcc);
            form.reset();
            this.populateCategoryDropdowns();
            this.renderCategoryManager();
            UI.showToast(`Category "${name}" created.`, 'success');
        } catch (err) {
            UI.showToast(err.message || 'Failed to create category.', 'error');
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    async handleDeleteCategory(id, name, count) {
        const msg = count > 0
            ? `Category "${name}" has ${count} product(s). Deleting it will unlink those products from this category. Continue?`
            : `Delete category "${name}"?`;
        if (!confirm(msg)) return;

        try {
            await Store.deleteCategory(id);
            this.populateCategoryDropdowns();
            this.renderCategoryManager();
            UI.showToast(`Category "${name}" removed.`, 'success');
        } catch (err) {
            UI.showToast(err.message || 'Failed to delete category.', 'error');
        }
    },

    async quickCreateCategoryFromModal(selectId) {
        const name = prompt('Enter New Mobile Model / Category Name (e.g. iPhone 18 Pro Max):');
        if (!name || !name.trim()) return;
        try {
            await Store.addCategory(name.trim(), false);
            this.populateCategoryDropdowns();
            const sel = document.getElementById(selectId);
            if (sel) sel.value = name.trim();
            UI.showToast(`Category "${name.trim()}" added & selected.`, 'success');
        } catch (err) {
            UI.showToast(err.message || 'Failed to add category.', 'error');
        }
    },

    populateProductSuggestions(products) {
        const names = [...new Set(products.map(p => p.baseName || p.name))].sort();
        const datalist = document.getElementById('existing-products-list');
        if (!datalist) return;
        datalist.innerHTML = names.map(name => `<option value="${UI.escapeHtml(name)}">`).join('');
    },

    openAddModal(mode = 'mobile', preselectedCategory = '') {
        const form = document.getElementById('add-product-form');
        if (!form) return;

        form.reset();
        form.dataset.mode = mode;
        this.populateCategoryDropdowns();

        const modal = document.getElementById('add-product-modal');
        const header = modal?.querySelector('h2');
        if (header) {
            header.textContent = preselectedCategory
                ? `Add Item to ${preselectedCategory}`
                : (mode === 'accessories' ? 'Add New Accessory' : 'Add New Product / Cover');
        }

        const typeSelect = form.elements['type'];
        if (typeSelect) {
            if (preselectedCategory) {
                if (![...typeSelect.options].some(o => o.value === preselectedCategory)) {
                    const opt = document.createElement('option');
                    opt.value = preselectedCategory;
                    opt.textContent = preselectedCategory;
                    typeSelect.appendChild(opt);
                }
                typeSelect.value = preselectedCategory;
            } else if (mode === 'accessories' && [...typeSelect.options].some(o => o.value === 'Accessories')) {
                typeSelect.value = 'Accessories';
            }
        }

        const shopSelect = document.getElementById('add-product-shop-select');
        const activeShop = localStorage.getItem('active_shop') || 'All Shops';
        if (shopSelect) {
            shopSelect.value = activeShop !== 'All Shops' ? activeShop : 'Wholesale Shop';
        }

        const isEmployee = window.isCostPriceAllowed ? !window.isCostPriceAllowed() : (localStorage.getItem('user_role') !== 'admin');
        const costGroup = document.getElementById('add-product-cost-group');
        const costInput = document.getElementById('add-product-cost-input');
        if (costGroup) costGroup.style.display = isEmployee ? 'none' : 'block';
        if (costInput && isEmployee) {
            costInput.value = 0;
            costInput.removeAttribute('required');
        }

        UI.showModal('add-product-modal');
    },

    setupListeners() {
        const addForm = document.getElementById('add-product-form');
        if (addForm) {
            addForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.handleAddProduct(addForm);
            });
        }

        const masterEditForm = document.getElementById('master-edit-product-form');
        if (masterEditForm) {
            masterEditForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.handleMasterEditProduct(masterEditForm);
            });
        }

        const quickAddForm = document.getElementById('quick-add-stock-form');
        if (quickAddForm) {
            quickAddForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.handleQuickAddStock(quickAddForm);
            });
        }

        const editForm = document.getElementById('edit-product-form');
        if (editForm) {
            editForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.handleUpdateProduct(editForm);
            });
        }

        const addCategoryForm = document.getElementById('add-category-form');
        if (addCategoryForm) {
            addCategoryForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.handleAddCategory(addCategoryForm);
            });
        }

        const searchInput = document.getElementById('inventory-search');
        if (searchInput) {
            const debouncedSearch = UI.debounce(() => this.render(), 200);
            searchInput.addEventListener('input', debouncedSearch);
        }

        const catFilter = document.getElementById('inventory-category-filter');
        if (catFilter) catFilter.addEventListener('change', () => this.render());

        const stockFilter = document.getElementById('inventory-stock-filter');
        if (stockFilter) stockFilter.addEventListener('change', () => this.render());

        window.addEventListener('pageShow', (e) => {
            if (e.detail.page === 'inventory') this.render();
        });

        window.addEventListener('inventoryUpdate', () => {
            this.render();
        });
    },

    editProduct(id) {
        const item = Store.getAllProducts().find(p => p.id === id);
        if (!item) return;

        this.populateCategoryDropdowns();
        const form = document.getElementById('edit-product-form');
        if (!form) return;

        const isEmployee = window.isCostPriceAllowed ? !window.isCostPriceAllowed() : (localStorage.getItem('user_role') !== 'admin');
        const costGroup = document.getElementById('edit-product-cost-group');
        if (costGroup) costGroup.style.display = isEmployee ? 'none' : 'block';

        form.elements['id'].value = item.id;
        form.elements['name'].value = item.baseName || item.name;
        if (form.elements['grade']) form.elements['grade'].value = item.grade || '';
        if (form.elements['color']) form.elements['color'].value = item.color || '';
        if (form.elements['modelCode']) form.elements['modelCode'].value = item.barcode || item.model_code || '';

        const typeSel = form.elements['type'];
        if (typeSel) {
            if (item.type && ![...typeSel.options].some(o => o.value === item.type)) {
                const opt = document.createElement('option');
                opt.value = item.type;
                opt.textContent = item.type;
                typeSel.appendChild(opt);
            }
            typeSel.value = item.type || typeSel.options[0]?.value || '';
        }

        form.elements['price'].value = item.price;
        form.elements['minSellingPrice'].value = item.minSellingPrice || 0;
        form.elements['quantity'].value = item.quantity;
        if (form.elements['lowStock']) form.elements['lowStock'].value = item.lowStock || 5;

        if (!isEmployee && form.elements['costPrice']) {
            form.elements['costPrice'].value = item.costPrice || 0;
        }
        if (form.elements['image']) form.elements['image'].value = '';

        UI.showModal('edit-product-modal');
    },

    async handleUpdateProduct(form) {
        const submitBtn = form.querySelector('button[type="submit"]');
        const originalText = submitBtn ? submitBtn.textContent : '';
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Updating...';
        }

        try {
            const formData = new FormData(form);
            const id = formData.get('id');
            const isEmployee = window.isCostPriceAllowed ? !window.isCostPriceAllowed() : (localStorage.getItem('user_role') !== 'admin');

            const imageFile = formData.get('image');
            const base64Image = await this.compressImage(imageFile);

            const updatedData = {
                name: String(formData.get('name') || '').trim(),
                baseName: String(formData.get('name') || '').trim(),
                grade: String(formData.get('grade') || '').trim(),
                color: String(formData.get('color') || '').trim(),
                type: String(formData.get('type') || '').trim(),
                barcode: String(formData.get('modelCode') || '').trim(),
                model_code: String(formData.get('modelCode') || '').trim(),
                price: parseFloat(formData.get('price')) || 0,
                minSellingPrice: parseFloat(formData.get('minSellingPrice')) || 0,
                quantity: parseInt(formData.get('quantity'), 10) || 0,
                lowStock: parseInt(formData.get('lowStock'), 10) || 5
            };

            if (!isEmployee) {
                updatedData.costPrice = parseFloat(formData.get('costPrice')) || 0;
            }
            if (base64Image) {
                updatedData.image = base64Image;
            }

            await Store.updateProduct(id, updatedData);
            UI.hideModal('edit-product-modal');
            UI.showToast('Product updated successfully.', 'success');
        } catch (err) {
            UI.showToast(err.message || 'Failed to update product.', 'error');
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = originalText;
            }
        }
    },

    async compressImage(file) {
        if (!file || !file.size) return null;
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = (e) => {
                const img = new Image();
                img.onload = () => {
                    const canvas = document.createElement('canvas');
                    const MAX_SIZE = 240;
                    let { width, height } = img;
                    if (width > height && width > MAX_SIZE) {
                        height *= MAX_SIZE / width;
                        width = MAX_SIZE;
                    } else if (height > MAX_SIZE) {
                        width *= MAX_SIZE / height;
                        height = MAX_SIZE;
                    }
                    canvas.width = width;
                    canvas.height = height;
                    canvas.getContext('2d').drawImage(img, 0, 0, width, height);
                    resolve(canvas.toDataURL('image/jpeg', 0.8));
                };
                img.onerror = () => resolve(null);
                img.src = e.target.result;
            };
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(file);
        });
    },

    async handleAddProduct(form) {
        const submitBtn = form.querySelector('button[type="submit"]');
        const originalText = submitBtn ? submitBtn.textContent : '';
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Saving...';
        }

        try {
            const formData = new FormData(form);
            const isEmployee = window.isCostPriceAllowed ? !window.isCostPriceAllowed() : (localStorage.getItem('user_role') !== 'admin');
            const imageFile = formData.get('image');
            const base64Image = await this.compressImage(imageFile);

            const item = {
                name: String(formData.get('name') || '').trim(),
                baseName: String(formData.get('name') || '').trim(),
                grade: String(formData.get('grade') || '').trim(),
                color: String(formData.get('color') || '').trim(),
                type: String(formData.get('type') || 'Mobile Phones').trim(),
                barcode: String(formData.get('modelCode') || '').trim(),
                model_code: String(formData.get('modelCode') || '').trim(),
                shop: isEmployee ? (localStorage.getItem('active_shop') || 'Wholesale Shop') : (formData.get('shop') || 'Wholesale Shop'),
                quantity: parseInt(formData.get('quantity'), 10) || 0,
                price: parseFloat(formData.get('price')) || 0,
                costPrice: isEmployee ? 0 : (parseFloat(formData.get('costPrice')) || 0),
                minSellingPrice: formData.get('minSellingPrice') !== '' ? parseFloat(formData.get('minSellingPrice')) : 0,
                image: base64Image,
                lowStock: parseInt(formData.get('lowStock'), 10) || 5
            };

            if (!item.name) {
                throw new Error('Product name is required.');
            }

            await Store.addProduct(item);
            UI.hideModal('add-product-modal');
            form.reset();
            UI.showToast(`"${item.name}" saved to inventory.`, 'success');
        } catch (err) {
            UI.showToast(err.message || 'Failed to add product.', 'error');
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = originalText;
            }
        }
    },

    async deleteProduct(id) {
        const item = Store.getAllProducts().find(p => p.id === id);
        if (!item) return;
        if (!confirm(`Delete "${item.name}"? Past sales receipts will remain preserved.`)) return;

        try {
            await Store.deleteProduct(id);
            UI.showToast(`"${item.name}" removed from active catalog.`, 'success');
        } catch (err) {
            UI.showToast(err.message || 'Failed to delete product.', 'error');
        }
    },

    async deleteProductGroup(name) {
        if (!confirm(`Delete "${name}" from active catalog? Past sales receipts will remain preserved.`)) return;
        try {
            await Store.deleteProductGroup(name);
            UI.showToast(`"${name}" deleted successfully.`, 'success');
        } catch (err) {
            UI.showToast(err.message || 'Failed to delete product.', 'error');
        }
    },

    masterEditProduct(name) {
        const products = Store.getFilteredAllProducts().filter(p => p.name === name);
        if (products.length === 0) return;

        const firstProduct = products[0];
        const form = document.getElementById('master-edit-product-form');
        if (!form) return;

        const isEmployee = window.isCostPriceAllowed ? !window.isCostPriceAllowed() : (localStorage.getItem('user_role') !== 'admin');
        form.elements['productName'].value = name;
        form.elements['name'].value = name;
        form.elements['price'].value = firstProduct.price;
        form.elements['minSellingPrice'].value = firstProduct.minSellingPrice || 0;
        if (!isEmployee && form.elements['costPrice']) {
            form.elements['costPrice'].value = firstProduct.costPrice || 0;
        }
        UI.showModal('master-edit-product-modal');
    },

    async handleMasterEditProduct(form) {
        try {
            const originalName = form.elements['productName'].value;
            const newName = form.elements['name'].value.trim();
            const newPrice = parseFloat(form.elements['price'].value) || 0;
            const newMinSellingPrice = parseFloat(form.elements['minSellingPrice'].value) || 0;
            const isEmployee = window.isCostPriceAllowed ? !window.isCostPriceAllowed() : (localStorage.getItem('user_role') !== 'admin');
            const newCostPrice = isEmployee ? undefined : (parseFloat(form.elements['costPrice'].value) || 0);

            const products = Store.getFilteredAllProducts().filter(p => p.name === originalName);
            const imageFile = form.elements['image'] ? form.elements['image'].files[0] : null;
            const base64Image = imageFile ? await this.compressImage(imageFile) : null;

            for (const product of products) {
                const updates = { name: newName, price: newPrice, minSellingPrice: newMinSellingPrice };
                if (base64Image) updates.image = base64Image;
                if (!isEmployee) updates.costPrice = newCostPrice;
                await Store.updateProduct(product.id, updates);
            }

            UI.hideModal('master-edit-product-modal');
            UI.showToast('Product details updated.', 'success');
        } catch (err) {
            UI.showToast(err.message || 'Failed to update product.', 'error');
        }
    },

    quickAddStockById(id) {
        const product = Store.getAllProducts().find(p => p.id === id);
        if (!product) return;
        this._openQuickAddForProduct(product);
    },

    quickAddStock(name) {
        const product = Store.getFilteredAllProducts().find(p => p.name === name);
        if (!product) return;
        this._openQuickAddForProduct(product);
    },

    _openQuickAddForProduct(product) {
        const form = document.getElementById('quick-add-stock-form');
        if (!form) return;

        form.reset();
        form.elements['productName'].value = product.name;
        if (form.elements['productId']) form.elements['productId'].value = product.id;
        if (form.elements['name']) form.elements['name'].value = product.name;
        if (form.elements['price']) form.elements['price'].value = product.price || 0;
        if (form.elements['minSellingPrice']) form.elements['minSellingPrice'].value = product.minSellingPrice || 0;

        const isEmployee = window.isCostPriceAllowed ? !window.isCostPriceAllowed() : (localStorage.getItem('user_role') !== 'admin');
        if (form.elements['costPrice']) {
            if (!isEmployee) {
                form.elements['costPrice'].value = product.costPrice || 0;
            } else {
                form.elements['costPrice'].value = '';
            }
        }

        UI.showModal('quick-add-stock-modal');
    },

    async handleQuickAddStock(form) {
        try {
            const productId = form.elements['productId']?.value;
            const productName = form.elements['productName'].value;
            const inputName = form.elements['name'] ? form.elements['name'].value.trim() : productName;
            const addQuantity = parseInt(form.elements['quantity'].value, 10) || 0;
            const price = parseFloat(form.elements['price']?.value) || 0;
            const minSellingPrice = parseFloat(form.elements['minSellingPrice']?.value) || 0;
            const isEmployee = window.isCostPriceAllowed ? !window.isCostPriceAllowed() : (localStorage.getItem('user_role') !== 'admin');

            const product = productId
                ? Store.getAllProducts().find(p => p.id === productId)
                : Store.getFilteredAllProducts().find(p => p.name === productName);
            if (!product) throw new Error('Product not found.');

            const updates = {
                name: inputName || product.name,
                quantity: (parseInt(product.quantity, 10) || 0) + addQuantity,
                price: price || product.price,
                minSellingPrice: minSellingPrice
            };
            if (!isEmployee && form.elements['costPrice'] && form.elements['costPrice'].value !== '') {
                updates.costPrice = parseFloat(form.elements['costPrice'].value) || 0;
            }

            await Store.updateProduct(product.id, updates);
            form.reset();
            UI.hideModal('quick-add-stock-modal');
            UI.showToast(`Added ${addQuantity} unit(s) to "${updates.name}".`, 'success');
        } catch (err) {
            UI.showToast(err.message || 'Failed to restock product.', 'error');
        }
    }
};

window.deleteProduct = (id) => Inventory.deleteProduct(id);
window.deleteProductGroup = (name) => Inventory.deleteProductGroup(name);
window.editProduct = (id) => Inventory.editProduct(id);
window.openAddModal = (mode, category) => Inventory.openAddModal(mode, category);
window.masterEditProduct = (name) => Inventory.masterEditProduct(name);
window.quickAddStock = (name) => Inventory.quickAddStock(name);
window.quickAddStockById = (id) => Inventory.quickAddStockById(id);
window.Inventory = Inventory;

window.showBarcodeById = (id) => {
    const product = Store.getAllProducts().find(p => p.id === id);
    if (!product) return;
    window.showBarcode(product.id, product.name, product.type, product.shop, product.barcode || product.model_code);
};

window.showBarcode = (id, name, category, branch, barcodeStr) => {
    const valueToEncode = (barcodeStr && String(barcodeStr).trim()) ? String(barcodeStr).trim() : String(id).split('-')[0];
    try {
        JsBarcode('#barcode-canvas', valueToEncode, {
            format: 'CODE128',
            displayValue: true,
            fontSize: 11,
            width: 1.5,
            height: 36,
            margin: 2
        });
    } catch (e) {
        console.error('Barcode Error:', e);
    }

    const nameEl = document.getElementById('qr-product-name');
    if (nameEl) nameEl.textContent = name || 'Product';

    const detailsEl = document.getElementById('qr-product-details');
    if (detailsEl) {
        const parts = [category, branch].filter(v => v && v !== 'undefined' && v !== 'null');
        detailsEl.textContent = parts.join(' · ');
    }

    UI.showModal('qr-modal');
};

window.downloadBarcode = () => {
    const svg = document.getElementById('barcode-canvas');
    if (!svg) return;
    const name = document.getElementById('qr-product-name')?.textContent || 'barcode';

    const svgData = new XMLSerializer().serializeToString(svg);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const img = new Image();

    img.onload = () => {
        canvas.width = img.width;
        canvas.height = img.height;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);

        const a = document.createElement('a');
        a.download = `IHM_Barcode_${name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.png`;
        a.href = canvas.toDataURL('image/png');
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        UI.showToast('Barcode PNG downloaded.', 'success');
    };
    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgData)));
};

window.printBarcode = () => {
    const svgElement = document.getElementById('barcode-canvas');
    if (!svgElement) return;
    const name = document.getElementById('qr-product-name')?.textContent || 'Product';
    const details = document.getElementById('qr-product-details')?.textContent || '';
    const svgData = new XMLSerializer().serializeToString(svgElement);

    const printWindow = window.open('', '_blank', 'width=320,height=220');
    if (!printWindow) {
        UI.showToast('Pop-up blocked. Please allow pop-ups to print barcode.', 'error');
        return;
    }
    printWindow.document.write(`
        <html>
        <head>
            <title>Print Barcode - ${UI.escapeHtml(name)}</title>
            <style>
                * { box-sizing: border-box; margin: 0; padding: 0; }
                @page { margin: 0; }
                html, body {
                    width: 100%;
                    margin: 0;
                    padding: 0;
                    background: #fff;
                    color: #000;
                    font-family: Arial, Helvetica, sans-serif;
                    -webkit-print-color-adjust: exact;
                    print-color-adjust: exact;
                }
                .label-container {
                    width: 36mm;
                    height: 22mm;
                    margin: 3mm auto 0 auto;
                    padding: 0.5mm;
                    transform: translateX(6mm);
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    justify-content: flex-start;
                    text-align: center;
                    overflow: hidden;
                }
                h3 {
                    margin: 0 0 0.4mm 0;
                    font-size: 6.5pt;
                    font-weight: 700;
                    line-height: 1.1;
                    max-width: 100%;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }
                p {
                    margin: 0 0 0.6mm 0;
                    font-size: 5pt;
                    line-height: 1.1;
                    color: #000;
                    max-width: 100%;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }
                .label-container svg {
                    width: 32mm;
                    max-width: 32mm;
                    height: 11mm;
                    max-height: 11mm;
                    display: block;
                }
            </style>
        </head>
        <body>
            <div class="label-container">
                <h3>${UI.escapeHtml(name)}</h3>
                <p>${UI.escapeHtml(details)}</p>
                ${svgData}
            </div>
            <script>window.onload = function(){ window.print(); };</script>
        </body>
        </html>
    `);
    printWindow.document.close();
};
