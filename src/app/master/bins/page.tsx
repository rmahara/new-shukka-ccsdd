import { getDb } from '@/server/db/connection';
import { listBins } from '@/server/db/bins-repo';
import { BinsScreen } from './BinsScreen';
import { registerBin, removeBin } from './actions';

// DB を読むため、ビルド時に静的化しない
export const dynamic = 'force-dynamic';

export default async function BinsPage() {
  const rows = listBins(getDb());
  return (
    <main>
      <h1>ビンマスタ</h1>
      <BinsScreen rows={rows} register={registerBin} remove={removeBin} />
    </main>
  );
}
