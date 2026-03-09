export class Utils {
  static supportsSecurePasswordHashing() {
    return Boolean(window.crypto?.subtle && window.crypto?.getRandomValues);
  }

  static bytesToHex(bytes) {
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  static timingSafeEqual(a, b) {
    const left = String(a ?? "");
    const right = String(b ?? "");
    if (left.length !== right.length) {
      return false;
    }
    let mismatch = 0;
    for (let idx = 0; idx < left.length; idx += 1) {
      mismatch |= left.charCodeAt(idx) ^ right.charCodeAt(idx);
    }
    return mismatch === 0;
  }

  static uuid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return `id-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
  }

  static nowISO() {
    return new Date().toISOString();
  }

  static normalizeText(value) {
    return String(value ?? "").trim().toLowerCase();
  }

  static toNumber(value, fallback = 0) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
  }

  static round2(value) {
    return Math.round((this.toNumber(value) + Number.EPSILON) * 100) / 100;
  }

  static formatCurrency(value) {
    return new Intl.NumberFormat("ar-IQ", {
      style: "currency",
      currency: "IQD",
      maximumFractionDigits: 0,
    }).format(this.toNumber(value));
  }

  static formatDate(dateValue, withTime = false) {
    if (!dateValue) {
      return "-";
    }
    const parsed = new Date(dateValue);
    if (Number.isNaN(parsed.getTime())) {
      return "-";
    }
    return parsed.toLocaleString(
      "ar-IQ",
      withTime
        ? {
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          }
        : {
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          }
    );
  }

  static startOfDay(dateValue = new Date()) {
    const d = new Date(dateValue);
    d.setHours(0, 0, 0, 0);
    return d;
  }

  static endOfDay(dateValue = new Date()) {
    const d = new Date(dateValue);
    d.setHours(23, 59, 59, 999);
    return d;
  }

  static dayDiffFromToday(dateValue) {
    const target = this.startOfDay(dateValue);
    const today = this.startOfDay(new Date());
    const diffMs = target.getTime() - today.getTime();
    return Math.round(diffMs / 86_400_000);
  }

  static dateScopeMatcher(scope, dateValue) {
    if (scope === "all") {
      return true;
    }
    if (!dateValue) {
      return false;
    }
    const diff = this.dayDiffFromToday(dateValue);
    if (scope === "today") {
      return diff === 0;
    }
    if (scope === "tomorrow") {
      return diff === 1;
    }
    if (scope === "dayAfterTomorrow") {
      return diff === 2;
    }
    return false;
  }

  static inPeriod(dateValue, period) {
    const target = new Date(dateValue);
    if (Number.isNaN(target.getTime())) {
      return false;
    }

    const now = new Date();
    if (period === "daily") {
      return this.startOfDay(target).getTime() === this.startOfDay(now).getTime();
    }
    if (period === "weekly") {
      const weekStart = this.startOfDay(new Date(now.getTime() - 6 * 86_400_000));
      return target >= weekStart && target <= this.endOfDay(now);
    }
    if (period === "monthly") {
      return target.getFullYear() === now.getFullYear() && target.getMonth() === now.getMonth();
    }
    return true;
  }

  static simpleHash(text) {
    const input = String(text ?? "");
    let hash = 0;
    for (let idx = 0; idx < input.length; idx += 1) {
      hash = (hash << 5) - hash + input.charCodeAt(idx);
      hash |= 0;
    }
    return `h-${Math.abs(hash)}`;
  }

  static isLegacyPasswordHash(storedHash) {
    return typeof storedHash === "string" && !storedHash.startsWith("v2$");
  }

  static async hashPassword(plainText) {
    const normalized = String(plainText ?? "");
    if (!this.supportsSecurePasswordHashing()) {
      return this.simpleHash(normalized);
    }

    const saltBytes = new Uint8Array(16);
    window.crypto.getRandomValues(saltBytes);
    const saltHex = this.bytesToHex(saltBytes);
    const payload = new TextEncoder().encode(`${saltHex}:${normalized}`);
    const digest = await window.crypto.subtle.digest("SHA-256", payload);
    const hashHex = this.bytesToHex(new Uint8Array(digest));
    return `v2$${saltHex}$${hashHex}`;
  }

  static async verifyPassword(storedHash, plainText) {
    const normalized = String(plainText ?? "");
    if (typeof storedHash !== "string" || storedHash.length === 0) {
      return false;
    }

    if (!storedHash.startsWith("v2$")) {
      return this.timingSafeEqual(storedHash, this.simpleHash(normalized));
    }

    if (!this.supportsSecurePasswordHashing()) {
      return false;
    }

    const parts = storedHash.split("$");
    if (parts.length !== 3) {
      return false;
    }

    const [, saltHex, expectedHashHex] = parts;
    if (!saltHex || !expectedHashHex) {
      return false;
    }

    const payload = new TextEncoder().encode(`${saltHex}:${normalized}`);
    const digest = await window.crypto.subtle.digest("SHA-256", payload);
    const actualHashHex = this.bytesToHex(new Uint8Array(digest));
    return this.timingSafeEqual(expectedHashHex, actualHashHex);
  }

  static escapeHtml(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  static sumBy(list, mapper) {
    return list.reduce((total, item) => total + this.toNumber(mapper(item)), 0);
  }

  static groupBy(list, keySelector) {
    return list.reduce((acc, item) => {
      const key = keySelector(item);
      if (!acc[key]) {
        acc[key] = [];
      }
      acc[key].push(item);
      return acc;
    }, {});
  }

  static downloadJSON(filename, payload) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  static readJSONFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result ?? ""));
          resolve(parsed);
        } catch (error) {
          reject(new Error("ملف JSON غير صالح."));
        }
      };
      reader.onerror = () => reject(new Error("فشل في قراءة الملف."));
      reader.readAsText(file, "utf-8");
    });
  }
}
