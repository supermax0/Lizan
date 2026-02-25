// firest ore-backup.js
// ربط بسيط مع Firestore للنسخ الاحتياطي / الاسترجاع فقط، بدون لمس نظام الدخول.

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth, signInWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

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
let auth;
let db;

function getApp() {
  if (!app) app = initializeApp(firebaseConfig);
  return app;
}

function getAuthInstance() {
  if (!auth) auth = getAuth(getApp());
  return auth;
}

function getDbInstance() {
  if (!db) db = getFirestore(getApp());
  return db;
}

async function ensureSignedIn() {
  const authInstance = getAuthInstance();
  if (authInstance.currentUser) return authInstance.currentUser;

  const email = window.prompt("أدخل بريد Firebase المستخدم للنسخ السحابي:");
  const password = window.prompt("أدخل كلمة المرور لهذا الحساب:");
  if (!email || !password) {
    throw new Error("تم إلغاء تسجيل الدخول إلى Firebase.");
  }

  const cred = await signInWithEmailAndPassword(authInstance, email, password);
  return cred.user;
}

const COLLECTION = "lizanBackups";
const FIELD = "json";

export async function backupToCloud(dbObject) {
  const user = await ensureSignedIn();
  const ref = doc(getDbInstance(), COLLECTION, user.uid);
  await setDoc(
    ref,
    {
      [FIELD]: JSON.stringify(dbObject),
      updatedAt: new Date().toISOString(),
    },
    { merge: true },
  );
}

export async function restoreFromCloud() {
  const user = await ensureSignedIn();
  const ref = doc(getDbInstance(), COLLECTION, user.uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    throw new Error("لا توجد نسخة سحابية محفوظة لهذا الحساب بعد.");
  }
  const data = snap.data();
  const json = data && data[FIELD];
  if (typeof json !== "string") {
    throw new Error("صيغة النسخة في Firestore غير صالحة.");
  }
  return JSON.parse(json);
}

