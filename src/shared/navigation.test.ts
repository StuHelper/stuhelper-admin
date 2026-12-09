import { describe, expect, it, vi } from 'vitest';

import { createNavigation } from './navigation';

const payload = (value: unknown) => Response.json(value);

describe('admin navigation', () => {
  it('only displays the scoped paths supplied by the current authenticated session', async () => {
    const fetcher = vi.fn(async () => payload({ all: false, paths: ['/verification', '/system/lookup'] }));
    const navigation = createNavigation(fetcher);
    expect(navigation.canShow('/')).toBe(true);
    expect(navigation.canShow('/verification')).toBe(false);

    await navigation.changeSession({ administrator: false });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(navigation.canShow('/verification')).toBe(true);
    expect(navigation.canShow('/system/lookup')).toBe(true);
    expect(navigation.canShow('/system/access-guard')).toBe(false);

    await navigation.changeSession(null);
    expect(navigation.canShow('/verification')).toBe(false);
  });

  it('clears stale permissions on account change and dependency failure', async () => {
    let release: (response: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => { release = resolve; });
    let calls = 0;
    const fetcher = vi.fn(async () => {
      calls++;
      if (calls === 1) return pending;
      if (calls === 2) return payload({ all: false, paths: ['/verification'] });
      return new Response(null, { status: 503 });
    });
    const navigation = createNavigation(fetcher);
    const first = navigation.changeSession({ administrator: false });
    await navigation.changeSession({ administrator: false });
    release(payload({ all: true, paths: [] }));
    await first;
    expect(navigation.canShow('/verification')).toBe(true);
    expect(navigation.canShow('/billing/refunds')).toBe(false);

    await navigation.changeSession({ administrator: false });
    expect(navigation.canShow('/verification')).toBe(false);
  });

  it('uses current platform and event permissions from verified session data', async () => {
    const fetcher = vi.fn(async () => payload({ all: false, paths: [] }));
    const navigation = createNavigation(fetcher);
    await navigation.changeSession({ administrator: true });
    expect(fetcher).not.toHaveBeenCalled();
    expect(navigation.canShow('/system/access-guard')).toBe(true);
    expect(navigation.canShow('/system/event-retries')).toBe(false);
    await navigation.changeSession({ administrator: false, event_retry_reader: true });
    expect(navigation.canShow('/system/event-retries')).toBe(true);
    expect(navigation.canShow('/system/access-guard')).toBe(false);
  });
});
