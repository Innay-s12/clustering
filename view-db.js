const sqlite3 = require('sqlite3').verbose();
const path = require('path'); // Pastikan library 'path' ini sudah di-require di atas

// 1. Atur lokasi database agar fleksibel (Server vs Laptop)
const dbDir = process.env.NODE_ENV === 'production' 
  ? '/app/data'                     // Folder permanen di Zeabur
  : path.join(__dirname, 'data');   // Folder 'data' lokal di laptop kamu

const dbPath = path.join(dbDir, 'database.sqlite');

// 2. Koneksikan menggunakan dbPath yang baru
const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Gagal konek database:', err.message);
    } else {
        console.log('Database berhasil terkoneksi di:', dbPath);
    }
});

db.serialize(() => {
  console.log('\n=== Data Pasien ===');
  db.each("SELECT * FROM patients", (err, row) => {
    if (err) throw err;
    console.log(row);
  });

  console.log('\n=== Centroid ===');
  db.each("SELECT * FROM centroids", (err, row) => {
    if (err) throw err;
    console.log(row);
  });

  console.log('\n=== Norm Params ===');
  db.each("SELECT * FROM norm_params", (err, row) => {
    if (err) throw err;
    console.log(row);
  });
});

db.close();