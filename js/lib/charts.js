// GENORA DIGITAL — Wrapper Chart.js dengan tema GENORA
// window.Chart dimuat dari CDN (chart.umd.min.js) di index.html.
const instances = new Map();
let themeReady = false;

const PALETTE = {
  navy: '#0A1E3F',
  blue: '#2563EB',
  blueLight: '#60A5FA',
  orange: '#F97316',
  orangeLight: '#FB923C',
  green: '#16A34A',
  red: '#DC2626',
  purple: '#7C3AED',
  teal: '#0D9488',
  pink: '#DB2777',
  gray: '#94A3B8',
};

export const SERIES_COLORS = [
  PALETTE.blue, PALETTE.orange, PALETTE.green, PALETTE.purple,
  PALETTE.teal, PALETTE.pink, PALETTE.blueLight, PALETTE.red, PALETTE.gray,
];

function ensureTheme() {
  if (themeReady || !window.Chart) return false;
  const css = getComputedStyle(document.documentElement);
  const fam = css.getPropertyValue('--font-sans') || 'sans-serif';
  Chart.defaults.font.family = fam.trim();
  Chart.defaults.font.size = 11.5;
  Chart.defaults.color = '#64748B';
  Chart.defaults.borderColor = 'rgba(226, 232, 240, .8)';
  Chart.defaults.plugins.legend.labels.usePointStyle = true;
  Chart.defaults.plugins.legend.labels.boxWidth = 8;
  Chart.defaults.plugins.tooltip.backgroundColor = '#0A1E3F';
  Chart.defaults.plugins.tooltip.padding = 10;
  Chart.defaults.plugins.tooltip.cornerRadius = 8;
  Chart.defaults.plugins.tooltip.titleFont = { weight: '700' };
  themeReady = true;
  return true;
}

function register(canvasId, instance) {
  destroyChart(canvasId);
  instances.set(canvasId, instance);
}

export function destroyChart(canvasId) {
  if (instances.has(canvasId)) {
    try { instances.get(canvasId).destroy(); } catch { /* noop */ }
    instances.delete(canvasId);
  }
}

export function destroyAllCharts() {
  for (const id of [...instances.keys()]) destroyChart(id);
}

export function makeChart(canvasId, config) {
  if (!window.Chart) return null;
  ensureTheme();
  const canvas = document.getElementById(canvasId);
  if (!canvas) return null;
  const inst = new Chart(canvas.getContext('2d'), config);
  register(canvasId, inst);
  return inst;
}

/** Grafik garis — tren harian (task, token, dsb.) */
export function lineChart(canvasId, labels, datasets, { yFormat = null, stacked = false } = {}) {
  return makeChart(canvasId, {
    type: 'line',
    data: { labels, datasets: datasets.map((d, i) => ({
      label: d.label,
      data: d.data,
      borderColor: d.color ?? SERIES_COLORS[i % SERIES_COLORS.length],
      backgroundColor: (d.fillColor ?? d.color ?? SERIES_COLORS[i % SERIES_COLORS.length]) + '22',
      fill: d.fill !== false,
      tension: 0.35,
      borderWidth: 2.5,
      pointRadius: 2.5,
      pointHoverRadius: 5,
      pointBackgroundColor: d.color ?? SERIES_COLORS[i % SERIES_COLORS.length],
    })) },
    options: {
      responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      scales: {
        x: { grid: { display: false }, stacked },
        y: { beginAtZero: true, stacked, ticks: yFormat ? { callback: yFormat } : {} },
      },
      plugins: { legend: { position: 'bottom' } },
    },
  });
}

/** Grafik batang — perbandingan */
export function barChart(canvasId, labels, datasets, { horizontal = false, stacked = false } = {}) {
  return makeChart(canvasId, {
    type: 'bar',
    data: { labels, datasets: datasets.map((d, i) => ({
      label: d.label,
      data: d.data,
      backgroundColor: d.color ?? SERIES_COLORS[i % SERIES_COLORS.length],
      borderRadius: 6,
      maxBarThickness: 34,
    })) },
    options: {
      responsive: true, maintainAspectRatio: false, indexAxis: horizontal ? 'y' : 'x',
      scales: {
        x: { grid: { display: false }, stacked },
        y: { beginAtZero: true, stacked, grid: { drawBorder: false } },
      },
      plugins: { legend: { position: 'bottom', display: datasets.length > 1 || datasets[0]?.label } },
    },
  });
}

/** Grafik donat — proporsi */
export function doughnutChart(canvasId, labels, values, colors) {
  return makeChart(canvasId, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data: values,
        backgroundColor: colors ?? SERIES_COLORS,
        borderWidth: 2,
        borderColor: '#fff',
        hoverOffset: 6,
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '62%',
      plugins: { legend: { position: 'bottom' } },
    },
  });
}

export { PALETTE };
