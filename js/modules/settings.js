// GENORA DIGITAL — Modul: System Settings
// Tab: Profil Saya, Pengguna (Owner/Admin), Preferensi Sistem (Owner/Admin),
//      Status Konfigurasi (cek secrets backend), Tentang.
import { dbList, dbUpdate, edge, getSb } from '../core/api.js';
import { store } from '../core/store.js';
import { can } from '../core/rbac.js';
import { pageHeader, confirmDialog, toast, stateBox } from '../lib/ui.js';
import { escapeHtml, fmtDateTime } from '../lib/utils.js';
import { icon } from '../lib/icons.js';
import { roleLabel, updateMyProfile, changePassword } from '../core/auth.js';
import { APP_VERSION } from '../config.js';

export async function render(root) {
  const role = store.profile?.role;

  root.innerHTML = `
    ${pageHeader('System Settings', 'Profil akun, manajemen pengguna, preferensi sistem, dan status konfigurasi backend.')}
    <div class="tabs" id="set-tabs">
      <button class="tab-btn active" data-tab="profile">Profil Saya</button>
      ${can.userManage(role) ? '<button class="tab-btn" data-tab="users">Pengguna</button>' : ''}
      ${can.settingsWrite(role) ? '<button class="tab-btn" data-tab="prefs">Preferensi Sistem</button>' : ''}
      <button class="tab-btn" data-tab="health">Status Konfigurasi</button>
      <button class="tab-btn" data-tab="about">Tentang</button>
    </div>
    <div id="set-body"></div>`;

  const body = document.getElementById('set-body');
  const renderTab = async (tab) => {
    if (tab === 'profile') renderProfileTab(body);
    else if (tab === 'users') await renderUsersTab(body);
    else if (tab === 'prefs') await renderPrefsTab(body);
    else if (tab === 'health') await renderHealthTab(body);
    else renderAboutTab(body);
  };
  await renderTab('profile');
  document.getElementById('set-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.tab-btn');
    if (!btn) return;
    document.querySelectorAll('#set-tabs .tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    renderTab(btn.dataset.tab);
  });
}

// ---------------------------------------------------------------------------
function renderProfileTab(body) {
  const p = store.profile;
  body.innerHTML = `
    <div class="split-even">
      <div class="card">
        <div class="card-title">Data Profil</div>
        <div class="field"><label>Nama Lengkap</label><input id="f-name" value="${escapeHtml(p.full_name ?? '')}"/></div>
        <div class="form-row">
          <div class="field"><label>Telepon</label><input id="f-phone" value="${escapeHtml(p.phone ?? '')}"/></div>
          <div class="field"><label>Email (tidak dapat diubah di sini)</label><input value="${escapeHtml(p.email ?? '')}" disabled style="background:var(--surface-2)"/></div>
        </div>
        <div class="field"><label>Role</label><input value="${escapeHtml(roleLabel(p.role))}" disabled style="background:var(--surface-2)"/></div>
        <button class="btn btn-primary" id="btn-save-profile">${icon('check')} Simpan Profil</button>
      </div>
      <div class="card">
        <div class="card-title">Ganti Kata Sandi</div>
        <div class="field"><label>Kata Sandi Baru (min. 6 karakter)</label><input id="f-pass" type="password"/></div>
        <div class="field"><label>Konfirmasi Kata Sandi Baru</label><input id="f-pass2" type="password"/></div>
        <button class="btn btn-outline" id="btn-save-pass">${icon('lock')} Perbarui Kata Sandi</button>
        <div class="divider"></div>
        <p class="muted small">Terakhir masuk: ${fmtDateTime(p.last_login_at ?? p.created_at)}</p>
      </div>
    </div>`;

  document.getElementById('btn-save-profile').addEventListener('click', async () => {
    try {
      const { data, error } = await updateMyProfile({
        full_name: document.getElementById('f-name').value.trim() || p.full_name,
        phone: document.getElementById('f-phone').value.trim() || null,
      });
      if (error) throw error;
      store.profile = data;
      toast('Profil tersimpan', data.full_name, 'success');
    } catch (err) {
      toast('Gagal menyimpan', err.message, 'error');
    }
  });
  document.getElementById('btn-save-pass').addEventListener('click', async () => {
    const a = document.getElementById('f-pass').value;
    const b = document.getElementById('f-pass2').value;
    if (a.length < 6) { toast('Validasi', 'Kata sandi minimal 6 karakter.', 'warning'); return; }
    if (a !== b) { toast('Validasi', 'Konfirmasi kata sandi tidak cocok.', 'warning'); return; }
    try {
      await changePassword(a);
      toast('Kata sandi diperbarui', '', 'success');
    } catch (err) {
      toast('Gagal', err.message, 'error');
    }
  });
}

// ---------------------------------------------------------------------------
async function renderUsersTab(body) {
  let rows;
  try {
    rows = (await dbList('profiles', { select: '*, departments(name, code)', order: ['created_at', true] })).rows;
  } catch (err) {
    body.innerHTML = stateBox(String(err.message ?? err), 'Gagal memuat pengguna', 'alert');
    return;
  }
  const { rows: depts } = await dbList('departments', { order: ['code', true] }).catch(() => ({ rows: [] }));

  body.innerHTML = `
    <div class="card">
      <div class="flex-between">
        <div>
          <div class="card-title">Manajemen Pengguna</div>
          <div class="card-sub" style="margin-bottom:0">${rows.length} akun terdaftar. Role baru berlaku segera (di-upstream oleh RLS &amp; Edge Functions).</div>
        </div>
        <span class="chip">${icon('users')} ${rows.filter((r) => r.is_active).length} aktif</span>
      </div>
    </div>
    <div class="table-wrap mt"><table class="data-table" style="min-width:760px">
      <thead><tr><th>Pengguna</th><th>Role</th><th>Departemen</th><th>Status</th><th>Terdaftar</th><th style="text-align:right">Aksi</th></tr></thead>
      <tbody>
        ${rows.map((u) => `
        <tr>
          <td class="t-main">${escapeHtml(u.full_name)}
            <div class="muted small">${escapeHtml(u.email)}</div></td>
          <td>
            <select data-role="${u.id}" ${u.role === 'owner' ? 'disabled title="Role Owner tidak dapat diubah dari UI — ganti secara manual via SQL"' : ''}>
              ${['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'].map((r) =>
                `<option value="${r}" ${u.role === r ? 'selected' : ''}>${escapeHtml(roleLabel(r))}</option>`).join('')}
            </select>
          </td>
          <td>
            <select data-dept="${u.id}">
              <option value="">—</option>
              ${depts.map((d) => `<option value="${d.id}" ${u.department_id === d.id ? 'selected' : ''}>${escapeHtml(d.code)}</option>`).join('')}
            </select>
          </td>
          <td>${u.is_active ? '<span class="badge b-green">Aktif</span>' : '<span class="badge b-red">Nonaktif</span>'}</td>
          <td class="muted small">${fmtDateTime(u.created_at)}</td>
          <td><div class="row-actions">
            <button class="btn btn-xs ${u.is_active ? 'btn-outline' : 'btn-success'}" data-toggle="${u.id}" data-active="${u.is_active}">
              ${u.is_active ? 'Nonaktifkan' : 'Aktifkan'}</button>
          </div></td>
        </tr>`).join('')}
      </tbody>
    </table></div>
    <p class="muted small mt">${icon('alert')} Jaga jumlah akun <strong>owner</strong> seminimal mungkin. Menonaktifkan akun mencegah login tanpa menghapus data.</p>`;

  body.querySelectorAll('[data-role]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      try {
        await dbUpdate('profiles', sel.dataset.role, { role: sel.value });
        toast('Role diperbarui', roleLabel(sel.value), 'success');
      } catch (err) {
        toast('Gagal mengubah role', err.message, 'error');
      }
    });
  });
  body.querySelectorAll('[data-dept]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      try {
        await dbUpdate('profiles', sel.dataset.dept, { department_id: sel.value || null });
        toast('Penempatan diperbarui', '', 'success');
      } catch (err) {
        toast('Gagal', err.message, 'error');
      }
    });
  });
  body.querySelectorAll('[data-toggle]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const active = btn.dataset.active === 'true';
      const ok = await confirmDialog(active ? 'Nonaktifkan Akun' : 'Aktifkan Akun',
        active ? 'Pengguna tidak akan bisa login sampai diaktifkan kembali.' : 'Pengguna dapat login kembali.',
        { danger: active, confirmText: active ? 'Nonaktifkan' : 'Aktifkan' });
      if (!ok) return;
      try {
        await dbUpdate('profiles', btn.dataset.toggle, { is_active: !active });
        toast('Status akun diperbarui', '', 'success');
        render(document.getElementById('page-content'));
      } catch (err) {
        toast('Gagal', err.message, 'error');
      }
    });
  });
}

// ---------------------------------------------------------------------------
async function renderPrefsTab(body) {
  const s = store.settings;
  body.innerHTML = `
    <div class="split-even">
      <div class="card">
        <div class="card-title">Preferensi AI Backend</div>
        <div class="form-row">
          <div class="field"><label>Provider Default</label>
            <select id="f-provider">
              <option value="gemini" ${s.default_provider === 'openai' ? '' : 'selected'}>Gemini</option>
              <option value="openai" ${s.default_provider === 'openai' ? 'selected' : ''}>OpenAI</option>
            </select>
          </div>
          <div class="field"><label>Model Orchestrator (routing)</label><input id="f-orch" value="${escapeHtml(s.orchestrator_model?.model ?? 'gemini-2.5-flash')}"/></div>
        </div>
        <div class="form-row">
          <div class="field"><label>Model Gemini Default</label><input id="f-model-g" value="${escapeHtml(s.default_models?.gemini ?? 'gemini-2.5-flash')}"/></div>
          <div class="field"><label>Model OpenAI Default</label><input id="f-model-o" value="${escapeHtml(s.default_models?.openai ?? 'gpt-4o-mini')}"/></div>
        </div>
        <div class="form-row">
          <div class="field"><label>Rate Limit (panggilan/menit/user)</label><input id="f-rate" type="number" min="1" max="120" value="${Number(s.rate_limit_per_minute ?? 20)}"/></div>
          <div class="field"><label>Max Retry Queue</label><input id="f-retry" type="number" min="1" max="10" value="${Number(s.max_queue_attempts ?? 3)}"/></div>
        </div>
        <button class="btn btn-primary" id="btn-save-prefs">${icon('check')} Simpan Preferensi</button>
        <p class="muted small mt">${icon('alert')} Preferensi dibaca Edge Functions saat setiap eksekusi — perubahan langsung berlaku tanpa deploy ulang.</p>
      </div>
      <div class="card">
        <div class="card-title">Tabel Harga Model (estimasi USD / 1 juta token)</div>
        <div class="table-wrap"><table class="data-table" style="min-width:420px">
          <thead><tr><th>Model</th><th>Input</th><th>Output</th></tr></thead>
          <tbody>
            ${Object.entries(s.model_pricing ?? {}).map(([k, v]) => `
              <tr><td><code class="inline">${escapeHtml(k)}</code></td><td>$${escapeHtml(String(v.input))}</td><td>$${escapeHtml(String(v.output))}</td></tr>`).join('')}
          </tbody>
        </table></div>
        <p class="muted small mt">Estimasi biaya dihitung di Edge Function menggunakan tabel ini. Perbarui bila harga provider berubah (lihat <code>docs/AI_PROVIDERS_SETUP.md</code>).</p>
      </div>
    </div>`;

  document.getElementById('btn-save-prefs').addEventListener('click', async () => {
    const patches = {
      default_provider: document.getElementById('f-provider').value,
      orchestrator_model: { provider: document.getElementById('f-provider').value === 'openai' ? 'openai' : 'gemini', model: document.getElementById('f-orch').value.trim() },
      default_models: { gemini: document.getElementById('f-model-g').value.trim(), openai: document.getElementById('f-model-o').value.trim() },
      rate_limit_per_minute: Number(document.getElementById('f-rate').value || 20),
      max_queue_attempts: Number(document.getElementById('f-retry').value || 3),
    };
    try {
      for (const [key, value] of Object.entries(patches)) {
        await dbUpdate('app_settings', key, { value, updated_by: store.user?.id ?? null }, 'key');
      }
      await import('../core/auth.js').then((a) => a.loadSettings());
      toast('Preferensi tersimpan', 'Berlaku untuk eksekusi berikutnya.', 'success');
    } catch (err) {
      toast('Gagal menyimpan', err.message, 'error');
    }
  });
}

// ---------------------------------------------------------------------------
async function renderHealthTab(body) {
  body.innerHTML = '<div class="card">' + stateBox('Memeriksa backend…', 'Memuat', 'refresh') + '</div>';
  let health = null;
  let dbOk = false;
  let dbErr = '';
  try { health = await edge('health'); } catch (err) { health = null; }
  try { await getSb().from('ai_employees').select('id', { count: 'exact', head: true }); dbOk = true; }
  catch (err) { dbErr = err.message; }

  const gemini = health?.providers?.gemini;
  const openai = health?.providers?.openai;
  body.innerHTML = `
    <div class="grid grid-cols-2">
      <div class="card">
        <div class="card-title">Koneksi Database (Supabase)</div>
        ${dbOk
          ? '<span class="badge b-green">Terhubung — RLS aktif</span>'
          : `<span class="badge b-red">Gagal: ${escapeHtml(dbErr)}</span>`}
        <p class="muted small mt">Pemeriksaan ini menggunakan anon key — keberhasilan menandakan tabel &amp; policy siap dipakai.</p>
      </div>
      <div class="card">
        <div class="card-title">Secret AI Provider (di backend)</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${gemini === true ? '<span class="badge b-green">GEMINI_API_KEY tersedia</span>'
            : gemini === false ? '<span class="badge b-red">GEMINI_API_KEY belum diset</span>' : '<span class="badge b-gray">tidak terdeteksi</span>'}
          ${openai === true ? '<span class="badge b-green">OPENAI_API_KEY tersedia</span>'
            : openai === false ? '<span class="badge b-red">OPENAI_API_KEY belum diset</span>' : '<span class="badge b-gray">tidak terdeteksi</span>'}
        </div>
        <p class="muted small mt">Set secrets via <code class="inline">supabase secrets set GEMINI_API_KEY=... OPENAI_API_KEY=...</code> — panduan lengkap di <code>docs/AI_PROVIDERS_SETUP.md</code>. Nilai secret tidak pernah ditampilkan.</p>
      </div>
      <div class="card">
        <div class="card-title">Task Queue &amp; Retry</div>
        <p class="muted small">Retry otomatis berjalan bila pg_cron aktif (migration 004). Tanpa cron, task tertunda tetap bisa dieksekusi manual dari halaman Task (tombol "Jalankan Sekarang" / "Coba Lagi").</p>
      </div>
      <div class="card">
        <div class="card-title">Ringkasan Sistem</div>
        <dl class="kv">
          <dt>Versi</dt><dd>GENORA DIGITAL v${APP_VERSION}</dd>
          <dt>Waktu Server</dt><dd>${health?.server_time ? fmtDateTime(health.server_time) : '—'}</dd>
          <dt>Mode Auth</dt><dd>Supabase Authentication (JWT)</dd>
          <dt>Keamanan AI</dt><dd>Semua panggilan via Edge Functions</dd>
        </dl>
      </div>
    </div>`;
}

// ---------------------------------------------------------------------------
function renderAboutTab(body) {
  body.innerHTML = `
    <div class="card" style="max-width:720px">
      <div class="card-title">GENORA DIGITAL — AI Company Management System</div>
      <p class="muted">Model Semi-Autonomous AI Business dengan CEO manusia sebagai pengambil keputusan tertinggi.
      15 karyawan AI, AI Orchestrator, task queue dengan retry, Approval Center untuk tindakan berisiko,
      KPI dari data aktivitas aktual, RLS, dan audit trail penuh.</p>
      <div class="divider"></div>
      <dl class="kv">
        <dt>Versi</dt><dd>${APP_VERSION}</dd>
        <dt>Stack</dt><dd>HTML5 · CSS3 · Vanilla JS ES6+ · Supabase (PostgreSQL, Auth, Storage, Edge Functions) · Gemini &amp; OpenAI API</dd>
        <dt>Deployment</dt><dd>GitHub + Vercel (static hosting)</dd>
        <dt>Dokumentasi</dt><dd>Folder <code>docs/</code> — README, INSTALLATION, SUPABASE_SETUP, AI_PROVIDERS_SETUP, DEPLOYMENT, ARCHITECTURE</dd>
      </dl>
    </div>`;
}
