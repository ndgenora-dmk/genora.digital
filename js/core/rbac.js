// GENORA DIGITAL — Role-Based Access Control (frontend).
// Catatan: RBAC frontend hanya untuk UX/visibilitas. Keputusan final tetap
// ditegakkan di DATABASE (RLS) dan EDGE FUNCTIONS (requireUser) — role yang
// dikirim dari browser tidak pernah dipercaya server.

export const MODULES = [
  {
    id: 'dashboard', title: 'Executive Dashboard', subtitle: 'Ringkasan kinerja perusahaan real-time',
    icon: 'dashboard', group: 'Utama', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'organization', title: 'Organization Management', subtitle: 'Struktur organisasi perusahaan',
    icon: 'org', group: 'Organisasi', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'departments', title: 'Department Management', subtitle: 'Kelola departemen dan kepala unit',
    icon: 'building', group: 'Organisasi', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'positions', title: 'Position Management', subtitle: 'Jabatan, level, dan tanggung jawab',
    icon: 'badge', group: 'Organisasi', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'ai-employees', title: 'AI Employee Management', subtitle: '15 karyawan AI perusahaan',
    icon: 'robot', group: 'AI Workforce', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'instructions', title: 'AI Instruction Management', subtitle: 'Pustaka instruksi standar kerja AI',
    icon: 'file', group: 'AI Workforce', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'tasks', title: 'AI Task Management', subtitle: 'Delegasi, pantau, dan tinjau pekerjaan AI',
    icon: 'tasks', group: 'Operasional', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'orders', title: 'Order & Production Pipeline', subtitle: 'Pemesanan hingga pemasaran — dijalankan tim AI secara otomatis',
    icon: 'zap', group: 'Operasional', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'workspace', title: 'AI Workspace', subtitle: 'Percakapan & delegasi langsung ke AI',
    icon: 'chat', group: 'Operasional', roles: ['owner', 'admin', 'ops_manager', 'dept_manager'],
  },
  {
    id: 'collaboration', title: 'AI Collaboration', subtitle: 'Kerja multi-agent lintas departemen',
    icon: 'brain', group: 'Operasional', roles: ['owner', 'admin', 'ops_manager', 'dept_manager'],
  },
  {
    id: 'approvals', title: 'Approval Center', subtitle: 'Keputusan atas tindakan berisiko',
    icon: 'approval', group: 'Tata Kelola', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'performance', title: 'AI Performance Management', subtitle: 'KPI dari data aktivitas aktual',
    icon: 'chart', group: 'Tata Kelola', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'usage', title: 'AI Usage Monitoring', subtitle: 'Token, biaya, dan panggilan API',
    icon: 'coins', group: 'Tata Kelola', roles: ['owner', 'admin', 'ops_manager'],
  },
  {
    id: 'logs', title: 'Activity Logs', subtitle: 'Audit trail seluruh aktivitas sistem',
    icon: 'logs', group: 'Tata Kelola', roles: ['owner', 'admin'],
  },
  {
    id: 'settings', title: 'System Settings', subtitle: 'Profil, pengguna, dan konfigurasi sistem',
    icon: 'settings', group: 'Sistem', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
];

export function canAccessModule(role, moduleId) {
  const mod = MODULES.find((m) => m.id === moduleId);
  if (!mod) return false;
  return mod.roles.includes(role);
}

export function modulesForRole(role) {
  return MODULES.filter((m) => m.roles.includes(role));
}

// Izin level aksi
export const can = {
  aiManage: (r) => ['owner', 'admin', 'ops_manager'].includes(r),
  aiDelete: (r) => ['owner', 'admin'].includes(r),
  instructionsManage: (r) => ['owner', 'admin', 'ops_manager', 'dept_manager'].includes(r),
  taskCreate: (r) => ['owner', 'admin', 'ops_manager', 'dept_manager'].includes(r),
  taskDelete: (r) => ['owner', 'admin'].includes(r),
  approvalDecide: (r) => ['owner', 'admin'].includes(r),
  usageView: (r) => ['owner', 'admin', 'ops_manager'].includes(r),
  logsView: (r) => ['owner', 'admin'].includes(r),
  settingsWrite: (r) => ['owner', 'admin'].includes(r),
  userManage: (r) => ['owner', 'admin'].includes(r),
  chat: (r) => ['owner', 'admin', 'ops_manager', 'dept_manager'].includes(r),
  rateTask: (r) => ['owner', 'admin', 'ops_manager', 'dept_manager'].includes(r),
  deptManage: (r) => ['owner', 'admin', 'ops_manager'].includes(r),
  orgWrite: (r) => ['owner', 'admin', 'ops_manager'].includes(r),
};

export const ROLE_DISPLAY = {
  owner: 'Owner / CEO', admin: 'Administrator', ops_manager: 'Operations Manager',
  dept_manager: 'Department Manager', viewer: 'Viewer',
};
