import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { getBlob } from './storage';
import { extractPalette, sampleIndex, toHex } from './reference';
import type { ItemContent, MoodItem } from './model';

/** Samples are taken from a copy at most this many pixels on its long edge: enough for the palette and the picker, and cheap to read. */
const SAMPLE_EDGE = 256;
const MAX_PICKS = 8;

type Props = {
  item: MoodItem;
  onClose: () => void;
  onChange: (patch: Partial<ItemContent>) => void;
};

/**
 * Reference mode: one image, large, with flip, grayscale, a colour picker and its palette.
 * Picking and the palette read from a downscaled copy, with flips applied to the sample, so the colour under the pointer is what is shown.
 */
export function FocusView({ item, onClose, onChange }: Props) {
  const [url, setUrl] = useState<string>();
  const [sample, setSample] = useState<{ data: Uint8ClampedArray; width: number; height: number }>();
  const [picks, setPicks] = useState<string[]>([]);
  const image = useRef<HTMLImageElement>(null);
  const flipH = !!item.content.flipH;
  const flipV = !!item.content.flipV;
  const grayscale = !!item.content.grayscale;

  useEffect(() => {
    let objectUrl: string | undefined;
    let cancelled = false;
    void getBlob(item.content.originalKey ?? '').then((blob) => {
      if (!blob || cancelled) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [item.content.originalKey]);

  // Read pixels once the original is available, for the picker and the palette.
  useEffect(() => {
    if (!url) return undefined;
    let cancelled = false;
    const decoded = new window.Image();
    decoded.onload = () => {
      if (cancelled) return;
      const scale = Math.min(1, SAMPLE_EDGE / Math.max(decoded.naturalWidth, decoded.naturalHeight));
      const width = Math.max(1, Math.round(decoded.naturalWidth * scale));
      const height = Math.max(1, Math.round(decoded.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) return;
      context.drawImage(decoded, 0, 0, width, height);
      setSample({ data: context.getImageData(0, 0, width, height).data, width, height });
    };
    decoded.src = url;
    return () => {
      cancelled = true;
    };
  }, [url]);

  // Palettes are made at import; items from earlier versions get one the first time they are focused.
  useEffect(() => {
    if (sample && !item.content.palette) onChange({ palette: extractPalette(sample.data) });
    // Runs once the sample first arrives; the palette is then stored on the item.
  }, [sample]);

  const pick = (event: MouseEvent<HTMLDivElement>) => {
    const element = image.current;
    if (!element || !sample) return;
    const rect = element.getBoundingClientRect();
    const fx = (event.clientX - rect.left) / rect.width;
    const fy = (event.clientY - rect.top) / rect.height;
    const index = sampleIndex(sample.width, sample.height, fx, fy, flipH, flipV);
    const color = toHex(sample.data[index], sample.data[index + 1], sample.data[index + 2]);
    setPicks((previous) => [color, ...previous.filter((candidate) => candidate !== color)].slice(0, MAX_PICKS));
  };

  const palette = item.content.palette ?? [];
  const toggle = (key: 'flipH' | 'flipV' | 'grayscale', label: string) => (
    <button type="button" aria-pressed={!!item.content[key]} onClick={() => onChange({ [key]: !item.content[key] })}>
      {label}
    </button>
  );

  return (
    <div className="focus" role="dialog" aria-modal="true" aria-label={`Reference view, ${item.source?.note || 'image'}`}>
      <div className="focus-bar">
        {toggle('flipH', 'Flip horizontally')}
        {toggle('flipV', 'Flip vertically')}
        {toggle('grayscale', 'Grayscale')}
        <span className="focus-picks" aria-live="polite">
          {picks[0] ? (
            <>
              <i className="swatch" style={{ background: picks[0] }} aria-hidden="true" /> Picked {picks[0]}
            </>
          ) : (
            'Click the image to pick a colour'
          )}
        </span>
        <button type="button" onClick={onClose} aria-label="Close reference view" autoFocus>
          Close
        </button>
      </div>
      <div className="focus-stage" onClick={pick}>
        {url ? (
          <img
            ref={image}
            src={url}
            alt={item.source?.note || 'Reference image'}
            draggable={false}
            className="focus-image"
            style={{
              transform: `scale(${flipH ? -1 : 1}, ${flipV ? -1 : 1})`,
              filter: grayscale ? 'grayscale(1)' : undefined,
            }}
          />
        ) : (
          <p>Loading image…</p>
        )}
      </div>
      <div className="focus-bar focus-palette" aria-label="Palette">
        <strong>Palette</strong>
        {palette.length === 0 && <span>No colours yet</span>}
        {palette.map((color) => (
          <button key={color} type="button" className="swatch-button" aria-label={`Pick ${color}`} onClick={() => setPicks((previous) => [color, ...previous.filter((candidate) => candidate !== color)].slice(0, MAX_PICKS))}>
            <i className="swatch" style={{ background: color }} aria-hidden="true" />
            <span>{color}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
