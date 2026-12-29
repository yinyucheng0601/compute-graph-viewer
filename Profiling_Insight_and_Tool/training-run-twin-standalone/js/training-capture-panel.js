/* Bottom dock content. The standalone page follows its own time machine.
   An attached run supplies measurements and handles navigation and decisions. */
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
    button.addEventListener('click', () => command(action ? 'action' : 'point', action || point, index));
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
  panel.dataset.ready = '2';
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

  function update(next) {
    const previous = run;
    run = next;
    if (run.model !== previous?.model || run.phase !== previous?.phase || run.status !== previous?.status) {
      setHeader(run.model, run.status, 'PyTorch · 8 卡微调 · npu-dev-01', run.phase);
    }
    summary.classList.toggle('msds-capability-card', run.pending);
    time.setRunProgress(run.step, run.target);

    if (run.log.length !== previous?.log.length || run.phase !== previous?.phase) {
      const events = window.PtoTrainingPanorama.events;
      events.splice(0, events.length, ...run.events);
      updateChildren(byId('feed'), run.feed, entry);
      updateChildren(log, run.log, entry);
    }
    updateChildren(byId('artifacts'), run.artifacts, entry);
    byId('captureHeading').textContent = run.heading;
    byId('captureStatus').textContent = run.summary;
    const finding = byId('captureFinding');
    if (finding.textContent !== run.finding) finding.textContent = run.finding;
    updateChildren(byId('captureShards'), run.shards, control);
    updateChildren(byId('captureActions'), run.actions, item => control({...item, suggestion: true}));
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
