(function (root) {
  'use strict';

  const API_BASE = 'https://api.github.com';
  const TIMEOUT_MS = 15000;

  class GitHubError extends Error {
    constructor(message, status, code) {
      super(message);
      this.name = 'GitHubError';
      this.status = status || 0;
      this.code = code || 'unknown';
    }
  }

  function isConflict(err) {
    return err instanceof GitHubError && (err.status === 409 || (err.status === 422 && err.code === 'conflict'));
  }

  class GitHubClient {
    constructor(config) {
      const cfg = config || {};
      this.owner = String(cfg.owner || '').trim();
      this.repo = String(cfg.repo || '').trim();
      this.branch = String(cfg.branch || 'main').trim() || 'main';
      this.dataDir = normalizeDir(cfg.dataDir || 'data');
      this.token = String(cfg.token || '').trim();
      if (!this.owner || !this.repo || !this.token) {
        throw new GitHubError('GitHub 配置不完整：需要用户名、仓库名与 Token', 0, 'config');
      }
    }

    _repoUrl(path) {
      return API_BASE + '/repos/' + encodeURIComponent(this.owner) + '/' + encodeURIComponent(this.repo) + path;
    }

    _contentsPath(filePath) {
      const clean = String(filePath || '').replace(/^\/+|\/+$/g, '');
      if (!clean) return '/contents';
      return '/contents/' + clean.split('/').map(encodeURIComponent).join('/');
    }

    async _request(path, options) {
      const opts = options || {};
      const controller = new AbortController();
      const timer = setTimeout(function () { controller.abort(); }, TIMEOUT_MS);
      const headers = {
        'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Authorization': 'Bearer ' + this.token
      };
      try {
        let res;
        try {
          res = await fetch(this._repoUrl(path), {
            method: opts.method || 'GET',
            headers: headers,
            body: opts.body ? JSON.stringify(opts.body) : undefined,
            signal: controller.signal,
            cache: 'no-store'
          });
        } catch (err) {
          if (err && err.name === 'AbortError') {
            throw new GitHubError('请求超时，请检查网络后重试', 0, 'timeout');
          }
          throw new GitHubError('网络请求失败，请检查网络连接', 0, 'network');
        }

        if (!res.ok) {
          if (res.status === 404 && opts.allowNotFound) return null;
          let detail = '';
          try {
            const body = await res.json();
            detail = body && typeof body.message === 'string' ? body.message : '';
          } catch (ignore) {
            detail = '';
          }
          throw mapHttpError(res, detail);
        }
        if (res.status === 204) return null;
        return await res.json();
      } finally {
        clearTimeout(timer);
      }
    }

    async getFile(filePath, options) {
      const opts = options || {};
      const allowNotFound = opts.allowNotFound !== false;
      const url = this._contentsPath(filePath) + '?ref=' + encodeURIComponent(this.branch);
      const data = await this._request(url, { method: 'GET', allowNotFound: allowNotFound });
      if (!data) {
        return { exists: false, content: null, sha: null, path: filePath };
      }
      if (Array.isArray(data) || data.type !== 'file') {
        throw new GitHubError('目标路径不是文件：' + filePath, 0, 'not_file');
      }
      let text = '';
      if (typeof data.content === 'string' && data.content.length > 0) {
        try {
          text = data.encoding === 'base64'
            ? root.Utils.base64ToUtf8(data.content)
            : atob(data.content);
        } catch (err) {
          throw new GitHubError('GitHub 返回的文件内容无法解码', 0, 'decode');
        }
      }
      return { exists: true, content: text, sha: data.sha, path: data.path || filePath };
    }

    async putFile(filePath, content, options) {
      const opts = options || {};
      const body = {
        message: opts.message || ('chore: 更新 ' + filePath),
        content: root.Utils.utf8ToBase64(content),
        branch: this.branch
      };
      if (opts.sha) body.sha = opts.sha;
      const data = await this._request(this._contentsPath(filePath), { method: 'PUT', body: body });
      const sha = data && data.content && data.content.sha ? data.content.sha : null;
      const commitSha = data && data.commit && data.commit.sha ? data.commit.sha : null;
      return { sha: sha, commitSha: commitSha };
    }

    async listDir(dirPath) {
      const clean = normalizeDir(dirPath || '');
      const path = clean ? this._contentsPath(clean) + '?ref=' + encodeURIComponent(this.branch) : '/contents?ref=' + encodeURIComponent(this.branch);
      const data = await this._request(path, { method: 'GET', allowNotFound: true });
      if (!data) return [];
      if (!Array.isArray(data)) {
        if (data.type === 'file') {
          return [{ name: data.name, path: data.path, sha: data.sha, type: 'file' }];
        }
        return [];
      }
      return data.map(function (item) {
        return { name: item.name, path: item.path, sha: item.sha, type: item.type };
      });
    }

    async testConnection() {
      const repoInfo = await this._request('', { method: 'GET' });
      const branchUrl = '/branches/' + encodeURIComponent(this.branch);
      await this._request(branchUrl, { method: 'GET' });
      return {
        fullName: repoInfo.full_name,
        isPrivate: Boolean(repoInfo.private),
        defaultBranch: repoInfo.default_branch
      };
    }

    dataPath(fileName) {
      return this.dataDir ? this.dataDir + '/' + fileName : fileName;
    }
  }

  function normalizeDir(dir) {
    return String(dir || '')
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\/+|\/+$/g, '');
  }

  function mapHttpError(res, detail) {
    const status = res.status;
    if (status === 401) {
      return new GitHubError('Token 无效或已过期（401），请重新生成并填写', status, 'unauthorized');
    }
    if (status === 403) {
      const remaining = res.headers.get('x-ratelimit-remaining');
      const isRate = remaining === '0' || /rate limit/i.test(detail);
      if (isRate) {
        const reset = res.headers.get('x-ratelimit-reset');
        let suffix = '';
        if (reset) {
          const d = new Date(Number(reset) * 1000);
          if (!Number.isNaN(d.getTime())) suffix = '，约 ' + d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) + ' 重置';
        }
        return new GitHubError('GitHub API 请求次数超限（403）' + suffix, status, 'rate_limit');
      }
      return new GitHubError('GitHub 拒绝访问（403），请确认 Token 对目标仓库有 Contents 读写权限', status, 'forbidden');
    }
    if (status === 404) {
      return new GitHubError('找不到仓库、分支或文件（404），请检查仓库名、分支与权限设置', status, 'not_found');
    }
    if (status === 409) {
      return new GitHubError('文件版本冲突（409），数据可能已在其他设备更新，请刷新后重试', status, 'conflict');
    }
    if (status === 422) {
      if (/sha/i.test(detail) || /conflict/i.test(detail) || /does not match/i.test(detail)) {
        return new GitHubError('文件版本冲突（422），数据可能已在其他设备更新，请刷新后重试', status, 'conflict');
      }
      return new GitHubError('GitHub 拒绝了写入参数（422）' + (detail ? '：' + detail : ''), status, 'validation');
    }
    if (status === 429) {
      return new GitHubError('请求过于频繁（429），请稍后重试', status, 'rate_limit');
    }
    if (status >= 500) {
      return new GitHubError('GitHub 服务暂时不可用（' + status + '），请稍后重试', status, 'server');
    }
    return new GitHubError('GitHub API 请求失败（' + status + '）' + (detail ? '：' + detail : ''), status, 'api');
  }

  root.GitHubError = GitHubError;
  root.GitHubClient = GitHubClient;
  root.isGitHubConflict = isConflict;
})(typeof window !== 'undefined' ? window : globalThis);
