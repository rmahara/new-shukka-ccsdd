/** 検証メッセージの辞書。文言を変えると全 spec の画面・テストに影響する。 */
export const messages = {
  required: (label: string): string => `${label}を入力してください。`,
  maxLength: (label: string, max: number): string =>
    `${label}は ${max} 文字以内で入力してください。`,
  codeFormat: (label: string): string => `${label}は半角英数字とハイフンで入力してください。`,
  selectRequired: (label: string): string => `${label}を選んでください。`,
  /** 小数桁数が 0 のときは小数点も不可のため、整数として案内する。 */
  decimalFormat: (label: string, intDigits: number, fracDigits: number): string =>
    fracDigits === 0
      ? `${label}は ${intDigits} 桁以内の整数で入力してください。`
      : `${label}は整数 ${intDigits} 桁、小数 ${fracDigits} 桁以内の数値で入力してください。`,
  decimalGreaterThan: (label: string, min: string): string =>
    `${label}は ${min} より大きい値で入力してください。`,
  dateFormat: (label: string, example: string): string =>
    `${label}は yyyy-MM-dd の形で入力してください(例: ${example})。`,
  dateYearRange: (label: string, min: number, max: number, example: string): string =>
    `${label}の年は ${min}〜${max} の範囲で入力してください(例: ${example})。`,
  timeFormat: (label: string, example: string): string =>
    `${label}は HH:mm の形で入力してください(例: ${example})。`,
} as const;
