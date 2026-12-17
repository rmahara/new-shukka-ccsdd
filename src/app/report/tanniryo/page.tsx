import {
  conditionToRaw,
  parseCondition,
  searchParamsToRaw,
  type SearchParamsInput,
} from '@/domain/tanniryo/condition';
import { CONDITION_FIELD_KEYS } from '@/domain/tanniryo/types';
import { getDb } from '@/server/db/connection';
import { readReportDefaults } from '@/server/report/report-defaults';
import { buildResults } from '@/server/tanniryo/build-results';
import { ResultView } from '@/ui/tanniryo/ResultView';
import { TanniryoScreen } from './TanniryoScreen';

// DB を読むため、ビルド時に静的化しない
export const dynamic = 'force-dynamic';

interface TanniryoPageProps {
  readonly searchParams: Promise<SearchParamsInput>;
}

const SHOW_KIJUN_PARAM = 'showKijun';
// 検索条件として扱うキー。これ以外(未知のキー)は無いものとみなす
const SEARCH_KEYS: readonly string[] = [...CONDITION_FIELD_KEYS, SHOW_KIJUN_PARAM];

/** 検索条件の値。同名キーが重複しているときは最初の要素(parseCondition と同じ)。 */
function firstValue(value: string | readonly string[] | undefined): string | undefined {
  return typeof value === 'string' || value === undefined ? value : value[0];
}

/** 条件の項目のキーが 1 つでもあれば、検索条件ありとみなす。 */
function hasSearchCondition(params: SearchParamsInput): boolean {
  return SEARCH_KEYS.some((key) => params[key] !== undefined);
}

/** 元の検索条件の文字列(キーを並べ替えて安定させる)。入力欄の作り直しの判定に使う。 */
function toSearchKey(params: SearchParamsInput): string {
  const entries: [string, string][] = [];
  for (const key of [...SEARCH_KEYS].sort()) {
    const value = firstValue(params[key]);
    if (value !== undefined) entries.push([key, value]);
  }
  return new URLSearchParams(entries).toString();
}

/** 画面名。結果の見出し(h2)と階層が飛ばないよう h1 に置く。 */
function Page({ children }: { readonly children: React.ReactNode }) {
  return (
    <main>
      <h1>単位量計算</h1>
      {children}
    </main>
  );
}

export default async function TanniryoPage({ searchParams }: TanniryoPageProps) {
  const params = await searchParams;
  const db = getDb();
  const defaults = readReportDefaults(db);

  if (!hasSearchCondition(params)) {
    return (
      <Page>
        <TanniryoScreen initial={defaults} initialErrors={{}} searchKey="" />
      </Page>
    );
  }

  const searchKey = toSearchKey(params);
  const parsed = parseCondition(params, defaults);
  if (!parsed.ok) {
    // 入力された値のまま入力欄に戻し、項目別の誤りを出す。結果は出さない
    return (
      <Page>
        <TanniryoScreen
          initial={searchParamsToRaw(params, defaults)}
          initialErrors={parsed.errors}
          searchKey={searchKey}
        />
      </Page>
    );
  }

  // 判定基準と差の桁は画面の入力値を使い、保存しない(読み取りのみ)
  const result = buildResults(db, parsed.value);
  return (
    <Page>
      <TanniryoScreen
        initial={conditionToRaw(parsed.value)}
        initialErrors={{}}
        searchKey={searchKey}
      >
        <ResultView condition={parsed.value} result={result} />
      </TanniryoScreen>
    </Page>
  );
}
