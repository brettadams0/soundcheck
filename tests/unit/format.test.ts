import { describe, expect, it } from 'vitest';
import { formatMinutesHuman } from '../../src/utils/format';

describe('formatMinutesHuman', () => {
  it('formats sub-hour totals in minutes and guards non-finite or negative values', () => {
    expect(formatMinutesHuman(0)).toBe('0m');
    expect(formatMinutesHuman(1)).toBe('1m');
    expect(formatMinutesHuman(45.4)).toBe('45m');
    expect(formatMinutesHuman(59.4)).toBe('59m');
    expect(formatMinutesHuman(-12)).toBe('0m');
    expect(formatMinutesHuman(Number.NaN)).toBe('0m');
    expect(formatMinutesHuman(Number.POSITIVE_INFINITY)).toBe('0m');
  });

  it('formats hour-and-minute totals cleanly without trailing 0m', () => {
    expect(formatMinutesHuman(60)).toBe('1h');
    expect(formatMinutesHuman(59.6)).toBe('1h');
    expect(formatMinutesHuman(61)).toBe('1h 1m');
    expect(formatMinutesHuman(125)).toBe('2h 5m');
    expect(formatMinutesHuman(10_297)).toBe('171h 37m');
    expect(formatMinutesHuman(27_535)).toBe('458h 55m');
  });

  it('adds en-US thousands separators for totals >= 1,000 hours', () => {
    expect(formatMinutesHuman(60_000)).toBe('1,000h');
    expect(formatMinutesHuman(60_005)).toBe('1,000h 5m');
    expect(formatMinutesHuman(74_095)).toBe('1,234h 55m');
  });
});
