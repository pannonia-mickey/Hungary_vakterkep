import { describe, expect, it } from 'vitest';
import { layoutLabels, type Box } from '../src/map/labels';

const bounds = { width: 400, height: 300 };

function overlap(a: Box, b: Box): boolean {
  return Math.abs(a.x - b.x) < (a.width + b.width) / 2 && Math.abs(a.y - b.y) < (a.height + b.height) / 2;
}

describe('layoutLabels', () => {
  it('szétválasztja az azonos pozícióra eső címkéket', () => {
    const preferred: Box[] = [
      { x: 200, y: 150, width: 100, height: 32 },
      { x: 200, y: 150, width: 100, height: 32 },
      { x: 200, y: 150, width: 100, height: 32 },
    ];
    const result = layoutLabels(preferred, [], bounds);
    expect(result).toHaveLength(3);
    for (let i = 0; i < result.length; i++) {
      for (let j = i + 1; j < result.length; j++) {
        expect(overlap(result[i], result[j])).toBe(false);
      }
    }
  });

  it('elkerüli a megadott akadályokat', () => {
    const preferred: Box[] = [{ x: 200, y: 150, width: 100, height: 32 }];
    const obstacle: Box = { x: 200, y: 150, width: 40, height: 40 };
    const [result] = layoutLabels(preferred, [obstacle], bounds);
    expect(overlap(result, obstacle)).toBe(false);
  });

  it('a vászon határain belül tartja a címkéket', () => {
    const preferred: Box[] = [
      { x: -50, y: -50, width: 100, height: 32 },
      { x: 5000, y: 5000, width: 100, height: 32 },
    ];
    const result = layoutLabels(preferred, [], bounds);
    for (const box of result) {
      expect(box.x - box.width / 2).toBeGreaterThanOrEqual(-0.001);
      expect(box.x + box.width / 2).toBeLessThanOrEqual(bounds.width + 0.001);
      expect(box.y - box.height / 2).toBeGreaterThanOrEqual(-0.001);
      expect(box.y + box.height / 2).toBeLessThanOrEqual(bounds.height + 0.001);
    }
  });

  it('azonos bemenetre azonos kimenetet ad', () => {
    const preferred: Box[] = [
      { x: 120, y: 80, width: 90, height: 32 },
      { x: 130, y: 85, width: 90, height: 32 },
      { x: 300, y: 200, width: 90, height: 32 },
    ];
    const first = layoutLabels(preferred, [], bounds);
    const second = layoutLabels(preferred, [], bounds);
    expect(first).toEqual(second);
  });

  it('nem mozgatja a címkét, ha nincs ütközés', () => {
    const preferred: Box[] = [{ x: 50, y: 50, width: 60, height: 32 }];
    const [result] = layoutLabels(preferred, [], bounds);
    expect(result).toEqual({ x: 50, y: 50, width: 60, height: 32 });
  });
});
