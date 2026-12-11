import { NET_PORT } from './protocol';

/** Native localhost is the phone itself. A LAN host must be entered or retained from an earlier session. */
export function socketAddress(value: string, native = false) {
  const text = value.trim();
  if (!text) throw new Error(native ? 'serverRequired' : 'badAddress');
  let address: URL;
  try { address = new URL(/^[a-z]+:\/\//i.test(text) ? text : 'ws://' + text); }
  catch { throw new Error('badAddress'); }
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(address.protocol) ||
      !address.hostname || address.username || address.password || address.hash ||
      (address.pathname !== '/' && address.pathname !== '/ws') || address.search) throw new Error('badAddress');
  const hostname = address.hostname.replace(/^\[|\]$/g, '');
  if (native && ['localhost', '127.0.0.1', '::1', '0.0.0.0'].includes(hostname)) throw new Error('serverRequired');
  const secure = address.protocol === 'https:' || address.protocol === 'wss:';
  if (!/^[a-z]+:\/\//i.test(text) && !address.port) address.port = String(NET_PORT);
  address.protocol = secure ? 'wss:' : 'ws:';
  address.pathname = '/ws';
  return address.href;
}
