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

// 「出荷」の枠は 3 画面へのリンク
const SHUKKA_LINKS: readonly MenuLink[] = [
  { label: '出荷予定', href: '/shukka/plans' },
  { label: '出荷実績', href: '/shukka/tickets' },
  { label: '動荷重', href: '/shukka/batches' },
];

// 「帳票」の枠。後続の spec(納入書など)は、この配列に要素を足す
const REPORT_LINKS: readonly MenuLink[] = [{ label: '単位量計算', href: '/report/tanniryo' }];

const MENU_GROUPS: readonly { readonly name: string; readonly links: readonly MenuLink[] }[] = [
  { name: 'マスタ', links: MASTER_LINKS },
  { name: '出荷', links: SHUKKA_LINKS },
  { name: '帳票', links: REPORT_LINKS },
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
