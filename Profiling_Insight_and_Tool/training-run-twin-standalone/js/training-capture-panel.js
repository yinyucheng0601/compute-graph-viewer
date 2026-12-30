/* V2 owns the dashboard and dock. The host supplies training measurements,
   routes to the conversation and opens the profiler details. */
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const panel = byId('dockPanelCapture');
  const chart = byId('captureChart');
  const header = document.querySelector('.dc-board-header');
  const tabs = document.querySelector('.twin-dock-tablist');
  const host = document.body.dataset.captureHost;
  const time = window.PtoTrainingTimeMachine;
  let run, lastChart;

  function command(kind, value, index) {
    parent.postMessage({type: 'training-monitor:command', kind, value, index}, host === 'null' ? '*' : host);
  }

  function control({label, title, action, point, index, primary, selected, disabled, suggestion}) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = suggestion
      ? 'msds-button msds-button--compact' + (primary ? ' msds-button--primary' : '')
      : 'btn btn-sm' + (primary ? ' btn-solid' : selected ? ' is-selected' : '');
    button.textContent = label;
    if (title) button.title = title;
    if (action) button.dataset.captureRun = action;
    if (point) button.dataset.dcPoint = point;
    if (selected != null) button.setAttribute('aria-pressed', String(selected));
    button.disabled = Boolean(disabled);
    if (!button.disabled) button.addEventListener('click', () => command(action ? 'action' : 'point', action || point, index));
    return button;
  }

  // Leave focus, text selection and scroll position intact between clock ticks.
  function updateChildren(node, items, build) {
    const key = JSON.stringify(items);
    if (node.datasetKey === key) return;
    const focused = [...node.querySelectorAll('button')].indexOf(document.activeElement);
    node.datasetKey = key;
    node.replaceChildren(...items.map(build));
    if (focused >= 0) node.querySelectorAll('button')[focused]?.focus({preventScroll: true});
  }

  function showChart() {
    const width = chart.clientWidth, height = chart.clientHeight;
    if (!width || !height || panel.hidden) return;
    const metric = run?.metric || standaloneMetric();
    const {steps, values, label, range, domain, anomalies} = metric;
    const key = JSON.stringify([width, height, metric, document.documentElement.dataset.theme]);
    if (key === lastChart) return;
    lastChart = key;
    byId('captureMetric').textContent = label;
    byId('captureRange').textContent = range;
    window.PtoTrainingMetricsChart.render(chart, {
      steps, series: [{id: 'value', key: 'value', label, colorVar: '--highlight-copy-blue-source', emphasis: true, area: true}],
      data: {value: values}, yDomain: domain && {left: domain},
      anomalies: anomalies?.map(step => ({step, seriesId: 'value'})),
      smoothing: 0, onBrush: false, legend: false, cursorTooltip: true,
      options: {width, height, pad: {l: 44, r: 20, t: 12, b: 20}, xTicks: Math.min(steps.length, width < 300 ? 3 : 5)},
    });
    chart.querySelector('svg').setAttribute('aria-label', label + ' · ' + range);
  }

  function standaloneMetric() {
    const {step} = time.getState();
    const steps = Array.from({length: 20}, (_, i) => step - 19 + i);
    const values = steps.map(n => window.PtoTrainingTwinMemoryCase.at(n).mem_gb);
    const available = values.filter(Number.isFinite);
    const mean = available.reduce((a, b) => a + b, 0) / available.length;
    byId('captureHeading').textContent = '显存采集';
    byId('captureStatus').textContent = available.length + ' / 20 步';
    byId('captureFinding').textContent = '最近 20 步显存峰值 ' + Math.max(...available).toFixed(2)
      + ' GB，平均占用 ' + mean.toFixed(2) + ' GB。';
    const center = Math.round(mean);
    const domain = [Math.min(center - 2, Math.floor(Math.min(...available))), Math.max(center + 2, Math.ceil(Math.max(...available)))];
    return {steps, values, domain, label: '显存占用（GB）', range: 'Step ' + steps[0] + '–' + step};
  }

  function setHeader(model, status, meta, phase) {
    header.dataset.phase = phase;
    const state = header.querySelector('.dc-state');
    if (state.textContent !== status) state.textContent = status;
    byId('captureModel').textContent = model;
    byId('captureMeta').textContent = meta;
  }

  new ResizeObserver(showChart).observe(chart);
  new MutationObserver(showChart).observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});
  panel.dataset.ready = '3';
  if (!host) {
    // Direct entry from the navigation follows the native pretraining job.
    function syncNativeRun() {
      const {model, task, hardwareLabel} = window.twinGetTrainingContext();
      const {liveStep, totalSteps} = time.getState();
      const done = liveStep >= totalSteps;
      const meta = [task === 'pretrain' ? '预训练' : task, hardwareLabel].filter(Boolean).join(' · ');
      setHeader(model.name, done ? '已完成' : '进行中', meta, done ? 'done' : 'running');
      showChart();
    }
    syncNativeRun();
    new MutationObserver(syncNativeRun).observe(byId('progressStepCurrent'), {childList: true});
    return;
  }

  const summary = panel.querySelector('.capture-summary');
  const log = document.createElement('div');
  log.className = 'capture-log';
  byId('dockPanelLog').append(log);
  function entry({name, text, link}) {
    const row = document.createElement('div');
    row.className = 'capture-entry';
    for (const value of [name, text]) {
      const cell = document.createElement('span');
      cell.textContent = value;
      row.append(cell);
    }
    if (link) row.append(control(link));
    return row;
  }

  const action = (action, label, primary = false) => ({action, label, primary});
  const point = (point, label, index) => ({point, label, index});
  const seconds = ms => (ms / 1000).toFixed(2);

  function recommendation(s) {
    const details = action('details', '采集详情');
    if (s.complete) {
      const peak = s.pieces.reduce((a, b) => a.waitMs > b.waitMs ? a : b);
      const period = peak === s.pieces[0] ? `前 ${peak.end} 秒内` : `${peak.start}–${peak.end} 秒内`;
      return ['已复现通信等待',
        `补采开始后的${period}，Rank 2 的 Notify_Wait 持续 ${peak.waitMs} ms。随后平均步耗时回落至 ${seconds(s.pieces.at(-1).stepMs)} 秒。`,
        [details, {label: '分析数据', primary: true, disabled: true}]];
    }
    switch (s.phase) {
      case 'starting': return ['轻量监控', '每 5 步汇总一次步耗时和通信等待。', []];
      case 'alert': {
        const current = s.batches.at(-1), prior = s.batches.at(-2);
        const rise = Math.round((current.mean / prior.mean - 1) * 100);
        return [`Step ${current.range} 耗时上升 ${rise}%`,
          `相比前 ${prior.steps.length} 步，平均步耗时从 ${prior.mean} 秒升至 ${current.mean} 秒。Rank 2 通信等待峰值达 ${current.wait} ms，建议补采同组通信。`,
          [action('propose', '查看 Agent 建议', true)]];
      }
      case 'configure': return ['补采方案待确认', s.summary, [action('confirm', '返回确认卡片', true)]];
      case 'done': return ['训练已完成', '本次训练未发起动态补采。', []];
      default: {
        const stage = {connecting: '连接中', recording: '采集中', flushing: '正在写盘', parsing: '正在解析'};
        return ['动态补采 · ' + stage[s.phase], s.summary,
          [action('confirm', '查看对话'), details]];
      }
    }
  }

  const progress = byId('captureProgress');
  const fill = progress.firstElementChild;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let progressAnimation;
  function showProgress(s) {
    const status = s.started
      ? `已采集 ${s.seconds}/${s.duration} 秒 · 已落盘 ${Number(s.total)} MiB`
      : `已监测 ${s.monitoredSteps ?? s.batches.slice(0, s.batchCount).flatMap(b => b.steps).length} 步`;
    byId('captureStatus').textContent = status;
    progress.hidden = !s.started;
    if (!s.started || s.phase !== 'recording' || reducedMotion.matches) {
      progressAnimation?.cancel();
      progressAnimation = null;
    }
    if (!s.started) return;
    progress.setAttribute('aria-valuemax', s.duration);
    progress.setAttribute('aria-valuenow', s.seconds);
    progress.setAttribute('aria-valuetext', status);
    // Interpolate elapsed time between updates without advancing the writer.
    const width = 100 * (s.elapsed ?? s.seconds) / s.duration + '%';
    fill.style.width = width;
    if (s.phase === 'recording' && !reducedMotion.matches && !progressAnimation) {
      progressAnimation = fill.animate([{width}, {width: '100%'}], {
        duration: (s.duration - (s.elapsed ?? s.seconds)) * 1000, fill: 'forwards',
      });
    }
  }

  function measurements(s) {
    if (s.started && !['alert', 'batch'].includes(s.point)) {
      const steps = s.pieces.map(p => p.endStep);
      const values = s.pieces.map(p => p.ready ? p.stepMs / 1000 : null);
      const latest = s.pieces[s.ready - 1];
      const range = latest ? `Step ${latest.endStep} · 平均步耗时 ${seconds(latest.stepMs)} 秒` : '等待数据落盘';
      return {label: '训练步耗时（秒）', range, steps, values, domain: [0.6, 1.2],
        anomalies: s.complete ? steps.filter((_, i) => s.pieces[i].waitMs > 80) : []};
    }
    const values = s.batches.flatMap(b => b.steps).map((v, i) => s.checkpoint + i < s.step ? v / 1000 : null);
    const steps = values.map((_, i) => s.checkpoint + i + 1);
    const batch = s.batches[s.selected];
    const range = batch ? `Step ${batch.range} · 步均 ${batch.mean} s · R2 等待 ${batch.wait} ms` : '等待监控数据';
    return {label: '训练步耗时（秒）', range, steps, values, domain: [0.5, 1.3],
      anomalies: steps.filter((_, i) => values[i] > 1.15)};
  }

  function updateHistory(s) {
    const history = s.events.filter(([, , key]) => key !== 'shard');
    const events = history.filter(([, , key]) => key !== 'batch').map(([step, text, key]) => ({
      step, name: text.split(/[，。]/)[0], detail: text,
      type: ({alert: 'warn', checkpoint: 'artifact', artifacts: 'artifact', result: 'notify'})[key] || 'event',
    }));
    const timeline = window.PtoTrainingPanorama.events;
    timeline.splice(0, timeline.length, ...events);
    const rows = history.map(([step, text]) => ({name: 'Step ' + step.toLocaleString('en-US'), text}));
    updateChildren(byId('feed'), history.map(([, , key, i], j) => ({...rows[j], link: point(key, '定位', i)})), entry);
    updateChildren(log, rows.reverse(), entry);
    const artifacts = [];
    if (s.complete) {
      artifacts.push({name: '性能数据', text: s.directory, link: s.phase === 'done' ? action('insight', '打开 Insight', true) : point('result', '查看补采')});
      if (s.extraRanks) artifacts.push({name: 'Rank ' + s.extraRanks, text: './prof_attach/group_2'});
      artifacts.push({name: '补采结果', text: byId('captureFinding').textContent, link: action('confirm', '关联对话')});
    }
    artifacts.push({name: '训练断点', text: 'checkpoint-' + s.checkpoint + ' · 已保存'});
    if (s.phase === 'done') artifacts.push({name: '训练结果', text: 'checkpoint-' + s.target + ' · 已归档', link: action('replay', '重新演示')});
    updateChildren(byId('artifacts'), artifacts, entry);
  }

  function update(next) {
    const previous = run;
    run = {...next, metric: measurements(next)};
    if (run.model !== previous?.model || run.phase !== previous?.phase || run.status !== previous?.status) {
      setHeader(run.model, run.status, run.meta, run.phase);
    }
    summary.classList.toggle('msds-capability-card', ['alert', 'configure'].includes(run.phase) || run.complete);
    time.setRunProgress(run.step, run.target);

    const [heading, description, actions] = recommendation(run);
    byId('captureHeading').textContent = heading;
    showProgress(run);
    const finding = byId('captureFinding');
    if (finding.textContent !== description) finding.textContent = description;
    if (run.events.length !== previous?.events.length || run.phase !== previous?.phase) updateHistory(run);
    updateChildren(byId('captureActions'), actions, item => control({...item, suggestion: true}));
    if (previous?.dock !== run.dock || (previous?.phase !== run.phase && ['alert', 'connecting', 'review', 'done'].includes(run.phase))) {
      window.PtoTrainingTwinTimelineDock.setVisible(true);
      window.PtoTrainingTwinDockTabs.select(run.dock);
    }
    showChart();
    if (!previous) command('ready');
  }

  tabs.addEventListener('dock-select', e => {
    if (run && e.detail !== run.dock) command('dock', e.detail);
  });
  window.addEventListener('message', e => {
    if (e.source !== parent || e.origin !== host || e.data?.type !== 'training-monitor:state') return;
    update(e.data.run);
  });
})();
