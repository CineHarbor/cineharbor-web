'use client';

import {
  CheckCircle2,
  Loader2,
  Plus,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import type {
  BuiltinAddonRole,
  InstalledAddon,
} from '@/lib/core/addons/registry';
import {
  applyManifestToAddon,
  buildCustomAddonFromManifest,
  loadInstalledAddons,
  normalizeAddonInputUrl,
  probeAddonManifest,
  saveInstalledAddons,
} from '@/lib/core/addons/registry';
import { getAddonProviderConfig } from '@/lib/transport/core-addon-client';

import PageLayout from '@/components/PageLayout';

const ROLE_LABELS: Record<InstalledAddon['role'], string> = {
  vod: '点播内置插件',
  live: '直播内置插件',
  douban: '豆瓣内置插件',
  bangumi: '番剧内置插件',
  custom: '第三方 Stremio 插件',
};

export default function AddonsPageClient() {
  const [addons, setAddons] = useState<InstalledAddon[]>(() =>
    loadInstalledAddons()
  );
  const [installUrl, setInstallUrl] = useState('');
  const [installing, setInstalling] = useState(false);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingUrl, setEditingUrl] = useState('');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    setAddons(loadInstalledAddons());
  }, []);

  const persistAddons = useCallback((next: InstalledAddon[]) => {
    setAddons(next);
    saveInstalledAddons(next);
  }, []);

  const probeSingleAddon = useCallback(
    async (target: InstalledAddon): Promise<InstalledAddon> => {
      try {
        const { baseUrl, manifest } = await probeAddonManifest(target.baseUrl);
        return applyManifestToAddon({ ...target, baseUrl }, manifest);
      } catch (error) {
        return {
          ...target,
          status: 'error',
          lastCheckedAt: Date.now(),
          lastError:
            error instanceof Error ? error.message : '无法连接插件服务',
        };
      }
    },
    []
  );

  const handleCheckOne = useCallback(
    async (target: InstalledAddon) => {
      setCheckingId(target.id);
      setFeedback(null);
      const updated = await probeSingleAddon(target);
      persistAddons(
        addons.map((item) => (item.id === target.id ? updated : item))
      );
      setCheckingId(null);
    },
    [addons, persistAddons, probeSingleAddon]
  );

  const handleRefreshAll = useCallback(async () => {
    setRefreshingAll(true);
    setFeedback(null);
    const updatedList = await Promise.all(
      addons.map((item) =>
        item.enabled ? probeSingleAddon(item) : Promise.resolve(item)
      )
    );
    persistAddons(updatedList);
    setRefreshingAll(false);
  }, [addons, persistAddons, probeSingleAddon]);

  const handleInstallCustomAddon = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      setFeedback(null);
      setInstalling(true);
      try {
        const { baseUrl, manifest } = await probeAddonManifest(installUrl);
        const nextAddon = buildCustomAddonFromManifest(baseUrl, manifest);
        const existingIndex = addons.findIndex(
          (item) => item.id === nextAddon.id || item.baseUrl === baseUrl
        );
        if (existingIndex >= 0) {
          const updated = addons.map((item, idx) =>
            idx === existingIndex
              ? { ...nextAddon, id: item.id, enabled: true }
              : item
          );
          persistAddons(updated);
          setFeedback({
            type: 'success',
            message: `已更新插件「${nextAddon.name}」(${nextAddon.version})。`,
          });
        } else {
          persistAddons([...addons, nextAddon]);
          setFeedback({
            type: 'success',
            message: `已安装插件「${nextAddon.name}」(${nextAddon.version})。`,
          });
        }
        setInstallUrl('');
      } catch (error) {
        setFeedback({
          type: 'error',
          message:
            error instanceof Error ? error.message : '安装插件失败，请检查地址',
        });
      } finally {
        setInstalling(false);
      }
    },
    [addons, installUrl, persistAddons]
  );

  const handleToggleEnabled = useCallback(
    (id: string) => {
      persistAddons(
        addons.map((item) =>
          item.id === id ? { ...item, enabled: !item.enabled } : item
        )
      );
    },
    [addons, persistAddons]
  );

  const handleRemoveCustom = useCallback(
    (id: string) => {
      const target = addons.find((item) => item.id === id);
      if (!target || target.builtin) {
        return;
      }
      persistAddons(addons.filter((item) => item.id !== id));
      setFeedback({
        type: 'success',
        message: `已卸载插件「${target.name}」。`,
      });
    },
    [addons, persistAddons]
  );

  const handleStartEdit = useCallback((item: InstalledAddon) => {
    setEditingId(item.id);
    setEditingUrl(item.baseUrl);
    setFeedback(null);
  }, []);

  const handleSaveEdit = useCallback(
    (item: InstalledAddon) => {
      try {
        const normalized = normalizeAddonInputUrl(editingUrl);
        persistAddons(
          addons.map((entry) =>
            entry.id === item.id
              ? {
                  ...entry,
                  baseUrl: normalized,
                  status: 'unknown',
                  lastError: undefined,
                }
              : entry
          )
        );
        setEditingId(null);
        setFeedback({
          type: 'success',
          message: `已更新「${item.name}」的服务地址。`,
        });
      } catch (error) {
        setFeedback({
          type: 'error',
          message:
            error instanceof Error ? error.message : '服务地址格式不正确',
        });
      }
    },
    [addons, editingUrl, persistAddons]
  );

  const handleResetBuiltinUrl = useCallback(
    (item: InstalledAddon) => {
      if (!item.builtin || item.role === 'custom') {
        return;
      }
      const defaults = getAddonProviderConfig();
      const defaultUrl = defaults[item.role as BuiltinAddonRole];
      persistAddons(
        addons.map((entry) =>
          entry.id === item.id
            ? {
                ...entry,
                baseUrl: defaultUrl,
                status: 'unknown',
                lastError: undefined,
              }
            : entry
        )
      );
      if (editingId === item.id) {
        setEditingUrl(defaultUrl);
      }
      setFeedback({
        type: 'success',
        message: `已将「${item.name}」恢复为默认地址。`,
      });
    },
    [addons, editingId, persistAddons]
  );

  return (
    <PageLayout activePath='/addons'>
      <div className='mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8'>
        <div className='mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between'>
          <div>
            <h1 className='flex items-center gap-2.5 text-2xl font-bold text-gray-900 dark:text-gray-100'>
              <Puzzle className='h-6 w-6 text-green-600 dark:text-green-400' />
              <span>插件中心（Stremio Addons）</span>
            </h1>
            <p className='mt-1 text-sm text-gray-600 dark:text-gray-400'>
              管理 CineHarbor 内置插件与第三方兼容 Stremio 协议的扩展插件。
            </p>
          </div>
          <button
            type='button'
            onClick={handleRefreshAll}
            disabled={refreshingAll}
            className='inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 shadow-sm transition hover:bg-gray-50 disabled:opacity-60 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700'
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshingAll ? 'animate-spin' : ''}`}
            />
            <span>{refreshingAll ? '检测中...' : '全部检测连接'}</span>
          </button>
        </div>

        <form
          onSubmit={handleInstallCustomAddon}
          className='mb-6 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-700/80 dark:bg-gray-800/70'
        >
          <label
            htmlFor='addon-install-url'
            className='block text-sm font-semibold text-gray-900 dark:text-gray-100'
          >
            安装第三方 Stremio 插件
          </label>
          <p className='mt-1 text-xs text-gray-500 dark:text-gray-400'>
            粘贴插件根地址或 manifest.json 地址，核心引擎将自动拉取清单并校验协议格式。
          </p>
          <div className='mt-3 flex flex-col gap-3 sm:flex-row'>
            <input
              id='addon-install-url'
              type='url'
              value={installUrl}
              onChange={(e) => setInstallUrl(e.target.value)}
              placeholder='https://example.com/manifest.json'
              className='flex-1 rounded-xl border border-gray-300 bg-gray-50 px-3.5 py-2.5 text-sm text-gray-900 outline-none transition focus:border-green-500 focus:bg-white dark:border-gray-600 dark:bg-gray-900/70 dark:text-gray-100 dark:focus:border-green-400'
            />
            <button
              type='submit'
              disabled={installing || !installUrl.trim()}
              className='inline-flex items-center justify-center gap-2 rounded-xl bg-green-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-60'
            >
              {installing ? (
                <Loader2 className='h-4 w-4 animate-spin' />
              ) : (
                <Plus className='h-4 w-4' />
              )}
              <span>{installing ? '检测安装中...' : '检测并安装'}</span>
            </button>
          </div>
          {feedback ? (
            <div
              role='status'
              className={`mt-3 rounded-xl px-3.5 py-2.5 text-sm ${
                feedback.type === 'success'
                  ? 'bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300'
                  : 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300'
              }`}
            >
              {feedback.message}
            </div>
          ) : null}
        </form>

        <div className='grid grid-cols-1 gap-4 md:grid-cols-2'>
          {addons.map((addon) => {
            const isChecking = checkingId === addon.id;
            const isEditing = editingId === addon.id;

            return (
              <div
                key={addon.id}
                className={`flex flex-col justify-between rounded-2xl border p-5 shadow-sm transition ${
                  addon.enabled
                    ? 'border-gray-200 bg-white dark:border-gray-700/80 dark:bg-gray-800/70'
                    : 'border-gray-200/70 bg-gray-50/70 opacity-75 dark:border-gray-800 dark:bg-gray-900/40'
                }`}
              >
                <div>
                  <div className='flex items-start justify-between gap-3'>
                    <div className='min-w-0'>
                      <div className='flex flex-wrap items-center gap-2'>
                        <h2 className='truncate text-base font-semibold text-gray-900 dark:text-gray-100'>
                          {addon.name}
                        </h2>
                        <span className='rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600 dark:bg-gray-700 dark:text-gray-300'>
                          v{addon.version}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                            addon.builtin
                              ? 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
                              : 'bg-purple-50 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300'
                          }`}
                        >
                          {ROLE_LABELS[addon.role]}
                        </span>
                      </div>
                      <p className='mt-1.5 text-sm text-gray-600 dark:text-gray-300'>
                        {addon.description}
                      </p>
                    </div>

                    <button
                      type='button'
                      role='switch'
                      aria-checked={addon.enabled}
                      aria-label={`切换${addon.name}启用状态`}
                      onClick={() => handleToggleEnabled(addon.id)}
                      className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                        addon.enabled
                          ? 'bg-green-600'
                          : 'bg-gray-300 dark:bg-gray-600'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                          addon.enabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className='mt-3 flex flex-wrap items-center gap-2 text-xs'>
                    {addon.status === 'online' ? (
                      <span className='inline-flex items-center gap-1 rounded-full bg-green-50 px-2.5 py-0.5 font-medium text-green-700 dark:bg-green-900/30 dark:text-green-300'>
                        <CheckCircle2 className='h-3.5 w-3.5' />
                        在线可用
                      </span>
                    ) : addon.status === 'error' ? (
                      <span className='inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-0.5 font-medium text-red-700 dark:bg-red-900/30 dark:text-red-300'>
                        <XCircle className='h-3.5 w-3.5' />
                        连接异常
                      </span>
                    ) : (
                      <span className='inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-0.5 font-medium text-gray-600 dark:bg-gray-700 dark:text-gray-300'>
                        待检测
                      </span>
                    )}

                    {addon.types.map((t) => (
                      <span
                        key={t}
                        className='rounded-md bg-gray-100 px-2 py-0.5 text-gray-600 dark:bg-gray-700/80 dark:text-gray-300'
                      >
                        {t}
                      </span>
                    ))}

                    {addon.catalogCount > 0 ? (
                      <span className='text-gray-500 dark:text-gray-400'>
                        {addon.catalogCount} 个目录
                      </span>
                    ) : null}
                  </div>

                  {addon.lastError ? (
                    <p className='mt-2 text-xs text-red-600 dark:text-red-400'>
                      {addon.lastError}
                    </p>
                  ) : null}

                  <div className='mt-3'>
                    {isEditing ? (
                      <div className='flex items-center gap-2'>
                        <input
                          type='url'
                          value={editingUrl}
                          onChange={(e) => setEditingUrl(e.target.value)}
                          aria-label={`编辑${addon.name}地址`}
                          className='flex-1 rounded-lg border border-gray-300 bg-gray-50 px-2.5 py-1.5 text-xs text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100'
                        />
                        <button
                          type='button'
                          onClick={() => handleSaveEdit(addon)}
                          className='rounded-lg bg-green-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-green-700'
                        >
                          保存
                        </button>
                        <button
                          type='button'
                          onClick={() => setEditingId(null)}
                          className='rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs text-gray-600 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300'
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <div className='truncate rounded-lg bg-gray-50 px-2.5 py-1.5 font-mono text-xs text-gray-600 dark:bg-gray-900/60 dark:text-gray-400'>
                        {addon.baseUrl}
                      </div>
                    )}
                  </div>
                </div>

                <div className='mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-gray-100 pt-3 dark:border-gray-700/60'>
                  <button
                    type='button'
                    onClick={() => handleCheckOne(addon)}
                    disabled={isChecking}
                    className='inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 transition hover:bg-gray-50 disabled:opacity-60 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700'
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${
                        isChecking ? 'animate-spin' : ''
                      }`}
                    />
                    <span>{isChecking ? '检测中' : '检测连接'}</span>
                  </button>

                  {!isEditing ? (
                    <button
                      type='button'
                      onClick={() => handleStartEdit(addon)}
                      className='rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 transition hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700'
                    >
                      修改地址
                    </button>
                  ) : null}

                  {addon.builtin ? (
                    <button
                      type='button'
                      onClick={() => handleResetBuiltinUrl(addon)}
                      className='inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700'
                    >
                      <RotateCcw className='h-3.5 w-3.5' />
                      <span>恢复默认</span>
                    </button>
                  ) : (
                    <button
                      type='button'
                      onClick={() => handleRemoveCustom(addon.id)}
                      className='inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-900/20'
                    >
                      <Trash2 className='h-3.5 w-3.5' />
                      <span>卸载</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </PageLayout>
  );
}
