export interface MobileState {
  enabled: boolean; running: boolean; port: number; allowTrading: boolean; pinSet: boolean; url: string | null;
  telegram: { configured: boolean; linked: boolean };
  events: Record<string, boolean>;
  devices: { id: string; name: string; created: number; seen: number; push: boolean }[];
}
export interface TailscaleState { installed: boolean; running?: boolean; loggedIn?: boolean; dnsName?: string | null; ip?: string | null; message?: string }
export interface DayPlanAccount {
  id: string; name: string; base: string; status: 'offline' | 'loading' | 'none' | 'active' | 'locked'; day: number | null;
  /** true: sem plano, nenhuma ordem sai (Configurações › Boleta › Exigir o plano do dia). */
  required?: boolean;
  plan: { loss: number; target: number; setAt: number; lockedAt: number | null; reason: 'loss' | 'target' | null; lockNet: number | null } | null;
  suggestion: { loss: number; target: number } | null;
  net: number | null; room: number | null; positions: number; orders: number;
}
export type AutoLoginList = Record<string, { login: number; server: string; last: { at: number; ok: boolean; message: string } | null }>;
export interface DayPlanEvent { kind: string; account: string; title: string; body: string }
export type MobileResult<T> = { ok: true; data: T } | { ok: false; message: string };


declare global {
  interface Window {
    /** Exposto pelo preload do Electron (ausente no navegador). */
    apexDesktop?: {
      platform: string;
      version: string;
      openEaFolder: () => Promise<string>;
      openConfig: () => Promise<string>;
      openLogs: () => Promise<string>;
      capture?: (input: { rect?: { x: number; y: number; width: number; height: number }; selector?: string; scale?: number; name?: string; clipboard?: boolean }) => Promise<{ ok: boolean; path?: string; width?: number; height?: number; message?: string }>;
      recOpen?: (input: { name?: string; ext: 'mp4' | 'webm' }) => Promise<{ id: string; path: string }>;
      recSource?: () => Promise<string | null>;
      recChunk?: (id: string, data: ArrayBuffer) => Promise<boolean>;
      recClose?: (id: string) => Promise<string | null>;
      showFile?: (file: string) => Promise<void>;
      openMediaFolder?: (kind: 'image' | 'video') => Promise<string>;
      openBrain?: () => Promise<void>;
      openExternal?: (url: string) => Promise<void>;
      dayplan?: {
        get: () => Promise<MobileResult<DayPlanAccount[]>>;
        set: (input: { account: string; loss: number; target: number }) => Promise<MobileResult<DayPlanAccount>>;
        check: (base: string, risk: number | null, unit?: string) => Promise<{ ok: boolean; reason?: string; room?: number | null }>;
        flattenAll: () => Promise<MobileResult<{ account: string; symbol: string; action: string; ok: boolean; message: string }[]>>;
        settings?: (patch?: { requirePlan?: boolean }) => Promise<MobileResult<{ requirePlan: boolean }>>;
        onState: (cb: (list: DayPlanAccount[]) => void) => () => void;
        onEvent: (cb: (e: DayPlanEvent) => void) => () => void;
      };
      mobile?: {
        get: () => Promise<MobileResult<MobileState>>;
        enable: (on: boolean) => Promise<MobileResult<MobileState>>;
        update: (patch: { allowTrading?: boolean; events?: Record<string, boolean> }) => Promise<MobileResult<MobileState>>;
        setPin: (pin: string) => Promise<MobileResult<MobileState>>;
        tailscale: () => Promise<MobileResult<TailscaleState>>;
        publish: () => Promise<MobileResult<{ ok: boolean; url?: string; need?: 'install' | 'login' | 'https'; link?: string; message?: string }>>;
        unpublish: () => Promise<MobileResult<MobileState>>;
        qr: (text: string) => Promise<MobileResult<string>>;
        telegramSave: (token: string) => Promise<MobileResult<MobileState>>;
        telegramConnect: () => Promise<MobileResult<{ ok: boolean; bot?: string; message?: string }>>;
        telegramTest: () => Promise<MobileResult<{ ok: boolean }>>;
        revoke: (id: string) => Promise<MobileResult<MobileState>>;
        sync: (info: { guard: unknown; props: Record<string, unknown> }) => Promise<void>;
      };
      accounts?: {
        list: () => Promise<{ login: number; server: string; name: string; hasPassword: boolean }[]>;
        save: (input: { login: number; server: string; name: string; password: string; remember: boolean }) => Promise<{ login: number; server: string; name: string; hasPassword: boolean }[]>;
        remove: (input: { login: number; server: string }) => Promise<{ login: number; server: string; name: string; hasPassword: boolean }[]>;
        login: (input: { login: number; server: string; password?: string }) => Promise<{ ok: boolean; message?: string }>;
      };
      /** Login automático por MT5 (Apex 2.0): conta ligada a cada MT5 da lista; a senha fica criptografada. */
      autologin?: {
        get: () => Promise<AutoLoginList>;
        set: (input: { id: string; login: number; server: string; password?: string; name?: string }) => Promise<{ ok: boolean; message: string; list?: AutoLoginList }>;
        remove: (id: string) => Promise<AutoLoginList>;
      };
    };
  }
}
