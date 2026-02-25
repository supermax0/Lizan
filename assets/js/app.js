import { AuthService } from "./auth.js";
import { APP_CONFIG, StorageService } from "./storage.js";
import { UIService } from "./ui.js";
import { Roles } from "./roles.js";
import { Utils } from "./utils.js";
import { getCloudBackup, subscribeToCloudChanges } from "./firestore-backup.js";

class AccountingApp {
  constructor(page) {
    this.page = page;
    this.user = null;
    this.db = null;
    this.saleCart = [];
    this.bookingCart = [];
    this.dashboardChart = null;
    this.reportsChart = null;
    this.autoLogoutTimerId = null;
    this.autoLogoutMs = null;
  }

  async init() {
    StorageService.initialize();
    UIService.hydrateTheme();

    if (this.page === "login") {
      UIService.mountLoginThemeButton();
      this.initLoginPage();
      return;
    }

    this.user = AuthService.guardPage(this.page);
    if (!this.user) {
      return;
    }

    // --- مزامنة أولية: قراءة Cloud مرة واحدة عند الدخول ---
    const localDb = StorageService.getDB();
    const cloudDb = await getCloudBackup();
    if (cloudDb && cloudDb.meta && (!localDb.meta || !localDb.meta.updatedAt || (cloudDb.meta.updatedAt > localDb.meta.updatedAt))) {
      StorageService.importDB(cloudDb);
      window.location.reload();
      return;
    }

    UIService.renderShell(this.page, this.user);
    this.bindGlobalActions();
    this.refreshData();
    this.maybeRunAutoBackup();

    // --- مزامنة مستمرة: استمع للتغييرات الفورية من المتصفحات الأخرى ---
    this._cloudUnsubscribe = subscribeToCloudChanges((incomingCloudDb) => {
      if (!incomingCloudDb || !incomingCloudDb.meta) return;
      const currentDb = StorageService.getDB();
      const cloudTime = incomingCloudDb.meta.updatedAt || "";
      const localTime = currentDb.meta?.updatedAt || "";
      // فقط نُطبّق إذا كانت بيانات Cloud أحدث
      if (cloudTime <= localTime) return;
      StorageService.importDB(incomingCloudDb);
      this.refreshData();
      this._rerenderCurrentPage();
      UIService.toast("🔄 تم تحديث البيانات من جهاز آخر.", "info");
    });

    if (this.page === "dashboard") {
      this.initDashboardPage();
      return;
    }
    if (this.page === "sales") {
      this.initSalesPage();
      return;
    }
    if (this.page === "inventory") {
      this.initInventoryPage();
      return;
    }
    if (this.page === "expenses") {
      this.initExpensesPage();
      return;
    }
    if (this.page === "reports") {
      this.initReportsPage();
      return;
    }
    if (this.page === "users") {
      this.initUsersPage();
      return;
    }
    if (this.page === "customers") {
      this.initCustomersPage();
      return;
    }
    if (this.page === "offers") {
      this.initOffersPage();
      return;
    }
    if (this.page === "calendar") {
      this.initCalendarPage();
      return;
    }
    if (this.page === "cashbox") {
      this.initCashboxPage();
      return;
    }
    if (this.page === "logs") {
      this.initLogsPage();
      return;
    }
    if (this.page === "settings") {
      this.initSettingsPage();
    }
  }

  refreshData() {
    this.db = StorageService.getDB();
    this.usersById = new Map(this.db.users.map((user) => [user.id, user]));
    this.productsById = new Map(this.db.products.map((product) => [product.id, product]));
    this.servicesById = new Map(this.db.services.map((service) => [service.id, service]));
  }

  setupAutoLogout() {
    const settings = StorageService.getSettings();
    const minutes = Math.max(5, Utils.toNumber(settings.autoLogoutMinutes, 15));
    this.autoLogoutMs = minutes * 60 * 1000;

    const reset = () => {
      if (this.autoLogoutTimerId) {
        clearTimeout(this.autoLogoutTimerId);
      }
      this.autoLogoutTimerId = setTimeout(() => {
        AuthService.logout();
      }, this.autoLogoutMs);
    };

    ["click", "keydown", "mousemove", "touchstart"].forEach((eventName) => {
      window.addEventListener(eventName, reset, { passive: true });
    });

    reset();
  }

  maybeRunAutoBackup() {
    const settings = StorageService.getSettings();
    const mode = settings.autoBackup || "off";
    if (mode === "off") return;

    const now = new Date();
    const todayKey = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString().slice(0, 10);
    const lastRaw = localStorage.getItem("lizan_auto_backup_last");

    if (mode === "daily" && lastRaw === todayKey) {
      return;
    }

    if (mode === "weekly" && lastRaw) {
      const lastDate = new Date(lastRaw);
      const diffDays = Math.floor((now - lastDate) / 86_400_000);
      if (diffDays < 7) {
        return;
      }
    }

    const snapshot = StorageService.exportDB();
    localStorage.setItem("lizan_auto_backup_snapshot", JSON.stringify(snapshot));
    localStorage.setItem("lizan_auto_backup_last", todayKey);
    UIService.toast("تم إنشاء نسخة احتياطية تلقائيًا.", "success");
  }

  normalizePhone(value) {
    return String(value ?? "")
      .replace(/\D/g, "")
      .slice(0, 11);
  }

  isValidPhone(value) {
    return /^\d{11}$/.test(String(value ?? ""));
  }

  buildWhatsAppPhone(raw) {
    const digits = this.normalizePhone(raw);
    if (!digits) return "";
    if (digits.length === 11 && digits.startsWith("0")) {
      return `964${digits.slice(1)}`;
    }
    return digits;
  }

  formatTime12(rawTime) {
    const value = String(rawTime ?? "").trim();
    if (!value) return "";
    const [hStr, mStr = "00"] = value.split(":");
    const hours24 = Number(hStr);
    if (!Number.isFinite(hours24)) return value;
    const minutes = mStr.slice(0, 2);
    const isPM = hours24 >= 12;
    let hours12 = hours24 % 12;
    if (hours12 === 0) hours12 = 12;
    const suffix = isPM ? "م" : "ص";
    return `${hours12}:${minutes} ${suffix}`;
  }

  getCustomerByName(name) {
    const normalized = Utils.normalizeText(name);
    return this.db.customers.find((customer) => Utils.normalizeText(customer.name) === normalized) || null;
  }

  resolveCustomerByInput(rawInput) {
    const input = (rawInput || "").trim();
    if (!input) {
      return null;
    }

    const nameCandidate = input.split("-")[0].trim();
    if (nameCandidate) {
      const byName = this.getCustomerByName(nameCandidate);
      if (byName) {
        return byName;
      }
    }

    const byFullName = this.getCustomerByName(input);
    if (byFullName) {
      return byFullName;
    }

    const digits = this.normalizePhone(input);
    if (digits) {
      const byPhone = this.db.customers.find(
        (customer) => this.normalizePhone(customer.phone) === digits
      );
      if (byPhone) {
        return byPhone;
      }
    }

    return null;
  }

  ensureCustomerForExecution(customerInput) {
    this.refreshData();
    const customer = this.resolveCustomerByInput(customerInput);
    if (!customer) {
      UIService.toast("العميل غير موجود. أضفه أولًا مع رقم هاتف من 11 رقمًا.", "error");
      return null;
    }

    const phone = this.normalizePhone(customer.phone);
    if (!this.isValidPhone(phone)) {
      UIService.toast("رقم هاتف العميل غير مكتمل. عدّل العميل برقم 11 رقمًا أولًا.", "error");
      return null;
    }

    customer.phone = phone;
    return customer;
  }

  bindGlobalActions() {
    const layout = document.querySelector(".layout");
    const sidebar = document.getElementById("sidebar");

    const toggleBtn = document.getElementById("menu-toggle-btn");
    const closeSidebar = () => {
      layout?.classList.remove("sidebar-open");
    };

    const toggleSidebar = () => {
      layout?.classList.toggle("sidebar-open");
    };

    let overlay = layout?.querySelector(".layout-overlay");
    if (layout && !overlay) {
      overlay = document.createElement("button");
      overlay.type = "button";
      overlay.className = "layout-overlay";
      overlay.setAttribute("aria-label", "إغلاق القائمة");
      layout.appendChild(overlay);
    }

    overlay?.addEventListener("click", closeSidebar);

    toggleBtn?.addEventListener("click", () => {
      toggleSidebar();
    });

    document.addEventListener("click", (event) => {
      const isDesktop = window.matchMedia("(min-width: 980px)").matches;
      if (isDesktop || !layout?.classList.contains("sidebar-open")) {
        return;
      }

      const target = event.target;
      const clickedInsideSidebar = sidebar?.contains(target);
      const clickedToggle = toggleBtn?.contains(target);
      const clickedOverlay = overlay?.contains(target);

      if (!clickedInsideSidebar && !clickedToggle && !clickedOverlay) {
        closeSidebar();
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        closeSidebar();
      }
    });

    const backupBtn = document.getElementById("backup-btn");
    const runBackup = () => {
      const backup = StorageService.exportDB();
      const stamp = new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
      Utils.downloadJSON(`backup-${stamp}.json`, backup);
      UIService.toast("تم تصدير نسخة احتياطية بنجاح.", "success");
    };
    backupBtn?.addEventListener("click", runBackup);

    const importTrigger = document.getElementById("import-trigger-btn");
    const importInput = document.getElementById("import-file-input");
    importTrigger?.addEventListener("click", () => importInput?.click());

    importInput?.addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) {
        return;
      }

      try {
        const parsed = await Utils.readJSONFile(file);
        StorageService.importDB(parsed);
        UIService.toast("تم استيراد البيانات بنجاح. سيتم تحديث الصفحة.", "success");
        setTimeout(() => window.location.reload(), 600);
      } catch (error) {
        UIService.toast(error.message || "فشل استيراد الملف.", "error");
      } finally {
        event.target.value = "";
      }
    });

    const logoutBtn = document.getElementById("logout-btn");
    logoutBtn?.addEventListener("click", () => AuthService.logout().catch(() => { }));

    // Productivity shortcuts for faster operation.
    document.addEventListener("keydown", (event) => {
      if (!(event.ctrlKey || event.metaKey)) {
        return;
      }

      const key = event.key.toLowerCase();
      if (key === "b") {
        event.preventDefault();
        runBackup();
      } else if (key === "i") {
        event.preventDefault();
        importInput?.click();
      } else if (key === "t") {
        event.preventDefault();
        UIService.toggleTheme();
      }
    });
  }

  initLoginPage() {
    if (AuthService.getCurrentUser()) {
      window.location.href = "index.html";
      return;
    }

    const form = document.getElementById("login-form");
    const errorElement = document.getElementById("login-error");
    if (!form || !errorElement) {
      return;
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      errorElement.textContent = "";

      const username = document.getElementById("login-username")?.value?.trim() || "";
      const password = document.getElementById("login-password")?.value || "";

      try {
        AuthService.login(username, password);
        window.location.href = "index.html";
      } catch (error) {
        errorElement.textContent = error.message || "فشل تسجيل الدخول.";
      }
    });
  }

  calculateSaleProfit(sale) {
    return Utils.round2(
      Utils.sumBy(sale.items, (item) => {
        const quantity = Utils.toNumber(item.quantity);
        const margin = Utils.toNumber(item.salePrice) - Utils.toNumber(item.costPrice);
        return margin * quantity;
      })
    );
  }

  calculateBookingProfit(booking) {
    return Utils.round2(
      Utils.sumBy(booking.sessions, (session) => {
        const count = Utils.toNumber(session.sessionsCount, 1);
        const servicePrice = Utils.toNumber(session.servicePrice);
        const productCost = Utils.toNumber(
          session.productCostPrice,
          this.productsById.get(session.productId)?.costPrice || 0
        );
        const consumedQty = Utils.toNumber(session.consumedQtyPerSession, 1);
        return (servicePrice - productCost * consumedQty) * count;
      })
    );
  }

  buildOperationsRows() {
    const rows = StorageService.getCombinedOperations();
    return rows;
  }

  renderOperationsRows(targetBody, rows) {
    if (!targetBody) {
      return;
    }

    if (!rows.length) {
      UIService.renderEmptyRow(targetBody, 6, "لا توجد عمليات مطابقة.");
      return;
    }

    targetBody.innerHTML = rows
      .map((row) => {
        const typeLabel = row.type === "sale" ? "بيع" : "حجز";
        const typeClass = row.type === "sale" ? "pill-sale" : "pill-booking";
        return `
          <tr>
            <td><span class="pill ${typeClass}">${typeLabel}</span></td>
            <td>${Utils.escapeHtml(row.customerName || "-")}</td>
            <td>${Utils.escapeHtml(Utils.formatDate(row.filterDate || row.date, true))}</td>
            <td>${Utils.formatCurrency(row.total)}</td>
            <td>${Utils.escapeHtml(row.userName || "-")}</td>
            <td><span class="pill pill-ok">${Utils.escapeHtml(row.status || "مكتملة")}</span></td>
          </tr>
        `;
      })
      .join("");
  }

  initDashboardPage() {
    const filter = document.getElementById("dashboard-date-filter");
    filter?.addEventListener("change", () => this.renderDashboard());

    const tomorrowBookingsEl = document.getElementById("dashboard-tomorrow-bookings");
    tomorrowBookingsEl?.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-whatsapp-reminder]");
      if (!button) return;
      const bookingId = button.dataset.bookingId;
      if (bookingId) this.sendWhatsAppReminderForBooking(bookingId);
    });

    this.renderDashboard();
  }

  renderDashboard() {
    this.refreshData();
    const scope = document.getElementById("dashboard-date-filter")?.value || "today";

    const filteredSales = this.db.sales.filter((sale) => Utils.dateScopeMatcher(scope, sale.createdAt));
    const filteredBookings = this.db.bookings.filter((booking) =>
      Utils.dateScopeMatcher(scope, booking.primarySessionDate || booking.createdAt)
    );

    const totalSales = Utils.round2(Utils.sumBy(filteredSales, (sale) => sale.total));
    const totalProfit = Utils.round2(
      Utils.sumBy(filteredSales, (sale) => this.calculateSaleProfit(sale)) +
      Utils.sumBy(filteredBookings, (booking) => this.calculateBookingProfit(booking))
    );

    const bookingsCount = filteredBookings.length;
    const productsCount = this.db.products.length;

    const totalDocsCount = filteredSales.length + filteredBookings.length;
    const averageInvoice = totalDocsCount ? Utils.round2(totalSales / totalDocsCount) : 0;

    this.setText("card-sales-total", Utils.formatCurrency(totalSales));
    this.setText("card-profit-total", Utils.formatCurrency(totalProfit));
    this.setText("card-bookings-count", String(bookingsCount));
    this.setText("card-products-count", String(productsCount));
    this.setText("card-average-invoice", Utils.formatCurrency(averageInvoice));

    // نمو أسبوعي (المقارنة بين إجمالي آخر 7 أيام والـ 7 أيام السابقة).
    const now = new Date();
    const weekEnd = Utils.endOfDay(now);
    const weekStart = Utils.startOfDay(new Date(now.getTime() - 6 * 86_400_000));
    const prevWeekEnd = new Date(weekStart.getTime() - 1);
    const prevWeekStart = Utils.startOfDay(new Date(prevWeekEnd.getTime() - 6 * 86_400_000));

    const inRange = (date, start, end) => {
      const d = new Date(date);
      return d >= start && d <= end;
    };

    const sumForRange = (start, end) =>
      Utils.round2(
        Utils.sumBy(
          this.db.sales.filter((sale) => inRange(sale.createdAt, start, end)),
          (sale) => sale.total
        ) +
        Utils.sumBy(
          this.db.bookings.filter((booking) => inRange(booking.createdAt, start, end)),
          (booking) => booking.total
        )
      );

    const currentWeekTotal = sumForRange(weekStart, weekEnd);
    const previousWeekTotal = sumForRange(prevWeekStart, prevWeekEnd);
    let growthRate = 0;
    if (previousWeekTotal > 0) {
      growthRate = Utils.round2(((currentWeekTotal - previousWeekTotal) / previousWeekTotal) * 100);
    } else if (currentWeekTotal > 0) {
      growthRate = 100;
    }
    this.setText("card-growth-rate", `${growthRate}%`);

    const lowStock = this.db.products.filter((product) => Utils.toNumber(product.quantity) <= APP_CONFIG.lowStockThreshold);
    UIService.renderLowStockList(document.getElementById("low-stock-list"), lowStock);

    this.renderDashboardTomorrowBookings();

    const recent = this.buildOperationsRows()
      .filter((row) => Utils.dateScopeMatcher(scope, row.filterDate || row.date))
      .slice(0, 8);
    this.renderOperationsRows(document.getElementById("dashboard-operations-body"), recent);

    this.renderDashboardChart();
  }

  renderDashboardTomorrowBookings() {
    const container = document.getElementById("dashboard-tomorrow-bookings");
    if (!container) return;

    const tomorrowBookings = this.db.bookings.filter((booking) => {
      const sessionDate = booking.primarySessionDate || booking.sessions?.[0]?.date || booking.createdAt;
      return Utils.dateScopeMatcher("tomorrow", sessionDate);
    });

    if (!tomorrowBookings.length) {
      container.innerHTML = `<p class="muted-text">لا توجد حجوزات غدًا.</p>`;
      container.classList.remove("has-items");
      return;
    }

    const usersById = this.usersById || new Map();
    container.classList.add("has-items");
    container.innerHTML = `
      <ul class="list-reset tomorrow-bookings-list">
        ${tomorrowBookings
        .map((booking) => {
          const primary = booking.sessions?.[0] || {};
          const time = primary.time ? ` ${primary.time}` : "";
          const servicesNames = (booking.sessions || []).map((s) => s.serviceName).join("، ");
          const employeeName = usersById.get(booking.assignedEmployeeId || booking.userId)?.name || "-";
          const dateStr = Utils.formatDate(primary.date || booking.primarySessionDate || booking.createdAt);
          return `
              <li class="tomorrow-booking-item">
                <div class="tomorrow-booking-content">
                  <span class="tomorrow-booking-customer">${Utils.escapeHtml(booking.customerName || "-")}</span>
                  <span class="tomorrow-booking-meta">${Utils.escapeHtml(servicesNames || "-")} — ${dateStr}${time} — ${Utils.escapeHtml(employeeName)}</span>
                </div>
                <button type="button" class="btn btn-soft btn-sm" data-whatsapp-reminder data-booking-id="${Utils.escapeHtml(booking.id)}" title="إرسال تذكير واتساب">إرسال تذكير</button>
              </li>`;
        })
        .join("")}
      </ul>
    `;
  }

  renderDashboardChart() {
    const canvas = document.getElementById("dashboard-weekly-chart");
    if (!canvas) {
      return;
    }

    if (!window.Chart) {
      const parent = canvas.parentElement;
      if (parent && !parent.querySelector(".muted-text")) {
        parent.insertAdjacentHTML("beforeend", `<p class="muted-text">تعذر تحميل مكتبة الرسم البياني.</p>`);
      }
      return;
    }

    const labels = [];
    const values = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const date = new Date(Date.now() - offset * 86_400_000);
      const start = Utils.startOfDay(date);
      const end = Utils.endOfDay(date);

      const dayIncome = Utils.sumBy(this.db.sales, (sale) => {
        const created = new Date(sale.createdAt);
        return created >= start && created <= end ? sale.total : 0;
      });

      const dayBooking = Utils.sumBy(this.db.bookings, (booking) => {
        const created = new Date(booking.createdAt);
        return created >= start && created <= end ? booking.total : 0;
      });

      labels.push(
        date.toLocaleDateString("ar-IQ", {
          month: "2-digit",
          day: "2-digit",
        })
      );
      values.push(Utils.round2(dayIncome + dayBooking));
    }

    if (this.dashboardChart) {
      this.dashboardChart.destroy();
    }

    this.dashboardChart = new window.Chart(canvas, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "الإيرادات",
            data: values,
            borderColor: "#4ea1ff",
            backgroundColor: "rgba(78, 161, 255, 0.2)",
            tension: 0.35,
            fill: true,
          },
        ],
      },
      options: {
        maintainAspectRatio: false,
        plugins: {
          legend: {
            labels: {
              color: "#d8e4ff",
            },
          },
        },
        scales: {
          x: {
            ticks: { color: "#aebbd6" },
            grid: { color: "rgba(255,255,255,0.08)" },
          },
          y: {
            ticks: { color: "#aebbd6" },
            grid: { color: "rgba(255,255,255,0.08)" },
          },
        },
      },
    });
  }

  initSalesPage() {
    this.saleCart = [];
    this.bookingCart = [];

    this.toggleOperationPanel("sale");
    this.bindSalesPageEvents();
    this.refreshSalesPageData();
  }

  bindSalesPageEvents() {
    document.getElementById("tab-sale")?.addEventListener("click", () => this.toggleOperationPanel("sale"));
    document.getElementById("tab-booking")?.addEventListener("click", () => this.toggleOperationPanel("booking"));

    document.getElementById("sale-product-select")?.addEventListener("change", () => this.updateSalePricePreview());
    document.getElementById("add-customer-btn")?.addEventListener("click", () => this.handleAddCustomer());
    document.getElementById("add-sale-item-btn")?.addEventListener("click", () => this.handleAddSaleItem());
    document.getElementById("execute-sale-btn")?.addEventListener("click", () => this.handleExecuteSale());

    document.getElementById("sale-cart-body")?.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-index]");
      if (!button) {
        return;
      }
      const index = Number(button.dataset.index);
      if (!Number.isInteger(index)) {
        return;
      }
      this.saleCart.splice(index, 1);
      this.renderSaleCart();
    });

    document
      .getElementById("add-booking-session-btn")
      ?.addEventListener("click", () => this.handleAddBookingSession());
    document.getElementById("execute-booking-btn")?.addEventListener("click", () => this.handleExecuteBooking());

    document.getElementById("booking-cart-body")?.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-index]");
      if (!button) {
        return;
      }
      const index = Number(button.dataset.index);
      if (!Number.isInteger(index)) {
        return;
      }
      this.bookingCart.splice(index, 1);
      this.renderBookingCart();
    });

    document.getElementById("operations-type-filter")?.addEventListener("change", () => this.renderSalesOperationsTable());
    document.getElementById("operations-date-filter")?.addEventListener("change", () => this.renderSalesOperationsTable());
    this.bindPhoneInputConstraint();

    const discountInput = document.getElementById("sale-discount-percent");
    const taxInput = document.getElementById("sale-tax-percent");
    const statusSelect = document.getElementById("sale-payment-status");
    const paidInput = document.getElementById("sale-paid-amount");

    const recalc = () => this.renderSaleCart();

    discountInput?.addEventListener("input", recalc);
    taxInput?.addEventListener("input", recalc);
    statusSelect?.addEventListener("change", () => {
      if (statusSelect.value === "unpaid" && paidInput) {
        paidInput.value = "0";
      }
      this.renderSaleCart();
    });
    paidInput?.addEventListener("input", recalc);

    const saleToggleNewCustomer = document.getElementById("sale-toggle-new-customer");
    const saleNewCustomerFields = document.getElementById("sale-new-customer-fields");
    saleToggleNewCustomer?.addEventListener("click", () => {
      saleNewCustomerFields?.classList.toggle("hidden");
    });

    const bookingToggleNewCustomer = document.getElementById("booking-toggle-new-customer");
    const bookingNewCustomerFields = document.getElementById("booking-new-customer-fields");
    bookingToggleNewCustomer?.addEventListener("click", () => {
      bookingNewCustomerFields?.classList.toggle("hidden");
    });

    document
      .getElementById("booking-add-customer-btn")
      ?.addEventListener("click", () => this.handleAddBookingCustomer());

    this.bindCustomerSuggestions();
  }

  getMatchingCustomers(query) {
    const q = (query || "").trim();
    if (q.length < 3) return [];
    const normalized = Utils.normalizeText(q);
    const digits = this.normalizePhone(q);
    const matches = (this.db.customers || []).filter((c) => {
      const nameMatch = Utils.normalizeText(c.name || "").includes(normalized);
      const phoneMatch = digits && this.normalizePhone(c.phone || "").includes(digits);
      return nameMatch || phoneMatch;
    });
    return matches.slice(0, 1);
  }

  showCustomerSuggestions(inputEl, customers) {
    const box = document.getElementById("customer-suggestions");
    if (!box || !inputEl) return;
    this._customerSuggestionsInput = inputEl;
    if (!customers.length) {
      box.classList.add("hidden");
      box.innerHTML = "";
      return;
    }
    const rect = inputEl.getBoundingClientRect();
    box.style.left = `${rect.left}px`;
    box.style.top = `${rect.bottom + 2}px`;
    box.style.width = `${Math.max(rect.width, 220)}px`;
    box.innerHTML = customers
      .map((c) => {
        const name = Utils.escapeHtml(c.name || "");
        const phone = this.normalizePhone(c.phone || "");
        const phoneHtml = phone ? `<span class="suggestion-phone">${Utils.escapeHtml(phone)}</span>` : "";
        return `<button type="button" class="suggestion-item" data-customer-id="${Utils.escapeHtml(c.id)}" role="option">${name}${phoneHtml ? "<br>" + phoneHtml : ""}</button>`;
      })
      .join("");
    box.classList.remove("hidden");
    const customersById = new Map(customers.map((c) => [c.id, c]));
    box.querySelectorAll(".suggestion-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-customer-id") || "";
        const customer = customersById.get(id);
        if (this._customerSuggestionsInput && customer) {
          const phone = this.normalizePhone(customer.phone || "");
          const label = phone ? `${customer.name || ""} - ${phone}` : (customer.name || "");
          this._customerSuggestionsInput.value = label;
          this._customerSuggestionsInput = null;
        }
        this.hideCustomerSuggestions();
      });
    });
  }

  hideCustomerSuggestions() {
    const box = document.getElementById("customer-suggestions");
    if (box) {
      box.classList.add("hidden");
      box.innerHTML = "";
    }
    this._customerSuggestionsInput = null;
  }

  bindCustomerSuggestions() {
    const saleInput = document.getElementById("sale-customer-input");
    const bookingInput = document.getElementById("booking-customer-input");
    const box = document.getElementById("customer-suggestions");

    const onInput = (inputEl) => () => {
      const value = (inputEl?.value || "").trim();
      if (value.length >= 3) {
        const matches = this.getMatchingCustomers(value);
        this.showCustomerSuggestions(inputEl, matches);
      } else {
        this.hideCustomerSuggestions();
      }
    };

    const onBlur = () => {
      setTimeout(() => this.hideCustomerSuggestions(), 200);
    };

    saleInput?.addEventListener("input", onInput(saleInput));
    saleInput?.addEventListener("focus", () => {
      const value = (saleInput?.value || "").trim();
      if (value.length >= 3) {
        const matches = this.getMatchingCustomers(value);
        this.showCustomerSuggestions(saleInput, matches);
      }
    });
    saleInput?.addEventListener("blur", onBlur);

    bookingInput?.addEventListener("input", onInput(bookingInput));
    bookingInput?.addEventListener("focus", () => {
      const value = (bookingInput?.value || "").trim();
      if (value.length >= 3) {
        const matches = this.getMatchingCustomers(value);
        this.showCustomerSuggestions(bookingInput, matches);
      }
    });
    bookingInput?.addEventListener("blur", onBlur);
  }

  bindPhoneInputConstraint() {
    const phoneInput = document.getElementById("new-customer-phone");
    if (!phoneInput) {
      return;
    }

    const sanitize = () => {
      const normalized = this.normalizePhone(phoneInput.value);
      if (phoneInput.value !== normalized) {
        phoneInput.value = normalized;
      }
    };

    phoneInput.addEventListener("input", sanitize);
    phoneInput.addEventListener("blur", sanitize);
  }

  refreshSalesPageData() {
    this.refreshData();
    this.populateCustomerList();
    this.populateProductSelect();
    this.populateServiceSelect();
    this.updateSalePricePreview();
    this.renderSaleCart();
    this.renderBookingCart();
    this.renderSalesOperationsTable();

    const bookingDateInput = document.getElementById("booking-date");
    if (bookingDateInput && !bookingDateInput.value) {
      bookingDateInput.value = new Date().toISOString().slice(0, 10);
    }

    // تعبئة قائمة موظفي الحجز
    this.populateBookingEmployees();
  }

  toggleOperationPanel(type) {
    const salePanel = document.getElementById("sale-panel");
    const bookingPanel = document.getElementById("booking-panel");
    const tabSale = document.getElementById("tab-sale");
    const tabBooking = document.getElementById("tab-booking");

    if (type === "sale") {
      salePanel?.classList.remove("hidden");
      bookingPanel?.classList.add("hidden");
      tabSale?.classList.add("active");
      tabBooking?.classList.remove("active");
      return;
    }

    bookingPanel?.classList.remove("hidden");
    salePanel?.classList.add("hidden");
    tabBooking?.classList.add("active");
    tabSale?.classList.remove("active");
  }

  populateCustomerList() {
    const datalist = document.getElementById("customer-list");
    if (!datalist) {
      return;
    }

    const customers = (this.db.customers || [])
      .slice()
      .sort((a, b) => Utils.normalizeText(a.name || "").localeCompare(Utils.normalizeText(b.name || "")));

    datalist.innerHTML = customers
      .map((customer) => {
        const name = customer.name || "";
        const phoneDigits = this.normalizePhone(customer.phone || "");
        let label = name;
        if (phoneDigits) {
          label = name ? `${name} - ${phoneDigits}` : phoneDigits;
        }
        const escaped = Utils.escapeHtml(label);
        return `<option value="${escaped}"></option>`;
      })
      .join("");
  }

  populateProductSelect() {
    const select = document.getElementById("sale-product-select");
    if (!select) {
      return;
    }

    if (!this.db.products.length) {
      select.innerHTML = `<option value="">لا توجد منتجات</option>`;
      return;
    }

    select.innerHTML = this.db.products
      .map(
        (product) => `
          <option value="${product.id}">
            ${Utils.escapeHtml(product.name)} - ${Utils.formatCurrency(product.salePrice)} - مخزون ${Utils.toNumber(product.quantity)}
          </option>
        `
      )
      .join("");
  }

  populateServiceSelect() {
    const select = document.getElementById("booking-service-select");
    if (!select) {
      return;
    }

    if (!this.db.services.length) {
      select.innerHTML = `<option value="">لا توجد خدمات</option>`;
      return;
    }

    select.innerHTML = this.db.services
      .map(
        (service) => `
          <option value="${service.id}">
            ${Utils.escapeHtml(service.name)} - ${Utils.formatCurrency(service.price)}
          </option>
        `
      )
      .join("");
  }

  populateBookingEmployees() {
    const select = document.getElementById("booking-employee-select");
    if (!select) {
      return;
    }

    const options = ['<option value="">اختر موظفًا</option>'];
    this.db.users.forEach((user) => {
      if (Roles.userHasAnyPermission(user, ["bookings.use"])) {
        options.push(
          `<option value="${user.id}">${Utils.escapeHtml(user.name)} (${Utils.escapeHtml(user.username)})</option>`
        );
      }
    });
    select.innerHTML = options.join("");
  }

  updateSalePricePreview() {
    const select = document.getElementById("sale-product-select");
    const priceInput = document.getElementById("sale-product-price");
    if (!select || !priceInput) {
      return;
    }

    const product = this.productsById.get(select.value);
    priceInput.value = product ? String(Utils.round2(product.salePrice)) : "";
  }

  handleAddCustomer() {
    const nameInput = document.getElementById("new-customer-name");
    const phoneInput = document.getElementById("new-customer-phone");
    const name = nameInput?.value?.trim() || "";
    const phone = this.normalizePhone(phoneInput?.value || "");
    if (phoneInput) {
      phoneInput.value = phone;
    }

    if (!name) {
      UIService.toast("اكتب اسم العميل أولاً.", "error");
      return;
    }
    if (!this.isValidPhone(phone)) {
      UIService.toast("رقم الهاتف إجباري ويجب أن يكون 11 رقمًا.", "error");
      phoneInput?.focus();
      return;
    }

    try {
      const customer = StorageService.addOrGetCustomer({ name, phone }, this.user.id);
      nameInput.value = "";
      phoneInput.value = "";
      document.getElementById("sale-customer-input").value = customer.name;
      document.getElementById("booking-customer-input").value = customer.name;
      document.getElementById("sale-new-customer-fields")?.classList.add("hidden");
      this.refreshData();
      this.populateCustomerList();
      UIService.toast("تم حفظ العميل واستخدامه في البيع.", "success");
    } catch (error) {
      UIService.toast(error.message || "فشل حفظ العميل.", "error");
    }
  }

  handleAddBookingCustomer() {
    const nameInput = document.getElementById("booking-new-customer-name");
    const phoneInput = document.getElementById("booking-new-customer-phone");
    const name = nameInput?.value?.trim() || "";
    const phone = this.normalizePhone(phoneInput?.value || "");
    if (phoneInput) {
      phoneInput.value = phone;
    }

    if (!name) {
      UIService.toast("اكتب اسم العميل أولاً.", "error");
      return;
    }
    if (!this.isValidPhone(phone)) {
      UIService.toast("رقم الهاتف إجباري ويجب أن يكون 11 رقمًا.", "error");
      phoneInput?.focus();
      return;
    }

    try {
      const customer = StorageService.addOrGetCustomer({ name, phone }, this.user.id);
      nameInput.value = "";
      phoneInput.value = "";
      document.getElementById("booking-customer-input").value = customer.name;
      this.refreshData();
      this.populateCustomerList();
      UIService.toast("تم حفظ العميل واستخدامه في الحجز.", "success");
    } catch (error) {
      UIService.toast(error.message || "فشل حفظ العميل.", "error");
    }
  }

  handleAddSaleItem() {
    this.refreshData();
    const productId = document.getElementById("sale-product-select")?.value;
    const quantity = Math.max(1, Math.floor(Utils.toNumber(document.getElementById("sale-product-qty")?.value, 1)));
    const product = this.productsById.get(productId);
    if (!product) {
      UIService.toast("اختر منتجًا صالحًا.", "error");
      return;
    }

    const inCartQty = this.saleCart
      .filter((entry) => entry.productId === product.id)
      .reduce((acc, entry) => acc + entry.quantity, 0);

    if (inCartQty + quantity > Utils.toNumber(product.quantity)) {
      UIService.toast("الكمية المطلوبة تتجاوز المخزون.", "error");
      return;
    }

    const existing = this.saleCart.find((entry) => entry.productId === product.id);
    if (existing) {
      existing.quantity += quantity;
    } else {
      this.saleCart.push({
        productId: product.id,
        productName: product.name,
        price: Utils.round2(product.salePrice),
        quantity,
      });
    }

    this.renderSaleCart();
    UIService.toast("تمت الإضافة للسلة.", "success");
  }

  renderSaleCart() {
    const body = document.getElementById("sale-cart-body");
    if (!body) {
      return;
    }

    if (!this.saleCart.length) {
      UIService.renderEmptyRow(body, 5, "السلة فارغة.");
      this.setText("sale-total", Utils.formatCurrency(0));
      return;
    }

    body.innerHTML = this.saleCart
      .map(
        (item, index) => `
          <tr>
            <td>${Utils.escapeHtml(item.productName)}</td>
            <td>${Utils.formatCurrency(item.price)}</td>
            <td>${item.quantity}</td>
            <td>${Utils.formatCurrency(item.price * item.quantity)}</td>
            <td><button class="btn btn-danger" type="button" data-index="${index}">حذف</button></td>
          </tr>
        `
      )
      .join("");

    const baseTotal = Utils.sumBy(this.saleCart, (item) => item.price * item.quantity);
    const discountInput = document.getElementById("sale-discount-percent");
    const taxInput = document.getElementById("sale-tax-percent");
    const statusSelect = document.getElementById("sale-payment-status");
    const paidInput = document.getElementById("sale-paid-amount");

    const discountPercent = Math.min(Math.max(Utils.toNumber(discountInput?.value, 0), 0), 100);
    const taxPercent = Math.min(Math.max(Utils.toNumber(taxInput?.value, 0), 0), 100);

    const discountAmount = Utils.round2((baseTotal * discountPercent) / 100);
    const taxable = Utils.round2(baseTotal - discountAmount);
    const taxAmount = Utils.round2((taxable * taxPercent) / 100);
    const finalTotal = Utils.round2(taxable + taxAmount);

    if (statusSelect?.value === "paid" && paidInput) {
      paidInput.value = String(finalTotal);
    }

    this.setText("sale-total", Utils.formatCurrency(finalTotal));
  }

  handleExecuteSale() {
    const customerName = document.getElementById("sale-customer-input")?.value?.trim() || "";
    if (!customerName) {
      UIService.toast("يرجى تحديد اسم العميل.", "error");
      return;
    }
    if (!this.saleCart.length) {
      UIService.toast("سلة البيع فارغة.", "error");
      return;
    }

    const customer = this.ensureCustomerForExecution(customerName);
    if (!customer) {
      return;
    }

    const discountPercent = Utils.toNumber(document.getElementById("sale-discount-percent")?.value, 0);
    const taxPercent = Utils.toNumber(document.getElementById("sale-tax-percent")?.value, 0);
    const paymentStatus = document.getElementById("sale-payment-status")?.value || "paid";
    const paidAmount = Utils.toNumber(document.getElementById("sale-paid-amount")?.value, 0);

    try {
      const sale = StorageService.createSale({
        customerId: customer.id,
        customerName: customer.name,
        items: this.saleCart.map((item) => ({ productId: item.productId, quantity: item.quantity })),
        userId: this.user.id,
        discountPercent,
        taxPercent,
        paymentStatus,
        paidAmount,
      });

      UIService.openInvoiceAndPrint({
        invoiceId: sale.invoiceId,
        customerName: sale.customerName,
        typeLabel: "بيع",
        createdAt: sale.createdAt,
        employeeName: this.user.name,
        total: sale.total,
        items: sale.items.map((item) => ({
          label: item.productName,
          quantity: item.quantity,
          price: item.salePrice,
          total: item.lineTotal,
        })),
      });

      this.saleCart = [];
      document.getElementById("sale-customer-input").value = sale.customerName;
      this.refreshSalesPageData();
      UIService.toast("تم تنفيذ البيع بنجاح.", "success");
    } catch (error) {
      UIService.toast(error.message || "فشل تنفيذ البيع.", "error");
    }
  }

  handleAddBookingSession() {
    this.refreshData();
    const serviceId = document.getElementById("booking-service-select")?.value;
    const service = this.servicesById.get(serviceId);
    const dateInput = document.getElementById("booking-date")?.value;
    const timeInput = document.getElementById("booking-time")?.value;
    const date = dateInput || new Date().toISOString().slice(0, 10);
    const time = (timeInput || "").trim();
    const sessionsCount = Math.max(
      1,
      Math.floor(Utils.toNumber(document.getElementById("booking-sessions-count")?.value, 1))
    );

    if (!service) {
      UIService.toast("اختر خدمة صالحة.", "error");
      return;
    }

    const candidate = [...this.bookingCart];
    const key = `${service.id}::${date}::${time}`;
    const existing = candidate.find((entry) => `${entry.serviceId}::${entry.date}::${entry.time || ""}` === key);
    if (existing) {
      existing.sessionsCount += sessionsCount;
    } else {
      candidate.push({
        serviceId: service.id,
        serviceName: service.name,
        price: Utils.round2(service.price),
        sessionsCount,
        date,
        time,
      });
    }

    const stockCheck = this.validateBookingStock(candidate);
    if (!stockCheck.ok) {
      UIService.toast(stockCheck.message, "error");
      return;
    }

    this.bookingCart = candidate;
    this.renderBookingCart();
    UIService.toast("تمت إضافة جلسة للحجز.", "success");
  }

  validateBookingStock(cart) {
    const requiredByProduct = {};
    for (const entry of cart) {
      const service = this.servicesById.get(entry.serviceId);
      if (!service) {
        return { ok: false, message: "إحدى الخدمات غير موجودة." };
      }
      if (!service.productId) continue;
      const required = Utils.toNumber(service.consumedQty, 1) * Utils.toNumber(entry.sessionsCount, 1);
      requiredByProduct[service.productId] = (requiredByProduct[service.productId] || 0) + required;
    }

    for (const [productId, requiredQty] of Object.entries(requiredByProduct)) {
      const product = this.productsById.get(productId);
      if (!product) {
        return { ok: false, message: "منتج مرتبط بالخدمة غير موجود." };
      }
      if (Utils.toNumber(product.quantity) < requiredQty) {
        return { ok: false, message: `المخزون غير كافٍ للمنتج: ${product.name}` };
      }
    }

    return { ok: true, message: "" };
  }

  renderBookingCart() {
    const body = document.getElementById("booking-cart-body");
    if (!body) {
      return;
    }

    if (!this.bookingCart.length) {
      UIService.renderEmptyRow(body, 6, "لا توجد جلسات مضافة.");
      this.setText("booking-total", Utils.formatCurrency(0));
      return;
    }

    body.innerHTML = this.bookingCart
      .map(
        (entry, index) => `
          <tr>
            <td>${Utils.escapeHtml(entry.serviceName)}</td>
            <td>${Utils.escapeHtml(Utils.formatDate(entry.date))}${entry.time ? " " + entry.time : ""}</td>
            <td>${entry.sessionsCount}</td>
            <td>${Utils.formatCurrency(entry.price)}</td>
            <td>${Utils.formatCurrency(entry.price * entry.sessionsCount)}</td>
            <td><button class="btn btn-danger" type="button" data-index="${index}">حذف</button></td>
          </tr>
        `
      )
      .join("");

    const total = Utils.sumBy(this.bookingCart, (entry) => entry.price * entry.sessionsCount);
    this.setText("booking-total", Utils.formatCurrency(total));
  }

  handleExecuteBooking() {
    const customerName = document.getElementById("booking-customer-input")?.value?.trim() || "";
    if (!customerName) {
      UIService.toast("يرجى تحديد اسم العميل.", "error");
      return;
    }
    if (!this.bookingCart.length) {
      UIService.toast("لا توجد جلسات في الحجز.", "error");
      return;
    }

    const stockCheck = this.validateBookingStock(this.bookingCart);
    if (!stockCheck.ok) {
      UIService.toast(stockCheck.message, "error");
      return;
    }

    const customer = this.ensureCustomerForExecution(customerName);
    if (!customer) {
      return;
    }

    const assignedEmployeeId = document.getElementById("booking-employee-select")?.value || "";
    if (!assignedEmployeeId) {
      UIService.toast("يرجى اختيار الموظف المسؤول عن الجلسة.", "error");
      return;
    }

    try {
      const booking = StorageService.createBooking({
        customerId: customer.id,
        customerName: customer.name,
        sessions: this.bookingCart.map((entry) => ({
          serviceId: entry.serviceId,
          date: entry.date,
          time: entry.time,
          sessionsCount: entry.sessionsCount,
        })),
        userId: this.user.id,
        assignedEmployeeId,
      });

      UIService.openInvoiceAndPrint({
        invoiceId: booking.invoiceId,
        customerName: booking.customerName,
        typeLabel: "حجز",
        createdAt: booking.createdAt,
        employeeName: this.user.name,
        total: booking.total,
        items: booking.sessions.map((entry) => ({
          label: `${entry.serviceName} - ${Utils.formatDate(entry.date)}`,
          quantity: entry.sessionsCount,
          price: entry.servicePrice,
          total: entry.lineTotal,
        })),
      });

      this.bookingCart = [];
      document.getElementById("booking-customer-input").value = booking.customerName;
      this.refreshSalesPageData();
      UIService.toast("تم تنفيذ الحجز بنجاح.", "success");
    } catch (error) {
      UIService.toast(error.message || "فشل تنفيذ الحجز.", "error");
    }
  }

  renderSalesOperationsTable() {
    const type = document.getElementById("operations-type-filter")?.value || "all";
    const scope = document.getElementById("operations-date-filter")?.value || "today";
    const rows = this.buildOperationsRows().filter((row) => {
      const typeMatch = type === "all" || row.type === type;
      const dateMatch = Utils.dateScopeMatcher(scope, row.filterDate || row.date);
      return typeMatch && dateMatch;
    });
    this.renderOperationsRows(document.getElementById("operations-table-body"), rows);
  }

  initInventoryPage() {
    if (!Roles.userHasAnyPermission(this.user, ["inventory.manage"])) {
      document.getElementById("inventory-readonly-note")?.classList.remove("hidden");
    }

    this.bindInventoryEvents();
    this.renderInventory();
  }

  bindInventoryEvents() {
    const productForm = document.getElementById("product-form");
    productForm?.addEventListener("submit", (event) => {
      event.preventDefault();
      this.saveProduct();
    });

    const serviceForm = document.getElementById("service-form");
    serviceForm?.addEventListener("submit", (event) => {
      event.preventDefault();
      this.saveService();
    });

    document.getElementById("products-table-body")?.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-product-action]");
      if (!button || !Roles.userHasAnyPermission(this.user, ["inventory.manage"])) {
        return;
      }
      const action = button.dataset.productAction;
      const id = button.dataset.id;
      if (action === "edit") {
        this.loadProductToForm(id);
      } else if (action === "delete") {
        this.deleteProduct(id);
      }
    });

    document.getElementById("services-table-body")?.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-service-action]");
      if (!button || !Roles.userHasAnyPermission(this.user, ["inventory.manage"])) {
        return;
      }
      const action = button.dataset.serviceAction;
      const id = button.dataset.id;
      if (action === "edit") {
        this.loadServiceToForm(id);
      } else if (action === "delete") {
        this.deleteService(id);
      }
    });
  }

  renderInventory() {
    this.refreshData();
    this.renderProductsTable();
    this.renderServicesTable();
    this.populateServiceProductPicker();

    if (Roles.userHasAnyPermission(this.user, ["inventory.manage"])) {
      const purchaseDateInput = document.getElementById("product-purchase-date");
      if (purchaseDateInput && !purchaseDateInput.value) {
        purchaseDateInput.value = new Date().toISOString().slice(0, 10);
      }
    }
  }

  populateServiceProductPicker() {
    const select = document.getElementById("service-product-select");
    if (!select) {
      return;
    }

    const emptyOption = !this.db.products.length
      ? `<option value="">أضف منتجًا أولاً (اختياري)</option>`
      : `<option value="">بدون منتج</option>`;
    const productOptions = (this.db.products || [])
      .map((product) => `<option value="${product.id}">${Utils.escapeHtml(product.name)}</option>`)
      .join("");
    select.innerHTML = emptyOption + productOptions;
  }

  renderProductsTable() {
    const body = document.getElementById("products-table-body");
    if (!body) {
      return;
    }

    if (!this.db.products.length) {
      UIService.renderEmptyRow(
        body,
        Roles.userHasAnyPermission(this.user, ["inventory.manage"]) ? 7 : 6,
        "لا توجد منتجات."
      );
      return;
    }

    body.innerHTML = this.db.products
      .map((product) => {
        const expectedProfit = (Utils.toNumber(product.salePrice) - Utils.toNumber(product.costPrice)) * Utils.toNumber(product.quantity);
        const actions =
          Roles.userHasAnyPermission(this.user, ["inventory.manage"])
            ? `
              <td>
                <button class="btn btn-soft" data-product-action="edit" data-id="${product.id}" type="button">تعديل</button>
                <button class="btn btn-danger" data-product-action="delete" data-id="${product.id}" type="button">حذف</button>
              </td>
            `
            : "";

        return `
          <tr>
            <td>${Utils.escapeHtml(product.name)}</td>
            <td>${Utils.formatCurrency(product.costPrice)}</td>
            <td>${Utils.formatCurrency(product.salePrice)}</td>
            <td>${Utils.toNumber(product.quantity)}</td>
            <td>${Utils.formatCurrency(expectedProfit)}</td>
            <td>${Utils.escapeHtml(Utils.formatDate(product.purchaseDate))}</td>
            ${actions}
          </tr>
        `;
      })
      .join("");
  }

  renderServicesTable() {
    const body = document.getElementById("services-table-body");
    if (!body) {
      return;
    }

    if (!this.db.services.length) {
      UIService.renderEmptyRow(
        body,
        Roles.userHasAnyPermission(this.user, ["inventory.manage"]) ? 5 : 4,
        "لا توجد خدمات."
      );
      return;
    }

    body.innerHTML = this.db.services
      .map((service) => {
        const product = this.productsById.get(service.productId);
        const actions =
          Roles.userHasAnyPermission(this.user, ["inventory.manage"])
            ? `
              <td>
                <button class="btn btn-soft" data-service-action="edit" data-id="${service.id}" type="button">تعديل</button>
                <button class="btn btn-danger" data-service-action="delete" data-id="${service.id}" type="button">حذف</button>
              </td>
            `
            : "";

        return `
          <tr>
            <td>${Utils.escapeHtml(service.name)}</td>
            <td>${Utils.formatCurrency(service.price)}</td>
            <td>${Utils.escapeHtml(product?.name || "-")}</td>
            <td>${Utils.toNumber(service.consumedQty)}</td>
            ${actions}
          </tr>
        `;
      })
      .join("");
  }

  saveProduct() {
    if (!Roles.userHasAnyPermission(this.user, ["inventory.manage"])) {
      UIService.toast("غير مصرح لك بالتعديل.", "error");
      return;
    }

    try {
      StorageService.upsertProduct(
        {
          id: document.getElementById("product-id")?.value || "",
          name: document.getElementById("product-name")?.value,
          costPrice: document.getElementById("product-cost")?.value,
          salePrice: document.getElementById("product-price")?.value,
          quantity: document.getElementById("product-qty")?.value,
          purchaseDate: document.getElementById("product-purchase-date")?.value,
        },
        this.user.id
      );
      this.resetProductForm();
      this.renderInventory();
      UIService.toast("تم حفظ المنتج.", "success");
    } catch (error) {
      UIService.toast(error.message || "فشل حفظ المنتج.", "error");
    }
  }

  resetProductForm() {
    document.getElementById("product-form")?.reset();
    document.getElementById("product-id").value = "";
    document.getElementById("product-submit-btn").textContent = "حفظ المنتج";
    document.getElementById("product-purchase-date").value = new Date().toISOString().slice(0, 10);
  }

  loadProductToForm(id) {
    const product = this.db.products.find((entry) => entry.id === id);
    if (!product) {
      return;
    }
    document.getElementById("product-id").value = product.id;
    document.getElementById("product-name").value = product.name;
    document.getElementById("product-cost").value = product.costPrice;
    document.getElementById("product-price").value = product.salePrice;
    document.getElementById("product-qty").value = product.quantity;
    document.getElementById("product-purchase-date").value = product.purchaseDate;
    document.getElementById("product-submit-btn").textContent = "تحديث المنتج";
  }

  deleteProduct(id) {
    if (!window.confirm("هل أنت متأكد من حذف المنتج؟")) {
      return;
    }
    try {
      StorageService.removeProduct(id, this.user.id);
      this.renderInventory();
      UIService.toast("تم حذف المنتج.", "success");
    } catch (error) {
      UIService.toast(error.message || "تعذر حذف المنتج.", "error");
    }
  }

  saveService() {
    if (!Roles.userHasAnyPermission(this.user, ["inventory.manage"])) {
      UIService.toast("غير مصرح لك بالتعديل.", "error");
      return;
    }
    try {
      StorageService.upsertService(
        {
          id: document.getElementById("service-id")?.value || "",
          name: document.getElementById("service-name")?.value,
          price: document.getElementById("service-price")?.value,
          productId: document.getElementById("service-product-select")?.value,
          consumedQty: document.getElementById("service-consumed-qty")?.value,
        },
        this.user.id
      );
      this.resetServiceForm();
      this.renderInventory();
      UIService.toast("تم حفظ الخدمة.", "success");
    } catch (error) {
      UIService.toast(error.message || "فشل حفظ الخدمة.", "error");
    }
  }

  resetServiceForm() {
    document.getElementById("service-form")?.reset();
    document.getElementById("service-id").value = "";
    document.getElementById("service-submit-btn").textContent = "حفظ الخدمة";
  }

  loadServiceToForm(id) {
    const service = this.db.services.find((entry) => entry.id === id);
    if (!service) {
      return;
    }
    document.getElementById("service-id").value = service.id;
    document.getElementById("service-name").value = service.name;
    document.getElementById("service-price").value = service.price;
    document.getElementById("service-product-select").value = service.productId || "";
    document.getElementById("service-consumed-qty").value = service.consumedQty ?? "";
    document.getElementById("service-submit-btn").textContent = "تحديث الخدمة";
  }

  deleteService(id) {
    if (!window.confirm("هل أنت متأكد من حذف الخدمة؟")) {
      return;
    }
    try {
      StorageService.removeService(id, this.user.id);
      this.renderInventory();
      UIService.toast("تم حذف الخدمة.", "success");
    } catch (error) {
      UIService.toast(error.message || "تعذر حذف الخدمة.", "error");
    }
  }

  initExpensesPage() {
    const expenseDate = document.getElementById("expense-date");
    if (expenseDate && !expenseDate.value) {
      expenseDate.value = new Date().toISOString().slice(0, 10);
    }

    const form = document.getElementById("expense-form");
    form?.addEventListener("submit", (event) => {
      event.preventDefault();
      this.saveExpense();
    });

    document.getElementById("expenses-table-body")?.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-expense-id]");
      if (!button) {
        return;
      }
      this.deleteExpense(button.dataset.expenseId);
    });

    this.renderExpenses();
  }

  saveExpense() {
    try {
      StorageService.addExpense(
        {
          title: document.getElementById("expense-title")?.value,
          amount: document.getElementById("expense-amount")?.value,
          date: document.getElementById("expense-date")?.value,
          notes: document.getElementById("expense-notes")?.value,
        },
        this.user.id
      );
      document.getElementById("expense-form")?.reset();
      document.getElementById("expense-date").value = new Date().toISOString().slice(0, 10);
      this.renderExpenses();
      UIService.toast("تمت إضافة المصروف.", "success");
    } catch (error) {
      UIService.toast(error.message || "فشل إضافة المصروف.", "error");
    }
  }

  deleteExpense(expenseId) {
    if (!window.confirm("هل تريد حذف هذا المصروف؟")) {
      return;
    }
    try {
      StorageService.removeExpense(expenseId, this.user.id);
      this.renderExpenses();
      UIService.toast("تم حذف المصروف.", "success");
    } catch (error) {
      UIService.toast(error.message || "فشل حذف المصروف.", "error");
    }
  }

  renderExpenses() {
    this.refreshData();
    const body = document.getElementById("expenses-table-body");
    if (!body) {
      return;
    }

    if (!this.db.expenses.length) {
      UIService.renderEmptyRow(body, 5, "لا توجد مصاريف.");
      this.setText("expenses-total", Utils.formatCurrency(0));
      return;
    }

    body.innerHTML = this.db.expenses
      .sort((a, b) => new Date(b.date) - new Date(a.date))
      .map(
        (expense) => `
          <tr>
            <td>${Utils.escapeHtml(expense.title)}</td>
            <td>${Utils.formatCurrency(expense.amount)}</td>
            <td>${Utils.escapeHtml(Utils.formatDate(expense.date))}</td>
            <td>${Utils.escapeHtml(expense.notes || "-")}</td>
            <td>
              <button class="btn btn-danger" type="button" data-expense-id="${expense.id}">حذف</button>
            </td>
          </tr>
        `
      )
      .join("");

    const total = Utils.sumBy(this.db.expenses, (expense) => expense.amount);
    this.setText("expenses-total", Utils.formatCurrency(total));
  }

  initReportsPage() {
    const periodSelect = document.getElementById("reports-period");
    const exportJsonBtn = document.getElementById("reports-export-json");
    const exportCsvBtn = document.getElementById("reports-export-csv");

    periodSelect?.addEventListener("change", () => this.renderReports());
    exportJsonBtn?.addEventListener("click", () => this.exportReports("json"));
    exportCsvBtn?.addEventListener("click", () => this.exportReports("csv"));
    this.renderReports();
  }

  renderReports() {
    this.refreshData();
    const period = document.getElementById("reports-period")?.value || "daily";

    const sales = this.db.sales.filter((sale) => Utils.inPeriod(sale.createdAt, period));
    const bookings = this.db.bookings.filter((booking) =>
      Utils.inPeriod(booking.primarySessionDate || booking.createdAt, period)
    );
    const expenses = this.db.expenses.filter((expense) => Utils.inPeriod(expense.date, period));

    const income = Utils.round2(Utils.sumBy(sales, (sale) => sale.total) + Utils.sumBy(bookings, (booking) => booking.total));
    const grossProfit = Utils.round2(
      Utils.sumBy(sales, (sale) => this.calculateSaleProfit(sale)) +
      Utils.sumBy(bookings, (booking) => this.calculateBookingProfit(booking))
    );
    const totalExpenses = Utils.round2(Utils.sumBy(expenses, (expense) => expense.amount));
    const netProfit = Utils.round2(grossProfit - totalExpenses);

    const margin = income > 0 ? Utils.round2((netProfit / income) * 100) : 0;
    const expenseRatio = income > 0 ? Utils.round2((totalExpenses / income) * 100) : 0;

    this.setText("reports-income", Utils.formatCurrency(income));
    this.setText("reports-expenses", Utils.formatCurrency(totalExpenses));
    this.setText("reports-gross-profit", Utils.formatCurrency(grossProfit));
    this.setText("reports-net-profit", Utils.formatCurrency(netProfit));
    this.setText("reports-margin", `${margin}%`);
    this.setText("reports-expense-ratio", `${expenseRatio}%`);

    this.renderTopProducts(sales);
    this.renderTopServices(bookings);
    this.renderReportsChart({ income, totalExpenses, netProfit });
  }

  exportReports(format) {
    this.refreshData();
    const period = document.getElementById("reports-period")?.value || "daily";

    const sales = this.db.sales.filter((sale) => Utils.inPeriod(sale.createdAt, period));
    const bookings = this.db.bookings.filter((booking) =>
      Utils.inPeriod(booking.primarySessionDate || booking.createdAt, period)
    );
    const expenses = this.db.expenses.filter((expense) => Utils.inPeriod(expense.date, period));

    const income = Utils.round2(Utils.sumBy(sales, (sale) => sale.total) + Utils.sumBy(bookings, (booking) => booking.total));
    const grossProfit = Utils.round2(
      Utils.sumBy(sales, (sale) => this.calculateSaleProfit(sale)) +
      Utils.sumBy(bookings, (booking) => this.calculateBookingProfit(booking))
    );
    const totalExpenses = Utils.round2(Utils.sumBy(expenses, (expense) => expense.amount));
    const netProfit = Utils.round2(grossProfit - totalExpenses);
    const margin = income > 0 ? Utils.round2((netProfit / income) * 100) : 0;
    const expenseRatio = income > 0 ? Utils.round2((totalExpenses / income) * 100) : 0;

    const summary = {
      period,
      generatedAt: new Date().toISOString(),
      income,
      totalExpenses,
      grossProfit,
      netProfit,
      marginPercent: margin,
      expenseRatioPercent: expenseRatio,
      salesCount: sales.length,
      bookingsCount: bookings.length,
      expensesCount: expenses.length,
    };

    if (format === "json") {
      Utils.downloadJSON(`reports-${period}-${Date.now()}.json`, summary);
      UIService.toast("تم تصدير تقرير JSON.", "success");
      return;
    }

    if (format === "csv") {
      const headers = [
        "period",
        "generatedAt",
        "income",
        "totalExpenses",
        "grossProfit",
        "netProfit",
        "marginPercent",
        "expenseRatioPercent",
        "salesCount",
        "bookingsCount",
        "expensesCount",
      ];
      const row = [
        summary.period,
        summary.generatedAt,
        summary.income,
        summary.totalExpenses,
        summary.grossProfit,
        summary.netProfit,
        summary.marginPercent,
        summary.expenseRatioPercent,
        summary.salesCount,
        summary.bookingsCount,
        summary.expensesCount,
      ];
      const csv = `${headers.join(",")}\n${row.join(",")}`;
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `reports-${period}-${Date.now()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      UIService.toast("تم تصدير تقرير CSV.", "success");
    }
  }

  renderTopProducts(sales) {
    const productsCount = {};
    sales.forEach((sale) => {
      sale.items.forEach((item) => {
        productsCount[item.productName] = (productsCount[item.productName] || 0) + Utils.toNumber(item.quantity);
      });
    });

    const rows = Object.entries(productsCount)
      .map(([name, qty]) => ({ name, qty }))
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5);

    UIService.renderList(document.getElementById("top-products-list"), rows, "لا يوجد بيانات.", (row) => {
      return `<li class="list-item"><strong>${Utils.escapeHtml(row.name)}</strong><small>${row.qty} قطعة</small></li>`;
    });
  }

  renderTopServices(bookings) {
    const servicesCount = {};
    bookings.forEach((booking) => {
      booking.sessions.forEach((session) => {
        servicesCount[session.serviceName] = (servicesCount[session.serviceName] || 0) + Utils.toNumber(session.sessionsCount);
      });
    });

    const rows = Object.entries(servicesCount)
      .map(([name, qty]) => ({ name, qty }))
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5);

    UIService.renderList(document.getElementById("top-services-list"), rows, "لا يوجد بيانات.", (row) => {
      return `<li class="list-item"><strong>${Utils.escapeHtml(row.name)}</strong><small>${row.qty} جلسة</small></li>`;
    });
  }

  renderReportsChart({ income, totalExpenses, netProfit }) {
    const canvas = document.getElementById("reports-chart");
    if (!canvas || !window.Chart) {
      return;
    }

    if (this.reportsChart) {
      this.reportsChart.destroy();
    }

    const canViewProfit = Roles.userHasPermission(this.user, "profit.view");
    const labels = canViewProfit ? ["الإيرادات", "المصاريف", "صافي الربح"] : ["الإيرادات", "المصاريف"];
    const data = canViewProfit ? [income, totalExpenses, netProfit] : [income, totalExpenses];

    this.reportsChart = new window.Chart(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "تحليل مالي",
            data,
            backgroundColor: ["rgba(78, 161, 255, 0.5)", "rgba(255, 107, 107, 0.45)", "rgba(58, 210, 159, 0.45)"],
            borderColor: ["#4ea1ff", "#ff6b6b", "#3ad29f"],
            borderWidth: 1.4,
          },
        ],
      },
      options: {
        maintainAspectRatio: false,
        plugins: {
          legend: {
            labels: { color: "#d8e4ff" },
          },
        },
        scales: {
          x: {
            ticks: { color: "#aebbd6" },
            grid: { color: "rgba(255,255,255,0.08)" },
          },
          y: {
            ticks: { color: "#aebbd6" },
            grid: { color: "rgba(255,255,255,0.08)" },
          },
        },
      },
    });
  }

  initUsersPage() {
    const form = document.getElementById("user-form");
    form?.addEventListener("submit", (event) => {
      event.preventDefault();
      this.saveUser();
    });

    document.getElementById("users-table-body")?.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-user-id]");
      if (!button) {
        return;
      }
      this.deleteUser(button.dataset.userId);
    });

    this.renderUsersTable();
  }

  saveUser() {
    const name = document.getElementById("user-name")?.value?.trim() || "";
    const username = document.getElementById("user-username")?.value?.trim() || "";
    const password = document.getElementById("user-password")?.value || "";
    const role = document.getElementById("user-role")?.value || "employee";

    try {
      StorageService.addUser({ name, username, password, role }, this.user.id);
      document.getElementById("user-form")?.reset();
      this.renderUsersTable();
      UIService.toast("تمت إضافة المستخدم.", "success");
    } catch (error) {
      UIService.toast(error.message || "تعذر إضافة المستخدم.", "error");
    }
  }

  deleteUser(userId) {
    if (!userId || userId === this.user.id) {
      UIService.toast("لا يمكنك حذف حسابك الحالي.", "error");
      return;
    }
    if (!window.confirm("هل أنت متأكد من حذف المستخدم؟")) {
      return;
    }
    try {
      StorageService.removeUser(userId, this.user.id);
      this.renderUsersTable();
      UIService.toast("تم حذف المستخدم.", "success");
    } catch (error) {
      UIService.toast(error.message || "تعذر حذف المستخدم.", "error");
    }
  }

  renderUsersTable() {
    this.refreshData();
    const body = document.getElementById("users-table-body");
    if (!body) {
      return;
    }

    if (!this.db.users.length) {
      UIService.renderEmptyRow(body, 5, "لا توجد حسابات.");
      return;
    }

    body.innerHTML = this.db.users
      .map((user) => {
        const isCurrent = user.id === this.user.id;
        const roleLabel = Roles.getRoleLabel(user.role);
        return `
          <tr>
            <td>${Utils.escapeHtml(user.name)}</td>
            <td>${Utils.escapeHtml(user.username)}</td>
            <td>${Utils.escapeHtml(roleLabel)}</td>
            <td>${Utils.escapeHtml(Utils.formatDate(user.createdAt, true))}</td>
            <td>
              ${isCurrent
            ? '<span class="muted-text">الحساب الحالي</span>'
            : `<button class="btn btn-danger" type="button" data-user-id="${user.id}">حذف</button>`
          }
            </td>
          </tr>
        `;
      })
      .join("");
  }

  setText(elementId, value) {
    const element = document.getElementById(elementId);
    if (element) {
      element.textContent = value;
    }
  }

  // Customers
  // Offers
  initOffersPage() {
    document.getElementById("offer-category-form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      this.handleOfferCategorySubmit();
    });

    document.getElementById("offers-form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      this.handleOfferSubmit();
    });

    document
      .getElementById("offers-send-whatsapp-all")
      ?.addEventListener("click", () => this.sendOffersWhatsAppToAll());

    document.getElementById("offers-catalog")?.addEventListener("click", (event) => {
      const deleteOfferBtn = event.target.closest("[data-offer-delete]");
      if (deleteOfferBtn) {
        const id = deleteOfferBtn.dataset.offerId;
        if (id) this.handleOfferDelete(id);
        return;
      }
      const toggleBtn = event.target.closest("[data-offer-toggle]");
      if (toggleBtn) {
        const id = toggleBtn.dataset.offerId;
        if (id) this.handleOfferToggle(id);
        return;
      }
      const deleteCatBtn = event.target.closest("[data-category-delete]");
      if (deleteCatBtn) {
        const id = deleteCatBtn.dataset.categoryId;
        if (id) this.handleOfferCategoryDelete(id);
      }
    });

    this.populateOfferCategorySelect();
    this.renderOffersCatalog();
  }

  populateOfferCategorySelect() {
    const select = document.getElementById("offer-category");
    if (!select) return;
    const categories = StorageService.getOfferCategories();
    select.innerHTML =
      '<option value="">اختر الفئة</option>' +
      categories
        .map(
          (c) =>
            `<option value="${Utils.escapeHtml(c.id)}">${Utils.escapeHtml(c.icon + " " + c.title)}</option>`
        )
        .join("");
  }

  handleOfferCategorySubmit() {
    const titleInput = document.getElementById("category-title");
    const iconInput = document.getElementById("category-icon");
    const title = titleInput?.value?.trim() || "";
    const icon = iconInput?.value?.trim() || "📌";

    if (!title) {
      UIService.toast("عنوان الفئة مطلوب.", "error");
      return;
    }
    try {
      StorageService.upsertOfferCategory({ title, icon }, this.user.id);
      if (titleInput) titleInput.value = "";
      if (iconInput) iconInput.value = "";
      this.populateOfferCategorySelect();
      this.renderOffersCatalog();
      UIService.toast("تمت إضافة الفئة.", "success");
    } catch (error) {
      UIService.toast(error.message || "تعذر حفظ الفئة.", "error");
    }
  }

  handleOfferCategoryDelete(categoryId) {
    if (!window.confirm("حذف الفئة؟ العروض التابعة لها ستبقى بدون فئة.")) return;
    try {
      StorageService.removeOfferCategory(categoryId, this.user.id);
      this.populateOfferCategorySelect();
      this.renderOffersCatalog();
      UIService.toast("تم حذف الفئة.", "success");
    } catch (error) {
      UIService.toast(error.message || "تعذر حذف الفئة.", "error");
    }
  }

  handleOfferSubmit() {
    const categorySelect = document.getElementById("offer-category");
    const titleInput = document.getElementById("offer-title");
    const priceInput = document.getElementById("offer-price");
    const activeInput = document.getElementById("offer-active");

    const categoryId = categorySelect?.value?.trim() || "";
    const title = titleInput?.value?.trim() || "";
    const price = Utils.toNumber(priceInput?.value, 0);
    const active = Boolean(activeInput?.checked);

    if (!categoryId) {
      UIService.toast("اختر فئة للعرض.", "error");
      return;
    }
    if (!title) {
      UIService.toast("اسم العرض مطلوب.", "error");
      return;
    }
    try {
      StorageService.upsertOffer(
        { categoryId, title, price, active, description: "", discountPercent: 0, startDate: "", endDate: "" },
        this.user.id
      );
      if (titleInput) titleInput.value = "";
      if (priceInput) priceInput.value = "";
      if (activeInput) activeInput.checked = true;
      this.renderOffersCatalog();
      UIService.toast("تمت إضافة العرض.", "success");
    } catch (error) {
      UIService.toast(error.message || "تعذر حفظ العرض.", "error");
    }
  }

  renderOffersCatalog() {
    const container = document.getElementById("offers-catalog");
    if (!container) return;

    this.refreshData();
    const categories = StorageService.getOfferCategories();
    const offers = Array.isArray(this.db.offers) ? this.db.offers : [];

    const byCategory = new Map();
    categories.forEach((c) => byCategory.set(c.id, { category: c, items: [] }));
    const uncategorized = [];
    offers.forEach((offer) => {
      if (offer.categoryId && byCategory.has(offer.categoryId)) {
        byCategory.get(offer.categoryId).items.push(offer);
      } else if (!offer.categoryId) {
        uncategorized.push(offer);
      }
    });

    const parts = [];
    byCategory.forEach(({ category, items }) => {
      parts.push(
        this.renderOfferCategoryCard(category, items)
      );
    });
    if (uncategorized.length) {
      parts.push(
        this.renderOfferCategoryCard(
          { id: "", title: "عروض أخرى", icon: "📋" },
          uncategorized
        )
      );
    }

    if (!parts.length) {
      container.innerHTML = '<p class="muted-text">لا توجد فئات أو عروض. أضف فئة ثم أضف عروضاً ضمنها.</p>';
      return;
    }
    container.innerHTML = parts.join("");
  }

  renderOfferCategoryCard(category, items) {
    const isUncategorized = !category.id;
    const headerActions = isUncategorized
      ? ""
      : `
        <div class="offers-category-actions">
          <button type="button" class="btn btn-danger btn-sm" data-category-delete data-category-id="${Utils.escapeHtml(category.id)}">حذف الفئة</button>
        </div>`;

    const itemsHtml =
      items.length === 0
        ? '<p class="muted-text small">لا عروض في هذه الفئة</p>'
        : items
          .map(
            (offer) => `
            <div class="offer-item-row">
              <span class="offer-item-name">${Utils.escapeHtml(offer.title)}</span>
              <span class="offer-item-price">${Utils.formatCurrency(offer.price ?? 0)}</span>
              <div class="offer-item-actions">
                <button type="button" class="btn btn-soft btn-sm" data-offer-toggle data-offer-id="${Utils.escapeHtml(offer.id)}">${offer.active ? "إيقاف" : "تفعيل"}</button>
                <button type="button" class="btn btn-danger btn-sm" data-offer-delete data-offer-id="${Utils.escapeHtml(offer.id)}">حذف</button>
              </div>
            </div>`
          )
          .join("");

    return `
      <article class="offers-category-card" data-category-id="${Utils.escapeHtml(category.id)}">
        <div class="offers-category-header">
          <span class="offers-category-icon">${Utils.escapeHtml(category.icon)}</span>
          <h3 class="offers-category-title">${Utils.escapeHtml(category.title)}</h3>
          ${headerActions}
        </div>
        <div class="offers-item-list">${itemsHtml}</div>
      </article>`;
  }

  handleOfferDelete(offerId) {
    if (!window.confirm("حذف هذا العرض؟")) return;
    try {
      StorageService.removeOffer(offerId, this.user.id);
      this.renderOffersCatalog();
      UIService.toast("تم حذف العرض.", "success");
    } catch (error) {
      UIService.toast(error.message || "تعذر حذف العرض.", "error");
    }
  }

  handleOfferToggle(offerId) {
    try {
      this.refreshData();
      const offers = Array.isArray(this.db.offers) ? this.db.offers : [];
      const existing = offers.find((o) => o.id === offerId);
      if (!existing) {
        UIService.toast("العرض غير موجود.", "error");
        return;
      }
      StorageService.upsertOffer({ ...existing, active: !existing.active }, this.user.id);
      this.renderOffersCatalog();
    } catch (error) {
      UIService.toast(error.message || "تعذر تحديث الحالة.", "error");
    }
  }

  initCustomersPage() {
    const searchInput = document.getElementById("customers-search");
    searchInput?.addEventListener("input", () => this.renderCustomersTable());
    this.renderCustomersTable();
  }

  buildCustomerAnalytics() {
    this.refreshData();
    const map = new Map();

    const ensure = (customer) => {
      if (!customer) return null;
      let entry = map.get(customer.id);
      if (!entry) {
        entry = {
          id: customer.id,
          name: customer.name,
          phone: customer.phone,
          totalPurchases: 0,
          visits: 0,
          lastVisit: customer.createdAt,
        };
        map.set(customer.id, entry);
      }
      return entry;
    };

    const customersById = new Map(this.db.customers.map((c) => [c.id, c]));

    this.db.sales.forEach((sale) => {
      const customer = customersById.get(sale.customerId);
      const entry = ensure(customer);
      if (!entry) return;
      entry.totalPurchases += Utils.toNumber(sale.total);
      entry.visits += 1;
      if (!entry.lastVisit || new Date(sale.createdAt) > new Date(entry.lastVisit)) {
        entry.lastVisit = sale.createdAt;
      }
    });

    this.db.bookings.forEach((booking) => {
      const customer = customersById.get(booking.customerId);
      const entry = ensure(customer);
      if (!entry) return;
      entry.totalPurchases += Utils.toNumber(booking.total);
      entry.visits += 1;
      if (!entry.lastVisit || new Date(booking.createdAt) > new Date(entry.lastVisit)) {
        entry.lastVisit = booking.createdAt;
      }
    });

    const result = Array.from(map.values()).map((entry) => {
      const total = Utils.round2(entry.totalPurchases);
      const loyaltyPoints = Math.floor(total / 10000);
      const segment = total >= 1_000_000 ? "VIP" : "عادي";
      return {
        ...entry,
        totalPurchases: total,
        loyaltyPoints,
        segment,
      };
    });

    return result.sort((a, b) => b.totalPurchases - a.totalPurchases);
  }

  renderCustomersTable() {
    const tbody = document.getElementById("customers-table-body");
    if (!tbody) return;

    const all = this.buildCustomerAnalytics();
    const query = (document.getElementById("customers-search")?.value || "").trim().toLowerCase();

    const filtered = all.filter((entry) => {
      if (!query) return true;
      return (
        entry.name.toLowerCase().includes(query) ||
        String(entry.phone || "")
          .toLowerCase()
          .includes(query)
      );
    });

    if (!filtered.length) {
      UIService.renderEmptyRow(tbody, 7, "لا يوجد عملاء مطابقون.");
    } else {
      tbody.innerHTML = filtered
        .map(
          (entry) => `
          <tr>
            <td>${Utils.escapeHtml(entry.name)}</td>
            <td>${Utils.escapeHtml(entry.phone || "-")}</td>
            <td>${Utils.formatCurrency(entry.totalPurchases)}</td>
            <td>${entry.visits}</td>
            <td>${Utils.escapeHtml(Utils.formatDate(entry.lastVisit, true))}</td>
            <td>${Utils.escapeHtml(entry.segment)}</td>
            <td>${entry.loyaltyPoints}</td>
          </tr>
        `
        )
        .join("");
    }

    const totalPurchases = Utils.sumBy(all, (entry) => entry.totalPurchases);
    const vipCount = all.filter((entry) => entry.segment === "VIP").length;
    const todayVisits = all.filter((entry) => Utils.inPeriod(entry.lastVisit, "daily")).length;

    this.setText("customers-total-count", String(all.length));
    this.setText("customers-total-purchases", Utils.formatCurrency(totalPurchases));
    this.setText("customers-vip-count", String(vipCount));
    this.setText("customers-today-visits", String(todayVisits));
  }

  // Calendar
  initCalendarPage() {
    const rangeSelect = document.getElementById("calendar-range");
    const employeeSelect = document.getElementById("calendar-employee");

    rangeSelect?.addEventListener("change", () => this.renderCalendar());
    employeeSelect?.addEventListener("change", () => this.renderCalendar());

    // تعبئة قائمة الموظفين من الحجوزات الحالية
    this.refreshData();
    if (employeeSelect) {
      const options = ['<option value="all">الكل</option>'];
      const userIds = new Set(this.db.bookings.map((b) => b.userId).filter(Boolean));
      this.db.users.forEach((user) => {
        if (userIds.has(user.id)) {
          options.push(
            `<option value="${user.id}">${Utils.escapeHtml(user.name)} (${Utils.escapeHtml(user.username)})</option>`
          );
        }
      });
      employeeSelect.innerHTML = options.join("");
    }

    const body = document.getElementById("calendar-table-body");
    body?.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-whatsapp-reminder]");
      if (!button) return;
      const bookingId = button.dataset.bookingId;
      this.sendWhatsAppReminderForBooking(bookingId);
    });

    this.renderCalendar();
  }

  renderCalendar() {
    this.refreshData();
    const tbody = document.getElementById("calendar-table-body");
    if (!tbody) return;

    const range = document.getElementById("calendar-range")?.value || "tomorrow";
    const employeeId = document.getElementById("calendar-employee")?.value || "all";

    const usersById = this.usersById || new Map();
    const customersById = new Map(this.db.customers.map((c) => [c.id, c]));
    const rows = this.db.bookings
      .map((booking) => {
        const servicesNames = booking.sessions.map((s) => s.serviceName).join("، ");
        const totalSessions = booking.sessions.reduce((sum, s) => sum + Utils.toNumber(s.sessionsCount, 1), 0);
        const employeeName = usersById.get(booking.assignedEmployeeId || booking.userId)?.name || "-";
        const primarySession = booking.sessions[0] || {};
        const customer = customersById.get(booking.customerId);
        const phone = customer?.phone || "";
        return {
          id: booking.id,
          date: booking.primarySessionDate || primarySession.date || booking.createdAt,
          time: primarySession.time || "",
          createdAt: booking.createdAt,
          customerName: booking.customerName,
          servicesNames,
          totalSessions,
          total: booking.total,
          userId: booking.assignedEmployeeId || booking.userId,
          employeeName,
          customerPhone: phone,
        };
      })
      .filter((row) => {
        if (range === "all") return true;
        if (range === "today") return Utils.dateScopeMatcher("today", row.date);
        if (range === "tomorrow") return Utils.dateScopeMatcher("tomorrow", row.date);
        if (range === "week") return Utils.inPeriod(row.date, "weekly");
        if (range === "month") return Utils.inPeriod(row.date, "monthly");
        return true;
      })
      .filter((row) => {
        if (employeeId === "all") return true;
        return row.userId === employeeId;
      })
      .sort((a, b) => new Date(a.date) - new Date(b.date));

    if (!rows.length) {
      UIService.renderEmptyRow(tbody, 8, "لا توجد حجوزات في النطاق المحدد.");
      return;
    }

    tbody.innerHTML = rows
      .map(
        (row) => `
        <tr>
          <td>${Utils.escapeHtml(Utils.formatDate(row.date))}${row.time ? " " + row.time : ""}</td>
          <td>${Utils.escapeHtml(row.customerName)}</td>
          <td>${Utils.escapeHtml(row.servicesNames || "-")}</td>
          <td>${row.totalSessions}</td>
          <td>${Utils.escapeHtml(row.employeeName)}</td>
          <td>${Utils.formatCurrency(row.total)}</td>
          <td>${Utils.escapeHtml(Utils.formatDate(row.createdAt, true))}</td>
          <td>
            <button
              class="btn btn-soft"
              type="button"
              data-whatsapp-reminder="1"
              data-booking-id="${row.id}"
            >
              واتساب
            </button>
          </td>
        </tr>
      `
      )
      .join("");
  }

  // Settings
  initSettingsPage() {
    const form = document.getElementById("settings-form");
    if (!form) return;

    const settings = StorageService.getSettings();
    const centerNameInput = document.getElementById("settings-center-name");
    const centerShortInput = document.getElementById("settings-center-short");
    if (centerNameInput) {
      centerNameInput.value = settings.centerName || "";
    }
    if (centerShortInput) {
      centerShortInput.value = settings.centerShortName || "";
    }
    document.getElementById("settings-base-currency").value = settings.baseCurrency || "IQD";
    document.getElementById("settings-secondary-currency").value = settings.secondaryCurrency || "USD";
    document.getElementById("settings-exchange-rate").value = settings.exchangeRate ?? 0;
    document.getElementById("settings-auto-logout-minutes").value = settings.autoLogoutMinutes ?? 15;
    document.getElementById("settings-auto-backup").value = settings.autoBackup || "off";
    document.getElementById("settings-default-branch").value = settings.defaultBranch || "";

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      try {
        StorageService.updateSettings(
          {
            centerName: document.getElementById("settings-center-name").value.trim(),
            centerShortName: document.getElementById("settings-center-short").value.trim(),
            baseCurrency: document.getElementById("settings-base-currency").value,
            secondaryCurrency: document.getElementById("settings-secondary-currency").value,
            exchangeRate: Utils.toNumber(document.getElementById("settings-exchange-rate").value, 0),
            autoLogoutMinutes: Math.max(5, Utils.toNumber(document.getElementById("settings-auto-logout-minutes").value, 15)),
            autoBackup: document.getElementById("settings-auto-backup").value,
            defaultBranch: document.getElementById("settings-default-branch").value.trim(),
          },
          this.user.id
        );
        UIService.toast("تم حفظ الإعدادات بنجاح.", "success");
      } catch (error) {
        UIService.toast(error.message || "تعذر حفظ الإعدادات.", "error");
      }
    });
  }

  // Cashbox
  initCashboxPage() {
    const dateInput = document.getElementById("cashbox-date");
    if (dateInput && !dateInput.value) {
      dateInput.value = new Date().toISOString().slice(0, 10);
    }

    dateInput?.addEventListener("change", () => this.renderCashbox());

    const actualInput = document.getElementById("cashbox-actual-balance");
    actualInput?.addEventListener("input", () => this.renderCashboxDifferenceOnly());

    this.renderCashbox();
  }

  getCashboxSummaryForDate(targetDateISO) {
    this.refreshData();
    const db = this.db;
    const entries = Array.isArray(db.cashboxEntries) ? db.cashboxEntries : [];

    const dayStart = Utils.startOfDay(targetDateISO);
    const dayEnd = Utils.endOfDay(targetDateISO);

    let opening = 0;
    let totalIn = 0;
    let totalOut = 0;

    entries.forEach((entry) => {
      const created = new Date(entry.createdAt);
      if (created < dayStart) {
        opening += entry.direction === "in" ? Utils.toNumber(entry.amount) : -Utils.toNumber(entry.amount);
      } else if (created >= dayStart && created <= dayEnd) {
        if (entry.direction === "in") {
          totalIn += Utils.toNumber(entry.amount);
        } else if (entry.direction === "out") {
          totalOut += Utils.toNumber(entry.amount);
        }
      }
    });

    const closing = Utils.round2(opening + totalIn - totalOut);

    return {
      opening: Utils.round2(opening),
      totalIn: Utils.round2(totalIn),
      totalOut: Utils.round2(totalOut),
      closing,
      entriesOfDay: entries.filter((entry) => {
        const created = new Date(entry.createdAt);
        return created >= dayStart && created <= dayEnd;
      }),
    };
  }

  renderCashbox() {
    const dateInput = document.getElementById("cashbox-date");
    if (!dateInput) return;

    const rawDate = dateInput.value || new Date().toISOString().slice(0, 10);
    const summary = this.getCashboxSummaryForDate(rawDate);

    this.setText("cashbox-opening-balance", Utils.formatCurrency(summary.opening));
    this.setText("cashbox-total-in", Utils.formatCurrency(summary.totalIn));
    this.setText("cashbox-total-out", Utils.formatCurrency(summary.totalOut));
    this.setText("cashbox-closing-balance", Utils.formatCurrency(summary.closing));

    const tbody = document.getElementById("cashbox-entries-body");
    if (!tbody) return;

    if (!summary.entriesOfDay.length) {
      UIService.renderEmptyRow(tbody, 5, "لا توجد حركات لهذا اليوم.");
    } else {
      const users = this.usersById || new Map();
      tbody.innerHTML = summary.entriesOfDay
        .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
        .map((entry) => {
          const userName = users.get(entry.userId)?.name || "-";
          const typeLabel =
            entry.type === "sale" ? "بيع" : entry.type === "booking" ? "حجز" : entry.type === "expense" ? "مصروف" : entry.type;
          const dirLabel = entry.direction === "in" ? "داخل" : "خارج";
          return `
            <tr>
              <td>${Utils.escapeHtml(Utils.formatDate(entry.createdAt, true))}</td>
              <td>${Utils.escapeHtml(typeLabel)}</td>
              <td>${Utils.escapeHtml(dirLabel)}</td>
              <td>${Utils.formatCurrency(entry.amount)}</td>
              <td>${Utils.escapeHtml(userName)}</td>
            </tr>
          `;
        })
        .join("");
    }

    this.renderCashboxDifferenceOnly(summary);
  }

  renderCashboxDifferenceOnly(existingSummary) {
    const summary =
      existingSummary ||
      this.getCashboxSummaryForDate(document.getElementById("cashbox-date")?.value || new Date().toISOString().slice(0, 10));
    const actualInput = document.getElementById("cashbox-actual-balance");
    const diffElement = document.getElementById("cashbox-difference");
    if (!actualInput || !diffElement) return;

    const actual = Utils.toNumber(actualInput.value, 0);
    const diff = Utils.round2(actual - summary.closing);
    diffElement.textContent = Utils.formatCurrency(diff);
  }

  // Logs
  initLogsPage() {
    const actionFilter = document.getElementById("logs-action-filter");
    const userFilter = document.getElementById("logs-user-filter");

    this.refreshData();
    if (userFilter) {
      const options = ['<option value="all">الكل</option>'].concat(
        this.db.users.map(
          (user) =>
            `<option value="${user.id}">${Utils.escapeHtml(user.name)} (${Utils.escapeHtml(user.username)})</option>`
        )
      );
      userFilter.innerHTML = options.join("");
    }

    actionFilter?.addEventListener("change", () => this.renderLogsTable());
    userFilter?.addEventListener("change", () => this.renderLogsTable());

    this.renderLogsTable();
  }

  renderLogsTable() {
    this.refreshData();
    const tbody = document.getElementById("logs-table-body");
    if (!tbody) return;

    const actionValue = document.getElementById("logs-action-filter")?.value || "all";
    const userValue = document.getElementById("logs-user-filter")?.value || "all";

    const logs = Array.isArray(this.db.logs) ? this.db.logs : [];
    const usersById = new Map(this.db.users.map((user) => [user.id, user]));

    const filtered = logs
      .filter((log) => {
        if (actionValue !== "all" && log.action !== actionValue) return false;
        if (userValue !== "all" && log.userId !== userValue) return false;
        return true;
      })
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    if (!filtered.length) {
      UIService.renderEmptyRow(tbody, 5, "لا توجد عمليات مطابقة للفلتر الحالي.");
      return;
    }

    tbody.innerHTML = filtered
      .map((log) => {
        const user = usersById.get(log.userId);
        const userLabel = user ? `${user.name} (${user.username})` : "-";
        const details = log.details || {};
        return `
          <tr>
            <td>${Utils.escapeHtml(Utils.formatDate(log.createdAt, true))}</td>
            <td>${Utils.escapeHtml(userLabel)}</td>
            <td>${Utils.escapeHtml(log.action || "-")}</td>
            <td>${Utils.escapeHtml(details.entity || "")}</td>
            <td>${Utils.escapeHtml(String(details.entityId || details.targetUserId || details.productId || details.serviceId || ""))}</td>
          </tr>
        `;
      })
      .join("");
  }

  sendWhatsAppReminderForBooking(bookingId) {
    this.refreshData();
    const booking = this.db.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      UIService.toast("لم يتم العثور على الحجز.", "error");
      return;
    }

    const customer = this.db.customers.find((c) => c.id === booking.customerId);
    if (!customer) {
      UIService.toast("لم يتم العثور على بيانات العميل.", "error");
      return;
    }

    const phoneIntl = this.buildWhatsAppPhone(customer.phone);
    if (!phoneIntl) {
      UIService.toast("لا يوجد رقم هاتف صالح للعميل.", "error");
      return;
    }

    const primarySession = booking.sessions[0] || {};
    const dateText = Utils.formatDate(primarySession.date || booking.primarySessionDate || booking.createdAt);
    const timeText = primarySession.time ? ` الساعة ${this.formatTime12(primarySession.time)}` : "";
    const servicesText = (booking.sessions || []).map((s) => s.serviceName).join("، ") || "—";

    const message = [
      `السلام عليكم ${customer.name} 👋`,
      "",
      "تذكيركم الكريم بموعدكم لدينا:",
      `📅 التاريخ: ${dateText}${timeText}`,
      `📋 الخدمة: ${servicesText}`,
      "",
      "نتطلع لرؤيتكم في الموعد. شكراً لثقتكم.",
    ].join("\n");

    const url = `https://wa.me/${phoneIntl}?text=${encodeURIComponent(message)}`;

    window.open(url, "_blank");
  }

  sendOffersWhatsAppToAll() {
    this.refreshData();
    const offers = (this.db.offers || []).filter((o) => o.active);
    const categories = StorageService.getOfferCategories();
    const categoriesById = new Map(categories.map((c) => [c.id, c]));

    if (!offers.length) {
      UIService.toast("لا توجد عروض مفعّلة لإرسالها.", "error");
      return;
    }

    const customers = (this.db.customers || []).filter((c) => this.isValidPhone(this.normalizePhone(c.phone)));
    if (!customers.length) {
      UIService.toast("لا يوجد عملاء لديهم رقم هاتف صالح.", "error");
      return;
    }

    if (
      !window.confirm(
        `سيتم فتح محادثات واتساب لعدد ${customers.length} عميل لإرسال العروض. قد يمنع المتصفح بعض النوافذ.\n\nالمتابعة؟`
      )
    ) {
      return;
    }

    const todayText = Utils.formatDate(new Date(), false);
    const byCategory = new Map();
    offers.forEach((offer) => {
      const cid = offer.categoryId || "_other";
      if (!byCategory.has(cid)) byCategory.set(cid, []);
      byCategory.get(cid).push(offer);
    });

    customers.forEach((customer) => {
      const phoneIntl = this.buildWhatsAppPhone(customer.phone);
      if (!phoneIntl) return;

      const lines = [
        `السلام عليكم ${customer.name} 👋`,
        "",
        `عروضنا الحالية (${todayText}):`,
        "",
      ];

      byCategory.forEach((items, cid) => {
        const cat = cid === "_other" ? null : categoriesById.get(cid);
        const title = cat ? `${cat.icon} ${cat.title}` : "عروض أخرى";
        lines.push(`*${title}*`);
        items.forEach((offer) => {
          const priceStr = offer.price != null && !Number.isNaN(offer.price) ? ` — ${Utils.formatCurrency(offer.price)}` : "";
          lines.push(`• ${offer.title}${priceStr}`);
        });
        lines.push("");
      });

      lines.push("للاستفسار أو الحجز، رد على هذه الرسالة ✉️");

      const message = lines.join("\n");
      const url = `https://wa.me/${phoneIntl}?text=${encodeURIComponent(message)}`;
      window.open(url, "_blank");
    });

    UIService.toast("تم بدء إرسال العروض عبر واتساب.", "info");
  }

  /**
   * إعادة رسم محتوى الصفحة الحالية بدون reload كامل
   * يُستدعى عند وصول تحديث فوري من Firestore (جهاز آخر)
   */
  _rerenderCurrentPage() {
    try {
      switch (this.page) {
        case "dashboard":
          this.renderDashboard();
          break;
        case "sales":
          this.refreshSalesPageData?.();
          this.renderSalesOperationsTable?.();
          break;
        case "inventory":
          this.renderInventoryTable?.();
          break;
        case "expenses":
          this.renderExpensesTable?.();
          break;
        case "reports":
          this.renderReports?.();
          break;
        case "customers":
          this.renderCustomersTable?.();
          break;
        case "users":
          this.renderUsersTable?.();
          break;
        case "offers":
          this.renderOffersTable?.();
          break;
        case "calendar":
          this.renderCalendar?.();
          break;
        case "cashbox":
          this.renderCashboxTable?.();
          break;
        case "logs":
          this.renderLogsTable?.();
          break;
        default:
          break;
      }
    } catch (_) {
      // في حال خطأ غير متوقع لا نوقف التطبيق
    }
  }
}

function waitForFirebaseUserOnce() {
  const existing = getFirebaseUser();
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve) => {
    const unsub = onAuthChange((user) => {
      unsub();
      resolve(user);
    });
  });
}

document.addEventListener("DOMContentLoaded", () => {
  const page = document.body?.dataset?.page || "dashboard";
  const app = new AccountingApp(page);
  app.init();
});
