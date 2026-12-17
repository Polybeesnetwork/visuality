import type { BoardItem } from './document';

export type Bounds = { x: number; y: number; width: number; height: number };
const escapeXml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');

export function getBoardBounds(items: BoardItem[], padding = 36): Bounds {
  if (!items.length) return { x: 0, y: 0, width: 800, height: 600 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const include = (x: number, y: number) => { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); };
  for (const item of items) {
    include(item.x, item.y); include(item.x + item.w, item.y + item.h);
    const points = item.content.points ?? [];
    for (let i = 0; i < points.length; i += 2) include(item.x + points[i], item.y + (points[i + 1] ?? 0));
  }
  return { x: minX - padding, y: minY - padding, width: Math.max(1, maxX - minX + padding * 2), height: Math.max(1, maxY - minY + padding * 2) };
}

export function boardToSvg(items: BoardItem[]): string {
  const bounds = getBoardBounds(items);
  const body = [...items].sort((a, b) => a.z - b.z || a.id.localeCompare(b.id)).map((item) => {
    const color = item.content.color ?? '#e4e2ff';
    const title = escapeXml(item.content.text ?? '');
    if (item.type === 'note') return `<g><rect x="${item.x}" y="${item.y}" width="${item.w}" height="${item.h}" rx="9" fill="${color}" stroke="#deded8"/><text x="${item.x + 14}" y="${item.y + 30}" font-family="Arial,sans-serif" font-size="14" fill="#34342f">${title.split('\n').map((line, i) => `<tspan x="${item.x + 14}" dy="${i ? 18 : 0}">${line}</tspan>`).join('')}</text></g>`;
    if (item.type === 'frame') return `<g><rect x="${item.x}" y="${item.y}" width="${item.w}" height="${item.h}" rx="12" fill="#ebeee759" stroke="#839486" stroke-dasharray="7 5"/><text x="${item.x + 12}" y="${item.y + 25}" font-family="Arial,sans-serif" font-size="13" fill="#45453f">${title}</text></g>`;
    if (item.type === 'shape') {
      const shape = item.content.shape === 'ellipse' ? `<ellipse cx="${item.x + item.w / 2}" cy="${item.y + item.h / 2}" rx="${item.w / 2}" ry="${item.h / 2}" fill="${color}" stroke="#d8d8d2"/>` : `<rect x="${item.x}" y="${item.y}" width="${item.w}" height="${item.h}" rx="4" fill="${color}" stroke="#d8d8d2"/>`;
      return `<g>${shape}<text x="${item.x + 12}" y="${item.y + 24}" font-family="Arial,sans-serif" font-size="13" fill="#45453f">${title || 'Shape'}</text></g>`;
    }
    const points = item.content.points?.reduce<string[]>((all, point, index, coords) => { if (index % 2 === 0) all.push(`${item.x + point},${item.y + (coords[index + 1] ?? 0)}`); return all; }, []).join(' ') ?? '';
    if (item.type === 'connector') return `<polyline points="${points}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" marker-end="url(#arrow)"/>`;
    return `<polyline points="${points}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(bounds.width)}" height="${Math.ceil(bounds.height)}" viewBox="${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}"><defs><marker id="arrow" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto"><path d="M0,0 L9,4.5 L0,9 z" fill="#617e6b"/></marker></defs>${body}</svg>`;
}

export function drawBoardToCanvas(items: BoardItem[], pixelRatio = 2): HTMLCanvasElement {
  const bounds = getBoardBounds(items);
  const ratio = Math.max(.25, Math.min(pixelRatio, 8192 / bounds.width, 8192 / bounds.height));
  const canvas = document.createElement('canvas'); canvas.width = Math.ceil(bounds.width * ratio); canvas.height = Math.ceil(bounds.height * ratio);
  const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Canvas export is unavailable in this browser');
  ctx.scale(ratio, ratio); ctx.translate(-bounds.x, -bounds.y); ctx.fillStyle = '#f7f7f4'; ctx.fillRect(bounds.x, bounds.y, bounds.width, bounds.height);
  for (const item of [...items].sort((a, b) => a.z - b.z || a.id.localeCompare(b.id))) {
    ctx.save(); ctx.strokeStyle = item.content.color ?? '#e4e2ff'; ctx.fillStyle = item.content.color ?? '#e4e2ff';
    if (item.type === 'note' || item.type === 'shape' || item.type === 'frame') {
      const radius = item.type === 'frame' ? 12 : item.type === 'note' ? 9 : 4;
      ctx.beginPath();
      if (item.type === 'shape' && item.content.shape === 'ellipse') ctx.ellipse(item.x + item.w / 2, item.y + item.h / 2, item.w / 2, item.h / 2, 0, 0, Math.PI * 2);
      else ctx.roundRect(item.x, item.y, item.w, item.h, radius);
      if (item.type === 'frame') { ctx.fillStyle = '#ebeee7'; ctx.globalAlpha = .28; ctx.fill(); ctx.globalAlpha = 1; ctx.strokeStyle = '#839486'; ctx.setLineDash([7, 5]); }
      else { ctx.fill(); ctx.strokeStyle = item.type === 'note' ? '#deded8' : '#d8d8d2'; }
      ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = item.type === 'note' || item.type === 'shape' || item.type === 'frame' ? '#34342f' : '#34342f'; ctx.font = `${item.type === 'note' ? 14 : 13}px Arial`; ctx.textBaseline = 'top';
      const lines = (item.content.text ?? (item.type === 'shape' ? 'Shape' : '')).split('\n'); let lineY = item.y + (item.type === 'note' ? 12 : 11);
      for (const raw of lines) { let line = ''; for (const word of raw.split(/\s+/)) { const next = line ? `${line} ${word}` : word; if (ctx.measureText(next).width > item.w - 28 && line) { ctx.fillText(line, item.x + 14, lineY); lineY += 18; line = word; } else line = next; } if (line) ctx.fillText(line, item.x + (item.type === 'note' ? 14 : 12), lineY); lineY += 18; }
    } else if (item.content.points) {
      const points = item.content.points; ctx.beginPath(); ctx.moveTo(item.x + points[0], item.y + points[1]); for (let i = 2; i < points.length; i += 2) ctx.lineTo(item.x + points[i], item.y + points[i + 1]); ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
      if (item.type === 'connector' && points.length >= 4) { const x1 = item.x + points[points.length - 4], y1 = item.y + points[points.length - 3], x2 = item.x + points[points.length - 2], y2 = item.y + points[points.length - 1]; const angle = Math.atan2(y2 - y1, x2 - x1); ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(x2 - 12 * Math.cos(angle - .45), y2 - 12 * Math.sin(angle - .45)); ctx.lineTo(x2 - 12 * Math.cos(angle + .45), y2 - 12 * Math.sin(angle + .45)); ctx.closePath(); ctx.fill(); }
    }
    ctx.restore();
  }
  return canvas;
}
