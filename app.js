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

// --- SPOLEHLIVÉ ZPRACOVÁNÍ FOTKY (FOTOAPARÁT I GALERIE) ---
async function fileToCompressedBase64(file) {
  const bitmap = await createImageBitmap(file);
  const maxW = 800;
  const scale = Math.min(1, maxW / bitmap.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.75);
}

async function handlePhotoSelect(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  const status = document.getElementById("ai-status");
  try {
    currentPhotoBase64 = await fileToCompressedBase64(file);
    const preview = document.getElementById("photo-preview");
    preview.src = currentPhotoBase64;
    preview.classList.remove("hidden");
    document.getElementById("photo-placeholder").classList.add("hidden");
    document.getElementById("btn-plantnet").disabled = false;
    document.getElementById("btn-gemini-care").disabled = false;
    status.classList.add("hidden");
  } catch (err) {
    status.textContent = `❌ Fotku se nepodařilo načíst: ${err.message}`;
    status.classList.remove("hidden");
  } finally {
    e.target.value = "";
  }
}

document.getElementById("plant-camera-input")?.addEventListener("change", handlePhotoSelect);
document.getElementById("plant-gallery-input")?.addEventListener("change", handlePhotoSelect);

// --- PLANTNET API ---
function base64ToBlob(dataUrl) {
  const parts = dataUrl.split(",");
  const byteString = atob(parts[1]);
  const ab = new ArrayBuffer(byteString.length);
  const ia = new Uint8Array(ab);
  for (let i = 0; i < byteString.length; i++) {
    ia[i] = byteString.charCodeAt(i);
  }
  return new Blob([ab], { type: "image/jpeg" });
}

document.getElementById("btn-plantnet").addEventListener("click", async () => {
  const status = document.getElementById("ai-status");
  if (!userSettings.plantnetKey) {
    status.textContent = "⚠️ Nejprve vlož PlantNet API klíč v Nastavení.";
    status.classList.remove("hidden");
    return;
  }
  status.textContent = "🔍 PlantNet analyzuje fotku...";
  status.classList.remove("hidden");

  const blob = base64ToBlob(currentPhotoBase64);
  let lastError = "Výpadek připojení k PlantNet";

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const formData = new FormData();
      formData.append("images", blob, "plant.jpg");
      formData.append("organs", "auto");

      const res = await fetch(`https://my-api.plantnet.org/v2/identify/all?api-key=${encodeURIComponent(userSettings.plantnetKey)}&lang=cs`, {
        method: "POST",
        body: formData
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || `HTTP ${res.status}`);
      }
      if (data.results && data.results.length > 0) {
        const best = data.results[0];
        const sciName = best.species.scientificNameWithoutAuthor;
        const commonName = (best.species.commonNames && best.species.commonNames[0]) || sciName;
        const score = Math.round(best.score * 100);
        document.getElementById("plant-name").value = commonName;
        document.getElementById("plant-latin").value = sciName;
        status.textContent = `✅ Rozpoznáno: ${commonName} (${sciName}) – shoda ${score} %`;
      } else {
        status.textContent = "❌ PlantNet druh nerozpoznal, zkus jiný úhel.";
      }
      return;
    } catch (err) {
      lastError = err.message === "Failed to fetch"
        ? "Spojení blokováno (ověř doménu tkodrla-lgtm.github.io v PlantNet účtu nebo vypni Štíty Brave)"
        : err.message;
      await new Promise(r => setTimeout(r, 1200));
    }
  }
  status.textContent = `❌ Chyba PlantNet: ${lastError}`;
});


// --- GEMINI API (NÁVRH PÉČE) ---
document.getElementById("btn-gemini-care").addEventListener("click", async () => {
  const status = document.getElementById("ai-status");
  if (!userSettings.geminiKey) {
    status.textContent = "⚠️ Nejprve vlož Gemini API klíč v Nastavení.";
    status.classList.remove("hidden");
    return;
  }
  status.textContent = "✨ Gemini připravuje plán péče...";
  status.classList.remove("hidden");

  const base64Data = currentPhotoBase64.split(",")[1];
  const prompt = "Identifikuj tuto pokojovou rostlinu a vrať POUZE platný JSON bez markdownu ve formátu: {\"name\": \"Český název\", \"latin\": \"Latinský název\", \"summerDays\": 5, \"winterDays\": 10, \"notes\": \"Stručná péče (světlo, zálivka, substrát, jedovatost pro psy)\"}";

  try {
    const text = await callGeminiVision(prompt, base64Data);
    const cleanJson = text.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(cleanJson);
    if (parsed.name) document.getElementById("plant-name").value = parsed.name;
    if (parsed.latin) document.getElementById("plant-latin").value = parsed.latin;
    if (parsed.summerDays) document.getElementById("water-summer").value = parsed.summerDays;
    if (parsed.winterDays) document.getElementById("water-winter").value = parsed.winterDays;
    if (parsed.notes) document.getElementById("plant-notes").value = parsed.notes;
    status.textContent = "✅ Gemini doplnil název i doporučenou zálivku!";
  } catch (err) {
    status.textContent = `❌ Chyba Gemini: ${err.message}`;
  }
});

async function callGeminiVision(promptText, base64Jpeg) {
  const models = ["gemini-3.8-flash", "gemini-3.8-flash-lite", "gemini-3.5-flash"];
  let lastError = "Neznámá chyba";

  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(userSettings.geminiKey)}`;
      const body = {
        contents: [{
          parts: [
            { text: promptText },
            { inline_data: { mime_type: "image/jpeg", data: base64Jpeg } }
          ]
        }]
      };
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (res.ok && data.candidates?.[0]?.content?.parts?.[0]?.text) {
        return data.candidates[0].content.parts[0].text;
      }
      lastError = data.error?.message || `HTTP ${res.status}`;
      if (res.status === 503 || res.status === 429) {
        await new Promise(r => setTimeout(r, 1200));
        continue;
      }
      break;
    }
  }
  throw new Error(lastError);
}

// --- PRÁCE S DATABÁZÍ ROSTLIN ---
document.getElementById("add-plant-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = "plant_" + Date.now();
  const newPlant = {
    id,
    name: document.getElementById("plant-name").value.trim(),
    latin: document.getElementById("plant-latin").value.trim(),
    zone: document.getElementById("plant-zone").value.trim(),
    waterSummer: Number(document.getElementById("water-summer").value),
    waterWinter: Number(document.getElementById("water-winter").value),
    notes: document.getElementById("plant-notes").value.trim(),
    photo: currentPhotoBase64 || "",
    lastWatered: new Date().toISOString(),
    createdAt: serverTimestamp()
  };

  await setDoc(doc(db, "users", currentUser.uid, "plants", id), newPlant);
  e.target.reset();
  currentPhotoBase64 = "";
  document.getElementById("photo-preview").classList.add("hidden");
  document.getElementById("photo-placeholder").classList.remove("hidden");
  document.getElementById("ai-status").classList.add("hidden");
  await loadPlants();
  document.querySelector('[data-target="tab-today"]').click();
});

async function loadPlants() {
  const snap = await getDocs(collection(db, "users", currentUser.uid, "plants"));
  plantsCache = snap.docs.map(d => d.data());
  updateZoneFilter();
  renderAll();
}

function getWaterInfo(plant) {
  const interval = isSummer() ? plant.waterSummer : plant.waterWinter;
  const last = new Date(plant.lastWatered);
  const diffDays = Math.floor((Date.now() - last.getTime()) / (1000 * 60 * 60 * 24));
  const remaining = interval - diffDays;
  const pct = Math.min(100, Math.max(5, Math.round((diffDays / interval) * 100)));
  return { interval, diffDays, remaining, pct };
}

function renderAll() {
  renderToday();
  renderCollection();
}

function renderToday() {
  const list = document.getElementById("today-list");
  list.innerHTML = "";
  const duePlants = plantsCache.filter(p => getWaterInfo(p).remaining <= 1)
    .sort((a, b) => getWaterInfo(a).remaining - getWaterInfo(b).remaining);

  document.getElementById("today-stats").textContent =
    duePlants.length === 0 ? "🎉 Všechny rostliny jsou zalité!" : `💧 Dnes nebo zítra potřebuje zálivku: ${duePlants.length}`;

  duePlants.forEach(p => list.appendChild(createPlantCard(p)));
}

function renderCollection() {
  const list = document.getElementById("collection-list");
  list.innerHTML = "";
  const zone = document.getElementById("zone-filter").value;
  const query = document.getElementById("search-input").value.toLowerCase();

  const filtered = plantsCache.filter(p => {
    const matchZone = zone === "all" || p.zone === zone;
    const matchQuery = p.name.toLowerCase().includes(query) || (p.latin && p.latin.toLowerCase().includes(query));
    return matchZone && matchQuery;
  });

  filtered.forEach(p => list.appendChild(createPlantCard(p)));
}

function createPlantCard(plant) {
  const info = getWaterInfo(plant);
  const card = document.createElement("div");
  card.className = "plant-card";

  if (plant.photo) {
    const img = document.createElement("img");
    img.className = "plant-img";
    img.src = plant.photo;
    img.alt = plant.name;
    img.addEventListener("click", () => openPlantModal(plant));
    card.appendChild(img);
  }

  const body = document.createElement("div");
  body.className = "plant-body";

  const zoneEl = document.createElement("div");
  zoneEl.className = "plant-zone";
  zoneEl.textContent = plant.zone;

  const nameEl = document.createElement("div");
  nameEl.className = "plant-name";
  nameEl.textContent = plant.name;
  nameEl.addEventListener("click", () => openPlantModal(plant));

  const latinEl = document.createElement("div");
  latinEl.className = "plant-latin";
  latinEl.textContent = plant.latin || " ";

  const statusWrap = document.createElement("div");
  statusWrap.className = "water-status";

  const track = document.createElement("div");
  track.className = "progress-track";
  const fill = document.createElement("div");
  fill.className = "progress-fill" + (info.remaining < 0 ? " overdue" : info.remaining === 0 ? " due" : "");
  fill.style.width = `${info.pct}%`;
  track.appendChild(fill);

  const row = document.createElement("div");
  row.className = "water-row";

  const text = document.createElement("span");
  text.className = "water-text";
  text.textContent = info.remaining < 0 ? `Zpoždění ${Math.abs(info.remaining)} d.` :
                     info.remaining === 0 ? "Zalít dnes" : `Za ${info.remaining} d.`;

  const btn = document.createElement("button");
  btn.className = "btn btn-water";
  btn.textContent = "💧 Zalít";
  btn.addEventListener("click", async () => {
    await updateDoc(doc(db, "users", currentUser.uid, "plants", plant.id), {
      lastWatered: new Date().toISOString()
    });
    await loadPlants();
  });

  row.append(text, btn);
  statusWrap.append(track, row);
  body.append(zoneEl, nameEl, latinEl, statusWrap);
  card.appendChild(body);
  return card;
}

// --- DETAIL ROSTLINY & GEMINI DOKTOR ---
function openPlantModal(plant) {
  const modal = document.getElementById("plant-modal");
  const body = document.getElementById("modal-body");
  body.innerHTML = "";

  const title = document.createElement("h3");
  title.textContent = plant.name;

  const sub = document.createElement("p");
  sub.className = "plant-latin";
  sub.textContent = `${plant.latin || ""} • ${plant.zone} (Léto: ${plant.waterSummer} d., Zima: ${plant.waterWinter} d.)`;

  const notes = document.createElement("p");
  notes.style.margin = "12px 0";
  notes.textContent = plant.notes || "Bez poznámek.";

  const diagTitle = document.createElement("p");
  diagTitle.style.cssText = "font-weight: 600; margin-bottom: 8px;";
  diagTitle.textContent = "🩺 Gemini Doktor – zhodnotit stav:";

  const camId = "diag-cam-" + Date.now();
  const galId = "diag-gal-" + Date.now();

  const camInput = document.createElement("input");
  camInput.type = "file";
  camInput.id = camId;
  camInput.accept = "image/*";
  camInput.setAttribute("capture", "environment");
  camInput.style.cssText = "position:absolute;width:1px;height:1px;opacity:0;overflow:hidden;";

  const galInput = document.createElement("input");
  galInput.type = "file";
  galInput.id = galId;
  galInput.accept = "image/jpeg,image/png,image/webp";
  galInput.style.cssText = "position:absolute;width:1px;height:1px;opacity:0;overflow:hidden;";

  const diagBtnRow = document.createElement("div");
  diagBtnRow.style.cssText = "display: flex; gap: 10px;";

  const diagCamLabel = document.createElement("label");
  diagCamLabel.htmlFor = camId;
  diagCamLabel.className = "btn btn-secondary";
  diagCamLabel.style.cssText = "flex: 1; margin: 0; text-align: center; cursor: pointer;";
  diagCamLabel.textContent = "📷 Vyfotit";

  const diagGalLabel = document.createElement("label");
  diagGalLabel.htmlFor = galId;
  diagGalLabel.className = "btn btn-secondary";
  diagGalLabel.style.cssText = "flex: 1; margin: 0; text-align: center; cursor: pointer;";
  diagGalLabel.textContent = "🖼️ Z galerie";

  diagBtnRow.append(diagCamLabel, diagGalLabel);

  const diagOut = document.createElement("div");
  diagOut.className = "ai-diagnosis-box hidden";

  async function runDiagnosis(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!userSettings.geminiKey) {
      diagOut.textContent = "⚠️ Nejprve vlož Gemini API klíč v Nastavení.";
      diagOut.classList.remove("hidden");
      return;
    }
    diagOut.textContent = "🩺 Gemini analyzuje listy a stav rostliny...";
    diagOut.classList.remove("hidden");

    try {
      const dataUrl = await fileToCompressedBase64(file);
      const b64 = dataUrl.split(",")[1];
      const reply = await callGeminiVision(
        `Jsi zkušený botanik. Zhodnoť zdravotní stav této rostliny (${plant.name}). Hledej známky přelití, sucha, nedostatku světla nebo škůdců. Odpověz stručně a prakticky v češtině.`,
        b64
      );
      diagOut.textContent = reply;
    } catch (err) {
      diagOut.textContent = `❌ Chyba Gemini: ${err.message}`;
    } finally {
      e.target.value = "";
    }
  }

  camInput.addEventListener("change", runDiagnosis);
  galInput.addEventListener("change", runDiagnosis);

  const delBtn = document.createElement("button");
  delBtn.className = "btn";
  delBtn.style.cssText = "background: var(--danger); color: #fff; margin-top: 16px; width: 100%;";
  delBtn.textContent = "Smazat rostlinu";
  delBtn.addEventListener("click", async () => {
    if (confirm(`Opravdu smazat ${plant.name}?`)) {
      await deleteDoc(doc(db, "users", currentUser.uid, "plants", plant.id));
      modal.classList.add("hidden");
      await loadPlants();
    }
  });

  body.append(title, sub, notes, diagTitle, diagBtnRow, camInput, galInput, diagOut, delBtn);
  modal.classList.remove("hidden");
}

document.getElementById("close-modal").addEventListener("click", () => {
  document.getElementById("plant-modal").classList.add("hidden");
});

function updateZoneFilter() {
  const select = document.getElementById("zone-filter");
  const current = select.value;
  const zones = [...new Set(plantsCache.map(p => p.zone).filter(Boolean))];
  select.innerHTML = '<option value="all">Všechny zóny</option>';
  zones.forEach(z => {
    const opt = document.createElement("option");
    opt.value = z;
    opt.textContent = z;
    select.appendChild(opt);
  });
  select.value = zones.includes(current) ? current : "all";
}

document.getElementById("zone-filter").addEventListener("change", renderCollection);
document.getElementById("search-input").addEventListener("input", renderCollection);

// --- EXPORT ZÁLOHY ---
document.getElementById("btn-export").addEven
