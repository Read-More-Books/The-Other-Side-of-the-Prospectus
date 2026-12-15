import { net } from 'electron';
import path from 'node:path';
import { JsonFileStore } from './jsonStore';
import type { GameSettings } from '../shared/settings';
import {
  DEFAULT_UPDATE_STATE,
  isNewerVersion,
  normalizeUpdateState,
  parseReleasePayload,
  shouldAutoCheck,
  UPDATE_LATEST_API,
  type UpdateCheckResult,
  type UpdateState
} from '../shared/update';

/** 自动检查超时后直接放弃，保证不占启动路径；手动检查给稍长的时间。 */
const AUTO_TIMEOUT_MS = 6000;
const MANUAL_TIMEOUT_MS = 10000;

interface HttpResponse {
  status: number;
  body: string;
}

export type UpdateFetcher = (url: string, timeoutMs: number, userAgent: string) => Promise<HttpResponse>;

/**
 * 用 Electron net（走系统代理）发起 GET，并在超时后主动 abort。
 * 任何失败都 reject，由上层统一转成静默的 error 结果。
 */
function netGetJson(url: string, timeoutMs: number, userAgent: string): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: NodeJS.Timeout | null = null;
    const finish = (run: () => void): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      run();
    };

    let request: ReturnType<typeof net.request>;
    try {
      request = net.request({ url, method: 'GET', redirect: 'follow' });
    } catch (err) {
      reject(err instanceof Error ? err : new Error('无法创建网络请求'));
      return;
    }

    request.setHeader('Accept', 'application/vnd.github+json');
    request.setHeader('User-Agent', userAgent);

    timer = setTimeout(() => {
      finish(() => reject(new Error('timeout')));
      try {
        request.abort();
      } catch {
        // 已经结束的请求无需处理
      }
    }, timeoutMs);

    request.on('response', (response) => {
      let body = '';
      response.on('data', (chunk) => {
        body += chunk.toString();
      });
      response.on('end', () => {
        finish(() => resolve({ status: response.statusCode, body }));
      });
      response.on('error', (err) => {
        finish(() => reject(err));
      });
    });
    request.on('error', (err) => {
      finish(() => reject(err));
    });

    try {
      request.end();
    } catch (err) {
      finish(() => reject(err instanceof Error ? err : new Error('网络请求失败')));
    }
  });
}

export function createUpdateStateStore(baseDir: string): JsonFileStore<UpdateState> {
  return new JsonFileStore<UpdateState>(
    path.join(baseDir, 'update-state.json'),
    normalizeUpdateState,
    () => ({ ...DEFAULT_UPDATE_STATE })
  );
}

interface UpdateServiceDeps {
  currentVersion: string;
  store: JsonFileStore<UpdateState>;
  getSettings: () => GameSettings;
  now?: () => number;
  fetcher?: UpdateFetcher;
}

/**
 * 更新检查服务。
 * 契约：check() 永不 reject；无更新、404、私有仓库、断网、超时都返回静默结果。
 */
export class UpdateService {
  private inFlight: Promise<UpdateCheckResult> | null = null;

  constructor(private readonly deps: UpdateServiceDeps) {}

  getState(): UpdateState {
    return this.deps.store.read();
  }

  async check(manual: boolean): Promise<UpdateCheckResult> {
    const now = (this.deps.now ?? Date.now)();
    const currentVersion = this.deps.currentVersion;
    const state = this.getState();

    if (!manual && !shouldAutoCheck(this.deps.getSettings(), state.lastCheckAt, now)) {
      return {
        status: 'skipped',
        currentVersion,
        checkedAt: now,
        lastCheckAt: state.lastCheckAt
      };
    }

    // 并发调用（启动自动检查与玩家手动点击）复用同一次请求。
    if (this.inFlight) return this.inFlight;
    const task = this.performCheck(manual, now);
    this.inFlight = task;
    try {
      return await task;
    } finally {
      if (this.inFlight === task) this.inFlight = null;
    }
  }

  private async performCheck(manual: boolean, now: number): Promise<UpdateCheckResult> {
    const currentVersion = this.deps.currentVersion;
    const fetcher = this.deps.fetcher ?? netGetJson;
    let result: UpdateCheckResult;

    try {
      const response = await fetcher(
        UPDATE_LATEST_API,
        manual ? MANUAL_TIMEOUT_MS : AUTO_TIMEOUT_MS,
        `Flipside/${currentVersion}`
      );

      if (response.status === 404) {
        // 仓库没有 Release 或为私有仓库：视为「没有新版本」，不提示。
        result = { status: 'current', currentVersion, checkedAt: now, detail: '没有可用的 Release' };
      } else if (response.status !== 200) {
        result = { status: 'error', currentVersion, checkedAt: now, detail: `HTTP ${response.status}` };
      } else {
        const release = parseReleasePayload(JSON.parse(response.body) as unknown);
        if (!release) {
          result = { status: 'current', currentVersion, checkedAt: now, detail: 'Release 数据不完整' };
        } else {
          result = {
            status: isNewerVersion(release.version, currentVersion) ? 'update' : 'current',
            currentVersion,
            checkedAt: now,
            release
          };
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      result = {
        status: 'error',
        currentVersion,
        checkedAt: now,
        detail: message === 'timeout' ? '请求超时' : message.slice(0, 120)
      };
    }

    this.persist(now, result);
    return result;
  }

  private persist(now: number, result: UpdateCheckResult): void {
    try {
      this.deps.store.write({ lastCheckAt: now, lastResult: result });
    } catch {
      // 记录失败不影响本次结果
    }
  }
}

export { AUTO_TIMEOUT_MS, MANUAL_TIMEOUT_MS };
