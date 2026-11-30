import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import { getFirestore, collection, doc, setDoc, getDoc, getDocs, deleteDoc, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBtw5Ch3KYwWml8YB61Z0nl6aDWZuLkrsE",
  authDomain: "moje-dzungle.firebaseapp.com",
  projectId: "moje-dzungle",
  storageBucket: "moje-dzungle.firebasestorage.app",
  messagingSenderId: "700623322496",
  appId: "1:700623322496:web:e2fe6af43d83a34e6c1565"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const provider = new GoogleAuthProvider();

let currentUser = null;
let userSettings = { plantnetKey: "", geminiKey: "", seasonMode: "auto" };
let plantsCache = [];
let currentPhotoBase64 = "";

// --- PŘIHLÁŠENÍ A INICIALIZACE ---
document.getElementById("btn-login").addEventListener("click", () => signInWithPopup(auth, provider));
document.getElementById("btn-logout").addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, async (user) => {
  if (user) {
    currentUser = user;
    document.getElementById("auth-screen").classList.add("hidden");
    document.getElementById("app-screen").classList.remove("hidden");
    await loadSettings();
    await loadPlants();
  } else {
    currentUser = null;
    document.getElementById("auth-screen").classList.remove("hidden");
    document.getElementById("app-screen").classList.add("hidden");
  }
});

// --- TÉMA (SVĚTLÝ / TMAVÝ REŽIM) ---
const savedTheme = localStorage.getItem("theme") || "light";
document.documentElement.setAttribute("data-theme", savedTheme);
document.getElementById("btn-theme").addEventListener("click", () => {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem("theme", next);
});

// --- NAVIGACE ---
document.querySelectorAll(".nav-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".tab-content").forEach(t => t.classList.add("hidden"));
    btn.classList.add("active");
    const target = btn.dataset.target;
    document.getElementById(target).classList.remove("hidden");
    const titles = {
      "tab-today": "Přehled Dnes",
      "tab-collection": "Moje Sbírka",
      "tab-add": "Přidat rostlinu",
      "tab-settings": "Nastavení & Záloha"
    };
    document.getElementById("page-title").textContent = titles[target];
  });
});

// --- NASTAVENÍ A API KLÍČE ---
async function loadSettings() {
  const ref = doc(db, "users", currentUser.uid, "config", "settings");
  const snap = await getDoc(ref);
  if (snap.exists()) {
    userSettings = { ...userSettings, ...snap.data() };
    document.getElementById("api-plantnet").value = userSettings.plantnetKey || "";
    document.getElementById("api-gemini").value = userSettings.geminiKey || "";
    document.getElementById("season-mode").value = userSettings.seasonMode || "auto";
  }
  updateSeasonBadge();
}

document.getElementById("settings-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  userSettings = {
    plantnetKey: document.getElementById("api-plantnet").value.trim(),
    geminiKey: document.getElementById("api-gemini").value.trim(),
    seasonMode: document.getElementById("season-mode").value
  };
  await setDoc(doc(db, "users", currentUser.uid, "config", "settings"), userSettings);
  updateSeasonBadge();
  renderAll();
  const st = document.getElementById("settings-status");
  st.textContent = "✅ Nastavení bezpečně uloženo.";
  st.classList.remove("hidden");
  setTimeout(() => st.classList.add("hidden"), 3000);
});

function isSummer() {
  if (userSettings.seasonMode === "summer") return true;
  if (userSettings.seasonMode === "winter") return false;
  const month = new Date().getMonth() + 1;
  return month >= 3 && month <= 10;
}

function updateSeasonBadge() {
  const badge = document.getElementById("season-indicator");
  badge.textContent = isSummer() ? "☀️ Letní režim" : "❄️ Zimní režim";
}

// --- KOMPRESE FOTKY V PROHLÍŽEČI ---
document.getElementById("photo-dropzone").addEventListener("click", () => {
  document.getElementById("plant-photo-input").click();
});

document.getElementById("plant-photo-input").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const maxW = 800;
      const scale = Math.min(1, maxW / img.width);
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      currentPhotoBase64 = canvas.toDataURL("image/jpeg", 0.75);
      
      const preview = document.getElementById("photo-preview");
      preview.src = currentPhotoBase64;
      preview.classList.remove("hidden");
      document.getElementById("photo-placeholder").classList.add("hidden");
      document.getElementById("btn-plantnet").disabled = false;
      document.getElementById("btn-gemini-care").disabled = false;
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
});

// --- PLANTNET API ---
document.getElementById("btn-plantnet").addEventListener("click", async () => {
  const status = document.getElementById("
                                         
