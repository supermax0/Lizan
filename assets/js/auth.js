import { STORAGE_KEYS, StorageService } from "./storage.js";
import { Roles } from "./roles.js";
import { Utils } from "./utils.js";

function cloneSession(session) {
  return session ? JSON.parse(JSON.stringify(session)) : null;
}

const PAGE_PERMISSIONS = {
  dashboard: ["dashboard.view"],
  sales: ["sales.use"],
  inventory: ["inventory.manage", "sales.use"],
  expenses: ["expenses.manage"],
  reports: ["reports.view"],
  users: ["users.manage"],
  customers: ["customers.manage", "customers.manage_light"],
  offers: ["sales.use"],
  calendar: ["bookings.use"],
  cashbox: ["cashbox.view"],
  logs: ["logs.view"],
  settings: ["settings.manage"],
};

export class AuthService {
  static getSession() {
    const raw = localStorage.getItem(STORAGE_KEYS.SESSION);
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw);
    } catch (error) {
      localStorage.removeItem(STORAGE_KEYS.SESSION);
      return null;
    }
  }

  static setSession(session) {
    localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(session));
  }

  static clearSession() {
    localStorage.removeItem(STORAGE_KEYS.SESSION);
  }

  static async login(username, password) {
    StorageService.initialize();
    const users = StorageService.getUsers();
    const normalized = Utils.normalizeText(username);

    const user = users.find((entry) => Utils.normalizeText(entry.username) === normalized);
    if (!user) {
      throw new Error("اسم المستخدم أو كلمة المرور غير صحيحة.");
    }

    const matches = await Utils.verifyPassword(user.passwordHash, password);
    if (!matches) {
      throw new Error("اسم المستخدم أو كلمة المرور غير صحيحة.");
    }

    // ترحيل تلقائي للحسابات القديمة ذات hash البسيط.
    if (Utils.isLegacyPasswordHash(user.passwordHash) && Utils.supportsSecurePasswordHashing()) {
      await StorageService.upgradeUserPasswordHash(user.id, password, user.id);
    }

    const session = {
      userId: user.id,
      role: user.role,
      name: user.name,
      username: user.username,
      loginAt: new Date().toISOString(),
    };
    this.setSession(session);
    return cloneSession(session);
  }

  static getCurrentUser() {
    const session = this.getSession();
    if (!session?.userId) {
      return null;
    }
    const user = StorageService.getUsers().find((entry) => entry.id === session.userId);
    if (!user) {
      this.clearSession();
      return null;
    }
    return user;
  }

  static canAccess(page, role) {
    const user = { role };
    const required = PAGE_PERMISSIONS[page];
    if (!required) return true;
    return Roles.userHasAnyPermission(user, required);
  }

  static requireAuth() {
    const user = this.getCurrentUser();
    if (!user) {
      window.location.href = "login.html";
      return null;
    }
    return user;
  }

  static guardPage(page) {
    if (page === "login") {
      const user = this.getCurrentUser();
      if (user) {
        window.location.href = "index.html";
      }
      return null;
    }

    const user = this.requireAuth();
    if (!user) {
      return null;
    }

    if (!this.canAccess(page, user.role)) {
      window.location.href = "index.html";
      return null;
    }
    return user;
  }

  static logout() {
    this.clearSession();
    window.location.href = "login.html";
  }
}
