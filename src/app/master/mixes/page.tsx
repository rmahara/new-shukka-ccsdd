import { getDb } from '@/server/db/connection';
import { listBins } from '@/server/db/bins-repo';
import { listMixDetails, listMixes } from '@/server/db/mixes-repo';
import { MixesScreen } from './MixesScreen';
import { registerMix, removeMix } from './actions';

// DB を読むため、ビルド時に静的化しない
export const dynamic = 'force-dynamic';

export default async function MixesPage() {
  const db = getDb();
  // Map はクライアントコンポーネントへ渡せないため、plain object に変換する
  const details = Object.fromEntries(listMixDetails(db));
  return (
    <main>
      <h1>配合マスタ</h1>
      <MixesScreen
        rows={listMixes(db)}
        details={details}
        bins={listBins(db)}
        register={registerMix}
        remove={removeMix}
      />
    </main>
  );
}
