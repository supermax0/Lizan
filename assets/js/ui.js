import { Utils } from "./utils.js";
import { Roles } from "./roles.js";
import { StorageService } from "./storage.js";

const UI_PREF_KEYS = {
  THEME: "lizan_ui_theme_v1",
};

const NAV_ITEMS = [
  { page: "dashboard", label: "لوحة التحكم", href: "index.html", requiredPermissions: ["dashboard.view"], icon: "◉" },
  { page: "sales", label: "البيع والحجز", href: "sales.html", requiredPermissions: ["sales.use"], icon: "◍" },
  {
    page: "inventory",
    label: "المخزون والخدمات",
    href: "inventory.html",
    requiredPermissions: ["inventory.manage", "sales.use"],
    icon: "◈",
  },
  { page: "customers", label: "العملاء", href: "customers.html", requiredPermissions: ["customers.manage_light"], icon: "👥" },
  { page: "offers", label: "العروض", href: "offers.html", requiredPermissions: ["sales.use"], icon: "🏷️" },
  { page: "cashbox", label: "الصندوق النقدي", href: "cashbox.html", requiredPermissions: ["cashbox.view"], icon: "💰" },
  { page: "expenses", label: "المصاريف", href: "expenses.html", requiredPermissions: ["expenses.manage"], icon: "◌" },
  { page: "reports", label: "التقارير", href: "reports.html", requiredPermissions: ["reports.view"], icon: "◎" },
  { page: "calendar", label: "التقويم", href: "calendar.html", requiredPermissions: ["bookings.use"], icon: "📅" },
  { page: "users", label: "المستخدمون", href: "users.html", requiredPermissions: ["users.manage"], icon: "●" },
  { page: "logs", label: "سجل العمليات", href: "logs.html", requiredPermissions: ["logs.view"], icon: "📝" },
  { page: "settings", label: "الإعدادات", href: "settings.html", requiredPermissions: ["settings.manage"], icon: "⚙️" },
];

const PAGE_TITLES = {
  dashboard: "لوحة التحكم",
  sales: "البيع والحجز",
  inventory: "المخزون والخدمات",
  expenses: "المصاريف",
  reports: "التقارير",
  users: "المستخدمون",
  customers: "العملاء",
   offers: "العروض",
  cashbox: "الصندوق النقدي",
  calendar: "التقويم",
  logs: "سجل العمليات",
  settings: "الإعدادات",
};

export class UIService {
  static clockInterval = null;

  static hydrateTheme() {
    const savedTheme = this.getCurrentTheme();
    document.documentElement.dataset.theme = savedTheme;
  }

  static getCurrentTheme() {
    const raw = localStorage.getItem(UI_PREF_KEYS.THEME);
    if (raw === "light" || raw === "dark") {
      return raw;
    }
    return "dark";
  }

  static setTheme(theme) {
    const finalTheme = theme === "light" ? "light" : "dark";
    localStorage.setItem(UI_PREF_KEYS.THEME, finalTheme);
    document.documentElement.dataset.theme = finalTheme;
    this.updateThemeButtonsState();
  }

  static toggleTheme() {
    const nextTheme = this.getCurrentTheme() === "dark" ? "light" : "dark";
    this.setTheme(nextTheme);
    this.toast(nextTheme === "dark" ? "تم تفعيل الوضع الداكن." : "تم تفعيل الوضع الفاتح.", "info");
  }

  static updateThemeButtonsState() {
    const isDark = this.getCurrentTheme() === "dark";
    const label = isDark ? "الوضع الفاتح" : "الوضع الداكن";
    const title = isDark ? "تبديل إلى الوضع الفاتح" : "تبديل إلى الوضع الداكن";

    document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
      button.textContent = label;
      button.setAttribute("title", title);
      button.setAttribute("aria-label", title);
    });
  }

  static mountLoginThemeButton() {
    const alreadyExists = document.getElementById("login-theme-btn");
    if (alreadyExists) {
      return;
    }

    const button = document.createElement("button");
    button.id = "login-theme-btn";
    button.type = "button";
    button.className = "btn btn-soft login-theme-btn";
    button.setAttribute("data-theme-toggle", "true");
    button.addEventListener("click", () => this.toggleTheme());
    document.body.appendChild(button);
    this.updateThemeButtonsState();
  }

  static renderShell(page, user) {
    this.renderSidebar(page, user);
    this.renderTopbar(page, user);
    this.applyRoleVisibility(user.role);
    this.bindThemeToggleButtons();
    this.startTopbarClock();
  }

  static renderSidebar(page, user) {
    const sidebar = document.getElementById("sidebar");
    if (!sidebar) {
      return;
    }

    const settings = StorageService.getSettings();
    const centerName = settings.centerName || "Lizan Accounting";
    const centerShort = settings.centerShortName || "";

    const links = NAV_ITEMS.filter((item) => Roles.userHasAnyPermission(user, item.requiredPermissions || []))
      .map(
        (item) => `
          <a class="nav-link ${item.page === page ? "active" : ""}" href="${item.href}">
            <span class="nav-link-icon">${item.icon}</span>
            <span class="nav-label">${item.label}</span>
          </a>
        `
      )
      .join("");

    sidebar.innerHTML = `
      <div class="sidebar-brand">
        <div class="brand-logo-text">
          <span class="brand-dot"></span>
          <div class="brand-text">
            <strong>${Utils.escapeHtml(centerName)}</strong>
            ${
              centerShort
                ? `<small class="brand-subtext">${Utils.escapeHtml(centerShort)}</small>`
                : ""
            }
          </div>
        </div>
      </div>
      <p class="muted-text">مرحبًا، ${Utils.escapeHtml(user.name)}</p>
      <nav>${links}</nav>
      <div class="sidebar-footer">
        <button id="logout-btn" class="btn btn-danger btn-block" type="button">تسجيل خروج</button>
        <small>النظام يعمل بوضع Offline</small>
      </div>
    `;
  }

  static renderTopbar(page, user) {
    const topbar = document.getElementById("topbar");
    if (!topbar) {
      return;
    }

    const settings = StorageService.getSettings();
    const centerName = settings.centerName || PAGE_TITLES[page] || "النظام المحاسبي";
    const centerShort = settings.centerShortName || "واجهة تشغيل احترافية";

    topbar.innerHTML = `
      <div class="topbar-left">
        <button id="menu-toggle-btn" class="btn btn-ghost" type="button" aria-label="Toggle sidebar">☰</button>
        <div class="topbar-title-wrap">
          <strong>${Utils.escapeHtml(centerName)}</strong>
          <small class="topbar-subtitle">${Utils.escapeHtml(centerShort)}</small>
        </div>
      </div>
      <div class="topbar-right">
        <span id="topbar-clock" class="topbar-clock"></span>
        <span class="topbar-user">${Utils.escapeHtml(user.username)} | ${user.role}</span>
      </div>
    `;
  }

  static bindThemeToggleButtons() {
    document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
      if (button.dataset.boundThemeToggle === "1") {
        return;
      }
      button.dataset.boundThemeToggle = "1";
      button.addEventListener("click", () => this.toggleTheme());
    });
    this.updateThemeButtonsState();
  }

  static startTopbarClock() {
    const clockElement = document.getElementById("topbar-clock");
    if (!clockElement) {
      if (this.clockInterval) {
        clearInterval(this.clockInterval);
        this.clockInterval = null;
      }
      return;
    }

    const renderNow = () => {
      const now = new Date();
      clockElement.textContent = now.toLocaleString("ar-IQ", {
        hour: "2-digit",
        minute: "2-digit",
        weekday: "short",
        day: "2-digit",
        month: "2-digit",
      });
    };

    renderNow();
    if (this.clockInterval) {
      clearInterval(this.clockInterval);
    }
    this.clockInterval = setInterval(renderNow, 30_000);
  }

  static applyRoleVisibility(role) {
    const user = { role };
    const isAdminArea = Roles.userHasAnyPermission(user, ["users.manage", "settings.manage", "profit.view"]);
    document.querySelectorAll(".admin-only").forEach((element) => {
      element.classList.toggle("hidden", !isAdminArea);
    });
  }

  static toast(message, type = "info") {
    let host = document.querySelector(".toast-host");
    if (!host) {
      host = document.createElement("div");
      host.className = "toast-host";
      document.body.appendChild(host);
    }

    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    host.appendChild(toast);

    setTimeout(() => {
      toast.remove();
      if (!host.children.length) {
        host.remove();
      }
    }, 3200);
  }

  static renderLowStockList(target, products) {
    if (!target) {
      return;
    }
    if (!products.length) {
      target.innerHTML = `<li class="empty-state">لا يوجد نقص في المخزون حاليًا.</li>`;
      return;
    }

    target.innerHTML = products
      .map(
        (product) => `
          <li class="list-item">
            <strong>${Utils.escapeHtml(product.name)}</strong>
            <small>الكمية المتاحة: ${Utils.toNumber(product.quantity)}</small>
          </li>
        `
      )
      .join("");
  }

  static renderList(target, items, emptyText, formatter) {
    if (!target) {
      return;
    }

    if (!items.length) {
      target.innerHTML = `<li class="empty-state">${emptyText}</li>`;
      return;
    }

    target.innerHTML = items.map((item) => formatter(item)).join("");
  }

  static renderEmptyRow(tbody, colSpan, message = "لا توجد بيانات.") {
    if (!tbody) {
      return;
    }
    tbody.innerHTML = `<tr><td class="empty-state" colspan="${colSpan}">${message}</td></tr>`;
  }

  static openInvoiceAndPrint(invoice) {
    const printWindow = window.open("", "_blank", "width=920,height=760");
    if (!printWindow) {
      this.toast("تعذر فتح نافذة الطباعة. يرجى السماح بالنوافذ المنبثقة.", "error");
      return;
    }

    const rows = invoice.items
      .map(
        (item) => `
          <tr>
            <td>${Utils.escapeHtml(item.label)}</td>
            <td>${Utils.toNumber(item.quantity)}</td>
            <td>${Utils.formatCurrency(item.price)}</td>
            <td>${Utils.formatCurrency(item.total)}</td>
          </tr>
        `
      )
      .join("");

    printWindow.document.write(`
      <!doctype html>
      <html lang="ar" dir="rtl">
        <head>
          <meta charset="utf-8" />
          <title>فاتورة ${Utils.escapeHtml(invoice.invoiceId)}</title>
          <style>
            * { box-sizing: border-box; }
            body { margin: 0; font-family: Arial, sans-serif; background: #fff; color: #111; }
            .a4 { width: 210mm; min-height: 297mm; margin: 0 auto; padding: 16mm; }
            h1, h2, p { margin: 0; }
            .head { display: flex; justify-content: space-between; align-items: end; margin-bottom: 14px; }
            .meta { margin: 10px 0 14px; font-size: 13px; line-height: 1.8; }
            table { width: 100%; border-collapse: collapse; margin-top: 12px; }
            th, td { border: 1px solid #ccc; padding: 8px; text-align: right; font-size: 13px; }
            th { background: #f4f4f4; }
            .total { margin-top: 12px; text-align: left; font-size: 15px; font-weight: 700; }
            .foot { margin-top: 28px; font-size: 12px; color: #555; }
            @media print {
              .no-print { display: none; }
              .a4 { margin: 0; width: auto; min-height: auto; }
            }
          </style>
        </head>
        <body>
          <div class="a4">
            <button class="no-print" onclick="window.print()">طباعة</button>
            <div class="head">
              <h1>فاتورة</h1>
              <h2>#${Utils.escapeHtml(invoice.invoiceId)}</h2>
            </div>
            <div class="meta">
              <p><strong>اسم العميل:</strong> ${Utils.escapeHtml(invoice.customerName)}</p>
              <p><strong>نوع العملية:</strong> ${Utils.escapeHtml(invoice.typeLabel)}</p>
              <p><strong>التاريخ:</strong> ${Utils.escapeHtml(Utils.formatDate(invoice.createdAt, true))}</p>
              <p><strong>الموظف المنفذ:</strong> ${Utils.escapeHtml(invoice.employeeName)}</p>
            </div>
            <table>
              <thead>
                <tr>
                  <th>التفاصيل</th>
                  <th>الكمية</th>
                  <th>السعر</th>
                  <th>الإجمالي</th>
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
            <p class="total">الإجمالي النهائي: ${Utils.formatCurrency(invoice.total)}</p>
            <p class="foot">تم إنشاء الفاتورة عبر نظام Lizan Accounting</p>
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
  }
}
