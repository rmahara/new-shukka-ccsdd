import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// コンポーネントテストで描画した DOM をテストごとに片付ける(globals を使わないため自動では行われない)
afterEach(cleanup);
