import { getDb } from '@/server/db/connection';
import { listContracts } from '@/server/db/contracts-repo';
import { ContractsScreen } from './ContractsScreen';
import { registerContract, removeContract } from './actions';

// DB を読むため、ビルド時に静的化しない
export const dynamic = 'force-dynamic';

export default async function ContractsPage() {
  const rows = listContracts(getDb());
  return (
    <main>
      <h1>契約マスタ</h1>
      <ContractsScreen rows={rows} register={registerContract} remove={removeContract} />
    </main>
  );
}
