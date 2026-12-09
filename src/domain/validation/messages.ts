/** 検証メッセージの辞書。文言を変えると全 spec の画面・テストに影響する。 */
export const messages = {
  required: (label: string): string => `${label}を入力してください。`,
  maxLength: (label: string, max: number): string =>
    `${label}は ${max} 文字以内で入力してください。`,
  codeFormat: (label: string): string => `${label}は半角英数字とハイフンで入力してください。`,
  selectRequired: (label: string): string => `${label}を選んでください。`,
} as const;
