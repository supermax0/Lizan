import { Utils } from "./utils.js";
import { backupToCloud } from "./firestore-backup.js";

export const STORAGE_KEYS = {
  DB: "lizan_accounting_db_v1",
  SESSION: "lizan_accounting_session_v1",
};

export const APP_CONFIG = {
  lowStockThreshold: 5,
};

const REQUIRED_ARRAY_KEYS = [
  "users",
  "customers",
  "products",
  "services",
  "sales",
  "bookings",
  "expenses",
  "logs",
  "branches",
  "invoices",
  "cashboxEntries",
  "settings",
  "offers",
  "offerCategories",
];

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

let lastCloudBackupAt = 0;
function maybeBackupToCloud(db) {
  const now = Date.now();
  // لا نرسل للـ Firestore أكثر من مرة كل 3 ثوانٍ (للمزامنة الفورية)
  if (now - lastCloudBackupAt < 3000) return;
  lastCloudBackupAt = now;
  backupToCloud(db).catch(() => { });
}

function buildDefaultUsers() {
  return [
    {
      id: Utils.uuid(),
      name: "مدير النظام",
      username: "admin",
      passwordHash: Utils.simpleHash("admin123"),
      role: "super_admin",
      branchId: "default",
      createdAt: Utils.nowISO(),
    },
    {
      id: Utils.uuid(),
      name: "موظف النظام",
      username: "employee",
      passwordHash: Utils.simpleHash("emp123"),
      role: "sales",
      branchId: "default",
      createdAt: Utils.nowISO(),
    },
  ];
}

function buildInitialDB() {
  return {
    meta: {
      version: 1,
      createdAt: Utils.nowISO(),
      updatedAt: Utils.nowISO(),
    },
    users: buildDefaultUsers(),
    branches: [],
    customers: [],
    products: [],
    services: [],
    sales: [],
    bookings: [],
    expenses: [],
    invoices: [],
    logs: [],
    cashboxEntries: [],
    offers: [],
    offerCategories: [],
    settings: [
      {
        id: "default",
        baseCurrency: "IQD",
        secondaryCurrency: "USD",
        exchangeRate: 0,
        autoLogoutMinutes: 15,
        autoBackup: "off",
        defaultBranch: "الفرع الرئيسي",
        centerName: "Lizan Accounting",
        centerShortName: "",
        createdAt: Utils.nowISO(),
        updatedAt: Utils.nowISO(),
      },
    ],
  };
}

function asISODate(dateValue) {
  const parsed = new Date(dateValue);
  if (Number.isNaN(parsed.getTime())) {
    return "";
  }
  return parsed.toISOString().slice(0, 10);
}

function normalizePhone(value) {
  return String(value ?? "")
    .replace(/\D/g, "")
    .slice(0, 11);
}

function isValidPhone(value) {
  return /^\d{11}$/.test(String(value ?? ""));
}

export class StorageService {
  static initialize() {
    const db = this.loadDB();
    let changed = false;

    if (!db.meta || typeof db.meta !== "object") {
      db.meta = {
        version: 1,
        createdAt: Utils.nowISO(),
        updatedAt: Utils.nowISO(),
      };
      changed = true;
    }

    for (const key of REQUIRED_ARRAY_KEYS) {
      if (!Array.isArray(db[key])) {
        db[key] = [];
        changed = true;
      }
    }

    if (db.users.length === 0) {
      db.users = buildDefaultUsers();
      changed = true;
    }

    if (!db.users.some((user) => user.role === "super_admin")) {
      db.users.push({
        id: Utils.uuid(),
        name: "Admin Recovery",
        username: `admin-${Date.now()}`,
        passwordHash: Utils.simpleHash("admin123"),
        role: "super_admin",
        branchId: "default",
        createdAt: Utils.nowISO(),
      });
      changed = true;
    }

    if (changed) {
      this.saveDB(db);
    }
  }

  static loadDB() {
    const raw = localStorage.getItem(STORAGE_KEYS.DB);
    if (!raw) {
      const initial = buildInitialDB();
      localStorage.setItem(STORAGE_KEYS.DB, JSON.stringify(initial));
      return initial;
    }

    try {
      return JSON.parse(raw);
    } catch (error) {
      const fallback = buildInitialDB();
      localStorage.setItem(STORAGE_KEYS.DB, JSON.stringify(fallback));
      return fallback;
    }
  }

  static saveDB(db) {
    const next = deepClone(db);
    next.meta = next.meta || {};
    next.meta.version = 1;
    next.meta.createdAt = next.meta.createdAt || Utils.nowISO();
    next.meta.updatedAt = Utils.nowISO();
    localStorage.setItem(STORAGE_KEYS.DB, JSON.stringify(next));
    maybeBackupToCloud(next);
  }

  static getDB() {
    this.initialize();
    return deepClone(this.loadDB());
  }

  static transaction(handler) {
    this.initialize();
    const db = this.loadDB();
    const result = handler(db);
    this.saveDB(db);
    return deepClone(result);
  }

  static appendLog(db, action, details = {}, userId = null) {
    db.logs.push({
      id: Utils.uuid(),
      action,
      details,
      userId,
      createdAt: Utils.nowISO(),
    });
  }

  static exportDB() {
    return this.getDB();
  }

  static importDB(payload) {
    if (!payload || typeof payload !== "object") {
      throw new Error("بيانات الاستيراد غير صحيحة.");
    }

    const next = {
      meta: {
        version: 1,
        createdAt: payload?.meta?.createdAt || Utils.nowISO(),
        updatedAt: Utils.nowISO(),
      },
    };

    for (const key of REQUIRED_ARRAY_KEYS) {
      next[key] = Array.isArray(payload[key]) ? payload[key] : [];
    }

    if (next.users.length === 0) {
      next.users = buildDefaultUsers();
    }

    if (!next.users.some((user) => user.role === "super_admin")) {
      next.users.push({
        id: Utils.uuid(),
        name: "Admin Recovery",
        username: `admin-${Date.now()}`,
        passwordHash: Utils.simpleHash("admin123"),
        role: "super_admin",
        branchId: "default",
        createdAt: Utils.nowISO(),
      });
    }

    localStorage.setItem(STORAGE_KEYS.DB, JSON.stringify(next));
  }

  static getUsers() {
    return this.getDB().users;
  }

  static getSettings() {
    const db = this.getDB();
    const [settings] = Array.isArray(db.settings) && db.settings.length ? db.settings : buildInitialDB().settings;
    return settings;
  }

  static updateSettings(patch, actorUserId = null) {
    return this.transaction((db) => {
      if (!Array.isArray(db.settings) || db.settings.length === 0) {
        db.settings = buildInitialDB().settings;
      }
      const current = db.settings[0];
      const next = {
        ...current,
        ...patch,
        updatedAt: Utils.nowISO(),
      };
      db.settings[0] = next;
      this.appendLog(db, "settings.update", { settingsId: next.id }, actorUserId);
      return next;
    });
  }

  static async addUser({ name, username, password, role }, actorUserId = null) {
    const cleanName = String(name ?? "").trim();
    const cleanUsername = String(username ?? "").trim();
    const cleanRole = role || "sales";

    if (!cleanName || !cleanUsername || !password) {
      throw new Error("بيانات المستخدم غير مكتملة.");
    }

    const passwordHash = await Utils.hashPassword(password);

    return this.transaction((db) => {
      const normalizedUsername = Utils.normalizeText(cleanUsername);
      const exists = db.users.some((user) => Utils.normalizeText(user.username) === normalizedUsername);
      if (exists) {
        throw new Error("اسم المستخدم موجود مسبقًا.");
      }

      const user = {
        id: Utils.uuid(),
        name: cleanName,
        username: cleanUsername,
        passwordHash,
        role: cleanRole,
        branchId: "default",
        createdAt: Utils.nowISO(),
      };

      db.users.push(user);
      this.appendLog(db, "user.add", { targetUserId: user.id, username: user.username, role: user.role }, actorUserId);
      return user;
    });
  }

  static async upgradeUserPasswordHash(userId, plainPassword, actorUserId = null) {
    if (!userId || !plainPassword) {
      return null;
    }

    const nextHash = await Utils.hashPassword(plainPassword);

    return this.transaction((db) => {
      const target = db.users.find((entry) => entry.id === userId);
      if (!target) {
        return null;
      }
      target.passwordHash = nextHash;
      target.updatedAt = Utils.nowISO();
      this.appendLog(db, "user.password.upgrade_hash", { targetUserId: userId }, actorUserId);
      return target;
    });
  }

  static removeUser(targetUserId, actorUserId = null) {
    return this.transaction((db) => {
      const index = db.users.findIndex((user) => user.id === targetUserId);
      if (index < 0) {
        throw new Error("المستخدم غير موجود.");
      }

      const user = db.users[index];
      if (user.role === "super_admin") {
        const adminCount = db.users.filter((entry) => entry.role === "super_admin").length;
        if (adminCount <= 1) {
          throw new Error("لا يمكن حذف آخر حساب Admin.");
        }
      }

      db.users.splice(index, 1);
      this.appendLog(db, "user.remove", { targetUserId }, actorUserId);
      return true;
    });
  }

  static addOrGetCustomer({ name, phone = "" }, actorUserId = null) {
    return this.transaction((db) => {
      const cleanName = String(name ?? "").trim();
      const normalizedPhone = normalizePhone(phone);
      const hasPhoneInput = String(phone ?? "").trim().length > 0;
      if (!cleanName) {
        throw new Error("اسم العميل مطلوب.");
      }

      const normalized = Utils.normalizeText(cleanName);
      const existing = db.customers.find((customer) => Utils.normalizeText(customer.name) === normalized);
      if (existing) {
        const existingPhone = normalizePhone(existing.phone);

        if (hasPhoneInput) {
          if (!isValidPhone(normalizedPhone)) {
            throw new Error("رقم الهاتف يجب أن يكون 11 رقمًا.");
          }
          existing.phone = normalizedPhone;
        } else if (!isValidPhone(existingPhone)) {
          throw new Error("رقم هاتف العميل الحالي غير مكتمل. أدخل رقمًا صحيحًا من 11 رقمًا.");
        } else {
          existing.phone = existingPhone;
        }
        return existing;
      }

      if (!isValidPhone(normalizedPhone)) {
        throw new Error("رقم الهاتف مطلوب ويجب أن يكون 11 رقمًا.");
      }

      const customer = {
        id: Utils.uuid(),
        name: cleanName,
        phone: normalizedPhone,
        createdAt: Utils.nowISO(),
      };
      db.customers.push(customer);
      this.appendLog(db, "customer.add", { customerId: customer.id, name: customer.name }, actorUserId);
      return customer;
    });
  }

  static getCustomers() {
    return this.getDB().customers;
  }

  static getProducts() {
    return this.getDB().products;
  }

  static upsertProduct(payload, actorUserId = null) {
    return this.transaction((db) => {
      const name = String(payload.name ?? "").trim();
      const costPrice = Utils.round2(payload.costPrice);
      const salePrice = Utils.round2(payload.salePrice);
      const quantity = Math.max(0, Math.floor(Utils.toNumber(payload.quantity)));
      const purchaseDate = asISODate(payload.purchaseDate) || asISODate(new Date());

      if (!name) {
        throw new Error("اسم المنتج مطلوب.");
      }

      const normalizedName = Utils.normalizeText(name);
      const nameExists = db.products.some(
        (product) => Utils.normalizeText(product.name) === normalizedName && product.id !== payload.id
      );
      if (nameExists) {
        throw new Error("يوجد منتج بنفس الاسم.");
      }

      if (payload.id) {
        const existing = db.products.find((product) => product.id === payload.id);
        if (!existing) {
          throw new Error("المنتج المطلوب غير موجود.");
        }
        existing.name = name;
        existing.costPrice = costPrice;
        existing.salePrice = salePrice;
        existing.quantity = quantity;
        existing.purchaseDate = purchaseDate;
        existing.updatedAt = Utils.nowISO();
        this.appendLog(db, "product.update", { productId: existing.id }, actorUserId);
        return existing;
      }

      const product = {
        id: Utils.uuid(),
        name,
        costPrice,
        salePrice,
        quantity,
        purchaseDate,
        createdAt: Utils.nowISO(),
        updatedAt: Utils.nowISO(),
      };
      db.products.push(product);
      this.appendLog(db, "product.add", { productId: product.id, name: product.name }, actorUserId);
      return product;
    });
  }

  static removeProduct(productId, actorUserId = null) {
    return this.transaction((db) => {
      const linkedService = db.services.find((service) => service.productId === productId);
      if (linkedService) {
        throw new Error("لا يمكن حذف منتج مرتبط بخدمة.");
      }

      const index = db.products.findIndex((product) => product.id === productId);
      if (index < 0) {
        throw new Error("المنتج غير موجود.");
      }
      db.products.splice(index, 1);
      this.appendLog(db, "product.remove", { productId }, actorUserId);
      return true;
    });
  }

  static getServices() {
    return this.getDB().services;
  }

  static upsertService(payload, actorUserId = null) {
    return this.transaction((db) => {
      const name = String(payload.name ?? "").trim();
      const price = Utils.round2(payload.price);
      let productId = String(payload.productId ?? "").trim();
      let consumedQty = Math.max(0, Math.floor(Utils.toNumber(payload.consumedQty, 0)));

      if (!name) {
        throw new Error("اسم الخدمة مطلوب.");
      }

      if (productId) {
        const linkedProduct = db.products.find((product) => product.id === productId);
        if (!linkedProduct) {
          throw new Error("المنتج المرتبط بالخدمة غير موجود.");
        }
        if (consumedQty < 1) consumedQty = 1;
      } else {
        productId = "";
        consumedQty = 0;
      }

      const normalizedName = Utils.normalizeText(name);
      const nameExists = db.services.some(
        (service) => Utils.normalizeText(service.name) === normalizedName && service.id !== payload.id
      );
      if (nameExists) {
        throw new Error("يوجد خدمة بنفس الاسم.");
      }

      if (payload.id) {
        const existing = db.services.find((service) => service.id === payload.id);
        if (!existing) {
          throw new Error("الخدمة غير موجودة.");
        }
        existing.name = name;
        existing.price = price;
        existing.productId = productId;
        existing.consumedQty = consumedQty;
        existing.updatedAt = Utils.nowISO();
        this.appendLog(db, "service.update", { serviceId: existing.id }, actorUserId);
        return existing;
      }

      const service = {
        id: Utils.uuid(),
        name,
        price,
        productId,
        consumedQty,
        createdAt: Utils.nowISO(),
        updatedAt: Utils.nowISO(),
      };
      db.services.push(service);
      this.appendLog(db, "service.add", { serviceId: service.id, name: service.name }, actorUserId);
      return service;
    });
  }

  static removeService(serviceId, actorUserId = null) {
    return this.transaction((db) => {
      const index = db.services.findIndex((service) => service.id === serviceId);
      if (index < 0) {
        throw new Error("الخدمة غير موجودة.");
      }
      db.services.splice(index, 1);
      this.appendLog(db, "service.remove", { serviceId }, actorUserId);
      return true;
    });
  }

  static getOfferCategories() {
    const db = this.getDB();
    return Array.isArray(db.offerCategories) ? db.offerCategories : [];
  }

  static upsertOfferCategory(payload, actorUserId = null) {
    return this.transaction((db) => {
      const title = String(payload.title ?? "").trim();
      const icon = String(payload.icon ?? "📌").trim() || "📌";

      if (!title) {
        throw new Error("عنوان الفئة مطلوب.");
      }

      if (!Array.isArray(db.offerCategories)) {
        db.offerCategories = [];
      }

      if (payload.id) {
        const existing = db.offerCategories.find((c) => c.id === payload.id);
        if (!existing) {
          throw new Error("الفئة غير موجودة.");
        }
        existing.title = title;
        existing.icon = icon;
        existing.updatedAt = Utils.nowISO();
        this.appendLog(db, "offerCategory.update", { categoryId: existing.id }, actorUserId);
        return existing;
      }

      const category = {
        id: Utils.uuid(),
        title,
        icon,
        createdAt: Utils.nowISO(),
        updatedAt: Utils.nowISO(),
      };
      db.offerCategories.push(category);
      this.appendLog(db, "offerCategory.add", { categoryId: category.id, title: category.title }, actorUserId);
      return category;
    });
  }

  static removeOfferCategory(categoryId, actorUserId = null) {
    return this.transaction((db) => {
      if (!Array.isArray(db.offerCategories)) {
        db.offerCategories = [];
      }
      const index = db.offerCategories.findIndex((c) => c.id === categoryId);
      if (index < 0) {
        throw new Error("الفئة غير موجودة.");
      }
      const removed = db.offerCategories[index];
      db.offerCategories.splice(index, 1);
      if (Array.isArray(db.offers)) {
        db.offers.forEach((o) => {
          if (o.categoryId === categoryId) {
            o.categoryId = "";
          }
        });
      }
      this.appendLog(db, "offerCategory.remove", { categoryId, title: removed?.title }, actorUserId);
      return true;
    });
  }

  static getOffers() {
    const db = this.getDB();
    return Array.isArray(db.offers) ? db.offers : [];
  }

  static upsertOffer(payload, actorUserId = null) {
    return this.transaction((db) => {
      const title = String(payload.title ?? "").trim();
      const description = String(payload.description ?? "").trim();
      const discountPercent = Utils.round2(Utils.toNumber(payload.discountPercent, 0));
      const startDate = payload.startDate ? asISODate(payload.startDate) : "";
      const endDate = payload.endDate ? asISODate(payload.endDate) : "";
      const active = payload.active !== false;
      const categoryId = String(payload.categoryId ?? "").trim();
      const price = Utils.round2(Utils.toNumber(payload.price, 0));

      if (!title) {
        throw new Error("عنوان العرض مطلوب.");
      }

      if (payload.id) {
        const existing = (db.offers || []).find((offer) => offer.id === payload.id);
        if (!existing) {
          throw new Error("العرض غير موجود.");
        }
        existing.title = title;
        existing.description = description;
        existing.discountPercent = discountPercent;
        existing.startDate = startDate;
        existing.endDate = endDate;
        existing.active = active;
        if (payload.categoryId !== undefined) existing.categoryId = categoryId;
        if (payload.price !== undefined) existing.price = price;
        existing.updatedAt = Utils.nowISO();
        this.appendLog(db, "offer.update", { offerId: existing.id }, actorUserId);
        return existing;
      }

      const offer = {
        id: Utils.uuid(),
        title,
        description,
        discountPercent,
        startDate,
        endDate,
        active,
        categoryId,
        price,
        createdAt: Utils.nowISO(),
        updatedAt: Utils.nowISO(),
      };

      if (!Array.isArray(db.offers)) {
        db.offers = [];
      }
      db.offers.push(offer);
      this.appendLog(db, "offer.add", { offerId: offer.id, title: offer.title }, actorUserId);
      return offer;
    });
  }

  static removeOffer(offerId, actorUserId = null) {
    return this.transaction((db) => {
      if (!Array.isArray(db.offers)) {
        db.offers = [];
      }
      const index = db.offers.findIndex((offer) => offer.id === offerId);
      if (index < 0) {
        throw new Error("العرض غير موجود.");
      }
      const removed = db.offers[index];
      db.offers.splice(index, 1);
      this.appendLog(db, "offer.remove", { offerId, title: removed?.title }, actorUserId);
      return true;
    });
  }

  static getExpenses() {
    return this.getDB().expenses;
  }

  static addExpense(payload, actorUserId = null) {
    return this.transaction((db) => {
      const title = String(payload.title ?? "").trim();
      const amount = Utils.round2(payload.amount);
      const date = asISODate(payload.date) || asISODate(new Date());
      const notes = String(payload.notes ?? "").trim();

      if (!title || amount <= 0) {
        throw new Error("بيانات المصروف غير مكتملة.");
      }

      const expense = {
        id: Utils.uuid(),
        title,
        amount,
        date,
        notes,
        createdAt: Utils.nowISO(),
      };
      db.expenses.push(expense);
      this.appendLog(db, "expense.add", { expenseId: expense.id, amount: expense.amount }, actorUserId);

      db.cashboxEntries.push({
        id: Utils.uuid(),
        type: "expense",
        refId: expense.id,
        direction: "out",
        amount,
        createdAt: expense.createdAt,
        userId: actorUserId,
      });
      return expense;
    });
  }

  static removeExpense(expenseId, actorUserId = null) {
    return this.transaction((db) => {
      const index = db.expenses.findIndex((expense) => expense.id === expenseId);
      if (index < 0) {
        throw new Error("المصروف غير موجود.");
      }
      db.expenses.splice(index, 1);
      this.appendLog(db, "expense.remove", { expenseId }, actorUserId);
      return true;
    });
  }

  static createSale({
    customerId,
    customerName,
    items,
    userId,
    discountPercent = 0,
    taxPercent = 0,
    paymentStatus = "paid",
    paidAmount = null,
  }) {
    return this.transaction((db) => {
      if (!customerId || !customerName || !Array.isArray(items) || items.length === 0) {
        throw new Error("لا يمكن تنفيذ عملية بيع بدون بيانات صحيحة.");
      }

      const user = db.users.find((entry) => entry.id === userId);
      if (!user) {
        throw new Error("المستخدم الحالي غير صالح.");
      }

      const mergedByProduct = {};
      for (const item of items) {
        const productId = String(item.productId ?? "");
        const quantity = Math.max(1, Math.floor(Utils.toNumber(item.quantity, 1)));
        if (!productId) {
          throw new Error("عنصر بيع غير صالح.");
        }
        mergedByProduct[productId] = (mergedByProduct[productId] || 0) + quantity;
      }

      for (const [productId, neededQty] of Object.entries(mergedByProduct)) {
        const product = db.products.find((entry) => entry.id === productId);
        if (!product) {
          throw new Error("أحد المنتجات لم يعد موجودًا.");
        }
        if (product.quantity < neededQty) {
          throw new Error(`كمية غير كافية للمنتج: ${product.name}`);
        }
      }

      const normalizedItems = items.map((item) => {
        const product = db.products.find((entry) => entry.id === item.productId);
        const quantity = Math.max(1, Math.floor(Utils.toNumber(item.quantity, 1)));
        product.quantity -= quantity;
        product.updatedAt = Utils.nowISO();

        return {
          productId: product.id,
          productName: product.name,
          quantity,
          salePrice: Utils.round2(product.salePrice),
          costPrice: Utils.round2(product.costPrice),
          lineTotal: Utils.round2(product.salePrice * quantity),
        };
      });

      const baseTotal = Utils.round2(Utils.sumBy(normalizedItems, (item) => item.lineTotal));
      const safeDiscount = Math.min(Math.max(Utils.toNumber(discountPercent, 0), 0), 100);
      const safeTax = Math.min(Math.max(Utils.toNumber(taxPercent, 0), 0), 100);
      const discountAmount = Utils.round2((baseTotal * safeDiscount) / 100);
      const taxable = Utils.round2(baseTotal - discountAmount);
      const taxAmount = Utils.round2((taxable * safeTax) / 100);
      const total = Utils.round2(taxable + taxAmount);

      let normalizedStatus = paymentStatus;
      if (!["paid", "partial", "unpaid"].includes(normalizedStatus)) {
        normalizedStatus = "paid";
      }

      let normalizedPaid = Utils.round2(
        paidAmount == null
          ? normalizedStatus === "paid"
            ? total
            : 0
          : paidAmount
      );

      if (normalizedStatus === "paid") {
        normalizedPaid = total;
      } else if (normalizedStatus === "unpaid") {
        normalizedPaid = 0;
      } else if (normalizedStatus === "partial") {
        if (normalizedPaid <= 0 || normalizedPaid >= total) {
          throw new Error("قيمة الدفعة الجزئية يجب أن تكون أقل من الإجمالي وأكبر من صفر.");
        }
      }
      const sale = {
        id: Utils.uuid(),
        invoiceId: Utils.uuid(),
        customerId,
        customerName,
        items: normalizedItems,
        baseTotal,
        discountPercent: safeDiscount,
        discountAmount,
        taxPercent: safeTax,
        taxAmount,
        total,
        paymentStatus: normalizedStatus,
        paidAmount: normalizedPaid,
        status: "completed",
        createdAt: Utils.nowISO(),
        userId,
      };

      db.sales.push(sale);
      this.appendLog(db, "sale.create", { saleId: sale.id, total: sale.total }, userId);

      if (normalizedPaid > 0) {
        db.cashboxEntries.push({
          id: Utils.uuid(),
          type: "sale",
          refId: sale.id,
          direction: "in",
          amount: normalizedPaid,
          createdAt: sale.createdAt,
          userId,
        });
      }
      return sale;
    });
  }

  static createBooking({ customerId, customerName, sessions, userId, assignedEmployeeId = null }) {
    return this.transaction((db) => {
      if (!customerId || !customerName || !Array.isArray(sessions) || sessions.length === 0) {
        throw new Error("لا يمكن تنفيذ الحجز بدون بيانات صحيحة.");
      }

      const user = db.users.find((entry) => entry.id === userId);
      if (!user) {
        throw new Error("المستخدم الحالي غير صالح.");
      }

      const performerId = String(assignedEmployeeId || userId || "");

      const normalizedSessions = sessions.map((session) => {
        const service = db.services.find((entry) => entry.id === session.serviceId);
        if (!service) {
          throw new Error("إحدى الخدمات غير موجودة.");
        }

        const linkedProduct = service.productId
          ? db.products.find((entry) => entry.id === service.productId)
          : null;
        if (service.productId && !linkedProduct) {
          throw new Error(`الخدمة "${service.name}" مرتبطة بمنتج محذوف.`);
        }

        const sessionsCount = Math.max(1, Math.floor(Utils.toNumber(session.sessionsCount, 1)));
        const date = asISODate(session.date) || asISODate(new Date());
        const time = String(session.time ?? "").slice(0, 5);
        const consumedQtyPerSession = service.productId
          ? Math.max(1, Math.floor(Utils.toNumber(service.consumedQty, 1)))
          : 0;

        return {
          serviceId: service.id,
          serviceName: service.name,
          servicePrice: Utils.round2(service.price),
          productId: service.productId || "",
          productName: linkedProduct?.name || "",
          productCostPrice: Utils.round2(linkedProduct?.costPrice || 0),
          consumedQtyPerSession,
          sessionsCount,
          date,
          time,
          lineTotal: Utils.round2(service.price * sessionsCount),
        };
      });

      const stockUsageByProduct = {};
      for (const session of normalizedSessions) {
        if (!session.productId) continue;
        const needed = session.consumedQtyPerSession * session.sessionsCount;
        stockUsageByProduct[session.productId] = (stockUsageByProduct[session.productId] || 0) + needed;
      }

      for (const [productId, neededQty] of Object.entries(stockUsageByProduct)) {
        const product = db.products.find((entry) => entry.id === productId);
        if (!product) {
          throw new Error("منتج مرتبط بالخدمة غير موجود.");
        }
        if (product.quantity < neededQty) {
          throw new Error(`المخزون غير كافٍ للمنتج: ${product.name}`);
        }
      }

      for (const [productId, neededQty] of Object.entries(stockUsageByProduct)) {
        const product = db.products.find((entry) => entry.id === productId);
        product.quantity -= neededQty;
        product.updatedAt = Utils.nowISO();
      }

      const total = Utils.round2(Utils.sumBy(normalizedSessions, (session) => session.lineTotal));
      const primarySessionDate = normalizedSessions
        .map((session) => session.date)
        .sort((a, b) => new Date(a) - new Date(b))[0];

      // منع تضارب مواعيد: لا يسمح بموعد لنفس الموظف في نفس التاريخ والوقت
      if (performerId) {
        for (const newSession of normalizedSessions) {
          const conflict = db.bookings.some((existing) => {
            const existingPerformer = existing.assignedEmployeeId || existing.userId;
            if (existingPerformer !== performerId) return false;
            return existing.sessions?.some(
              (ses) => ses.date === newSession.date && (ses.time || "") === (newSession.time || "")
            );
          });
          if (conflict) {
            throw new Error("يوجد حجز آخر لنفس الموظف في نفس الوقت.");
          }
        }
      }

      const booking = {
        id: Utils.uuid(),
        invoiceId: Utils.uuid(),
        customerId,
        customerName,
        sessions: normalizedSessions,
        total,
        paymentStatus: "paid",
        paidAmount: total,
        status: "completed",
        primarySessionDate,
        createdAt: Utils.nowISO(),
        userId,
        assignedEmployeeId: performerId,
      };

      db.bookings.push(booking);
      this.appendLog(db, "booking.create", { bookingId: booking.id, total: booking.total }, userId);

      if (total > 0) {
        db.cashboxEntries.push({
          id: Utils.uuid(),
          type: "booking",
          refId: booking.id,
          direction: "in",
          amount: total,
          createdAt: booking.createdAt,
          userId,
        });
      }
      return booking;
    });
  }

  static getLowStockProducts(threshold = APP_CONFIG.lowStockThreshold) {
    const db = this.getDB();
    return db.products.filter((product) => Utils.toNumber(product.quantity) <= Utils.toNumber(threshold));
  }

  static getCombinedOperations() {
    const db = this.getDB();
    const usersMap = new Map(db.users.map((user) => [user.id, user]));

    const salesRows = db.sales.map((sale) => ({
      id: sale.id,
      type: "sale",
      customerName: sale.customerName,
      date: sale.createdAt,
      filterDate: sale.createdAt,
      total: Utils.round2(sale.total),
      userName: usersMap.get(sale.userId)?.name || "-",
      status: "مكتملة",
      payload: sale,
    }));

    const bookingRows = db.bookings.map((booking) => ({
      id: booking.id,
      type: "booking",
      customerName: booking.customerName,
      date: booking.createdAt,
      filterDate: booking.primarySessionDate || booking.createdAt,
      total: Utils.round2(booking.total),
      userName: usersMap.get(booking.userId)?.name || "-",
      status: "مكتملة",
      payload: booking,
    }));

    return [...salesRows, ...bookingRows].sort((a, b) => new Date(b.date) - new Date(a.date));
  }
}
