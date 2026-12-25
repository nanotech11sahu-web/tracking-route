import { useEffect, useState } from 'react';
import { TIERS } from './contact';

/** The prices the super admin has set, largest team first, so the website never quotes different figures from the dashboard. */
export function useTiers() {
  const [tiers, setTiers] = useState(TIERS);
  useEffect(() => {
    fetch('/api/v1/public/plan')
      .then((r) => r.json())
      .then((j) => {
        if (!j?.success) return;
        const live = j.data.tiers as Array<{ name: string; pricePerUser: number }>;
        setTiers(TIERS.map((t) => ({ ...t, pricePerUser: live.find((l) => l.name === t.name)?.pricePerUser ?? t.pricePerUser })));
      })
      .catch(() => undefined);
  }, []);
  return tiers;
}
