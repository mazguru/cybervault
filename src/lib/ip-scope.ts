export type IpScope = 'local' | 'public' | 'unknown';

function getIpv4Scope(address: string): IpScope {
  const octets = address.split('.').map(Number);
  if (
    octets.length !== 4 ||
    octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
  ) {
    return 'unknown';
  }

  const [first, second, third] = octets;
  if (
    first === 10 ||
    first === 127 ||
    first === 0 ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
  ) {
    return 'local';
  }

  if (
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 192 && (second === 0 || (second === 88 && third === 99))) ||
    (first === 198 && (second === 18 || second === 19 || second === 51)) ||
    (first === 203 && second === 0 && third === 113) ||
    first >= 224
  ) {
    return 'unknown';
  }

  return 'public';
}

export function getIpScope(address: string, family: string): IpScope {
  const normalized = address.toLowerCase().split('%')[0];

  if (family === 'IPv4' || family === '4') return getIpv4Scope(normalized);
  if (family !== 'IPv6' && family !== '6') return 'unknown';

  const mappedIpv4 = normalized.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mappedIpv4) return getIpv4Scope(mappedIpv4[1]);

  if (normalized === '::' || normalized === '::1') return 'local';
  if (/^(fc|fd|fe[89ab])/.test(normalized)) return 'local';
  if (normalized.startsWith('ff')) return 'unknown';
  if (/^2001:db8(?::|$)/.test(normalized) || normalized.startsWith('3fff:')) return 'unknown';

  const firstSegment = Number.parseInt(normalized.split(':')[0], 16);
  if (Number.isNaN(firstSegment)) return 'unknown';
  return firstSegment >= 0x2000 && firstSegment <= 0x3fff ? 'public' : 'unknown';
}
