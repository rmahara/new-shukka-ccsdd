'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { reportMessages } from '@/domain/report/messages';
import { parseTicketKey } from '@/domain/shukka/keys';
import styles from './NonyushoButton.module.css';

interface NonyushoButtonProps {
  /** 一覧で選択中の伝票キー文字列。未選択は null。保存前の新規入力は `予定キー|` の形で来る。 */
  readonly selectedKey: string | null;
}

/**
 * 選択中の伝票の納入書プレビューへ進むボタン(2.1)。
 * 未選択、または未登録の伝票(キーが伝票キーとして読めない)のときは案内を出して遷移しない(2.3)。
 */
export function NonyushoButton({ selectedKey }: NonyushoButtonProps) {
  const router = useRouter();
  const [showNotSelected, setShowNotSelected] = useState(false);

  // 選択が変わったら案内を消す。
  useEffect(() => {
    setShowNotSelected(false);
  }, [selectedKey]);

  const handleClick = () => {
    if (selectedKey === null || parseTicketKey(selectedKey) === null) {
      setShowNotSelected(true);
      return;
    }
    router.push(`/report/nonyusho?ticket=${encodeURIComponent(selectedKey)}`);
  };

  return (
    <>
      <button type="button" onClick={handleClick}>
        納入書
      </button>
      {showNotSelected && (
        <p role="alert" className={styles.notice}>
          {reportMessages.nonyushoNotSelected}
        </p>
      )}
    </>
  );
}
