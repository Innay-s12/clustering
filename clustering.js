const sqlite3 = require('sqlite3').verbose();
const path = require('path');

// 1. Cek apakah aplikasi lagi jalan di server (production) atau di laptop (development)
const dbDir = process.env.NODE_ENV === 'production' 
  ? '/app/data'                     // Kalau di Zeabur, simpan ke dalam Volume khusus
  : path.join(__dirname, 'data');   // Kalau di laptop, simpan di folder 'data' lokal

const dbPath = path.join(dbDir, 'database.sqlite');

// 2. Hubungkan ke database dengan path yang sudah disesuaikan
const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Gagal konek database:', err.message);
    } else {
        console.log('Database terkoneksi di:', dbPath);
    }
});

async function getKMeansConfig() {
  return new Promise((resolve, reject) => {
    db.get("SELECT k, max_iter FROM kmeans_config LIMIT 1", (err, row) => {
      if (err) reject(err);
      else resolve(row || { k: 3, max_iter: 100 });
    });
  });
}

// ================= PARAMETER NORMALISASI =================
function getNormParams() {
  return new Promise((resolve, reject) => {
    db.all("SELECT feature, min_val, max_val FROM norm_params", (err, rows) => {
      if (err) reject(err);

      const params = {};

      rows.forEach(row => {
        params[row.feature] = {
          min: row.min_val,
          max: row.max_val
        };
      });

      resolve(params);
    });
  });
}

// ================= SAFE NORMALIZE =================
function safeNormalize(value, min, max) {

  if (
    value === null ||
    value === undefined ||
    isNaN(value)
  ) return 0;

  if (max === min) return 0;

  return (value - min) / (max - min);
}

function normalize(features, params) {
  return {
    age: safeNormalize(
      features.age,
      params.age.min,
      params.age.max
    ),

    bmi: safeNormalize(
      features.bmi,
      params.bmi.min,
      params.bmi.max
    ),

    fasting_glucose: safeNormalize(
      features.fasting_glucose,
      params.fasting_glucose.min,
      params.fasting_glucose.max
    ),

    family_history: features.family_history || 0
  };
}

function denormalize(centroidNorm, params) {
  return {
    age:
      centroidNorm.age *
        (params.age.max - params.age.min) +
      params.age.min,

    bmi:
      centroidNorm.bmi *
        (params.bmi.max - params.bmi.min) +
      params.bmi.min,

    fasting_glucose:
      centroidNorm.fasting_glucose *
        (params.fasting_glucose.max - params.fasting_glucose.min) +
      params.fasting_glucose.min,

    family_history: centroidNorm.family_history
  };
}

// ================= UTILITY =================
function euclideanDistance(a, b) {

  let sum = 0;

  for (let i = 0; i < a.length; i++) {

    const av = isNaN(a[i]) ? 0 : a[i];
    const bv = isNaN(b[i]) ? 0 : b[i];

    sum += (av - bv) ** 2;
  }

  return Math.sqrt(sum);
}

// ================= K-MEANS =================
async function kMeans(data, k = 3, maxIter = 100) {

  const features = data.map(d => [
    d.age,
    d.bmi,
    d.fasting_glucose,
    d.family_history
  ]);

  const n = features.length;

  if (n === 0) {
    return {
      centroids: [],
      labels: []
    };
  }

  // ================= VALIDASI =================
  if (n < k) {
    throw new Error(
      `Jumlah data (${n}) kurang dari jumlah cluster (${k})`
    );
  }

  // ================= INIT CENTROID =================
  let centroids = [];

  const used = new Set();

  while (
    centroids.length < k &&
    used.size < n
  ) {

    const idx = Math.floor(Math.random() * n);

    if (!used.has(idx)) {

      used.add(idx);

      centroids.push([...features[idx]]);
    }
  }

  let labels = new Array(n).fill(0);

  // ================= ITERASI =================
  for (let iter = 0; iter < maxIter; iter++) {

    let changed = false;

    // ================= ASSIGN =================
    for (let i = 0; i < n; i++) {

      let minDist = Infinity;

      let newLabel = 0;

      for (let j = 0; j < k; j++) {

        const dist = euclideanDistance(
          features[i],
          centroids[j]
        );

        if (dist < minDist) {
          minDist = dist;
          newLabel = j;
        }
      }

      if (labels[i] !== newLabel) {
        labels[i] = newLabel;
        changed = true;
      }
    }

    // ================= STOP =================
    if (!changed) break;

    // ================= UPDATE CENTROID =================
    const newCentroids = Array(k)
      .fill()
      .map(() => [0, 0, 0, 0]);

    const counts = Array(k).fill(0);

    for (let i = 0; i < n; i++) {

      const c = labels[i];

      for (let f = 0; f < 4; f++) {
        newCentroids[c][f] += features[i][f];
      }

      counts[c]++;
    }

    for (let j = 0; j < k; j++) {

      if (counts[j] > 0) {

        for (let f = 0; f < 4; f++) {
          newCentroids[j][f] /= counts[j];
        }

      } else {

        const rand = Math.floor(Math.random() * n);

        newCentroids[j] = [...features[rand]];
      }
    }

    centroids = newCentroids;
  }

  const centroidObjects = centroids.map(c => ({
    age: c[0],
    bmi: c[1],
    fasting_glucose: c[2],
    family_history: c[3]
  }));

  return {
    centroids: centroidObjects,
    labels
  };
}

// ================= SILHOUETTE SCORE =================
function calculateSilhouetteScore(
  data,
  labels,
  centroids
) {

  if (!data.length) return 0;

  const uniqueClusters = [...new Set(labels)];

  // minimal harus 2 cluster
  if (uniqueClusters.length < 2) {
    return 0;
  }

  const features = data.map(d => [
    d.age,
    d.bmi,
    d.fasting_glucose,
    d.family_history
  ]);

  const k = centroids.length;

  const silhouettes = [];

  for (let i = 0; i < features.length; i++) {

    const currentCluster = labels[i];

    // ================= a(i) =================
    let sameClusterDistances = [];

    for (let j = 0; j < features.length; j++) {

      if (
        i !== j &&
        labels[j] === currentCluster
      ) {

        sameClusterDistances.push(
          euclideanDistance(
            features[i],
            features[j]
          )
        );
      }
    }

    const a =
      sameClusterDistances.length > 0
        ? sameClusterDistances.reduce((s, v) => s + v, 0) /
          sameClusterDistances.length
        : 0;

    // ================= b(i) =================
    let b = Infinity;

    for (let c = 0; c < k; c++) {

      if (c === currentCluster) continue;

      let otherClusterDistances = [];

      for (let j = 0; j < features.length; j++) {

        if (labels[j] === c) {

          otherClusterDistances.push(
            euclideanDistance(
              features[i],
              features[j]
            )
          );
        }
      }

      if (otherClusterDistances.length > 0) {

        const avg =
          otherClusterDistances.reduce((s, v) => s + v, 0) /
          otherClusterDistances.length;

        if (avg < b) b = avg;
      }
    }

    // ================= SILHOUETTE =================
    const s =
      a === 0 && b === 0
        ? 0
        : (b - a) / Math.max(a, b);

    silhouettes.push(s);
  }

  const finalScore =
    silhouettes.reduce((s, v) => s + v, 0) /
    silhouettes.length;

  return Number(finalScore.toFixed(4));
}

// ================= SAVE CENTROIDS =================
async function saveCentroids(centroidsNorm) {

  return new Promise((resolve, reject) => {

    db.serialize(() => {

      db.run("DELETE FROM centroids");

      const stmt = db.prepare(
        "INSERT INTO centroids (cluster_id, centroid_norm) VALUES (?, ?)"
      );

      centroidsNorm.forEach((c, idx) => {

        stmt.run(
          idx + 1,
          JSON.stringify(c)
        );
      });

      stmt.finalize(err => {

        if (err) reject(err);
        else resolve();
      });
    });
  });
}

// ================= UPDATE NORM PARAMS =================
async function updateNormParams() {

  return new Promise((resolve, reject) => {

    db.get(
      "SELECT COUNT(*) as count FROM patients",
      (err, row) => {

        if (err) return reject(err);

        if (row.count === 0) {

          const defaults = [
            { feature: 'age', min_val: 20, max_val: 45 },
            { feature: 'bmi', min_val: 18, max_val: 40 },
            { feature: 'fasting_glucose', min_val: 70, max_val: 125 },
            { feature: 'family_history', min_val: 0, max_val: 1 }
          ];

          db.serialize(() => {

            db.run("DELETE FROM norm_params");

            const stmt = db.prepare(
              "INSERT INTO norm_params (feature, min_val, max_val) VALUES (?, ?, ?)"
            );

            defaults.forEach(p =>
              stmt.run(
                p.feature,
                p.min_val,
                p.max_val
              )
            );

            stmt.finalize(err =>
              err ? reject(err) : resolve()
            );
          });

        } else {

          const features = [
            'age',
            'bmi',
            'fasting_glucose',
            'family_history'
          ];

          Promise.all(

            features.map(f => {

              return new Promise((res, rej) => {

                db.get(
                  `SELECT MIN(${f}) as min_val, MAX(${f}) as max_val FROM patients`,
                  (err, row) => {

                    if (err) rej(err);

                    else {

                      res({
                        feature: f,
                        min_val: row.min_val,
                        max_val: row.max_val
                      });
                    }
                  }
                );
              });
            })

          ).then(results => {

            db.serialize(() => {

              db.run("DELETE FROM norm_params");

              const stmt = db.prepare(
                "INSERT INTO norm_params (feature, min_val, max_val) VALUES (?, ?, ?)"
              );

              results.forEach(p =>
                stmt.run(
                  p.feature,
                  p.min_val,
                  p.max_val
                )
              );

              stmt.finalize(err =>
                err ? reject(err) : resolve()
              );
            });

          }).catch(reject);
        }
      }
    );
  });
}

// ================= RETRAIN =================
async function retrainClusters() {

  const patients = await new Promise((resolve, reject) => {

    db.all(
      "SELECT id, age, bmi, fasting_glucose, family_history FROM patients",
      (err, rows) => {

        if (err) reject(err);
        else resolve(rows);
      }
    );
  });

  if (patients.length === 0) {
    throw new Error("Tidak ada data pasien");
  }

  await updateNormParams();

  const normParams = await getNormParams();

  const normalized = patients.map(p =>
    normalize(p, normParams)
  );

  const config = await getKMeansConfig();

  if (patients.length < config.k) {

    throw new Error(
      `Jumlah pasien (${patients.length}) kurang dari cluster (${config.k})`
    );
  }

  const {
    centroids,
    labels
  } = await kMeans(
    normalized,
    config.k,
    config.max_iter
  );

  // ================= SORT CLUSTER =================
const sortedCentroids = [...centroids]
  .map((c, idx) => ({
    oldLabel: idx + 1,
    glucose: c.fasting_glucose
  }))
  .sort((a, b) => a.glucose - b.glucose);

// ================= CLUSTER MAP =================
const clusterMap = {};

sortedCentroids.forEach((c, index) => {
  clusterMap[c.oldLabel] = index + 1;
});

  const silhouette_score =
    calculateSilhouetteScore(
      normalized,
      labels,
      centroids
    );

  console.log(
    "Silhouette Score:",
    silhouette_score
  );

  // ================= SAVE EVALUATION =================
  await new Promise((resolve, reject) => {

    db.run(
      `
      INSERT INTO clustering_evaluation
      (silhouette_score, total_data)
      VALUES (?, ?)
      `,
      [silhouette_score, patients.length],
      err => {

        if (err) reject(err);
        else resolve();
      }
    );
  });

  // ================= REORDER CENTROIDS =================
const reorderedCentroids = [];

for (let oldCluster in clusterMap) {

  const newCluster = clusterMap[oldCluster];

  reorderedCentroids[newCluster - 1] =
    centroids[oldCluster - 1];
}

// SAVE CENTROID YANG SUDAH SESUAI LABEL BARU
await saveCentroids(reorderedCentroids);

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

  // ================= RECOMMENDATION =================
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

  // ================= UPDATE PATIENT =================
  for (let i = 0; i < patients.length; i++) {

    const originalCluster = labels[i] + 1;

    const cluster =
      clusterMap[originalCluster] || 1;

    const recommendation =
      getRecommendation(cluster, config.k);

    await new Promise((resolve, reject) => {

      db.run(
        `
        UPDATE patients
        SET cluster = ?, recommendation = ?
        WHERE id = ?
        `,
        [
          cluster,
          recommendation,
          patients[i].id
        ],
        err => err ? reject(err) : resolve()
      );
    });
  }

  return {
    centroids,
    labels,
    silhouette_score
  };
}

// ================= ASSIGN CLUSTER =================
async function assignCluster(features) {

  const centroidsExist =
    await new Promise((resolve) => {

      db.get(
        "SELECT COUNT(*) as count FROM centroids",
        (err, row) => {

          resolve(
            !err &&
            row &&
            row.count > 0
          );
        }
      );
    });

  if (!centroidsExist) {

    try {

      await retrainClusters();

    } catch (err) {

      console.warn(
  "Fallback cluster:",
  err.message
);

const config = await getKMeansConfig();
const k = config.k;

if (k === 2) {

  return (
    features.fasting_glucose < 100
      ? 1
      : 2
  );
}

else if (k === 3) {

  if (features.fasting_glucose < 92)
    return 1;

  if (features.fasting_glucose < 125)
    return 2;

  return 3;
}

else {

  const step = 200 / k;

  return Math.min(
    k,
    Math.floor(
      features.fasting_glucose / step
    ) + 1
  );
}
    }
  }

  const normParams =
    await getNormParams();

  const norm =
    normalize(features, normParams);

  const centroids =
    await new Promise((resolve, reject) => {

      db.all(
        "SELECT cluster_id, centroid_norm FROM centroids",
        (err, rows) => {

          if (err) reject(err);

          else {

            const map = {};

            rows.forEach(r => {

              map[r.cluster_id] =
                JSON.parse(r.centroid_norm);
            });

            resolve(map);
          }
        }
      );
    });

  let minDist = Infinity;

  let best = 1;

  for (let cid in centroids) {

    const cent = centroids[cid];

    const dist = euclideanDistance(

      [
        norm.age,
        norm.bmi,
        norm.fasting_glucose,
        norm.family_history
      ],

      [
        cent.age,
        cent.bmi,
        cent.fasting_glucose,
        cent.family_history
      ]
    );

    if (dist < minDist) {

      minDist = dist;

      best = parseInt(cid);
    }
  }

  return best;
}

module.exports = {
  retrainClusters,
  assignCluster,
  getNormParams,
  updateNormParams,
  normalize,
  denormalize,
  calculateSilhouetteScore,
  getKMeansConfig,
};