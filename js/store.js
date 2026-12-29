const Store = {
    cache: {
        inventory: [],
        accessories: [],
        sales: [],
        allSales: [],
        returns: [],
        expenses: [],
        shops: [],
        categories: [],
        profiles: []
    },
    isLoaded: false,
    hasProductVariantColumns: false,
    hasCategoryHierarchyColumns: false,
    CAT_META_KEY: 'ihm_cat_hierarchy_meta_v1',
    PROD_META_KEY: 'ihm_prod_variant_meta_v1',

    _loadMetaMap(key) {
        try {
            const raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : {};
        } catch (e) {
            return {};
        }
    },

    _saveMetaMap(key, map) {
        try {
            localStorage.setItem(key, JSON.stringify(map));
        } catch (e) {
            // Ignore storage quota errors
        }
    },

    ACCESSORY_KEYWORDS: [
        'accessor', 'cover', 'case', 'charger', 'adapter', 'cable',
        'handsfree', 'earbud', 'airpod', 'protector', 'glass',
        'power bank', 'powerbank', 'watch', 'holder', 'battery', 'speaker'
    ],

    GRADE_PRESETS: ['A-Class', 'B-Class', 'A+ Original', 'Original', 'Copy', 'Standard'],

    parseProductMeta(rawName, dbGrade = '', dbColor = '') {
        let name = String(rawName || '').trim();
        let grade = String(dbGrade || '').trim();
        let color = String(dbColor || '').trim();

        const bracketMatch = name.match(/\s*\[([^\]]+)\]\s*$/);
        if (bracketMatch) {
            const base = name.slice(0, bracketMatch.index).trim();
            const parts = bracketMatch[1].split(/\s*[·|]\s*/).map(s => s.trim()).filter(Boolean);
            if (!grade && !color) {
                if (parts.length >= 2) {
                    grade = parts[0];
                    color = parts.slice(1).join(' ');
                } else if (parts.length === 1) {
                    const p = parts[0];
                    if (/class|orig|copy|grade|standard|premium|silicon|matte|clear|leather|magsafe|a\+/i.test(p)) {
                        grade = p;
                    } else {
                        color = p;
                    }
                }
            }
            name = base || name;
        }

        const badgeParts = [grade, color].filter(Boolean);
        const displayName = badgeParts.length > 0 ? `${name} [${badgeParts.join(' · ')}]` : name;
        return { baseName: name, grade, color, displayName };
    },

    formatDbProductName(baseName, grade = '', color = '') {
        const cleanBase = String(baseName || '').trim().replace(/\s*\[[^\]]+\]\s*$/, '').trim();
        const g = String(grade || '').trim();
        const c = String(color || '').trim();
        if (this.hasProductVariantColumns) return cleanBase;
        const parts = [g, c].filter(Boolean);
        return parts.length > 0 ? `${cleanBase} [${parts.join(' · ')}]` : cleanBase;
    },

    isAccessoryCategory(categoryName, isAccessoryFlag = false) {
        if (isAccessoryFlag) return true;
        const lower = String(categoryName || '').toLowerCase();
        if (!lower) return false;
        if (lower.includes('mobile') || lower.includes('iphone') || lower.includes('android') || lower.includes('phone')) {
            return false;
        }
        return this.ACCESSORY_KEYWORDS.some(kw => lower.includes(kw));
    },

    _mapProduct(p) {
        if (p && (Object.prototype.hasOwnProperty.call(p, 'variant_grade') || Object.prototype.hasOwnProperty.call(p, 'variant_color'))) {
            this.hasProductVariantColumns = true;
        }
        const categoryName = p.category ? p.category.name : 'Uncategorized';
        const isAcc = this.isAccessoryCategory(categoryName, Boolean(p.category && p.category.is_accessory));
        const prodMetaMap = this._loadMetaMap(this.PROD_META_KEY);
        const localMeta = prodMetaMap[p.id] || {};
        const meta = this.parseProductMeta(p.name, p.variant_grade || localMeta.grade, p.variant_color || localMeta.color);
        return {
            id: p.id,
            name: meta.displayName,
            baseName: meta.baseName,
            grade: meta.grade,
            color: meta.color || p.color || '',
            design: String(p.variant_design || localMeta.design || '').trim(),
            model: String(p.variant_model || localMeta.model || '').trim(),
            size: '',
            type: categoryName,
            isAccessory: isAcc,
            price: Number(p.sale_price) || 0,
            costPrice: Number(p.cost_price) || 0,
            minSellingPrice: Number(p.min_selling_price) || 0,
            quantity: Number(p.quantity) || 0,
            lowStock: p.low_stock_threshold !== null && p.low_stock_threshold !== undefined ? Number(p.low_stock_threshold) : 5,
            shop: p.shop ? p.shop.name : 'Wholesale Shop',
            shop_id: p.shop_id,
            category_id: p.category_id,
            barcode: p.model_code || '',
            model_code: p.model_code || '',
            image: p.image_url || '',
            is_active: p.is_active !== false,
            created_at: p.created_at,
            updated_at: p.updated_at
        };
    },

    _mapSale(s) {
        const subtotal = Number(s.subtotal) || 0;
        const discount = Number(s.discount_amount) || 0;
        const finalAmount = s.final_amount !== null && s.final_amount !== undefined
            ? Number(s.final_amount)
            : Math.max(0, subtotal - discount);

        return {
            id: s.id,
            receiptNumber: s.receipt_number || null,
            displayId: s.receipt_number ? `INV-${String(s.receipt_number).padStart(4, '0')}` : String(s.id).substring(0, 8).toUpperCase(),
            timestamp: s.created_at,
            subtotal: subtotal,
            discount: discount,
            netTotal: finalAmount,
            total: finalAmount,
            paid: finalAmount,
            paymentMethod: s.payment_method || 'cash',
            status: s.status || 'completed',
            shop: s.shop ? s.shop.name : 'Wholesale Shop',
            shop_id: s.shop_id,
            customer_id: s.customer_id,
            customerName: s.customer ? s.customer.name : 'Walk-in',
            customerPhone: s.customer ? s.customer.phone : '',
            items: (s.items || []).map(i => {
                const finalUnit = i.unit_final_price !== null && i.unit_final_price !== undefined
                    ? Number(i.unit_final_price)
                    : (Number(i.unit_sale_price) || 0);
                const qty = Number(i.quantity) || 0;
                return {
                    sale_item_id: i.id,
                    id: i.product_id,
                    name: i.product ? i.product.name : 'Unknown Product',
                    barcode: i.product ? i.product.model_code : '',
                    price: finalUnit,
                    originalPrice: Number(i.unit_sale_price) || finalUnit,
                    costPrice: Number(i.unit_cost_price) || 0,
                    minSellingPrice: Number(i.unit_min_price) || 0,
                    quantity: qty,
                    subtotal: i.line_total !== null && i.line_total !== undefined ? Number(i.line_total) : (finalUnit * qty)
                };
            })
        };
    },

    _applyProductsAndSales(products, sales) {
        const mappedProducts = (products || []).map(p => this._mapProduct(p));
        this.cache.inventory = mappedProducts.filter(p => !p.isAccessory);
        this.cache.accessories = mappedProducts.filter(p => p.isAccessory);

        const mappedSales = (sales || []).map(s => this._mapSale(s));
        this.cache.allSales = mappedSales;
        this.cache.sales = mappedSales.filter(s => s.status !== 'voided' && s.status !== 'returned');

        this.updateDiagnostics();
    },

    // Authoritative Gross & Net Profit calculation accounting for discounts, returns, historical cost snapshots, and expenses
    calculateFinancials(salesList = []) {
        const allProductsIncludingDeleted = [...(this.cache.inventory || []), ...(this.cache.accessories || [])];
        const productById = new Map(allProductsIncludingDeleted.map(p => [p.id, p]));
        const returnsList = this.cache.returns || [];

        const saleIds = new Set((salesList || []).map(s => s.id));
        const relevantReturns = returnsList.filter(r => saleIds.has(r.sale_id));

        const returnedQtyBySaleItem = {};
        let totalRefunds = 0;
        relevantReturns.forEach(r => {
            totalRefunds += Number(r.refund_amount || 0);
            if (r.sale_item_id) {
                returnedQtyBySaleItem[r.sale_item_id] = (returnedQtyBySaleItem[r.sale_item_id] || 0) + Number(r.quantity || 0);
            }
        });

        let grossSales = 0;
        let totalDiscounts = 0;
        let rawNetSales = 0;
        let totalCost = 0;
        let netUnits = 0;

        (salesList || []).forEach(sale => {
            if (!sale || sale.status === 'voided' || sale.status === 'returned') return;
            const sub = Number(sale.subtotal || sale.total || 0);
            const disc = Number(sale.discount || 0);
            const net = Number(sale.netTotal !== undefined ? sale.netTotal : (sale.total || Math.max(0, sub - disc)));

            grossSales += sub;
            totalDiscounts += disc;
            rawNetSales += net;

            (sale.items || []).forEach(item => {
                const soldQty = Number(item.quantity || 0);
                const retQty = item.sale_item_id ? (returnedQtyBySaleItem[item.sale_item_id] || 0) : 0;
                const effectiveQty = Math.max(0, soldQty - retQty);
                netUnits += effectiveQty;

                // Preserve historical cost snapshot; only fall back to product cost if snapshot was 0/missing
                let unitCost = Number(item.costPrice);
                if (!Number.isFinite(unitCost) || unitCost <= 0) {
                    const fallbackProd = productById.get(item.id);
                    if (fallbackProd && Number(fallbackProd.costPrice) > 0) {
                        unitCost = Number(fallbackProd.costPrice);
                    } else {
                        unitCost = 0;
                    }
                }
                totalCost += (unitCost * effectiveQty);
            });
        });

        const netRevenue = Math.max(0, rawNetSales - totalRefunds);
        const grossProfit = netRevenue - totalCost;
        const grossMargin = netRevenue > 0 ? (grossProfit / netRevenue) * 100 : 0;

        // Calculate recorded expenses & paid payroll for the active branch
        const activeShop = localStorage.getItem('active_shop') || 'All Shops';
        const shopExpenses = (this.cache.expenses || [])
            .filter(e => activeShop === 'All Shops' || !e.shop || e.shop === activeShop)
            .reduce((sum, e) => sum + Number(e.amount || 0), 0);

        const payrollExpenses = (window.Employees && window.Employees.cache?.payroll)
            ? window.Employees.cache.payroll
                .filter(p => p.payment_status === 'paid' && (activeShop === 'All Shops' || !p.shop || p.shop === activeShop))
                .reduce((sum, p) => sum + Number(p.net_payable || 0), 0)
            : 0;

        const totalExpenses = shopExpenses + payrollExpenses;
        const netProfit = grossProfit - totalExpenses;
        const netMargin = netRevenue > 0 ? (netProfit / netRevenue) * 100 : 0;

        return {
            grossSales,
            totalDiscounts,
            totalRefunds,
            netRevenue,
            totalCost,
            grossProfit,
            grossMargin,
            totalExpenses,
            netProfit,
            netMargin,
            netUnits
        };
    },

    updateDiagnostics() {
        const activeCount = this.getAllProducts().length;
        const salesCount = this.cache.sales.length;

        const prodEl = document.getElementById('diag-prod-count');
        const salesEl = document.getElementById('diag-acc-count');
        if (prodEl) prodEl.textContent = activeCount;
        if (salesEl) salesEl.textContent = salesCount;

        const summaryEl = document.getElementById('settings-record-summary');
        if (summaryEl) {
            summaryEl.textContent = `${activeCount} Products · ${salesCount} Sales · ${this.cache.shops.length} Branches`;
        }
    },

    async hydrateFromLocalDB() {
        if (!window.LocalDB) return;
        try {
            await LocalDB.init();
            const [shops, categories, products, sales, returnsData, expenses] = await Promise.all([
                LocalDB.getAll('shops'),
                LocalDB.getAll('categories'),
                LocalDB.getAll('products'),
                LocalDB.getAll('sales'),
                LocalDB.getAll('returns'),
                LocalDB.getAll('expenses')
            ]);

            if (shops.length > 0) this.cache.shops = shops;
            if (categories.length > 0) {
                this.cache.categories = categories;
                if (Object.prototype.hasOwnProperty.call(categories[0], 'parent_id')) {
                    this.hasCategoryHierarchyColumns = true;
                }
            }
            if (products.length > 0) {
                this.cache.inventory = products.filter(p => !p.isAccessory);
                this.cache.accessories = products.filter(p => p.isAccessory);
            }
            if (sales.length > 0) {
                const sorted = [...sales].sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
                this.cache.allSales = sorted;
                this.cache.sales = sorted.filter(s => s.status !== 'voided' && s.status !== 'returned');
            }
            if (returnsData.length > 0) this.cache.returns = returnsData;
            if (expenses.length > 0) this.cache.expenses = expenses;

            this.updateDiagnostics();
            window.dispatchEvent(new CustomEvent('inventoryUpdate'));
        } catch (e) {
            console.warn('LocalDB hydrate notice:', e.message);
        }
    },

    async init() {
        // 1. Always hydrate instantly from durable LocalDB first (0ms offline startup)
        await this.hydrateFromLocalDB();

        // 2. If online and authenticated, pull fresh cloud state into LocalDB
        await this.pullFromCloud();
        this.isLoaded = true;
        this.setupRealtime();
    },

    async pullFromCloud() {
        try {
            if (!window.supabaseClient || !navigator.onLine) {
                return;
            }

            const [
                { data: shops, error: shopsErr },
                { data: categories, error: catErr },
                { data: products, error: prodErr },
                { data: sales, error: salesErr },
                { data: returnsData },
                { data: profiles }
            ] = await Promise.all([
                window.supabaseClient.from('shops').select('*').order('name'),
                window.supabaseClient.from('categories').select('*').order('name'),
                window.supabaseClient.from('products').select(`
                    *,
                    category:categories(name, is_accessory),
                    shop:shops(name)
                `).order('created_at', { ascending: false }),
                window.supabaseClient.from('sales').select(`
                    *,
                    shop:shops(name),
                    customer:customers(name, phone),
                    items:sale_items(
                        *,
                        product:products(name, model_code)
                    )
                `).order('created_at', { ascending: false }).limit(1000),
                window.supabaseClient.from('returns').select('*').order('created_at', { ascending: false }).limit(500),
                window.supabaseClient.from('profiles').select('id, full_name, email, role, shop_id, is_active')
            ]);

            if (shopsErr) console.error('Supabase shops fetch error:', shopsErr);
            if (catErr) console.error('Supabase categories fetch error:', catErr);
            if (prodErr) console.error('Supabase products fetch error:', prodErr);
            if (salesErr) console.error('Supabase sales fetch error:', salesErr);

            // Detect if hierarchy columns exist on categories table
            if (categories && categories.length > 0 && Object.prototype.hasOwnProperty.call(categories[0], 'parent_id')) {
                this.hasCategoryHierarchyColumns = true;
            }

            // Optional expenses fetch (non-blocking if table not migrated yet)
            let mappedExpenses = this.cache.expenses || [];
            try {
                const { data: expData, error: expErr } = await window.supabaseClient.from('expenses').select('*').limit(500);
                if (!expErr && Array.isArray(expData)) {
                    mappedExpenses = expData.map(e => ({
                        ...e,
                        shop: (shops || []).find(s => s.id === e.shop_id)?.name || 'Wholesale Shop'
                    }));
                }
            } catch (e) {
                console.warn('Expenses fetch skipped:', e.message);
            }

            // Merge cloud data into LocalDB while preserving any unsynced local offline records
            const pendingQueue = window.LocalDB ? await LocalDB.getAll('sync_queue') : [];
            const pendingIds = new Set(pendingQueue.map(q => q.payload?.id || q.payload?.saleHeader?.id).filter(Boolean));

            const mappedProducts = (products || []).map(p => this._mapProduct(p));
            const mappedSales = (sales || []).map(s => this._mapSale(s));

            if (window.LocalDB) {
                if (shops && shops.length > 0) await LocalDB.replaceStorePreservingPending('shops', shops, pendingIds);
                if (categories) await LocalDB.replaceStorePreservingPending('categories', categories, pendingIds);
                if (products) {
                    const mergedProds = await LocalDB.replaceStorePreservingPending('products', mappedProducts, pendingIds);
                    this.cache.inventory = mergedProds.filter(p => !p.isAccessory);
                    this.cache.accessories = mergedProds.filter(p => p.isAccessory);
                }
                if (sales) {
                    const mergedSales = await LocalDB.replaceStorePreservingPending('sales', mappedSales, pendingIds);
                    mergedSales.sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
                    this.cache.allSales = mergedSales;
                    this.cache.sales = mergedSales.filter(s => s.status !== 'voided' && s.status !== 'returned');
                }
                if (returnsData) await LocalDB.replaceStorePreservingPending('returns', returnsData, pendingIds);
                if (mappedExpenses.length > 0) await LocalDB.replaceStorePreservingPending('expenses', mappedExpenses, pendingIds);
            } else {
                this._applyProductsAndSales(products, sales);
            }

            if (shops && shops.length > 0) this.cache.shops = shops;
            if (categories) this.cache.categories = categories;
            if (returnsData) this.cache.returns = returnsData;
            this.cache.expenses = mappedExpenses;
            if (profiles) this.cache.profiles = profiles;
            this.updateDiagnostics();
        } catch (e) {
            console.warn('Cloud pull notice (continuing with LocalDB):', e.message);
        } finally {
            window.dispatchEvent(new CustomEvent('inventoryUpdate'));
        }
    },

    setupRealtime() {
        if (this._realtimeInitialized || !window.supabaseClient || typeof window.supabaseClient.channel !== 'function') return;
        if (typeof navigator !== 'undefined' && !navigator.onLine) return;
        this._realtimeInitialized = true;

        const debouncedReInit = window.UI && window.UI.debounce
            ? window.UI.debounce(() => this.silentReInit(), 500)
            : () => {
                clearTimeout(this._reinitTimeout);
                this._reinitTimeout = setTimeout(() => this.silentReInit(), 500);
            };

        try {
            window.supabaseClient
                .channel('public:ihm_sync')
                .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => debouncedReInit())
                .on('postgres_changes', { event: '*', schema: 'public', table: 'sales' }, () => debouncedReInit())
                .on('postgres_changes', { event: '*', schema: 'public', table: 'categories' }, () => debouncedReInit())
                .subscribe();
        } catch (e) {
            this._realtimeInitialized = false;
            console.warn('Realtime subscription notice:', e.message);
        }
    },

    async silentReInit() {
        await this.pullFromCloud();
    },

    getData() {
        return {
            inventory: this.cache.inventory,
            accessories: this.cache.accessories,
            sales: this.cache.sales,
            returns: this.cache.returns,
            deletedIds: [],
            deletedSaleIds: []
        };
    },

    saveData() {
        // Supabase is the single source of truth
    },

    getAllProducts() {
        return [...this.cache.inventory, ...this.cache.accessories]
            .filter(p => p && p.is_active !== false && !String(p.name || '').startsWith('[DELETED]'));
    },

    getFilteredAllProducts() {
        const activeShop = localStorage.getItem('active_shop') || 'All Shops';
        const active = this.getAllProducts();
        if (activeShop === 'All Shops') return active;
        return active.filter(item => !item.shop || item.shop === activeShop);
    },

    getInventory() {
        return this.cache.inventory.filter(p => p && p.is_active !== false && !String(p.name || '').startsWith('[DELETED]'));
    },

    getFilteredInventory() {
        const activeShop = localStorage.getItem('active_shop') || 'All Shops';
        const active = this.getInventory();
        if (activeShop === 'All Shops') return active;
        return active.filter(item => !item.shop || item.shop === activeShop);
    },

    getAccessories() {
        return this.cache.accessories.filter(a => a && a.is_active !== false && !String(a.name || '').startsWith('[DELETED]'));
    },

    getFilteredAccessories() {
        const activeShop = localStorage.getItem('active_shop') || 'All Shops';
        const active = this.getAccessories();
        if (activeShop === 'All Shops') return active;
        return active.filter(item => !item.shop || item.shop === activeShop);
    },

    getSales() {
        return this.cache.sales;
    },

    getAllSalesIncludingVoided() {
        return this.cache.allSales;
    },

    getFilteredSales() {
        const activeShop = localStorage.getItem('active_shop') || 'All Shops';
        if (activeShop === 'All Shops') return this.cache.sales;
        return this.cache.sales.filter(sale => sale.shop === activeShop);
    },

    getFilteredAllSales() {
        const activeShop = localStorage.getItem('active_shop') || 'All Shops';
        if (activeShop === 'All Shops') return this.cache.allSales;
        return this.cache.allSales.filter(sale => sale.shop === activeShop);
    },

    // Zero hardcoded categories — strictly driven by Supabase categories table
    getCategories() {
        const dbNames = (this.cache.categories || []).map(c => c.name).filter(Boolean);
        return [...new Set(dbNames)].sort((a, b) => a.localeCompare(b));
    },

    getAllCategoryNodes() {
        const metaMap = this._loadMetaMap(this.CAT_META_KEY);
        const rawCats = this.cache.categories || [];
        const products = this.getFilteredAllProducts();

        const nodesById = new Map();
        rawCats.forEach(c => {
            if (!c || !c.id) return;
            const localMeta = metaMap[c.id] || {};
            const parentId = this.hasCategoryHierarchyColumns ? (c.parent_id || null) : (localMeta.parent_id || null);
            nodesById.set(c.id, {
                id: c.id,
                name: c.name || 'Unnamed',
                parent_id: parentId,
                description: this.hasCategoryHierarchyColumns ? (c.description || '') : (localMeta.description || ''),
                image_url: this.hasCategoryHierarchyColumns ? (c.image_url || '') : (localMeta.image_url || ''),
                is_accessory: Boolean(c.is_accessory),
                inDb: true,
                childrenIds: [],
                directProductCount: 0,
                directStock: 0,
                totalProductCount: 0,
                totalStock: 0,
                path: c.name || 'Unnamed',
                depth: 0
            });
        });

        // Validate parent_id references & link children
        nodesById.forEach(node => {
            if (node.parent_id && (!nodesById.has(node.parent_id) || node.parent_id === node.id)) {
                node.parent_id = null;
            }
            if (node.parent_id) {
                nodesById.get(node.parent_id).childrenIds.push(node.id);
            }
        });

        // Compute direct product counts & stock
        products.forEach(p => {
            let targetNode = p.category_id ? nodesById.get(p.category_id) : null;
            if (!targetNode && p.type) {
                for (const n of nodesById.values()) {
                    if (n.name.toLowerCase() === String(p.type).toLowerCase()) {
                        targetNode = n;
                        break;
                    }
                }
            }
            if (targetNode) {
                targetNode.directProductCount += 1;
                targetNode.directStock += (Number(p.quantity) || 0);
            }
        });

        // Compute breadcrumbs, depths & recursive totals safely (cycle-guarded)
        const computePath = (node) => {
            const chain = [];
            const seen = new Set();
            let cur = node;
            while (cur && !seen.has(cur.id)) {
                seen.add(cur.id);
                chain.unshift(cur.name);
                cur = cur.parent_id ? nodesById.get(cur.parent_id) : null;
            }
            node.depth = Math.max(0, chain.length - 1);
            node.path = chain.join(' → ');
        };

        const computeTotals = (node, visited = new Set()) => {
            if (visited.has(node.id)) return { count: 0, stock: 0 };
            visited.add(node.id);
            let count = node.directProductCount;
            let stock = node.directStock;
            node.childrenIds.forEach(cid => {
                const child = nodesById.get(cid);
                if (child) {
                    const res = computeTotals(child, new Set(visited));
                    count += res.count;
                    stock += res.stock;
                }
            });
            node.totalProductCount = count;
            node.totalStock = stock;
            return { count, stock };
        };

        nodesById.forEach(node => {
            computePath(node);
            computeTotals(node);
        });

        return Array.from(nodesById.values()).sort((a, b) => a.path.localeCompare(b.path));
    },

    getChildCategories(parentId = null) {
        const nodes = this.getAllCategoryNodes();
        return nodes
            .filter(n => (parentId ? n.parent_id === parentId : !n.parent_id))
            .sort((a, b) => a.name.localeCompare(b.name));
    },

    getCategoryBreadcrumb(categoryId) {
        if (!categoryId) return [];
        const nodesById = new Map(this.getAllCategoryNodes().map(n => [n.id, n]));
        const trail = [];
        const seen = new Set();
        let cur = nodesById.get(categoryId);
        while (cur && !seen.has(cur.id)) {
            seen.add(cur.id);
            trail.unshift({ id: cur.id, name: cur.name });
            cur = cur.parent_id ? nodesById.get(cur.parent_id) : null;
        }
        return trail;
    },

    getDescendantCategoryIds(categoryId) {
        const ids = new Set();
        if (!categoryId) return ids;
        const nodesById = new Map(this.getAllCategoryNodes().map(n => [n.id, n]));
        const walk = (id) => {
            if (!id || ids.has(id)) return;
            ids.add(id);
            const node = nodesById.get(id);
            if (node && node.childrenIds) {
                node.childrenIds.forEach(walk);
            }
        };
        walk(categoryId);
        return ids;
    },

    getProductsInCategory(categoryId, includeSubcategories = true) {
        const products = this.getFilteredAllProducts();
        if (!categoryId || categoryId === 'All') return products;
        const validIds = includeSubcategories ? this.getDescendantCategoryIds(categoryId) : new Set([categoryId]);
        const nodesById = new Map(this.getAllCategoryNodes().map(n => [n.id, n]));
        const validNames = new Set([...validIds].map(id => (nodesById.get(id)?.name || '').toLowerCase()).filter(Boolean));
        return products.filter(p =>
            (p.category_id && validIds.has(p.category_id)) ||
            (!p.category_id && validNames.has(String(p.type || '').toLowerCase()))
        );
    },

    getCategoryObjects() {
        return this.getAllCategoryNodes().map(n => ({
            ...n,
            count: n.totalProductCount
        }));
    },

    async createCategory({ name, parent_id = null, description = '', image_url = '', is_accessory = false }) {
        const cleanName = String(name || '').trim();
        if (!cleanName) throw new Error('Category name is required.');

        const siblings = this.getChildCategories(parent_id || null);
        if (siblings.some(s => s.name.toLowerCase() === cleanName.toLowerCase())) {
            throw new Error(`A category named "${cleanName}" already exists here.`);
        }

        const newId = crypto.randomUUID();
        const dbRow = {
            id: newId,
            name: cleanName,
            is_accessory: Boolean(is_accessory)
        };
        if (this.hasCategoryHierarchyColumns) {
            dbRow.parent_id = parent_id || null;
            dbRow.description = String(description || '').trim();
            dbRow.image_url = image_url || '';
        }

        const metaMap = this._loadMetaMap(this.CAT_META_KEY);
        metaMap[newId] = {
            parent_id: parent_id || null,
            description: String(description || '').trim(),
            image_url: image_url || ''
        };
        this._saveMetaMap(this.CAT_META_KEY, metaMap);

        const fullCat = { ...dbRow, ...metaMap[newId] };
        const isOnline = typeof navigator !== 'undefined' && navigator.onLine && window.supabaseClient;
        if (isOnline) {
            const { error } = await window.supabaseClient.from('categories').insert(dbRow);
            if (error) {
                if (window.SyncEngine && SyncEngine.isNetworkError(error)) {
                    fullCat._local_pending = true;
                    if (window.LocalDB) await LocalDB.put('categories', fullCat);
                    await SyncEngine.enqueue('category', 'insert', { id: newId, dbPayload: dbRow }, `category:insert:${newId}`);
                } else {
                    throw new Error(error.message || 'Failed to create category in Supabase.');
                }
            } else if (window.LocalDB) {
                await LocalDB.put('categories', { ...fullCat, _local_pending: false });
            }
        } else {
            fullCat._local_pending = true;
            if (window.LocalDB) await LocalDB.put('categories', fullCat);
            if (window.SyncEngine) {
                await SyncEngine.enqueue('category', 'insert', { id: newId, dbPayload: dbRow }, `category:insert:${newId}`);
            }
        }

        this.cache.categories.push(fullCat);
        window.dispatchEvent(new CustomEvent('inventoryUpdate'));
        return this.getAllCategoryNodes().find(n => n.id === newId);
    },

    async updateCategory(categoryId, { name, parent_id = null, description = '', image_url = undefined, is_accessory = false }) {
        const cleanName = String(name || '').trim();
        if (!cleanName) throw new Error('Category name is required.');

        // Guard against circular hierarchy (cannot move category under itself or its own descendant)
        if (parent_id) {
            const descendants = this.getDescendantCategoryIds(categoryId);
            if (descendants.has(parent_id)) {
                throw new Error('Cannot set a category as a subcategory of itself or its own child.');
            }
        }

        const existing = (this.cache.categories || []).find(c => c.id === categoryId);
        if (!existing) throw new Error('Category not found.');

        const metaMap = this._loadMetaMap(this.CAT_META_KEY);
        const prevMeta = metaMap[categoryId] || {};
        const finalImg = image_url !== undefined ? image_url : (existing.image_url || prevMeta.image_url || '');

        const updatePayload = {
            name: cleanName,
            is_accessory: Boolean(is_accessory)
        };
        if (this.hasCategoryHierarchyColumns) {
            updatePayload.parent_id = parent_id || null;
            updatePayload.description = String(description || '').trim();
            updatePayload.image_url = finalImg;
        }

        metaMap[categoryId] = {
            parent_id: parent_id || null,
            description: String(description || '').trim(),
            image_url: finalImg
        };
        this._saveMetaMap(this.CAT_META_KEY, metaMap);

        Object.assign(existing, updatePayload, metaMap[categoryId]);
        const isOnline = typeof navigator !== 'undefined' && navigator.onLine && window.supabaseClient;
        if (isOnline) {
            const { error } = await window.supabaseClient
                .from('categories')
                .update(updatePayload)
                .eq('id', categoryId);

            if (error) {
                if (window.SyncEngine && SyncEngine.isNetworkError(error)) {
                    existing._local_pending = true;
                    if (window.LocalDB) await LocalDB.put('categories', existing);
                    await SyncEngine.enqueue('category', 'update', { id: categoryId, dbPayload: updatePayload }, `category:update:${categoryId}:${Date.now()}`);
                } else {
                    throw new Error(error.message || 'Failed to update category.');
                }
            } else if (window.LocalDB) {
                await LocalDB.put('categories', { ...existing, _local_pending: false });
            }
        } else {
            existing._local_pending = true;
            if (window.LocalDB) await LocalDB.put('categories', existing);
            if (window.SyncEngine) {
                await SyncEngine.enqueue('category', 'update', { id: categoryId, dbPayload: updatePayload }, `category:update:${categoryId}:${Date.now()}`);
            }
        }
        // Update product display category names in cache
        [...this.cache.inventory, ...this.cache.accessories].forEach(p => {
            if (p.category_id === categoryId) p.type = cleanName;
        });
        window.dispatchEvent(new CustomEvent('inventoryUpdate'));
    },

    async addCategory(name, isAccessory = false, parentId = null) {
        return this.createCategory({ name, is_accessory: isAccessory, parent_id: parentId });
    },

    async deleteCategory(categoryId) {
        if (!categoryId) return;
        const nodes = this.getAllCategoryNodes();
        const target = nodes.find(n => n.id === categoryId);
        const parentId = target ? target.parent_id : null;

        // Re-parent direct children to target's parent so subcategories are never orphaned
        const children = nodes.filter(n => n.parent_id === categoryId);
        const metaMap = this._loadMetaMap(this.CAT_META_KEY);
        const isOnline = typeof navigator !== 'undefined' && navigator.onLine && window.supabaseClient;
        for (const child of children) {
            if (this.hasCategoryHierarchyColumns && isOnline) {
                await window.supabaseClient.from('categories').update({ parent_id: parentId || null }).eq('id', child.id);
            }
            metaMap[child.id] = { ...(metaMap[child.id] || {}), parent_id: parentId || null };
        }
        delete metaMap[categoryId];
        this._saveMetaMap(this.CAT_META_KEY, metaMap);

        if (isOnline) {
            const { error } = await window.supabaseClient.from('categories').delete().eq('id', categoryId);
            if (error) {
                if (window.SyncEngine && SyncEngine.isNetworkError(error)) {
                    await SyncEngine.enqueue('category', 'delete', { id: categoryId }, `category:delete:${categoryId}`);
                } else {
                    throw new Error(error.message || 'Failed to delete category.');
                }
            }
        } else if (window.SyncEngine) {
            await SyncEngine.enqueue('category', 'delete', { id: categoryId }, `category:delete:${categoryId}`);
        }
        if (window.LocalDB) await LocalDB.delete('categories', categoryId);
        this.cache.categories = (this.cache.categories || []).filter(c => c.id !== categoryId);
        window.dispatchEvent(new CustomEvent('inventoryUpdate'));
    },

    async assignProductsToCategory(productIds, categoryId) {
        if (!Array.isArray(productIds) || productIds.length === 0 || !categoryId) return;
        const cat = this.getAllCategoryNodes().find(n => n.id === categoryId);
        if (!cat) throw new Error('Target category not found.');

        const { error } = await window.supabaseClient
            .from('products')
            .update({ category_id: categoryId })
            .in('id', productIds);

        if (error) throw new Error(error.message || 'Failed to assign products to category.');

        [...this.cache.inventory, ...this.cache.accessories].forEach(p => {
            if (productIds.includes(p.id)) {
                p.category_id = categoryId;
                p.type = cat.name;
            }
        });
        window.dispatchEvent(new CustomEvent('inventoryUpdate'));
    },

    getReturns() {
        return this.cache.returns;
    },

    generateIdFromName() {
        return crypto.randomUUID();
    },

    normalizeVariantText(value) {
        return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
    },

    isSameVariant(a, b) {
        const codeA = this.normalizeVariantText(a.barcode || a.model_code);
        const codeB = this.normalizeVariantText(b.barcode || b.model_code);
        if (codeA && codeB && codeA === codeB && (a.shop || '') === (b.shop || '')) {
            return true;
        }
        return this.normalizeVariantText(a.name) === this.normalizeVariantText(b.name) &&
            this.normalizeVariantText(a.shop) === this.normalizeVariantText(b.shop) &&
            !codeB;
    },

    findMatchingVariant(items, target, excludeId = null) {
        return items.find(item =>
            item.id !== excludeId &&
            !String(item.name || '').startsWith('[DELETED]') &&
            this.isSameVariant(item, target)
        );
    },

    async getCurrentActorId(shopId = null) {
        try {
            const { data: userData } = await window.supabaseClient.auth.getUser();
            if (userData?.user?.id) return userData.user.id;
        } catch (e) {
            // Fall through to profile lookup
        }

        // Fallback to matching profile when shopkeeper GoTrue sign-in is unavailable
        const role = localStorage.getItem('user_role') || 'admin';
        if (role !== 'admin' && shopId) {
            const shopProfile = this.cache.profiles.find(p => p.shop_id === shopId && p.is_active !== false);
            if (shopProfile) return shopProfile.id;
        }
        const adminProfile = this.cache.profiles.find(p => p.role === 'admin' && p.is_active !== false);
        if (adminProfile) return adminProfile.id;
        return this.cache.profiles[0]?.id || null;
    },

    async _getOrCreateCategory(name, isAccessory) {
        const cleanName = String(name || 'Mobile Phones').trim();
        let cat = this.cache.categories.find(c => c.name.toLowerCase() === cleanName.toLowerCase());
        if (cat) return cat.id;

        const newCat = {
            id: crypto.randomUUID(),
            name: cleanName,
            is_accessory: Boolean(isAccessory)
        };
        const { error } = await window.supabaseClient.from('categories').insert(newCat);
        if (error) {
            // Re-check in case another client created it concurrently
            const { data: existing } = await window.supabaseClient
                .from('categories')
                .select('id, name, is_accessory')
                .ilike('name', cleanName)
                .limit(1);
            if (existing && existing[0]) {
                this.cache.categories.push(existing[0]);
                return existing[0].id;
            }
            throw error;
        }
        this.cache.categories.push(newCat);
        return newCat.id;
    },

    async _getShopIdByName(name) {
        const shop = this.cache.shops.find(s => s.name === name);
        if (shop) return shop.id;
        const defaultShop = this.cache.shops.find(s => s.name === 'Wholesale Shop') || this.cache.shops[0];
        return defaultShop ? defaultShop.id : null;
    },

    async addProduct(product) {
        const targetShop = product.shop && product.shop !== 'All Shops'
            ? product.shop
            : (localStorage.getItem('active_shop') && localStorage.getItem('active_shop') !== 'All Shops'
                ? localStorage.getItem('active_shop')
                : 'Wholesale Shop');

        const isAcc = this.isAccessoryCategory(product.type, false);
        const newId = crypto.randomUUID();
        const modelCode = String(product.barcode || product.model_code || '').trim() || newId.substring(0, 8).toUpperCase();

        // Check duplicate IMEI / model_code in same shop
        const allProducts = this.getAllProducts();
        const duplicateCode = allProducts.find(p =>
            p.shop === targetShop &&
            this.normalizeVariantText(p.barcode) === this.normalizeVariantText(modelCode)
        );
        if (duplicateCode) {
            throw new Error(`IMEI / SKU "${modelCode}" already exists in ${targetShop} (${duplicateCode.name}).`);
        }

        const salePrice = Number(product.price) || 0;
        const costPrice = Number(product.costPrice) || 0;
        let minPrice = product.minSellingPrice !== undefined && product.minSellingPrice !== ''
            ? Number(product.minSellingPrice)
            : Math.min(costPrice, salePrice);
        if (minPrice > salePrice) {
            throw new Error(`Minimum floor price (Rs. ${minPrice}) cannot exceed Retail Price (Rs. ${salePrice}).`);
        }

        const baseName = String(product.baseName || product.name || '').trim().replace(/\s*\[[^\]]+\]\s*$/, '').trim();
        const grade = String(product.grade || '').trim();
        const color = String(product.color || '').trim();
        const badgeParts = [grade, color].filter(Boolean);
        const displayName = badgeParts.length > 0 ? `${baseName} [${badgeParts.join(' · ')}]` : baseName;

        const item = {
            ...product,
            id: newId,
            name: displayName,
            baseName: baseName,
            grade: grade,
            color: color,
            shop: targetShop,
            isAccessory: isAcc,
            barcode: modelCode,
            model_code: modelCode,
            price: salePrice,
            costPrice: costPrice,
            minSellingPrice: Math.max(0, minPrice),
            quantity: Math.max(0, parseInt(product.quantity, 10) || 0),
            lowStock: Math.max(0, parseInt(product.lowStock, 10) || 5)
        };

        await this._asyncInsertProduct(item, isAcc);

        if (isAcc) {
            this.cache.accessories.unshift(item);
        } else {
            this.cache.inventory.unshift(item);
        }
        this.updateDiagnostics();
        window.dispatchEvent(new CustomEvent('inventoryUpdate'));
        return item;
    },

    async addAccessory(accessory) {
        return this.addProduct(accessory);
    },

    async _asyncInsertProduct(item, isAccessory) {
        const categoryId = item.category_id || await this._getOrCreateCategory(item.type || (isAccessory ? 'Accessories' : 'Mobile Phones'), isAccessory);
        const shopId = await this._getShopIdByName(item.shop);
        item.shop_id = shopId;
        item.category_id = categoryId;

        const payload = {
            id: item.id,
            shop_id: shopId,
            category_id: categoryId,
            model_code: item.model_code || item.barcode || item.id.substring(0, 8),
            name: this.formatDbProductName(item.baseName || item.name, item.grade, item.color),
            cost_price: item.costPrice,
            sale_price: item.price,
            min_selling_price: item.minSellingPrice,
            quantity: item.quantity,
            low_stock_threshold: item.lowStock,
            image_url: item.image || null,
            is_active: true
        };
        if (this.hasProductVariantColumns) {
            payload.variant_grade = item.grade || '';
            payload.variant_color = item.color || '';
            payload.variant_design = item.design || '';
            payload.variant_model = item.model || '';
        }

        const isOnline = navigator.onLine && window.supabaseClient;
        if (isOnline) {
            const { error } = await window.supabaseClient.from('products').insert(payload);
            if (error) {
                // Network failure fallback -> save locally & queue for auto-sync
                if (window.SyncEngine && SyncEngine.isNetworkError(error)) {
                    await this._saveProductLocallyAndQueue(item, 'insert', payload);
                    return;
                }
                console.error('Error inserting product into Supabase:', error);
                throw new Error(error.message || 'Failed to save product to Supabase.');
            }
            if (window.LocalDB) await LocalDB.put('products', { ...item, _local_pending: false });
        } else {
            await this._saveProductLocallyAndQueue(item, 'insert', payload);
        }

        const prodMetaMap = this._loadMetaMap(this.PROD_META_KEY);
        prodMetaMap[item.id] = {
            grade: item.grade || '',
            color: item.color || '',
            design: item.design || '',
            model: item.model || ''
        };
        this._saveMetaMap(this.PROD_META_KEY, prodMetaMap);
    },

    async _saveProductLocallyAndQueue(item, operation, dbPayload, baseUpdatedAt = null) {
        item._local_pending = true;
        if (window.LocalDB) await LocalDB.put('products', item);
        if (window.SyncEngine) {
            await SyncEngine.enqueue('product', operation, {
                id: item.id,
                dbPayload,
                base_updated_at: baseUpdatedAt
            }, `product:${operation}:${item.id}:${Date.now()}`);
        }
    },

    async updateProduct(id, updatedData) {
        let isInventory = true;
        let index = this.cache.inventory.findIndex(p => p.id === id);
        if (index === -1) {
            isInventory = false;
            index = this.cache.accessories.findIndex(a => a.id === id);
        }
        if (index === -1) throw new Error('Product not found in cache.');

        const list = isInventory ? this.cache.inventory : this.cache.accessories;
        const current = list[index];

        // Remove undefined keys so employee edits never wipe costPrice
        const cleanUpdates = {};
        Object.entries(updatedData).forEach(([k, v]) => {
            if (v !== undefined) cleanUpdates[k] = v;
        });

        const merged = { ...current, ...cleanUpdates };
        const mergedBase = String(merged.baseName || merged.name || '').trim().replace(/\s*\[[^\]]+\]\s*$/, '').trim();
        const mergedGrade = String(merged.grade !== undefined ? merged.grade : (current.grade || '')).trim();
        const mergedColor = String(merged.color !== undefined ? merged.color : (current.color || '')).trim();
        const badgeParts = [mergedGrade, mergedColor].filter(Boolean);
        merged.baseName = mergedBase;
        merged.grade = mergedGrade;
        merged.color = mergedColor;
        merged.name = badgeParts.length > 0 ? `${mergedBase} [${badgeParts.join(' · ')}]` : mergedBase;

        const salePrice = Number(merged.price) || 0;
        const minPrice = Number(merged.minSellingPrice) || 0;
        if (minPrice > salePrice) {
            throw new Error(`Minimum floor price (Rs. ${minPrice}) cannot exceed Retail Price (Rs. ${salePrice}).`);
        }

        // Check duplicate IMEI/model_code if changed
        const newCode = String(merged.model_code || merged.barcode || '').trim();
        if (newCode) {
            const dup = this.getAllProducts().find(p =>
                p.id !== id &&
                p.shop === merged.shop &&
                this.normalizeVariantText(p.barcode) === this.normalizeVariantText(newCode)
            );
            if (dup) {
                throw new Error(`IMEI / SKU "${newCode}" already belongs to "${dup.name}" in ${merged.shop}.`);
            }
            merged.barcode = newCode;
            merged.model_code = newCode;
        }

        await this._asyncUpdateProductFull(merged);

        // Move between inventory & accessories lists if category type changed
        const nowAccessory = this.isAccessoryCategory(merged.type, false);
        merged.isAccessory = nowAccessory;
        list.splice(index, 1);
        if (nowAccessory) {
            this.cache.accessories.unshift(merged);
        } else {
            this.cache.inventory.unshift(merged);
        }

        this.updateDiagnostics();
        window.dispatchEvent(new CustomEvent('inventoryUpdate'));
        return merged;
    },

    async _asyncUpdateProductFull(item) {
        const updateData = {
            name: this.formatDbProductName(item.baseName || item.name, item.grade, item.color),
            sale_price: Number(item.price) || 0,
            cost_price: Number(item.costPrice) || 0,
            min_selling_price: Number(item.minSellingPrice) || 0,
            quantity: Math.max(0, parseInt(item.quantity, 10) || 0),
            low_stock_threshold: Math.max(0, parseInt(item.lowStock, 10) || 5),
            image_url: item.image || null
        };
        if (this.hasProductVariantColumns) {
            updateData.variant_grade = item.grade || '';
            updateData.variant_color = item.color || '';
            updateData.variant_design = item.design || '';
            updateData.variant_model = item.model || '';
        }

        if (item.model_code || item.barcode) {
            updateData.model_code = item.model_code || item.barcode;
        }
        if (item.category_id) {
            updateData.category_id = item.category_id;
        } else if (item.type) {
            const isAcc = this.isAccessoryCategory(item.type, false);
            updateData.category_id = await this._getOrCreateCategory(item.type, isAcc);
            item.category_id = updateData.category_id;
        }

        if (navigator.onLine && window.supabaseClient) {
            const { error } = await window.supabaseClient
                .from('products')
                .update(updateData)
                .eq('id', item.id);

            if (error) {
                if (window.SyncEngine && SyncEngine.isNetworkError(error)) {
                    await this._saveProductLocallyAndQueue(item, 'update', updateData, item.updated_at);
                } else {
                    console.error('Error updating product in Supabase:', error);
                    await this.silentReInit();
                    throw new Error(error.message || 'Failed to update product in database.');
                }
            } else if (window.LocalDB) {
                await LocalDB.put('products', { ...item, _local_pending: false });
            }
        } else {
            await this._saveProductLocallyAndQueue(item, 'update', updateData, item.updated_at);
        }

        const prodMetaMap = this._loadMetaMap(this.PROD_META_KEY);
        prodMetaMap[item.id] = {
            grade: item.grade || '',
            color: item.color || '',
            design: item.design || '',
            model: item.model || ''
        };
        this._saveMetaMap(this.PROD_META_KEY, prodMetaMap);
    },

    async deleteProduct(id) {
        const item = this.cache.inventory.find(p => p.id === id) || this.cache.accessories.find(a => a.id === id);
        if (!item || String(item.name).startsWith('[DELETED]')) return;

        const deletedName = '[DELETED] ' + item.name;
        const isOnline = typeof navigator !== 'undefined' && navigator.onLine && window.supabaseClient;
        if (isOnline) {
            const { error } = await window.supabaseClient
                .from('products')
                .update({ name: deletedName, quantity: 0, is_active: false })
                .eq('id', item.id);

            if (error) {
                if (window.SyncEngine && SyncEngine.isNetworkError(error)) {
                    await SyncEngine.enqueue('product', 'soft_delete', { id: item.id, deletedName }, `product:soft_delete:${item.id}`);
                } else {
                    console.error('Error soft-deleting product:', error);
                    throw new Error(error.message || 'Failed to delete product.');
                }
            }
        } else if (window.SyncEngine) {
            await SyncEngine.enqueue('product', 'soft_delete', { id: item.id, deletedName }, `product:soft_delete:${item.id}`);
        }

        item.name = deletedName;
        item.quantity = 0;
        item.is_active = false;
        if (window.LocalDB) await LocalDB.put('products', { ...item, _local_pending: !isOnline });
        this.updateDiagnostics();
        window.dispatchEvent(new CustomEvent('inventoryUpdate'));
    },

    async deleteProductGroup(name) {
        const idsToDelete = [
            ...this.cache.inventory.filter(p => p.name === name).map(p => p.id),
            ...this.cache.accessories.filter(a => a.name === name).map(a => a.id)
        ];

        if (idsToDelete.length === 0) return [];
        const deletedName = `[DELETED] ${name}`;
        const isOnline = typeof navigator !== 'undefined' && navigator.onLine && window.supabaseClient;

        if (isOnline) {
            const { error } = await window.supabaseClient
                .from('products')
                .update({ name: deletedName, quantity: 0, is_active: false })
                .in('id', idsToDelete);

            if (error) {
                if (window.SyncEngine && SyncEngine.isNetworkError(error)) {
                    for (const pid of idsToDelete) {
                        await SyncEngine.enqueue('product', 'soft_delete', { id: pid, deletedName }, `product:soft_delete:${pid}`);
                    }
                } else {
                    console.error('Error soft-deleting product group:', error);
                    await this.silentReInit();
                    throw new Error(error.message || 'Failed to delete product.');
                }
            }
        } else if (window.SyncEngine) {
            for (const pid of idsToDelete) {
                await SyncEngine.enqueue('product', 'soft_delete', { id: pid, deletedName }, `product:soft_delete:${pid}`);
            }
        }

        for (const p of [...this.cache.inventory, ...this.cache.accessories]) {
            if (idsToDelete.includes(p.id)) {
                p.name = deletedName;
                p.quantity = 0;
                p.is_active = false;
                if (window.LocalDB) await LocalDB.put('products', { ...p, _local_pending: !isOnline });
            }
        }

        this.updateDiagnostics();
        window.dispatchEvent(new CustomEvent('inventoryUpdate'));
        return idsToDelete;
    },

    async addSale(sale) {
        const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
        if (sale.paymentMethod === 'card' && !isOnline) {
            throw new Error('Card payment requires an active internet connection for external authorization. Use Cash or Udhaar while offline.');
        }

        const saleId = crypto.randomUUID();
        const idempotencyKey = `sale:${saleId}`;
        const nowIso = new Date().toISOString();
        const activeShop = sale.shop && sale.shop !== 'All Shops'
            ? sale.shop
            : (localStorage.getItem('active_shop') && localStorage.getItem('active_shop') !== 'All Shops'
                ? localStorage.getItem('active_shop')
                : 'Wholesale Shop');

        const shopId = await this._getShopIdByName(activeShop);
        let actorId = await this.getCurrentActorId(shopId);
        if (!actorId && window.LocalDB) {
            const savedProfile = await LocalDB.getSetting('offline_user_profile');
            if (savedProfile?.userId) actorId = savedProfile.userId;
        }

        if (!shopId) throw new Error('Unable to resolve shop branch ID.');
        if (!actorId) throw new Error('No active cashier profile found. Please sign in again.');

        let customerId = sale.customer_id || null;
        if (sale.paymentMethod === 'udhaar' && !customerId) {
            throw new Error('Please select a customer for Udhaar (credit) sales.');
        }

        const subtotal = Number(sale.subtotal) || Number(sale.total) || 0;
        const discountAmount = Math.max(0, Number(sale.discount) || 0);
        const finalAmount = Math.max(0, Number(sale.total) || (subtotal - discountAmount));
        const deviceId = window.LocalDB ? await LocalDB.getDeviceId() : 'LOCAL';

        const saleHeader = {
            id: saleId,
            shop_id: shopId,
            cashier_id: actorId,
            customer_id: customerId,
            subtotal: subtotal,
            discount_amount: discountAmount,
            final_amount: finalAmount,
            payment_method: sale.paymentMethod || 'cash',
            status: 'completed',
            created_at: nowIso
        };

        const saleItems = [];
        const updatedProducts = [];
        const stockMovements = [];
        const mappedItems = [];

        for (const i of (sale.items || [])) {
            const product = this.getAllProducts().find(p => p.id === i.id);
            const qty = parseInt(i.quantity, 10) || 1;
            const unitMin = product ? Number(product.minSellingPrice || 0) : 0;
            const unitCost = product ? Number(product.costPrice || 0) : 0;
            const unitSale = product ? Number(product.price || i.price) : Number(i.price || 0);
            const unitFinal = Math.max(0, Number(i.price) || 0);

            if (product && Number(product.quantity) < qty) {
                throw new Error(`Insufficient local stock for "${product.name}". Only ${product.quantity} left.`);
            }

            const saleItemId = crypto.randomUUID();
            saleItems.push({
                id: saleItemId,
                sale_id: saleId,
                product_id: i.id,
                quantity: qty,
                unit_cost_price: unitCost,
                unit_sale_price: unitSale,
                unit_min_price: unitMin,
                unit_final_price: unitFinal
            });

            mappedItems.push({
                sale_item_id: saleItemId,
                id: i.id,
                name: product ? product.name : (i.name || 'Item'),
                barcode: product ? product.barcode : (i.barcode || ''),
                price: unitFinal,
                originalPrice: unitSale,
                costPrice: unitCost,
                minSellingPrice: unitMin,
                quantity: qty,
                subtotal: unitFinal * qty
            });

            if (product) {
                product.quantity = Math.max(0, Number(product.quantity || 0) - qty);
                updatedProducts.push({ ...product });
                stockMovements.push({
                    id: crypto.randomUUID(),
                    product_id: product.id,
                    change_qty: -qty,
                    reason: 'sale',
                    reference_id: saleId,
                    performed_by: actorId,
                    created_at: nowIso
                });
            }
        }

        const displayId = `LOC-${saleId.substring(0, 6).toUpperCase()}`;
        const localSaleRecord = {
            id: saleId,
            idempotency_key: idempotencyKey,
            device_id: deviceId,
            receiptNumber: null,
            displayId: displayId,
            timestamp: nowIso,
            subtotal: subtotal,
            discount: discountAmount,
            netTotal: finalAmount,
            total: finalAmount,
            paid: finalAmount,
            paymentMethod: sale.paymentMethod || 'cash',
            status: 'completed',
            sync_status: 'pending',
            _local_pending: true,
            shop: activeShop,
            shop_id: shopId,
            customer_id: customerId,
            customerName: sale.customerName || 'Walk-in',
            items: mappedItems
        };

        let udhaarTx = null;
        if (sale.paymentMethod === 'udhaar' && customerId) {
            udhaarTx = {
                id: crypto.randomUUID(),
                customer_id: customerId,
                shop_id: shopId,
                sale_id: saleId,
                type: 'credit',
                amount: finalAmount,
                note: `POS Sale #${displayId}`,
                created_by: actorId,
                created_at: nowIso
            };
        }

        // 1. ATOMIC LOCAL-FIRST COMMIT (Sale + Stock Deduction + Stock Movements + Udhaar + Sync Queue)
        const atomicOps = [
            { store: 'sales', action: 'put', data: localSaleRecord },
            ...updatedProducts.map(p => ({ store: 'products', action: 'put', data: p })),
            ...stockMovements.map(m => ({ store: 'stock_movements', action: 'put', data: m }))
        ];
        if (udhaarTx) {
            atomicOps.push({ store: 'udhaar_transactions', action: 'put', data: { ...udhaarTx, _local_pending: true } });
        }

        if (window.LocalDB) {
            await LocalDB.atomicWrite(atomicOps);
        }

        // 2. Update in-memory caches immediately (zero wait on network!)
        this.cache.allSales.unshift(localSaleRecord);
        this.cache.sales.unshift(localSaleRecord);
        if (udhaarTx && window.Udhaar) {
            const cust = (Udhaar.cache.customers || []).find(c => c.id === customerId);
            if (cust) {
                cust.balance = Number(cust.balance || 0) + finalAmount;
                cust.transactions.unshift({
                    id: udhaarTx.id,
                    date: nowIso,
                    type: 'credit',
                    amount: finalAmount,
                    note: udhaarTx.note
                });
                Udhaar.renderLedger();
            }
        }
        this.updateDiagnostics();
        window.dispatchEvent(new CustomEvent('inventoryUpdate'));

        // 3. Enqueue for guaranteed background Supabase synchronization (idempotent + auto-retry)
        if (window.SyncEngine) {
            await SyncEngine.enqueue('sale', 'insert', {
                id: saleId,
                saleHeader,
                saleItems,
                udhaarTx
            }, idempotencyKey);
        }

        return localSaleRecord;
    },

    async deleteSale(saleId) {
        const sale = this.cache.allSales.find(s => s && s.id === saleId);
        if (!sale) return false;

        const restoreItems = [];
        const atomicOps = [];

        if (sale.items && sale.items.length > 0 && sale.status !== 'voided') {
            for (const item of sale.items) {
                const product = this.getAllProducts().find(p => p.id === item.id);
                if (product) {
                    product.quantity = (parseInt(product.quantity, 10) || 0) + (parseInt(item.quantity, 10) || 0);
                    restoreItems.push({ id: product.id, quantity: parseInt(item.quantity, 10) || 0 });
                    atomicOps.push({ store: 'products', action: 'put', data: { ...product } });
                }
            }
        }

        sale.status = 'voided';
        sale._local_pending = true;
        atomicOps.push({ store: 'sales', action: 'put', data: { ...sale } });
        if (window.LocalDB) await LocalDB.atomicWrite(atomicOps);

        this.cache.sales = this.cache.allSales.filter(s => s.status !== 'voided' && s.status !== 'returned');
        this.updateDiagnostics();
        window.dispatchEvent(new CustomEvent('inventoryUpdate'));

        if (window.SyncEngine) {
            await SyncEngine.enqueue('sale', 'void', { id: saleId, restoreItems }, `sale:void:${saleId}`);
        }
        return true;
    }
};

window.Store = Store;
