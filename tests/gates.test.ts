import { describe, expect, it } from 'vitest';
import { gateApertureCenterY, gateFrameBoxes, gateScale } from '../src/content/gates';
import { GATE_CENTER_OFFSET_Y } from '../src/data/constants';

describe('gate frame geometry', () => {
  it('places scaled posts beside the aperture and caps at the top and bottom', () => {
    const boxes = gateFrameBoxes({ scale: 1 });
    expect(boxes).toHaveLength(4);
    const posts = boxes.filter((b) => b.lx !== 0);
    expect(posts).toHaveLength(2);
    for (const post of posts) {
      expect(Math.abs(post.lx)).toBeCloseTo(1.25, 9);
      expect(post.ly).toBeCloseTo(1.1, 9);
      expect(post.hx).toBeCloseTo(0.05, 9);
      expect(post.hy).toBeCloseTo(1.1, 9);
      expect(post.hz).toBeCloseTo(0.15, 9);
    }
    const caps = boxes.filter((b) => b.lx === 0);
    expect(caps).toHaveLength(2);
    const capYs = caps.map((c) => c.ly).sort((a, b) => a - b);
    expect(capYs[0]).toBeCloseTo(0.05, 9);
    expect(capYs[1]).toBeCloseTo(2.15, 9);
    for (const cap of caps) {
      expect(cap.hx).toBeCloseTo(1.2, 9);
      expect(cap.hy).toBeCloseTo(0.05, 9);
      expect(cap.hz).toBeCloseTo(0.15, 9);
    }
  });

  it('scales every offset and half-extent by gate scale', () => {
    const scale = 6;
    const boxes = gateFrameBoxes({ scale });
    for (const box of boxes) {
      expect(box.hx).toBeCloseTo((box.lx === 0 ? 1.2 : 0.05) * scale, 9);
      expect(box.hy).toBeCloseTo((box.lx === 0 ? 0.05 : 1.1) * scale, 9);
      expect(box.hz).toBeCloseTo(0.15 * scale, 9);
    }
    const capYs = boxes.filter((b) => b.lx === 0).map((b) => b.ly).sort((a, b) => a - b);
    expect(capYs[0]).toBeCloseTo(0.05 * scale, 9);
    expect(capYs[1]).toBeCloseTo(2.15 * scale, 9);
    for (const post of boxes.filter((b) => b.lx !== 0)) {
      expect(Math.abs(post.lx)).toBeCloseTo(1.25 * scale, 9);
      expect(post.ly).toBeCloseTo(1.1 * scale, 9);
    }
  });

  it('treats an omitted scale as 1 and anchors aperture centre at the scaled offset', () => {
    expect(gateScale({})).toBe(1);
    expect(gateScale({ scale: 4 })).toBe(4);
    expect(gateApertureCenterY({ y: 2.5, scale: 1 })).toBeCloseTo(2.5 + GATE_CENTER_OFFSET_Y, 9);
    expect(gateApertureCenterY({ y: 35, scale: 6 })).toBeCloseTo(35 + 6.6, 9);
    expect(gateFrameBoxes({})).toEqual(gateFrameBoxes({ scale: 1 }));
  });
});
