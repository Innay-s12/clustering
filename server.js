const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const session = require('express-session');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const clustering = require('./clustering');

const app = express();
const port = 3000;

app.use(session({
  secret: 'klinik_secret_key_2025',
  resave: false,
  saveUninitialized: false,
  cookie: { secure: false, maxAge: 3600000 }
}));

// Redirect ke dashboard jika sudah login dan mencoba akses login.html
app.get('/login.html', (req, res) => {
  // Set header agar tidak ada cache
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  if (req.session && req.session.user) {
    if (req.session.user.role === 'admin') {
      return res.redirect('/admin.html');
    } else {
      return res.redirect('/index.html');
    }
  }
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// Root route: redirect sesuai session
app.get('/', (req, res) => {
  if (req.session && req.session.user) {
    if (req.session.user.role === 'admin') {
      return res.redirect('/admin.html');
    } else {
      return res.redirect('/index.html');
    }
  }
  // Jika belum login, arahkan ke login.html
  res.redirect('/login.html');
});

app.use(cors());
app.use(bodyParser.json());

app.use((req, res, next) => {
  if (req.path.endsWith('.html')) {
    // Jika belum login, arahkan ke login
    if (!req.session || !req.session.user) {
      return res.redirect('/login.html');
    }
    const role = req.session.user.role;
    // Admin tidak boleh akses index.html atau monitoring.html
    if (role === 'admin' && (req.path === '/index.html' || req.path === '/monitoring.html')) {
      return res.redirect('/admin.html');
    }
    // Bidan tidak boleh akses admin.html
    if (role === 'bidan' && req.path === '/admin.html') {
      return res.redirect('/index.html');
    }
  }
  next();
});

// Nonaktifkan cache untuk semua file HTML
app.use((req, res, next) => {
  if (req.path.endsWith('.html')) {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
  next();
});

const express = require('express');
const app = express();
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const clustering = require('./clustering');

// --- 1. Ini BIARKAN TETAP SEPERTI ASLINYA ---
app.use(express.static(path.join(__dirname, 'public')));

// --- 2. Ini YANG DIUBAH (Logika pemisah database) ---
const dbDir = process.env.NODE_ENV === 'production' 
  ? '/app/data'                     // Folder Volume khusus di Zeabur (Aman & Permanen)
  : path.join(__dirname, 'data');   // Folder 'data' lokal di laptop kamu

const dbPath = path.join(dbDir, 'database.sqlite');

const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Gagal konek database:', err.message);
    } else {
        console.log('Database berhasil terkoneksi di:', dbPath);
    }
});

// --- Inisialisasi database: pastikan semua kolom yang diperlukan ada dan default value ---
db.serialize(() => {
  // Tambahkan kolom jika belum ada
  const columnsToAdd = [
    { name: 'bmi', type: 'REAL' },
    { name: 'family_history', type: 'INTEGER' },
    { name: 'fasting_glucose', type: 'REAL' },
    { name: 'glucose_1h', type: 'REAL' },
    { name: 'height', type: 'REAL' },
    { name: 'weight', type: 'REAL' }
  ];
  columnsToAdd.forEach(col => {
    db.run(`ALTER TABLE patients ADD COLUMN ${col.name} ${col.type}`, (err) => {
      if (err && !err.message.includes('duplicate column')) {
        console.log(`Kolom ${col.name} sudah ada atau error: ${err.message}`);
      }
    });
  });

});

// Middleware
function requireLogin(req, res, next) {
  if (req.session && req.session.user) return next();
  const accept = req.headers.accept || '';
  if (req.xhr || accept.includes('json')) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  res.redirect('/login.html');
}

function requireAdmin(req, res, next) {
  if (req.session && req.session.user && req.session.user.role === 'admin') return next();
  res.status(403).json({ error: 'Forbidden' });
}

app.use(/^\/(?!login\.html$|api\/login|api\/logout).*/, (req, res, next) => {
  if (req.path.match(/\.(css|js|png|jpg|jpeg|gif|ico)$/)) return next();
  requireLogin(req, res, next);
});

// Endpoint login/logout (sama seperti sebelumnya, tidak perlu diubah)
app.post('/api/login', (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({
      success: false,
      message: 'Semua field harus diisi'
    });
  }

  db.get(
    "SELECT * FROM users WHERE username = ? AND password = ?",
    [username, password],
    (err, user) => {

      if (err) {
        return res.status(500).json({
          success: false,
          message: 'Database error'
        });
      }

      if (user) {

        req.session.user = {
          id: user.id,
          username: user.username,
          role: user.role
        };

        res.json({
          success: true,
          role: user.role
        });

      } else {

        res.status(401).json({
          success: false,
          message: 'Username atau password salah'
        });

      }
    }
  );
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(err => {
    if (err) return res.status(500).json({ error: 'Logout gagal' });
    res.json({ success: true });
  });
});

app.get('/api/check-session', (req, res) => {
  if (req.session && req.session.user) {
    res.json({ loggedIn: true, user: req.session.user });
  } else {
    res.json({ loggedIn: false });
  }
});

// GET all patients
app.get('/api/patients', (req, res) => {
  db.all("SELECT * FROM patients ORDER BY created_at DESC", (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

function getClusterLabel(cluster, totalK) {

  if (totalK === 2) {
    return cluster === 1
      ? 'Rendah'
      : 'Tinggi';
  }

  if (totalK === 3) {

    const labels = {
      1: 'Rendah',
      2: 'Sedang',
      3: 'Tinggi'
    };

    return labels[cluster];
  }

  if (totalK === 4) {

    const labels = {
      1: 'Rendah',
      2: 'Sedang',
      3: 'Tinggi',
      4: 'Sangat Tinggi'
    };

    return labels[cluster];
  }

  if (totalK === 5) {

    const labels = {
      1: 'Sangat Aman',
      2: 'Rendah',
      3: 'Sedang',
      4: 'Tinggi',
      5: 'Sangat Tinggi'
    };

    return labels[cluster];
  }

  return `Cluster ${cluster}`;
}

function getRecommendation(cluster, totalK = currentK) {

  const label =
    getClusterLabel(cluster, totalK);

  switch (label) {

    case 'Sangat Aman':
      return 'Kondisi normal. Pertahankan pola hidup sehat dan lakukan kontrol rutin bulanan ke Bidan.';

    case 'Rendah':
      return 'Batasi konsumsi makanan/minuman manis. Evaluasi ulang kadar gula darah pada kunjungan berikutnya.';

    case 'Sedang':
      return 'Batasi asupan karbohidrat, lakukan konseling diet dengan Ahli Gizi, dan cek gula darah berkala.';

    case 'Tinggi':
      return 'Rujuk ke Dokter Spesialis Penyakit Dalam (Sp.PD) & Dokter Kandungan (Sp.OG) untuk regulasi glukosa.';

    case 'Sangat Tinggi':
      return 'Segera rujuk ke Dokter Sp.PD Konsultan Diabetes (Sp.PD-KEMD) & Dokter Obgyn Konsultan Fetomaternal (Sp.OG-KFM).';

    default:
      return 'Tidak ada rekomendasi';
  }
}

// POST new patient
app.post('/api/patients', async (req, res) => {
  const { name, age, height, weight, bmi, gestational_weeks, family_history, fasting_glucose, glucose_1h } = req.body;
  if (
  !name ||
  name.trim() === '' ||
  isNaN(age) ||
  isNaN(bmi) ||
  isNaN(fasting_glucose) ||
  Number(age) <= 0 ||
  Number(bmi) <= 0
) {
  return res.status(400).json({
    error: "Data tidak valid"
  });
}
  try {
const features = {
  age: Number(age),
  bmi: Number(bmi),
  fasting_glucose: Number(fasting_glucose),
  glucose_1h: Number(glucose_1h),
  family_history: Number(family_history)
};
    let cluster;
    try {
      cluster = await clustering.assignCluster(features);
    } catch (err) {
      console.error('assignCluster error:', err);
      // Fallback berdasarkan kriteria gula darah puasa
      const config = await clustering.getKMeansConfig();
const k = config.k;

if (k === 2) {

  cluster =
    fasting_glucose < 100 ? 1 : 2;

}
else if (k === 3) {

  if (fasting_glucose < 92) cluster = 1;
  else if (fasting_glucose < 125) cluster = 2;
  else cluster = 3;

}
else {

  const step = 200 / k;

  cluster =
    Math.min(
      k,
      Math.floor(fasting_glucose / step) + 1
    );
}
    }
    // INSERT dengan nilai default untuk blood_sugar dan insulin (kolom lama)
    const config = await clustering.getKMeansConfig();

    const recommendation =
      getRecommendation(cluster, config.k);

    db.run(
      `INSERT INTO patients 
      (name, age, height, weight, bmi, gestational_weeks, family_history, fasting_glucose, glucose_1h, cluster, recommendation, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
      [name, age, height, weight, bmi, gestational_weeks, family_history, fasting_glucose, glucose_1h, cluster, recommendation],
      function(err) {
        if (err) {
          console.error('Database insert error:', err.message);
          return res.status(500).json({ error: err.message });
        }
        res.json({ id: this.lastID, cluster, recommendation });
      }
    );
  } catch (error) {
    console.error('POST error:', error);
    res.status(500).json({ error: error.message });
  }
});

// PUT update patient
app.put('/api/patients/:id', requireLogin, async (req, res) => {
  const { id } = req.params;
  const { name, age, height, weight, bmi, gestational_weeks, family_history, fasting_glucose, glucose_1h } = req.body;

  try {
const features = {
  age: Number(age),
  bmi: Number(bmi),
  fasting_glucose: Number(fasting_glucose),
  glucose_1h: Number(glucose_1h),
  family_history: Number(family_history)
};
    let cluster;
    try {
      cluster = await clustering.assignCluster(features);
    } catch (err) {
      const config = await clustering.getKMeansConfig();
const k = config.k;

if (k === 2) {

  cluster =
    fasting_glucose < 100 ? 1 : 2;

}
else if (k === 3) {

  if (fasting_glucose < 92) cluster = 1;
  else if (fasting_glucose < 125) cluster = 2;
  else cluster = 3;

}
else {

  const step = 200 / k;

  cluster =
    Math.min(
      k,
      Math.floor(fasting_glucose / step) + 1
    );
}
    }

      const config = await clustering.getKMeansConfig();

      const recommendation =
        getRecommendation(cluster, config.k);

    db.run(
      `UPDATE patients 
       SET name=?, age=?, height=?, weight=?, bmi=?, gestational_weeks=?, family_history=?, 
          fasting_glucose=?, glucose_1h=?, cluster=?, recommendation=?
       WHERE id=?`,
      [name, age, height, weight, bmi, gestational_weeks, family_history, fasting_glucose, glucose_1h, cluster, recommendation, id],
      function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ updated: this.changes, cluster, recommendation });
      }
    );

  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE patient
app.delete('/api/patients/:id', requireLogin, (req, res) => {
  const { id } = req.params;
  db.run("DELETE FROM patients WHERE id = ?", id, function(err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ deleted: this.changes });
  });
});

// Retrain
app.post('/api/retrain',
  requireLogin,
  async (req, res) => {
  try {
    const result = await clustering.retrainClusters();

    res.json({
      message: "Retraining berhasil",
      centroids: result.centroids,
      silhouette_score: result.silhouette_score
    });

  } catch (error) {
    console.error('======================');
    console.error('RETRAIN ERROR');
    console.error(error);
    console.error(error.message);
    console.error(error.stack);
    console.error('======================');
    res.status(500).json({ error: error.message });
  }
});

// GET silhouette score terakhir
app.get('/api/silhouette-score', (req, res) => {
  db.get(`
    SELECT silhouette_score, created_at
    FROM clustering_evaluation
    ORDER BY id DESC
    LIMIT 1
  `, (err, row) => {

    if (err) {
      return res.status(500).json({
        error: err.message
      });
    }

    res.json(row || {
      silhouette_score: null
    });
  });
});

// GET history silhouette score
app.get('/api/silhouette-history', (req, res) => {

  db.all(`
    SELECT silhouette_score, created_at
    FROM clustering_evaluation
    ORDER BY id ASC
  `, (err, rows) => {

    if (err) {
      return res.status(500).json({
        error: err.message
      });
    }

    res.json(rows);
  });
});

// Get centroids
app.get('/api/centroids', async (req, res) => {
  db.all("SELECT cluster_id, centroid_norm FROM centroids", async (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    try {
      const normParams = await clustering.getNormParams();
      const centroids = rows.map(row => {
        const norm = JSON.parse(row.centroid_norm);
        const denorm = clustering.denormalize(norm, normParams);
        return { cluster_id: row.cluster_id, centroid_norm: norm, centroid_denorm: denorm };
      });
      res.json(centroids);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
});

// GET config
app.get('/api/kmeans-config', (req, res) => {
  db.get("SELECT * FROM kmeans_config LIMIT 1", (err, row) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(row || { k: 3, max_iter: 100 });
  });
});

// UPDATE config
app.put('/api/kmeans-config', (req, res) => {
  let { k, max_iter } = req.body;

  k = parseInt(k);
  max_iter = parseInt(max_iter);

  // Batasi nilai k
  if (isNaN(k) || k < 2 || k > 5) {
    return res.status(400).json({
      error: 'Nilai k hanya boleh antara 2 sampai 5'
    });
  }

  db.run(
    "UPDATE kmeans_config SET k=?, max_iter=? WHERE id=1",
    [k, max_iter],
    function(err) {

      if (err) {
        return res.status(500).json({
          error: err.message
        });
      }

      res.json({
        updated: true
      });

    }
  );
});

app.put('/api/users/:id', requireAdmin, (req, res) => {

  const { username, password, role } = req.body;
  const id = req.params.id;

  if (!username || !role) {
    return res.status(400).json({
      error: 'Username dan role wajib diisi'
    });
  }

  let sql;
  let params;

  // Jika password diubah
  if (password && password.trim() !== '') {

    sql = `
      UPDATE users
      SET username=?, password=?, role=?
      WHERE id=?
    `;

    params = [username, password, role, id];

  } else {

    sql = `
      UPDATE users
      SET username=?, role=?
      WHERE id=?
    `;

    params = [username, role, id];
  }

  db.run(sql, params, function(err) {

    if (err) {

      console.error(err);

      return res.status(500).json({
        error: 'Gagal update user'
      });
    }

    res.json({
      success: true,
      updated: this.changes
    });

  });

});

// User management (admin only)
app.get('/api/users', requireAdmin, (req, res) => {
  db.all("SELECT id, username, password, role, created_at FROM users", (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

app.post('/api/users', requireAdmin, (req, res) => {
  const { username, password, role } = req.body;
  if (!username || !password || !role) {
    return res.status(400).json({ error: 'Semua field harus diisi' });
  }
  db.run("INSERT INTO users (username, password, role) VALUES (?, ?, ?)", [username, password, role], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ id: this.lastID });
  });
});

app.delete('/api/users/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  db.run("DELETE FROM users WHERE id = ?", id, function(err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ success: true });
  });
});

app.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
});