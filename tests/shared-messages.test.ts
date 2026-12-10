import { describe, expect, it } from 'vitest';
import { UNEXPECTED_MESSAGE } from '@/server/actions/classify-error';
import { ACTION_FAILURE_MESSAGE } from '@/ui/useEditorState';

// ui 層は server 層を import できないため、同じ固定文言を持っている。ずれたらここで気づく。
describe('層をまたぐ固定文言', () => {
  it('ui の通信失敗の文言は server の予期しないエラーの文言と同じである', () => {
    expect(ACTION_FAILURE_MESSAGE).toBe(UNEXPECTED_MESSAGE);
  });
});
