import { useCallback } from 'react';
import { useMacha } from '../../providers/MachaProvider';
import { PagedLibrary } from '../../ui/PagedLibrary';
import { Screen } from '../../ui/Screen';

const NOUN = ['series', 'series'] as const;

export default function ShowsScreen() {
  const { media } = useMacha();
  const whole = useCallback((signal: AbortSignal) => media.shows(signal), [media]);
  return (
    <Screen title="TV" scrollable={false}>
      <PagedLibrary kind="show" shape="poster" noun={NOUN} whole={whole} />
    </Screen>
  );
}
