import { describe, expect, it } from 'vitest';
import { fitSize, isAcceptedImage } from './images';

describe('image sizing', () => {
  it('scales the longest edge down and keeps aspect ratio', () => {
    expect(fitSize(4000, 3000, 512)).toEqual({ width: 512, height: 384 });
    expect(fitSize(3000, 4000, 320)).toEqual({ width: 240, height: 320 });
  });

  it('never upscales small images', () => {
    expect(fitSize(100, 50, 512)).toEqual({ width: 100, height: 50 });
  });

  it('rejects empty images', () => {
    expect(() => fitSize(0, 10, 512)).toThrow('no pixels');
  });
});

describe('image types', () => {
  it('accepts raster formats only', () => {
    expect(isAcceptedImage({ type: 'image/png' })).toBe(true);
    expect(isAcceptedImage({ type: 'image/webp' })).toBe(true);
    expect(isAcceptedImage({ type: 'image/svg+xml' })).toBe(false);
    expect(isAcceptedImage({ type: 'text/html' })).toBe(false);
  });
});
