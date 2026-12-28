window.isCostPriceAllowed = function() {
    if (localStorage.getItem('user_role') === 'admin') return true;
    if (sessionStorage.getItem('unlocked_with_admin_pin') === 'true') return true;
    return false;
};

const Auth = {
    sessionKey: 'zyro_admin_session',
    passwordKey: 'zyro_admin_password',
    defaultPassword: 'admin',

    async init() {
        if (!localStorage.getItem(this.passwordKey)) {
            localStorage.setItem(this.passwordKey, this.defaultPassword);
        }
        if (!localStorage.getItem('zyro_admin_pin')) {
            localStorage.setItem('zyro_admin_pin', 'admin2468');
        }
        if (!localStorage.getItem('zyro_shop_pin')) {
            localStorage.setItem('zyro_shop_pin', 'shop1234');
        }
        this.setupListeners();
        return await this.checkSession();
    },

    setupListeners() {
        const loginForm = document.getElementById('login-form');
        if (loginForm) {
            loginForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.handleLogin();
            });
        }

        const logoutBtn = document.getElementById('logout-btn');
        if (logoutBtn) {
            logoutBtn.addEventListener('click', () => this.handleLogout());
        }

        const changePwdForm = document.getElementById('change-password-form');
        if (changePwdForm) {
            changePwdForm.addEventListener('submit', (e) => {
                e.preventDefault();
                const currentPwd = document.getElementById('current-password').value;
                const newPwd = document.getElementById('new-password').value;

                const storedPassword = localStorage.getItem(this.passwordKey);
                if (currentPwd !== storedPassword) {
                    UI.showToast('Current password is incorrect.', 'error');
                    return;
                }

                if (!newPwd || newPwd.length < 3) {
                    UI.showToast('New password must be at least 3 characters.', 'error');
                    return;
                }

                localStorage.setItem(this.passwordKey, newPwd);
                UI.showToast('Local password updated successfully.', 'success');
                changePwdForm.reset();
            });
        }

        const changePinsForm = document.getElementById('change-pins-form');
        const adminPinInput = document.getElementById('setting-admin-pin');
        const shopPinInput = document.getElementById('setting-shop-pin');

        if (adminPinInput) adminPinInput.value = localStorage.getItem('zyro_admin_pin') || 'admin2468';
        if (shopPinInput) shopPinInput.value = localStorage.getItem('zyro_shop_pin') || 'shop1234';

        if (changePinsForm) {
            changePinsForm.addEventListener('submit', (e) => {
                e.preventDefault();
                const newAdminPin = adminPinInput ? adminPinInput.value.trim() : '';
                const newShopPin = shopPinInput ? shopPinInput.value.trim() : '';

                if (!newAdminPin || newAdminPin.length < 3) {
                    UI.showToast('Admin PIN must be at least 3 characters.', 'error');
                    return;
                }
                if (!newShopPin || newShopPin.length < 3) {
                    UI.showToast('Shop PIN must be at least 3 characters.', 'error');
                    return;
                }

                localStorage.setItem('zyro_admin_pin', newAdminPin);
                localStorage.setItem('zyro_shop_pin', newShopPin);
                UI.showToast('Security PINs updated successfully.', 'success');
            });
        }

        const forgotPwdBtn = document.getElementById('forgot-pwd-btn');
        if (forgotPwdBtn) {
            forgotPwdBtn.addEventListener('click', () => this.handleForgotPassword());
        }

        const recoveryForm = document.getElementById('recovery-form');
        if (recoveryForm) {
            recoveryForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.handleRecovery();
            });
        }
    },

    async checkSession() {
        try {
            const localSession = localStorage.getItem(this.sessionKey);
            let session = null;
            try {
                session = await window.SupabaseAuth.getSession();
            } catch (err) {
                console.warn('Supabase getSession check notice:', err.message);
            }

            const role = localStorage.getItem('user_role') || 'admin';
            const activeShop = localStorage.getItem('active_shop') || 'All Shops';

            if (session || localSession === 'active') {
                if (!session && role === 'admin') {
                    try {
                        await window.SupabaseAuth.signIn('ihm.irfan03@gmail.com', 'admin@irfan');
                    } catch (e) {
                        console.warn('Background session connect notice:', e.message);
                    }
                }

                this.updateSettingsSessionDisplay(role, activeShop);

                if (role === 'admin') {
                    sessionStorage.setItem('unlocked_with_admin_pin', 'true');
                } else {
                    sessionStorage.setItem('unlocked_with_admin_pin', 'false');
                }

                this.hideLogin();
                this.applyRoleUI(role, activeShop);
                return true;
            } else {
                this.showLogin();
                return false;
            }
        } catch (e) {
            console.error('Session check failed:', e);
            this.showLogin();
            return false;
        }
    },

    updateSettingsSessionDisplay(role, activeShop) {
        const email = localStorage.getItem('zyro_admin_email') || (role === 'admin' ? 'ihm.irfan03@gmail.com' : `${activeShop} Staff`);
        const activeEmailInput = document.getElementById('settings-active-email');
        if (activeEmailInput) activeEmailInput.value = email;

        const roleEl = document.getElementById('settings-active-role');
        if (roleEl) roleEl.textContent = role === 'admin' ? 'Administrator (Full Access)' : 'Shopkeeper / Cashier';

        const branchEl = document.getElementById('settings-active-branch');
        if (branchEl) branchEl.textContent = activeShop;
    },

    handleForgotPassword() {
        if (confirm('Reset local Admin password to default ("admin") and Admin PIN to "admin2468"?')) {
            localStorage.setItem(this.passwordKey, this.defaultPassword);
            localStorage.setItem('zyro_admin_pin', 'admin2468');
            UI.showToast('Local credentials reset to defaults.', 'success');
        }
    },

    handleRecovery() {
        const overlay = document.getElementById('recovery-overlay');
        if (overlay) overlay.style.display = 'none';
    },

    async handleLogin() {
        const emailInput = document.getElementById('admin-login-email');
        const passwordInput = document.getElementById('admin-password');
        const errorMsg = document.getElementById('login-error');
        const submitBtn = document.querySelector('#login-form button[type="submit"]');
        const roleSelection = document.getElementById('login-role-selection')?.value || 'admin';
        const shopSelect = document.getElementById('login-shop-select');

        const originalText = submitBtn.textContent;
        submitBtn.textContent = 'Signing in...';
        submitBtn.disabled = true;

        const email = emailInput ? emailInput.value.trim() : '';
        const password = passwordInput ? passwordInput.value.trim() : '';
        const adminPin = localStorage.getItem('zyro_admin_pin') || 'admin2468';
        const shopPin = localStorage.getItem('zyro_shop_pin') || 'shop1234';
        const localPwd = localStorage.getItem(this.passwordKey) || this.defaultPassword;

        try {
            if (roleSelection === 'shopkeeper') {
                const chosenShop = shopSelect ? shopSelect.value : 'Wholesale Shop';
                const isValidShopPin = (
                    password === shopPin ||
                    password === 'shop1234' ||
                    password === 'Wholesale@' ||
                    password === 'shop2@' ||
                    password === 'shop3@' ||
                    password === adminPin ||
                    password === 'admin@irfan'
                );

                if (!isValidShopPin) {
                    throw new Error('Incorrect Shop PIN. Please check with your administrator.');
                }

                const shopAccounts = {
                    'Wholesale Shop': { email: 'wholesale@ihm.com', password: 'Wholesale@' },
                    'Shop 2': { email: 'shop2@ihm.com', password: 'shop2@' },
                    'Shop 3': { email: 'shop3@ihm.com', password: 'shop3@' }
                };
                const shopCred = shopAccounts[chosenShop] || shopAccounts['Wholesale Shop'];

                try {
                    await window.SupabaseAuth.signIn(shopCred.email, shopCred.password);
                } catch (err) {
                    console.warn('Supabase shopkeeper auth notice:', err.message);
                }

                localStorage.setItem('zyro_admin_email', `${chosenShop} Staff`);
                localStorage.setItem(this.sessionKey, 'active');
                localStorage.setItem('user_role', 'shopkeeper');
                localStorage.setItem('active_shop', chosenShop);
                sessionStorage.setItem('unlocked_with_admin_pin', 'false');

                this.updateSettingsSessionDisplay('shopkeeper', chosenShop);
                this.hideLogin();
                this.applyRoleUI('shopkeeper', chosenShop);

                await Store.init();
                if (window.Udhaar && window.Udhaar.refresh) await window.Udhaar.refresh();
                if (window.Employees && window.Employees.refresh) await window.Employees.refresh();
                UI.showPage('pos');

                passwordInput.value = '';
                if (errorMsg) errorMsg.style.display = 'none';
            } else {
                const isValidAdminLocal = (
                    password === adminPin ||
                    password === localPwd ||
                    password === 'admin@irfan'
                );
                const loginEmail = (email && email.includes('@')) ? email : 'ihm.irfan03@gmail.com';
                const loginPassword = (password === adminPin || password === localPwd) ? 'admin@irfan' : password;

                let supabaseAuthed = false;
                try {
                    await window.SupabaseAuth.signIn(loginEmail, loginPassword);
                    supabaseAuthed = true;
                } catch (err) {
                    if (!isValidAdminLocal) {
                        throw new Error('Invalid admin email or password.');
                    }
                    try {
                        await window.SupabaseAuth.signIn('ihm.irfan03@gmail.com', 'admin@irfan');
                        supabaseAuthed = true;
                    } catch (e) {
                        console.warn('Fallback admin Supabase auth error:', e.message);
                    }
                }

                if (!supabaseAuthed && !isValidAdminLocal) {
                    throw new Error('Authentication failed.');
                }

                const activeShop = localStorage.getItem('active_shop') || 'All Shops';
                localStorage.setItem('zyro_admin_email', loginEmail);
                localStorage.setItem(this.sessionKey, 'active');
                localStorage.setItem('user_role', 'admin');
                localStorage.setItem('active_shop', activeShop);
                sessionStorage.setItem('unlocked_with_admin_pin', 'true');

                this.updateSettingsSessionDisplay('admin', activeShop);
                this.hideLogin();
                this.applyRoleUI('admin', activeShop);

                await Store.init();
                if (window.Udhaar && window.Udhaar.refresh) await window.Udhaar.refresh();
                if (window.Employees && window.Employees.refresh) await window.Employees.refresh();
                UI.showPage('dashboard');

                passwordInput.value = '';
                if (errorMsg) errorMsg.style.display = 'none';
            }
        } catch (error) {
            if (errorMsg) {
                errorMsg.textContent = error.message || 'Verification failed. Incorrect credentials.';
                errorMsg.style.display = 'block';
            }
            if (passwordInput) passwordInput.value = '';
        } finally {
            submitBtn.textContent = originalText;
            submitBtn.disabled = false;
        }
    },

    applyRoleUI(role, activeShop) {
        const shopSelector = document.getElementById('global-shop-selector');
        const roleBadge = document.getElementById('sidebar-role-badge');
        const navDashboard = document.getElementById('nav-dashboard');
        const navPos = document.getElementById('nav-pos');
        const navReceipts = document.getElementById('nav-receipts');
        const navAttention = document.getElementById('nav-attention');
        const navLedger = document.getElementById('nav-ledger');
        const navUdhaar = document.getElementById('nav-udhaar');

        if (role === 'admin') {
            if (shopSelector) {
                shopSelector.style.display = 'block';
                shopSelector.value = activeShop;
            }
            if (roleBadge) {
                roleBadge.innerHTML = `<i class="fas fa-shield-alt"></i><span>Admin &middot; ${UI.escapeHtml(activeShop)}</span>`;
            }
            if (navDashboard) navDashboard.style.display = 'flex';
            if (navPos) navPos.style.display = 'flex';
            if (navReceipts) navReceipts.style.display = 'flex';
            if (navAttention) navAttention.style.display = 'flex';
            if (navLedger) {
                navLedger.style.display = 'flex';
                const ledgerText = document.getElementById('nav-ledger-text');
                const ledgerTitle = document.getElementById('ledger-page-title');
                if (ledgerText) ledgerText.textContent = 'Admin Ledger';
                if (ledgerTitle) ledgerTitle.textContent = 'Admin Ledger';
            }
        } else {
            if (shopSelector) shopSelector.style.display = 'none';
            if (roleBadge) {
                roleBadge.innerHTML = `<i class="fas fa-store"></i><span>${UI.escapeHtml(activeShop)} Staff</span>`;
            }
            if (navPos) navPos.style.display = 'flex';
            if (navReceipts) navReceipts.style.display = 'flex';
            if (navAttention) navAttention.style.display = 'none';
            if (navDashboard) navDashboard.style.display = 'none';
            if (navLedger) {
                navLedger.style.display = 'flex';
                const ledgerText = document.getElementById('nav-ledger-text');
                const ledgerTitle = document.getElementById('ledger-page-title');
                if (ledgerText) ledgerText.textContent = 'Product Ledger';
                if (ledgerTitle) ledgerTitle.textContent = 'Product Ledger';
            }
        }

        if (navUdhaar) navUdhaar.style.display = 'flex';

        if (window.isCostPriceAllowed && !window.isCostPriceAllowed()) {
            document.body.classList.add('non-admin');
        } else {
            document.body.classList.remove('non-admin');
        }
    },

    async handleLogout() {
        if (!confirm('Are you sure you want to sign out of IHM Shop?')) return;

        try {
            await window.SupabaseAuth.signOut();
        } catch (e) {
            console.warn('Logout notice:', e.message);
        }

        localStorage.removeItem(this.sessionKey);
        localStorage.removeItem('zyro_admin_email');
        localStorage.removeItem('user_role');
        localStorage.removeItem('active_shop');
        sessionStorage.removeItem('unlocked_with_admin_pin');

        if (window.Ledger) Ledger.resetAuth();
        this.showLogin();
    },

    showLogin() {
        const overlay = document.getElementById('login-overlay');
        if (overlay) overlay.style.display = 'flex';
    },

    hideLogin() {
        const overlay = document.getElementById('login-overlay');
        if (overlay) overlay.style.display = 'none';
    }
};

document.addEventListener('DOMContentLoaded', async () => {
    UI.init();
    Dashboard.init();
    Analytics.init();
    Ledger.init();
    Inventory.init();
    Accessories.init();
    POS.init();
    Receipts.init();
    Attention.init();

    const isAuthenticated = await Auth.init();

    if (isAuthenticated) {
        await Store.init();
        await Udhaar.init();
        if (window.Employees) await Employees.init();

        const initRole = localStorage.getItem('user_role') || 'admin';
        UI.showPage(initRole === 'admin' ? 'dashboard' : 'pos');
    } else {
        await Udhaar.init();
        if (window.Employees) await Employees.init();
    }
});

window.Auth = Auth;

window.switchShop = function(shopName) {
    localStorage.setItem('active_shop', shopName);
    window.location.reload();
};
