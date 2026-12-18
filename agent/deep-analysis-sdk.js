/**
 * deep-analysis 浏览器端联调 SDK（零依赖，UMD）
 * ------------------------------------------------------------------
 * 用途：新的前端页面接入现有 agent-platform 智能体框架时复用。
 *      后端能力（15 步 / 32 波次 / 97 次 agent 调用 / 并发引擎 / 落库）
 *      完全不变，本文件只负责「HTTP + SSE + 状态归约」这层联调适配。
 *
 * 引入方式：
 *   1) 跨域新页面直接引用：<script src="http://<host>:18080/deep-analysis-sdk.js"></script>
 *      → 全局 DeepAnalysisSDK
 *   2) 同源托管：把本文件放进新前端项目的 public/ 目录，<script src="/deep-analysis-sdk.js">
 *   3) CommonJS / 打包器：const SDK = require('./deep-analysis-sdk.js')
 *   4) ESM：import SDK from './deep-analysis-sdk.mjs'
 *
 * 最小用法：
 *   const client = DeepAnalysisSDK.createClient({ baseUrl: 'http://127.0.0.1:18080' });
 *   const boot = await client.bootstrap();              // 握手：步骤定义 + 预设 + 契约
 *   const run  = await client.createRun(anomalies, '批次名');
 *   await client.runAll(run.run_id, { onEvent: ev => console.log(ev.type) });
 *   const result = await client.getResult(run.run_id); // deliverables.blue_plan / red_plan / assessment
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  if (root) { root.DeepAnalysisSDK = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = '1.0.0';

  /** 未显式传 baseUrl 时，按当前页面来源推断（同源托管场景） */
  function inferBaseUrl() {
    if (typeof location !== 'undefined' && location.origin) {
      return location.origin;
    }
    return 'http://127.0.0.1:18080';
  }

  function trimSlash(s) { return String(s || '').replace(/\/+$/, ''); }

  function buildQuery(query) {
    if (!query) { return ''; }
    var parts = [];
    Object.keys(query).forEach(function (k) {
      var v = query[k];
      if (v === undefined || v === null || v === '') { return; }
      parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v)));
    });
    return parts.length ? '?' + parts.join('&') : '';
  }

  function encodeSeg(s) { return encodeURIComponent(String(s)); }

  // ------------------------------------------------------------------
  // 视图模型：把 SSE 事件流归约成新页面可直接绑定的单一 state 对象
  // ------------------------------------------------------------------
  /**
   * state = {
   *   runId, status, currentStep, doneCalls, totalCalls, progress,
   *   steps: [{step_id, name, status, calls, waves, parallel}],
   *   calls: { key: {code, key, status, elapsed, error, answer} },
   *   outputs: { key: 正文 },
   *   deliverables: { blue_plan, red_plan, assessment },
   *   events: [最近 N 条事件], lastEvent, autoRunning, stoppedAt, reason, elapsed
   * }
   */
  function createViewModel(options) {
    var opt = options || {};
    var maxEvents = opt.maxEvents || 200;
    var listeners = [];
    var state = {
      runId: opt.runId || '',
      status: 'idle',            // idle | running | auto | done | cancelled | partial | error
      currentStep: '',
      doneCalls: 0,
      totalCalls: opt.totalCalls || 97,
      progress: 0,
      steps: (opt.steps || []).map(function (s) {
        return {
          step_id: s.step_id, name: s.name, note: s.note || '',
          status: s.status || 'pending', calls: s.calls || 0,
          waves: s.waves || s.waves_n || 0, parallel: s.parallel || 1
        };
      }),
      calls: {}, outputs: {},
      deliverables: { blue_plan: '', red_plan: '', assessment: {} },
      events: [], lastEvent: null, autoRunning: false,
      stoppedAt: '', reason: '', elapsed: 0
    };

    function emit() { listeners.forEach(function (fn) { try { fn(state); } catch (e) { /* 订阅方异常不影响归约 */ } }); }
    function setStep(stepId, patch) {
      var s = state.steps.find(function (x) { return x.step_id === stepId; });
      if (s) { Object.assign(s, patch); }
    }
    function mergeOutputs(outputs) {
      if (!outputs || typeof outputs !== 'object') { return; }
      Object.keys(outputs).forEach(function (k) {
        if (typeof outputs[k] === 'string' && outputs[k]) { state.outputs[k] = outputs[k]; }
      });
    }

    /** 喂入一条 SSE 事件（可直接作为 onEvent 回调） */
    function apply(ev) {
      if (!ev || !ev.type) { return state; }
      state.lastEvent = ev;
      state.events.push(ev);
      if (state.events.length > maxEvents) { state.events.splice(0, state.events.length - maxEvents); }
      if (ev.run_id) { state.runId = ev.run_id; }
      if (typeof ev.calls_total === 'number') { state.totalCalls = ev.calls_total; }
      if (typeof ev.done_calls === 'number') { state.doneCalls = ev.done_calls; }
      if (typeof ev.progress === 'number') { state.progress = ev.progress; }
      else if (state.totalCalls) { state.progress = state.doneCalls / state.totalCalls; }

      switch (ev.type) {
        case 'auto_start':
          state.autoRunning = true;
          state.status = 'auto';
          if (ev.steps_done !== undefined && ev.calls_total) { /* 断点续跑，状态以事件为准 */ }
          break;
        case 'step_start':
          state.status = state.autoRunning ? 'auto' : 'running';
          state.currentStep = ev.step_id || '';
          setStep(ev.step_id, { status: 'running' });
          break;
        case 'call_start':
          if (ev.key) {
            state.calls[ev.key] = Object.assign({}, state.calls[ev.key], {
              code: ev.code || '', key: ev.key, status: 'running',
              step_id: ev.step_id || '', wave: ev.wave || 0
            });
          }
          break;
        case 'call_done':
          if (ev.key) {
            state.calls[ev.key] = Object.assign({}, state.calls[ev.key], {
              code: ev.code || '', key: ev.key,
              status: ev.status || 'done', error: ev.error || '',
              elapsed: ev.elapsed || 0, attempts: ev.attempts || 1,
              answer: ev.answer || ''
            });
            if (ev.answer && (ev.status === 'done' || !ev.status)) { state.outputs[ev.key] = ev.answer; }
          }
          break;
        case 'synth':
          if (ev.key && typeof ev.chars === 'number') { /* 合成事件无正文，正文在 step_done.outputs */ }
          break;
        case 'step_done':
          setStep(ev.step_id, { status: ev.status || 'done' });
          mergeOutputs(ev.outputs);
          state.currentStep = ev.next_step || '';
          if (!state.autoRunning) { state.status = 'running'; }
          if (ev.status === 'partial' || ev.status === 'error') { state.reason = ev.status; }
          break;
        case 'auto_cancel':
          state.stoppedAt = ev.step_id || '';
          break;
        case 'run_all_done':
          state.autoRunning = false;
          state.status = ev.status || 'done';
          state.stoppedAt = ev.stopped_at || '';
          state.reason = ev.reason || '';
          state.elapsed = ev.elapsed || 0;
          if (ev.done_calls !== undefined) { state.doneCalls = ev.done_calls; }
          if (ev.total_calls) { state.totalCalls = ev.total_calls; }
          state.progress = state.totalCalls ? state.doneCalls / state.totalCalls : 0;
          if (Array.isArray(ev.steps)) {
            ev.steps.forEach(function (s) { setStep(s.step_id, { status: s.status }); });
          }
          break;
        case 'step_error':
          state.status = 'error';
          state.reason = ev.error || '';
          state.autoRunning = false;
          break;
        default:
          break;
      }
      emit();
      return state;
    }

    /** 用 GET /runs/{id} 的服务端状态覆盖本地（刷新恢复 / 轮询兜底） */
    function hydrate(runStatus) {
      if (!runStatus) { return state; }
      state.runId = runStatus.run_id || state.runId;
      state.status = runStatus.status || state.status;
      state.currentStep = runStatus.current_step || '';
      state.doneCalls = runStatus.done_calls || 0;
      state.totalCalls = runStatus.total_calls || state.totalCalls;
      state.progress = state.totalCalls ? state.doneCalls / state.totalCalls : 0;
      if (Array.isArray(runStatus.steps)) {
        runStatus.steps.forEach(function (s) {
          setStep(s.step_id, { status: s.status, calls: s.calls, waves: s.waves, parallel: s.parallel });
        });
      }
      emit();
      return state;
    }

    function hydrateResult(result) {
      if (!result) { return state; }
      state.deliverables = result.deliverables || state.deliverables;
      if (Array.isArray(result.calls)) {
        result.calls.forEach(function (c) {
          state.calls[c.key] = Object.assign({}, state.calls[c.key], c);
          if (c.answer && c.status === 'done') { state.outputs[c.key] = c.answer; }
        });
      }
      if (Array.isArray(result.stages)) {
        result.stages.forEach(function (st) { mergeOutputs(st.outputs); });
      }
      emit();
      return state;
    }

    return {
      state: state,
      apply: apply,
      hydrate: hydrate,
      hydrateResult: hydrateResult,
      subscribe: function (fn) {
        listeners.push(fn);
        return function () { listeners = listeners.filter(function (x) { return x !== fn; }); };
      },
      reset: function () {
        state.calls = {}; state.outputs = {}; state.events = []; state.lastEvent = null;
        state.autoRunning = false; state.status = 'idle'; state.progress = 0;
        state.doneCalls = 0; state.stoppedAt = ''; state.reason = '';
        state.steps.forEach(function (s) { s.status = 'pending'; });
        emit();
      }
    };
  }

  // ------------------------------------------------------------------
  // 客户端
  // ------------------------------------------------------------------
  function DeepAnalysisClient(options) {
    var opt = options || {};
    this.baseUrl = trimSlash(opt.baseUrl || inferBaseUrl());
    this.apiPrefix = '/' + String(opt.apiPrefix || '/api/deep-analysis').replace(/^\/+|\/+$/g, '');
    this.defaultConcurrency = opt.concurrency || null;
    this.onEvent = opt.onEvent || null;      // 全局事件钩子
    this.onError = opt.onError || null;      // 全局错误钩子
    this.collectEvents = opt.collectEvents !== false;
    this._controllers = [];
    this._fetch = opt.fetch || (typeof fetch !== 'undefined'
      ? fetch.bind(typeof globalThis !== 'undefined' ? globalThis : null) : null);
    if (!this._fetch) { throw new Error('当前环境无 fetch，请通过 options.fetch 注入实现'); }
  }

  DeepAnalysisClient.prototype.url = function (path, query) {
    return this.baseUrl + path + buildQuery(query);
  };
  DeepAnalysisClient.prototype.api = function (suffix, query) {
    return this.url(this.apiPrefix + (suffix || ''), query);
  };

  DeepAnalysisClient.prototype._emit = function (ev) {
    if (this.onEvent) { try { this.onEvent(ev); } catch (e) { /* ignore */ } }
  };
  DeepAnalysisClient.prototype._fail = function (err) {
    if (this.onError) { try { this.onError(err); } catch (e) { /* ignore */ } }
    throw err;
  };

  /** 普通 JSON 请求 */
  DeepAnalysisClient.prototype.request = async function (method, path, opts) {
    var o = opts || {};
    var headers = Object.assign({ 'Accept': 'application/json' }, o.headers || {});
    var init = { method: method, headers: headers, signal: o.signal || undefined };
    if (o.body !== undefined && o.body !== null) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(o.body);
    }
    var resp;
    try { resp = await this._fetch(path, init); }
    catch (e) { return this._fail(new Error('网络请求失败: ' + (e && e.message ? e.message : e))); }
    var text = await resp.text();
    var data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = { raw: text }; }
    if (!resp.ok) {
      var msg = (data && (data.error || data.message)) || ('HTTP ' + resp.status);
      return this._fail(new Error(msg));
    }
    return data;
  };

  DeepAnalysisClient.prototype.get = function (path, query, opts) {
    return this.request('GET', this.url(path, query), opts);
  };
  DeepAnalysisClient.prototype.postJson = function (path, body, query, opts) {
    return this.request('POST', this.url(path, query), Object.assign({}, opts, { body: body || {} }));
  };

  /**
   * SSE 流式请求：解析 "data: {json}\n\n" 帧，逐条回调 onEvent。
   * 返回 { events, last, eventCount }；本 SDK 中所有流式接口最终都走这里。
   * 支持外部 AbortController（opts.signal），也可用 abortAll() 统一中断。
   */
  DeepAnalysisClient.prototype.stream = async function (method, path, opts) {
    var o = opts || {};
    var self = this;
    var headers = Object.assign({
      'Content-Type': 'application/json',
      'Accept': 'text/event-stream'
    }, o.headers || {});
    var controller = new AbortController();
    this._controllers.push(controller);
    if (o.signal) {
      if (o.signal.aborted) { controller.abort(); }
      else { o.signal.addEventListener('abort', function () { controller.abort(); }); }
    }
    var init = {
      method: method, headers: headers, signal: controller.signal,
      body: o.body !== undefined && o.body !== null ? JSON.stringify(o.body) : undefined
    };
    var events = [];
    var resp;
    try { resp = await this._fetch(path, init); }
    catch (e) {
      this._controllers = this._controllers.filter(function (c) { return c !== controller; });
      if (e && e.name === 'AbortError') { return { events: events, last: null, eventCount: 0, aborted: true }; }
      return this._fail(new Error('SSE 连接失败: ' + (e && e.message ? e.message : e)));
    }
    if (!resp.ok) {
      this._controllers = this._controllers.filter(function (c) { return c !== controller; });
      var t = await resp.text();
      return this._fail(new Error('HTTP ' + resp.status + ' ' + t.slice(0, 300)));
    }
    // 有些响应体不是流（例如误传 mode=json），做兼容
    if (!resp.body || typeof resp.body.getReader !== 'function') {
      this._controllers = this._controllers.filter(function (c) { return c !== controller; });
      var txt = await resp.text();
      var d = null; try { d = JSON.parse(txt); } catch (e) { d = { raw: txt }; }
      return { events: [d], last: d, eventCount: 1, aborted: false, json: true };
    }
    var reader = resp.body.getReader();
    var decoder = new TextDecoder('utf-8');
    var buf = '';
    var last = null;
    function handleFrame(frame) {
      var lines = frame.split('\n');
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        if (line.indexOf('data:') !== 0) { continue; }
        var payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') { continue; }
        var ev = null;
        try { ev = JSON.parse(payload); } catch (e) { continue; }
        last = ev;
        if (self.collectEvents) { events.push(ev); }
        self._emit(ev);
        if (o.onEvent) { try { o.onEvent(ev); } catch (e) { /* 订阅方异常不影响读流 */ } }
        if (o.viewModel && typeof o.viewModel.apply === 'function') { o.viewModel.apply(ev); }
      }
    }
    try {
      while (true) {
        var chunk = await reader.read();
        if (chunk.done) { break; }
        buf += decoder.decode(chunk.value, { stream: true });
        var idx;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          var frame = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          handleFrame(frame.replace(/\r/g, ''));
        }
      }
      buf += decoder.decode();
      if (buf.trim()) { handleFrame(buf.replace(/\r/g, '')); }
    } catch (e) {
      if (!e || e.name !== 'AbortError') {
        this._fail(new Error('SSE 读流中断: ' + (e && e.message ? e.message : e)));
      }
    } finally {
      this._controllers = this._controllers.filter(function (c) { return c !== controller; });
      try { reader.releaseLock(); } catch (e) { /* ignore */ }
    }
    return { events: events, last: last, eventCount: events.length, aborted: false };
  };

  /** 中断本客户端发起的所有在途 SSE 连接（仅断开前端读流，不停止后端步骤） */
  DeepAnalysisClient.prototype.abortAll = function () {
    this._controllers.slice().forEach(function (c) { try { c.abort(); } catch (e) { /* ignore */ } });
    this._controllers = [];
  };

  // ---------------- 只读接口 ----------------
  DeepAnalysisClient.prototype.health = function () { return this.get('/api/health'); };
  DeepAnalysisClient.prototype.bootstrap = function () { return this.get(this.apiPrefix + '/bootstrap'); };
  DeepAnalysisClient.prototype.presets = function () { return this.get(this.apiPrefix + '/presets'); };
  DeepAnalysisClient.prototype.preset = function (id) { return this.get(this.apiPrefix + '/preset', { id: id || '' }); };
  DeepAnalysisClient.prototype.steps = function () { return this.get(this.apiPrefix + '/steps'); };
  DeepAnalysisClient.prototype.runs = function () { return this.get(this.apiPrefix + '/runs'); };
  DeepAnalysisClient.prototype.getRun = function (runId) { return this.get(this.apiPrefix + '/runs/' + encodeSeg(runId)); };
  DeepAnalysisClient.prototype.getResult = function (runId) { return this.get(this.apiPrefix + '/runs/' + encodeSeg(runId) + '/result'); };
  DeepAnalysisClient.prototype.getOutputs = function (runId, prefix) {
    return this.get(this.apiPrefix + '/runs/' + encodeSeg(runId) + '/outputs', { prefix: prefix || '' });
  };
  DeepAnalysisClient.prototype.deleteRun = function (runId) {
    return this.request('DELETE', this.url(this.apiPrefix + '/runs/' + encodeSeg(runId)));
  };

  /** 创建批次，返回 run_status（含 run_id / steps / total_calls） */
  DeepAnalysisClient.prototype.createRun = function (anomalies, caseName) {
    return this.postJson(this.apiPrefix + '/runs', {
      anomalies: anomalies || [], case_name: caseName || ''
    });
  };

  /** 用预设创建批次（联调最常用的快捷方式） */
  DeepAnalysisClient.prototype.createRunFromPreset = async function (presetId, caseName) {
    var p = await this.preset(presetId);
    return this.createRun(p.anomalies, caseName || p.case_name || '');
  };

  // ---------------- 执行接口 ----------------
  function execOpts(self, opts) {
    var o = opts || {};
    var q = {};
    if (o.concurrency || self.defaultConcurrency) { q.concurrency = o.concurrency || self.defaultConcurrency; }
    if (o.force) { q.force = 1; }
    if (o.mode) { q.mode = o.mode; }
    var body = {};
    if (o.concurrency || self.defaultConcurrency) { body.concurrency = o.concurrency || self.defaultConcurrency; }
    if (o.force) { body.force = true; }
    if (o.stop_on_partial !== undefined) { body.stop_on_partial = o.stop_on_partial; }
    if (o.retry_partial !== undefined) { body.retry_partial = o.retry_partial; }
    if (o.mode) { body.mode = o.mode; }
    return { q: q, body: body, o: o };
  }

  async function exec(self, suffix, opts) {
    var e = execOpts(self, opts);
    var url = self.url(self.apiPrefix + suffix, e.q);
    if (e.o.mode === 'json') {
      return self.postJson(self.apiPrefix + suffix, e.body, e.q);
    }
    return self.stream('POST', url, {
      body: e.body, onEvent: e.o.onEvent, signal: e.o.signal,
      viewModel: e.o.viewModel
    });
  }

  /** 手动模式：执行单个步骤（默认 SSE；mode:'json' 直接返回步骤 summary） */
  DeepAnalysisClient.prototype.runStep = function (runId, stepId, opts) {
    return exec(this, '/runs/' + encodeSeg(runId) + '/steps/' + encodeSeg(stepId) + '/run', opts);
  };
  /** 重试单个步骤的失败/缺失 key */
  DeepAnalysisClient.prototype.retryStep = function (runId, stepId, opts) {
    return exec(this, '/runs/' + encodeSeg(runId) + '/steps/' + encodeSeg(stepId) + '/retry', opts);
  };
  /** 自动模式：按顺序跑完全部未完成步骤 */
  DeepAnalysisClient.prototype.runAll = function (runId, opts) {
    return exec(this, '/runs/' + encodeSeg(runId) + '/run-all', opts);
  };
  /** 请求自动模式在当前步骤结束后停止 */
  DeepAnalysisClient.prototype.cancel = function (runId) {
    return this.postJson(this.apiPrefix + '/runs/' + encodeSeg(runId) + '/cancel', {});
  };
  /** 一步到位：创建批次 + 跑完全流程（SSE 的 auto_start 事件里带 run_id） */
  DeepAnalysisClient.prototype.auto = function (anomalies, caseName, opts) {
    var e = execOpts(this, opts);
    var body = Object.assign({ anomalies: anomalies || [], case_name: caseName || '' }, e.body);
    var url = this.url(this.apiPrefix + '/auto', e.q);
    if (e.o.mode === 'json') {
      return this.postJson(this.apiPrefix + '/auto', body, e.q);
    }
    return this.stream('POST', url, {
      body: body, onEvent: e.o.onEvent, signal: e.o.signal, viewModel: e.o.viewModel
    });
  };

  // ---------------- 高阶编排（新页面常用） ----------------
  /** 从 SSE 事件里提取 run_id（auto 接口用） */
  DeepAnalysisClient.prototype.pickRunId = function (streamResult) {
    var evs = (streamResult && streamResult.events) || [];
    for (var i = 0; i < evs.length; i++) {
      if (evs[i].type === 'auto_start' && evs[i].run_id) { return evs[i].run_id; }
    }
    return '';
  };

  /**
   * 手动模式「下一步」：自动找到 current_step 并只推进一步。
   * 返回 { step_id, step_status, result, status }，新页面的「下一步」按钮直接调它。
   */
  DeepAnalysisClient.prototype.nextStep = async function (runId, opts) {
    var st = await this.getRun(runId);
    var target = st && st.current_step;
    if (!target) { return { step_id: '', step_status: 'done', status: st ? st.status : 'done', result: null }; }
    var r = await this.runStep(runId, target, opts);
    var summary = (opts && opts.mode === 'json') ? r : (r && r.last && r.last.type === 'step_done' ? r.last : null);
    var after = await this.getRun(runId);
    return {
      step_id: target,
      step_status: summary ? summary.status : 'partial',
      status: after ? after.status : 'running',
      result: r, summary: summary, run_status: after
    };
  };

  /** 手动模式跑完全部剩余步骤（供「手动 + 连续推进」场景使用） */
  DeepAnalysisClient.prototype.driveManual = async function (runId, opts) {
    var o = opts || {};
    var guard = o.maxSteps || 15;
    var out = [];
    while (guard-- > 0) {
      var r = await this.nextStep(runId, o);
      if (!r.step_id) { break; }
      out.push(r);
      if (o.onStep) { o.onStep(r); }
      if (r.step_status === 'partial' || r.step_status === 'error') {
        if (o.stopOnPartial !== false) { break; }
      }
    }
    return out;
  };

  /**
   * 自动模式全流程封装：创建批次 → runAll → 取结果。
   * 返回 { run_id, stream, summary, result }
   */
  DeepAnalysisClient.prototype.autoFull = async function (anomalies, caseName, opts) {
    var run = await this.createRun(anomalies, caseName);
    var rid = run.run_id;
    var stream = await this.runAll(rid, opts);
    var result = await this.getResult(rid);
    var done = stream && stream.events
      ? stream.events.filter(function (e) { return e.type === 'run_all_done'; }).pop() : null;
    return { run_id: rid, stream: stream, summary: done || null, result: result };
  };

  /**
   * 轮询兜底：SSE 不可用时用 GET /runs/{id} 跟踪进度。
   * 返回停止函数。
   */
  DeepAnalysisClient.prototype.pollStatus = function (runId, intervalMs, onTick, shouldStop) {
    var self = this;
    var ms = intervalMs || 2000;
    var stopped = false;
    (async function loop() {
      while (!stopped) {
        var st = null;
        try { st = await self.getRun(runId); } catch (e) { /* 网络抖动继续重试 */ }
        if (st && onTick) { onTick(st); }
        if (st && shouldStop && shouldStop(st)) { break; }
        if (st && !shouldStop && st.status === 'done') { break; }
        await new Promise(function (r) { setTimeout(r, ms); });
      }
    })();
    return function stop() { stopped = true; };
  };

  function createClient(options) { return new DeepAnalysisClient(options); }

  return {
    VERSION: VERSION,
    DeepAnalysisClient: DeepAnalysisClient,
    createClient: createClient,
    createViewModel: createViewModel,
    inferBaseUrl: inferBaseUrl
  };
});
