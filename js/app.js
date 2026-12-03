(function () {
  'use strict';

  const KUNCI_TOKEN = 'gt_iuran_token';
  const $ = function (sel) { return document.querySelector(sel); };
  const $$ = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };

  const rupiah = function (n) {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0
    }).format(Number(n) || 0);
  };

  const esc = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  const refreshIcons = function () {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  };

  /* ---------- STATE ---------- */
  const state = {
    token: localStorage.getItem(KUNCI_TOKEN) || '',
    hpLogin: '',
    otpTimerId: null,
    resendTimerId: null,
    statusData: null,
    selectedBlokIdx: 0,
    selectedYear: String(new Date().getFullYear()),
    selectedMonths: new Set(),
    uploadBase64: '',
    uploadMime: '',
    nominalAi: 0,
    adminTab: 'dashboard',
    adminDashboard: null,
    antreanBukti: [],
    selectedBuktiId: '',
    canVerifyBukti: false,
    antreanKwitansi: [],
    masterBlok: [],
    aiConfig: [],
    aiKeyStatus: {},
    canEditAi: false,
    auditList: []
  };

  /* ---------- TOAST NOTIFICATIONS ---------- */
  function toast(pesan, tipe) {
    const styles = {
      success: 'bg-paid-bg text-paid-text border-green-300',
      error: 'bg-unpaid-bg text-unpaid-text border-red-300',
      warning: 'bg-pending-bg text-pending-text border-yellow-300',
      info: 'bg-info-bg text-info-text border-blue-300'
    };
    const el = document.createElement('div');
    el.className = 'toast-enter pointer-events-auto rounded-xl border px-4 py-3 text-sm font-semibold shadow-md ' +
      (styles[tipe] || styles.info);
    el.textContent = pesan;
    $('#toast-container').appendChild(el);
    setTimeout(function () { el.remove(); }, 4200);
  }

  /* ---------- INDONESIAN TERBILANG ---------- */
  function terbilang(n) {
    n = Math.floor(Math.abs(Number(n) || 0));
    if (n === 0) return 'Nol Rupiah';
    const satuan = ['', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas'];
    function baca(x) {
      if (x < 12) return satuan[x];
      if (x < 20) return baca(x - 10) + ' Belas';
      if (x < 100) return baca(Math.floor(x / 10)) + ' Puluh' + (x % 10 ? ' ' + baca(x % 10) : '');
      if (x < 200) return 'Seratus' + (x - 100 ? ' ' + baca(x - 100) : '');
      if (x < 1000) return baca(Math.floor(x / 100)) + ' Ratus' + (x % 100 ? ' ' + baca(x % 100) : '');
      if (x < 2000) return 'Seribu' + (x - 1000 ? ' ' + baca(x - 1000) : '');
      if (x < 1000000) return baca(Math.floor(x / 1000)) + ' Ribu' + (x % 1000 ? ' ' + baca(x % 1000) : '');
      if (x < 1000000000) return baca(Math.floor(x / 1000000)) + ' Juta' + (x % 1000000 ? ' ' + baca(x % 1000000) : '');
      return baca(Math.floor(x / 1000000000)) + ' Miliar' + (x % 1000000000 ? ' ' + baca(x % 1000000000) : '');
    }
    return baca(n).replace(/\s+/g, ' ').trim() + ' Rupiah';
  }

  /* ---------- API CLIENT ---------- */
  async function apiGet(aksi, params) {
    const url = new URL(API_BASE, location.origin);
    url.searchParams.set('p', aksi);
    Object.keys(params || {}).forEach(function (k) {
      if (params[k] !== undefined && params[k] !== null) {
        url.searchParams.set(k, params[k]);
      }
    });
    const res = await fetch(url.toString(), { cache: 'no-store' });
    return res.json();
  }

  async function apiPost(aksi, payload) {
    const url = new URL(API_BASE, location.origin);
    url.searchParams.set('p', aksi);
    const body = Object.assign({ token: state.token }, payload || {});
    const res = await fetch(url.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify(body)
    });
    return res.json();
  }

  function handleSessionExpired(r) {
    if (r && r.sesi === false) {
      localStorage.removeItem(KUNCI_TOKEN);
      state.token = '';
      state.statusData = null;
      showPublicView('login');
      toast(r.pesan || 'Sesi berakhir. Silakan login ulang.', 'warning');
      return true;
    }
    return false;
  }

  /* ---------- SHELL & VIEW SWITCHING ---------- */
  function setShell(shellName) {
    ['shell-public', 'shell-resident', 'shell-admin'].forEach(function (id) {
      $('#' + id).classList.toggle('hidden', id !== 'shell-' + shellName);
    });
    window.scrollTo(0, 0);
  }

  function showPublicView(viewName) {
    setShell('public');
    ['kas', 'login', 'verif-qr'].forEach(function (v) {
      $('#view-' + v).classList.toggle('hidden', v !== viewName);
    });
    const cta = $('#btn-public-cta');
    if (state.token) {
      cta.dataset.nav = 'portal';
      cta.innerHTML = '<i data-lucide="user" class="w-4 h-4"></i><span>Portal Warga</span>';
    } else {
      cta.dataset.nav = 'login';
      cta.innerHTML = '<i data-lucide="log-in" class="w-4 h-4"></i><span>Masuk Warga</span>';
    }
    refreshIcons();
  }

  function showResidentTab(tabName) {
    setShell('resident');
    ['beranda', 'riwayat', 'bayar', 'profil'].forEach(function (t) {
      $('#view-' + t).classList.toggle('hidden', t !== tabName);
    });
    $$('.res-tab').forEach(function (btn) {
      const active = btn.dataset.resTab === tabName;
      btn.classList.toggle('text-primary', active);
      btn.classList.toggle('font-semibold', active);
      btn.classList.toggle('text-on-surface-muted', !active);
      const ind = btn.querySelector('.tab-indicator');
      if (ind) ind.classList.toggle('hidden', !active);
    });
    if (tabName === 'bayar') renderBayarMonths();
    refreshIcons();
  }

  function showAdminTab(tabName) {
    state.adminTab = tabName;
    setShell('admin');
    closeAdminDrawer();
    const titles = {
      dashboard: ['Dashboard & Monitor Tunggakan', 'Ringkasan kas RT dan daftar blok belum bayar'],
      verifikasi: ['Antrean Verifikasi Bendahara', 'Pemeriksaan bukti transfer & proses GrupBayar'],
      ketua: ['Persetujuan Ketua RT', 'Penandatanganan digital kwitansi dengan PIN 6 digit'],
      blok: ['Master Blok Warga', 'Kelola daftar blok, nomor WhatsApp, dan nominal iuran'],
      ai: ['Pengaturan AI & Log Audit', 'Failover pembaca bukti AI serta riwayat aktivitas']
    };
    const meta = titles[tabName] || titles.dashboard;
    $('#admin-page-title').textContent = meta[0];
    $('#admin-page-subtitle').textContent = meta[1];

    ['dashboard', 'verifikasi', 'ketua', 'blok', 'ai'].forEach(function (t) {
      $('#view-admin-' + t).classList.toggle('hidden', t !== tabName);
    });
    $$('.admin-nav-btn').forEach(function (btn) {
      const active = btn.dataset.adminTab === tabName;
      btn.classList.toggle('bg-surface/15', active);
      btn.classList.toggle('border-l-[3px]', active);
      btn.classList.toggle('border-accent', active);
      btn.classList.toggle('font-semibold', active);
      btn.classList.toggle('text-on-primary', active);
      btn.classList.toggle('text-on-primary/85', !active);
    });

    if (tabName === 'dashboard') loadAdminDashboard();
    else if (tabName === 'verifikasi') loadAntreanBukti();
    else if (tabName === 'ketua') loadAntreanKwitansi();
    else if (tabName === 'blok') loadMasterBlok();
    else if (tabName === 'ai') { loadAiConfig(); loadAuditList(); }
    refreshIcons();
  }

  function openAdminDrawer() {
    $('#admin-sidebar').classList.remove('-translate-x-full');
    $('#admin-backdrop').classList.remove('hidden');
  }

  function closeAdminDrawer() {
    $('#admin-sidebar').classList.add('-translate-x-full');
    $('#admin-backdrop').classList.add('hidden');
  }

  /* ---------- CHART RENDERER (ACCESSIBLE BARS + LEGEND) ---------- */
  function renderBarChart(container, trenList) {
    container.innerHTML = '';
    if (!trenList || !trenList.length) {
      container.innerHTML = '<p class="col-span-12 text-center text-sm text-on-surface-muted py-8">Belum ada data arus kas.</p>';
      return;
    }
    let maxVal = 1;
    trenList.forEach(function (t) {
      if (t.masuk > maxVal) maxVal = t.masuk;
      if (t.keluar > maxVal) maxVal = t.keluar;
    });
    trenList.forEach(function (t, idx) {
      const hIn = Math.max(4, Math.round((t.masuk / maxVal) * 100));
      const hOut = Math.max(4, Math.round((t.keluar / maxVal) * 100));
      const isLast = idx === trenList.length - 1;
      const col = document.createElement('div');
      col.className = 'flex flex-col items-center gap-1';
      col.title = t.label + ' — Masuk: ' + rupiah(t.masuk) + ' | Keluar: ' + rupiah(t.keluar);
      col.innerHTML =
        '<div class="flex items-end gap-1 h-28">' +
          '<div class="w-2.5 sm:w-3 bg-primary rounded-t transition-all" style="height:' + hIn + '%"></div>' +
          '<div class="w-2.5 sm:w-3 bg-accent rounded-t transition-all" style="height:' + hOut + '%"></div>' +
        '</div>' +
        '<span class="text-[11px] ' + (isLast ? 'font-bold text-primary' : 'text-on-surface-muted') + '">' + esc(t.labelPendek) + '</span>';
      container.appendChild(col);
    });
  }

  /* ============================================================================
   * SCREEN 1: KAS RT TRANSPARAN
   * ========================================================================== */
  async function loadKas() {
    $('#kas-saldo').innerHTML = '<span class="skeleton inline-block h-9 w-52"></span>';
    $('#kas-kategori').innerHTML = '<li class="skeleton h-10 w-full"></li><li class="skeleton h-10 w-full"></li>';
    try {
      const r = await apiGet('kas');
      if (!r.ok) throw new Error(r.pesan);
      const d = r.data;
      $('#kas-periode').textContent = d.periodeIni;
      $('#kas-saldo').textContent = rupiah(d.saldo);
      $('#kas-masuk').textContent = rupiah(d.masukBulan);
      $('#kas-keluar').textContent = rupiah(d.keluarBulan);
      $('#kas-diperbarui').textContent = 'Diperbarui: ' + d.diperbarui + ' WIB';

      renderBarChart($('#kas-chart'), d.tren12Bulan || []);

      const ul = $('#kas-kategori');
      ul.innerHTML = '';
      if (!d.keluarKategori || !d.keluarKategori.length) {
        ul.innerHTML = '<li class="text-sm text-on-surface-muted py-4 text-center">Belum ada pengeluaran pada bulan ini.</li>';
      } else {
        const totalOut = d.keluarBulan || 1;
        d.keluarKategori.forEach(function (k) {
          const pct = Math.min(100, Math.round((k.jumlah / totalOut) * 100));
          const li = document.createElement('li');
          li.className = 'flex flex-col gap-1';
          li.innerHTML =
            '<div class="flex items-center justify-between text-sm">' +
              '<span class="font-medium text-on-surface">' + esc(k.kategori) + '</span>' +
              '<span class="font-bold text-on-surface tabular-nums">' + rupiah(k.jumlah) + ' <span class="text-xs font-normal text-on-surface-muted">(' + pct + '%)</span></span>' +
            '</div>' +
            '<div class="w-full h-2 bg-outline rounded-full overflow-hidden">' +
              '<div class="h-full bg-primary rounded-full" style="width:' + pct + '%"></div>' +
            '</div>';
          ul.appendChild(li);
        });
      }
    } catch (err) {
      $('#kas-saldo').textContent = 'Gagal memuat data';
      toast('Gagal memuat Kas RT. Periksa koneksi Anda.', 'error');
    }
  }

  /* ============================================================================
   * SCREEN 2: LOGIN OTP WHATSAPP
   * ========================================================================== */
  function startOtpTimers() {
    clearInterval(state.otpTimerId);
    clearInterval(state.resendTimerId);
    let otpSec = 300;
    let resendSec = 60;
    const cd = $('#otp-countdown');
    const resendBtn = $('#btn-kirim-ulang');
    resendBtn.disabled = true;

    state.otpTimerId = setInterval(function () {
      otpSec--;
      if (otpSec <= 0) {
        clearInterval(state.otpTimerId);
        cd.textContent = 'Kedaluwarsa';
        return;
      }
      const m = String(Math.floor(otpSec / 60)).padStart(2, '0');
      const s = String(otpSec % 60).padStart(2, '0');
      cd.textContent = m + ':' + s;
    }, 1000);

    state.resendTimerId = setInterval(function () {
      resendSec--;
      if (resendSec <= 0) {
        clearInterval(state.resendTimerId);
        resendBtn.disabled = false;
        resendBtn.textContent = 'Kirim Ulang Kode';
        return;
      }
      resendBtn.textContent = 'Kirim Ulang (' + resendSec + 'd)';
    }, 1000);
  }

  function setupOtpBoxes() {
    const boxes = $$('#otp-boxes .otp-digit');
    boxes.forEach(function (box, idx) {
      box.addEventListener('input', function () {
        box.value = box.value.replace(/\D/g, '').slice(0, 1);
        if (box.value && idx < boxes.length - 1) boxes[idx + 1].focus();
      });
      box.addEventListener('keydown', function (e) {
        if (e.key === 'Backspace' && !box.value && idx > 0) boxes[idx - 1].focus();
      });
      box.addEventListener('paste', function (e) {
        e.preventDefault();
        const txt = (e.clipboardData || window.clipboardData).getData('text').replace(/\D/g, '').slice(0, 6);
        txt.split('').forEach(function (ch, i) { if (boxes[i]) boxes[i].value = ch; });
        if (boxes[Math.min(txt.length, 5)]) boxes[Math.min(txt.length, 5)].focus();
      });
    });
  }

  function getOtpCode() {
    return $$('#otp-boxes .otp-digit').map(function (b) { return b.value; }).join('');
  }

  function clearOtpBoxes() {
    $$('#otp-boxes .otp-digit').forEach(function (b) { b.value = ''; });
  }

  async function requestOtp(hpRaw) {
    const btn = $('#btn-minta');
    const msg = $('#pesan-login');
    btn.disabled = true;
    msg.className = 'text-sm text-center font-medium text-on-surface-muted';
    msg.textContent = 'Mengirim kode verifikasi...';
    try {
      const r = await apiGet('otp/minta', { hp: hpRaw });
      msg.textContent = r.pesan || '';
      if (r.ok) {
        msg.className = 'text-sm text-center font-medium text-paid-text';
        $('#form-hp').classList.add('hidden');
        $('#form-kode').classList.remove('hidden');
        clearOtpBoxes();
        startOtpTimers();
        $$('#otp-boxes .otp-digit')[0].focus();
      } else {
        msg.className = 'text-sm text-center font-medium text-unpaid-text';
      }
    } catch (e) {
      msg.className = 'text-sm text-center font-medium text-unpaid-text';
      msg.textContent = 'Gagal menghubungi server.';
    } finally {
      btn.disabled = false;
    }
  }

  /* ============================================================================
   * SCREEN 3: VERIFIKASI KWITANSI QR
   * ========================================================================== */
  async function verifyKwitansi(nomor, hash) {
    const box = $('#verif-qr-hasil');
    box.innerHTML = '<div class="flex flex-col gap-3"><div class="skeleton h-14 w-full"></div><div class="skeleton h-6 w-3/4"></div><div class="skeleton h-6 w-1/2"></div></div>';
    try {
      const r = await apiGet('kwitansi/verif', { nomor: nomor, h: hash || '' });
      if (!r.ok || !r.valid) {
        box.innerHTML =
          '<div class="rounded-xl bg-unpaid-bg text-unpaid-text p-4 flex items-center gap-3 mb-4">' +
            '<i data-lucide="alert-octagon" class="w-7 h-7 shrink-0"></i>' +
            '<div><p class="font-bold text-base">KWITANSI TIDAK VALID</p><p class="text-sm">' + esc(r.pesan || 'Kwitansi tidak ditemukan.') + '</p></div>' +
          '</div>';
        refreshIcons();
        return;
      }
      const d = r.data;
      box.innerHTML =
        '<div class="rounded-xl bg-paid-bg text-paid-text p-4 flex items-center gap-3 mb-4">' +
          '<i data-lucide="shield-check" class="w-7 h-7 shrink-0"></i>' +
          '<div><p class="font-bold text-base">KWITANSI ASLI &amp; TERVERIFIKASI</p><p class="text-xs">Terverifikasi kriptografi HMAC-SHA256</p></div>' +
        '</div>' +
        '<dl class="divide-y divide-outline text-sm">' +
          '<div class="py-2.5 flex justify-between"><dt class="text-on-surface-muted">Nomor Kwitansi</dt><dd class="font-mono font-bold">' + esc(d.nomor) + '</dd></div>' +
          '<div class="py-2.5 flex justify-between"><dt class="text-on-surface-muted">Nama Warga</dt><dd class="font-semibold">' + esc(d.namaSamaran) + '</dd></div>' +
          '<div class="py-2.5 flex justify-between"><dt class="text-on-surface-muted">Blok</dt><dd class="font-semibold">' + esc(d.blok) + '</dd></div>' +
          '<div class="py-2.5 flex justify-between"><dt class="text-on-surface-muted">Periode</dt><dd class="font-semibold">' + esc(d.periodeLabel) + '</dd></div>' +
          '<div class="py-2.5 flex justify-between"><dt class="text-on-surface-muted">Nominal</dt><dd class="font-bold text-primary tabular-nums">' + rupiah(d.nominal) + '</dd></div>' +
          '<div class="py-2.5 flex justify-between"><dt class="text-on-surface-muted">Tanggal Terbit</dt><dd>' + esc(d.tanggalTerbit) + '</dd></div>' +
          '<div class="py-2.5 flex justify-between"><dt class="text-on-surface-muted">Penanda Tangan</dt><dd class="font-medium">' + esc(d.penandaTangan) + '</dd></div>' +
        '</dl>';
      refreshIcons();
    } catch (e) {
      box.innerHTML = '<p class="text-sm text-unpaid-text text-center py-4">Gagal memeriksa kwitansi. Coba lagi.</p>';
    }
  }

  /* ============================================================================
   * SCREENS 4, 5, 6, 7: PORTAL WARGA
   * ========================================================================== */
  async function loadResidentPortal(defaultTab) {
    if (!state.token) {
      showPublicView('login');
      return;
    }
    showResidentTab(defaultTab || 'beranda');
    $('#beranda-aktivitas').innerHTML = '<div class="p-4"><div class="skeleton h-12 w-full"></div></div>';
    try {
      const r = await apiGet('status', { token: state.token });
      if (!r.ok) {
        if (handleSessionExpired(r)) return;
        throw new Error(r.pesan);
      }
      state.statusData = r.data;
      if (state.selectedBlokIdx >= r.data.blok.length) state.selectedBlokIdx = 0;

      // Jika user adalah Pengurus tanpa blok warga, langsung arahkan ke Panel Pengurus
      if (!r.data.blok.length && r.data.pengguna.isPengurus) {
        $('#admin-role-label').textContent = 'Panel ' + r.data.pengguna.role;
        showAdminTab('dashboard');
        return;
      }

      renderResidentAll();
    } catch (err) {
      toast('Gagal memuat data warga. Coba segarkan.', 'error');
    }
  }

  function currentBlok() {
    if (!state.statusData || !state.statusData.blok.length) return null;
    return state.statusData.blok[state.selectedBlokIdx] || state.statusData.blok[0];
  }

  function renderResidentAll() {
    const d = state.statusData;
    const b = currentBlok();
    const u = d.pengguna;

    // Header greeting & multi-block selector
    $('#res-greeting').textContent = 'Halo, ' + (b && b.nama ? b.nama : (u.nama || 'Warga'));
    $('#res-iuran-subtitle').textContent = b ? ('Iuran Wajib: ' + rupiah(b.iuran) + ' / bulan') : 'Portal Warga';
    $('#btn-ke-admin-header').classList.toggle('hidden', !u.isPengurus);
    $('#btn-buka-panel-pengurus').classList.toggle('hidden', !u.isPengurus);
    if (u.isPengurus) $('#admin-role-label').textContent = 'Panel ' + u.role;

    const sel = $('#select-blok-aktif');
    const singleBadge = $('#badge-blok-tunggal');
    if (d.blok.length > 1) {
      sel.classList.remove('hidden');
      singleBadge.classList.add('hidden');
      sel.innerHTML = d.blok.map(function (item, idx) {
        return '<option value="' + idx + '"' + (idx === state.selectedBlokIdx ? ' selected' : '') + '>Blok ' + esc(item.blok) + '</option>';
      }).join('');
    } else {
      sel.classList.add('hidden');
      singleBadge.classList.remove('hidden');
      singleBadge.textContent = b ? ('Blok ' + b.blok) : 'Pengurus';
    }

    // Screen 4: Beranda
    $('#beranda-periode').textContent = 'Status Iuran ' + d.periodeIni;
    $('#beranda-saldo-kas').textContent = rupiah(d.saldoKas);
    if (b) {
      $('#beranda-nominal').textContent = rupiah(b.iuran);
      const pill = $('#beranda-status-pill');
      const cta = $('#beranda-cta-wrap');
      if (b.lunasBulanIni) {
        pill.className = 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-paid-bg text-paid-text text-xs font-bold shrink-0';
        pill.innerHTML = '<i data-lucide="check-circle-2" class="w-4 h-4"></i><span>LUNAS</span>';
        const txIni = b.riwayat.find(function (t) { return t.periode === d.periodeKode; });
        cta.innerHTML =
          '<button type="button" id="btn-beranda-kwitansi" class="w-full min-h-[48px] rounded-lg bg-accent text-on-accent hover:bg-accent-hover font-bold text-base inline-flex items-center justify-center gap-2">' +
            '<i data-lucide="file-check" class="w-5 h-5"></i><span>Lihat / Unduh Kwitansi</span>' +
          '</button>';
        $('#btn-beranda-kwitansi').addEventListener('click', function () {
          if (txIni) openOrRequestKwitansi(txIni, b);
          else showResidentTab('riwayat');
        });
      } else if (b.menungguBulanIni) {
        pill.className = 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-pending-bg text-pending-text text-xs font-bold shrink-0';
        pill.innerHTML = '<i data-lucide="hourglass" class="w-4 h-4"></i><span>MENUNGGU</span>';
        cta.innerHTML =
          '<button type="button" data-res-tab="bayar" class="w-full min-h-[48px] rounded-lg border border-primary text-primary hover:bg-primary-tint font-semibold text-base inline-flex items-center justify-center gap-2">' +
            '<i data-lucide="clock" class="w-5 h-5"></i><span>Lihat Status Verifikasi</span>' +
          '</button>';
      } else {
        pill.className = 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-unpaid-bg text-unpaid-text text-xs font-bold shrink-0';
        pill.innerHTML = '<i data-lucide="clock" class="w-4 h-4"></i><span>BELUM BAYAR</span>';
        cta.innerHTML =
          '<button type="button" data-res-tab="bayar" class="w-full min-h-[48px] rounded-lg bg-primary text-on-primary hover:bg-primary-hover font-semibold text-base inline-flex items-center justify-center gap-2">' +
            '<i data-lucide="upload" class="w-5 h-5"></i><span>Bayar / Unggah Bukti</span>' +
          '</button>';
      }

      // Aktivitas Terakhir
      const akt = $('#beranda-aktivitas');
      akt.innerHTML = '';
      if (!b.riwayat.length) {
        akt.innerHTML = '<div class="p-6 text-center text-sm text-on-surface-muted">Belum ada riwayat pembayaran tercatat.</div>';
      } else {
        b.riwayat.slice(0, 3).forEach(function (tx) {
          const row = document.createElement('div');
          row.className = 'p-4 flex items-center justify-between gap-2';
          row.innerHTML =
            '<div><p class="font-semibold text-on-surface">' + esc(tx.label) + '</p>' +
            '<p class="text-xs text-on-surface-muted tabular-nums">' + esc(tx.tanggal || tx.metode) + ' · ' + rupiah(tx.nominal) + '</p></div>' +
            '<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-paid-bg text-paid-text text-xs font-bold">' +
              '<i data-lucide="check-circle-2" class="w-3.5 h-3.5"></i><span>LUNAS</span>' +
            '</span>';
          akt.appendChild(row);
        });
      }
    }

    // Screen 5: Riwayat
    renderRiwayat();

    // Screen 6: Bayar
    renderBayarMonths();
    renderBuktiHistory();

    // Screen 7: Profil
    $('#profil-avatar').textContent = (u.nama || 'W').charAt(0).toUpperCase();
    $('#profil-nama').textContent = u.nama || (b ? b.nama : 'Warga');
    $('#profil-role-badge').textContent = u.role + ' Aktif';
    $('#profil-blok').textContent = d.blok.map(function (x) { return 'Blok ' + x.blok; }).join(', ') || '-';
    $('#profil-hp').textContent = '+' + u.hp;
    $('#profil-iuran').textContent = b ? rupiah(b.iuran) + ' / bulan' : '-';
    const waLink = $('#link-wa-bendahara');
    if (d.waBendahara) {
      waLink.href = 'https://wa.me/' + encodeURIComponent(d.waBendahara) + '?text=' + encodeURIComponent('Halo Bendahara RT Griya Tiga Putri, saya warga Blok ' + (b ? b.blok : '') + ' ingin konfirmasi data iuran.');
      waLink.classList.remove('hidden');
    } else {
      waLink.classList.add('hidden');
    }

    refreshIcons();
  }

  function renderRiwayat() {
    const b = currentBlok();
    const pillsWrap = $('#riwayat-tahun-pills');
    const listWrap = $('#riwayat-list');
    if (!b) return;

    const nowY = new Date().getFullYear();
    const years = [String(nowY), String(nowY - 1)];
    pillsWrap.innerHTML = years.map(function (y) {
      const active = state.selectedYear === y;
      return '<button type="button" data-year="' + y + '" class="px-3 py-1.5 rounded-full text-xs font-semibold min-h-[36px] ' +
        (active ? 'bg-primary text-on-primary' : 'bg-background text-on-surface-muted border border-outline') + '">' + y + '</button>';
    }).join('');
    $$('#riwayat-tahun-pills button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.selectedYear = btn.dataset.year;
        renderRiwayat();
      });
    });

    const filtered = b.riwayat.filter(function (tx) { return tx.periode.indexOf(state.selectedYear) === 0; });
    listWrap.innerHTML = '';
    if (!filtered.length) {
      listWrap.innerHTML = '<div class="bg-surface border border-outline rounded-xl p-8 text-center text-sm text-on-surface-muted">Tidak ada catatan pembayaran pada tahun ' + esc(state.selectedYear) + '.</div>';
      return;
    }

    filtered.forEach(function (tx) {
      const card = document.createElement('article');
      card.className = 'bg-surface border border-outline rounded-xl p-4 shadow-[0_2px_8px_rgba(0,0,0,0.06)] flex items-center justify-between gap-3';
      const kw = tx.kwitansi;
      const kwBtnLabel = kw
        ? (kw.status === 'TERBIT' ? 'Kwitansi QR' : 'Menunggu TTD')
        : 'Ajukan Kwitansi';
      card.innerHTML =
        '<div>' +
          '<p class="font-bold text-on-surface">' + esc(tx.label) + '</p>' +
          '<p class="text-xs text-on-surface-muted">' + esc(tx.tanggal || '-') + ' · ' + esc(tx.metode) + '</p>' +
          '<p class="font-bold text-primary tabular-nums mt-1">' + rupiah(tx.nominal) + '</p>' +
        '</div>' +
        '<div class="flex flex-col items-end gap-2">' +
          '<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-paid-bg text-paid-text text-xs font-bold"><i data-lucide="check-circle-2" class="w-3.5 h-3.5"></i>LUNAS</span>' +
          '<button type="button" class="btn-kwitansi min-h-[38px] px-3 rounded-lg border border-primary text-primary hover:bg-primary-tint text-xs font-semibold">' + kwBtnLabel + '</button>' +
        '</div>';
      card.querySelector('.btn-kwitansi').addEventListener('click', function () {
        openOrRequestKwitansi(tx, b);
      });
      listWrap.appendChild(card);
    });
    refreshIcons();
  }

  async function openOrRequestKwitansi(tx, blokObj) {
    if (!tx.kwitansi) {
      toast('Mengajukan penerbitan kwitansi...', 'info');
      const r = await apiPost('kwitansi/terbit', { txId: tx.id });
      if (!r.ok) {
        if (handleSessionExpired(r)) return;
        toast(r.pesan || 'Gagal mengajukan kwitansi.', 'error');
        return;
      }
      tx.kwitansi = r.data;
      toast(r.pesan, 'success');
      renderRiwayat();
    }

    const kw = tx.kwitansi;
    $('#kw-modal-nomor').textContent = kw.nomor || '-';
    $('#kw-modal-warga').textContent = (blokObj.nama || 'Warga') + ' / Blok ' + blokObj.blok;
    $('#kw-modal-periode').textContent = tx.label;
    $('#kw-modal-nominal').textContent = rupiah(tx.nominal);
    $('#kw-modal-terbilang').textContent = terbilang(tx.nominal);
    $('#kw-modal-metode').textContent = (tx.metode || 'Transfer') + ' · ' + (tx.tanggal || '-');
    const stEl = $('#kw-modal-status');
    if (kw.status === 'TERBIT') {
      stEl.className = 'px-2.5 py-1 rounded-full bg-paid-bg text-paid-text text-xs font-bold';
      stEl.textContent = 'TERBIT & SAH';
      $('#kw-modal-ttd').textContent = kw.disetujuiOleh || 'Ketua RT Griya Tiga Putri';
      $('#kw-modal-waktu').textContent = 'Terbit: ' + (kw.waktuTerbit || '-');
    } else {
      stEl.className = 'px-2.5 py-1 rounded-full bg-pending-bg text-pending-text text-xs font-bold';
      stEl.textContent = 'MENUNGGU TTD KETUA RT';
      $('#kw-modal-ttd').textContent = 'Belum ditandatangani';
      $('#kw-modal-waktu').textContent = 'Menunggu persetujuan PIN Ketua RT';
    }

    const qrBox = $('#kw-modal-qr');
    qrBox.innerHTML = '';
    if (kw.status === 'TERBIT' && kw.hash && window.QRCode) {
      const verifyUrl = location.origin + location.pathname + '?verif=' + encodeURIComponent(kw.nomor) + '&h=' + encodeURIComponent(kw.hash);
      new window.QRCode(qrBox, { text: verifyUrl, width: 88, height: 88, colorDark: '#1B4332', colorLight: '#FFFFFF' });
    } else {
      qrBox.innerHTML = '<div class="w-[88px] h-[88px] flex items-center justify-center text-[10px] text-center text-on-surface-muted">QR aktif setelah disetujui</div>';
    }

    $('#modal-kwitansi').classList.remove('hidden');
    refreshIcons();
  }

  /* ---------- SCREEN 6: BAYAR / GRUPBAYAR + AI ---------- */
  function renderBayarMonths() {
    const b = currentBlok();
    const wrap = $('#bayar-bulan-list');
    if (!b || !wrap) return;

    const paidSet = new Set(b.riwayat.map(function (t) { return t.periode; }));
    const pendingSet = new Set(b.pendingPeriods || []);
    const now = new Date();
    const namaBulan = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

    wrap.innerHTML = '';
    for (let offset = -2; offset <= 5; offset++) {
      const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
      const ym = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      const label = namaBulan[d.getMonth()] + ' ' + d.getFullYear();
      const isPaid = paidSet.has(ym);
      const isPending = pendingSet.has(ym);
      const checked = state.selectedMonths.has(ym);

      const item = document.createElement('label');
      item.className = 'flex items-center justify-between gap-2 min-h-[48px] px-3.5 py-2 rounded-lg border transition-colors ' +
        (isPaid ? 'bg-draft-bg/60 border-outline opacity-70 cursor-not-allowed'
          : (checked ? 'bg-primary-tint border-primary cursor-pointer' : 'bg-surface border-outline hover:bg-row-hover cursor-pointer'));
      item.innerHTML =
        '<span class="flex items-center gap-2.5">' +
          '<input type="checkbox" value="' + ym + '" ' + (isPaid ? 'disabled' : '') + ' ' + (checked ? 'checked' : '') + ' class="rounded text-primary focus:ring-primary w-5 h-5">' +
          '<span class="text-sm font-semibold text-on-surface">' + label + '</span>' +
        '</span>' +
        (isPaid ? '<span class="px-2 py-0.5 rounded-full bg-paid-bg text-paid-text text-[11px] font-bold">LUNAS</span>'
          : (isPending ? '<span class="px-2 py-0.5 rounded-full bg-pending-bg text-pending-text text-[11px] font-bold">MENUNGGU</span>' : ''));
      const cb = item.querySelector('input');
      cb.addEventListener('change', function () {
        if (cb.checked) state.selectedMonths.add(ym);
        else state.selectedMonths.delete(ym);
        updateBayarSummary();
        renderBayarMonths();
      });
      wrap.appendChild(item);
    }
    updateBayarSummary();
  }

  function updateBayarSummary() {
    const b = currentBlok();
    const count = state.selectedMonths.size;
    const est = b ? count * (b.iuran || 0) : 0;
    $('#bayar-count-badge').textContent = count + ' Bulan Dipilih';
    $('#bayar-total-estimasi').textContent = rupiah(est);
    if (count > 0 && !$('#bayar-nominal').value) {
      $('#bayar-nominal').value = est;
    } else if (count > 0 && state.nominalAi === 0) {
      $('#bayar-nominal').value = est;
    }
  }

  function renderBuktiHistory() {
    const b = currentBlok();
    const wrap = $('#bayar-riwayat-bukti-wrap');
    const list = $('#bayar-riwayat-bukti');
    if (!b || !b.buktiTerakhir || !b.buktiTerakhir.length) {
      wrap.classList.add('hidden');
      return;
    }
    wrap.classList.remove('hidden');
    list.innerHTML = b.buktiTerakhir.map(function (item) {
      const badgeCls = item.status === 'Disetujui'
        ? 'bg-paid-bg text-paid-text'
        : (item.status === 'Ditolak' ? 'bg-unpaid-bg text-unpaid-text' : 'bg-pending-bg text-pending-text');
      return '<div class="p-3.5 flex items-center justify-between gap-2">' +
        '<div><p class="text-sm font-semibold text-on-surface">' + esc(item.periodeList.join(', ')) + '</p>' +
        '<p class="text-xs text-on-surface-muted tabular-nums">' + rupiah(item.nominal) + ' · ' + esc(item.tanggalUnggah) + '</p>' +
        (item.catatan ? '<p class="text-xs text-unpaid-text mt-0.5">Catatan: ' + esc(item.catatan) + '</p>' : '') +
        '</div>' +
        '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold ' + badgeCls + '">' + esc(item.status) + '</span>' +
      '</div>';
    }).join('');
  }

  /* ============================================================================
   * SCREENS 8–12: PANEL PENGURUS & BENDAHARA
   * ========================================================================== */
  async function loadAdminDashboard() {
    const periode = $('#adm-filter-periode').value || '';
    $('#adm-tunggakan-tbody').innerHTML = '<tr><td colspan="4" class="p-4"><div class="skeleton h-8 w-full"></div></td></tr>';
    try {
      const r = await apiGet('pengurus/dashboard', { token: state.token, periode: periode });
      if (!r.ok) {
        if (handleSessionExpired(r)) return;
        throw new Error(r.pesan);
      }
      const d = r.data;
      state.adminDashboard = d;
      $('#adm-filter-periode').value = d.periodeKode;
      $('#adm-saldo').textContent = rupiah(d.saldo);
      $('#adm-masuk').textContent = rupiah(d.masukBulan);
      $('#adm-keluar').textContent = rupiah(d.keluarBulan);
      $('#adm-tunggakan').textContent = rupiah(d.totalTunggakan);
      $('#adm-tunggakan-count').textContent = d.jumlahBlokTunggakan + ' dari ' + d.totalBlokAktif + ' blok belum bayar';

      const bBukti = $('#badge-antrean-bukti');
      bBukti.textContent = d.antreanBukti;
      bBukti.classList.toggle('hidden', !d.antreanBukti);

      const bKw = $('#badge-antrean-kwitansi');
      bKw.textContent = d.antreanKwitansi;
      bKw.classList.toggle('hidden', !d.antreanKwitansi);

      renderBarChart($('#adm-chart'), d.tren12Bulan || []);
      renderTunggakanTable();
    } catch (e) {
      toast('Gagal memuat dashboard pengurus.', 'error');
    }
  }

  function renderTunggakanTable() {
    const d = state.adminDashboard;
    const tbody = $('#adm-tunggakan-tbody');
    if (!d) return;
    const q = ($('#adm-search-tunggakan').value || '').toLowerCase();
    const list = d.daftarTunggakan.filter(function (x) {
      return !q || x.blok.toLowerCase().indexOf(q) !== -1 || x.nama.toLowerCase().indexOf(q) !== -1;
    });
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="4" class="px-4 py-8 text-center text-on-surface-muted">Tidak ada tunggakan untuk filter ini.</td></tr>';
      return;
    }
    tbody.innerHTML = list.map(function (x) {
      return '<tr class="hover:bg-row-hover">' +
        '<td class="px-4 py-3 font-bold text-on-surface">' + esc(x.blok) + '</td>' +
        '<td class="px-4 py-3 text-on-surface">' + esc(x.nama) + '</td>' +
        '<td class="px-4 py-3 text-right font-semibold tabular-nums">' + rupiah(x.nominal) + '</td>' +
        '<td class="px-4 py-3 text-right"><span class="px-2.5 py-0.5 rounded-full bg-unpaid-bg text-unpaid-text text-xs font-bold">BELUM BAYAR</span></td>' +
      '</tr>';
    }).join('');
  }

  /* ---------- SCREEN 9: ANTREAN VERIFIKASI BENDAHARA ---------- */
  async function loadAntreanBukti() {
    $('#verif-queue-list').innerHTML = '<div class="p-4"><div class="skeleton h-16 w-full"></div></div>';
    try {
      const r = await apiGet('bukti/antrean', { token: state.token });
      if (!r.ok) {
        if (handleSessionExpired(r)) return;
        throw new Error(r.pesan);
      }
      state.antreanBukti = r.data.items || [];
      state.canVerifyBukti = Boolean(r.data.canVerify);
      renderAntreanBukti();
    } catch (e) {
      toast('Gagal memuat antrean verifikasi.', 'error');
    }
  }

  function renderAntreanBukti() {
    const filter = $('#filter-status-bukti').value;
    const list = state.antreanBukti.filter(function (x) {
      return filter === 'SEMUA' || x.status === filter;
    });
    const wrap = $('#verif-queue-list');
    if (!list.length) {
      wrap.innerHTML = '<div class="p-6 text-center text-sm text-on-surface-muted">Tidak ada bukti pada filter ini.</div>';
      $('#verif-detail-panel').innerHTML = '<div class="text-center py-12 text-on-surface-muted">Semua antrean sudah diproses.</div>';
      return;
    }
    if (!list.some(function (x) { return x.id === state.selectedBuktiId; })) {
      state.selectedBuktiId = list[0].id;
    }
    wrap.innerHTML = '';
    list.forEach(function (item) {
      const active = item.id === state.selectedBuktiId;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'w-full text-left p-4 flex flex-col gap-1 transition-colors ' +
        (active ? 'bg-primary-tint border-l-[3px] border-primary' : 'hover:bg-row-hover');
      const stCls = item.status === 'Disetujui' ? 'bg-paid-bg text-paid-text'
        : (item.status === 'Ditolak' ? 'bg-unpaid-bg text-unpaid-text' : 'bg-pending-bg text-pending-text');
      btn.innerHTML =
        '<div class="flex items-center justify-between gap-2">' +
          '<span class="font-bold text-sm text-on-surface">Blok ' + esc(item.blok) + (item.nama ? ' · ' + esc(item.nama) : '') + '</span>' +
          '<span class="px-2 py-0.5 rounded-full bg-info-bg text-info-text text-[11px] font-semibold">' + item.periodeList.length + ' Bln</span>' +
        '</div>' +
        '<div class="flex items-center justify-between gap-2">' +
          '<span class="text-xs text-on-surface-muted tabular-nums">' + rupiah(item.nominalWarga) + ' · ' + esc(item.tanggalUnggah) + '</span>' +
          '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold ' + stCls + '">' + esc(item.status) + '</span>' +
        '</div>';
      btn.addEventListener('click', function () {
        state.selectedBuktiId = item.id;
        renderAntreanBukti();
      });
      wrap.appendChild(btn);
    });
    renderBuktiDetail(list.find(function (x) { return x.id === state.selectedBuktiId; }));
  }

  function renderBuktiDetail(item) {
    const panel = $('#verif-detail-panel');
    if (!item) return;
    const isPending = item.status === 'Menunggu';
    const hasDup = item.duplikatBulan && item.duplikatBulan.length > 0;
    panel.innerHTML =
      '<div class="flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-4 mb-5">' +
        '<div>' +
          '<h3 class="text-lg font-bold text-on-surface">Blok ' + esc(item.blok) + ' — ' + esc(item.nama || 'Warga') + '</h3>' +
          '<p class="text-sm text-on-surface-muted">GrupBayar: ' + esc(item.periodeLabels.join(', ')) + ' (' + item.periodeList.length + ' Bulan)</p>' +
        '</div>' +
        '<span class="font-mono text-xs px-2.5 py-1 rounded bg-draft-bg text-draft-text">' + esc(item.id) + '</span>' +
      '</div>' +
      '<div class="grid grid-cols-1 md:grid-cols-2 gap-6">' +
        '<div class="flex flex-col gap-2">' +
          '<div class="flex items-center justify-between"><span class="text-sm font-semibold">Bukti Transfer</span>' +
            '<div class="flex gap-1.5">' +
              '<button type="button" id="btn-zoom-bukti" class="px-2.5 py-1 rounded border border-outline text-xs font-semibold hover:bg-row-hover">Perbesar</button>' +
              '<a href="' + esc(item.urlDrive) + '" target="_blank" rel="noopener" class="px-2.5 py-1 rounded border border-outline text-xs font-semibold hover:bg-row-hover">Buka Drive</a>' +
            '</div>' +
          '</div>' +
          '<img src="' + esc(item.thumbUrl) + '" alt="Bukti transfer" class="w-full h-72 object-contain rounded-lg border border-outline bg-background">' +
        '</div>' +
        '<div class="flex flex-col gap-4">' +
          '<table class="w-full text-sm border border-outline rounded-lg overflow-hidden">' +
            '<thead class="bg-background border-b border-outline text-xs"><tr><th class="p-2.5 text-left">Field</th><th class="p-2.5 text-left">Terbaca AI</th><th class="p-2.5 text-left">Diisi Warga</th></tr></thead>' +
            '<tbody class="divide-y divide-outline">' +
              '<tr><td class="p-2.5 text-on-surface-muted">Nominal</td><td class="p-2.5 font-semibold tabular-nums">' + (item.nominalAi ? rupiah(item.nominalAi) : '-') + '</td><td class="p-2.5 font-bold text-primary tabular-nums">' + rupiah(item.nominalWarga) + '</td></tr>' +
              '<tr><td class="p-2.5 text-on-surface-muted">Tanggal</td><td class="p-2.5" colspan="2">' + esc(item.tanggalTransfer || '-') + '</td></tr>' +
              '<tr><td class="p-2.5 text-on-surface-muted">Bank/Metode</td><td class="p-2.5" colspan="2">' + esc(item.bankTujuan || item.metode) + '</td></tr>' +
            '</tbody>' +
          '</table>' +
          (hasDup && isPending ? '<div class="rounded-lg bg-pending-bg border border-yellow-300 p-3 text-xs text-pending-text">' +
            '<p class="font-bold">Peringatan Anti-Duplikasi!</p><p>Bulan <b>' + esc(item.duplikatBulan.join(', ')) + '</b> sudah berstatus LUNAS.</p>' +
            '<label class="mt-2 inline-flex items-center gap-2 font-semibold cursor-pointer"><input id="chk-paksa-verif" type="checkbox" class="rounded text-primary"> Konfirmasi paksa proses ulang (!paksa)</label>' +
          '</div>' : '') +
          (isPending && state.canVerifyBukti
            ? '<div class="flex flex-col gap-3">' +
                '<input id="input-catatan-verif" type="text" placeholder="Catatan verifikasi (wajib diisi jika menolak)" class="w-full min-h-[42px] rounded-lg border-input-border text-sm focus:border-primary focus:ring-primary">' +
                '<div class="flex flex-wrap gap-2">' +
                  '<button type="button" id="btn-setujui-bukti" class="flex-1 min-h-[44px] px-4 rounded-lg bg-primary text-on-primary hover:bg-primary-hover font-semibold text-sm">Setujui Semua</button>' +
                  '<button type="button" id="btn-tolak-bukti" class="min-h-[44px] px-4 rounded-lg bg-danger text-on-danger hover:bg-danger-hover font-semibold text-sm">Tolak</button>' +
                '</div>' +
              '</div>'
            : '<div class="rounded-lg bg-background border border-outline p-3 text-xs text-on-surface-muted">' +
                (isPending ? 'Hanya Bendahara yang berwenang memverifikasi bukti.' : 'Diproses oleh <b>' + esc(item.diverifikasiOleh) + '</b> pada ' + esc(item.waktuVerifikasi) + (item.catatan ? '<br>Catatan: ' + esc(item.catatan) : '')) +
              '</div>') +
        '</div>' +
      '</div>';

    $('#btn-zoom-bukti').addEventListener('click', function () {
      $('#zoom-img').src = item.thumbUrl;
      $('#modal-zoom').classList.remove('hidden');
    });

    if (isPending && state.canVerifyBukti) {
      $('#btn-setujui-bukti').addEventListener('click', function () { processVerifikasi(item.id, 'setujui'); });
      $('#btn-tolak-bukti').addEventListener('click', function () { processVerifikasi(item.id, 'tolak'); });
    }
  }

  async function processVerifikasi(id, aksi) {
    const catatan = ($('#input-catatan-verif') && $('#input-catatan-verif').value.trim()) || '';
    const paksa = Boolean($('#chk-paksa-verif') && $('#chk-paksa-verif').checked);
    if (aksi === 'tolak' && !catatan) {
      toast('Mohon isi alasan penolakan terlebih dahulu.', 'warning');
      return;
    }
    const btn = aksi === 'setujui' ? $('#btn-setujui-bukti') : $('#btn-tolak-bukti');
    btn.disabled = true;
    try {
      const r = await apiPost('bukti/verifikasi', { id: id, aksi: aksi, catatan: catatan, paksa: paksa });
      if (!r.ok) {
        if (handleSessionExpired(r)) return;
        toast(r.pesan || 'Gagal memproses verifikasi.', 'error');
        return;
      }
      toast(r.pesan, 'success');
      loadAntreanBukti();
      loadAdminDashboard();
    } catch (e) {
      toast('Gagal menghubungi server.', 'error');
    } finally {
      btn.disabled = false;
    }
  }

  /* ---------- SCREEN 10: PERSETUJUAN KETUA RT ---------- */
  async function loadAntreanKwitansi() {
    $('#ketua-kwitansi-tbody').innerHTML = '<tr><td colspan="6" class="p-4"><div class="skeleton h-8 w-full"></div></td></tr>';
    try {
      const r = await apiGet('kwitansi/antrean', { token: state.token });
      if (!r.ok) {
        if (handleSessionExpired(r)) return;
        throw new Error(r.pesan);
      }
      state.antreanKwitansi = r.data.items || [];
      $('#ketua-pin-warning').classList.toggle('hidden', Boolean(r.data.pinReady));
      const tbody = $('#ketua-kwitansi-tbody');
      if (!state.antreanKwitansi.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="px-4 py-8 text-center text-on-surface-muted">Belum ada kwitansi yang diajukan.</td></tr>';
        return;
      }
      tbody.innerHTML = '';
      state.antreanKwitansi.forEach(function (k) {
        const tr = document.createElement('tr');
        tr.className = 'hover:bg-row-hover';
        const isTerbit = k.status === 'TERBIT';
        tr.innerHTML =
          '<td class="px-4 py-3 font-mono font-semibold">' + esc(k.nomor) + '</td>' +
          '<td class="px-4 py-3"><b>Blok ' + esc(k.blok) + '</b> · ' + esc(k.nama) + '</td>' +
          '<td class="px-4 py-3">' + esc(k.periodeLabel) + '</td>' +
          '<td class="px-4 py-3 text-right font-semibold tabular-nums">' + rupiah(k.nominal) + '</td>' +
          '<td class="px-4 py-3"><span class="px-2.5 py-0.5 rounded-full text-xs font-bold ' + (isTerbit ? 'bg-paid-bg text-paid-text' : 'bg-pending-bg text-pending-text') + '">' + esc(k.status) + '</span></td>' +
          '<td class="px-4 py-3 text-right">' +
            (isTerbit ? '<span class="text-xs text-on-surface-muted">' + esc(k.waktuTerbit) + '</span>'
              : '<button type="button" class="btn-ttd min-h-[36px] px-3 rounded-lg bg-primary text-on-primary hover:bg-primary-hover text-xs font-semibold">Tanda Tangani</button>') +
          '</td>';
        const btn = tr.querySelector('.btn-ttd');
        if (btn) {
          btn.addEventListener('click', function () {
            $('#pin-ketua-nomor').value = k.nomor;
            $('#pin-ketua-summary').textContent = k.nomor + ' · Blok ' + k.blok + ' (' + k.nama + ') · ' + k.periodeLabel + ' · ' + rupiah(k.nominal);
            $('#input-pin-ketua').value = '';
            $('#modal-pin-ketua').classList.remove('hidden');
            $('#input-pin-ketua').focus();
          });
        }
        tbody.appendChild(tr);
      });
    } catch (e) {
      toast('Gagal memuat daftar kwitansi.', 'error');
    }
  }

  /* ---------- SCREEN 11: MASTER BLOK ---------- */
  async function loadMasterBlok() {
    $('#blok-tbody').innerHTML = '<tr><td colspan="6" class="p-4"><div class="skeleton h-8 w-full"></div></td></tr>';
    try {
      const r = await apiGet('blok/list', { token: state.token });
      if (!r.ok) {
        if (handleSessionExpired(r)) return;
        throw new Error(r.pesan);
      }
      state.masterBlok = r.data.items || [];
      renderMasterBlok();
    } catch (e) {
      toast('Gagal memuat Master Blok.', 'error');
    }
  }

  function renderMasterBlok() {
    const q = ($('#blok-search').value || '').toLowerCase();
    const st = $('#blok-status-filter').value;
    const list = state.masterBlok.filter(function (b) {
      const matchSt = st === 'SEMUA' || b.status === st;
      const matchQ = !q || b.blok.toLowerCase().indexOf(q) !== -1 || b.nama.toLowerCase().indexOf(q) !== -1 || b.hp.indexOf(q) !== -1;
      return matchSt && matchQ;
    });
    const tbody = $('#blok-tbody');
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="px-4 py-8 text-center text-on-surface-muted">Tidak ada data blok ditemukan.</td></tr>';
      return;
    }
    tbody.innerHTML = '';
    list.forEach(function (b) {
      const tr = document.createElement('tr');
      tr.className = 'hover:bg-row-hover';
      const isAktif = b.status === 'Aktif';
      tr.innerHTML =
        '<td class="px-4 py-3 font-bold">' + esc(b.blok) + '</td>' +
        '<td class="px-4 py-3">' + esc(b.nama) + '</td>' +
        '<td class="px-4 py-3 font-mono text-xs">' + (b.hp ? '+' + esc(b.hp) : '-') + '</td>' +
        '<td class="px-4 py-3 text-right font-semibold tabular-nums">' + rupiah(b.iuran) + '</td>' +
        '<td class="px-4 py-3"><span class="px-2.5 py-0.5 rounded-full text-xs font-bold ' + (isAktif ? 'bg-paid-bg text-paid-text' : 'bg-draft-bg text-draft-text') + '">' + esc(b.status) + '</span></td>' +
        '<td class="px-4 py-3 text-right"><button type="button" class="btn-edit-blok min-h-[36px] px-3 rounded-lg border border-outline hover:bg-background text-xs font-semibold">Ubah</button></td>';
      tr.querySelector('.btn-edit-blok').addEventListener('click', function () {
        openBlokModal(b);
      });
      tbody.appendChild(tr);
    });
  }

  function openBlokModal(b) {
    $('#modal-blok-title').textContent = b ? ('Ubah Blok ' + b.blok) : 'Tambah Blok Baru';
    $('#blok-input-kode').value = b ? b.blok : '';
    $('#blok-input-kode').readOnly = Boolean(b);
    $('#blok-input-nama').value = b ? b.nama : '';
    $('#blok-input-hp').value = b ? b.hp : '';
    $('#blok-input-iuran').value = b ? b.iuran : 100000;
    $('#blok-input-status').value = b ? b.status : 'Aktif';
    $('#modal-blok').classList.remove('hidden');
  }

  /* ---------- SCREEN 12: AI CONFIG & LOG AUDIT ---------- */
  async function loadAiConfig() {
    try {
      const r = await apiGet('ai/config', { token: state.token });
      if (!r.ok) return;
      state.aiConfig = r.data.items || [];
      state.aiKeyStatus = r.data.keyStatus || {};
      state.canEditAi = Boolean(r.data.canEdit);
      $('#btn-simpan-ai').classList.toggle('hidden', !state.canEditAi);
      renderAiConfig();
    } catch (e) {}
  }

  function renderAiConfig() {
    const wrap = $('#ai-config-list');
    wrap.innerHTML = '';
    state.aiConfig.forEach(function (cfg, idx) {
      const hasKey = Boolean(state.aiKeyStatus[cfg.provider]);
      const card = document.createElement('div');
      card.className = 'rounded-xl border border-outline p-4 flex flex-wrap items-center justify-between gap-3 bg-background/50';
      card.innerHTML =
        '<div class="flex items-center gap-3">' +
          '<span class="w-8 h-8 rounded-full bg-primary text-on-primary text-xs font-bold inline-flex items-center justify-center">' + (idx + 1) + '</span>' +
          '<div>' +
            '<div class="flex items-center gap-2">' +
              '<span class="font-bold text-sm">' + esc(cfg.provider) + '</span>' +
              '<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold ' + (hasKey ? 'bg-paid-bg text-paid-text' : 'bg-unpaid-bg text-unpaid-text') + '">' + (hasKey ? 'Key Siap' : 'Key Kosong') + '</span>' +
            '</div>' +
            '<input type="text" value="' + esc(cfg.model) + '" ' + (state.canEditAi ? '' : 'disabled') + ' class="ai-model-inp mt-1 min-h-[36px] text-xs font-mono rounded border-input-border">' +
          '</div>' +
        '</div>' +
        '<div class="flex items-center gap-2">' +
          '<label class="inline-flex items-center gap-1.5 text-xs font-semibold"><input type="checkbox" class="ai-aktif-chk rounded text-primary" ' + (cfg.aktif ? 'checked' : '') + ' ' + (state.canEditAi ? '' : 'disabled') + '> Aktif</label>' +
          (state.canEditAi ? '<button type="button" class="btn-up px-2 py-1 rounded border border-outline text-xs" title="Naik">↑</button><button type="button" class="btn-down px-2 py-1 rounded border border-outline text-xs" title="Turun">↓</button><button type="button" class="btn-uji min-h-[36px] px-3 rounded-lg border border-primary text-primary text-xs font-semibold">Uji</button>' : '') +
        '</div>';
      card.querySelector('.ai-model-inp').addEventListener('input', function (e) { cfg.model = e.target.value; });
      card.querySelector('.ai-aktif-chk').addEventListener('change', function (e) { cfg.aktif = e.target.checked; });
      if (state.canEditAi) {
        card.querySelector('.btn-up').addEventListener('click', function () {
          if (idx > 0) { const tmp = state.aiConfig[idx - 1]; state.aiConfig[idx - 1] = cfg; state.aiConfig[idx] = tmp; renderAiConfig(); }
        });
        card.querySelector('.btn-down').addEventListener('click', function () {
          if (idx < state.aiConfig.length - 1) { const tmp = state.aiConfig[idx + 1]; state.aiConfig[idx + 1] = cfg; state.aiConfig[idx] = tmp; renderAiConfig(); }
        });
        card.querySelector('.btn-uji').addEventListener('click', async function (e) {
          e.target.disabled = true;
          e.target.textContent = '...';
          const res = await apiPost('ai/uji', { provider: cfg.provider, model: cfg.model });
          toast(res.pesan + (res.latencyMs ? ' (' + res.latencyMs + ' ms)' : ''), res.ok ? 'success' : 'error');
          e.target.disabled = false;
          e.target.textContent = 'Uji';
        });
      }
      wrap.appendChild(card);
    });
  }

  async function loadAuditList() {
    try {
      const r = await apiGet('audit/list', { token: state.token });
      if (!r.ok) return;
      state.auditList = r.data.items || [];
      const tbody = $('#audit-tbody');
      if (!state.auditList.length) {
        tbody.innerHTML = '<tr><td colspan="4" class="px-4 py-8 text-center text-on-surface-muted">Belum ada catatan log audit.</td></tr>';
        return;
      }
      tbody.innerHTML = state.auditList.map(function (a) {
        return '<tr class="hover:bg-row-hover">' +
          '<td class="px-4 py-3 font-mono text-xs whitespace-nowrap">' + esc(a.waktu) + '</td>' +
          '<td class="px-4 py-3 text-sm"><b>' + esc(a.pelaku) + '</b><br><span class="text-xs text-on-surface-muted">' + esc(a.role) + '</span></td>' +
          '<td class="px-4 py-3"><span class="px-2 py-0.5 rounded bg-draft-bg text-draft-text font-mono text-[11px] font-semibold">' + esc(a.aksi) + '</span></td>' +
          '<td class="px-4 py-3 text-sm"><b>' + esc(a.target) + '</b> · ' + esc(a.detail) + '</td>' +
        '</tr>';
      }).join('');
    } catch (e) {}
  }

  /* ============================================================================
   * EVENT LISTENERS
   * ========================================================================== */
  function bindEvents() {
    // Public navigation
    $$('[data-nav]').forEach(function (el) {
      el.addEventListener('click', function () {
        const dest = el.dataset.nav;
        if (dest === 'portal') loadResidentPortal('beranda');
        else if (dest === 'kas') { showPublicView('kas'); loadKas(); }
        else showPublicView(dest);
      });
    });

    $('#btn-muat-kas').addEventListener('click', loadKas);

    // Login OTP
    setupOtpBoxes();
    $('#form-hp').addEventListener('submit', function (e) {
      e.preventDefault();
      state.hpLogin = $('#input-hp').value.trim();
      requestOtp(state.hpLogin);
    });
    $('#btn-kirim-ulang').addEventListener('click', function () {
      if (state.hpLogin) requestOtp(state.hpLogin);
    });
    $('#btn-ganti-nomor').addEventListener('click', function () {
      clearInterval(state.otpTimerId);
      clearInterval(state.resendTimerId);
      $('#form-kode').classList.add('hidden');
      $('#form-hp').classList.remove('hidden');
      $('#pesan-login').textContent = '';
    });
    $('#form-kode').addEventListener('submit', async function (e) {
      e.preventDefault();
      const kode = getOtpCode();
      if (kode.length < 6) { toast('Masukkan 6 digit kode OTP.', 'warning'); return; }
      const btn = $('#btn-verif');
      btn.disabled = true;
      try {
        const r = await apiGet('otp/verif', { hp: state.hpLogin, kode: kode });
        if (r.ok) {
          state.token = r.token;
          localStorage.setItem(KUNCI_TOKEN, r.token);
          clearInterval(state.otpTimerId);
          clearInterval(state.resendTimerId);
          toast('Selamat datang, ' + (r.nama || 'Warga') + '!', 'success');
          loadResidentPortal('beranda');
        } else {
          $('#pesan-login').className = 'text-sm text-center font-medium text-unpaid-text';
          $('#pesan-login').textContent = r.pesan;
        }
      } catch (err) {
        toast('Gagal memverifikasi kode.', 'error');
      } finally {
        btn.disabled = false;
      }
    });

    // Verifikasi QR manual
    $('#form-verif-qr').addEventListener('submit', function (e) {
      e.preventDefault();
      verifyKwitansi($('#input-verif-nomor').value.trim(), '');
    });

    // Resident tabs & delegations
    document.body.addEventListener('click', function (e) {
      const tabBtn = e.target.closest('[data-res-tab]');
      if (tabBtn) showResidentTab(tabBtn.dataset.resTab);

      const closeModal = e.target.closest('[data-close-modal]');
      if (closeModal) $('#' + closeModal.dataset.closeModal).classList.add('hidden');
    });

    $('#select-blok-aktif').addEventListener('change', function (e) {
      state.selectedBlokIdx = Number(e.target.value) || 0;
      state.selectedMonths.clear();
      renderResidentAll();
    });

    $('#btn-beranda-kas').addEventListener('click', function () {
      showPublicView('kas');
      loadKas();
    });

    // Upload bukti & AI reader
    $('#bayar-tanggal').value = new Date().toISOString().slice(0, 10);
    $('#input-file-bukti').addEventListener('change', function (e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) {
        toast('Ukuran file maksimal 5 MB.', 'error');
        e.target.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = function () {
        state.uploadBase64 = reader.result;
        state.uploadMime = file.type || 'image/jpeg';
        $('#preview-bukti-img').src = reader.result;
        $('#preview-bukti-wrap').classList.remove('hidden');
        $('#dropzone-bukti').classList.add('hidden');
      };
      reader.readAsDataURL(file);
    });

    $('#btn-hapus-foto').addEventListener('click', function () {
      state.uploadBase64 = '';
      state.uploadMime = '';
      state.nominalAi = 0;
      $('#input-file-bukti').value = '';
      $('#preview-bukti-wrap').classList.add('hidden');
      $('#dropzone-bukti').classList.remove('hidden');
      $('#badge-ai-status').classList.add('hidden');
      $('#ai-notice-box').classList.add('hidden');
    });

    $('#btn-baca-ai').addEventListener('click', async function () {
      if (!state.uploadBase64) return;
      const btn = $('#btn-baca-ai');
      btn.disabled = true;
      btn.textContent = 'Membaca bukti dengan AI...';
      try {
        const r = await apiPost('bukti/baca-ai', { imageBase64: state.uploadBase64, mimeType: state.uploadMime });
        if (!r.ok) { handleSessionExpired(r); toast(r.pesan || 'Gagal membaca AI.', 'error'); return; }
        if (r.aiReady && r.saran) {
          state.nominalAi = r.saran.nominal || 0;
          if (r.saran.nominal) $('#bayar-nominal').value = r.saran.nominal;
          if (r.saran.tanggal) $('#bayar-tanggal').value = r.saran.tanggal;
          if (r.saran.bank) $('#bayar-bank').value = r.saran.bank;
          $('#badge-ai-status').classList.remove('hidden');
          $('#ai-notice-box').classList.add('hidden');
          toast('AI berhasil membaca bukti. Mohon periksa kembali sebelum mengirim.', 'info');
        } else {
          $('#ai-notice-box').textContent = r.pesan || 'AI belum yakin membaca gambar. Silakan isi nominal secara manual.';
          $('#ai-notice-box').classList.remove('hidden');
        }
      } catch (e) {
        toast('Gagal menghubungi layanan AI. Silakan isi manual.', 'warning');
      } finally {
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="sparkles" class="w-4 h-4"></i><span>Baca Otomatis AI</span>';
        refreshIcons();
      }
    });

    $('#form-unggah-bukti').addEventListener('submit', async function (e) {
      e.preventDefault();
      const b = currentBlok();
      if (!b) return;
      if (!state.selectedMonths.size) { toast('Pilih minimal 1 bulan iuran.', 'warning'); return; }
      if (!state.uploadBase64) { toast('Unggah foto bukti transfer terlebih dahulu.', 'warning'); return; }

      const btn = $('#btn-kirim-bukti');
      btn.disabled = true;
      btn.textContent = 'Mengunggah bukti...';
      try {
        const r = await apiPost('bukti/unggah', {
          blok: b.blok,
          periodeList: Array.from(state.selectedMonths).sort(),
          nominalAi: state.nominalAi,
          nominalWarga: Number($('#bayar-nominal').value || 0),
          tanggalTransfer: $('#bayar-tanggal').value,
          bankTujuan: $('#bayar-bank').value.trim(),
          metode: 'Transfer',
          imageBase64: state.uploadBase64,
          mimeType: state.uploadMime
        });
        if (!r.ok) {
          if (handleSessionExpired(r)) return;
          toast(r.pesan || 'Gagal mengunggah bukti.', 'error');
          return;
        }
        toast(r.pesan, 'success');
        state.selectedMonths.clear();
        $('#btn-hapus-foto').click();
        $('#bayar-nominal').value = '';
        await loadResidentPortal('beranda');
      } catch (err) {
        toast('Gagal mengirim bukti. Periksa ukuran file & koneksi.', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Kirim Bukti Pembayaran';
      }
    });

    // Print receipt
    $('#btn-cetak-kwitansi').addEventListener('click', function () { window.print(); });

    // Logout & Switch to Admin
    const doLogout = async function () {
      if (state.token) { apiPost('logout', {}).catch(function () {}); }
      localStorage.removeItem(KUNCI_TOKEN);
      state.token = '';
      state.statusData = null;
      showPublicView('kas');
      toast('Anda telah keluar dari portal.', 'info');
    };
    $('#btn-keluar-warga').addEventListener('click', doLogout);
    $('#btn-keluar-admin').addEventListener('click', doLogout);
    $('#btn-ke-admin-header').addEventListener('click', function () { showAdminTab('dashboard'); });
    $('#btn-buka-panel-pengurus').addEventListener('click', function () { showAdminTab('dashboard'); });
    $('#btn-kembali-warga').addEventListener('click', function () { loadResidentPortal('beranda'); });

    // Admin sidebar & drawer
    $('#btn-admin-menu').addEventListener('click', openAdminDrawer);
    $('#admin-backdrop').addEventListener('click', closeAdminDrawer);
    $$('.admin-nav-btn').forEach(function (btn) {
      btn.addEventListener('click', function () { showAdminTab(btn.dataset.adminTab); });
    });
    $('#btn-admin-refresh').addEventListener('click', function () { showAdminTab(state.adminTab); });

    $('#adm-filter-periode').addEventListener('change', loadAdminDashboard);
    $('#adm-search-tunggakan').addEventListener('input', renderTunggakanTable);
    $('#filter-status-bukti').addEventListener('change', renderAntreanBukti);

    // Ketua RT PIN form
    $('#form-pin-ketua').addEventListener('submit', async function (e) {
      e.preventDefault();
      const btn = $('#btn-submit-pin');
      btn.disabled = true;
      try {
        const r = await apiPost('kwitansi/setujui', {
          nomor: $('#pin-ketua-nomor').value,
          pin: $('#input-pin-ketua').value.trim()
        });
        if (!r.ok) {
          if (handleSessionExpired(r)) return;
          toast(r.pesan || 'Gagal menerbitkan kwitansi.', 'error');
          return;
        }
        $('#modal-pin-ketua').classList.add('hidden');
        toast(r.pesan, 'success');
        loadAntreanKwitansi();
        loadAdminDashboard();
      } catch (err) {
        toast('Gagal menghubungi server.', 'error');
      } finally {
        btn.disabled = false;
      }
    });

    // Master Blok
    $('#blok-search').addEventListener('input', renderMasterBlok);
    $('#blok-status-filter').addEventListener('change', renderMasterBlok);
    $('#btn-tambah-blok').addEventListener('click', function () { openBlokModal(null); });
    $('#form-blok').addEventListener('submit', async function (e) {
      e.preventDefault();
      const btn = $('#btn-simpan-blok');
      btn.disabled = true;
      try {
        const r = await apiPost('blok/simpan', {
          blok: $('#blok-input-kode').value.trim(),
          nama: $('#blok-input-nama').value.trim(),
          hp: $('#blok-input-hp').value.trim(),
          iuran: Number($('#blok-input-iuran').value || 0),
          status: $('#blok-input-status').value
        });
        if (!r.ok) {
          if (handleSessionExpired(r)) return;
          toast(r.pesan || 'Gagal menyimpan blok.', 'error');
          return;
        }
        $('#modal-blok').classList.add('hidden');
        toast(r.pesan, 'success');
        loadMasterBlok();
      } catch (err) {
        toast('Gagal menghubungi server.', 'error');
      } finally {
        btn.disabled = false;
      }
    });

    // AI & Audit subtabs
    $$('.ai-subtab-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const sub = btn.dataset.aiSubtab;
        $$('.ai-subtab-btn').forEach(function (b) {
          const act = b.dataset.aiSubtab === sub;
          b.classList.toggle('border-primary', act);
          b.classList.toggle('text-primary', act);
          b.classList.toggle('font-semibold', act);
          b.classList.toggle('border-transparent', !act);
          b.classList.toggle('text-on-surface-muted', !act);
        });
        $('#subtab-ai-config').classList.toggle('hidden', sub !== 'config');
        $('#subtab-ai-audit').classList.toggle('hidden', sub !== 'audit');
      });
    });

    $('#btn-simpan-ai').addEventListener('click', async function () {
      const btn = $('#btn-simpan-ai');
      btn.disabled = true;
      try {
        const r = await apiPost('ai/simpan', { items: state.aiConfig });
        if (!r.ok) {
          if (handleSessionExpired(r)) return;
          toast(r.pesan || 'Gagal menyimpan pengaturan AI.', 'error');
          return;
        }
        toast(r.pesan, 'success');
      } finally {
        btn.disabled = false;
      }
    });

    // PWA install prompt
    let promptPasang = null;
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      promptPasang = e;
      $('#btn-pasang').classList.remove('hidden');
    });
    $('#btn-pasang').addEventListener('click', async function () {
      if (!promptPasang) return;
      promptPasang.prompt();
      await promptPasang.userChoice;
      promptPasang = null;
      $('#btn-pasang').classList.add('hidden');
    });

    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    if (isIOS && !isStandalone) $('#ios-hint').classList.remove('hidden');

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js').catch(function () {});
      });
    }
  }

  /* ---------- INIT ---------- */
  bindEvents();
  refreshIcons();

  const urlParams = new URLSearchParams(location.search);
  if (urlParams.get('verif')) {
    showPublicView('verif-qr');
    $('#input-verif-nomor').value = urlParams.get('verif');
    verifyKwitansi(urlParams.get('verif'), urlParams.get('h') || '');
  } else {
    showPublicView('kas');
    loadKas();
  }
})();
