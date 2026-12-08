import { loadCoreBridge } from '@/lib/core/bridge';
import type {
  AddonProviderConfig,
  CoreManifest,
} from '@/lib/transport/core-addon-client';
import {
  CoreAddonClient,
  getAddonProviderConfig,
} from '@/lib/transport/core-addon-client';

export type BuiltinAddonRole = keyof AddonProviderConfig;
export type AddonRole = BuiltinAddonRole | 'custom';
export type AddonConnectionStatus = 'unknown' | 'online' | 'error';

export interface InstalledAddon {
  id: string;
  role: AddonRole;
  name: string;
  description: string;
  version: string;
  baseUrl: string;
  enabled: boolean;
  builtin: boolean;
  types: string[];
  resources: string[];
  catalogCount: number;
  status: AddonConnectionStatus;
  lastCheckedAt?: number;
  lastError?: string;
}

export const ADDON_REGISTRY_STORAGE_KEY = 'cineharbor:addons:v1';
export const ADDONS_UPDATED_EVENT = 'cineharbor:addons-updated';

function stripTrailingSlashes(url: unknown): string {
  return typeof url === 'string' ? url.replace(/\/+$/, '') : '';
}

const BUILTIN_META: Record<
  BuiltinAddonRole,
  { id: string; name: string; description: string; types: string[] }
> = {
  vod: {
    id: 'builtin:vod',
    name: '影视点播插件',
    description: '提供电影、剧集等点播片源搜索、详情与播放流解析。',
    types: ['movie', 'series'],
  },
  live: {
    id: 'builtin:live',
    name: '电视直播插件',
    description: '提供直播源列表、电视频道分组与实时直播流。',
    types: ['channel', 'tv'],
  },
  douban: {
    id: 'builtin:douban',
    name: '豆瓣片库插件',
    description: '提供豆瓣热门分类、榜单推荐与影视条目检索。',
    types: ['movie', 'series'],
  },
  bangumi: {
    id: 'builtin:bangumi',
    name: '番剧时间表插件',
    description: '提供每日新番放送时间表与动漫条目信息。',
    types: ['series'],
  },
};

export function normalizeAddonInputUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('请输入插件地址');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('插件地址格式无效，请输入完整的 http:// 或 https:// 地址');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅支持 http:// 或 https:// 协议的插件地址');
  }

  parsed.hash = '';
  parsed.search = '';
  let normalized = stripTrailingSlashes(parsed.toString());
  if (normalized.endsWith('/manifest.json')) {
    normalized = stripTrailingSlashes(
      normalized.slice(0, -'/manifest.json'.length)
    );
  }
  return normalized;
}

export function createDefaultBuiltinAddons(
  config: AddonProviderConfig = getAddonProviderConfig()
): InstalledAddon[] {
  return (Object.keys(BUILTIN_META) as BuiltinAddonRole[]).map((role) => {
    const meta = BUILTIN_META[role];
    return {
      id: meta.id,
      role,
      name: meta.name,
      description: meta.description,
      version: '1.0.0',
      baseUrl: stripTrailingSlashes(config[role]),
      enabled: true,
      builtin: true,
      types: meta.types,
      resources: ['catalog', 'meta', 'stream'],
      catalogCount: 0,
      status: 'unknown',
    };
  });
}

function mergeWithBuiltins(
  stored: InstalledAddon[],
  defaults: InstalledAddon[]
): InstalledAddon[] {
  const byId = new Map<string, InstalledAddon>();
  for (const item of stored) {
    if (item && typeof item.id === 'string' && typeof item.baseUrl === 'string') {
      byId.set(item.id, item);
    }
  }

  const mergedBuiltins = defaults.map((def) => {
    const existing = byId.get(def.id);
    if (!existing) {
      return def;
    }
    return {
      ...def,
      ...existing,
      id: def.id,
      role: def.role,
      builtin: true,
      baseUrl: stripTrailingSlashes(existing.baseUrl || def.baseUrl),
    };
  });

  const customAddons = stored.filter(
    (item) => item && !item.builtin && item.role === 'custom'
  );

  return [...mergedBuiltins, ...customAddons];
}

export function loadInstalledAddons(): InstalledAddon[] {
  const defaults = createDefaultBuiltinAddons();
  if (typeof window === 'undefined') {
    return defaults;
  }

  try {
    const raw = window.localStorage.getItem(ADDON_REGISTRY_STORAGE_KEY);
    if (!raw) {
      return defaults;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return defaults;
    }
    return mergeWithBuiltins(parsed as InstalledAddon[], defaults);
  } catch {
    return defaults;
  }
}

export function saveInstalledAddons(addons: InstalledAddon[]): void {
  if (typeof window === 'undefined') {
    return;
  }

  window.localStorage.setItem(ADDON_REGISTRY_STORAGE_KEY, JSON.stringify(addons));
  window.dispatchEvent(new CustomEvent(ADDONS_UPDATED_EVENT));
}

export function getStoredAddonOverrideUrl(
  role: BuiltinAddonRole
): string | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(ADDON_REGISTRY_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return null;
    }
    const match = parsed.find(
      (item) =>
        item &&
        item.role === role &&
        typeof item.baseUrl === 'string' &&
        item.baseUrl.trim().length > 0
    );
    return match ? stripTrailingSlashes(match.baseUrl.trim()) : null;
  } catch {
    return null;
  }
}

export function getEffectiveAddonUrl(role: BuiltinAddonRole): string {
  return (
    getStoredAddonOverrideUrl(role) ??
    stripTrailingSlashes(getAddonProviderConfig()[role])
  );
}

export function applyManifestToAddon(
  addon: InstalledAddon,
  manifest: CoreManifest,
  checkedAt = Date.now()
): InstalledAddon {
  return {
    ...addon,
    name: manifest.name?.trim() || addon.name,
    description: manifest.description?.trim() || addon.description,
    version: manifest.version?.trim() || addon.version,
    types: Array.isArray(manifest.types) ? manifest.types : addon.types,
    resources: Array.isArray(manifest.resources)
      ? manifest.resources
      : addon.resources,
    catalogCount: Array.isArray(manifest.catalogs)
      ? manifest.catalogs.length
      : addon.catalogCount,
    status: 'online',
    lastCheckedAt: checkedAt,
    lastError: undefined,
  };
}

export async function probeAddonManifest(
  baseUrl: string,
  clientFactory: (url: string) => Pick<CoreAddonClient, 'manifest'> = (url) =>
    new CoreAddonClient(loadCoreBridge(), url)
): Promise<{ baseUrl: string; manifest: CoreManifest }> {
  const normalizedUrl = normalizeAddonInputUrl(baseUrl);
  const manifest = await clientFactory(normalizedUrl).manifest();
  if (!manifest || typeof manifest.id !== 'string' || !manifest.name) {
    throw new Error('返回的插件清单缺少必要的 id 或 name 字段');
  }
  return { baseUrl: normalizedUrl, manifest };
}

export function buildCustomAddonFromManifest(
  baseUrl: string,
  manifest: CoreManifest,
  checkedAt = Date.now()
): InstalledAddon {
  const normalizedUrl = normalizeAddonInputUrl(baseUrl);
  return {
    id: `custom:${manifest.id}`,
    role: 'custom',
    name: manifest.name.trim(),
    description: manifest.description?.trim() || '第三方 Stremio 兼容插件',
    version: manifest.version?.trim() || '1.0.0',
    baseUrl: normalizedUrl,
    enabled: true,
    builtin: false,
    types: Array.isArray(manifest.types) ? manifest.types : [],
    resources: Array.isArray(manifest.resources) ? manifest.resources : [],
    catalogCount: Array.isArray(manifest.catalogs)
      ? manifest.catalogs.length
      : 0,
    status: 'online',
    lastCheckedAt: checkedAt,
  };
}
