// ================= LOAD DATA =================
async function loadPatients() {
  try {
    const response = await fetch('/api/patients');
    const patients = await response.json();

    const tbody = document.getElementById('patientsTableBody');
    tbody.innerHTML = '';

    patients.forEach(p => {
      const clusterLabel = getClusterLabel(p.cluster);

      const row = `<tr class="border-b">
        <td class="px-4 py-2 border">${p.name || '-'}</td>
        <td class="px-4 py-2 border">${p.age}</td>
        <td class="px-4 py-2 border">${p.bmi ? p.bmi.toFixed(1) : '-'}</td>
        <td class="px-4 py-2 border">${p.gestational_weeks}</td>
        <td class="px-4 py-2 border">${p.fasting_glucose}</td>
        <td class="px-4 py-2 border">${p.glucose_1h}</td>
        <td class="px-4 py-2 border">${p.family_history ? 'Ya' : 'Tidak'}</td>
        <td class="px-4 py-2 border">${clusterLabel}</td>
        <td class="px-4 py-2 border">${new Date(p.created_at).toLocaleString()}</td>
      </tr>`;

      tbody.innerHTML += row;
    });

  } catch (err) {
    console.error('Gagal memuat data pasien:', err);
  }
}

// ================= LABEL CLUSTER =================
function getClusterLabel(clusterId) {
  switch (clusterId) {
    case 1:
      return '<span class="bg-green-200 text-green-800 px-2 py-1 rounded">Risiko Rendah</span>';
    case 2:
      return '<span class="bg-yellow-200 text-yellow-800 px-2 py-1 rounded">Risiko Sedang</span>';
    case 3:
      return '<span class="bg-red-200 text-red-800 px-2 py-1 rounded">Risiko Tinggi</span>';
    default:
      return 'Tidak diketahui';
  }
}

// ================= SUBMIT =================
document.getElementById('patientForm').addEventListener('submit', async (e) => {
  e.preventDefault();

  const name = document.getElementById('name').value.trim();
  const age = parseInt(document.getElementById('age').value);
  const height = parseFloat(document.getElementById('height').value);
  const weight = parseFloat(document.getElementById('weight').value);

  const bmi = weight / ((height / 100) ** 2);

  const gestational_weeks = parseInt(document.getElementById('gestational_weeks').value);
  const family_history = parseInt(document.getElementById('family_history').value);
  const fasting_glucose = parseFloat(document.getElementById('fasting_glucose').value);
  const glucose_1h = parseFloat(document.getElementById('glucose_1h').value);

  // VALIDASI
  if (!name || age < 15 || age > 50) {
    alert("Data tidak valid");
    return;
  }

  const payload = {
    name,
    age,
    bmi,
    gestational_weeks,
    family_history,
    fasting_glucose,
    glucose_1h
  };

  try {
    const response = await fetch('/api/patients', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const result = await response.json();

    if (response.ok) {
      const clusterLabel = getClusterLabel(result.cluster);

      document.getElementById('resultMessage').innerHTML = `
        <div class="bg-green-100 border border-green-400 text-green-700 px-4 py-3 rounded">
          Data berhasil disimpan! Pasien masuk ke cluster: ${clusterLabel}
        </div>
      `;

      document.getElementById('patientForm').reset();
      loadPatients();

    } else {
      document.getElementById('resultMessage').innerHTML = `
        <div class="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded">
          Error: ${result.error}
        </div>
      `;
    }

  } catch (err) {
    console.error(err);
    document.getElementById('resultMessage').innerHTML = `
      <div class="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded">
        Terjadi kesalahan server.
      </div>
    `;
  }
});

// ================= RETRAIN =================
document.getElementById('retrainBtn').addEventListener('click', async () => {
  try {
    const response = await fetch('/api/retrain', { method: 'POST' });
    const result = await response.json();

    if (response.ok) {
      alert('Retraining cluster berhasil!');
      loadPatients();
    } else {
      alert('Gagal retrain: ' + result.error);
    }

  } catch (err) {
    console.error(err);
    alert('Terjadi kesalahan saat retrain.');
  }
});

// ================= INIT =================
loadPatients();