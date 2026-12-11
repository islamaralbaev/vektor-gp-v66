/**
 * WebSocket client for the LAN server: connection + automatic reconnect (the server
 * keeps the seat for 10 s), clock sync (NTP-style, best of the last pings), and a
 * zustand store the lobby UI renders from. Single-player never touches this file.
 */
import { create } from 'zustand';
import { load, save } from '../save/storage';
import type { RoomInfo, RoomView, ServerMsg } from './protocol';
import { NET_PORT, PROTOCOL_VERSION } from './protocol';
import { Capacitor } from '@capacitor/core';

/** inside the Android app (Capacitor or the light WebView shell): the server is always typed in */
const appNative = () => Capacitor.isNativePlatform() || (typeof window !== 'undefined' && !!(window as unknown as { VGPNative?: unknown }).VGPNative);
import { socketAddress } from './address';

export type NetStatus = 'idle' | 'connecting' | 'online' | 'reconnecting' | 'error';

export interface ChatLine { id: number; from: string; color?: string; text: string; at: number }

interface NetState {
  status: NetStatus;
  server: string;            // host:port
  myId: string | null;
  room: RoomView | null;
  rooms: RoomInfo[];
  chat: ChatLine[];
  presets: string[];
  ping: number | null;
  error: string | null;
  setServer: (s: string) => void;
}

export const useNet = create<NetState>((set) => ({
  status: 'idle',
  server: initialServer(),
  myId: null,
  room: null,
  rooms: [],
  chat: [],
  presets: ['Omad!', 'Zo‘r poyga!', 'Rahmat!', 'Kechirasiz!', 'Yana bir bor?', 'GG'],
  ping: null,
  error: null,
  setServer: (server) => { save('net-server', server); set({ server }); },
}));

function initialServer() {
  if (isLanPage()) return defaultServer();
  const saved = load<string>('net-server', defaultServer());
  if (appNative()) {
    try { socketAddress(saved, true); } catch { return ''; }
  }
  return saved;
}

function isLanPage() {
  return typeof document !== 'undefined' && !!document.querySelector('meta[name="vgp-lan-server"]');
}

/** When the game is served by the LAN server itself, that is the server. */
export function defaultServer() {
  if (appNative()) return '';
  if (typeof location === 'undefined' || !location.host || location.protocol === 'file:') return `localhost:${NET_PORT}`;
  if (isLanPage() || location.port === String(NET_PORT)) return `${location.protocol === 'https:' ? 'https://' : ''}${location.host}`;
  return `${location.hostname}:${NET_PORT}`;
}

type Listener = (m: ServerMsg) => void;

class NetClient {
  private ws: WebSocket | null = null;
  private token: string | null = null;
  private listeners = new Set<Listener>();
  private pingTimer = 0;
  private reconnectUntil = 0;
  private wanted = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private profile: { name: string; color: string; build: unknown } = { name: '', color: '#2fd4ff', build: null };
  /** server clock − performance.now(), from the lowest-latency recent ping */
  private offset = 0;
  private samples: { rtt: number; off: number }[] = [];
  trackData: unknown = null;
  private chatId = 0;
  private lastPong = 0;

  on(fn: Listener) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }

  /** Server time in ms (shared by every client to within a few ms). */
  serverNow() { return performance.now() + this.offset; }

  get connected() { return !!this.ws && this.ws.readyState === WebSocket.OPEN; }

  connect(profile: { name: string; color: string; build: unknown }): Promise<void> {
    this.disconnect();
    this.profile = profile;
    this.wanted = true;
    return this.open(false);
  }

  private open(reconnecting: boolean): Promise<void> {
    const st = useNet.getState();
    useNet.setState({ status: reconnecting ? 'reconnecting' : 'connecting', error: null });
    return new Promise((resolve, reject) => {
      let settled = false;
      let ws: WebSocket;
      try {
        ws = new WebSocket(socketAddress(st.server, appNative()));
      } catch (e) {
        useNet.setState({ status: 'error', error: e instanceof Error ? e.message : 'badAddress' });
        reject(e);
        return;
      }
      this.ws = ws;
      const timeout = setTimeout(() => { if (!settled) { settled = true; ws.close(); if (this.ws === ws && this.wanted) useNet.setState({ status: 'error', error: 'timeout' }); reject(new Error('timeout')); } }, 5000);
      ws.onopen = () => {
        if (this.ws !== ws || !this.wanted) { ws.close(); return; }
        ws.send(JSON.stringify({ type: 'hello', token: this.token, protocol: PROTOCOL_VERSION, ...this.profile }));
      };
      ws.onmessage = (ev) => {
        if (this.ws !== ws || !this.wanted) return;
        let m: ServerMsg;
        try { m = JSON.parse(String(ev.data)); } catch { return; }
        if (m.type === 'error' && !settled) {
          settled = true;
          clearTimeout(timeout);
          this.wanted = false;
          useNet.setState({ status: 'error', error: m.code });
          ws.close();
          reject(new Error(m.code));
          return;
        }
        if (m.type === 'welcome') {
          this.reconnectUntil = 0;
          this.token = m.token;
          this.samples = [];
          this.offset = m.s - performance.now();
          useNet.setState({ status: 'online', myId: m.id, presets: m.chat });
          this.startPing();
          if (!settled) { settled = true; clearTimeout(timeout); resolve(); }
        }
        this.handle(m);
      };
      ws.onclose = () => {
        if (this.ws !== ws) return;
        this.ws = null;
        clearInterval(this.pingTimer);
        const hadWelcome = settled && useNet.getState().myId !== null;
        if (!settled) { settled = true; clearTimeout(timeout); reject(new Error('closed')); }
        if (!this.wanted) return;
        if (reconnecting || hadWelcome) this.scheduleRetry();
        else useNet.setState({ status: 'error', error: 'unreachable' });
      };
      ws.onerror = () => { /* onclose follows */ };
    });
  }

  private scheduleRetry() {
    if (!this.wanted) return;
    this.reconnectUntil ||= Date.now() + 10_000;
    if (Date.now() >= this.reconnectUntil) {
      this.reconnectUntil = 0;
      this.wanted = false;
      useNet.setState({ status: 'error', error: 'lost', room: null });
      return;
    }
    useNet.setState({ status: 'reconnecting' });
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.wanted) void this.open(true).catch(() => { /* close schedules the next attempt */ });
    }, 500);
  }

  disconnect() {
    this.wanted = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.reconnectUntil = 0;
    this.trackData = null;
    clearInterval(this.pingTimer);
    this.send({ type: 'leave' });
    this.ws?.close();
    this.ws = null;
    this.token = null;
    useNet.setState({ status: 'idle', room: null, myId: null, rooms: [], chat: [], ping: null, error: null });
  }

  send(msg: object) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  setProfile(p: Partial<{ name: string; color: string; build: unknown }>) {
    Object.assign(this.profile, p);
    this.send({ type: 'profile', ...p });
  }

  private startPing() {
    clearInterval(this.pingTimer);
    this.lastPong = performance.now();
    const ping = () => {
      if (performance.now() - this.lastPong > 8000) { this.ws?.close(); return; }
      this.send({ type: 'ping', t: performance.now() });
    };
    ping();
    this.pingTimer = window.setInterval(ping, 1000);
  }

  private handle(m: ServerMsg) {
    switch (m.type) {
      case 'pong': {
        const t1 = performance.now();
        this.lastPong = t1;
        const rtt = t1 - m.t;
        this.samples.push({ rtt, off: m.s - (m.t + rtt / 2) });
        if (this.samples.length > 10) this.samples.shift();
        // the sample with the smallest round trip has the least asymmetric delay
        const best = this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
        this.offset = best.off;
        useNet.setState({ ping: Math.round(rtt) });
        break;
      }
      case 'rooms':
        if (JSON.stringify(useNet.getState().rooms) !== JSON.stringify(m.rooms)) useNet.setState({ rooms: m.rooms });
        break;
      case 'room':
        if (m.trackData) this.trackData = m.trackData;
        if (!m.room?.hasTrackData) this.trackData = null;
        useNet.setState({ room: m.room, error: null });
        break;
      case 'error': useNet.setState({ error: m.code }); break;
      case 'chat': {
        const line = { id: ++this.chatId, from: m.from, color: m.color, text: m.text, at: Date.now() };
        useNet.setState((s) => ({ chat: [...s.chat.slice(-7), line] }));
        break;
      }
    }
    for (const fn of this.listeners) fn(m);
  }
}

export const net = new NetClient();
