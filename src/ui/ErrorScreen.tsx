import styles from './ErrorScreen.module.css';

/** 予期しない描画エラーの固定文言。内部情報(例外メッセージ・スタック・digest)は含めない。 */
export const RENDER_ERROR_MESSAGE = '処理に失敗しました。時間をおいて再度お試しください。';

type ErrorScreenProps = {
  readonly message: string;
  readonly onRetry: () => void;
};

/**
 * エラー画面の共通部品。固定文言・再試行ボタン・トップへ戻るリンクを示す。
 * 画面全体が壊れている可能性があるため、トップへは通常のリンク(全画面の再読み込み)で戻す。
 */
export function ErrorScreen({ message, onRetry }: ErrorScreenProps) {
  return (
    <main className={styles.screen}>
      <p role="alert" className={styles.message}>
        {message}
      </p>
      <div className={styles.actions}>
        <button type="button" className={styles.button} onClick={onRetry}>
          再試行
        </button>
        <a href="/" className={styles.link}>
          トップへ戻る
        </a>
      </div>
    </main>
  );
}
