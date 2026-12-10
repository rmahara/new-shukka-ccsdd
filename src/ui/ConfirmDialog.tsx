'use client';

import { useEffect, useId, useRef } from 'react';
import styles from './ConfirmDialog.module.css';

export type ConfirmAnswer = 'yes' | 'no';

export interface ConfirmDialogProps {
  readonly open: boolean;
  readonly message: string;
  /** 開いたときにフォーカスするボタン。削除では 'no'(7.5)。 */
  readonly defaultChoice: ConfirmAnswer;
  readonly onAnswer: (answer: ConfirmAnswer) => void;
}

/**
 * 登録・削除の前に確認を求めるダイアログ。`open` プロップが開閉の唯一の真実で、
 * 回答しても自分では閉じない(呼び出し元が回答を受けて `open` を false にする)。
 * Esc は「いいえ」と同じ回答とし、ブラウザ既定の閉じ方は止める。背景のクリックでは閉じない。
 */
export function ConfirmDialog({ open, message, defaultChoice, onAnswer }: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const yesRef = useRef<HTMLButtonElement>(null);
  const noRef = useRef<HTMLButtonElement>(null);
  const messageId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (!open) {
      if (dialog.open) dialog.close();
      return;
    }
    if (!dialog.open) dialog.showModal();
    (defaultChoice === 'yes' ? yesRef : noRef).current?.focus();
  }, [open, defaultChoice]);

  return (
    <dialog
      ref={dialogRef}
      role="alertdialog"
      aria-describedby={messageId}
      aria-label="確認"
      className={styles.dialog}
      onCancel={(event) => {
        event.preventDefault();
        onAnswer('no');
      }}
    >
      <p id={messageId} className={styles.message}>
        {message}
      </p>
      <div className={styles.actions}>
        <button ref={yesRef} type="button" onClick={() => onAnswer('yes')}>
          はい
        </button>
        <button ref={noRef} type="button" onClick={() => onAnswer('no')}>
          いいえ
        </button>
      </div>
    </dialog>
  );
}
