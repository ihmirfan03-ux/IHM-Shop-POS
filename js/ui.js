const UI = {
    pages: ['dashboard', 'inventory', 'accessories', 'analytics', 'ledger', 'attention', 'udhaar', 'employees', 'pos', 'receipts', 'settings'],

    init() {
        this.setupNavigation();
        this.setupModals();
        this.initTheme();
        this.setupNetworkIndicator();
    },

    initTheme() {
        const toggleBtn = document.getElementById('theme-toggle');
        // Strict white background / black text is the default 2026 theme
        const savedTheme = localStorage.getItem('ihm_theme_v2') || 'light';

        const applyTheme = (mode) => {
            const isDark = mode === 'dark';
            document.body.classList.toggle('dark-theme', isDark);
            if (toggleBtn) {
                const icon = toggleBtn.querySelector('i');
                if (icon) {
                    icon.className = isDark ? 'fas fa-sun' : 'fas fa-moon';
                }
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
            const isOnline = navigator.onLine;
            const label = isOnline ? 'Supabase Live' : 'Offline';

            const topIndicator = document.getElementById('sync-status');
            if (topIndicator) {
                const icon = topIndicator.querySelector('i');
                const text = topIndicator.querySelector('span');
                if (icon) icon.style.opacity = isOnline ? '1' : '0.35';
                if (text) text.textContent = label;
            }

            const sideIndicator = document.getElementById('sync-indicator');
            if (sideIndicator) {
                const icon = sideIndicator.querySelector('i');
                const text = sideIndicator.querySelector('span');
                if (icon) icon.style.opacity = isOnline ? '1' : '0.35';
                if (text) text.textContent = label;
            }
        };

        window.addEventListener('online', updateStatus);
        window.addEventListener('offline', updateStatus);
        updateStatus();
    },

    setupNavigation() {
        document.querySelectorAll('.nav-item').forEach(item => {
            item.addEventListener('click', () => {
                const page = item.dataset.page;
                if (page) this.showPage(page);
            });
        });
    },

    showPage(pageId) {
        document.querySelectorAll('.page-content').forEach(p => {
            p.style.display = 'none';
        });

        const activePage = document.getElementById(pageId + '-page');
        if (activePage) {
            activePage.style.display = 'block';
            document.querySelectorAll('.nav-item').forEach(nav => {
                nav.classList.toggle('active', nav.dataset.page === pageId);
            });
            window.dispatchEvent(new CustomEvent('pageShow', { detail: { page: pageId } }));
        }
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
        return 'Rs. ' + new Intl.NumberFormat('en-PK', {
            maximumFractionDigits: 0
        }).format(Math.round(safe));
    },

    getColorBadge(colorName) {
        if (!colorName) return '';
        return `<span class="badge">${this.escapeHtml(colorName)}</span>`;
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

window.alert = function(msg) {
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
