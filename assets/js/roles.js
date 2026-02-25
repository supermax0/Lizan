export const ROLE_DEFINITIONS = {
  super_admin: {
    key: "super_admin",
    label: "Super Admin",
    description: "وصول كامل لكل الفروع والإعدادات.",
    permissions: ["*"],
  },
  admin: {
    key: "admin",
    label: "Admin",
    description: "إدارة الفرع والمستخدمين والتقارير.",
    permissions: [
      "dashboard.view",
      "sales.use",
      "bookings.use",
      "inventory.manage",
      "customers.manage",
      "expenses.manage",
      "reports.view",
      "profit.view",
      "users.manage",
      "settings.manage",
      "logs.view",
    ],
  },
  accountant: {
    key: "accountant",
    label: "Accountant",
    description: "يركز على التقارير والمصاريف والصندوق.",
    permissions: [
      "dashboard.view",
      "sales.view",
      "bookings.view",
      "cashbox.view",
      "expenses.manage",
      "reports.view",
      "profit.view",
    ],
  },
  sales: {
    key: "sales",
    label: "Sales",
    description: "تنفيذ عمليات البيع وإدارة العملاء بشكل أساسي.",
    permissions: ["dashboard.view", "sales.use", "bookings.use", "customers.manage_light"],
  },
  reception: {
    key: "reception",
    label: "Reception",
    description: "إدارة الحجوزات واستقبال العملاء.",
    permissions: ["dashboard.view", "bookings.use", "customers.manage_light"],
  },
};

export class Roles {
  static normalizeRole(value) {
    const role = String(value ?? "").trim();
    if (!role) return "sales";
    if (ROLE_DEFINITIONS[role]) return role;
    if (role === "employee") return "sales";
    if (role === "manager") return "admin";
    if (role === "owner") return "super_admin";
    return "sales";
  }

  static getDefinition(role) {
    const key = this.normalizeRole(role);
    return ROLE_DEFINITIONS[key] || ROLE_DEFINITIONS.sales;
  }

  static getRoleLabel(role) {
    return this.getDefinition(role).label;
  }

  static userHasPermission(user, permission) {
    if (!user) return false;
    const def = this.getDefinition(user.role);
    if (!permission || permission === "*") return true;
    if (def.permissions.includes("*")) return true;
    return def.permissions.includes(permission);
  }

  static userHasAnyPermission(user, permissions) {
    if (!Array.isArray(permissions) || permissions.length === 0) return true;
    return permissions.some((permission) => this.userHasPermission(user, permission));
  }

  static getAllRoles() {
    return Object.values(ROLE_DEFINITIONS);
  }
}

