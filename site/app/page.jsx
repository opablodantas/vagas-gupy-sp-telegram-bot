import { Suspense } from 'react';
import Vagas from './Vagas';

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Vagas />
    </Suspense>
  );
}
