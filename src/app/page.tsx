import styles from './page.module.css';

const MENU_GROUPS = ['マスタ', '出荷', '帳票'] as const;

export default function TopPage() {
  return (
    <main className={styles.main}>
      <h1 className={styles.title}>生コン出荷管理</h1>
      <div className={styles.groups}>
        {MENU_GROUPS.map((name) => (
          <section key={name} className={styles.group} aria-label={name}>
            <h2 className={styles.groupTitle}>{name}</h2>
            <p className={styles.empty}>(準備中)</p>
          </section>
        ))}
      </div>
    </main>
  );
}
