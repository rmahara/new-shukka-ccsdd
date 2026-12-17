import { describe, expect, it } from 'vitest';
import {
  HEADER_ITEMS,
  NONYUSHO_FONT,
  NONYUSHO_HEIGHT,
  NONYUSHO_PAGE,
  NONYUSHO_RULE_WIDTH,
  NONYUSHO_WIDTH,
  NOMINAL_RATIOS,
  TANNIRYO_FONT,
  TANNIRYO_PAGE,
  TANNIRYO_RULE_WIDTH,
  TANNIRYO_SIZE,
  FAILED_FRAME,
} from './layout-constants';

describe('単位量計量印字記録の定数', () => {
  it('用紙は A4 縦 827×1169、余白は左右 40・上下 35', () => {
    expect(TANNIRYO_PAGE).toEqual({ widthU: 827, heightU: 1169, marginX: 40, marginY: 35 });
  });

  it('内側の領域は (40, 35)〜(787, 1134)', () => {
    const { widthU, heightU, marginX, marginY } = TANNIRYO_PAGE;
    expect(marginX).toBe(40);
    expect(widthU - marginX).toBe(787);
    expect(marginY).toBe(35);
    expect(heightU - marginY).toBe(1134);
  });

  it('文字の大きさは タイトル 14・ヘッダ 9・本文 8(下限 5)・計算式 7', () => {
    expect(TANNIRYO_FONT).toEqual({ title: 14, header: 9, body: 8, bodyMin: 5, formula: 7 });
  });

  it('高さ・幅・縮小の定数が設計の値', () => {
    expect(TANNIRYO_SIZE).toEqual({
      titleHeight: 36,
      headerRowHeight: 16,
      headerRowCount: 4,
      headerGap: 6,
      headingHeight: 30,
      rowHeight: 13.5,
      minVerticalScale: 0.8,
      materialWidth: 160,
      unitWidth: 34,
      batchWidth: 18,
      maxColumnWidth: 72,
      cellPadding: 3,
      formulaRowHeight: 11,
      formulaHeadingHeight: 14,
      formulaGap: 8,
      formulaColumns: 2,
      headerLabelWidth: 56,
    });
  });

  it('表の左 3 欄の合計は 212 で、材料列の左端は x = 40 + 212 = 252、右端 787 までの残りは 535', () => {
    const left = TANNIRYO_SIZE.materialWidth + TANNIRYO_SIZE.unitWidth + TANNIRYO_SIZE.batchWidth;
    expect(left).toBe(212);
    expect(40 + left).toBe(252);
    expect(787 - (40 + left)).toBe(535);
  });

  it('ヘッダの 4 行の合計高さは 64、タイトル帯と隙間と合わせて列見出しの上端は 141', () => {
    const header = TANNIRYO_SIZE.headerRowHeight * TANNIRYO_SIZE.headerRowCount;
    expect(header).toBe(64);
    expect(35 + TANNIRYO_SIZE.titleHeight + header + TANNIRYO_SIZE.headerGap).toBe(141);
  });

  it('罫線の太さは 外枠・見出し下 1.2、ブロック区切り 0.6、点線 0.4', () => {
    expect(TANNIRYO_RULE_WIDTH).toEqual({ frame: 1.2, block: 0.6, dotted: 0.4 });
  });

  it('不合格の枠は余白 1.5・線幅 1.0', () => {
    expect(FAILED_FRAME).toEqual({ margin: 1.5, lineWidth: 1 });
  });

  it('ヘッダ項目は 12 個で、横位置の割合が現行どおり', () => {
    const summary = HEADER_ITEMS.map((i) => [i.label, i.row, i.left, i.right]);
    expect(summary).toEqual([
      ['出荷日付', 0, 0, 0.25],
      ['施工者名', 0, 0.25, 0.75],
      ['配合番号', 0, 0.75, 1],
      ['出荷No', 1, 0, 0.25],
      ['現 場 名', 1, 0.25, 0.75],
      ['呼 び 方', 1, 0.75, 1],
      ['伝票No', 2, 0, 0.25],
      ['車    番', 2, 0.25, 0.5],
      ['製 造 量', 2, 0.5, 0.75],
      ['容積割増', 2, 0.75, 1],
      ['発 時 刻', 3, 0.25, 0.5],
      ['時    刻', 3, 0.5, 1],
    ]);
  });

  it('ヘッダ項目のキーは重複しない', () => {
    const keys = HEADER_ITEMS.map((i) => i.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('納入書の定数', () => {
  it('用紙は A5 横 827×583、余白は左右 35・上下 30', () => {
    expect(NONYUSHO_PAGE).toEqual({ widthU: 827, heightU: 583, marginX: 35, marginY: 30 });
  });

  it('内側の幅は 757、領域は (35, 30)〜(792, 553)', () => {
    const { widthU, heightU, marginX, marginY } = NONYUSHO_PAGE;
    expect(widthU - 2 * marginX).toBe(757);
    expect(widthU - marginX).toBe(792);
    expect(heightU - marginY).toBe(553);
  });

  it('文字の大きさは タイトル 14・宛先 12・項目名 8・小見出し 7・値 9(下限 5)', () => {
    expect(NONYUSHO_FONT).toEqual({
      title: 14,
      addressee: 12,
      label: 8,
      subHeading: 7,
      value: 9,
      min: 5,
    });
  });

  it('高さの定数が設計の値', () => {
    expect(NONYUSHO_HEIGHT).toEqual({
      title: 36,
      topRow: 22,
      row: 28,
      heading: 22,
      remarks: 40,
      stampHeading: 18,
      stampBox: 50,
      afterTitle: 4,
      beforeTable: 8,
      beforeStamp: 10,
    });
  });

  it('幅の定数が設計の値', () => {
    expect(NONYUSHO_WIDTH).toEqual({
      label: 120,
      topLabel: 90,
      topValue: 170,
      addresseeGap: 20,
      value: 150,
      timeLabel: 90,
      departureArrival: 30,
      departureValue: 90,
      stamp: 110,
    });
  });

  it('標準 A5 の座標が定数から導ける(右上枠・表の上端・外枠の高さ)', () => {
    const innerWidth = 827 - 2 * 35;
    const topBoxWidth = NONYUSHO_WIDTH.topLabel + NONYUSHO_WIDTH.topValue;
    expect(topBoxWidth).toBe(260);
    // 右上枠の左端 = 792 − 260 = 532
    expect(35 + innerWidth - topBoxWidth).toBe(532);
    // 宛先の右端 = 532 − 20 = 512
    expect(532 - NONYUSHO_WIDTH.addresseeGap).toBe(512);
    // 右上枠の上端 = 30 + 36 + 4 = 70、高さ = 22 × 2 = 44、下端 114
    const topBoxY = 30 + NONYUSHO_HEIGHT.title + NONYUSHO_HEIGHT.afterTitle;
    expect(topBoxY).toBe(70);
    expect(topBoxY + NONYUSHO_HEIGHT.topRow * 2).toBe(114);
    // 表の上端 = 114 + 8 = 122
    const tableTop = 114 + NONYUSHO_HEIGHT.beforeTable;
    expect(tableTop).toBe(122);
    // 表の高さ = 28×4 + (22+28) + 50 + 28 + 40 = 280、下端 402
    const tableHeight =
      NONYUSHO_HEIGHT.row * 4 +
      (NONYUSHO_HEIGHT.heading + NONYUSHO_HEIGHT.row) +
      50 +
      NONYUSHO_HEIGHT.row +
      NONYUSHO_HEIGHT.remarks;
    expect(tableHeight).toBe(280);
    expect(tableTop + tableHeight).toBe(402);
    // 認印の上端 = 402 + 10 = 412、枠の x = 572 / 682
    expect(402 + NONYUSHO_HEIGHT.beforeStamp).toBe(412);
    expect(792 - 2 * NONYUSHO_WIDTH.stamp).toBe(572);
    expect(792 - NONYUSHO_WIDTH.stamp).toBe(682);
  });

  it('認印の見出し + 枠の高さは 68 で、A5 の下端 553 に収まる', () => {
    const bottom = 412 + NONYUSHO_HEIGHT.stampHeading + NONYUSHO_HEIGHT.stampBox;
    expect(bottom).toBe(480);
    expect(bottom).toBeLessThanOrEqual(553);
  });

  it('呼び方 5 列の比は 150:100:100:137:150(合計 637 = 757 − 120)', () => {
    expect(NOMINAL_RATIOS).toEqual([150, 100, 100, 137, 150]);
    expect(NOMINAL_RATIOS.reduce((sum, v) => sum + v, 0)).toBe(637);
    expect(757 - NONYUSHO_WIDTH.label).toBe(637);
  });

  it('線は 太 1.6・枠 0.7', () => {
    expect(NONYUSHO_RULE_WIDTH).toEqual({ thick: 1.6, frame: 0.7 });
  });
});
