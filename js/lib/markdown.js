// GENORA DIGITAL — Renderer Markdown ringan & aman (escape dulu, format belakangan)
import { escapeHtml } from './utils.js';

function inlineMd(s) {
  let out = s;
  // code inline dulu (agar konten di dalamnya tidak diformat lain)
  out = out.replace(/`([^`]+)`/g, (_, c) => `<code>${c}</code>`);
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|\W)\*([^*]+)\*(?=\W|$)/g, '$1<em>$2</em>');
  // link http(s) saja — sanitasi href
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  out = out.replace(/(^|\s)(https?:\/\/[^\s<]+[^\s<.,)])/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
  return out;
}

export function mdToHtml(src) {
  const text = escapeHtml(String(src ?? ''));
  const lines = text.split(/\r?\n/);
  const out = [];
  let inList = null; // 'ul' | 'ol' | null
  let inCode = false;
  let codeBuf = [];
  let inTable = false;
  let tableBuf = [];

  const closeList = () => { if (inList) { out.push(`</${inList}>`); inList = null; } };
  const closeTable = () => {
    if (!inTable) return;
    const rows = tableBuf;
    if (rows.length) {
      const head = rows[0].split('|').map((c) => c.trim()).filter((c) => c !== '');
      let bodyStart = 1;
      if (rows[1] && /^[\s|:-]+$/.test(rows[1])) bodyStart = 2;
      let html = '<table><thead><tr>' + head.map((c) => `<th>${inlineMd(c)}</th>`).join('') + '</tr></thead><tbody>';
      for (let i = bodyStart; i < rows.length; i++) {
        const cells = rows[i].split('|').map((c) => c.trim());
        if (cells.length && cells[0] === '' && cells[cells.length - 1] === '') cells.splice(0, 1).pop?.();
        const rowCells = cells.filter((c) => c !== '').length ? cells : [];
        if (rowCells.length) {
          html += '<tr>' + rowCells.filter((c) => c !== '').map((c) => `<td>${inlineMd(c)}</td>`).join('') + '</tr>';
        }
      }
      html += '</tbody></table>';
      out.push(html);
    }
    tableBuf = [];
    inTable = false;
  };

  for (const raw of lines) {
    const line = raw;

    if (inCode) {
      if (/^```/.test(line.trim())) {
        out.push(`<pre><code>${codeBuf.join('\n')}</code></pre>`);
        codeBuf = [];
        inCode = false;
      } else {
        codeBuf.push(line);
      }
      continue;
    }
    if (/^```/.test(line.trim())) {
      closeList(); closeTable();
      inCode = true;
      continue;
    }

    if (/^\s*\|.*\|\s*$/.test(line)) {
      closeList();
      inTable = true;
      tableBuf.push(line.trim());
      continue;
    }
    closeTable();

    if (/^\s*$/.test(line)) { closeList(); continue; }

    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) { closeList(); const lvl = h[1].length; out.push(`<h${lvl}>${inlineMd(h[2])}</h${lvl}>`); continue; }

    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { closeList(); out.push('<hr>'); continue; }

    const quote = line.match(/^\s*&gt;\s?(.*)$/);
    if (quote) { closeList(); out.push(`<blockquote>${inlineMd(quote[1])}</blockquote>`); continue; }

    const ul = line.match(/^\s*[-*•]\s+(.*)$/);
    const ol = line.match(/^\s*(\d+)[.)]\s+(.*)$/);
    if (ul) {
      if (inList !== 'ul') { closeList(); out.push('<ul>'); inList = 'ul'; }
      out.push(`<li>${inlineMd(ul[1])}</li>`);
      continue;
    }
    if (ol) {
      if (inList !== 'ol') { closeList(); out.push('<ol>'); inList = 'ol'; }
      out.push(`<li>${inlineMd(ol[2])}</li>`);
      continue;
    }

    closeList();
    out.push(`<p>${inlineMd(line)}</p>`);
  }
  if (inCode && codeBuf.length) out.push(`<pre><code>${codeBuf.join('\n')}</code></pre>`);
  closeList();
  closeTable();
  return out.join('\n');
}
