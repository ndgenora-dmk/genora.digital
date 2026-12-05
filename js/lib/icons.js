// GENORA DIGITAL — Ikon SVG inline (stroke currentColor, 24x24)
const P = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;

export const ICONS = {
  dashboard: P('<rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/>'),
  org: P('<circle cx="12" cy="4.5" r="2.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/><path d="M12 7v3.5M12 10.5H7v3.5M12 10.5h5v3.5"/>'),
  building: P('<path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h3a1 1 0 0 1 1 1v11M3 21h18M8 7h2M8 11h2M8 15h2"/>'),
  badge: P('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9h6M7 13h4"/><circle cx="16.5" cy="12.5" r="2"/>'),
  robot: P('<rect x="5" y="8" width="14" height="11" rx="2.5"/><path d="M12 8V4.5M9.5 4.5h5M9 13h.01M15 13h.01M9.5 16.5h5"/>'),
  chat: P('<path d="M21 12a8 8 0 0 1-8 8H4l2.3-3.4A8 8 0 1 1 21 12z"/><path d="M9 11h6M9 14.5h3.5"/>'),
  tasks: P('<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3.5 6l1 1 2-2M3.5 12l1 1 2-2M3.5 18l1 1 2-2"/>'),
  users: P('<circle cx="9" cy="8" r="3.2"/><path d="M3.5 20c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><circle cx="17" cy="9" r="2.4"/><path d="M15.8 15.2c2.7.3 4.7 2 4.7 4.8"/>'),
  approval: P('<circle cx="12" cy="9" r="5.5"/><path d="M9.8 8.8l1.6 1.6 3-3M8.5 13.9L7 21l5-2.5L17 21l-1.5-7.1"/>'),
  chart: P('<path d="M4 20V9M10 20V4M16 20v-7M22 20H2"/>'),
  coins: P('<circle cx="8.5" cy="8.5" r="5"/><path d="M14.8 6.3a5 5 0 1 1-5.9 8.4"/><path d="M6.8 8.5h3.4M8.5 6.8v3.4"/><path d="M3 21c1.5-1 3-1.3 5-1.3s3.5.3 5 1.3"/>'),
  logs: P('<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h6M9 16h6"/>'),
  settings: P('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.09a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55h.09a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.09a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1z"/>'),
  bell: P('<path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>'),
  menu: P('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  logout: P('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>'),
  plus: P('<path d="M12 5v14M5 12h14"/>'),
  edit: P('<path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/>'),
  trash: P('<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/>'),
  eye: P('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>'),
  refresh: P('<path d="M21 12a9 9 0 1 1-2.6-6.3"/><path d="M21 3v6h-6"/>'),
  send: P('<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>'),
  check: P('<path d="M5 13l4 4L19 7"/>'),
  x: P('<path d="M6 6l12 12M18 6L6 18"/>'),
  search: P('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>'),
  alert: P('<path d="M12 3 1.8 20h20.4z"/><path d="M12 9v5M12 17.5h.01"/>'),
  brain: P('<circle cx="12" cy="12" r="3"/><circle cx="5" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="5" cy="18" r="2"/><circle cx="19" cy="18" r="2"/><path d="M6.7 7.4 9.9 10M13.9 10l3.4-2.6M6.7 16.6 9.9 14M13.9 14l3.4 2.6"/>'),
  clock: P('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>'),
  file: P('<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6"/>'),
  download: P('<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>'),
  zap: P('<path d="M13 2 4 14h6l-1 8 9-12h-6z"/>'),
  lock: P('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  star: P('<path d="m12 3 2.7 5.8 6.3.8-4.6 4.4 1.2 6.2L12 17.3 6.4 20.2l1.2-6.2L3 9.6l6.3-.8z"/>'),
  arrowRight: P('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  play: P('<path d="M7 4.5 19 12 7 19.5z"/>'),
  pause: P('<rect x="6" y="4.5" width="4" height="15" rx="1"/><rect x="14" y="4.5" width="4" height="15" rx="1"/>'),
  stop: P('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
  external: P('<path d="M14 4h6v6M20 4 10 14M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
  key: P('<circle cx="8" cy="15" r="4.5"/><path d="M11 12 20 3M17 6l2.5 2.5M14.5 8.5 17 11"/>'),
};

/** Ganti semua <i data-icon="name"></i> dalam container dengan SVG. */
export function hydrateIcons(root = document) {
  root.querySelectorAll('i[data-icon]').forEach((el) => {
    const name = el.getAttribute('data-icon');
    if (ICONS[name]) {
      el.outerHTML = ICONS[name];
    } else {
      el.outerHTML = ICONS.alert;
    }
  });
}

export function icon(name, cls = '') {
  const svg = ICONS[name] ?? ICONS.alert;
  return cls ? svg.replace('<svg ', `<svg class="${cls}" `) : svg;
}
