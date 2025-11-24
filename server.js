
// AKA Online - Option B Complete Backend
// Node + Express + SQLite backend storing users, docs, logs, avatars.
// This backend is designed to be deployed on Render/Railway/etc.

const express = require("express");
const cors = require("cors");
const sqlite3 = require("sqlite3").verbose();
const { open } = require("sqlite");

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json({ limit: "10mb" }));

let db;

// Initialize database
async function initDb() {
  db = await open({
    filename: "./aka.db",
    driver: sqlite3.Database
  });

  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      code TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      avatar TEXT
    );
  `);

  await db.exec(`
    CREATE TABLE IF NOT EXISTS docs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      text TEXT NOT NULL,
      owner TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);

  await db.exec(`
    CREATE TABLE IF NOT EXISTS logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      details TEXT,
      user TEXT,
      timestamp INTEGER NOT NULL
    );
  `);

  // Seed default users if table empty
  const row = await db.get("SELECT COUNT(*) AS count FROM users");
  if (row.count === 0) {
    const defaults = [
      { name: "Aka", code: "aka2.2" },
      { name: "Hichem", code: "hichm2.5" },
      { name: "Narukya", code: "naru2.4" },
      { name: "Nyx", code: "nyxtv2.7" },
      { name: "Powpii", code: "powp2.3" },
      { name: "Thomas", code: "thms2.3" },
      { name: "Filipe", code: "fil.2.4" }
    ];
    for (const u of defaults) {
      await db.run(
        "INSERT INTO users (name, code, active) VALUES (?, ?, 1)",
        u.name,
        u.code
      );
    }
    console.log("Seeded default users");
  }
}

function isAdmin(user) {
  return user && user.name === "Aka";
}

async function addLog(type, details, userName) {
  try {
    await db.run(
      "INSERT INTO logs (type, details, user, timestamp) VALUES (?, ?, ?, ?)",
      type,
      details || "",
      userName || null,
      Date.now()
    );
  } catch (e) {
    console.error("Log error:", e);
  }
}

// ---- AUTH ----

app.post("/api/login", async (req, res) => {
  try {
    const { code } = req.body || {};
    if (!code) return res.status(400).json({ error: "Code requis" });
    const cc = String(code).toLowerCase();
    const user = await db.get(
      "SELECT * FROM users WHERE lower(code) = ? AND active = 1",
      cc
    );
    if (!user) {
      return res
        .status(401)
        .json({ error: "Code incorrect ou compte inactif" });
    }
    const cleanUser = {
      id: user.id,
      name: user.name,
      active: !!user.active,
      avatar: user.avatar || null
    };
    await addLog("login", `Connexion de ${user.name}`, user.name);
    res.json({ user: cleanUser });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

// ---- USERS (ADMIN & SELF) ----

app.get("/api/users", async (req, res) => {
  try {
    const rows = await db.all(
      "SELECT id, name, code, active, avatar FROM users ORDER BY name ASC"
    );
    res.json({ users: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

// change own code or admin change code for user
app.post("/api/users/change-code", async (req, res) => {
  try {
    const { name, newCode } = req.body || {};
    if (!name || !newCode)
      return res.status(400).json({ error: "Paramètres manquants" });

    const trimmed = String(newCode).trim();
    if (trimmed.length < 4) {
      return res.status(400).json({ error: "Code trop court" });
    }

    const conflict = await db.get(
      "SELECT id FROM users WHERE code = ? AND name <> ?",
      trimmed,
      name
    );
    if (conflict) {
      return res.status(400).json({ error: "Code déjà utilisé" });
    }

    await db.run("UPDATE users SET code = ? WHERE name = ?", trimmed, name);
    await addLog("change-code", `Changement de code pour ${name}`, name);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

app.post("/api/users/toggle-active", async (req, res) => {
  try {
    const { targetName, byName } = req.body || {};
    if (!targetName || !byName)
      return res.status(400).json({ error: "Paramètres manquants" });
    if (targetName === "Aka") {
      return res.status(400).json({ error: "Aka ne peut pas être désactivé" });
    }
    const admin = await db.get("SELECT * FROM users WHERE name = ?", byName);
    if (!isAdmin(admin)) {
      return res.status(403).json({ error: "Réservé à Aka" });
    }
    const user = await db.get("SELECT * FROM users WHERE name = ?", targetName);
    if (!user) return res.status(404).json({ error: "Utilisateur introuvable" });

    const newActive = user.active ? 0 : 1;
    await db.run("UPDATE users SET active = ? WHERE id = ?", newActive, user.id);
    await addLog(
      "access",
      `${newActive ? "Activation" : "Désactivation"} du compte ${targetName}`,
      byName
    );
    res.json({ ok: true, active: !!newActive });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

app.post("/api/users/reset-code", async (req, res) => {
  try {
    const { targetName, byName } = req.body || {};
    if (!targetName || !byName)
      return res.status(400).json({ error: "Paramètres manquants" });
    if (targetName === "Aka") {
      return res
        .status(400)
        .json({ error: "Le code d'Aka est géré manuellement" });
    }
    const admin = await db.get("SELECT * FROM users WHERE name = ?", byName);
    if (!isAdmin(admin)) {
      return res.status(403).json({ error: "Réservé à Aka" });
    }
    const base =
      targetName.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 4) ||
      "user";
    const newCode = base + ".reset";
    await db.run("UPDATE users SET code = ? WHERE name = ?", newCode, targetName);
    await addLog(
      "reset-code",
      `Réinitialisation du code pour ${targetName}`,
      byName
    );
    res.json({ ok: true, newCode });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

app.post("/api/users/avatar", async (req, res) => {
  try {
    const { name, avatar } = req.body || {};
    if (!name) return res.status(400).json({ error: "Nom requis" });
    await db.run("UPDATE users SET avatar = ? WHERE name = ?", avatar || null, name);
    await addLog("avatar", `Mise à jour de l'avatar pour ${name}`, name);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

// ---- DOCUMENTS ----

app.get("/api/docs", async (req, res) => {
  try {
    const rows = await db.all("SELECT * FROM docs ORDER BY created_at DESC");
    res.json({ docs: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

app.post("/api/docs", async (req, res) => {
  try {
    const { name, text, owner } = req.body || {};
    if (!name || !text || !owner) {
      return res.status(400).json({ error: "Paramètres manquants" });
    }
    const now = Date.now();
    const result = await db.run(
      "INSERT INTO docs (name, text, owner, created_at) VALUES (?, ?, ?, ?)",
      name,
      text,
      owner,
      now
    );
    await addLog("add", `Ajout de ${name}`, owner);
    res.json({ ok: true, id: result.lastID });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

app.delete("/api/docs/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const doc = await db.get("SELECT * FROM docs WHERE id = ?", id);
    if (!doc) return res.status(404).json({ error: "Document introuvable" });
    await db.run("DELETE FROM docs WHERE id = ?", id);
    await addLog("delete", `Suppression de ${doc.name}`, null);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

// ---- LOGS / STATS ----

app.get("/api/logs", async (req, res) => {
  try {
    const rows = await db.all(
      "SELECT * FROM logs ORDER BY timestamp DESC LIMIT 100"
    );
    res.json({ logs: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

app.delete("/api/logs", async (req, res) => {
  try {
    const { byName } = req.body || {};
    if (!byName) return res.status(400).json({ error: "Paramètres manquants" });
    const admin = await db.get("SELECT * FROM users WHERE name = ?", byName);
    if (!isAdmin(admin)) {
      return res.status(403).json({ error: "Réservé à Aka" });
    }
    await db.run("DELETE FROM logs");
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

app.get("/api/stats", async (req, res) => {
  try {
    const docs = await db.all("SELECT text FROM docs");
    let totalWords = 0;
    for (const d of docs) {
      const txt = String(d.text || "")
        .toLowerCase()
        .replace(/[^a-z0-9àâäçéèêëîïôöùûüœ]+/gi, " ");
      const tokens = txt.split(/\s+/).filter(Boolean);
      totalWords += tokens.length;
    }
    res.json({ docsCount: docs.length, totalWords });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log("AKA backend running on port " + PORT);
    });
  })
  .catch((err) => {
    console.error("DB init error", err);
  });
