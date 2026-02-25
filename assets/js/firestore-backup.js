// firestore-backup.js
// مزامنة فورية مع Firestore باستخدام onSnapshot

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  onSnapshot,
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBkYkFIlWAe5gdPAjEqqqP6xlKF7odWspA",
  authDomain: "lizan-9ebdf.firebaseapp.com",
  projectId: "lizan-9ebdf",
  storageBucket: "lizan-9ebdf.firebasestorage.app",
  messagingSenderId: "885315070930",
  appId: "1:885315070930:web:55a38d7231f414f37b360b",
  measurementId: "G-90SQFXX4Q0",
};

let app;
let db;

function getApp() {
  if (!app) app = initializeApp(firebaseConfig);
  return app;
}

function getDbInstance() {
  if (!db) db = getFirestore(getApp());
  return db;
}

const COLLECTION = "lizanBackups";
const DOC_ID = "shared";
const FIELD = "json";

// throttle للكتابة: 3 ثوانٍ فقط بدلاً من 30
let lastCloudWriteAt = 0;
const WRITE_THROTTLE_MS = 3000;

export async function backupToCloud(dbObject) {
  const now = Date.now();
  if (now - lastCloudWriteAt < WRITE_THROTTLE_MS) return;
  lastCloudWriteAt = now;

  // سجّل وقت آخر كتابة محلية لمنع الحلقة اللانهائية
  window._lizanLastLocalWrite = now;

  const ref = doc(getDbInstance(), COLLECTION, DOC_ID);
  await setDoc(
    ref,
    {
      [FIELD]: JSON.stringify(dbObject),
      updatedAt: new Date().toISOString(),
    },
    { merge: true },
  );
}

export async function getCloudBackup() {
  try {
    const ref = doc(getDbInstance(), COLLECTION, DOC_ID);
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data();
    const json = data && data[FIELD];
    if (typeof json !== "string") return null;
    return JSON.parse(json);
  } catch (_) {
    return null;
  }
}

/**
 * subscribeToCloudChanges
 * يستمع لأي تغيير في Firestore ويستدعي callback(cloudDb)
 * عند وصول بيانات أحدث من المتصفح الآخر.
 *
 * يتجنب الحلقة اللانهائية: إذا كان التغيير نتيجة كتابة محلية
 * خلال آخر 8 ثوانٍ، يتم تجاهله.
 *
 * @param {function} callback - يُستدعى بـ (cloudDb) عند وصول تحديث خارجي
 * @returns {function} unsubscribe - لإيقاف الاستماع
 */
export function subscribeToCloudChanges(callback) {
  const ref = doc(getDbInstance(), COLLECTION, DOC_ID);

  const unsubscribe = onSnapshot(ref, (snap) => {
    if (!snap.exists()) return;
    const data = snap.data();
    const json = data && data[FIELD];
    if (typeof json !== "string") return;

    // تجنب الحلقة: إذا كانت الكتابة محلية خلال آخر 8 ثوانٍ نتجاهلها
    const sinceLocalWrite = Date.now() - (window._lizanLastLocalWrite || 0);
    if (sinceLocalWrite < 8000) return;

    let cloudDb;
    try {
      cloudDb = JSON.parse(json);
    } catch (_) {
      return;
    }

    callback(cloudDb);
  });

  return unsubscribe;
}
