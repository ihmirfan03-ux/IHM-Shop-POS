window.isCostPriceAllowed = function() {
    if (localStorage.getItem('user_role') === 'admin') return true;
    if (sessionStorage.getItem('unlocked_with_admin_pin') === 'true') return true;
    return false;
};

const Auth = {
    sessionKey: 'ihm_auth_session_v2',
    adminPinHashKey: 'ihm_admin_pin_hash',
    shopPinHashKey: 'ihm_shop_pin_hash',

    async init() {
        // Remove any legacy plaintext password/PIN keys from browser storage
        localStorage.removeItem('zyro_admin_password');
        localStorage.removeItem('zyro_admin_pin');
        localStorage.removeItem('zyro_shop_pin');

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
            changePwdForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                if (localStorage.getItem('user_role') !== 'admin') {
                    UI.showToast('Only administrators can change account passwords.', 'error');
                    return;
                }
                const currentPwd = document.getElementById('current-password')?.value || '';
                const newPwd = document.getElementById('new-password')?.value || '';

                const pwdErr = UI.validateStrongPassword(newPwd);
                if (pwdErr) {
                    UI.showToast(pwdErr, 'error');
                    return;
                }

                const submitBtn = changePwdForm.querySelector('button[type="submit"]');
                if (submitBtn) submitBtn.disabled = true;

                try {
                    const session = await window.SupabaseAuth.getSession();
                    if (!session?.user?.email) {
                        throw new Error('Active Supabase session required to update password.');
                    }
                    // Verify current password with server-side Supabase Auth first
                    await window.SupabaseAuth.signIn(session.user.email, currentPwd);
                    const { error } = await window.supabaseClient.auth.updateUser({ password: newPwd });
                    if (error) throw error;

                    UI.showToast('Account password updated securely on Supabase.', 'success');
                    changePwdForm.reset();
                } catch (err) {
                    UI.showToast(err.message || 'Password update failed. Verify current password.', 'error');
                } finally {
                    if (submitBtn) submitBtn.disabled = false;
                }
            });
        }

        const changePinsForm = document.getElementById('change-pins-form');
        const adminPinInput = document.getElementById('setting-admin-pin');
        const shopPinInput = document.getElementById('setting-shop-pin');

        if (adminPinInput) {
            adminPinInput.value = '';
            adminPinInput.type = 'password';
            adminPinInput.placeholder = localStorage.getItem(this.adminPinHashKey) ? '•••••••• (Configured)' : 'Set 6+ char Admin PIN';
        }
        if (shopPinInput) {
            shopPinInput.value = '';
            shopPinInput.type = 'password';
            shopPinInput.placeholder = localStorage.getItem(this.shopPinHashKey) ? '•••••••• (Configured)' : 'Set 6+ char Shop PIN';
        }

        if (changePinsForm) {
            changePinsForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                if (localStorage.getItem('user_role') !== 'admin') {
                    UI.showToast('Only administrators can configure Security PINs.', 'error');
                    return;
                }

                const newAdminPin = adminPinInput ? adminPinInput.value.trim() : '';
                const newShopPin = shopPinInput ? shopPinInput.value.trim() : '';

                if (!newAdminPin && !newShopPin) {
                    UI.showToast('Enter a new Admin PIN or Shop PIN to update.', 'error');
                    return;
                }

                if (newAdminPin) {
                    const err = UI.validateStrongPin(newAdminPin);
                    if (err) { UI.showToast(`Admin PIN: ${err}`, 'error'); return; }
                    const hash = await UI.hashSecret(newAdminPin);
                    localStorage.setItem(this.adminPinHashKey, hash);
                    adminPinInput.value = '';
                    adminPinInput.placeholder = '•••••••• (Configured)';
                }

                if (newShopPin) {
                    const err = UI.validateStrongPin(newShopPin);
                    if (err) { UI.showToast(`Shop PIN: ${err}`, 'error'); return; }
                    const hash = await UI.hashSecret(newShopPin);
                    localStorage.setItem(this.shopPinHashKey, hash);
                    shopPinInput.value = '';
                    shopPinInput.placeholder = '•••••••• (Configured)';
                }

                UI.showToast('Security PINs hashed and saved securely.', 'success');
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

    async resolveUserProfile(user) {
        let role = 'shopkeeper';
        let shopName = 'Wholesale Shop';
        let shopId = null;

        try {
            const profile = await window.SupabaseAuth.getProfile(user.id);
            if (profile) {
                role = profile.role === 'admin' ? 'admin' : 'shopkeeper';
                shopId = profile.shop_id || null;
                if (shopId) {
                    const { data: shopRow } = await window.supabaseClient
                        .from('shops')
                        .select('name')
                        .eq('id', shopId)
                        .single();
                    if (shopRow?.name) shopName = shopRow.name;
                }
            }
        } catch (err) {
            console.warn('Profile resolution notice:', err.message);
            if (user.user_metadata?.role === 'admin') {
                role = 'admin';
            }
        }

        return { role, shopName, shopId };
    },

    async checkSession() {
        const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
        const offlineProfile = window.LocalDB ? await LocalDB.getSetting('offline_user_profile', null) : null;
        const hasValidOfflineSession = Boolean(
            localStorage.getItem(this.sessionKey) === 'active' &&
            offlineProfile &&
            offlineProfile.userId &&
            offlineProfile.expiresAt > Date.now()
        );

        if (!isOnline) {
            if (hasValidOfflineSession) {
                const role = offlineProfile.role === 'admin' ? 'admin' : 'shopkeeper';
                const activeShop = role === 'admin'
                    ? (localStorage.getItem('active_shop') || 'All Shops')
                    : (offlineProfile.shopName || 'Wholesale Shop');

                localStorage.setItem('zyro_admin_email', offlineProfile.email || '');
                localStorage.setItem('user_role', role);
                localStorage.setItem('active_shop', activeShop);
                sessionStorage.setItem('unlocked_with_admin_pin', role === 'admin' ? 'true' : 'false');

                this.updateSettingsSessionDisplay(role, activeShop);
                this.hideLogin();
                this.applyRoleUI(role, activeShop);
                return true;
            }
            this.showLogin();
            return false;
        }

        try {
            const session = await window.SupabaseAuth.getSession();
            if (!session || !session.user) {
                this.clearClientSessionState();
                this.showLogin();
                return false;
            }

            const { role, shopName, shopId } = await this.resolveUserProfile(session.user);
            const activeShop = role === 'admin'
                ? (localStorage.getItem('active_shop') || 'All Shops')
                : shopName;

            localStorage.setItem(this.sessionKey, 'active');
            localStorage.setItem('zyro_admin_email', session.user.email || '');
            localStorage.setItem('user_role', role);
            localStorage.setItem('active_shop', activeShop);
            sessionStorage.setItem('unlocked_with_admin_pin', role === 'admin' ? 'true' : 'false');

            // Refresh authorized offline profile window (7 days)
            if (window.LocalDB) {
                const existing = await LocalDB.getSetting('offline_user_profile', null);
                await LocalDB.setSetting('offline_user_profile', {
                    userId: session.user.id,
                    email: String(session.user.email || '').toLowerCase(),
                    role: role,
                    shopName: shopName,
                    shopId: shopId,
                    pwdHash: (existing && existing.userId === session.user.id) ? existing.pwdHash : null,
                    authorizedAt: Date.now(),
                    expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000
                });
            }

            this.updateSettingsSessionDisplay(role, activeShop);
            this.hideLogin();
            this.applyRoleUI(role, activeShop);
            return true;
        } catch (e) {
            console.warn('Session check network fallback:', e.message);
            if (hasValidOfflineSession) {
                const role = offlineProfile.role === 'admin' ? 'admin' : 'shopkeeper';
                const activeShop = role === 'admin'
                    ? (localStorage.getItem('active_shop') || 'All Shops')
                    : (offlineProfile.shopName || 'Wholesale Shop');
                localStorage.setItem('user_role', role);
                localStorage.setItem('active_shop', activeShop);
                sessionStorage.setItem('unlocked_with_admin_pin', role === 'admin' ? 'true' : 'false');
                this.updateSettingsSessionDisplay(role, activeShop);
                this.hideLogin();
                this.applyRoleUI(role, activeShop);
                return true;
            }
            this.showLogin();
            return false;
        }
    },

    clearClientSessionState() {
        localStorage.removeItem(this.sessionKey);
        localStorage.removeItem('zyro_admin_session');
        localStorage.removeItem('zyro_admin_email');
        localStorage.removeItem('user_role');
        localStorage.removeItem('active_shop');
        sessionStorage.removeItem('unlocked_with_admin_pin');
    },

    updateSettingsSessionDisplay(role, activeShop) {
        const email = localStorage.getItem('zyro_admin_email') || (role === 'admin' ? 'Administrator' : `${activeShop} Staff`);
        const activeEmailInput = document.getElementById('settings-active-email');
        if (activeEmailInput) activeEmailInput.value = email;

        const roleEl = document.getElementById('settings-active-role');
        if (roleEl) roleEl.textContent = role === 'admin' ? 'Administrator (Full Access)' : 'Shopkeeper / Cashier';

        const branchEl = document.getElementById('settings-active-branch');
        if (branchEl) branchEl.textContent = activeShop;
    },

    async handleForgotPassword() {
        const emailInput = document.getElementById('admin-login-email');
        const email = (emailInput?.value || '').trim() || prompt('Enter your registered account email to receive a Supabase password reset link:');
        if (!email || !email.includes('@')) {
            UI.showToast('Please enter a valid account email address.', 'error');
            return;
        }
        try {
            const { error } = await window.supabaseClient.auth.resetPasswordForEmail(email);
            if (error) throw error;
            UI.showToast(`Password reset email sent to ${email}.`, 'success');
        } catch (err) {
            UI.showToast(err.message || 'Unable to send reset email.', 'error');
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
        submitBtn.textContent = 'Verifying...';
        submitBtn.disabled = true;

        const enteredEmail = emailInput ? emailInput.value.trim() : '';
        const password = passwordInput ? passwordInput.value : '';

        try {
            if (!password) {
                throw new Error('Password is required.');
            }

            let loginEmail = enteredEmail;
            if (roleSelection === 'shopkeeper') {
                const chosenShop = shopSelect ? shopSelect.value : 'Wholesale Shop';
                const branchEmails = {
                    'Wholesale Shop': 'wholesale@ihm.com',
                    'Shop 2': 'shop2@ihm.com',
                    'Shop 3': 'shop3@ihm.com'
                };
                loginEmail = enteredEmail && enteredEmail.includes('@')
                    ? enteredEmail
                    : (branchEmails[chosenShop] || 'wholesale@ihm.com');
            } else {
                if (!loginEmail || !loginEmail.includes('@')) {
                    throw new Error('Please enter your administrator email address.');
                }
            }

            const normalizedEmail = loginEmail.toLowerCase();
            const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

            if (!isOnline) {
                // Strict Offline Auth Policy: ONLY previously authorized user on this device within valid window
                const offlineProfile = window.LocalDB ? await LocalDB.getSetting('offline_user_profile', null) : null;
                if (!offlineProfile || !offlineProfile.pwdHash || offlineProfile.expiresAt <= Date.now()) {
                    throw new Error('Offline login is only permitted for previously authorized staff on this device. Connect to the internet to authenticate.');
                }
                const enteredHash = await UI.hashSecret(`${normalizedEmail}::${password}`);
                if (offlineProfile.email !== normalizedEmail || offlineProfile.pwdHash !== enteredHash) {
                    throw new Error('Invalid offline credentials or unauthorized account for this device.');
                }
                if (roleSelection === 'admin' && offlineProfile.role !== 'admin') {
                    throw new Error('Access denied: This account does not have Administrator privileges.');
                }

                const role = offlineProfile.role === 'admin' ? 'admin' : 'shopkeeper';
                const activeShop = role === 'admin'
                    ? (localStorage.getItem('active_shop') || 'All Shops')
                    : (offlineProfile.shopName || 'Wholesale Shop');

                localStorage.setItem(this.sessionKey, 'active');
                localStorage.setItem('zyro_admin_email', offlineProfile.email);
                localStorage.setItem('user_role', role);
                localStorage.setItem('active_shop', activeShop);
                sessionStorage.setItem('unlocked_with_admin_pin', role === 'admin' ? 'true' : 'false');

                this.updateSettingsSessionDisplay(role, activeShop);
                this.hideLogin();
                this.applyRoleUI(role, activeShop);

                await Store.init();
                if (window.Udhaar && window.Udhaar.refresh) await window.Udhaar.refresh();
                if (window.Employees && window.Employees.refresh) await window.Employees.refresh();
                UI.showPage(role === 'admin' ? 'dashboard' : 'pos', true);
                UI.showToast('Signed in using authorized Offline Session.', 'info');
                if (passwordInput) passwordInput.value = '';
                if (errorMsg) errorMsg.style.display = 'none';
                return;
            }

            // Strictly server-side authentication via Supabase Auth when online
            const authData = await window.SupabaseAuth.signIn(loginEmail, password);
            if (!authData?.user) {
                throw new Error('Authentication failed.');
            }

            // Always derive authoritative role & assigned shop from database profiles
            const { role, shopName, shopId } = await this.resolveUserProfile(authData.user);

            if (roleSelection === 'admin' && role !== 'admin') {
                await window.SupabaseAuth.signOut();
                throw new Error('Access denied: This account does not have Administrator privileges.');
            }

            const activeShop = role === 'admin'
                ? (localStorage.getItem('active_shop') || 'All Shops')
                : shopName;

            localStorage.setItem(this.sessionKey, 'active');
            localStorage.setItem('zyro_admin_email', authData.user.email || loginEmail);
            localStorage.setItem('user_role', role);
            localStorage.setItem('active_shop', activeShop);
            sessionStorage.setItem('unlocked_with_admin_pin', role === 'admin' ? 'true' : 'false');

            // Store salted SHA-256 hash for authorized offline unlock (never plaintext)
            if (window.LocalDB) {
                const pwdHash = await UI.hashSecret(`${normalizedEmail}::${password}`);
                await LocalDB.setSetting('offline_user_profile', {
                    userId: authData.user.id,
                    email: normalizedEmail,
                    role: role,
                    shopName: shopName,
                    shopId: shopId,
                    pwdHash: pwdHash,
                    authorizedAt: Date.now(),
                    expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000
                });
            }

            this.updateSettingsSessionDisplay(role, activeShop);
            this.hideLogin();
            this.applyRoleUI(role, activeShop);

            await Store.init();
            if (window.Udhaar && window.Udhaar.refresh) await window.Udhaar.refresh();
            if (window.Employees && window.Employees.refresh) await window.Employees.refresh();
            if (window.SyncEngine) SyncEngine.syncNow({ silent: true });

            UI.showPage(role === 'admin' ? 'dashboard' : 'pos', true);

            if (passwordInput) passwordInput.value = '';
            if (errorMsg) errorMsg.style.display = 'none';
        } catch (error) {
            if (errorMsg) {
                errorMsg.textContent = error.message || 'Invalid email or password.';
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
        const navCategories = document.getElementById('nav-categories');
        const navPos = document.getElementById('nav-pos');
        const navReceipts = document.getElementById('nav-receipts');
        const navAttention = document.getElementById('nav-attention');
        const navAnalytics = document.getElementById('nav-analytics');
        const navLedger = document.getElementById('nav-ledger');
        const navUdhaar = document.getElementById('nav-udhaar');
        const navSettings = document.getElementById('nav-settings');

        if (role === 'admin') {
            if (shopSelector) {
                shopSelector.style.display = 'block';
                shopSelector.value = activeShop;
            }
            if (roleBadge) {
                roleBadge.innerHTML = `<i class="fas fa-shield-alt"></i><span>Admin &middot; ${UI.escapeHtml(activeShop)}</span>`;
            }
            if (navDashboard) navDashboard.style.display = 'flex';
            if (navCategories) navCategories.style.display = 'flex';
            if (navPos) navPos.style.display = 'flex';
            if (navReceipts) navReceipts.style.display = 'flex';
            if (navAttention) navAttention.style.display = 'flex';
            if (navAnalytics) navAnalytics.style.display = 'flex';
            if (navSettings) navSettings.style.display = 'flex';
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
            if (navDashboard) navDashboard.style.display = 'none';
            if (navCategories) navCategories.style.display = 'none';
            if (navAttention) navAttention.style.display = 'none';
            if (navAnalytics) navAnalytics.style.display = 'none';
            if (navSettings) navSettings.style.display = 'none';
            if (navLedger) {
                navLedger.style.display = 'flex';
                const ledgerText = document.getElementById('nav-ledger-text');
                const ledgerTitle = document.getElementById('ledger-page-title');
                if (ledgerText) ledgerText.textContent = 'Product Ledger';
                if (ledgerTitle) ledgerTitle.textContent = 'Product Ledger';
            }
        }

        if (navUdhaar) navUdhaar.style.display = 'flex';
        const navSync = document.getElementById('nav-sync');
        if (navSync) navSync.style.display = 'flex';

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

        this.clearClientSessionState();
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
    if (window.LocalDB) await LocalDB.init();
    UI.init();
    if (window.SyncEngine) await SyncEngine.init();
    Dashboard.init();
    if (window.Categories) Categories.init();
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
        if (window.SyncEngine) await SyncEngine.refreshStatusUI();

        const initRole = localStorage.getItem('user_role') || 'shopkeeper';
        const hashPage = String(window.location.hash || '').replace(/^#/, '').trim();
        const defaultPage = initRole === 'admin' ? 'dashboard' : 'pos';
        const startPage = (hashPage && UI.pages.includes(hashPage) && UI.isPageAllowedForRole(hashPage, initRole))
            ? hashPage
            : defaultPage;
        UI.showPage(startPage, false);
    } else {
        await Udhaar.init();
        if (window.Employees) await Employees.init();
    }
});

window.Auth = Auth;

window.switchShop = function(shopName) {
    if (localStorage.getItem('user_role') !== 'admin') {
        UI.showToast('Only administrators can switch branches.', 'error');
        return;
    }
    localStorage.setItem('active_shop', shopName);
    window.location.reload();
};
