const Categories = {
    currentParentId: null,
    searchQuery: '',

    init() {
        this.setupListeners();
    },

    setupListeners() {
        window.addEventListener('pageShow', (e) => {
            if (e.detail.page === 'categories') {
                this.render();
            }
        });

        window.addEventListener('inventoryUpdate', () => {
            const page = document.getElementById('categories-page');
            if (page && page.style.display !== 'none') {
                this.render();
            }
        });

        const searchInput = document.getElementById('categories-search-input');
        if (searchInput) {
            const debounced = UI.debounce((val) => {
                this.searchQuery = val.trim().toLowerCase();
                this.render();
            }, 180);
            searchInput.addEventListener('input', (e) => debounced(e.target.value));
        }

        const catForm = document.getElementById('category-editor-form');
        if (catForm) {
            catForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.handleSaveCategory(catForm);
            });
        }

        const assignForm = document.getElementById('assign-products-form');
        if (assignForm) {
            assignForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.handleAssignProducts(assignForm);
            });
        }
    },

    navigateTo(categoryId = null) {
        this.currentParentId = categoryId || null;
        this.searchQuery = '';
        const searchInput = document.getElementById('categories-search-input');
        if (searchInput) searchInput.value = '';
        this.render();
    },

    render() {
        this.renderKPIs();
        this.renderBreadcrumbs();
        this.renderCategoryGrid();
        this.renderCategoryProducts();
    },

    renderKPIs() {
        const nodes = Store.getAllCategoryNodes();
        const rootCount = nodes.filter(n => !n.parent_id).length;
        const subCount = nodes.length - rootCount;
        const allProds = Store.getFilteredAllProducts();
        const totalStock = allProds.reduce((s, p) => s + (Number(p.quantity) || 0), 0);

        const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
        set('cat-kpi-total', nodes.length.toLocaleString());
        set('cat-kpi-sub', `${rootCount} top-level · ${subCount} subcategories`);
        set('cat-kpi-products', allProds.length.toLocaleString());
        set('cat-kpi-stock', `${totalStock.toLocaleString()} total units`);
    },

    renderBreadcrumbs() {
        const container = document.getElementById('categories-breadcrumb');
        const headingEl = document.getElementById('categories-current-heading');
        const subBtn = document.getElementById('cat-add-sub-btn');
        const assignBtn = document.getElementById('cat-assign-prods-btn');
        const addProdBtn = document.getElementById('cat-add-prod-here-btn');
        if (!container) return;

        const trail = this.currentParentId ? Store.getCategoryBreadcrumb(this.currentParentId) : [];

        const parts = [
            `<button type="button" class="breadcrumb-btn ${!this.currentParentId ? 'active' : ''}" onclick="Categories.navigateTo(null)"><i class="fas fa-sitemap"></i> All Categories</button>`
        ];

        trail.forEach((node, idx) => {
            const isLast = idx === trail.length - 1;
            parts.push(`<span class="breadcrumb-sep"><i class="fas fa-chevron-right"></i></span>`);
            parts.push(`<button type="button" class="breadcrumb-btn ${isLast ? 'active' : ''}" onclick="Categories.navigateTo('${node.id}')">${UI.escapeHtml(node.name)}</button>`);
        });

        container.innerHTML = parts.join('');

        const activeNode = trail.length > 0 ? trail[trail.length - 1] : null;
        if (headingEl) {
            headingEl.textContent = activeNode
                ? `${activeNode.name} — Subcategories & Products`
                : 'Top-Level Categories';
        }
        if (subBtn) {
            subBtn.innerHTML = activeNode
                ? `<i class="fas fa-folder-plus"></i> Add Subcategory in ${UI.escapeHtml(activeNode.name)}`
                : `<i class="fas fa-folder-plus"></i> New Category`;
        }
        if (assignBtn) assignBtn.style.display = activeNode ? 'inline-flex' : 'none';
        if (addProdBtn) addProdBtn.style.display = activeNode ? 'inline-flex' : 'none';
    },

    renderCategoryGrid() {
        const grid = document.getElementById('categories-card-grid');
        if (!grid) return;

        const allNodes = Store.getAllCategoryNodes();
        let list;
        if (this.searchQuery) {
            list = allNodes.filter(n =>
                n.name.toLowerCase().includes(this.searchQuery) ||
                n.path.toLowerCase().includes(this.searchQuery) ||
                (n.description || '').toLowerCase().includes(this.searchQuery)
            );
        } else {
            list = allNodes.filter(n => (this.currentParentId ? n.parent_id === this.currentParentId : !n.parent_id));
        }

        if (list.length === 0) {
            const msg = this.searchQuery
                ? 'No categories match your search.'
                : (this.currentParentId
                    ? 'No subcategories inside this category yet. Click "Add Subcategory" above or add products below.'
                    : 'No categories created yet. Click "New Category" to build your catalog structure.');
            grid.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;">${msg}</div>`;
            return;
        }

        grid.innerHTML = list.map(cat => {
            const subCount = cat.childrenIds.length;
            const imgHtml = cat.image_url
                ? `<img src="${UI.escapeHtml(cat.image_url)}" alt="${UI.escapeHtml(cat.name)}" style="width: 100%; height: 100%; object-fit: cover;" onerror="this.style.display='none';">`
                : `<i class="fas fa-folder-open" style="font-size: 1.5rem; color: var(--text-muted); opacity: 0.55;"></i>`;

            return `
                <div class="category-card">
                    <div class="category-card-top" onclick="Categories.navigateTo('${cat.id}')" style="cursor: pointer;">
                        <div class="category-card-thumb">${imgHtml}</div>
                        <div style="min-width: 0; flex: 1;">
                            <div class="category-card-title">${UI.escapeHtml(cat.name)}</div>
                            ${this.searchQuery && cat.depth > 0 ? `<div class="category-card-path">${UI.escapeHtml(cat.path)}</div>` : ''}
                            ${cat.description ? `<div class="category-card-desc">${UI.escapeHtml(cat.description)}</div>` : ''}
                        </div>
                    </div>
                    <div class="category-card-stats">
                        <span class="badge">${subCount} ${subCount === 1 ? 'sub' : 'subs'}</span>
                        <span class="badge">${cat.totalProductCount} ${cat.totalProductCount === 1 ? 'product' : 'products'}</span>
                        <span class="badge badge-solid">${cat.totalStock} in stock</span>
                    </div>
                    <div class="category-card-actions">
                        <button type="button" class="btn btn-sm btn-primary" style="flex: 1;" onclick="Categories.navigateTo('${cat.id}')">
                            Open <i class="fas fa-arrow-right" style="font-size: 0.68rem;"></i>
                        </button>
                        <button type="button" class="btn-icon" onclick="Categories.openEditorModal(null, '${cat.id}')" title="Add Subcategory">
                            <i class="fas fa-folder-plus"></i>
                        </button>
                        <button type="button" class="btn-icon" onclick="Categories.openEditorModal('${cat.id}')" title="Edit Category">
                            <i class="fas fa-pen"></i>
                        </button>
                        <button type="button" class="btn-icon" onclick="Categories.handleDeleteCategory('${cat.id}')" title="Delete Category">
                            <i class="fas fa-trash-alt"></i>
                        </button>
                    </div>
                </div>
            `;
        }).join('');
    },

    renderCategoryProducts() {
        const section = document.getElementById('categories-products-section');
        const tbody = document.getElementById('categories-products-tbody');
        const titleEl = document.getElementById('categories-products-title');
        if (!section || !tbody) return;

        if (!this.currentParentId) {
            section.style.display = 'none';
            return;
        }

        section.style.display = 'block';
        const activeNode = Store.getAllCategoryNodes().find(n => n.id === this.currentParentId);
        const products = Store.getProductsInCategory(this.currentParentId, true);

        if (titleEl) {
            titleEl.textContent = activeNode
                ? `Products in "${activeNode.path}" (${products.length})`
                : `Products (${products.length})`;
        }

        if (products.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--text-muted); padding: 2rem;">No products assigned to this category yet. Click "+ Add Product Here" or "Assign Existing Products".</td></tr>`;
            return;
        }

        const allowedCost = window.isCostPriceAllowed && window.isCostPriceAllowed();

        tbody.innerHTML = products.map(p => {
            const titleText = p.baseName || p.name;
            const tags = [
                p.grade ? `<span class="badge badge-solid" style="font-size: 0.66rem;">${UI.escapeHtml(p.grade)}</span>` : '',
                p.color ? `<span class="badge" style="font-size: 0.66rem;">${UI.escapeHtml(p.color)}</span>` : '',
                p.design ? `<span class="badge" style="font-size: 0.66rem;">${UI.escapeHtml(p.design)}</span>` : '',
                p.model ? `<span class="badge" style="font-size: 0.66rem;">${UI.escapeHtml(p.model)}</span>` : ''
            ].filter(Boolean).join(' ');

            const imgHtml = p.image
                ? `<img src="${UI.escapeHtml(p.image)}" alt="" style="width: 38px; height: 38px; border-radius: 6px; object-fit: cover; border: 1px solid var(--border-color);" onerror="this.style.display='none';">`
                : `<div style="width: 38px; height: 38px; border-radius: 6px; background: var(--bg-subtle); border: 1px solid var(--border-color); display: flex; align-items: center; justify-content: center;"><i class="fas fa-mobile-screen-button" style="color: var(--text-muted);"></i></div>`;

            return `
                <tr>
                    <td>
                        <div style="display: flex; align-items: center; gap: 0.65rem;">
                            ${imgHtml}
                            <div>
                                <div style="font-weight: 700;">${UI.escapeHtml(titleText)}</div>
                                ${tags ? `<div style="display: flex; gap: 0.25rem; flex-wrap: wrap; margin-top: 2px;">${tags}</div>` : ''}
                            </div>
                        </div>
                    </td>
                    <td><span class="badge">${UI.escapeHtml(p.type || '-')}</span></td>
                    <td class="font-mono" style="font-size: 0.78rem;">${UI.escapeHtml(p.barcode || p.model_code || '-')}</td>
                    <td><span class="badge ${Number(p.quantity) <= 0 ? 'badge-solid' : ''}">${p.quantity} units</span></td>
                    <td style="text-align: right; font-weight: 700;" data-numeric="true">${UI.formatCurrency(p.price)}</td>
                    <td style="text-align: right;" data-numeric="true">${allowedCost ? UI.formatCurrency(p.costPrice) : '••••'}</td>
                    <td style="text-align: right; white-space: nowrap;">
                        <button type="button" class="btn-icon" onclick="window.showBarcodeById('${p.id}')" title="Print / View Barcode">
                            <i class="fas fa-barcode"></i>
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

    openEditorModal(categoryId = null, presetParentId = undefined) {
        const form = document.getElementById('category-editor-form');
        if (!form) return;
        form.reset();

        const titleEl = document.getElementById('category-editor-title');
        const parentSelect = document.getElementById('cat-editor-parent');
        const nodes = Store.getAllCategoryNodes();

        // Populate parent dropdown (excluding self & descendants when editing)
        const excluded = categoryId ? Store.getDescendantCategoryIds(categoryId) : new Set();
        if (parentSelect) {
            parentSelect.innerHTML = `<option value="">— Top-Level Category (No Parent) —</option>` +
                nodes
                    .filter(n => !excluded.has(n.id))
                    .map(n => `<option value="${n.id}">${UI.escapeHtml(n.path)}</option>`)
                    .join('');
        }

        if (categoryId) {
            const cat = nodes.find(n => n.id === categoryId);
            if (!cat) return;
            if (titleEl) titleEl.textContent = 'Edit Category';
            form.elements['id'].value = cat.id;
            form.elements['name'].value = cat.name;
            form.elements['parentId'].value = cat.parent_id || '';
            form.elements['description'].value = cat.description || '';
            form.elements['isAccessory'].value = cat.is_accessory ? 'true' : 'false';
        } else {
            if (titleEl) titleEl.textContent = (presetParentId || this.currentParentId) ? 'Create Subcategory' : 'Create Category';
            form.elements['id'].value = '';
            const defaultParent = presetParentId !== undefined ? presetParentId : this.currentParentId;
            form.elements['parentId'].value = defaultParent || '';
            form.elements['isAccessory'].value = 'false';
        }

        UI.showModal('category-editor-modal');
    },

    async handleSaveCategory(form) {
        const submitBtn = form.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;

        try {
            const fd = new FormData(form);
            const id = String(fd.get('id') || '').trim();
            const name = String(fd.get('name') || '').trim();
            const parentId = String(fd.get('parentId') || '').trim() || null;
            const description = String(fd.get('description') || '').trim();
            const isAccessory = fd.get('isAccessory') === 'true';
            const imageFile = fd.get('image');
            const compressedImage = (imageFile && imageFile.size > 0 && window.Inventory)
                ? await Inventory.compressImage(imageFile)
                : undefined;

            if (id) {
                await Store.updateCategory(id, {
                    name,
                    parent_id: parentId,
                    description,
                    image_url: compressedImage,
                    is_accessory: isAccessory
                });
                UI.showToast(`Category "${name}" updated.`, 'success');
            } else {
                await Store.createCategory({
                    name,
                    parent_id: parentId,
                    description,
                    image_url: compressedImage || '',
                    is_accessory: isAccessory
                });
                UI.showToast(`Category "${name}" created.`, 'success');
            }

            UI.hideModal('category-editor-modal');
            this.render();
        } catch (err) {
            UI.showToast(err.message || 'Failed to save category.', 'error');
        } finally {
            if (submitBtn) submitBtn.disabled = false;
        }
    },

    async handleDeleteCategory(categoryId) {
        const node = Store.getAllCategoryNodes().find(n => n.id === categoryId);
        if (!node) return;
        const msg = `Delete category "${node.name}"?${node.childrenIds.length > 0 ? ' Its subcategories will move up one level.' : ''}${node.directProductCount > 0 ? ` ${node.directProductCount} product(s) will remain preserved.` : ''}`;
        if (!confirm(msg)) return;

        try {
            await Store.deleteCategory(categoryId);
            if (this.currentParentId === categoryId) {
                this.currentParentId = node.parent_id || null;
            }
            this.render();
            UI.showToast(`Category "${node.name}" deleted.`, 'success');
        } catch (err) {
            UI.showToast(err.message || 'Failed to delete category.', 'error');
        }
    },

    openAddProductInCurrentCategory() {
        const node = Store.getAllCategoryNodes().find(n => n.id === this.currentParentId);
        if (window.Inventory) {
            Inventory.openAddModal('mobile', node ? node.id : '');
        }
    },

    openAssignProductsModal() {
        if (!this.currentParentId) return;
        const node = Store.getAllCategoryNodes().find(n => n.id === this.currentParentId);
        if (!node) return;

        const titleEl = document.getElementById('assign-products-target-name');
        if (titleEl) titleEl.textContent = node.path;

        const listEl = document.getElementById('assign-products-checklist');
        if (!listEl) return;

        const products = Store.getFilteredAllProducts().sort((a, b) => String(a.name).localeCompare(String(b.name)));
        if (products.length === 0) {
            listEl.innerHTML = '<div class="empty-state">No products available to assign.</div>';
        } else {
            listEl.innerHTML = products.map(p => {
                const already = p.category_id === node.id;
                return `
                    <label class="assign-product-row">
                        <input type="checkbox" name="productIds" value="${p.id}" ${already ? 'checked disabled' : ''}>
                        <div style="flex: 1; min-width: 0;">
                            <div style="font-weight: 600; font-size: 0.84rem;">${UI.escapeHtml(p.name)}</div>
                            <div style="font-size: 0.72rem; color: var(--text-muted);">Current: ${UI.escapeHtml(p.type || 'Uncategorized')} &middot; Stock: ${p.quantity}</div>
                        </div>
                        ${already ? '<span class="badge badge-solid" style="font-size: 0.65rem;">Assigned</span>' : ''}
                    </label>
                `;
            }).join('');
        }

        UI.showModal('assign-products-modal');
    },

    async handleAssignProducts(form) {
        if (!this.currentParentId) return;
        const checked = [...form.querySelectorAll('input[name="productIds"]:checked:not(:disabled)')].map(el => el.value);
        if (checked.length === 0) {
            UI.showToast('Select at least one product to assign.', 'error');
            return;
        }

        try {
            await Store.assignProductsToCategory(checked, this.currentParentId);
            UI.hideModal('assign-products-modal');
            this.render();
            UI.showToast(`Assigned ${checked.length} product(s) to category.`, 'success');
        } catch (err) {
            UI.showToast(err.message || 'Failed to assign products.', 'error');
        }
    }
};

window.Categories = Categories;
