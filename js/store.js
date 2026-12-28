const Store = {
    cache: {
        inventory: [],
        accessories: [],
        sales: [],
        allSales: [],
        returns: [],
        shops: [],
        categories: [],
        profiles: []
    },
    isLoaded: false,
    hasProductVariantColumns: false,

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
        const meta = this.parseProductMeta(p.name, p.variant_grade, p.variant_color);
        return {
            id: p.id,
            name: meta.displayName,
            baseName: meta.baseName,
            grade: meta.grade,
            color: meta.color || p.color || '',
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
        this.cache.sales = mappedSales.filter(s => s.status !== 'voided');

        this.updateDiagnostics();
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

    async init() {
        try {
            if (!window.supabaseClient) {
                console.warn('Supabase client not loaded yet.');
                return;
            }

            const [
                { data: shops, error: shopsErr },
                { data: categories, error: catErr },
                { data: products, error: prodErr },
                { data: sales, error: salesErr },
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
                `).order('created_at', { ascending: false }).limit(300),
                window.supabaseClient.from('profiles').select('id, full_name, email, role, shop_id, is_active')
            ]);

            if (shopsErr) console.error('Supabase shops fetch error:', shopsErr);
            if (catErr) console.error('Supabase categories fetch error:', catErr);
            if (prodErr) console.error('Supabase products fetch error:', prodErr);
            if (salesErr) console.error('Supabase sales fetch error:', salesErr);

            this.cache.shops = shops || [];
            this.cache.categories = categories || [];
            this.cache.profiles = profiles || [];
            this._applyProductsAndSales(products, sales);
            this.isLoaded = true;

            this.setupRealtime();
            window.dispatchEvent(new CustomEvent('inventoryUpdate'));
        } catch (e) {
            console.error('Store init error:', e);
            if (window.UI) window.UI.showToast('Unable to load data from Supabase. Check connection.', 'error');
        }
    },

    setupRealtime() {
        if (this._realtimeInitialized || !window.supabaseClient) return;
        this._realtimeInitialized = true;

        const debouncedReInit = window.UI && window.UI.debounce
            ? window.UI.debounce(() => this.silentReInit(), 500)
            : () => {
                clearTimeout(this._reinitTimeout);
                this._reinitTimeout = setTimeout(() => this.silentReInit(), 500);
            };

        window.supabaseClient
            .channel('public:ihm_sync')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => debouncedReInit())
            .on('postgres_changes', { event: '*', schema: 'public', table: 'sales' }, () => debouncedReInit())
            .on('postgres_changes', { event: '*', schema: 'public', table: 'categories' }, () => debouncedReInit())
            .subscribe();
    },

    async silentReInit() {
        try {
            const [
                { data: categories },
                { data: products },
                { data: sales }
            ] = await Promise.all([
                window.supabaseClient.from('categories').select('*').order('name'),
                window.supabaseClient.from('products').select(`*, category:categories(name, is_accessory), shop:shops(name)`).order('created_at', { ascending: false }),
                window.supabaseClient.from('sales').select(`*, shop:shops(name), customer:customers(name, phone), items:sale_items(*, product:products(name, model_code))`).order('created_at', { ascending: false }).limit(300)
            ]);

            if (categories) this.cache.categories = categories;
            this._applyProductsAndSales(products, sales);
            window.dispatchEvent(new CustomEvent('inventoryUpdate'));
        } catch (err) {
            console.error('Silent sync failed:', err);
        }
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

    getCategories() {
        const defaults = [
            'iPhone 18 Pro Max', 'iPhone 17 Pro Max', 'iPhone 16 Pro Max', 'Samsung S25 Ultra',
            'Mobile Phones', 'iPhone', 'Android', 'Covers & Cases', 'Chargers',
            'Adapters', 'Cables', 'Handsfree/Earbuds', 'Screen Protectors',
            'Power Banks', 'Smart Watches', 'Accessories'
        ];
        const dbNames = (this.cache.categories || []).map(c => c.name).filter(Boolean);
        return [...new Set([...dbNames, ...defaults])].sort((a, b) => a.localeCompare(b));
    },

    getCategoryObjects() {
        const allProducts = this.getFilteredAllProducts();
        const dbCats = this.cache.categories || [];
        const map = new Map();

        dbCats.forEach(c => {
            if (!c || !c.name) return;
            map.set(c.name.toLowerCase(), {
                id: c.id,
                name: c.name,
                is_accessory: Boolean(c.is_accessory),
                inDb: true,
                count: 0
            });
        });

        allProducts.forEach(p => {
            const name = String(p.type || 'Uncategorized').trim();
            const key = name.toLowerCase();
            if (!map.has(key)) {
                map.set(key, { id: null, name, is_accessory: Boolean(p.isAccessory), inDb: false, count: 0 });
            }
            map.get(key).count += 1;
        });

        return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
    },

    async addCategory(name, isAccessory = false) {
        const cleanName = String(name || '').trim();
        if (!cleanName) throw new Error('Category / Model name is required.');

        const existing = (this.cache.categories || []).find(c => c.name.toLowerCase() === cleanName.toLowerCase());
        if (existing) throw new Error(`Category "${cleanName}" already exists.`);

        const newCat = {
            id: crypto.randomUUID(),
            name: cleanName,
            is_accessory: Boolean(isAccessory)
        };
        const { error } = await window.supabaseClient.from('categories').insert(newCat);
        if (error) {
            throw new Error(error.message || 'Failed to create category in Supabase.');
        }
        this.cache.categories.push(newCat);
        window.dispatchEvent(new CustomEvent('inventoryUpdate'));
        return newCat;
    },

    async deleteCategory(categoryId) {
        if (!categoryId) return;
        const { error } = await window.supabaseClient.from('categories').delete().eq('id', categoryId);
        if (error) {
            throw new Error(error.message || 'Failed to delete category.');
        }
        this.cache.categories = (this.cache.categories || []).filter(c => c.id !== categoryId);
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
        const categoryId = await this._getOrCreateCategory(item.type || (isAccessory ? 'Accessories' : 'Mobile Phones'), isAccessory);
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
        }

        const { error } = await window.supabaseClient.from('products').insert(payload);

        if (error) {
            console.error('Error inserting product into Supabase:', error);
            throw new Error(error.message || 'Failed to save product to Supabase.');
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
        }

        if (item.model_code || item.barcode) {
            updateData.model_code = item.model_code || item.barcode;
        }
        if (item.type) {
            const isAcc = this.isAccessoryCategory(item.type, false);
            updateData.category_id = await this._getOrCreateCategory(item.type, isAcc);
            item.category_id = updateData.category_id;
        }

        const { error } = await window.supabaseClient
            .from('products')
            .update(updateData)
            .eq('id', item.id);

        if (error) {
            console.error('Error updating product in Supabase:', error);
            await this.silentReInit();
            throw new Error(error.message || 'Failed to update product in database.');
        }
    },

    async deleteProduct(id) {
        const item = this.cache.inventory.find(p => p.id === id) || this.cache.accessories.find(a => a.id === id);
        if (!item || String(item.name).startsWith('[DELETED]')) return;

        const deletedName = '[DELETED] ' + item.name;
        const { error } = await window.supabaseClient
            .from('products')
            .update({ name: deletedName, quantity: 0, is_active: false })
            .eq('id', item.id);

        if (error) {
            console.error('Error soft-deleting product:', error);
            throw new Error(error.message || 'Failed to delete product.');
        }

        item.name = deletedName;
        item.quantity = 0;
        item.is_active = false;
        this.updateDiagnostics();
        window.dispatchEvent(new CustomEvent('inventoryUpdate'));
    },

    async deleteProductGroup(name) {
        const idsToDelete = [
            ...this.cache.inventory.filter(p => p.name === name).map(p => p.id),
            ...this.cache.accessories.filter(a => a.name === name).map(a => a.id)
        ];

        if (idsToDelete.length === 0) return [];

        const { error } = await window.supabaseClient
            .from('products')
            .update({ name: `[DELETED] ${name}`, quantity: 0, is_active: false })
            .in('id', idsToDelete);

        if (error) {
            console.error('Error soft-deleting product group:', error);
            await this.silentReInit();
            throw new Error(error.message || 'Failed to delete product.');
        }

        [...this.cache.inventory, ...this.cache.accessories].forEach(p => {
            if (idsToDelete.includes(p.id)) {
                p.name = `[DELETED] ${name}`;
                p.quantity = 0;
                p.is_active = false;
            }
        });

        this.updateDiagnostics();
        window.dispatchEvent(new CustomEvent('inventoryUpdate'));
        return idsToDelete;
    },

    async addSale(sale) {
        const saleId = crypto.randomUUID();
        const activeShop = sale.shop && sale.shop !== 'All Shops'
            ? sale.shop
            : (localStorage.getItem('active_shop') && localStorage.getItem('active_shop') !== 'All Shops'
                ? localStorage.getItem('active_shop')
                : 'Wholesale Shop');

        const shopId = await this._getShopIdByName(activeShop);
        const actorId = await this.getCurrentActorId(shopId);

        if (!shopId) throw new Error('Unable to resolve shop branch ID.');
        if (!actorId) throw new Error('No active cashier profile found. Please sign in again.');

        let customerId = sale.customer_id || null;
        if (sale.paymentMethod === 'udhaar' && !customerId) {
            throw new Error('Please select a customer for Udhaar (credit) sales.');
        }

        const subtotal = Number(sale.subtotal) || Number(sale.total) || 0;
        const discountAmount = Math.max(0, Number(sale.discount) || 0);
        const finalAmount = Math.max(0, Number(sale.total) || (subtotal - discountAmount));

        // 1. Insert Sale header into Supabase
        const { data: insertedSale, error: saleError } = await window.supabaseClient
            .from('sales')
            .insert({
                id: saleId,
                shop_id: shopId,
                cashier_id: actorId,
                customer_id: customerId,
                subtotal: subtotal,
                discount_amount: discountAmount,
                final_amount: finalAmount,
                payment_method: sale.paymentMethod || 'cash',
                status: 'completed'
            })
            .select('id, receipt_number, created_at')
            .single();

        if (saleError) {
            console.error('Supabase Sale Insert Error:', saleError);
            throw new Error(saleError.message || 'Failed to create sale record.');
        }

        // 2. Insert Sale Items (triggers auto-decrement stock & log stock_movements)
        const saleItems = sale.items.map(i => {
            const product = this.getAllProducts().find(p => p.id === i.id);
            const unitMin = product ? Number(product.minSellingPrice || 0) : 0;
            const unitFinal = Number(i.price) || 0;
            return {
                sale_id: saleId,
                product_id: i.id,
                quantity: parseInt(i.quantity, 10) || 1,
                unit_cost_price: product ? Number(product.costPrice || 0) : 0,
                unit_sale_price: product ? Number(product.price || unitFinal) : unitFinal,
                unit_min_price: unitMin,
                unit_final_price: Math.max(unitFinal, 0)
            };
        });

        const { error: itemsError } = await window.supabaseClient.from('sale_items').insert(saleItems);
        if (itemsError) {
            console.error('Supabase Sale Items Insert Error:', itemsError);
            // Attempt to void orphan sale header if line items failed
            await window.supabaseClient.from('sales').update({ status: 'voided' }).eq('id', saleId);
            throw new Error(itemsError.message || 'Failed to record sale items. Stock was NOT deducted.');
        }

        // 3. If payment method is Udhaar, log credit entry in udhaar_transactions
        if (sale.paymentMethod === 'udhaar' && customerId) {
            const { error: udhaarErr } = await window.supabaseClient.from('udhaar_transactions').insert({
                customer_id: customerId,
                shop_id: shopId,
                sale_id: saleId,
                type: 'credit',
                amount: finalAmount,
                note: `POS Sale #${insertedSale?.receipt_number || saleId.substring(0, 8).toUpperCase()}`,
                created_by: actorId
            });
            if (udhaarErr) {
                console.error('Udhaar transaction log error:', udhaarErr);
            } else if (window.Udhaar && window.Udhaar.refresh) {
                window.Udhaar.refresh();
            }
        }

        // 4. Refresh live state from Supabase to guarantee 100% stock & receipt accuracy
        await this.silentReInit();

        const completedSale = this.cache.sales.find(s => s.id === saleId) || {
            ...sale,
            id: saleId,
            receiptNumber: insertedSale?.receipt_number || null,
            displayId: insertedSale?.receipt_number
                ? `INV-${String(insertedSale.receipt_number).padStart(4, '0')}`
                : saleId.substring(0, 8).toUpperCase(),
            timestamp: insertedSale?.created_at || new Date().toISOString(),
            shop: activeShop,
            netTotal: finalAmount,
            total: finalAmount,
            subtotal: subtotal,
            discount: discountAmount,
            status: 'completed'
        };

        return completedSale;
    },

    async deleteSale(saleId) {
        const sale = this.cache.allSales.find(s => s && s.id === saleId);
        if (!sale) return false;

        const { error } = await window.supabaseClient
            .from('sales')
            .update({ status: 'voided' })
            .eq('id', saleId);

        if (error) {
            console.error('Error voiding sale in Supabase:', error);
            throw new Error(error.message || 'Failed to void receipt in Supabase.');
        }

        // Restore stock for each item in the voided sale
        if (sale.items && sale.items.length > 0 && sale.status !== 'voided') {
            for (const item of sale.items) {
                const product = this.getAllProducts().find(p => p.id === item.id);
                if (product) {
                    const newQty = (parseInt(product.quantity, 10) || 0) + (parseInt(item.quantity, 10) || 0);
                    await window.supabaseClient
                        .from('products')
                        .update({ quantity: newQty })
                        .eq('id', product.id);
                }
            }
        }

        await this.silentReInit();
        return true;
    }
};

window.Store = Store;
