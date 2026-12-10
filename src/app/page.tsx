import Link from 'next/link';
import styles from './page.module.css';

interface MenuLink {
  readonly label: string;
  readonly href: string;
}

// 「マスタ」の枠は 3 画面へのリンク。リンクを持たない枠は「(準備中)」を出す
const MASTER_LINKS: readonly MenuLink[] = [
  { label: '契約マスタ', href: '/master/contracts' },
  { label: 'ビンマスタ', href: '/master/bins' },
  { label: '配合マスタ', href: '/master/mixes' },
];

const MENU_GROUPS: readonly { readonly name: string; readonly links: readonly MenuLink[] }[] = [
  { name: 'マスタ', links: MASTER_LINKS },
  { name: '出荷', links: [] },
  { name: '帳票', links: [] },
];

export default function TopPage() {
  return (
    <main className={styles.main}>
      <h1 className={styles.title}>生コン出荷管理</h1>
      <div className={styles.groups}>
        {MENU_GROUPS.map(({ name, links }) => (
          <section key={name} className={styles.group} aria-label={name}>
            <h2 className={styles.groupTitle}>{name}</h2>
            {links.length === 0 ? (
              <p className={styles.empty}>(準備中)</p>
            ) : (
              <ul className={styles.linkList}>
                {links.map(({ label, href }) => (
                  <li key={href}>
                    <Link href={href} className={styles.link}>
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </main>
  );
}
