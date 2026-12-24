import { useCallback } from 'react';
import { useMacha } from '../../providers/MachaProvider';
import { PagedLibrary } from '../../ui/PagedLibrary';
import { Screen } from '../../ui/Screen';

const NOUN = ['film', 'films'] as const;

export default function MoviesScreen() {
  const { media } = useMacha();
  const whole = useCallback((signal: AbortSignal) => media.movies(signal), [media]);
  return (
    <Screen title="Films" scrollable={false}>
      <PagedLibrary kind="movie" shape="poster" noun={NOUN} whole={whole} />
    </Screen>
  );
}
