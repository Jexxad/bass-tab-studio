const AT_ONCE = 50;

/** The other 253 addresses on a home network, or none when the phone is not on one. */
export function nearbyHosts(phoneIp: string): string[] {
  const parts = phoneIp.split('.').map(Number);
  const [a, b, c, own] = parts;
  const isPrivate = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  if (parts.length !== 4 || !isPrivate) return [];
  // shortcut: assumes a /24 network like nearly every home router, read the netmask if larger ones matter.
  return Array.from({ length: 254 }, (_, i) => i + 1).filter((n) => n !== own).map((n) => `${a}.${b}.${c}.${n}`);
}

/** Resolves with the first address `probe` accepts, or null once all have been tried. */
export async function findFirst<T>(hosts: string[], probe: (host: string) => Promise<T>): Promise<T | null> {
  let next = 0;
  let found: T | null = null;
  const worker = async () => {
    while (found === null && next < hosts.length) {
      const result = await probe(hosts[next++]).catch(() => null);
      found ??= result;
    }
  };
  return new Promise((resolve) => {
    const workers = Array.from({ length: AT_ONCE }, () => worker().then(() => { if (found !== null) resolve(found); }));
    Promise.all(workers).then(() => resolve(found));
  });
}
