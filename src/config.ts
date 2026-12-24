import { createContext, useContext } from 'react';

/** Host-supplied token getter; may be sync or async. */
export type TokenProvider = () => string | null | Promise<string | null>;

export interface NarrationMessage {
  id: string;
  body: string;
  author_type: 'agent';
  author_name?: string | null;
  created_at: string;
}

/** Mount-time configuration for the widget. */
export interface L4SupportInit {
  /** Sent as `X-Product-Key`. */
  productKey: string;
  /** Human-readable product label shown in the widget header. Defaults to productKey. */
  productLabel?: string;
  /** API origin, e.g. "https://api.l4consulting.net". */
  apiBase: string;
  /** Host supplies the caller's JWT. */
  getToken?: TokenProvider;
  /**
   * Which capability modules the host wants shown. The widget renders the ones
   * the session grants, in this order. Omitted: everything the session grants.
   * An empty or invalid list renders nothing.
   */
  modules?: Array<'help' | 'support' | 'roadmap'>;
  /** Deprecated alias for `modules`, used only when `modules` is not set. */
  tabs?: Array<'help' | 'support' | 'roadmap'>;
  theme?: { accent?: string; mode?: 'light' | 'dark' | 'auto' };
  launcher?: { enabled?: boolean; position?: 'br' | 'bl' };
  /** Enables Vega imagery in the header and agent messages. Default: false. */
  avatar?: { enabled?: boolean };
  /** Replaces the launcher text with Vega's face. Requires avatar.enabled. Default: false. */
  launcherAvatar?: boolean;
  /** Declares host-managed narration capability. The widget performs no audio or network work. */
  voice?: { enabled?: boolean; provider?: string };
  /** Host callback invoked once for each rendered agent message while voice is enabled. */
  onNarrate?: (message: NarrationMessage) => void;
  onEvent?: (e: { type: string; [k: string]: unknown }) => void;
}

export type SupportTabId = 'help' | 'support' | 'roadmap';
export type LauncherPosition = 'br' | 'bl';

export interface WidgetEvent {
  type: string;
  [key: string]: unknown;
}

export interface NormalizedConfig {
  productKey: string;
  productLabel: string;
  apiBase: string;
  getToken: TokenProvider;
  /** Modules the host asked for (all known modules when it asked for none). Rendered = these ∩ session grants. */
  tabs: SupportTabId[];
  theme: {
    accent: string;
    mode: 'light' | 'dark' | 'auto';
  };
  launcher: {
    enabled: boolean;
    position: LauncherPosition;
    avatar: boolean;
  };
  avatar: {
    enabled: boolean;
  };
  voice: {
    enabled: boolean;
    provider?: string;
  };
  onNarrate?: (message: NarrationMessage) => void;
  onEvent?: (event: WidgetEvent) => void;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

const DEFAULT_TABS: SupportTabId[] = ['help', 'support', 'roadmap'];
const ALL_TABS = new Set<SupportTabId>(['help', 'support', 'roadmap']);
const DEFAULT_ACCENT = '#10b981';

function requireString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ConfigError(`L4Support.init requires a non-empty ${name}.`);
  }
  return value.trim();
}

function normalizeApiBase(apiBase: string): string {
  try {
    const url = new URL(apiBase);
    return url.toString().replace(/\/$/, '');
  } catch {
    throw new ConfigError(`L4Support.init received an invalid apiBase: ${apiBase}`);
  }
}

/** No request means every known module (still subject to the session's grants). Never falls back on a bad list. */
function normalizeModules(requested: unknown): SupportTabId[] {
  if (requested === undefined || requested === null) return DEFAULT_TABS;
  if (!Array.isArray(requested)) return [];
  const valid = requested.filter((tab): tab is SupportTabId => ALL_TABS.has(tab));
  return valid.filter((tab, index) => valid.indexOf(tab) === index);
}

/** Rendered modules: the host's request, in its order, limited to what the session granted. */
export function resolveModules(requested: readonly SupportTabId[], granted: readonly string[]): SupportTabId[] {
  return requested.filter((tab) => granted.includes(tab));
}

export function normalizeConfig(opts: L4SupportInit, fallbackTokenProvider?: TokenProvider | null): NormalizedConfig {
  const productKey = requireString(opts.productKey, 'productKey');
  const productLabel = typeof opts.productLabel === 'string' && opts.productLabel.trim() ? opts.productLabel.trim() : productKey;
  const apiBase = normalizeApiBase(requireString(opts.apiBase, 'apiBase'));
  const getToken = opts.getToken ?? fallbackTokenProvider;

  if (typeof getToken !== 'function') {
    throw new ConfigError('L4Support.init requires getToken or L4Support.setTokenProvider(fn).');
  }

  const position = opts.launcher?.position === 'bl' ? 'bl' : 'br';
  const mode = opts.theme?.mode === 'dark' || opts.theme?.mode === 'auto' ? opts.theme.mode : 'light';
  const accent = typeof opts.theme?.accent === 'string' && opts.theme.accent.trim() ? opts.theme.accent : DEFAULT_ACCENT;
  const avatarEnabled = opts.avatar?.enabled === true;
  const voiceProvider = typeof opts.voice?.provider === 'string' && opts.voice.provider.trim()
    ? opts.voice.provider.trim()
    : undefined;

  return {
    productKey,
    productLabel,
    apiBase,
    getToken,
    tabs: normalizeModules(opts.modules ?? opts.tabs),
    theme: { accent, mode },
    launcher: {
      enabled: opts.launcher?.enabled !== false,
      position,
      avatar: avatarEnabled && opts.launcherAvatar === true,
    },
    avatar: { enabled: avatarEnabled },
    voice: { enabled: opts.voice?.enabled === true, provider: voiceProvider },
    onNarrate: opts.onNarrate,
    onEvent: opts.onEvent,
  };
}

export function emitEvent(config: Pick<NormalizedConfig, 'onEvent'> | null, event: WidgetEvent): void {
  try {
    config?.onEvent?.(event);
  } catch {
    // Host telemetry must never break the widget.
  }
}

export function emitNarration(
  config: Pick<NormalizedConfig, 'onNarrate'> | null,
  message: NarrationMessage,
): void {
  try {
    config?.onNarrate?.(message);
  } catch {
    // Host narration must never break the widget.
  }
}

export const ConfigContext = createContext<NormalizedConfig | null>(null);

export function useConfig(): NormalizedConfig {
  const config = useContext(ConfigContext);
  if (!config) throw new ConfigError('L4 Support widget config is not available.');
  return config;
}
