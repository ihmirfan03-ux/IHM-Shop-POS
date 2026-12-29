const UI = {
    pages: ['dashboard', 'categories', 'inventory', 'accessories', 'analytics', 'ledger', 'attention', 'udhaar', 'employees', 'pos', 'receipts', 'sync', 'settings'],
    adminOnlyPages: ['dashboard', 'categories', 'analytics', 'attention', 'settings'],
    currentPage: null,

    init() {
        this.setupNavigation();
        this.setupHistoryNavigation();
        this.setupModals();
        this.initTheme();
        this.setupNetworkIndicator();
    },

    // Timezone-safe local YYYY-MM-DD helper (avoids UTC midnight shift bugs)
    getLocalDateString(date = new Date()) {
        const d = date instanceof Date ? date : new Date(date);
        if (Number.isNaN(d.getTime())) return '';
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    },

    getLocalMonthString(date = new Date()) {
        return this.getLocalDateString(date).slice(0, 7);
    },

    // SHA-256 PIN hashing (never store or compare plaintext PINs)
    async hashSecret(secret) {
        const clean = String(secret || '').trim();
        const data = new TextEncoder().encode(`ihm_pos_v4_salt::${clean}`);
        if (window.crypto && window.crypto.subtle) {
            const buf = await window.crypto.subtle.digest('SHA-256', data);
            return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
        }
        // Fallback deterministic hash for non-secure contexts
        let h = 2166136261;
        for (let i = 0; i < data.length; i++) {
            h ^= data[i];
            h = Math.imul(h, 16777619);
        }
        return (h >>> 0).toString(16).padStart(8, '0');
    },

    validateStrongPassword(pwd) {
        const s = String(pwd || '');
        if (s.length < 8) return 'Password must be at least 8 characters long.';
        if (!/[A-Za-z]/.test(s) || !/[0-9]/.test(s)) {
            return 'Password must contain both letters and numbers.';
        }
        const weakList = ['password', 'password123', 'admin123', '12345678', 'qwerty123', 'ihm12345'];
        if (weakList.includes(s.toLowerCase())) {
            return 'Password is too common. Choose a stronger password.';
        }
        return null;
    },

    validateStrongPin(pin) {
        const s = String(pin || '').trim();
        if (s.length < 6) return 'Security PIN must be at least 6 characters long.';
        if (/^(.)\1+$/.test(s)) return 'PIN cannot be all identical characters.';
        const weakPins = ['123456', '654321', '000000', '111111', '123123', 'admin1', 'shop12', '12345678'];
        if (weakPins.includes(s.toLowerCase())) {
            return 'PIN is too weak. Avoid simple sequences like 123456.';
        }
        return null;
    },

    isPageAllowedForRole(pageId, role = null) {
        const activeRole = role || localStorage.getItem('user_role') || 'shopkeeper';
        if (activeRole === 'admin') return true;
        return !this.adminOnlyPages.includes(pageId);
    },

    initTheme() {
        const toggleBtn = document.getElementById('theme-toggle');
        const savedTheme = localStorage.getItem('ihm_theme_v2') || 'light';

        const applyTheme = (mode) => {
            const isDark = mode === 'dark';
            document.body.classList.toggle('dark-theme', isDark);
            if (toggleBtn) {
                const icon = toggleBtn.querySelector('i');
                if (icon) icon.className = isDark ? 'fas fa-sun' : 'fas fa-moon';
            }
        };

        applyTheme(savedTheme);

        if (toggleBtn) {
            toggleBtn.addEventListener('click', () => {
                const next = document.body.classList.contains('dark-theme') ? 'light' : 'dark';
                localStorage.setItem('ihm_theme_v2', next);
                applyTheme(next);
            });
        }
    },

    setupNetworkIndicator() {
        const updateStatus = () => {
            if (window.SyncEngine && SyncEngine.refreshStatusUI) {
                SyncEngine.refreshStatusUI();
                return;
            }
            const isOnline = navigator.onLine;
            const label = isOnline ? 'Online · Synced' : 'Offline Mode';

            ['sync-status', 'sync-indicator'].forEach(id => {
                const el = document.getElementById(id);
                if (!el) return;
                const text = el.querySelector('span');
                if (text) text.textContent = label;
                el.dataset.syncState = isOnline ? 'synced' : 'offline';
            });
        };

        ['sync-status', 'sync-indicator'].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.style.cursor = 'pointer';
                el.addEventListener('click', () => this.showPage('sync', true));
            }
        });

        window.addEventListener('online', updateStatus);
        window.addEventListener('offline', updateStatus);
        updateStatus();
    },

    setupNavigation() {
        document.querySelectorAll('.nav-item').forEach(item => {
            item.addEventListener('click', () => {
                const page = item.dataset.page;
                if (page) this.showPage(page, true);
            });
        });
    },

    setupHistoryNavigation() {
        const syncFromHash = () => {
            const raw = String(window.location.hash || '').replace(/^#/, '').trim();
            if (raw && this.pages.includes(raw) && raw !== this.currentPage) {
                this.showPage(raw, false);
            }
        };
        window.addEventListener('hashchange', syncFromHash);
        window.addEventListener('popstate', syncFromHash);
    },

    showPage(pageId, updateHistory = true) {
        let targetPage = this.pages.includes(pageId) ? pageId : 'pos';
        const role = localStorage.getItem('user_role') || 'shopkeeper';

        if (!this.isPageAllowedForRole(targetPage, role)) {
            this.showToast('Access restricted: Admin permissions required.', 'error');
            targetPage = 'pos';
        }

        document.querySelectorAll('.page-content').forEach(p => {
            p.style.display = 'none';
        });

        const activePage = document.getElementById(targetPage + '-page');
        if (!activePage) return;

        activePage.style.display = 'block';
        this.currentPage = targetPage;

        // Keep sidebar active highlight strictly synchronized
        document.querySelectorAll('.nav-item').forEach(nav => {
            nav.classList.toggle('active', nav.dataset.page === targetPage);
        });

        // Close mobile navigation drawer consistently
        if (window.innerWidth <= 768) {
            document.querySelector('aside')?.classList.remove('mobile-active');
            document.getElementById('mobile-backdrop')?.classList.remove('active');
        }

        if (updateHistory && window.location.hash !== `#${targetPage}`) {
            try {
                window.history.pushState({ page: targetPage }, '', `#${targetPage}`);
            } catch (e) {
                window.location.hash = targetPage;
            }
        }

        window.dispatchEvent(new CustomEvent('pageShow', { detail: { page: targetPage } }));
    },

    setupModals() {
        document.querySelectorAll('[data-modal]').forEach(trigger => {
            trigger.addEventListener('click', () => {
                const modalId = trigger.dataset.modal;
                this.showModal(modalId);
            });
        });

        document.querySelectorAll('.modal-overlay').forEach(overlay => {
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay) this.hideModal(overlay.id);
            });
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                document.querySelectorAll('.modal-overlay.active').forEach(m => m.classList.remove('active'));
            }
        });
    },

    showModal(modalId) {
        const modal = document.getElementById(modalId);
        if (modal) modal.classList.add('active');
    },

    hideModal(modalId) {
        const modal = document.getElementById(modalId);
        if (modal) modal.classList.remove('active');
    },

    formatCurrency(amount) {
        const num = Number(amount);
        const safe = Number.isFinite(num) ? num : 0;
        const sign = safe < 0 ? '-' : '';
        return sign + 'Rs. ' + new Intl.NumberFormat('en-PK', {
            maximumFractionDigits: 0
        }).format(Math.round(Math.abs(safe)));
    },

    getColorBadge(colorName) {
        if (!colorName) return '';
        return `<span class="badge">${this.escapeHtml(colorName)}</span>`;
    },

    safeImageHtml(src, alt = '', style = '', fallbackIcon = 'fa-mobile-screen-button') {
        if (!src) {
            return `<div class="img-fallback" style="${style}"><i class="fas ${fallbackIcon}" style="color: var(--text-muted); opacity: 0.45;"></i></div>`;
        }
        return `<img src="${this.escapeHtml(src)}" alt="${this.escapeHtml(alt)}" style="${style}" onerror="this.style.display='none';">`;
    },

    showToast(message, type = 'success') {
        let container = document.getElementById('toast-container');
        if (!container) {
            container = document.createElement('div');
            container.id = 'toast-container';
            container.style.position = 'fixed';
            container.style.bottom = '20px';
            container.style.right = '20px';
            container.style.zIndex = '99999';
            container.style.display = 'flex';
            container.style.flexDirection = 'column';
            container.style.gap = '8px';
            container.style.maxWidth = '380px';
            document.body.appendChild(container);
        }

        const toast = document.createElement('div');
        const isError = type === 'error';
        toast.style.background = isError ? '#ffffff' : '#09090b';
        toast.style.color = isError ? '#09090b' : '#ffffff';
        toast.style.border = isError ? '2px solid #09090b' : '1px solid #27272a';
        toast.style.padding = '11px 16px';
        toast.style.borderRadius = '10px';
        toast.style.boxShadow = '0 10px 25px rgba(0, 0, 0, 0.14)';
        toast.style.fontSize = '13px';
        toast.style.fontWeight = '600';
        toast.style.display = 'flex';
        toast.style.alignItems = 'center';
        toast.style.gap = '10px';
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(12px)';
        toast.style.transition = 'all 0.2s ease';

        const iconClass = isError ? 'fa-exclamation-circle' : (type === 'info' ? 'fa-info-circle' : 'fa-check-circle');
        toast.innerHTML = `<i class="fas ${iconClass}"></i><span>${this.escapeHtml(message)}</span>`;

        container.appendChild(toast);

        requestAnimationFrame(() => {
            toast.style.opacity = '1';
            toast.style.transform = 'translateY(0)';
        });

        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateY(12px)';
            setTimeout(() => toast.remove(), 220);
        }, 3400);
    },

    debounce(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            clearTimeout(timeout);
            timeout = setTimeout(() => func(...args), wait);
        };
    },

    escapeHtml(value) {
        if (value === null || value === undefined) return '';
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }
};

window.alert = function (msg) {
    if (window.UI && window.UI.showToast) {
        const lower = String(msg || '').toLowerCase();
        const type = (lower.includes('success') || lower.includes('saved') || lower.includes('updated') || lower.includes('deleted') || lower.includes('completed'))
            ? 'success'
            : 'error';
        window.UI.showToast(String(msg), type);
    } else {
        console.warn('Alert:', msg);
    }
};

window.UI = UI;
