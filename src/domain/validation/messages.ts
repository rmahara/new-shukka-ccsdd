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
} as const;
